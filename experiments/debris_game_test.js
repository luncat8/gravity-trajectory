/*
 * Debris wear in the game (0.8.8 slice D): the field builds on the first
 * clock step with clean worlds (Capital, A.R.F., starting HQs) and seeded
 * natural levels; one world-clock step no matter how the calls batch; the
 * live wear law (base + gain · capped density); the rebellion spike/plateau
 * and the slow decay back to natural; the forecast helpers' arithmetic and
 * path-mean speed; the soft persistence (pool + RNG + levels ride the
 * run record, recordings omit it); and the torus field on periodic maps.
 *
 * Run: node experiments/debris_game_test.js
 */
'use strict';

const assert = require('assert');
const vm = require('vm');
const path = require('path');
const root = path.join(__dirname, '..');
const World = require(path.join(root, 'orbit_world.js'));
const GravitySim = require(path.join(root, 'gravity_sim.js'));
const GravityGame = require(path.join(root, 'gravity_game.js'));
const GravityMaps = require(path.join(root, 'saved_map.js'));
const OrbitDebrisShapes = require(path.join(root, 'orbit_debris_shapes.js'));
const { loadPage, mapSearch } = require('./dom_stub.js');

const run = (env, expr) => vm.runInContext(expr, env.context);

let checks = 0;
function check(name, fn) { fn(); checks += 1; console.log('ok - ' + name); }

const DT = GravitySim.DT;
const env = loadPage({ search: mapSearch(42), storage: {} });
env.runFrames(2, 16);
assert.ok(run(env, 'careerPaused'), 'the career boots paused');
const market = run(env, 'game.market');
const trade = run(env, 'tradeSim');
const career = run(env, 'game.career');
assert.ok(market && trade && career, 'career page objects');

check('the field builds on the first clock step: clean worlds, seeded levels, flight-area scale', () => {
	assert.strictEqual(market.debris, null, 'no field before the first step');
	GravityGame.advanceDebris(market, trade, 1);
	const field = market.debris;
	assert.ok(field, 'first advance builds the field');
	assert.strictEqual(GravityGame.debrisWearAt(career, 500, 500), 1, 'empty pool reads base');
	const scene = field.scene;
	assert.strictEqual(scene.width, World.AREA_W, 'field spans the flight area');
	assert.strictEqual(scene.height, World.AREA_H);
	/* scene coordinates are world + pad: the halos sit on the planets and
	 * the grid covers the flight area, not the world's top-left corner */
	assert.strictEqual(field.ox, World.AREA_PAD_X);
	assert.strictEqual(field.oy, World.AREA_PAD_Y);
	assert.strictEqual(scene.x[0], trade.planetX[field.planet[0]] + World.AREA_PAD_X, 'halo on its planet');
	assert.strictEqual(scene.y[0], trade.planetY[field.planet[0]] + World.AREA_PAD_Y);
	/* the halo outgrows the well; the core still clears only the well */
	assert.ok(Math.abs(scene.H[0] / scene.clearC[0] - 1.8 / 0.5) < 1e-9, 'halo 1.8 wells, core 0.5 well');
	assert.strictEqual(scene.p.blobR, 0.42, 'game blob radius');
	assert.ok(scene.p.spawnU < scene.p.blobR, 'blobs spawn inside their own reach of the planet');
	/* the wind strips light planets' debris more: grip grows with the well */
	let light = 0, heavy = 0;
	for (let k = 0; k < scene.count; k++) {
		assert.ok(scene.grip[k] >= 0.25 && scene.grip[k] <= 1.1, 'grip in range: ' + scene.grip[k]);
		if (scene.H[k] < scene.H[light]) light = k;
		if (scene.H[k] > scene.H[heavy]) heavy = k;
	}
	assert.ok(scene.grip[light] < scene.grip[heavy], 'light planets hold less than heavy ones');
	assert.ok(scene.p.wind > 3, 'game wind scaled up with the clouds');
	field.gridT = field.engine.t;
	field.engine.grid.fill(1);
	const pad = 16; // one grid cell in: past the cell-centred fade
	assert.ok(GravityGame.debrisWearAt(career, -World.AREA_PAD_X + pad, -World.AREA_PAD_Y + pad) > 2.9,
		'the top-left flight-area corner is on the grid');
	assert.strictEqual(GravityGame.debrisWearAt(career, World.AREA_W, World.AREA_H), 1,
		'past the bottom-right flight-area edge is empty space');
	field.engine.grid.fill(0);
	field.gridT = -1;
	assert.strictEqual(scene.count, run(env, 'GravityScene.planetCount()'),
		'one halo per in-play planet');
	for (let i = 0; i < scene.count; i++) {
		const p = field.planet[i];
		assert.ok(field.level[i] >= 0 && field.level[i] <= 0.5,
			'natural level in range: ' + field.level[i]);
	}
	/* the named clean worlds: capital, A.R.F. and every actor's starting HQ */
	const hqs = new Set();
	for (const actor of run(env, 'game.galaxy.actors')) hqs.add(actor.hq);
	for (let i = 0; i < scene.count; i++) {
		const p = field.planet[i];
		if (p === market.capitalPlanet || p === market.arfPlanet || hqs.has(p)) {
			assert.strictEqual(field.level[i], 0, 'clean world ' + p);
		}
	}
	assert.strictEqual(market.debrisStep, 1, 'step stamp');
	assert.strictEqual(field.engine.t, 0, 'no game second has passed yet');
});

check('one world clock step: batched calls land on the same field', () => {
	GravityGame.advanceDebris(market, trade, 120);
	assert.strictEqual(market.debris.engine.t, 1, 'one game second');
	GravityGame.advanceDebris(market, trade, 120);
	assert.strictEqual(market.debris.engine.t, 1, 'idempotent per run step');
	GravityGame.advanceDebris(market, trade, 240);
	GravityGame.advanceDebris(market, trade, 360);
	assert.strictEqual(market.debris.engine.t, 3, 'three game seconds');
	const batched = JSON.stringify(GravityGame.captureDebris(market));
	/* rebuild from zero in one call: the same seconds, the same pool */
	market.debris = null;
	market.debrisStep = -1;
	GravityGame.advanceDebris(market, trade, 361);
	assert.strictEqual(market.debris.engine.t, 3, 'one call catches up to the same second');
	assert.strictEqual(JSON.stringify(GravityGame.captureDebris(market)), batched,
		'batching never changes the field');
});

check('the live wear law: base + gain · capped density', () => {
	const field = market.debris;
	/* a constant grid: bilinear reads return it anywhere */
	field.gridT = field.engine.t;
	field.engine.grid.fill(0.5);
	assert.strictEqual(GravityGame.debrisWearAt(career, 500, 500), 1 + 2 * 0.5, 'gain 2 × density');
	field.engine.grid.fill(9);
	assert.strictEqual(GravityGame.debrisWearAt(career, 500, 500), 1 + 2 * 2, 'density capped at 2');
	field.engine.grid.fill(0);
	assert.strictEqual(GravityGame.debrisWearAt(career, 500, 500), 1, 'zero density is the base');
	/* the forecast helpers price the same law over a path's mean density */
	const steps = Math.round(10 / DT);
	assert.strictEqual(GravityGame.debrisWearCost(career, steps, 0), 0, 'no density, no cost');
	/* 10 flight s: space wear 0.10 · gain 2 · mean 1 → 0.20 condition → 0.40 cr */
	assert.ok(Math.abs(GravityGame.debrisWearCost(career, steps, 1) - 0.4) < 1e-9,
		'mean 1 prices 0.40');
	assert.ok(Math.abs(GravityGame.debrisWearCost(career, steps, 5) - 0.8) < 1e-9,
		'mean above the cap prices the cap');
});

check('path mean density: correct and fast enough to price every forecast', () => {
	const field = market.debris;
	const count = 14400; // the career flight cap, one point per physics step
	const probe = { predCount: count, predX: new Float64Array(count), predY: new Float64Array(count) };
	for (let k = 0; k < count; k++) {
		probe.predX[k] = (k * 17) % World.AREA_W - World.AREA_PAD_X;
		probe.predY[k] = (k * 29) % World.AREA_H - World.AREA_PAD_Y;
	}
	field.gridT = field.engine.t;
	field.engine.grid.fill(0);
	let mean = GravityGame.debrisPathDensity(career, probe);
	assert.ok(mean >= 0 && mean <= 2, 'mean density in range: ' + mean);
	/* a constant grid: every path point reads it (edge points fade to the
	 * outside, cell-centred), capped at 2 */
	field.engine.grid.fill(4);
	mean = GravityGame.debrisPathDensity(career, probe);
	assert.ok(Math.abs(mean - 2) < 0.01, 'capped along the path: ' + mean);
	/* the speed budget: what every helper and preview scan pays per path */
	const t0 = process.hrtime.bigint();
	const rounds = 200;
	for (let i = 0; i < rounds; i++) GravityGame.debrisPathDensity(career, probe);
	const perCallMs = Number(process.hrtime.bigint() - t0) / 1e6 / rounds;
	assert.ok(perCallMs < 1, 'path mean under 1 ms at the flight cap: ' + perCallMs.toFixed(3) + ' ms');
	console.log('    path mean ρ over ' + count + ' points: ' + perCallMs.toFixed(3) + ' ms/call');
	field.engine.grid.fill(0);
});

check('rebellion: peak, plateau, then a slow decay back to natural', () => {
	const field = market.debris;
	const p = field.planet[0];
	const i = 0;
	const natural = field.natural[i];
	GravityGame.advanceDebris(market, trade, 480);
	market.rebel[p] = 1;
	GravityGame.advanceDebris(market, trade, 600);
	assert.ok(field.level[i] > 0.99, 'seizure peaks near 1: ' + field.level[i]);
	GravityGame.advanceDebris(market, trade, 600 + 120 * 300);
	assert.ok(Math.abs(field.level[i] - 0.65) < 0.01, 'settles at the plateau 0.65: ' + field.level[i]);
	market.rebel[p] = 0;
	GravityGame.advanceDebris(market, trade, 600 + 120 * 300 + 120 * 600);
	const half = field.level[i];
	assert.ok(half > natural && half < 0.65, 'half decayed: ' + half);
	GravityGame.advanceDebris(market, trade, 600 + 120 * 300 + 120 * 1200);
	assert.ok(Math.abs(field.level[i] - natural) < 1e-9, 'back to natural: ' + field.level[i]);
});

check('the wear view rings the debris sources: dashed natural, solid rebels', () => {
	const field = market.debris;
	const draw = view => run(env, 'weatherView = ' + view + '; globalThis.__rings = []; ' +
		'globalThis.__arc = ctx.arc; globalThis.__stroke = ctx.stroke; ' +
		'ctx.arc = function (x, y, r) { __rings.push([x, y, ctx.lineWidth * view.scale]); }; ' +
		'ctx.stroke = function () {}; drawDebrisSources(); ' +
		'ctx.arc = __arc; ctx.stroke = __stroke; weatherView = WEATHER_OFF; __rings');
	assert.strictEqual(draw('WEATHER_OFF').length, 0, 'no glyphs outside the wear view');
	assert.strictEqual(draw('WEATHER_INTERFERENCE').length, 0, 'none in the interference view');
	const natural = [];
	for (let i = 0; i < field.planet.length; i++) if (field.level[i] > 0) natural.push(i);
	assert.ok(natural.length > 0, 'seed 42 has natural sources');
	const rings = draw('WEATHER_WEAR');
	assert.strictEqual(rings.length, natural.length, 'one ring per source');
	const k = natural[0], p = field.planet[k];
	const at = rings.find(r => r[0] === trade.planetX[p] && r[1] === trade.planetY[p]);
	assert.ok(at && Math.abs(at[2] - 1.1) < 1e-9, 'a natural source is a thin ring');
	const saved = field.level[k];
	field.level[k] = 1;
	const lifted = draw('WEATHER_WEAR').find(r => r[0] === trade.planetX[p] && r[1] === trade.planetY[p]);
	field.level[k] = saved;
	assert.ok(lifted && Math.abs(lifted[2] - 3) < 1e-9, 'a rebellion thickens it: ' + (lifted && lifted[2]));
});

check('the view blend reads the previous grid one step back', () => {
	const field = market.debris;
	field.gridT = field.engine.t;
	field.engine.grid.fill(1);
	field.pgrid.fill(0);
	field.pgridT = field.engine.t - 1;
	/* frac 0 → the state one step back (zero); frac 1 → the current grid */
	assert.strictEqual(GravityGame.debrisViewAt(field, 500, 500, 0), 0, 'blend at the step start');
	assert.strictEqual(GravityGame.debrisViewAt(field, 500, 500, 1), 1, 'blend at the step end');
});

check('persistence: the pool rides the run record, recordings omit it', () => {
	const field = market.debris;
	/* force one source and let it spawn: decay restarts from the forced peak */
	const i = 0;
	field.level[i] = 1;
	field.timer[i] = 0;
	field.decayFrom[i] = 1;
	field.scene.level[i] = 1;
	field.scene.source[i] = 1;
	for (let s = 252720; s <= 252960; s += 120) GravityGame.advanceDebris(market, trade, s);
	const aliveBefore = (() => {
		let n = 0;
		for (let b = 0; b < OrbitDebrisShapes.MAX_BLOBS; b++) if (field.engine.alive[b]) n++;
		return n;
	})();
	assert.ok(aliveBefore > 0, 'the forced source spawned blobs: ' + aliveBefore);
	run(env, 'game.clockSteps = 252960');

	const save = GravityMaps.runRecord(run(env, 'mapRunInfo()'));
	assert.ok(save.state.debris, 'saved runs carry the pool');
	assert.strictEqual(save.state.debris.blobs.length, aliveBefore, 'every alive blob saved');
	const bare = GravityMaps.runRecord(run(env, 'mapRunInfo()'), { debris: false });
	assert.strictEqual(bare.state.debris, undefined, 'recordings omit the pool');

	/* restore into a fresh page: same pool, soft byte-for-byte */
	const pageB = loadPage({ search: mapSearch(42), storage: {} });
	const runB = expr => vm.runInContext(expr, pageB.context);
	pageB.context.GravityMaps.arm(save);
	assert.ok(pageB.context.applyRunRecord(save), 'the run restores');
	const marketB = runB('game.market');
	const restored = marketB.debris;
	assert.ok(restored, 'restored field');
	assert.strictEqual(restored.engine.t, field.engine.t, 'restored time');
	const aliveAfter = (() => {
		let n = 0;
		for (let b = 0; b < OrbitDebrisShapes.MAX_BLOBS; b++) if (restored.engine.alive[b]) n++;
		return n;
	})();
	assert.strictEqual(aliveAfter, aliveBefore, 'same pool size');
	assert.strictEqual(JSON.stringify(runB('GravityMaps.captureState(mapRunInfo()).debris')),
		JSON.stringify(save.state.debris), 'restore → capture is byte-identical (soft round trip)');
	/* and it keeps stepping from the restored second */
	runB('GravityGame.advanceDebris(game.market, tradeSim, 253080)');
	assert.strictEqual(marketB.debris.engine.t, 2109,
		'restored field keeps stepping on the world clock');
	/* every newborn blob covers its source planet: the cloud is on the map's
	 * planet, not a ring between planets */
	const e = marketB.debris.engine, sc = marketB.debris.scene;
	let fresh = 0;
	for (let k = 253200; k <= 253080 + 120 * 600 && fresh < 5; k += 120) {
		runB('GravityGame.advanceDebris(game.market, tradeSim, ' + k + ')');
		for (let b = 0; b < OrbitDebrisShapes.MAX_BLOBS; b++) {
			if (!e.alive[b] || e.age[b] !== 1) continue;
			let reach = Infinity;
			for (let s = 0; s < sc.count; s++) {
				if (!sc.source[s]) continue;
				reach = Math.min(reach, Math.hypot(e.x[b] - sc.x[s], e.y[b] - sc.y[s]) - Math.sqrt(e.r2[b]));
			}
			assert.ok(reach < 0, 'newborn blob reaches over its source planet: ' + reach.toFixed(1));
			fresh++;
		}
	}
	assert.ok(fresh > 0, 'newborn blobs checked');

	/* a pool saved in another layout format restarts the field at the
	 * restored second instead of landing off its planets */
	const old = JSON.parse(JSON.stringify(save));
	delete old.state.debris.format;
	const pageC = loadPage({ search: mapSearch(42), storage: {} });
	pageC.context.GravityMaps.arm(old);
	assert.ok(pageC.context.applyRunRecord(old), 'the old-format run restores');
	const fieldC = vm.runInContext('game.market.debris', pageC.context);
	assert.ok(fieldC, 'a fresh field');
	let aliveC = 0;
	for (let b = 0; b < OrbitDebrisShapes.MAX_BLOBS; b++) if (fieldC.engine.alive[b]) aliveC++;
	assert.strictEqual(aliveC, 0, 'old-format pool dropped');
	assert.strictEqual(fieldC.engine.t, 2108, 'fresh field stands at the restored second');
});

check('periodic maps: the field wraps the torus, halos on the planets, reads seamless', () => {
	const pageT = loadPage({ search: mapSearch(42), storage: {} });
	pageT.runFrames(1, 16);
	const runT = expr => vm.runInContext(expr, pageT.context);
	const mask = new Array(World.PLANETS).fill('0');
	for (const p of [0, 1, 2, 3, 10, 20, 45, 72, 100, 130, 160, 191]) mask[p] = '1';
	assert.ok(pageT.context.startMapRecord({
		v: 1, kind: 'start', name: 'periodic sparse 12', fft: true, seed: 11, universe: 12,
		seats: [100, 191], targetPay: 1.4, rule: 'career', bot: 'easy', player: 'bot',
		cheat: null, startMode: 'planet', rate: 1, gs: 1, fs: 1, ws: 1, ps: 1, rs: 1, ys: 1,
		ht: false, state: { mask: mask.join('') }
	}), 'periodic career starts');
	runT('GravityScene.drainCareerPlanning()');
	const marketT = runT('game.market'), tradeT = runT('tradeSim'), careerT = runT('game.career');
	assert.strictEqual(tradeT.periodic, true);
	GravityGame.advanceDebris(marketT, tradeT, 1);
	const field = marketT.debris;
	assert.ok(field, 'a torus builds the field');
	const scene = field.scene, W = tradeT.worldW, H = tradeT.worldH;
	assert.ok(scene.periodic && scene.width === W && scene.height === H && field.ox === 0 && field.oy === 0,
		'one period, no pad');
	assert.strictEqual(scene.x[0], tradeT.planetX[field.planet[0]], 'halo on its planet');
	/* every planet a rebel source: plenty of debris to carry over the seams */
	for (let i = 0; i < scene.count; i++) marketT.rebel[field.planet[i]] = 1;
	GravityGame.advanceDebris(marketT, tradeT, 120 * 1500);
	assert.strictEqual(field.engine.t, 1500);
	assert.strictEqual(field.engine.exported, 0, 'nothing leaves a torus');
	assert.ok(field.engine.live > 30, 'debris grows: ' + field.engine.live);
	let seen = 0;
	for (let k = 0; k < 400; k++) {
		const x = (k * 97.3) % W, y = (k * 61.7) % H;
		const here = GravityGame.debrisWearAt(careerT, x, y);
		if (here > 1) seen++;
		assert.ok(Math.abs(here - GravityGame.debrisWearAt(careerT, x + W, y - H)) < 1e-6, 'wear reads wrap');
	}
	assert.ok(seen > 10, 'debris read on the torus: ' + seen);
	const saved = GravityGame.captureDebris(marketT);
	GravityGame.restoreDebris(marketT, saved, tradeT, 120 * 1500);
	assert.strictEqual(JSON.stringify(GravityGame.captureDebris(marketT)), JSON.stringify(saved),
		'the torus pool round-trips');
});

console.log('DEBRIS GAME OK · ' + checks + ' checks');
