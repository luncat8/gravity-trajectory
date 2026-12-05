/* 0.8.10 stage 4: measure the precalc law against the direct law before any
 * default-on decision.
 *
 * The plan's gate: the checkbox ships default-off and becomes default-on only
 * if the measurements justify it. The cold-build ms alone do not answer "is
 * it better performance during game", so this bench measures the throughput of
 * the workloads the game actually runs — prediction sweeps, the opening
 * exit-probe fans, and live flight stepping — under both laws, on the classic
 * 26-planet field (and the 104-192 torus for context), and reports the build
 * cost separately as context.
 *
 * What is measured:
 *   - grid build: one-off cost to fill + adopt the snapshot (context only)
 *   - prediction: the per-shot cost the aim/planners pay, direct vs precalc
 *   - opening: careerOpenings fan cost, direct vs precalc
 *   - exit probe: the departure solvency scan, direct vs precalc
 *   - flight: live step cost over a predicted flight, direct vs precalc
 *
 * Run: node experiments/precalc_perf_test.js
 */
'use strict';

const path = require('path');
const fs = require('fs');
const vm = require('vm');
const { performance } = require('perf_hooks');

const GravitySim = require('../gravity_sim.js');
const GravityGrid = require('../gravity_grid.js');
const Trade = require('../orbit_sim.js');

/* a fresh GravityGame per fixture: the opening/departure caches are
 * module-level, so each measurement gets its own assembled game */
const root = path.join(__dirname, '..');
const coreSource = fs.readFileSync(path.join(root, 'gravity_game.js'), 'utf8');
const parts = [.../const PARTS = \[([\s\S]*?)\];/.exec(coreSource)[1].matchAll(/'([^']+)'/g)]
	.map(m => m[1]);
const sources = ['gravity_game.js', ...parts].map(file =>
	[file, fs.readFileSync(path.join(root, file), 'utf8')]);

function gameFixture() {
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
		performance: { now: () => performance.now() }
	};
	const context = vm.createContext(externals);
	for (const [file, source] of sources) vm.runInContext(source, context, { filename: file });
	return context.GravityGame;
}

function timeMs(fn) {
	const t0 = performance.now();
	fn();
	return performance.now() - t0;
}

/* a static classic field on the trade field, optionally precalc-ready */
function fieldSim(trade, count, precalc) {
	const sim = new GravitySim(Trade.WORLD_W, Trade.WORLD_H);
	sim.setPlanets(Trade.PLANETS, trade.planetX, trade.planetY, trade.planetR,
		trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
	const mask = new Uint8Array(Trade.PLANETS);
	mask.fill(1, 0, count);
	sim.setPlanetMask(mask);
	const strength = new Float64Array(Trade.PLANETS).fill(1);
	const fill = (t, outX, outY, n) => {
		for (let i = 0; i < n; i++) { outX[i] = trade.planetX[i]; outY[i] = trade.planetY[i]; }
	};
	sim.setField(count, trade.planetR, strength, fill, true);
	sim.setPrecalc(Boolean(precalc));
	if (precalc) GravitySim.readyPrecalc(sim);
	return sim;
}

function tradeWorld(seed) {
	const trade = new Trade(seed);
	trade.advanceTo(420);
	return trade;
}

/* the prediction sweep the aim/planners pay: every planet, a spread of
 * angles and speeds — the dominant per-shot cost in the game */
function predictionSweep(sim, planets, angles, speeds) {
	let worst = 0;
	let count = 0;
	for (let p = 0; p < planets; p++) {
		for (let a = 0; a < angles; a++) {
			const angle = a / angles * Math.PI * 2;
			for (let s = 0; s < speeds.length; s++) {
				sim.predict(p, angle, speeds[s]);
				const pts = sim.predCount;
				if (pts > worst) worst = pts;
				count++;
			}
		}
	}
	return { sweeps: count, points: worst };
}

/* a live flight over a predicted polyline, stepping the sim to landing */
function flightSteps(sim, planet, angle, speed, maxSteps) {
	sim.predict(planet, angle, speed);
	sim.launch(planet, angle, speed);
	sim.stepLimit = maxSteps;
	sim.limitReason = GravitySim.END_TIME;
	let steps = 0;
	while (sim.status === GravitySim.STATUS_FLYING && steps < maxSteps) {
		sim.step(GravitySim.BUDGET_MS);
		steps++;
	}
	return steps;
}

const SPEEDS = [40, 80, 120, 180, 240, 320];

function measure(label, count, build, work) {
	const t0 = performance.now();
	if (build) build();
	const buildMs = performance.now() - t0;
	/* warm then timed */
	work();
	const rounds = 6;
	let total = 0;
	let report = null;
	for (let i = 0; i < rounds; i++) {
		const ms = timeMs(() => { report = work(); });
		total += ms;
	}
	const per = total / rounds;
	console.log(
		label.padEnd(28) +
		' n=' + String(count).padStart(5) +
		' build=' + buildMs.toFixed(1).padStart(7) + 'ms' +
		' work=' + per.toFixed(1).padStart(7) + 'ms' +
		' (' + (per / Math.max(count, 1) * 1000).toFixed(1).padStart(7) + ' us/unit)'
	);
	return { label, buildMs, workMs: per, report };
}

function section(title) {
	console.log('\n' + title);
}

/* --- classic 26-planet field --- */
const trade = tradeWorld(7);
const PLANETS = 26;

section('classic field, 26 planets (' + Trade.WORLD_W + 'x' + Trade.WORLD_H + ')');

const offSim = fieldSim(trade, PLANETS, false);

/* the one-time build cost, measured separately (context for the default) */
function timedBuild() {
	const sim = new GravitySim(Trade.WORLD_W, Trade.WORLD_H);
	sim.setPlanets(Trade.PLANETS, trade.planetX, trade.planetY, trade.planetR,
		trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
	const mask = new Uint8Array(Trade.PLANETS);
	mask.fill(1, 0, PLANETS);
	sim.setPlanetMask(mask);
	const strength = new Float64Array(Trade.PLANETS).fill(1);
	const fill = (t, outX, outY, n) => {
		for (let i = 0; i < n; i++) { outX[i] = trade.planetX[i]; outY[i] = trade.planetY[i]; }
	};
	sim.setField(PLANETS, trade.planetR, strength, fill, true);
	sim.setPrecalc(true);
	const ms = timeMs(() => GravitySim.readyPrecalc(sim));
	return { ms: ms, bytes: sim.precalcGrid().bytes };
}
const build26 = timedBuild();
console.log('grid build (26 planets)      ' + build26.ms.toFixed(1).padStart(7) + 'ms' +
	'  payload=' + (build26.bytes / 1048576).toFixed(2) + ' MiB');

const onSim = fieldSim(trade, PLANETS, true);

const offPred = measure('predict direct', PLANETS * 6 * SPEEDS.length, null,
	() => predictionSweep(offSim, PLANETS, 6, SPEEDS));
const onPred = measure('predict precalc', PLANETS * 6 * SPEEDS.length, null,
	() => predictionSweep(onSim, PLANETS, 6, SPEEDS));

const offFlight = measure('flight direct', 0, null,
	() => flightSteps(offSim, 3, 0.7, 180, 4000));
const onFlight = measure('flight precalc', 0, null,
	() => flightSteps(onSim, 3, 0.7, 180, 4000));

const Game = gameFixture();
const mask = new Uint8Array(Trade.PLANETS);
mask.fill(1, 0, PLANETS);

const offOpen = measure('opening direct', 1, null,
	() => Game.careerOpenings(trade.world, trade, mask, PLANETS, null, offSim));
const onOpen = measure('opening precalc', 1, null,
	() => Game.careerOpenings(trade.world, trade, mask, PLANETS, null, onSim));

/* field sampling: the raw per-sample cost the law changes — the exit/aim
 * probes pay this at every sample point. Sampled inside the grid's covered
 * flight area (the grid is total outside, but only answers from the grid
 * there, so a fair throughput comparison stays inside). */
function fieldSamples(sim, n) {
	const out = { ax: 0, ay: 0 };
	const w = sim.worldW, h = sim.worldH;
	const px = sim.padX, py = sim.padY;
	let acc = 0;
	for (let i = 0; i < n; i++) {
		const x = -px + (i % 64) / 64 * (w + 2 * px);
		const y = -py + ((i / 64) | 0) / 64 * (h + 2 * py);
		sim.fieldAt(x, y, out);
		acc += out.ax + out.ay;
	}
	return acc;
}
const SAMPLES = 20000;
const offExit = measure('field sample direct', SAMPLES, null,
	() => fieldSamples(offSim, SAMPLES));
const onExit = measure('field sample precalc', SAMPLES, null,
	() => fieldSamples(onSim, SAMPLES));

/* --- context: the 104-192 torus --- */
section('context: 192-planet torus (periodic)');

const torusTrade = new Trade(9);
torusTrade.advanceTo(420);
const torusCount = 192;
/* a periodic sim cannot use the classic grid: the precalc law is classic-only,
 * so the torus row shows the direct cost for context only */
const torusSim = new GravitySim(Trade.WORLD_W, Trade.WORLD_H, true);
torusSim.setPlanets(Trade.PLANETS, torusTrade.planetX, torusTrade.planetY, torusTrade.planetR,
	torusTrade.orbitRX, torusTrade.orbitRY, torusTrade.orbitTiltCos, torusTrade.orbitTiltSin);
const tmask = new Uint8Array(Trade.PLANETS);
tmask.fill(1, 0, torusCount);
torusSim.setPlanetMask(tmask);
const tStrength = new Float64Array(Trade.PLANETS).fill(1);
const tFill = (t, outX, outY, n) => {
	for (let i = 0; i < n; i++) { outX[i] = torusTrade.planetX[i]; outY[i] = torusTrade.planetY[i]; }
};
torusSim.setField(torusCount, torusTrade.planetR, tStrength, tFill, true);
const torusPred = measure('predict torus direct', torusCount * 6 * SPEEDS.length, null,
	() => predictionSweep(torusSim, torusCount, 6, SPEEDS));

/* --- summary --- */
section('summary (work ms per run, lower is better)');
function ratio(name, off, on) {
	const saving = off.workMs > 0 ? (1 - on.workMs / off.workMs) * 100 : 0;
	console.log(
		name.padEnd(18) +
		' direct ' + off.workMs.toFixed(1).padStart(8) + 'ms' +
		'  precalc ' + on.workMs.toFixed(1).padStart(8) + 'ms' +
		'  ' + (saving >= 0 ? '+' : '') + saving.toFixed(1).padStart(6) + '%'
	);
}
ratio('prediction', offPred, onPred);
ratio('flight', offFlight, onFlight);
ratio('opening', offOpen, onOpen);
ratio('exit-probe', offExit, onExit);

console.log(
	'\ngrid build (26 planets, one-off): ' + build26.ms.toFixed(1) + 'ms, ' +
	(build26.bytes / 1048576).toFixed(2) + ' MiB payload'
);
console.log('PRECALC PERF OK');
