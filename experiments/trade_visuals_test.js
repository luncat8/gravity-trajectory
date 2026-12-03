/*
 * Visual-only background trade (0.8.9): three-stage trips, bent/flock caches,
 * timing law (§1), bounded work and storage (§4), independent visual RNG, and
 * the discovery flash. The economy must be byte-identical with visuals on.
 *
 * Run: node experiments/trade_visuals_test.js
 */
'use strict';

const assert = require('assert');
const tv = require('../trade_visuals.js');
const OrbitSim = require('../orbit_sim.js');

const PLANETS = 192;
let checks = 0;
function check(name, fn) {
	fn();
	checks++;
	console.log('ok - ' + name);
}

function facts(g) {
	const planetG = new Float64Array(PLANETS);
	planetG.fill(g === undefined ? 1 : g);
	return { planetG };
}

function flyingShip(sim) {
	for (let i = 0; i < sim.shipCount; i++) {
		if (sim.shipState[i] === 1) return i;
	}
	return -1;
}

function pathLength(pts, count) {
	let len = 0;
	for (let i = 1; i < count; i++) {
		len += Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]);
	}
	return len;
}

/* the point at arc length s along a polyline — independent of the trip's
 * own time table */
function pointAtArc(path, s) {
	let acc = 0;
	for (let i = 1; i < path.count; i++) {
		const x0 = path.pts[(i - 1) * 2];
		const y0 = path.pts[(i - 1) * 2 + 1];
		const x1 = path.pts[i * 2];
		const y1 = path.pts[i * 2 + 1];
		const d = Math.hypot(x1 - x0, y1 - y0);
		if (acc + d >= s) {
			const f = d > 0 ? (s - acc) / d : 0;
			return { x: x0 + (x1 - x0) * f, y: y0 + (y1 - y0) * f };
		}
		acc += d;
	}
	return { x: path.pts[(path.count - 1) * 2], y: path.pts[(path.count - 1) * 2 + 1] };
}

function activeAgents(v) {
	const list = v.agents();
	if (!list) return 0;
	let n = 0;
	for (let i = 0; i < list.count; i++) if (list.state[i]) n++;
	return n;
}

function snapCounter() {
	const snap = {
		revision: 1,
		worldW: 0,
		worldH: 0,
		phiCalls: 0,
		samplePhi(x, y, scale) {
			snap.phiCalls++;
			return -400000 * scale / Math.max(60, Math.hypot(x - 800, y - 500));
		},
		sample(x, y, scale, out) {
			out.ax = 0;
			out.ay = 0;
			return out;
		}
	};
	return snap;
}

function field(snap) {
	return { snapshot: () => snap, scale: () => 1 };
}

/* ── lifecycle: off and lines allocate nothing, touch nothing ── */

check('off and lines allocate no pool and never consume sim.rand', () => {
	for (const mode of ['off', 'lines']) {
		const v = tv.create();
		v.setMode(mode);
		const sim = new OrbitSim(7);
		sim.advanceTo(420);
		for (let f = 0; f < 10; f++) {
			sim.step(0.5);
			const before = sim.rand.getState();
			v.tick(sim, 1000 + f);
			v.observe(sim, flyingShip(sim));
			assert.strictEqual(sim.rand.getState(), before,
				'visuals consumed sim.rand');
		}
		assert.strictEqual(v.stats().pool, false);
		assert.strictEqual(v.move(0, sim.t, { x: 0, y: 0, angle: 0 }), false);
		assert.strictEqual(v.route(0), null);
	}
});

check('mode switch and reset clear visuals, never the event heap', () => {
	const v = tv.create();
	v.setFacts(facts());
	v.setMode('flock');
	const sim = new OrbitSim(7);
	sim.advanceTo(420);
	const queue = sim.events;
	const ship = flyingShip(sim);
	for (let f = 0; f < 8; f++) {
		sim.step(0.5);
		v.tick(sim, 1000 + f * 16.7);
		v.observe(sim, ship);
	}
	v.setMode('lines');
	assert.strictEqual(v.stats().pool, false);
	assert.strictEqual(v.stats().flashPending, 0);
	assert.strictEqual(v.stats().flashActive, 0);
	v.setMode('bent');
	for (let f = 0; f < 4; f++) {
		sim.step(0.5);
		v.tick(sim, 2000 + f * 16.7);
		v.observe(sim, ship);
	}
	v.reset(sim.seed);
	assert.strictEqual(v.stats().cache, 0);
	assert.strictEqual(v.stats().flashPending, 0);
	assert.strictEqual(sim.events, queue, 'visuals replaced the event heap');
});

/* ── §1 timing: endpoints, constant speed without a map, waiting, fitting ── */

check('no-map bent trip: exact endpoints, constant speed, no teleport', () => {
	const v = tv.create();
	/* near-zero gravity keeps the bend negligible, so chord ≈ arc length */
	v.setFacts(facts(0.0001));
	v.setMode('bent');
	const sim = new OrbitSim(7);
	sim.advanceTo(420);
	const ship = flyingShip(sim);
	for (let f = 0; f < 6; f++) {
		sim.step(0.5);
		v.tick(sim, 1000 + f * 16.7);
		v.observe(sim, ship);
	}
	const info = v.tripInfo(ship);
	assert.ok(info && info.state === tv.TRIP_READY, 'trip ready');
	assert.strictEqual(info.park, 0, 'constant speed fits the span exactly');
	assert.ok(info.entry.kind === tv.KIND_BENT);
	assert.ok(info.midCount >= 3, 'the middle leg exists');
	const out = { x: 0, y: 0, angle: 0 };
	assert.ok(v.move(ship, sim.shipDepart[ship], out));
	assert.strictEqual(out.x, sim.shipStartX[ship]);
	assert.strictEqual(out.y, sim.shipStartY[ship]);
	assert.ok(v.move(ship, sim.shipArrive[ship], out));
	assert.ok(Math.hypot(out.x - sim.shipAimX[ship], out.y - sim.shipAimY[ship]) < 1e-9);

	/* constant speed in arc length: at fraction τ of the span the marker sits
	 * at arc fraction τ of the route polyline (independent cross-check) */
	const path = v.route(ship);
	const total = pathLength(path.pts, path.count);
	for (const frac of [0.1, 0.25, 0.5, 0.75, 0.99]) {
		v.move(ship, sim.shipDepart[ship] + info.span * frac, out);
		const want = pointAtArc(path, frac * total);
		const err = Math.hypot(out.x - want.x, out.y - want.y);
		assert.ok(err < total * 1e-6, 'arc position at ' + frac + ' off by ' + err);
	}
	/* bounded steps between adjacent samples: no teleport, no seam jump */
	let prevX = 0;
	let prevY = 0;
	let worst = 0;
	for (let i = 0; i <= 40; i++) {
		v.move(ship, sim.shipDepart[ship] + i * info.span / 40, out);
		if (i > 0) worst = Math.max(worst, Math.hypot(out.x - prevX, out.y - prevY));
		prevX = out.x;
		prevY = out.y;
	}
	assert.ok(worst < total / 40 * 2.5, 'no jump between samples: ' + worst.toFixed(1));
});

check('field map: sampled once at build; stale revision rebuilds new flights only', () => {
	const snap = snapCounter();
	const v = tv.create();
	v.setFacts(facts());
	v.setField(field(snap));
	v.setMode('bent');
	const sim = new OrbitSim(7);
	sim.advanceTo(420);
	snap.worldW = sim.worldW;
	snap.worldH = sim.worldH;
	const ship = flyingShip(sim);
	for (let f = 0; f < 6; f++) {
		sim.step(0.5);
		v.tick(sim, 1000 + f * 16.7);
		v.observe(sim, ship);
	}
	const info = v.tripInfo(ship);
	assert.ok(info && info.state === tv.TRIP_READY);
	assert.ok(snap.phiCalls > 0, 'the build sampled the map');
	assert.ok(snap.phiCalls <= tv.PATH_POINTS + 8, 'bounded samples per build: ' + snap.phiCalls);
	/* cache hits and repeated flights never touch the map again */
	const built = snap.phiCalls;
	for (let f = 0; f < 20; f++) {
		sim.step(0.5);
		v.tick(sim, 2000 + f * 16.7);
		v.observe(sim, ship);
	}
	assert.strictEqual(snap.phiCalls, built, 'per-frame field sampling');
	/* the time table varies: the potential profile bent the speeds */
	const times = info.times;
	let spread = 0;
	for (let i = 2; i < info.midCount; i++) {
		spread = Math.max(spread, Math.abs(
			(times[i + 1] - times[i]) - (times[i] - times[i - 1])));
	}
	assert.ok(spread > 1e-6, 'speed profile varies along the middle leg');
	/* an in-flight route never changes under it */
	const frozen = Array.from(v.route(ship).pts.slice(0, 64));
	snap.revision = 2;
	snap.phiCalls = 0;
	for (let f = 0; f < 4; f++) {
		sim.step(0.5);
		v.tick(sim, 3000 + f * 16.7);
	}
	const now = v.route(ship).pts;
	for (let i = 0; i < 64; i++) assert.strictEqual(now[i], frozen[i], 'frozen flight path');
	assert.strictEqual(snap.phiCalls, 0, 'a stale revision never samples on a tick');
});

check('a slow (uphill) middle leg compresses; a fast one parks, never late', () => {
	const sim = new OrbitSim(7);
	sim.advanceTo(420);
	const ship = flyingShip(sim);
	const from = sim.portPlanet[sim.shipDock[ship]];
	const to = sim.portPlanet[sim.shipTarget[ship]];
	/* a gradient along the leg itself, so the middle leg saturates slow/fast
	 * regardless of how the pair sits on the map */
	const lxRaw = sim.planetX[to] - sim.planetX[from];
	const lyRaw = sim.planetY[to] - sim.planetY[from];
	const lNorm = Math.max(1e-6, Math.hypot(lxRaw, lyRaw));
	const lx = lxRaw / lNorm;
	const ly = lyRaw / lNorm;
	const makeField = sign => ({
		revision: 1,
		worldW: sim.worldW,
		worldH: sim.worldH,
		samplePhi(x, y) { return sign * 60000 * (x * lx + y * ly); },
		sample(x, y, s, out) { out.ax = 0; out.ay = 0; return out; }
	});

	/* slow: total exceeds the span → compressed to fit, park = 0 */
	const slow = tv.create();
	slow.setFacts(facts());
	slow.setField(field(makeField(1)));
	slow.setMode('bent');
	for (let f = 0; f < 6; f++) {
		sim.step(0.5);
		slow.tick(sim, 1000 + f * 16.7);
		slow.observe(sim, ship);
	}
	const slowInfo = slow.tripInfo(ship);
	assert.strictEqual(slowInfo.state, tv.TRIP_READY);
	assert.strictEqual(slowInfo.park, 0, 'late leg compresses instead of parking');
	assert.ok(Math.abs(slowInfo.times[slowInfo.vertCount - 1] - slowInfo.span) < 1e-9,
		'compressed trip still ends exactly at arrival');
	const out = { x: 0, y: 0, angle: 0 };
	assert.ok(slow.move(ship, sim.shipArrive[ship], out));
	assert.ok(Math.hypot(out.x - sim.shipAimX[ship], out.y - sim.shipAimY[ship]) < 1e-9);

	/* fast: total drops below the span → park on the destination planet */
	const fast = tv.create();
	fast.setFacts(facts());
	fast.setField(field(makeField(-1)));
	fast.setMode('bent');
	for (let f = 0; f < 6; f++) {
		sim.step(0.5);
		fast.tick(sim, 2000 + f * 16.7);
		fast.observe(sim, ship);
	}
	const fastInfo = fast.tripInfo(ship);
	assert.strictEqual(fastInfo.state, tv.TRIP_READY);
	assert.strictEqual(fastInfo.park, 1, 'early middle leg parks on the planet');
	const parkFrom = fastInfo.times[fastInfo.midCount];
	const parkTo = fastInfo.times[fastInfo.midCount + 1];
	assert.ok(parkTo > parkFrom + 1e-6, 'the park window is open');
	/* inside the park window the marker sits still on the destination anchor */
	fast.move(ship, sim.shipDepart[ship] + parkFrom + (parkTo - parkFrom) * 0.5, out);
	const px = out.x;
	const py = out.y;
	fast.move(ship, sim.shipDepart[ship] + parkFrom + (parkTo - parkFrom) * 0.9, out);
	assert.ok(Math.hypot(out.x - px, out.y - py) < 1e-9, 'parked marker is stationary');
	assert.ok(Math.abs(fastInfo.times[fastInfo.vertCount - 1] - fastInfo.span) < 1e-9,
		'the shuttle still leaves on time; the marker meets it at departure');
});

check('degenerate spans and same-planet legs stay dead, never re-queue', () => {
	const v = tv.create();
	v.setFacts(facts());
	v.setMode('bent');
	const sim = new OrbitSim(7);
	sim.advanceTo(420);
	const ship = flyingShip(sim);
	v.tick(sim, 1000);
	v.observe(sim, ship);
	/* zero span: the shuttle would be undefined; one build tick resolves it */
	const realDepart = sim.shipDepart[ship];
	sim.shipDepart[ship] = sim.shipArrive[ship];
	v.observe(sim, ship);
	v.tick(sim, 1016);
	assert.strictEqual(v.tripInfo(ship).state, tv.TRIP_DEAD, 'zero span dies');
	assert.strictEqual(v.move(ship, sim.t, { x: 0, y: 0, angle: 0 }), false);
	/* same-planet pair: no anchors to aim at */
	sim.shipDepart[ship] = realDepart + 1;
	sim.shipTarget[ship] = sim.shipDock[ship];
	v.observe(sim, ship);
	v.tick(sim, 1033);
	assert.strictEqual(v.tripInfo(ship).state, tv.TRIP_DEAD, 'same planet dies');
	const settled = v.stats();
	v.tick(sim, 1050);
	const after = v.stats();
	assert.strictEqual(after.wait, 0, 'a dead pair never waits for a build');
	assert.strictEqual(after.cache, settled.cache, 'a dead pair never rebuilds');
	assert.strictEqual(v.move(ship, sim.t, { x: 0, y: 0, angle: 0 }), false);
});

/* ── torus: unwrapped construction, wrap only for drawing ── */

check('periodic paths stay in minimum-image unwrapped coordinates', () => {
	const v = tv.create();
	v.setFacts(facts());
	v.setMode('bent');
	const sim = new OrbitSim(7, { periodic: true });
	sim.advanceTo(420);
	const ship = flyingShip(sim);
	for (let f = 0; f < 6; f++) {
		sim.step(0.5);
		v.tick(sim, 1000 + f * 16.7);
		v.observe(sim, ship);
	}
	const path = v.route(ship);
	assert.ok(path, 'periodic trip ready');
	const halfW = sim.worldW / 2;
	const halfH = sim.worldH / 2;
	for (let i = 1; i < path.count; i++) {
		const dx = path.pts[i * 2] - path.pts[i * 2 - 2];
		const dy = path.pts[i * 2 + 1] - path.pts[i * 2 - 1];
		assert.ok(Math.abs(dx) <= halfW + 1e-6 && Math.abs(dy) <= halfH + 1e-6,
			'segment ' + i + ' spans the seam raw: ' + dx + ',' + dy);
	}
	const out = { x: 0, y: 0, angle: 0 };
	assert.ok(v.move(ship, sim.shipArrive[ship], out));
	const ex = out.x - sim.shipAimX[ship];
	const ey = out.y - sim.shipAimY[ship];
	assert.ok(Math.abs(ex - sim.worldW * Math.round(ex / sim.worldW)) < 1e-6,
		'arrival is a min-image of the scheduled port');
	assert.ok(Math.abs(ey - sim.worldH * Math.round(ey / sim.worldH)) < 1e-6);
});

/* ── identity: a reused ship slot never inherits the old path ── */

check('identity is (ship, departure, target): rebuilds, no inheritance', () => {
	const v = tv.create();
	v.setFacts(facts());
	v.setMode('bent');
	const sim = new OrbitSim(7);
	sim.advanceTo(420);
	const ship = flyingShip(sim);
	for (let f = 0; f < 6; f++) {
		sim.step(0.5);
		v.tick(sim, 1000 + f * 16.7);
		v.observe(sim, ship);
	}
	const first = v.tripInfo(ship);
	assert.strictEqual(first.state, tv.TRIP_READY);
	const firstRoute = Array.from(v.route(ship).pts.slice(0, 8));
	/* the slot starts a different flight: another destination planet */
	const dock = sim.shipDock[ship];
	let target = -1;
	for (let p = 0; p < sim.portCount; p++) {
		if (sim.portPlanet[p] !== sim.portPlanet[dock]) { target = p; break; }
	}
	assert.ok(target >= 0, 'a different planet exists');
	sim.shipTarget[ship] = target;
	sim.shipDepart[ship] = sim.t + 5;
	sim.shipArrive[ship] = sim.t + 40;
	sim.shipStartX[ship] = 11;
	sim.shipStartY[ship] = 12;
	sim.shipAimX[ship] = 900;
	sim.shipAimY[ship] = 700;
	v.observe(sim, ship);
	assert.notStrictEqual(v.tripInfo(ship).depart, first.depart);
	for (let f = 0; f < 4; f++) {
		sim.step(0.5);
		v.tick(sim, 2000 + f * 16.7);
		v.observe(sim, ship);
	}
	assert.strictEqual(v.tripInfo(ship).state, tv.TRIP_READY);
	const out = { x: 0, y: 0, angle: 0 };
	v.move(ship, sim.t, out);
	const now = v.route(ship).pts;
	let differs = false;
	for (let i = 0; i < 8; i++) if (now[i] !== firstRoute[i]) differs = true;
	assert.ok(differs, 'the reused slot flies a new path');
});

/* ── §4 bounds: cache, bytes, batch, agent steps ── */

check('cache stays within the §4 caps under many directed pairs', () => {
	const v = tv.create();
	v.setFacts(facts());
	v.setMode('bent');
	const sim = new OrbitSim(7);
	sim.advanceTo(420);
	const ship = flyingShip(sim);
	let built = 0;
	const seen = new Set();
	for (let a = 0; a < sim.portCount && built < 220; a++) {
		for (let b = 0; b < sim.portCount && built < 220; b++) {
			const key = sim.portPlanet[a] * 256 + sim.portPlanet[b];
			if (seen.has(key)) continue;
			seen.add(key);
			sim.shipDock[ship] = a;
			sim.shipTarget[ship] = b;
			sim.shipDepart[ship] = sim.t + built * 0.01;
			sim.shipArrive[ship] = sim.shipDepart[ship] + 30;
			v.observe(sim, ship);
			v.tick(sim, 1000 + built);
			built++;
			const s = v.stats();
			assert.ok(s.cache <= tv.ROUTE_CACHE_CAP, 'cache cap: ' + s.cache);
			assert.ok(s.bytes <= tv.STORAGE_CAP, 'storage cap: ' + s.bytes);
			assert.ok(s.jobs <= 2, 'at most PATH_BATCH jobs wait per flight');
		}
	}
	assert.ok(built >= 180, 'the fixture exercised many pairs: ' + built);
	assert.ok(v.stats().cache > 60, 'cache held many routes before eviction');
});

check('tick work is bounded by the §4 step budget', () => {
	const v = tv.create();
	v.setFacts(facts());
	v.setMode('flock');
	const sim = new OrbitSim(7);
	sim.advanceTo(420);
	const ship = flyingShip(sim);
	let maxSteps = 0;
	let now = 1000;
	for (let f = 0; f < 400; f++) {
		sim.step(0.5);
		v.tick(sim, now);
		v.observe(sim, ship);
		maxSteps = Math.max(maxSteps, v.stats().steps);
		now += 16.7;
	}
	assert.ok(maxSteps <= tv.FRAME_STEP_CAP, 'agent steps per tick: ' + maxSteps);
	assert.ok(v.stats().cache <= tv.ROUTE_CACHE_CAP);
	assert.ok(v.stats().bytes <= tv.STORAGE_CAP);
});

/* ── economy parity: visuals read, never write ── */

check('heavy visual activity leaves the economy byte-identical', () => {
	const control = new OrbitSim(7);
	const visual = new OrbitSim(7);
	const v = tv.create();
	v.setFacts(facts());
	const snap = snapCounter();
	v.setField(field(snap));
	v.setMode('flock');
	control.advanceTo(420);
	visual.advanceTo(420);
	const ship = flyingShip(visual);
	let now = 1000;
	for (const t of [421, 600, 900, 1500]) {
		control.advanceTo(t);
		visual.advanceTo(t);
		for (let f = 0; f < 30; f++) {
			v.tick(visual, now);
			if (ship >= 0) v.observe(visual, ship);
			now += 16.7;
		}
	}
	const pick = s => JSON.stringify([
		s.t, s.delivered, s.coloniesBuilt, s.maxAimError,
		s.rand.getState(),
		Array.from(s.shipState), Array.from(s.shipDepart), Array.from(s.shipArrive),
		Array.from(s.portTrade), Array.from(s.planetState)
	]);
	assert.strictEqual(pick(visual), pick(control), 'visuals mutated economic state');
});

/* ── §3 flock: success cache reuse, failure recycle, flash ── */

check('a flock success is cached, reused by new flights, flashed once', () => {
	const v = tv.create();
	v.setFacts(facts(0.0001));
	v.setMode('flock');
	const sim = new OrbitSim(7);
	sim.advanceTo(420);
	const ship = flyingShip(sim);
	let now = 1000;
	let flashDue = -1;
	for (let f = 0; f < 900; f++) {
		sim.step(0.5);
		v.tick(sim, now);
		v.observe(sim, ship);
		if (flashDue < 0 && v.stats().flockRoutes >= 1) flashDue = now + 1000;
		now += 16.7;
		if (flashDue >= 0 && f > 2 && now > flashDue) break;
	}
	assert.ok(flashDue >= 0, 'an agent cached a success');
	assert.ok(v.stats().flashPending >= 1, 'the discovery flash was queued');
	/* the flash lands ~1 s later on the presentation clock, then ends */
	v.tick(sim, flashDue + 50);
	assert.ok(v.stats().flashActive >= 1, 'flash activates after the delay');
	v.tick(sim, flashDue + 300);
	assert.ok(v.flashCount() >= 1);
	const alpha = v.flashAlpha(0);
	assert.ok(alpha > 0 && alpha <= 1, 'flash alpha envelope: ' + alpha);
	const path = v.flashPath(0);
	assert.ok(path && path.count >= 2, 'the flash highlights the route');
	v.tick(sim, flashDue + 50 + 900);
	assert.strictEqual(v.flashAlpha(0), 0, 'the highlight fades out');
	v.tick(sim, flashDue + 50 + 1700 + 100);
	assert.strictEqual(v.stats().flashActive, 0, 'flash is brief and once');
	v.tick(sim, flashDue + 5000);
	assert.strictEqual(v.stats().flashActive, 0, 'the flash never returns');

	/* a new flight on the same pair reuses the success without reintegration */
	const flockBefore = v.stats().flockRoutes;
	const agentsBefore = activeAgents(v);
	sim.shipDepart[ship] = sim.t + 10;
	sim.shipArrive[ship] = sim.t + 60;
	v.observe(sim, ship);
	for (let f = 0; f < 4; f++) {
		v.tick(sim, now + f * 16.7);
		v.observe(sim, ship);
	}
	const info = v.tripInfo(ship);
	assert.strictEqual(info.state, tv.TRIP_READY);
	assert.strictEqual(info.entry.kind, tv.KIND_FLOCK, 'new flight reuses the cached success');
	assert.strictEqual(v.stats().flockRoutes, flockBefore, 'no reintegration on reuse');
	assert.ok(activeAgents(v) <= agentsBefore + 2, 'reuse spawns no extra swarm');
	assert.strictEqual(v.stats().flashPending, 0, 'no flash on a cache hit');
});

check('failed explorers fade and recycle; no route for the unreachable pair', () => {
	const v = tv.create();
	v.setFacts(facts(0.0001));
	v.setMode('flock');
	/* a long strip: the far pair is out of reach before MAX_AGE */
	const sim = new OrbitSim(7, { width: 4800, height: 1000, planets: 48 });
	sim.advanceTo(420);
	let a = -1;
	let b = -1;
	for (let i = 0; i < sim.portCount && a < 0; i++) {
		for (let j = i + 1; j < sim.portCount; j++) {
			const pi = sim.portPlanet[i];
			const pj = sim.portPlanet[j];
			if (Math.hypot(sim.planetX[pi] - sim.planetX[pj],
				sim.planetY[pi] - sim.planetY[pj]) > 3000) {
				a = i;
				b = j;
				break;
			}
		}
	}
	assert.ok(a >= 0, 'the strip has a far port pair');
	/* craft one long flight so the explorer request names that pair */
	const ship = flyingShip(sim);
	sim.shipDock[ship] = a;
	sim.shipTarget[ship] = b;
	sim.shipDepart[ship] = sim.t;
	sim.shipArrive[ship] = sim.t + 400;
	sim.shipStartX[ship] = sim.portX(a, sim.t);
	sim.shipStartY[ship] = sim.portY(a, sim.t);
	sim.shipAimX[ship] = sim.shipStartX[ship] + 3500;
	sim.shipAimY[ship] = sim.shipStartY[ship];
	const base = sim.t;
	let now = 1000;
	let sawAgent = false;
	for (let f = 0; f < 220; f++) {
		sim.t = base + f; /* advance the visual clock without running events */
		v.tick(sim, now);
		v.observe(sim, ship);
		now += 16.7;
		if (activeAgents(v) > 0) sawAgent = true;
	}
	assert.ok(sawAgent, 'an explorer launched');
	const info = v.tripInfo(ship);
	assert.ok(info.state === tv.TRIP_READY, 'the flight fell back to a built route');
	assert.notStrictEqual(info.entry.kind, tv.KIND_FLOCK,
		'no flock route was cached for the unreachable pair');
	assert.strictEqual(v.stats().flockRoutes, 0, 'no successes happened anywhere');
	assert.strictEqual(v.stats().flashPending + v.stats().flashActive, 0,
		'no success, no flash');
	assert.strictEqual(activeAgents(v), 0, 'the failed explorer faded out');
});

check('reduced motion keeps successes but schedules no flash', () => {
	const v = tv.create();
	v.setFacts(facts(0.0001));
	v.setMode('flock');
	v.setReducedMotion(true);
	const sim = new OrbitSim(7);
	sim.advanceTo(420);
	const ship = flyingShip(sim);
	let now = 1000;
	for (let f = 0; f < 900; f++) {
		sim.step(0.5);
		v.tick(sim, now);
		v.observe(sim, ship);
		now += 16.7;
		if (v.stats().flockRoutes >= 1) break;
	}
	assert.ok(v.stats().flockRoutes >= 1, 'a success still caches under reduced motion');
	assert.strictEqual(v.stats().flashPending, 0, 'reduced motion schedules no flash');
	assert.strictEqual(v.stats().flashActive, 0);
	/* an unscheduled flash cancels on reset even when motion is allowed */
	v.setReducedMotion(false);
	v.reset(sim.seed);
	assert.strictEqual(v.stats().flashPending, 0);
	assert.strictEqual(v.stats().flashActive, 0);
});

check('a narrower universe (planet mask) keeps visuals read-only', () => {
	const mask = new Uint8Array(PLANETS);
	mask.fill(1, 0, 13);
	const control = new OrbitSim(7);
	const visual = new OrbitSim(7);
	const v = tv.create();
	v.setFacts(facts());
	v.setMode('flock');
	control.advanceTo(420);
	visual.advanceTo(420);
	control.setPlanetMask(mask);
	visual.setPlanetMask(mask);
	let now = 1000;
	for (let f = 0; f < 60; f++) {
		visual.step(0.5);
		v.tick(visual, now);
		v.observe(visual, flyingShip(visual));
		now += 16.7;
	}
	control.advanceTo(460);
	visual.advanceTo(460);
	const pick = s => JSON.stringify([
		s.t, s.delivered, s.coloniesBuilt,
		Array.from(s.shipState), Array.from(s.shipDepart), Array.from(s.portTrade)
	]);
	assert.strictEqual(pick(visual), pick(control), 'visuals changed a masked run');
	assert.ok(v.stats().pool);
});

check('zero, negative and strong gravity all build a drawable middle leg', () => {
	for (const g of [0, -1, 50]) {
		const v = tv.create();
		v.setFacts(facts(g));
		v.setMode('bent');
		const sim = new OrbitSim(7);
		sim.advanceTo(420);
		const ship = flyingShip(sim);
		for (let f = 0; f < 5; f++) {
			sim.step(0.5);
			v.tick(sim, 1000 + f * 16.7);
			v.observe(sim, ship);
		}
		const info = v.tripInfo(ship);
		assert.ok(info.state === tv.TRIP_READY, 'g=' + g + ' builds');
		assert.ok(info.midCount >= 3, 'g=' + g + ' has a middle leg');
		const path = v.route(ship);
		assert.ok(path && path.count >= 4, 'g=' + g + ' draws');
	}
});

console.log('TRADE VISUALS OK · ' + checks + ' checks');
