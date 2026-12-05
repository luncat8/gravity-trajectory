/*
 * 0.8.10 browser stage — budgeted precalc readiness and cancellation.
 *
 *  1. GravitySim.tryReadyPrecalc drains outside a scope (headless unchanged)
 *     and, inside withPrecalcBudget, spends only the shared budget with a
 *     guaranteed minimum slice; nested scopes keep the tighter deadline.
 *  2. cancelPrecalc drops an unfinished build only; precalcProgress is
 *     monotone in [0, 1] and follows a candidate source's job.
 *  3. The sliced seat search under the grid law yields inside grid builds and
 *     between distinct masked fields, completes at most one grid per step,
 *     and seats exactly the plan of the synchronous search.
 *  4. GravityGame.cancelOpeningPrecalc abandons the probe's unfinished build
 *     and the search still finishes with the same plan.
 *
 * Run: node experiments/precalc_ready_test.js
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
const PlanetGravity = require('../planet_gravity.js');

const root = path.join(__dirname, '..');
const coreSource = fs.readFileSync(path.join(root, 'gravity_game.js'), 'utf8');
const parts = [.../const PARTS = \[([\s\S]*?)\];/.exec(coreSource)[1].matchAll(/'([^']+)'/g)]
	.map(m => m[1]);
const sources = ['gravity_game.js', ...parts].map(file =>
	[file, fs.readFileSync(path.join(root, file), 'utf8')]);

let passed = 0;
function check(name, fn) {
	const t = performance.now();
	fn();
	passed++;
	console.log('ok - ' + name + ' (' + Math.round(performance.now() - t) + ' ms)');
}

/* a fresh game namespace (own opening, seat-plan and pair-track caches) */
function gameFixture() {
	const context = vm.createContext({
		GravitySim, GravityGrid, PlanetGravity, performance,
		OrbitWorld: require('../orbit_world.js'),
		OrbitEcon: require('../orbit_econ.js'),
		OrbitTech: require('../orbit_tech.js'),
		OrbitScience: require('../orbit_science.js'),
		OrbitDebris: require('../orbit_debris.js'),
		OrbitDebrisShapes: require('../orbit_debris_shapes.js'),
		OrbitWeather: require('../orbit_weather.js')
	});
	for (const [file, source] of sources) vm.runInContext(source, context, { filename: file });
	return context.GravityGame;
}

function planetMask(count) {
	const mask = new Uint8Array(Trade.PLANETS);
	mask.fill(1, 0, count);
	return mask;
}

function staticSim(count, seed) {
	const trade = new Trade(seed);
	trade.advanceTo(420);
	const sim = new GravitySim(Trade.WORLD_W, Trade.WORLD_H);
	sim.setPlanets(Trade.PLANETS, trade.planetX, trade.planetY, trade.planetR,
		trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
	sim.setPlanetMask(planetMask(count));
	const strength = new Float64Array(Trade.PLANETS).fill(1);
	const fill = (t, outX, outY, n) => {
		for (let i = 0; i < n; i++) { outX[i] = trade.planetX[i]; outY[i] = trade.planetY[i]; }
	};
	sim.setField(count, trade.planetR, strength, fill, true);
	return { sim, trade };
}

/* count grid jobs created and completed while fn runs */
function watchJobs(fn) {
	const stats = { created: 0, completed: 0, paused: 0 };
	const proto = GravitySim.prototype;
	const prepare = proto.preparePrecalc;
	proto.preparePrecalc = function (maxCells, budgetMs) {
		const hadJob = Boolean(this.precalcJob_);
		const before = this.precalcBuilds;
		const ready = prepare.call(this, maxCells, budgetMs);
		if (this.precalcBuilds !== before) stats.created++;
		if (ready && (hadJob || this.precalcBuilds !== before)) stats.completed++;
		if (!ready) stats.paused++;
		return ready;
	};
	try {
		return fn(stats);
	} finally {
		proto.preparePrecalc = prepare;
	}
}

check('outside a scope tryReadyPrecalc drains like readyPrecalc', () => {
	const { sim } = staticSim(13, 3);
	sim.setPrecalc(true);
	assert.strictEqual(GravitySim.precalcBudgeted(), false);
	assert.strictEqual(sim.precalcProgress(), 0, 'nothing built before the first slice');
	assert.strictEqual(GravitySim.tryReadyPrecalc(sim), true);
	assert.ok(sim.precalcGrid(), 'drained to a snapshot');
	assert.strictEqual(sim.precalcProgress(), 1);
	const off = staticSim(13, 3).sim;
	assert.strictEqual(GravitySim.tryReadyPrecalc(off), true, 'off needs no grid');
	assert.strictEqual(off.precalcProgress(), 1);
});

check('a spent budget still makes bounded progress and keeps the job', () => {
	const { sim } = staticSim(13, 4);
	sim.setPrecalc(true);
	let slices = 0;
	let last = 0;
	GravitySim.withPrecalcBudget(0, () => {
		assert.strictEqual(GravitySim.precalcBudgeted(), true);
		while (!GravitySim.tryReadyPrecalc(sim)) {
			const progress = sim.precalcProgress();
			assert.ok(progress > last && progress < 1, 'each slice advances the same job');
			last = progress;
			assert.ok(++slices < 100000, 'bounded');
		}
	});
	assert.ok(slices > 1, 'a zero budget pauses the build at least once (' + slices + ' slices)');
	assert.strictEqual(sim.precalcBuilds, 1, 'one job carried across every slice');
	assert.strictEqual(GravitySim.precalcBudgeted(), false, 'scope restored');
});

check('nested scopes keep the tighter deadline; non-finite budgets open none', () => {
	GravitySim.withPrecalcBudget(Infinity, () => {
		assert.strictEqual(GravitySim.precalcBudgeted(), false);
	});
	GravitySim.withPrecalcBudget(NaN, () => {
		assert.strictEqual(GravitySim.precalcBudgeted(), false);
	});
	const { sim } = staticSim(13, 5);
	sim.setPrecalc(true);
	GravitySim.withPrecalcBudget(0, () => {
		GravitySim.withPrecalcBudget(10000, () => {
			const t = performance.now();
			assert.strictEqual(GravitySim.tryReadyPrecalc(sim), false,
				'the outer zero budget bounds the inner scope');
			assert.ok(performance.now() - t < 200, 'one minimum slice, not a drain');
		});
		assert.strictEqual(GravitySim.precalcBudgeted(), true);
	});
	assert.throws(() => GravitySim.withPrecalcBudget(0, () => { throw new Error('boom'); }), /boom/);
	assert.strictEqual(GravitySim.precalcBudgeted(), false, 'restored after a throw');
});

check('cancelPrecalc drops only an unfinished build; progress follows the source', () => {
	const { sim } = staticSim(13, 6);
	sim.setPrecalc(true);
	assert.strictEqual(sim.cancelPrecalc(), false, 'nothing to cancel');
	GravitySim.withPrecalcBudget(0, () => GravitySim.tryReadyPrecalc(sim));
	assert.ok(sim.precalcProgress() > 0 && sim.precalcProgress() < 1);
	assert.strictEqual(sim.cancelPrecalc(), true);
	assert.strictEqual(sim.precalcProgress(), 0, 'cancelled cells are gone');
	assert.strictEqual(sim.precalcGrid(), null);
	const probe = staticSim(13, 6).sim;
	probe.setPrecalc(true, sim);
	GravitySim.withPrecalcBudget(0, () => GravitySim.tryReadyPrecalc(probe));
	assert.ok(probe.precalcProgress() > 0 && probe.precalcProgress() < 1,
		'a probe reports its source job');
	assert.strictEqual(Math.abs(probe.precalcProgress() - sim.precalcProgress()) < 1e-12, true);
	GravitySim.readyPrecalc(probe);
	const snap = sim.precalcGrid();
	assert.ok(snap && probe.precalcGrid() === snap, 'adopted');
	assert.strictEqual(sim.cancelPrecalc(), false, 'a ready snapshot is not cancellable');
	assert.strictEqual(sim.precalcGrid(), snap);
});

/* seat-search fixture: 8 of 26 planets, 2 seats, a precalc source (the
 * 13/3 default career builds 130 masked grids, ~8 s per search here) */
const COUNT = 8;
const SEATS = 2;
function searchFixture(seed) {
	const Game = gameFixture();
	const trade = new Trade(seed);
	const market = Game.createMarket();
	const mask = planetMask(COUNT);
	Game.deriveEmptyWorlds(market, mask, COUNT, trade.world);
	trade.setPlanetMask(mask);
	trade.setEmptyMask(market.empty, market.heavy);
	trade.advanceTo(420);
	const sim = new GravitySim(Trade.WORLD_W, Trade.WORLD_H);
	sim.setPlanets(Trade.PLANETS, trade.planetX, trade.planetY, trade.planetR,
		trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
	sim.setPlanetMask(mask);
	sim.setPrecalc(true);
	return { Game, search: Game.createSeatSearch(trade.world, trade, mask, COUNT, SEATS, sim) };
}

const SEED = 1;
let wholePlan = null;
check('synchronous precalc search drains every masked grid in place', () => {
	const { search } = searchFixture(SEED);
	watchJobs(stats => {
		const out = search.step(Infinity);
		assert.strictEqual(out.done, true);
		assert.strictEqual(stats.paused > 0, true, 'draining slices still report per slice');
		assert.ok(stats.completed >= 2, 'distinct masked fields were built (' + stats.completed + ')');
	});
	wholePlan = search.bestPlan();
	assert.ok(wholePlan, 'fixture must produce a plan');
});

check('sliced precalc search yields inside and between grids with the same plan', () => {
	const { search } = searchFixture(SEED);
	let steps = 0;
	let gridPausedSteps = 0;
	let maxCompletedPerStep = 0;
	let builds = 0;
	watchJobs(stats => {
		for (;;) {
			const completedBefore = stats.completed;
			const pausedBefore = stats.paused;
			const createdBefore = stats.created;
			const out = search.step(2);
			steps++;
			assert.ok(steps < 200000, 'bounded');
			maxCompletedPerStep = Math.max(maxCompletedPerStep, stats.completed - completedBefore);
			if (stats.paused > pausedBefore) gridPausedSteps++;
			builds += stats.created - createdBefore;
			if (out.done) break;
		}
	});
	assert.ok(gridPausedSteps > 0, 'some steps returned with a grid still building');
	assert.ok(builds >= 2, 'more than one distinct masked field');
	assert.ok(maxCompletedPerStep <= 1,
		'one step completes at most one grid (saw ' + maxCompletedPerStep + ')');
	assert.strictEqual(JSON.stringify(search.bestPlan()), JSON.stringify(wholePlan),
		'slicing never chooses different HQs or pay');
	console.log('  ' + steps + ' steps, ' + gridPausedSteps + ' paused on a grid, ' + builds + ' grids');
});

check('cancelOpeningPrecalc abandons the probe build; the search still converges', () => {
	const { Game, search } = searchFixture(SEED);
	assert.strictEqual(Game.cancelOpeningPrecalc(), false, 'no probe build before the search');
	let cancelled = 0;
	let steps = 0;
	for (;;) {
		const out = search.step(2);
		if (out.done) break;
		/* a few cancellations: cancelling faster than one grid can finish
		 * would starve the search by design (a restart cancels for good) */
		if (cancelled < 3 && steps % 7 === 3 && Game.cancelOpeningPrecalc()) cancelled++;
		assert.ok(++steps < 200000, 'bounded');
	}
	assert.ok(cancelled > 0, 'some unfinished builds were cancelled');
	assert.strictEqual(JSON.stringify(search.bestPlan()), JSON.stringify(wholePlan),
		'a cancelled build is rebuilt from the installed field, not reused half-filled');
});

console.log('precalc_ready_test: ' + passed + ' checks passed');
