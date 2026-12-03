/*
 * 0.8.9 background trade `curves`: the ballistic arc solver (`trade_arcs.js`)
 * and its trade-sim hook (`orbit_sim.js` depart / shipArc). Headless.
 *
 * - every solved arc starts on the departure port, meets the moving
 *   destination port within HIT_TOL at its own flight time, and clears every
 *   planet core on every sample;
 * - a solve is pure: same inputs, same arc (byte-equal samples), and it never
 *   touches the trade sim's random stream;
 * - a curves world advanced in one jump equals the same world advanced in
 *   small chunks; a curves world without a sampler is the lines world;
 * - the lazy drawing cache re-solves a flight to the identical arc;
 * - cadence parity: median curves/lines flight time stays within 0.6–1.6×;
 * - a periodic world wraps arcs across the seam.
 *
 * Run: node experiments/trade_arcs_test.js
 */
'use strict';

const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..');
const Sim = require(path.join(root, 'orbit_sim.js'));
const GravitySim = require(path.join(root, 'gravity_sim.js'));
const World = require(path.join(root, 'orbit_world.js'));
const PlanetGravity = require(path.join(root, 'planet_gravity.js'));
const TradeArcs = require(path.join(root, 'trade_arcs.js'));

let checks = 0;
function check(name, fn) { fn(); checks += 1; console.log('ok - ' + name); }

/* the page's field for a trade world: planets at their seeded wells, static */
function fieldFor(trade) {
	const count = trade.planetCount || World.PLANETS;
	const g = new GravitySim(trade.worldW, trade.worldH);
	g.setPlanets(count, trade.planetX, trade.planetY, trade.planetR,
		trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
	const strength = new Float64Array(GravitySim.MAX_BODIES);
	/* the page's default universe: only the first `tradePlanetLimit` planets
	 * pull (26 classic, 104 periodic); the rest carry no gravity */
	const inPlay = Math.min(count, trade.tradePlanetLimit || count);
	for (let i = 0; i < inPlay; i++) strength[i] = PlanetGravity.gravity(trade.seed, i);
	const fill = (t, x, y, c) => {
		for (let i = 0; i < c; i++) { x[i] = trade.planetX[i]; y[i] = trade.planetY[i]; }
	};
	g.setField(count, trade.planetR, strength, fill, true);
	if (trade.periodic) g.setPeriodic(true);
	g.setScales(1, 1);
	return g;
}

function curvesWorld(seed, options) {
	const trade = new Sim(seed, Object.assign({ tradeLaw: Sim.LAW_CURVES }, options || {}));
	trade.setArcSampler(fieldFor(trade));
	return trade;
}

/* a job for every current partner link, departing now */
function eachLink(trade, fn) {
	for (let p = 0; p < trade.portCount; p++) {
		for (let k = 0; k < trade.partnerCount[p]; k++) {
			const q = trade.partners[p * Sim.MAX_LINKS + k];
			const t = trade.t;
			const x = trade.portX(p, t);
			const y = trade.portY(p, t);
			const lineTime = trade.solveRendezvous(x, y, q, t, trade.shipSpeed[p]) - t;
			fn(p, q, x, y, t, lineTime);
		}
	}
}

function minImage(d, period) { return d - period * Math.round(d / period); }

function fingerprint(trade) {
	return JSON.stringify({
		t: trade.t, ports: trade.portCount, delivered: trade.delivered,
		built: trade.coloniesBuilt, rand: trade.rand.getState ? trade.rand.getState() : null,
		arrive: Array.from(trade.shipArrive.subarray(0, trade.portCount)),
		curved: Array.from(trade.shipCurved.subarray(0, trade.portCount)),
		state: Array.from(trade.shipState.subarray(0, trade.portCount)),
		trade: Array.from(trade.portTrade.subarray(0, trade.portCount)),
		pop: trade.colonies.slice(0, trade.portCount).map(c => c ? c.pop : 0)
	});
}

check('solved arcs start on the port, meet the moving port, and clear every core', () => {
	let solved = 0;
	let tried = 0;
	for (const seed of [1, 2, 42]) {
		const trade = curvesWorld(seed);
		trade.advanceTo(120);
		const n = trade.planetCount || World.PLANETS;
		eachLink(trade, (p, q, x, y, t, lineTime) => {
			tried += 1;
			if (!trade.solvePortArc(x, y, q, t, trade.shipSpeed[p])) return;
			solved += 1;
			const s = trade.arcSolver;
			assert.ok(s.n >= 2 && s.n <= TradeArcs.MAX_SAMPLES, 'sample count ' + s.n);
			assert.strictEqual(s.x[0], x);
			assert.strictEqual(s.y[0], y);
			assert.ok(Number.isFinite(s.time) && s.time > 0, 'flight time ' + s.time);
			const tx = trade.portX(q, t + s.time), ty = trade.portY(q, t + s.time);
			const miss = Math.hypot(s.endX - tx, s.endY - ty);
			assert.ok(miss <= TradeArcs.HIT_TOL + 1e-6, 'meets the port: miss ' + miss);
			for (let i = 0; i < s.n; i++) {
				assert.ok(Number.isFinite(s.x[i]) && Number.isFinite(s.y[i]), 'finite sample');
				for (let j = 0; j < n; j++) {
					const d = Math.hypot(trade.planetX[j] - s.x[i], trade.planetY[j] - s.y[i]);
					assert.ok(d >= trade.planetR[j] + TradeArcs.CORE_MARGIN - 1e-9,
						'sample ' + i + ' inside planet ' + j);
				}
			}
		});
	}
	console.log('   arcs ' + solved + ' / ' + tried + ' links (' + (100 * solved / tried).toFixed(0) + ' %)');
	/* round 3 defaults (pull ×4 of round 2, economy launch with 0.2 spare):
	 * deep wells leave ~45 % of port links ballistic (round 2 had ~75 %) */
	assert.ok(solved / tried >= 0.35, 'enough links fly an arc: ' + solved + ' / ' + tried);
});

check('a solve is pure and never draws from the trade random stream', () => {
	const trade = curvesWorld(42);
	trade.advanceTo(90);
	let compared = 0;
	eachLink(trade, (p, q, x, y, t, lineTime) => {
		const before = trade.rand.getState();
		const ok = trade.solveArc(x, y, q, t, trade.shipSpeed[p], lineTime);
		assert.deepStrictEqual(trade.rand.getState(), before, 'no draw');
		if (!ok || compared >= 8) return;
		const s = trade.arcSolver;
		const first = { n: s.n, time: s.time, x: Array.from(s.x.subarray(0, s.n)), y: Array.from(s.y.subarray(0, s.n)) };
		assert.ok(trade.solveArc(x, y, q, t, trade.shipSpeed[p], lineTime));
		assert.deepStrictEqual({ n: s.n, time: s.time, x: Array.from(s.x.subarray(0, s.n)),
			y: Array.from(s.y.subarray(0, s.n)) }, first);
		compared += 1;
	});
	assert.ok(compared > 0);
});

check('curves: one jump equals small chunks; departures ride arcs', () => {
	const a = curvesWorld(7);
	const b = curvesWorld(7);
	a.advanceTo(240);
	for (let t = 0.7; t < 240; t += 0.7) b.advanceTo(t);
	b.advanceTo(240);
	assert.strictEqual(fingerprint(a), fingerprint(b));
	let curved = 0;
	for (let s = 0; s < a.portCount; s++) curved += a.shipCurved[s];
	assert.ok(curved > 0, 'some ships fly arcs');
});

check('curves without a sampler (or on a moving field) is the lines world', () => {
	const lines = new Sim(11);
	const bare = new Sim(11, { tradeLaw: Sim.LAW_CURVES });
	const moving = new Sim(11, { tradeLaw: Sim.LAW_CURVES });
	moving.setArcSampler({ fieldStatic: false, fieldAt() { throw new Error('never sampled'); } });
	lines.advanceTo(200);
	bare.advanceTo(200);
	moving.advanceTo(200);
	assert.strictEqual(fingerprint(bare), fingerprint(lines));
	assert.strictEqual(fingerprint(moving), fingerprint(lines));
	const curves = curvesWorld(11);
	curves.advanceTo(200);
	assert.notStrictEqual(fingerprint(curves), fingerprint(lines), 'the law changes event times');
});

check('the drawing cache re-solves a flight to the identical arc', () => {
	const trade = curvesWorld(3);
	trade.advanceTo(150);
	let seen = 0;
	for (let s = 0; s < trade.portCount; s++) {
		const n = trade.shipArc(s);
		if (n === 0) continue;
		const xs = Array.from(trade.arcX[s].subarray(0, n));
		const end = trade.arcEnd[s];
		trade.arcKeyDepart[s] = NaN; // as after a restore
		assert.strictEqual(trade.shipArc(s), n);
		assert.deepStrictEqual(Array.from(trade.arcX[s].subarray(0, n)), xs);
		assert.strictEqual(trade.arcEnd[s], end);
		assert.ok(Math.abs(trade.shipDepart[s] + end - trade.shipArrive[s]) < 1e-9, 'arc time = event time');
		seen += 1;
	}
	assert.ok(seen > 0, 'ships in flight on arcs');
});

check('cadence parity: median curves / lines flight time within 0.6–1.6×', () => {
	const ratios = [];
	for (const seed of [1, 2, 3, 4, 5, 6]) {
		const trade = curvesWorld(seed);
		trade.advanceTo(60);
		eachLink(trade, (p, q, x, y, t, lineTime) => {
			if (trade.solveArc(x, y, q, t, trade.shipSpeed[p], lineTime)) {
				ratios.push(trade.arcSolver.time / lineTime);
			}
		});
	}
	ratios.sort((a, b) => a - b);
	const median = ratios[ratios.length >> 1];
	console.log('   ratio min ' + ratios[0].toFixed(2) + ' · median ' + median.toFixed(2) +
		' · max ' + ratios[ratios.length - 1].toFixed(2) + ' (' + ratios.length + ' arcs)');
	assert.ok(median >= 0.6 && median <= 1.6, 'median ' + median);
});

check('a capture round-trips curved flights; a pre-0.8.9 capture flies on as lines', () => {
	const Maps = require(path.join(root, 'saved_map.js'));
	const SKIP = Maps.TRADE_SKIP;
	/* the trade half of captureState / applyState */
	function capture(trade) {
		return JSON.parse(JSON.stringify({
			trade: Maps.packData(trade, SKIP),
			events: ['time', 'kind', 'ref', 'revision'].map(k => Maps.packData(trade.events[k])),
			size: trade.events.size,
			rand: trade.rand.getState(),
			colonies: Maps.packData(trade.colonies)
		}));
	}
	function restore(trade, state) {
		trade.rand.setState(state.rand);
		Maps.unpackData(trade, state.trade, SKIP);
		trade.restoredArcs();
		['time', 'kind', 'ref', 'revision'].forEach((k, i) => {
			trade.events[k] = Maps.unpackData(trade.events[k], state.events[i]);
		});
		trade.events.size = state.size;
		trade.colonies = Maps.unpackData(trade.colonies, state.colonies);
	}
	const live = curvesWorld(42);
	live.advanceTo(480);
	const state = capture(live);
	assert.ok('shipCurved' in state.trade, 'curved flags are saved');
	for (const key of SKIP) assert.ok(!(key in state.trade), 'never saved: ' + key);
	/* restored into a sim that has run elsewhere: its drawing cache is stale */
	const back = curvesWorld(42);
	back.advanceTo(30);
	for (let s = 0; s < back.shipCount; s++) back.shipArc(s);
	restore(back, state);
	let curved = 0;
	for (let s = 0; s < back.shipCount; s++) {
		if (back.shipState[s] !== 1 || !back.shipCurved[s]) continue;
		curved += 1;
		const n = back.shipArc(s);
		assert.strictEqual(n, live.shipArc(s), 'restored arc length');
		assert.strictEqual(back.arcX[s][n - 1], live.arcX[s][n - 1], 'restored arc end');
	}
	assert.ok(curved > 0, 'curved flights in the capture');
	back.advanceTo(600);
	live.advanceTo(600);
	assert.strictEqual(fingerprint(back), fingerprint(live), 'restored world continues identically');
	/* an older capture has no flags: unpack drops the array, restore rebuilds it */
	const old = capture(curvesWorld(42));
	delete old.trade.shipCurved;
	const legacy = curvesWorld(42);
	restore(legacy, old);
	assert.ok(legacy.shipCurved instanceof Uint8Array);
	for (let s = 0; s < legacy.shipCount; s++) assert.strictEqual(legacy.shipArc(s), 0);
	legacy.advanceTo(600);
});

check('planet law: cached arcs equal fresh solves; one jump equals chunks; a gravity edit flushes', () => {
	const a = curvesWorld(42, { tradeLaw: Sim.LAW_PLANETS });
	const b = curvesWorld(42, { tradeLaw: Sim.LAW_PLANETS });
	a.advanceTo(300);
	for (let t = 0; t < 300; t += 7) b.advanceTo(t);
	b.advanceTo(300);
	assert.strictEqual(fingerprint(a), fingerprint(b), 'chunked planet world diverged');
	assert.ok(a.arcStats.cacheHits > 0, 'links reuse cached arcs');
	let curved = 0;
	for (let s = 0; s < a.shipCount; s++) if (a.shipState[s] === 1 && a.shipCurved[s] === 2) curved++;
	assert.ok(curved > 0, 'planet-law flights in the air');
	/* a fresh sim solves every link anew: same arcs as the cached ones */
	const fresh = curvesWorld(42, { tradeLaw: Sim.LAW_PLANETS });
	for (const [key, entry] of a.arcCache) {
		const cls = Sim.SPEED_CLASSES[key % 4];
		const ij = Math.floor(key / 4);
		const again = fresh.planetArc(Math.floor(ij / 192), ij % 192, cls);
		assert.strictEqual(again === null, entry === null, 'cache sign');
		if (entry) assert.strictEqual(again.time, entry.time, 'cached arc time');
	}
	/* a strength edit changes the field identity: the cache is rebuilt */
	const links = a.arcCache.size;
	const st = a.arcSampler.strength;
	let body = 0;
	while (!(st[body] > 0)) body++;
	st[body] *= 1.5;
	a.planetArc(1, 2, Sim.SPEED_CLASSES[1]);
	assert.ok(a.arcCache.size < links, 'cache flushed on a field change');
});

check('arcs obey the game field: every sample accelerates by ACCEL · pull · fieldAt', () => {
	for (const [law, pull] of [[Sim.LAW_PLANETS, 1], [Sim.LAW_PLANETS, 2], [Sim.LAW_CURVES, 1]]) {
		const trade = curvesWorld(7, { tradeLaw: law });
		trade.setArcTuning(pull, 1);
		trade.advanceTo(200);
		const accel = TradeArcs.ACCEL * trade.arcPull;
		const dt = TradeArcs.DT_ARC;
		const field = { ax: 0, ay: 0 };
		const paths = [];
		if (law === Sim.LAW_PLANETS) {
			for (const entry of trade.arcCache.values()) if (entry) paths.push([entry.x, entry.y, entry.n]);
		} else {
			for (let s = 0; s < trade.shipCount; s++) {
				const n = trade.shipArc(s);
				if (n > 3 && trade.shipCurved[s] === 1) paths.push([trade.arcX[s], trade.arcY[s], n]);
			}
		}
		assert.ok(paths.length > 5, law + ': arcs to check');
		let worst = 0, peak = 0;
		for (const [xs, ys, n] of paths) {
			/* the last sample is the interpolated meeting, a partial step */
			for (let i = 1; i < n - 2; i++) {
				const ax = (xs[i + 1] - 2 * xs[i] + xs[i - 1]) / (dt * dt);
				const ay = (ys[i + 1] - 2 * ys[i] + ys[i - 1]) / (dt * dt);
				trade.arcSampler.fieldAt(xs[i], ys[i], field);
				const ex = field.ax * accel, ey = field.ay * accel;
				worst = Math.max(worst, Math.hypot(ax - ex, ay - ey));
				peak = Math.max(peak, Math.hypot(ex, ey));
			}
		}
		console.log('   ' + law + ' pull ×' + pull + ': ' + paths.length + ' arcs · worst deviation ' +
			worst.toFixed(3) + ' of peak ' + peak.toFixed(2) + ' px/min²');
		/* Float32 drawing samples: the second difference carries ~1e-2 noise */
		assert.ok(worst < Math.max(0.05, peak * 0.01), law + ': arc does not follow the field');
	}
});

check('a periodic world wraps arcs across the seam', () => {
	const trade = curvesWorld(5, { periodic: true });
	trade.advanceTo(60);
	let solved = 0;
	let crossed = 0;
	eachLink(trade, (p, q, x, y, t, lineTime) => {
		if (!trade.solveArc(x, y, q, t, trade.shipSpeed[p], lineTime)) return;
		solved += 1;
		const s = trade.arcSolver;
		const tx = trade.portX(q, t + s.time), ty = trade.portY(q, t + s.time);
		const miss = Math.hypot(minImage(s.endX - tx, trade.worldW), minImage(s.endY - ty, trade.worldH));
		assert.ok(miss <= TradeArcs.HIT_TOL + 1e-6, 'periodic miss ' + miss);
		for (let i = 1; i < s.n; i++) {
			/* unwrapped samples: no step jumps by a world period */
			assert.ok(Math.hypot(s.x[i] - s.x[i - 1], s.y[i] - s.y[i - 1]) < 50, 'continuous');
		}
		if (s.x.subarray(0, s.n).some(v => v < 0 || v >= trade.worldW) ||
			s.y.subarray(0, s.n).some(v => v < 0 || v >= trade.worldH)) crossed += 1;
	});
	console.log('   periodic arcs ' + solved + ', crossing a seam ' + crossed);
	assert.ok(solved > 0, 'periodic links fly arcs');
});

console.log('TRADE ARCS OK · ' + checks + ' checks');
