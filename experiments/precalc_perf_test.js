/* Classic grid measurements, not a speed assertion.
 * Run: node --expose-gc experiments/precalc_perf_test.js
 * Cold opening fixtures are assembled outside the timer; cache hits are timed
 * separately. Paired workloads alternate order and report actual physics steps.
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
const GameNode = require('../gravity_game.js');
const PlanetGravity = require('../planet_gravity.js');
const SPEEDS = [40, 80, 120, 180, 240, 320];
const ROUNDS = 5;

const root = path.join(__dirname, '..');
const coreSource = fs.readFileSync(path.join(root, 'gravity_game.js'), 'utf8');
const parts = [.../const PARTS = \[([\s\S]*?)\];/.exec(coreSource)[1].matchAll(/'([^']+)'/g)]
	.map(m => m[1]);
const sources = ['gravity_game.js', ...parts].map(file =>
	[file, fs.readFileSync(path.join(root, file), 'utf8')]);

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

function tradeWorld(seed, count, periodic = false) {
	const trade = new Trade(seed, periodic ? { periodic: true } : undefined);
	const market = GameNode.createMarket();
	const mask = planetMask(count);
	GameNode.deriveEmptyWorlds(market, mask, count, trade.world);
	trade.setPlanetMask(mask);
	trade.setEmptyMask(market.empty, market.heavy);
	trade.advanceTo(420);
	trade.setPlanetLimit(count);
	return trade;
}

function fieldSim(trade, count, precalc) {
	const sim = new GravitySim(trade.worldW, trade.worldH);
	sim.setPeriodic(trade.periodic);
	sim.setPlanets(trade.planetCount, trade.planetX, trade.planetY, trade.planetR,
		trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
	sim.setPlanetMask(planetMask(count));
	const strength = new Float64Array(Trade.PLANETS);
	for (let p = 0; p < count; p++) {
		strength[p] = p === trade.world.capitalPlanet || p === trade.world.arfPlanet ? 1
			: trade.colonyGravityMask[p] ? PlanetGravity.emptyGravity(trade.seed, p)
				: GameNode.planetGravity(trade.seed, p);
	}
	const fill = (t, outX, outY, n) => {
		for (let i = 0; i < n; i++) { outX[i] = trade.planetX[i]; outY[i] = trade.planetY[i]; }
	};
	sim.setField(count, trade.planetR, strength, fill, true);
	sim.setPrecalc(precalc);
	return sim;
}

function predictionSweep(sim, planets) {
	let steps = 0;
	for (let p = 0; p < planets; p++) {
		for (let a = 0; a < 6; a++) {
			for (const speed of SPEEDS) {
				sim.predict(p, a / 6 * Math.PI * 2, speed);
				steps += sim.predSteps;
			}
		}
	}
	return steps;
}

/* No predict() here: this measures live stepping, not live + prediction.
 * stepOne avoids confusing frame calls (step takes seconds) with physics steps. */
function flightSteps(sim, planets) {
	let steps = 0;
	for (let p = 0; p < planets; p++) {
		sim.stepLimit = 4000;
		sim.limitReason = GravitySim.END_TIME;
		sim.launch(p, 0.7, 180);
		while (sim.status === GravitySim.STATUS_FLYING) sim.stepOne();
		steps += sim.liveSteps;
	}
	return steps;
}

function fieldSamples(sim, n) {
	const out = { ax: 0, ay: 0 };
	const columns = 64;
	const rows = Math.ceil(n / columns);
	const w = sim.worldW + 2 * sim.padX, h = sim.worldH + 2 * sim.padY;
	let sum = 0;
	for (let i = 0; i < n; i++) {
		const x = -sim.padX + ((i % columns) + 0.5) / columns * w;
		const y = -sim.padY + (Math.floor(i / columns) + 0.5) / rows * h;
		sim.fieldAt(x, y, out);
		sum += out.ax + out.ay;
	}
	return sum;
}

function timed(work) {
	const start = performance.now();
	const units = work();
	return { ms: performance.now() - start, units };
}

function median(values) {
	return values.slice().sort((a, b) => a - b)[values.length >> 1];
}

function paired(label, prepare, work, unit) {
	const samples = [[], []];
	const units = [[], []];
	// An untimed warm-up also compiles the shared physics code.
	for (let law = 0; law < 2; law++) work(prepare(law));
	for (let round = 0; round < ROUNDS; round++) {
		for (let j = 0; j < 2; j++) {
			const law = (j + round) % 2;
			const fixture = prepare(law);
			const sample = timed(() => work(fixture));
			samples[law].push(sample.ms);
			units[law].push(sample.units);
		}
	}
	const ms = samples.map(median);
	const counts = units.map(median);
	console.log(label + ': direct=' + ms[0].toFixed(2) + ' ms, grid=' + ms[1].toFixed(2) +
		' ms, saving=' + ((1 - ms[1] / ms[0]) * 100).toFixed(1) + '%');
	if (unit) console.log('  ' + unit + ': ' + counts.join(' / ') +
		'; ns/' + unit + ': ' + ms.map((v, i) => (v * 1e6 / counts[i]).toFixed(1)).join(' / '));
}

function main() {
	const count = 26;
	const trade = tradeWorld(7, count);
	const off = fieldSim(trade, count, false);
	const on = fieldSim(trade, count, true);
	const build = timed(() => { GravitySim.readyPrecalc(on); });
	console.log('classic 26, seed 7, signed seeded field; median of ' + ROUNDS + ' alternating pairs');
	console.log('cold root grid: ' + build.ms.toFixed(2) + ' ms, ' +
		(on.precalcGrid().bytes / 1048576).toFixed(2) + ' MiB payload');
	paired('prediction (936 shots)', law => law ? on : off,
		sim => predictionSweep(sim, count), 'step');
	paired('live flight (26 launches)', law => law ? on : off,
		sim => flightSteps(sim, count), 'step');
	paired('fieldAt (all samples inside grid)', law => law ? on : off,
		sim => { fieldSamples(sim, 20000); return 20000; }, 'sample');

	const mask = planetMask(count);
	const opening = fixture => fixture.Game.careerOpenings(trade.world, trade, mask, count,
		null, fixture.sim);
	paired('opening cold (fresh caches, includes probe grids)', law =>
		({ Game: gameFixture(), sim: law ? on : off }), fixture => { opening(fixture); });
	const warm = [0, 1].map(law => ({ Game: gameFixture(), sim: law ? on : off }));
	for (const fixture of warm) opening(fixture);
	paired('opening cache hit', law => warm[law], fixture => { opening(fixture); });

	if (global.gc) {
		global.gc();
		const fixture = { Game: gameFixture(), sim: on };
		global.gc();
		const before = process.memoryUsage();
		const result = opening(fixture);
		global.gc();
		const after = process.memoryUsage();
		console.log('retained cold-opening delta: heap=' + ((after.heapUsed - before.heapUsed) / 1024).toFixed(0) +
			' KiB, buffers=' + ((after.arrayBuffers - before.arrayBuffers) / 1024).toFixed(0) +
			' KiB (trace caches included; not peak memory)');
		assert.strictEqual(opening(fixture), result);
	}

	const torusTrade = tradeWorld(9, 192, true);
	const torus = fieldSim(torusTrade, 192, false);
	assert(torus.periodic && torus.bodyCount === 192 && torus.worldW === 3200 && torus.worldH === 2000);
	torus.ensurePeriodicGrid();
	predictionSweep(torus, 192);
	const context = timed(() => predictionSweep(torus, 192));
	console.log('context: real 192-planet 3200x2000 torus, periodic FFT: ' + context.ms.toFixed(2) +
		' ms / ' + context.units + ' prediction steps (not a direct-law comparison)');
	console.log('PRECALC PERF OK (measurement only; no automatic default decision)');
}

if (require.main === module) main();
module.exports = { fieldSamples, flightSteps, tradeWorld, fieldSim, gameFixture };
