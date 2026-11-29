/*
 * Cost of the career weather preview on the stub page with a real timer: full rebuild
 * (sampling + raster/contour JS), contour segment count, the largest sliced frame and the
 * per-frame cost while the clock is paused. Canvas calls are stub no-ops, so browser
 * putImageData/drawImage/stroke costs are not included.
 *
 * Run: node experiments/space_weather_view_bench.js
 */
'use strict';

const vm = require('vm');
const { performance } = require('perf_hooks');
const { loadPage, mapSearch } = require('./dom_stub.js');

const run = (env, expr) => vm.runInContext(expr, env.context);
const median = list => list.slice().sort((a, b) => a - b)[list.length >> 1];

function periodicStart(env) {
	const mask = new Array(run(env, 'OrbitWorld.PLANETS')).fill('0');
	for (const p of [0, 1, 2, 3, 10, 20, 45, 72, 100, 130, 160, 191]) mask[p] = '1';
	return {
		v: 1, kind: 'start', name: 'periodic sparse 12', fft: true, seed: 11, universe: 12,
		seats: [100, 191], targetPay: 1.4, rule: 'career', bot: 'easy', player: 'bot',
		cheat: null, startMode: 'planet', rate: 1, gs: 1, fs: 1, ws: 1, ps: 1, rs: 1, ys: 1,
		ht: false, state: { mask: mask.join('') }
	};
}

function measure(label, env) {
	run(env, 'weatherView = WEATHER_WEAR');
	env.runFrames(1, 16);
	env.context.performance.now = () => performance.now();
	const c = run(env, 'weatherCache');
	const paint = c.bitmapCtx;
	let segments = 0;
	const moveTo = paint.moveTo;
	const build = [], raster = [];
	for (let i = 0; i < 9; i++) {
		run(env, 'game.clockSteps = ' + (i * 120 * 70));
		paint.moveTo = function () { segments += 1; };
		run(env, 'weatherCache.ready = false; updateWeatherCache(0)');
		paint.moveTo = moveTo;
		build.push(c.lastBuildMs);
		raster.push(c.lastPaintMs);
	}
	let slice = 0, frames = 0;
	run(env, 'game.clockSteps += 120');
	let now = c.startedAt + 1000;
	do {
		const t0 = performance.now();
		run(env, 'updateWeatherCache(' + now + ')');
		slice = Math.max(slice, performance.now() - t0);
		frames += 1;
		now += 16;
	} while (c.buildRow >= 0);
	const t0 = performance.now();
	for (let i = 0; i < 1000; i++) run(env, 'drawWeather(' + now + ')');
	const idleUs = (performance.now() - t0);
	console.log(label + ' · grid ' + c.cols + 'x' + c.rows + ' (' + (c.cols + 1) * (c.rows + 1) +
		' samples) · bitmap ' + c.bitmap.width + 'x' + c.bitmap.height +
		' · full sample ' + median(build).toFixed(1) + ' ms · raster+contour js ' + median(raster).toFixed(1) +
		' ms · ' + Math.round(segments / 9) + ' segments · sliced ' + frames + ' frames, max ' +
		slice.toFixed(1) + ' ms · paused frame ' + idleUs.toFixed(1) + ' us');
}

const bounded = loadPage({ search: mapSearch(42) });
measure('bounded 1600x1000 (flight area 2400x1500)', bounded);
const torus = loadPage({ search: mapSearch(42) });
torus.context.startMapRecord(periodicStart(torus));
run(torus, 'GravityScene.drainCareerPlanning()');
measure('periodic 3200x2000', torus);
