/*
 * OBS report range under interference and jammers (0.8.8 slices E, D′): the natural
 * interference I at each in-play planet cuts its system ellipse to
 * `1 − 0.9 · I`, never below the landing disc; the Capital, the A.R.F. and
 * planets out of play keep the full area; outside a career every area is
 * full. One table per world second on the trade world, shared by every
 * career sim (live harvest, traces, helper, bots) and the drawn area; a pure
 * function of seed, geometry and time, so batching cannot change it and no
 * save carries it. A landing still reports however small the range.
 * Jammers: one seeded 10 % roll per rot epoch above 50 % rot, removed below
 * 50 %, saved with the market; each adds a round field to the interference,
 * peaking on its planet (×0.25 there in clear weather) and falling linearly
 * to 0 at 1.5 × its port orbit; fields stack, capped at I = 1.
 *
 * Run: node experiments/obs_report_range_test.js
 */
'use strict';

const assert = require('assert');
const vm = require('vm');
const path = require('path');
const root = path.join(__dirname, '..');
const World = require(path.join(root, 'orbit_world.js'));
const OrbitWeather = require(path.join(root, 'orbit_weather.js'));
const GravitySim = require(path.join(root, 'gravity_sim.js'));
const GravityGame = require(path.join(root, 'gravity_game.js'));
const GravityMaps = require(path.join(root, 'saved_map.js'));
const { loadPage, mapSearch } = require('./dom_stub.js');

const run = (env, expr) => vm.runInContext(expr, env.context);

let checks = 0;
function check(name, fn) { fn(); checks += 1; console.log('ok - ' + name); }

const DT = GravitySim.DT;
const stepsAt = sec => Math.round(sec / DT);
const env = loadPage({ search: mapSearch(42), storage: {} });
env.runFrames(2, 16);
const market = run(env, 'game.market');
const trade = run(env, 'tradeSim');
const cargoSim = run(env, 'cargoSim');
assert.ok(market && market.galaxy && trade, 'career page objects');

function special(p) {
	return p === market.capitalPlanet || p === market.arfPlanet;
}

function reported(p) {
	return market.planetMask[p] === 1 && !special(p);
}

/* the law, computed independently of game_market.js */
const field = OrbitWeather.createField(trade.world, OrbitWeather.INTERFERENCE);
function expectedK(p, sec) {
	if (!reported(p)) return 1;
	OrbitWeather.prepareField(field, sec);
	const cut = 1 - 0.9 * OrbitWeather.sampleField(field, trade.planetX[p], trade.planetY[p]);
	const floor = (trade.planetR[p] + GravitySim.CARGO_R) /
		Math.min(trade.orbitRX[p], trade.orbitRY[p]);
	return Math.max(cut, floor);
}

/* the most interfered reported planet over the first hour */
let cutPlanet = -1, cutSec = 0, cutK = 1;
for (let sec = 0; sec <= 3600; sec += 15) {
	for (let p = 0; p < World.PLANETS; p++) {
		if (!reported(p)) continue;
		const k = expectedK(p, sec);
		if (k < cutK) { cutK = k; cutPlanet = p; cutSec = sec; }
	}
}

check('the page keeps the current second\'s table, even paused', () => {
	assert.strictEqual(trade.reportSec, Math.floor(GravitySim.gameSeconds(run(env, 'game.clockSteps')) + 1e-9));
	for (let p = 0; p < World.PLANETS; p++) {
		const k = expectedK(p, trade.reportSec);
		assert.ok(Math.abs(trade.reportScale2[p] - k * k) < 1e-12, 'planet ' + p);
	}
});

check('interference cuts the range to 1 − 0.9·I, never below the landing disc', () => {
	assert.ok(cutPlanet >= 0 && cutK < 0.8, 'some reported planet sits in interference: k ' + cutK);
	GravityGame.advanceReportRange(market, trade, stepsAt(cutSec));
	assert.strictEqual(trade.reportSec, cutSec);
	let cut = 0;
	for (let p = 0; p < World.PLANETS; p++) {
		const s2 = trade.reportScale2[p];
		const k = expectedK(p, cutSec);
		assert.ok(Math.abs(s2 - k * k) < 1e-12, 'law at planet ' + p);
		assert.ok(s2 > 0, 'never zero');
		if (!reported(p)) {
			assert.strictEqual(s2, 1, 'specials and planets out of play keep the full area');
			continue;
		}
		const minor = Math.min(trade.orbitRX[p], trade.orbitRY[p]) * Math.sqrt(s2);
		assert.ok(minor >= trade.planetR[p] + GravitySim.CARGO_R - 1e-9, 'area covers the landing disc');
		if (s2 < 1) cut += 1;
	}
	assert.ok(cut > 0, 'cut areas exist');
	assert.ok(special(market.capitalPlanet) && trade.reportScale2[market.capitalPlanet] === 1);
});

check('one table per second: any batching or revisit gives the same values', () => {
	GravityGame.advanceReportRange(market, trade, stepsAt(cutSec));
	const first = Float64Array.from(trade.reportScale2);
	for (let s = 1; s <= 240; s++) GravityGame.advanceReportRange(market, trade, stepsAt(cutSec) + s);
	assert.notStrictEqual(trade.reportSec, cutSec);
	GravityGame.advanceReportRange(market, trade, stepsAt(cutSec) + 119);
	assert.strictEqual(trade.reportSec, cutSec, 'steps inside the second share it');
	assert.deepStrictEqual(Array.from(trade.reportScale2), Array.from(first));
});

check('every career sim reads the one live table', () => {
	const bot = run(env, 'bot');
	const helper = run(env, 'helperProbe');
	const sims = [cargoSim, bot.probe, bot.exitProbe, bot.burnShotSim, bot.player.sim];
	for (let i = 0; i < bot.rivals.length; i++) sims.push(bot.rivals[i].sim);
	for (const sim of sims) assert.strictEqual(sim.sysScale2, trade.reportScale2);
	run(env, 'helperAttachWorld()');
	assert.strictEqual(helper.sysScale2, trade.reportScale2, 'helper probe');
});

/* a point inside the port ellipse but outside the cut area, on the major axis */
function between(p, k) {
	const u = (1 + k) / 2;
	return {
		x: trade.planetX[p] + u * trade.orbitRX[p] * trade.orbitTiltCos[p],
		y: trade.planetY[p] + u * trade.orbitRX[p] * trade.orbitTiltSin[p],
		nearX: trade.planetX[p] + 0.5 * k * trade.orbitRX[p] * trade.orbitTiltCos[p],
		nearY: trade.planetY[p] + 0.5 * k * trade.orbitRX[p] * trade.orbitTiltSin[p]
	};
}

check('visits enter the cut area only; out of career the full ellipse is back', () => {
	GravityGame.advanceReportRange(market, trade, stepsAt(cutSec));
	const k = Math.sqrt(trade.reportScale2[cutPlanet]);
	const pt = between(cutPlanet, k);
	const mask = new Uint8Array(GravitySim.MAX_BODIES);
	cargoSim.markSystemsAt(pt.x, pt.y, mask);
	assert.strictEqual(mask[cutPlanet], 0, 'beyond the cut range: no visit');
	const inside = new Uint8Array(GravitySim.MAX_BODIES);
	const entered = new Int32Array(GravitySim.MAX_BODIES);
	cargoSim.stepInsideAt(pt.x, pt.y, inside, entered);
	assert.strictEqual(inside[cutPlanet], 0);
	const n = cargoSim.stepInsideAt(pt.nearX, pt.nearY, inside, entered);
	assert.ok(Array.from(entered.subarray(0, n)).includes(cutPlanet), 'entering the cut area visits');
	/* the shared table clears outside a career: the ellipse is whole again */
	GravityGame.advanceReportRange({ galaxy: null }, trade, stepsAt(cutSec));
	assert.strictEqual(trade.reportSec, -1);
	assert.ok(Array.from(trade.reportScale2).every(v => v === 1), 'all areas full');
	mask.fill(0);
	cargoSim.markSystemsAt(pt.x, pt.y, mask);
	assert.strictEqual(mask[cutPlanet], 1, 'full ellipse visits there');
	GravityGame.advanceReportRange(market, trade, stepsAt(cutSec));
	assert.strictEqual(trade.reportScale2[cutPlanet], k * k, 'rebuilt identically');
});

check('a trace marks the same visits as the live test', () => {
	GravityGame.advanceReportRange(market, trade, stepsAt(cutSec));
	const k = Math.sqrt(trade.reportScale2[cutPlanet]);
	const pt = between(cutPlanet, k);
	cargoSim.routeBeginAt({ x: pt.x, y: pt.y, vx: 0, vy: 0 }, cargoSim.fieldT, 0, 1, 2);
	assert.strictEqual(cargoSim.predInside[cutPlanet], 0, 'trace start beyond the cut range');
	cargoSim.routeBeginAt({ x: pt.nearX, y: pt.nearY, vx: 0, vy: 0 }, cargoSim.fieldT, 0, 1, 2);
	assert.strictEqual(cargoSim.predInside[cutPlanet], 1, 'trace start inside the cut range');
	cargoSim.routeActive = false;
});

check('a landing reports however small the range', () => {
	GravityGame.advanceReportRange(market, trade, stepsAt(cutSec));
	const ledger = GravityGame.createLedger();
	ledger.reports = true;
	const runStep = stepsAt(cutSec);
	const landed = {
		cargo: { x: trade.planetX[cutPlanet], y: trade.planetY[cutPlanet] },
		status: GravitySim.STATUS_ENDED, endReason: GravitySim.END_IMPACT, endBody: cutPlanet,
		stepInsideAt: () => 0, planetCount: cargoSim.planetCount
	};
	const quiet = market.quiet[cutPlanet];
	market.quiet[cutPlanet] = 0;
	GravityGame.stepHarvest(ledger, market, landed, runStep);
	market.quiet[cutPlanet] = quiet;
	assert.strictEqual(market.reportStep[cutPlanet], runStep, 'the landing stamped a report');
});

check('the drawn areas are the cut ones', () => {
	GravityGame.advanceReportRange(market, trade, stepsAt(cutSec));
	run(env, 'weatherView = WEATHER_INTERFERENCE');
	run(env, 'globalThis.__radii = []; globalThis.__ellipse = ctx.ellipse; ' +
		'ctx.ellipse = function (x, y, rx, ry) { __radii.push(rx, ry); }');
	run(env, 'drawSystemVisits(0)');
	const radii = run(env, 'ctx.ellipse = __ellipse; weatherView = WEATHER_OFF; __radii');
	const k = Math.sqrt(trade.reportScale2[cutPlanet]);
	const rx = trade.orbitRX[cutPlanet] * k, ry = trade.orbitRY[cutPlanet] * k;
	let found = false;
	for (let i = 0; i < radii.length; i += 2) {
		if (Math.abs(radii[i] - rx) < 1e-9 && Math.abs(radii[i + 1] - ry) < 1e-9) found = true;
		assert.notStrictEqual(radii[i], trade.orbitRX[cutPlanet], 'no full ellipse for the cut planet');
	}
	assert.ok(found, 'the cut area is drawn');
	assert.ok(radii.length / 2 >= market.planetCount, 'every in-play planet shows its area');
});

check('saves never carry the table; a loaded run rebuilds it from its clock', () => {
	run(env, 'game.clockSteps = ' + stepsAt(cutSec + 0.5));
	const save = GravityMaps.runRecord(run(env, 'mapRunInfo()'));
	const json = JSON.stringify(save);
	for (const key of ['reportScale2', 'reportSec', 'reportField']) assert.ok(!json.includes(key), key);
	const pageB = loadPage({ search: mapSearch(42), storage: {} });
	pageB.context.GravityMaps.arm(save);
	assert.ok(pageB.context.applyRunRecord(save), 'the run restores');
	pageB.runFrames(1, 16);
	const tradeB = vm.runInContext('tradeSim', pageB.context);
	assert.strictEqual(tradeB.reportSec, cutSec, 'the paused load reads its own second');
	assert.deepStrictEqual(Array.from(tradeB.reportScale2), Array.from(trade.reportScale2));
	assert.strictEqual(vm.runInContext('cargoSim.sysScale2', pageB.context), tradeB.reportScale2);
});

/* ── jammers, on a page of their own ─────────────────────────────────── */

const pageJ = loadPage({ search: mapSearch(42), storage: {} });
pageJ.runFrames(2, 16);
const marketJ = vm.runInContext('game.market', pageJ.context);
const tradeJ = vm.runInContext('tradeSim', pageJ.context);
const EPOCH = 60;
const eligible = [];
for (let p = 0; p < World.PLANETS; p++) {
	if (marketJ.planetMask[p] === 1 && !marketJ.empty[p] &&
		p !== marketJ.capitalPlanet && p !== marketJ.arfPlanet) eligible.push(p);
}
let stepJ = stepsAt(10 * EPOCH);
function politicsAt(steps) {
	stepJ = steps;
	GravityGame.advancePolitics(marketJ, tradeJ, steps);
}

check('jammer rolls: none at or below 50 % rot, one per epoch above, removal below 50 %', () => {
	const p = eligible[0];
	/* bring the political clock to this second first: passive rot ages by
	 * the seconds since the last call */
	politicsAt(stepJ - 1);
	for (const q of eligible) {
		marketJ.rebelCooldownStep[q] = 1e12;
		marketJ.corruption[q] = 20;
	}
	marketJ.jammer.fill(0);
	marketJ.jammerEpoch.fill(-1);
	marketJ.corruption[p] = GravityGame.JAMMER_LINE;
	politicsAt(stepJ);
	assert.strictEqual(marketJ.jammerEpoch[p], -1, 'rot at the line consumes no roll');
	marketJ.corruption[p] = 60;
	politicsAt(stepJ + 1);
	const epoch = Math.floor(GravitySim.gameSeconds(stepJ) / EPOCH);
	assert.strictEqual(marketJ.jammerEpoch[p], epoch, 'above the line: this epoch rolled');
	marketJ.jammer[p] = 0;
	politicsAt(stepJ + 1);
	assert.strictEqual(marketJ.jammer[p], 0, 'no second roll in the same epoch');
	marketJ.jammer[p] = 1;
	marketJ.corruption[p] = GravityGame.JAMMER_LINE;
	politicsAt(stepJ + 1);
	assert.strictEqual(marketJ.jammer[p], 1, 'a jammer stays at the line');
	marketJ.corruption[p] = 49;
	politicsAt(stepJ + 1);
	assert.strictEqual(marketJ.jammer[p], 0, 'and comes down below it');
});

check('jammer rolls install about 10 % of the time, the same way every run', () => {
	let rolls = 0, installs = 0;
	const sequence = [];
	for (let e = 0; e < 120; e++) {
		for (const q of eligible) {
			marketJ.corruption[q] = 70;
			marketJ.jammer[q] = 0;
		}
		politicsAt(stepsAt((20 + e) * EPOCH));
		for (const q of eligible) {
			rolls += 1;
			if (marketJ.jammer[q]) { installs += 1; sequence.push(e * 64 + q); }
		}
	}
	const rate = installs / rolls;
	assert.ok(rate > 0.07 && rate < 0.13, 'install rate ' + rate.toFixed(3) + ' over ' + rolls);
	/* the roll is a hash of seed, planet and epoch: a fresh run repeats it */
	const pageK = loadPage({ search: mapSearch(42), storage: {} });
	pageK.runFrames(2, 16);
	const marketK = vm.runInContext('game.market', pageK.context);
	const tradeK = vm.runInContext('tradeSim', pageK.context);
	const again = [];
	for (const q of eligible) marketK.rebelCooldownStep[q] = 1e12;
	for (let e = 0; e < 120; e++) {
		for (const q of eligible) {
			marketK.corruption[q] = 70;
			marketK.jammer[q] = 0;
		}
		GravityGame.advancePolitics(marketK, tradeK, stepsAt((20 + e) * EPOCH));
		for (const q of eligible) if (marketK.jammer[q]) again.push(e * 64 + q);
	}
	assert.deepStrictEqual(again, sequence, 'seeded rolls');
});

/* the jammer law, computed independently: natural + Σ linear cones, capped */
const fieldJ = OrbitWeather.createField(tradeJ.world, OrbitWeather.INTERFERENCE);
function expectedJamK(p, sec, jammers) {
	OrbitWeather.prepareField(fieldJ, sec);
	let I = OrbitWeather.sampleField(fieldJ, tradeJ.planetX[p], tradeJ.planetY[p]);
	for (const j of jammers) {
		const R = 1.5 * Math.max(tradeJ.orbitRX[j], tradeJ.orbitRY[j]);
		const d = Math.hypot(tradeJ.planetX[p] - tradeJ.planetX[j], tradeJ.planetY[p] - tradeJ.planetY[j]);
		I += Math.max(0, 1 - d / R) * 0.75 / 0.9;
	}
	const floor = (tradeJ.planetR[p] + GravitySim.CARGO_R) / Math.min(tradeJ.orbitRX[p], tradeJ.orbitRY[p]);
	return Math.max(1 - 0.9 * Math.min(1, I), floor);
}

check('a jammer adds a round linear field to the interference; jammers stack', () => {
	marketJ.jammer.fill(0);
	const sec = cutSec;
	GravityGame.advanceReportRange(marketJ, tradeJ, stepsAt(sec));
	const clear = Float64Array.from(tradeJ.reportScale2);
	/* a jammer whose field reaches a neighbour */
	let J = -1, near = -1;
	for (const p of eligible) {
		for (const q of eligible) {
			if (q === p) continue;
			const d = Math.hypot(tradeJ.planetX[q] - tradeJ.planetX[p], tradeJ.planetY[q] - tradeJ.planetY[p]);
			if (d < GravityGame.jammerReach(tradeJ, p)) { J = p; near = q; break; }
		}
		if (J >= 0) break;
	}
	assert.ok(J >= 0, 'some jammer field reaches a neighbour');
	const check1 = (jammers, label) => {
		for (const p of eligible) {
			const k = expectedJamK(p, sec, jammers);
			assert.ok(Math.abs(tradeJ.reportScale2[p] - k * k) < 1e-12, label + ' at ' + p);
			assert.ok(tradeJ.reportScale2[p] > 0, 'never zero');
		}
	};
	marketJ.jammer[J] = 1;
	GravityGame.advanceReportRange(marketJ, tradeJ, stepsAt(sec));
	check1([J], 'one jammer');
	const one = Float64Array.from(tradeJ.reportScale2);
	assert.ok(one[J] < clear[J] && one[near] < clear[near], 'the jammer and its neighbour are cut');
	assert.ok(one[near] > one[J] || one[J] === 1, 'the field falls off away from the jammer');
	/* in clear weather the jammer's own planet keeps the decided ×0.25 */
	OrbitWeather.prepareField(fieldJ, sec);
	if (OrbitWeather.sampleField(fieldJ, tradeJ.planetX[J], tradeJ.planetY[J]) === 0) {
		const floor = (tradeJ.planetR[J] + GravitySim.CARGO_R) / Math.min(tradeJ.orbitRX[J], tradeJ.orbitRY[J]);
		assert.ok(Math.abs(Math.sqrt(one[J]) - Math.max(0.25, floor)) < 1e-12, '×0.25 on its own planet');
	}
	/* a second jammer adds its field: the neighbours cut deeper */
	marketJ.jammer[near] = 1;
	GravityGame.advanceReportRange(marketJ, tradeJ, stepsAt(sec));
	check1([J, near], 'two jammers');
	OrbitWeather.prepareField(fieldJ, sec);
	const mx = (tradeJ.planetX[J] + tradeJ.planetX[near]) / 2;
	const my = (tradeJ.planetY[J] + tradeJ.planetY[near]) / 2;
	const both = GravityGame.jammerAt(marketJ, tradeJ, mx, my);
	marketJ.jammer[near] = 0;
	const single = GravityGame.jammerAt(marketJ, tradeJ, mx, my);
	assert.ok(both > single && single > 0, 'fields stack: ' + single.toFixed(3) + ' → ' + both.toFixed(3));
	/* the jammer set alone rebuilds the table inside one second */
	marketJ.jammer[J] = 0;
	GravityGame.advanceReportRange(marketJ, tradeJ, stepsAt(sec) + 1);
	assert.deepStrictEqual(Array.from(tradeJ.reportScale2), Array.from(clear), 'lifted jammer restores');
	marketJ.jammer[J] = 1;
	GravityGame.advanceReportRange(marketJ, tradeJ, stepsAt(sec) + 2);
	assert.deepStrictEqual(Array.from(tradeJ.reportScale2), Array.from(one), 'installed jammer cuts');
	/* the interference view paints the same value: natural + jammers */
	const x = tradeJ.planetX[J] + 20, y = tradeJ.planetY[J];
	OrbitWeather.prepareField(fieldJ, sec);
	const R = GravityGame.jammerReach(tradeJ, J);
	const want = Math.min(1, OrbitWeather.sampleField(fieldJ, x, y) + (1 - 20 / R) * 0.75 / 0.9);
	assert.ok(Math.abs(GravityGame.interferenceAt(marketJ, tradeJ, fieldJ, x, y) - want) < 1e-12, 'view value');
});

check('jammers ride the save and are drawn as a reach circle or as the field', () => {
	const J = marketJ.jammer.indexOf(1);
	vm.runInContext('game.clockSteps = ' + stepsAt(cutSec), pageJ.context);
	const save = GravityMaps.runRecord(vm.runInContext('mapRunInfo()', pageJ.context));
	const pageB = loadPage({ search: mapSearch(42), storage: {} });
	pageB.context.GravityMaps.arm(save);
	assert.ok(pageB.context.applyRunRecord(save), 'the run restores');
	pageB.runFrames(1, 16);
	const marketB = vm.runInContext('game.market', pageB.context);
	assert.deepStrictEqual(Array.from(marketB.jammer), Array.from(marketJ.jammer), 'jammers saved');
	assert.deepStrictEqual(Array.from(marketB.jammerEpoch), Array.from(marketJ.jammerEpoch), 'roll clocks saved');
	assert.deepStrictEqual(Array.from(vm.runInContext('tradeSim.reportScale2', pageB.context)),
		Array.from(tradeJ.reportScale2), 'the loaded table carries the jammer cut');
	const arcs = view => vm.runInContext('weatherView = ' + view + '; globalThis.__arcs = []; ' +
		'globalThis.__arc = ctx.arc; ctx.arc = function (x, y, r) { __arcs.push(r); }; drawJammers(); ' +
		'ctx.arc = __arc; weatherView = WEATHER_OFF; __arcs', pageB.context);
	const reach = GravityGame.jammerReach(tradeJ, J);
	assert.ok(arcs('WEATHER_OFF').some(r => Math.abs(r - reach) < 1e-9), 'the reach circle is drawn');
	const inView = arcs('WEATHER_INTERFERENCE');
	assert.ok(inView.length > 0 && !inView.some(r => Math.abs(r - reach) < 1e-9),
		'the interference view keeps the ring and paints the field instead of the circle');
	/* the view raster samples natural + jammers */
	const env2 = pageB.context;
	vm.runInContext('weatherView = WEATHER_INTERFERENCE; game.clockSteps = ' + stepsAt(cutSec), env2);
	vm.runInContext('updateWeatherCache(1e9); while (weatherCache.buildRow >= 0 && !weatherCache.ready) ' +
		'sampleWeatherRows(Infinity)', env2);
	const c = vm.runInContext('weatherCache', env2);
	const col = Math.round((tradeJ.planetX[J] - c.x0) / (c.spanX / c.cols));
	const row = Math.round((tradeJ.planetY[J] - c.y0) / (c.spanY / c.rows));
	const sx = c.x0 + col * c.spanX / c.cols, sy = c.y0 + row * c.spanY / c.rows;
	OrbitWeather.prepareField(fieldJ, c.buildTime);
	const natural = OrbitWeather.sampleField(fieldJ, sx, sy);
	const painted = c.values[row * (c.cols + 1) + col];
	/* 1e-6: the test rebuilds the cell position in another float order */
	assert.ok(Math.abs(painted - GravityGame.interferenceAt(marketJ, tradeJ, fieldJ, sx, sy)) < 1e-6 &&
		painted > natural + 0.5, 'the view paints the jammer field: ' + natural.toFixed(2) + ' → ' + painted.toFixed(2));
	vm.runInContext('weatherView = WEATHER_OFF', env2);
});

console.log('OBS REPORT RANGE OK · ' + checks + ' checks · planet ' + cutPlanet + ' at ' + cutSec +
	' s cut to ' + cutK.toFixed(3));
