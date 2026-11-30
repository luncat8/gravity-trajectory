/*
 * OBS report range under interference (0.8.8 slice E): the natural
 * interference I at each in-play planet cuts its system ellipse to
 * `1 − 0.9 · I`, never below the landing disc; the Capital, the A.R.F. and
 * planets out of play keep the full area; outside a career every area is
 * full. One table per world second on the trade world, shared by every
 * career sim (live harvest, traces, helper, bots) and the drawn area; a pure
 * function of seed, geometry and time, so batching cannot change it and no
 * save carries it. A landing still reports however small the range.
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

console.log('OBS REPORT RANGE OK · ' + checks + ' checks · planet ' + cutPlanet + ' at ' + cutSec +
	' s cut to ' + cutK.toFixed(3));
