/*
 * 0.8.10/0.8.11 browser stage — expPrecalc, GPU capability gating and budgeted precalc readiness
 * pump, and topology mutual exclusion:
 *
 *  0. WebGL2 capability absence disables the optional GPU builder control;
 *  1. off: the pump never prepares anything and reports ready;
 *  2. on: toggling #expPrecalc enables the law across live/bot/probe sims,
 *     slices every live grid per frame, reports progress in the status line,
 *     and holds launches until ready; the first ready frame launches normally;
 *  3. a field change re-closes the gate and the frames rebuild it;
 *  4. abandoning a planning search cancels the opening probe's build;
 *  5. topology switches (FFT / endless) disable and clear #expPrecalc.
 *
 * Run: node experiments/precalc_page_test.js
 */
'use strict';

const assert = require('assert');
const vm = require('vm');
const { loadPage } = require('./dom_stub.js');

let passed = 0;
function check(name, fn) {
	fn();
	passed++;
	console.log('ok - ' + name);
}

const env = loadPage({ search: '?seed=5' });
const get = expr => vm.runInContext(expr, env.context);
env.runFrames(2, 16);
/* the stub's clock only moves between frames, so no budget would ever run
 * out: tick it 0.01 ms per read (the grid reads it every 32 cells), which
 * makes slicing real and every run identical */
get(`(() => {
	const base = performance.now;
	let ticks = 0;
	performance.now = () => base() + (ticks += 0.01);
})()`);

/* count tryReadyPrecalc calls made by the page */
get(`globalThis.precalcTries = 0;
	globalThis.originalTryReady = GravitySim.tryReadyPrecalc;
	GravitySim.tryReadyPrecalc = function (sim) {
		globalThis.precalcTries++;
		return globalThis.originalTryReady(sim);
	};`);

/* aim the active ship at a fixed shot and try to launch it */
function tryFire() {
	return get(`(() => {
		const sim = activeSim();
		const shots = game.shots.length;
		aimBody = 0; aimAngle = 0.7; aimSpeed = 1.2; armed = true;
		fire(NO_ABORT);
		return { flying: sim.status === STATUS_FLYING, shots: game.shots.length - shots };
	})()`);
}

check('GPU toggle probes capability and stays disabled without WebGL2', () => {
	assert.strictEqual(get("document.getElementById('expGpu').disabled"), true);
	assert.ok(get("document.getElementById('expGpuLabel').title").includes('unavailable'));
});

check('off: the pump prepares nothing and the page is ready', () => {
	assert.strictEqual(get('typeof GravityGrid'), 'object', 'index.html loads gravity_grid.js');
	assert.strictEqual(get('cargoSim.precalc'), false, 'default-off');
	get('globalThis.precalcTries = 0');
	env.runFrames(3, 16);
	assert.strictEqual(get('globalThis.precalcTries'), 0, 'no grid preparation while off');
	assert.strictEqual(get('GravityScene.precalcReady()'), true);
	assert.strictEqual(get('GravityScene.precalcProgress()'), 1);
	assert.ok(!/preparing gravity field/.test(get('statusText()')));
});

check('on: launches hold until the frames have built every live grid', () => {
	env.toggle('expPrecalc');
	assert.strictEqual(get('precalcMode'), true, 'checkbox enables precalcMode');
	assert.strictEqual(get('helperProbe.precalc'), true, 'helper probe shares the law');
	assert.strictEqual(get('bot.probe.precalc'), true, 'bot probe shares the law');
	assert.strictEqual(get('GravityScene.pumpPrecalc(0)'), false, 'one slice cannot build a grid');
	const progress = get('GravityScene.precalcProgress()');
	assert.ok(progress >= 0 && progress < 1, 'partial progress ' + progress);
	assert.ok(/^preparing gravity field · \d+ %$/.test(get('statusText()')), get('statusText()'));
	const held = tryFire();
	assert.strictEqual(held.flying, false, 'no launch');
	assert.strictEqual(held.shots, 0, 'no recorded shot');
	let frames = 0;
	let last = progress;
	while (!get('GravityScene.precalcReady()')) {
		env.runFrames(1, 16);
		const now = get('GravityScene.precalcProgress()');
		if (!get('GravityScene.precalcReady()')) {
			assert.ok(now >= 0 && now <= 1, 'progress stays in range');
		}
		last = now;
		assert.ok(++frames < 2000, 'bounded readiness');
	}
	assert.ok(frames > 1, 'readiness took several frames (' + frames + ')');
	assert.strictEqual(last, 1);
	assert.ok(get('cargoSim.precalcGrid() !== null'), 'root grid ready');
	assert.strictEqual(get('GravityScene.precalcGrid()'), get('cargoSim.precalcGrid()'),
		'GravityScene exposes the immutable snapshot');
	assert.ok(get('bot.probe.precalcGrid() !== null && bot.player.sim.precalcGrid() !== null'),
		'bot chain ready');
	assert.ok(!/preparing gravity field/.test(get('statusText()')));
	const url = get('buildShareUrl(false, false)');
	assert.ok(url.includes('pg=1'), 'share URL carries pg=1 · ' + url);
	const fired = tryFire();
	assert.strictEqual(fired.flying, true, 'the first ready frame launches');
	assert.strictEqual(fired.shots, 1, 'and records the shot');
	console.log('  ready after ' + frames + ' frames');
});

check('a field change closes the gate again and the frames rebuild it', () => {
	env.runFrames(400, 16);
	get('stopGame(); startGame(6, false)');
	assert.strictEqual(get('cargoSim.precalc'), true, 'the law survives a restart');
	get('cargoSim.invalidateField()');
	assert.strictEqual(get('GravityScene.pumpPrecalc(0)'), false, 'invalidated grid is not ready');
	let frames = 0;
	while (!get('GravityScene.precalcReady()')) {
		env.runFrames(1, 16);
		assert.ok(++frames < 2000, 'bounded rebuild');
	}
	assert.ok(get('cargoSim.precalcGrid() !== null'));
});

check('abandoning a planning search cancels the opening probe build', () => {
	get(`globalThis.cancels = 0;
		globalThis.originalCancel = GravityGame.cancelOpeningPrecalc;
		GravityGame.cancelOpeningPrecalc = function () {
			globalThis.cancels++;
			return globalThis.originalCancel();
		};
		careerPlanning = true;
		careerPlanSearch = { step: () => ({ done: false }) };
		cancelCareerPlanning();`);
	assert.strictEqual(get('globalThis.cancels'), 1, 'cancelled once');
	assert.strictEqual(get('careerPlanning'), false);
	get('cancelCareerPlanning()');
	assert.strictEqual(get('globalThis.cancels'), 1, 'no search, nothing to cancel');
	get('GravityGame.cancelOpeningPrecalc = globalThis.originalCancel');
});

check('topology switches disable and clear expPrecalc', () => {
	assert.strictEqual(get('precalcMode'), true);
	env.choose('topologyFft');
	assert.strictEqual(get('precalcMode'), false, 'FFT clears precalcMode');
	assert.strictEqual(get('cargoSim.precalc'), false);
	assert.strictEqual(get(`document.getElementById('expPrecalc').disabled`), true, 'disabled on torus');
	assert.strictEqual(get(`document.getElementById('expPrecalc').checked`), false);
	get(`document.getElementById('topologyFft').checked = false`);
	env.choose('topologyNormal');
	assert.strictEqual(get(`document.getElementById('expPrecalc').disabled`), false);
});

get('GravitySim.tryReadyPrecalc = globalThis.originalTryReady');
console.log('precalc_page_test: ' + passed + ' checks passed');
