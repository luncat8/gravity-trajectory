/* 0.8.10 stage 3: the numerical-law flag through probes and cache keys.
 *
 * The classic precalc law is a different numerical law for the same field, so
 * every probe that traces the field must (a) mirror the source's flag and
 * adopt/build the same snapshot, and (b) stamp every cache identity with the
 * flag and grid geometry — a grid trace never reuses a direct-sum cache entry
 * and vice versa.
 *
 * Checks:
 *  1. launchBookTag isolates the law and the grid geometry.
 *  2. the opening planner mirrors the flag, flies its fans on the grid and
 *     keeps its caches per law (off -> on -> off reuses only same-law entries).
 *  3. the composition probe mirrors the flag with the same cache isolation.
 *  4. a bought fleet sim takes the flagship's flag and adopts its snapshot.
 *  5. the bot mirrors the flag through setPrecalc/attachWorld/useField, its
 *     exit stamp and launch-book tag carry it, and probes adopt the owner's
 *     snapshot instead of re-solving.
 *
 * Run: node experiments/precalc_probe_test.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { performance } = require('perf_hooks');

const GravitySim = require('../gravity_sim.js');
const GravityGrid = require('../gravity_grid.js');
const Trade = require('../orbit_sim.js');
const GravityBot = require('../gravity_bot.js');
const GameNode = require('../gravity_game.js');

let checks = 0;
function check(name, fn) {
	fn();
	checks++;
	console.log('PASS ' + name);
}

/* a fresh GravityGame per fixture: the opening/composition caches are
 * module-level, so each check needs its own assembled game (the core and its
 * parts run as page scripts in a new context, like the seat-search fixture) */
const root = path.join(__dirname, '..');
const coreSource = fs.readFileSync(path.join(root, 'gravity_game.js'), 'utf8');
const parts = [.../const PARTS = \[([\s\S]*?)\];/.exec(coreSource)[1].matchAll(/'([^']+)'/g)]
	.map(m => m[1]);
const sources = ['gravity_game.js', ...parts].map(file =>
	[file, fs.readFileSync(path.join(root, file), 'utf8')]);

function gameFixture() {
	const perfNow = () => performance.now();
	const externals = {
		GravitySim,
		OrbitWorld: require('../orbit_world.js'),
		OrbitEcon: require('../orbit_econ.js'),
		OrbitTech: require('../orbit_tech.js'),
		OrbitScience: require('../orbit_science.js'),
		PlanetGravity: require('../planet_gravity.js'),
		OrbitDebris: require('../orbit_debris.js'),
		OrbitDebrisShapes: require('../orbit_debris_shapes.js'),
		OrbitWeather: require('../orbit_weather.js'),
		GravityGrid,
		performance: { now: perfNow }
	};
	const context = vm.createContext(externals);
	for (const [file, source] of sources) {
		vm.runInContext(source, context, { filename: file });
	}
	return context.GravityGame;
}

function tradeWorld(seed) {
	const trade = new Trade(seed);
	trade.advanceTo(420);
	return trade;
}

function planetMask(count) {
	const mask = new Uint8Array(Trade.PLANETS);
	mask.fill(1, 0, count);
	return mask;
}

/* a live classic sim on the trade field: static, masked, optionally precalc */
function liveSim(trade, count, opts) {
	const options = opts || {};
	const sim = new GravitySim(Trade.WORLD_W, Trade.WORLD_H);
	sim.setPlanets(Trade.PLANETS, trade.planetX, trade.planetY, trade.planetR,
		trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
	sim.setPlanetMask(planetMask(count));
	const strength = new Float64Array(Trade.PLANETS).fill(1);
	const fill = (t, outX, outY, n) => {
		for (let i = 0; i < n; i++) {
			outX[i] = trade.planetX[i];
			outY[i] = trade.planetY[i];
		}
	};
	sim.setField(count, trade.planetR, strength, fill, true);
	sim.setPrecalc(Boolean(options.precalc));
	GravitySim.readyPrecalc(sim);
	return sim;
}

/* count grid preparations (builds + adoptions) through the shared law while
 * `fn` runs — the direct law never reaches this method */
function countBuilds(fn) {
	const orig = GravitySim.prototype.preparePrecalc;
	let builds = 0;
	GravitySim.prototype.preparePrecalc = function () {
		builds++;
		return orig.apply(this, arguments);
	};
	try {
		const out = fn();
		return { out: out, builds: builds };
	} finally {
		GravitySim.prototype.preparePrecalc = orig;
	}
}

check('launchBookTag isolates the precalc law and the grid geometry', () => {
	const Game = gameFixture();
	const strength = new Float64Array(4).fill(1);
	const off = Game.launchBookTag(true, 1, 1, strength, 4, false, 1600, 1000);
	const on = Game.launchBookTag(true, 1, 1, strength, 4, false, 1600, 1000, true, 512, 512);
	assert.notStrictEqual(on, off, 'the same field under the grid law is a different tag');
	const onAgain = Game.launchBookTag(true, 1, 1, strength, 4, false, 1600, 1000, true, 512, 512);
	assert.strictEqual(onAgain, on, 'same law and geometry is the same tag');
	const otherGeom = Game.launchBookTag(true, 1, 1, strength, 4, false, 1600, 1000, true, 256, 256);
	assert.notStrictEqual(otherGeom, on, 'a different grid geometry is a different tag');
	/* the periodic tag stays distinct from both classic laws */
	const periodic = Game.launchBookTag(true, 1, 1, strength, 4, true, 3200, 2000);
	assert.notStrictEqual(periodic, off);
	assert.notStrictEqual(periodic, on);
});

check('the opening planner mirrors the flag, flies the grid and caches per law', () => {
	const Game = gameFixture();
	const trade = tradeWorld(7);
	const mask = planetMask(13);
	const off = liveSim(trade, 13, { precalc: false });

	const first = countBuilds(() => Game.careerOpenings(trade.world, trade, mask, 13, null, off));
	assert.strictEqual(first.builds, 0, 'the direct law never builds a classic grid');

	const on = liveSim(trade, 13, { precalc: true });
	const second = countBuilds(() => Game.careerOpenings(trade.world, trade, mask, 13, null, on));
	assert(second.builds > 0, 'the grid law must build (or adopt) a snapshot for its fans');
	assert(second.out && Number.isFinite(second.out.best), 'the grid-law opening rows are well formed');

	/* back on the direct law: the original key is intact, so the cached rows
	 * are served without any new preparation or build */
	const third = countBuilds(() => Game.careerOpenings(trade.world, trade, mask, 13, null, off));
	assert.strictEqual(third.builds, 0, 'the direct-law cache entry is reused, not rebuilt');
	assert.deepStrictEqual(third.out, first.out, 'the reused rows are the direct-law rows');

	/* and the grid-law entry is reused on a second grid-law call */
	const fourth = countBuilds(() => Game.careerOpenings(trade.world, trade, mask, 13, null, on));
	assert.strictEqual(fourth.builds, 0, 'the grid-law cache entry is reused, not rebuilt');
	assert.deepStrictEqual(fourth.out, second.out);
});

check('the composition probe mirrors the flag with the same cache isolation', () => {
	const Game = gameFixture();
	const trade = tradeWorld(11);
	const mask = planetMask(13);
	const off = liveSim(trade, 13, { precalc: false });

	const first = countBuilds(() => Game.startComposition(trade.world, mask, 13, 1, off, 'planet'));
	assert.strictEqual(first.builds, 0);
	assert.strictEqual(typeof first.out.ok, 'boolean');

	const on = liveSim(trade, 13, { precalc: true });
	const second = countBuilds(() => Game.startComposition(trade.world, mask, 13, 1, on, 'planet'));
	assert(second.builds > 0, 'the composition probe must build its grid on the grid law');

	const third = countBuilds(() => Game.startComposition(trade.world, mask, 13, 1, off, 'planet'));
	assert.strictEqual(third.builds, 0, 'the direct-law composition cache entry is reused');
	assert.deepStrictEqual(third.out, first.out);
});

check('a bought fleet sim takes the flagship flag and adopts its snapshot', () => {
	const Game = gameFixture();
	const trade = tradeWorld(7);
	const sim = liveSim(trade, 13, { precalc: true });
	const ledger = Game.createLedger(1e6);
	const career = Game.createCareer(ledger);
	career.fleetUnlocked = true;
	career.ended = Game.CAREER_OPEN;
	career.at = 0;
	career.planetCount = 13;
	const record = Game.buyFleetShip(career, trade, sim, 0);
	assert(record, 'the fleet ship is bought');
	assert.strictEqual(record.sim.precalc, true, 'the fleet sim mirrors the flagship flag');
	assert.strictEqual(record.sim.precalcGrid(), sim.precalcGrid(),
		'the fleet sim adopts the flagship snapshot instead of re-solving');
});

check('the bot mirrors the flag, adopts the owner snapshot and stamps its caches', () => {
	const trade = tradeWorld(7);
	const live = liveSim(trade, 13, { precalc: true });
	const bot = new GravityBot(Trade.WORLD_W, Trade.WORLD_H);
	bot.attachWorld(trade);
	assert.strictEqual(bot.precalc, false, 'a trade world without the flag leaves the bot direct');

	bot.setPrecalc(true, live);
	assert.strictEqual(bot.precalc, true);
	assert.strictEqual(bot.probe.precalcSource_, live, 'the probe borrows from the source');
	assert.strictEqual(bot.exitProbe.precalcSource_, bot.probe);
	assert.strictEqual(bot.burnShotSim.precalcSource_, bot.probe);
	assert.strictEqual(bot.player.sim.precalcSource_, bot.probe);
	for (let i = 0; i < bot.rivals.length; i++) {
		assert.strictEqual(bot.rivals[i].sim.precalcSource_, bot.probe);
	}
	/* the probe's field is the trade field (full mask), which differs from
	 * the masked source, so it builds its own grid over its own field; the
	 * point here is that every bot sim mirrors the flag and is grid-ready */
	GravitySim.readyPrecalc(bot.probe);
	GravitySim.readyPrecalc(bot.exitProbe);
	GravitySim.readyPrecalc(bot.burnShotSim);
	GravitySim.readyPrecalc(bot.player.sim);
	for (let i = 0; i < bot.rivals.length; i++) GravitySim.readyPrecalc(bot.rivals[i].sim);
	assert(bot.probe.precalcGrid(), 'the probe is grid-ready under the grid law');
	assert.strictEqual(bot.probe.precalcGrid().gridX, live.precalcGrid().gridX,
		'the probe builds the same geometry as the source');
	assert(bot.exitProbe.precalcGrid(), 'the exit probe is grid-ready');

	/* the exit-field stamp and the launch-book tag carry the law */
	const stampOn = bot.careerExitFieldStamp();
	const bookOn = bot.careerBookTag();
	assert.strictEqual(bot.careerExitFieldStamp(), stampOn, 'the stamp is stable under one law');
	bot.setPrecalc(false);
	assert.strictEqual(bot.probe.precalc, false);
	assert.notStrictEqual(bot.careerExitFieldStamp(), stampOn,
		'dropping the law changes the exit-field stamp');
	assert.notStrictEqual(bot.careerBookTag(), bookOn,
		'dropping the law changes the launch-book tag');

	/* useField re-binds every bot sim to the source's exact field and law */
	bot.useField(live, GameNode.SRC_PLANETS);
	assert.strictEqual(bot.probe.precalc, true);
	assert.strictEqual(bot.probe.precalcSource_, live);
	assert.strictEqual(bot.probe.precalcGrid(), live.precalcGrid(),
		'useField adoption shares the source snapshot');
	assert.strictEqual(bot.exitProbe.precalcGrid(), live.precalcGrid());
	assert.strictEqual(bot.player.sim.precalcGrid(), live.precalcGrid());
	for (let i = 0; i < bot.rivals.length; i++) {
		assert.strictEqual(bot.rivals[i].sim.precalcGrid(), live.precalcGrid());
	}

	/* attachWorld derives the flag from the trade sim like it derives topology */
	const trade2 = tradeWorld(7);
	trade2.precalc = true;
	const bot2 = new GravityBot(Trade.WORLD_W, Trade.WORLD_H);
	bot2.attachWorld(trade2);
	assert.strictEqual(bot2.precalc, true);
	assert.strictEqual(bot2.probe.precalc, true);
	assert(bot2.probe.precalcGrid(), 'the attached probes build their own grid over the trade field');
});

console.log('PRECALC PROBE OK (' + checks + ' checks)');
