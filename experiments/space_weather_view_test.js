/*
 * Career weather view (0.8.8 slices B/D) on the real page in the stub DOM:
 * the view select and its setting, career-only wiring, the shared clock (pause, run,
 * seek), cache invalidation (effect, topology, seed), torus seams, sliced rebuilds,
 * and that drawing never touches the save payload, the world clock or Math.random.
 * The wear view shows the live debris field (empty until the first clock step;
 * periodic maps wrap it); interference keeps the natural-weather preview.
 *
 * Run: node experiments/space_weather_view_test.js
 */
'use strict';

const assert = require('assert');
const vm = require('vm');
const { loadPage, mapSearch } = require('./dom_stub.js');
const Weather = require('../orbit_weather.js');

const run = (env, expr) => vm.runInContext(expr, env.context);
const cache = env => run(env, 'weatherCache');
const clockSeconds = env => run(env, 'GravitySim.gameSeconds(game.clockSteps)');
const savePayload = env => run(env, 'JSON.stringify(GravityMaps.captureState(mapRunInfo()))');

function choose(env, value) {
	const el = env.elements.get('weatherView');
	el.value = value;
	env.fireElement(el, 'change');
}

/* records drawImage calls of the weather bitmap on the world canvas */
function spyBitmapDraws(env) {
	const spy = { count: 0, args: null };
	const g = run(env, 'ctx');
	const base = g.drawImage;
	g.drawImage = function (img, x, y, w, h) {
		if (img === run(env, 'weatherCache.bitmap')) {
			spy.count += 1;
			spy.args = [x, y, w, h];
		}
		return base.apply(this, arguments);
	};
	return spy;
}

/* the cached grid equals a fresh sample of its source: the natural field
 * prepared at the cache time for interference, the live debris view (at the
 * cache time and blend fraction) for wear — all zeros when the map has no
 * field yet. Interference must reach a contour; wear only if it has density. */
function assertGridMatches(env, label) {
	const c = cache(env);
	const stride = c.cols + 1;
	const points = [[0, 0], [c.cols, c.rows], [Math.floor(c.cols / 2), Math.floor(c.rows / 3)],
		[Math.floor(c.cols / 5), Math.floor(c.rows * 0.7)], [c.cols - 3, 4]];
	let max = 0;
	if (c.effect === Weather.WEAR) {
		const field = run(env, 'game.market && game.market.debris ? game.market.debris : null');
		const frac = field ? Math.max(0, Math.min(1, c.time - field.engine.t)) : 0;
		for (const [gx, gy] of points) {
			const sx = c.x0 + gx * c.spanX / c.cols, sy = c.y0 + gy * c.spanY / c.rows;
			const want = field
				? run(env, 'GravityGame.debrisViewAt(game.market.debris, ' + sx + ', ' + sy + ', ' + frac + ')')
				: 0;
			assert.ok(Math.abs(c.values[gy * stride + gx] - want) < 1e-6, label + ' grid ' + gx + ',' + gy);
		}
		for (let i = 0; i < c.values.length; i++) max = Math.max(max, c.values[i]);
		if (max <= Weather.CONTOURS[0]) return; // no field or no density yet
	} else {
		const world = run(env, 'tradeSim.world');
		const field = Weather.prepareField(Weather.createField(world, c.effect), c.time);
		for (const [gx, gy] of points) {
			const want = Weather.sampleField(field, c.x0 + gx * c.spanX / c.cols, c.y0 + gy * c.spanY / c.rows);
			assert.ok(Math.abs(c.values[gy * stride + gx] - want) < 1e-6, label + ' grid ' + gx + ',' + gy);
		}
		for (let i = 0; i < c.values.length; i++) max = Math.max(max, c.values[i]);
		assert.ok(max > Weather.CONTOURS[0], label + ': the grid reaches a contour');
	}
	/* clear below the first contour, the approved colours above it */
	const data = c.image.data;
	let clear = 0, tinted = 0;
	for (let i = 0; i < data.length; i += 4) {
		if (data[i + 3] === 0) { clear += 1; continue; }
		tinted += 1;
		const rgb = [data[i], data[i + 1], data[i + 2]];
		const effect = c.effect === Weather.WEAR ? 0 : c.effect;
		assert.ok(Weather.FILL[effect].slice(1).some(col => col.every((v, k) => v === rgb[k])),
			label + ' approved fill');
	}
	assert.ok(clear > 0 && tinted > 0, label + ': both clear space and weather are painted');
}

/* --- 1. other modes: no control, no work, even with a stored choice --------- */
{
	const env = loadPage({ search: '?mode=lab&seed=5', storage: { 'gravity.weatherView': 'wear' } });
	const spy = spyBitmapDraws(env);
	env.runFrames(4, 16);
	assert.strictEqual(env.elements.get('weatherViewLabel').hidden, true, 'lab hides the weather control');
	assert.strictEqual(env.elements.get('weatherNote').hidden, true, 'lab hides the preview note');
	assert.strictEqual(cache(env).fields[0], null, 'lab never creates weather fields');
	assert.strictEqual(spy.count, 0, 'lab never draws weather');
}

/* --- 2. career: off by default, select wiring, first build at the clock ---- */
const storage = {};
const env = loadPage({ search: mapSearch(42), storage });
const ui = env.elements;
const spy = spyBitmapDraws(env);
env.runFrames(3, 16);
assert.ok(run(env, 'careerPaused'), 'the career boots paused');
assert.strictEqual(ui.get('weatherViewLabel').hidden, false, 'career shows the weather control');
assert.strictEqual(ui.get('weatherView').value, 'off', 'off by default');
assert.strictEqual(ui.get('weatherNote').hidden, true, 'no note while off');
assert.strictEqual(cache(env).fields[0], null, 'off creates no fields');
assert.strictEqual(spy.count, 0, 'off draws nothing');

const saveBefore = savePayload(env);
const tradeBefore = run(env, 'tradeSim.t');
choose(env, 'wear');
assert.strictEqual(storage['gravity.weatherView'], 'wear', 'the choice is stored');
assert.strictEqual(ui.get('weatherNote').hidden, false, 'the preview note shows while on');
env.runFrames(1, 16);
{
	const c = cache(env);
	const world = run(env, 'tradeSim.world');
	assert.strictEqual(c.ready, true, 'first frame builds the bitmap at once');
	assert.strictEqual(c.builds, 1);
	assert.strictEqual(c.effect, Weather.WEAR);
	assert.strictEqual(c.time, clockSeconds(env), 'cache time is the shared clock in game seconds');
	assert.deepStrictEqual([c.seed, c.width, c.height, c.periodic],
		[world.seed, world.width, world.height, Boolean(world.periodic)], 'geometry follows the trade world');
	assert.strictEqual(c.periodic, false);
	assert.strictEqual(c.x0, -run(env, 'tradeSim.areaPadX()'), 'bounded map covers the flight area');
	assert.strictEqual(c.spanX, run(env, 'tradeSim.areaW()'));
	assert.strictEqual(c.spanY, run(env, 'tradeSim.areaH()'));
	assert.strictEqual(c.cols, 240, 'prototype density: 100 cells per map size');
	assert.deepStrictEqual(spy.args, [c.x0, c.y0, c.spanX, c.spanY], 'bitmap drawn over the area in world units');
	assertGridMatches(env, 'paused wear');
	/* the boot clock has never stepped, so there is no debris field yet and
	 * the wear view is honestly empty (the pool appears with the first step) */
	assert.strictEqual(run(env, 'game.market && game.market.debris ? 1 : 0'), 0,
		'no field before the first clock step');
	const data = c.image.data;
	for (let i = 0; i < data.length; i += 4) {
		assert.strictEqual(data[i + 3], 0, 'empty wear view paints nothing');
	}
}

/* --- 3. read-only: no save, clock, trade or RNG change from any rebuild ---- */
{
	const random = run(env, 'Math.random');
	run(env, 'Math.random = () => { throw new Error("weather used Math.random"); }');
	try {
		for (const view of ['interference', 'wear', 'interference', 'wear']) {
			run(env, 'weatherView = "' + view + '"; drawWeather(performance.now())');
		}
		run(env, 'weatherCache.ready = false; drawWeather(performance.now())');
	} finally {
		env.context.__random = random;
		run(env, 'Math.random = __random; delete __random;');
	}
	assert.strictEqual(savePayload(env), saveBefore, 'save payload unchanged by weather');
	assert.strictEqual(run(env, 'tradeSim.t'), tradeBefore, 'world clock unchanged');
	assert.strictEqual(cache(env).effect, Weather.WEAR);
}

/* --- 4. paused clock: no rebuilds; effect switches rebuild immediately ----- */
{
	const builds = cache(env).builds;
	env.runFrames(30, 300);
	assert.strictEqual(cache(env).builds, builds, 'a paused clock never rebuilds');
	choose(env, 'interference');
	env.runFrames(1, 16);
	assert.strictEqual(cache(env).effect, Weather.INTERFERENCE, 'effect switch rebuilds at once');
	assert.strictEqual(cache(env).builds, builds + 1);
	assertGridMatches(env, 'paused interference');
	choose(env, 'off');
	const draws = spy.count;
	env.runFrames(5, 300);
	assert.strictEqual(spy.count, draws, 'off stops drawing');
	assert.strictEqual(cache(env).builds, builds + 1, 'off stops building');
	assert.strictEqual(ui.get('weatherNote').hidden, true);
	choose(env, 'wear');
	env.runFrames(1, 16);
	assert.strictEqual(cache(env).effect, Weather.WEAR);
}

/* --- 5. running clock: throttled rebuilds that follow game seconds -------- */
{
	env.click('careerClock');
	assert.ok(!run(env, 'careerPaused'), 'clock running');
	const builds = cache(env).builds;
	env.runFrames(10, 16);
	assert.ok(clockSeconds(env) > 0, 'the clock advanced');
	assert.ok(cache(env).builds - builds <= 1, 'refreshes are throttled: ' + (cache(env).builds - builds));
	env.runFrames(12, 120);
	assert.ok(cache(env).builds - builds >= 2, 'a running clock keeps the bitmap moving');
	assert.ok(cache(env).time <= clockSeconds(env) && cache(env).time > 0, 'cache time trails the clock');
	env.click('careerClock');
	assert.ok(run(env, 'careerPaused'));
	env.runFrames(3, 300);
	assert.strictEqual(cache(env).time, clockSeconds(env), 'after pausing the bitmap settles on the paused clock');
	assertGridMatches(env, 'after running');
	/* a wait fast-forwards the same clock step by step; the overlay lands on its end */
	const before = clockSeconds(env);
	run(env, 'waitCareer()');
	assert.ok(run(env, 'careerWaitBusy()'), 'wait started');
	for (let i = 0; i < 400 && run(env, 'careerWaitBusy()'); i++) env.runFrames(1, 20);
	env.runFrames(3, 300);
	assert.ok(clockSeconds(env) - before >= 59.9, 'wait moved the clock ~60 game s');
	assert.strictEqual(cache(env).time, clockSeconds(env), 'overlay follows the waited clock');
}

/* --- 5b. game seconds, not orbit minutes: the sky rate does not speed weather */
{
	const slow = loadPage({ search: mapSearch(42) + '&rate=0.5', storage: { 'gravity.weatherView': 'wear' } });
	slow.click('careerClock');
	slow.runFrames(40, 40);
	slow.click('careerClock');
	slow.runFrames(3, 300);
	const seconds = clockSeconds(slow);
	assert.ok(seconds > 1, 'the clock ran');
	assert.notStrictEqual(run(slow, 'tradeSim.t'), seconds, 'orbit clock differs at rate 0.5');
	assert.strictEqual(cache(slow).time, seconds, 'weather reads game seconds');
}

/* --- 6. time seek: a replay restart reconstructs earlier weather ---------- */
{
	const steps = run(env, 'game.clockSteps');
	run(env, 'game.clockSteps = 240');
	env.runFrames(3, 300);
	assert.strictEqual(cache(env).time, 2, 'seek back to 2 game seconds');
	assertGridMatches(env, 'seek back');
	run(env, 'game.clockSteps = 120 * 600');
	env.runFrames(3, 300);
	assert.strictEqual(cache(env).time, 600, 'seek forward to 600 game seconds');
	assertGridMatches(env, 'seek forward');
	run(env, 'game.clockSteps = ' + steps);
	env.runFrames(3, 300);
	assert.strictEqual(cache(env).time, clockSeconds(env), 'restored clock');
}

/* --- 6b. rewind: a clock rollback rebuilds at once, not after the throttle ---- */
{
	const steps = run(env, 'game.clockSteps');
	env.click('careerClock');
	env.runFrames(6, 16);
	assert.ok(cache(env).ready, 'the cache settled while the clock ran');
	/* force a build at the current wall time so the throttle window is fresh */
	const builds0 = cache(env).builds;
	run(env, 'updateWeatherCache(' + env.now() + ')');
	assert.ok(cache(env).builds >= builds0, 'the cache builds on request');
	assert.ok(env.now() - cache(env).startedAt < run(env, 'WEATHER_REFRESH_MS'),
		'the rebuild throttle is still active');
	/* a rewind inside the throttle window must not wait for it to expire */
	const builds = cache(env).builds;
	run(env, 'game.clockSteps = 2');
	env.runFrames(1, 16);
	assert.strictEqual(cache(env).time, clockSeconds(env), 'a rewind rebuilds on the next fast frame');
	assert.strictEqual(cache(env).builds, builds + 1, 'the rewind build is immediate');
	assertGridMatches(env, 'rewind');
	env.click('careerClock');
	run(env, 'game.clockSteps = ' + steps);
	env.runFrames(2, 300);
	assert.strictEqual(cache(env).time, clockSeconds(env), 'restored clock after the rewind test');
}

/* --- 7. sliced rebuild keeps the old bitmap until the new one is complete -- */
{
	const c = cache(env);
	const perf = run(env, 'performance');
	const realNow = perf.now;
	let tick = realNow();
	perf.now = () => (tick += 0.25);
	try {
		run(env, 'game.clockSteps += 120');
		const before = c.time;
		const builds = c.builds;
		run(env, 'updateWeatherCache(weatherCache.startedAt + WEATHER_REFRESH_MS)');
		assert.ok(c.buildRow > 0 && c.buildRow <= c.rows, 'one slice samples part of the grid: ' + c.buildRow);
		assert.strictEqual(c.time, before, 'the drawn bitmap keeps its time mid-build');
		assert.strictEqual(c.builds, builds);
		for (let i = 0; i < 400 && c.buildRow >= 0; i++) run(env, 'updateWeatherCache(0)');
		assert.strictEqual(c.buildRow, -1, 'the slices finish');
		assert.strictEqual(c.time, before + 1, 'the finished bitmap shows the build time');
		assertGridMatches(env, 'sliced');
	} finally {
		perf.now = realNow;
		run(env, 'game.clockSteps -= 120');
	}
	env.runFrames(3, 300);
}

/* --- 8. topology and seed: fields and buffers rebuilt, torus seams match --- */
function periodicStart(seed) {
	const mask = new Array(run(env, 'OrbitWorld.PLANETS')).fill('0');
	for (const p of [0, 1, 2, 3, 10, 20, 45, 72, 100, 130, 160, 191]) mask[p] = '1';
	return {
		v: 1, kind: 'start', name: 'periodic sparse 12', fft: true, seed: seed, universe: 12,
		seats: [100, 191], targetPay: 1.4, rule: 'career', bot: 'easy', player: 'bot',
		cheat: null, startMode: 'planet', rate: 1, gs: 1, fs: 1, ws: 1, ps: 1, rs: 1, ys: 1,
		ht: false, state: { mask: mask.join('') }
	};
}
{
	const resets = cache(env).resets;
	assert.ok(env.context.startMapRecord(periodicStart(11)), 'periodic career starts');
	run(env, 'GravityScene.drainCareerPlanning()');
	env.runFrames(1, 16);
	const c = cache(env);
	const world = run(env, 'tradeSim.world');
	assert.strictEqual(world.periodic, true);
	assert.strictEqual(c.resets, resets + 1, 'topology change recreates fields and buffers');
	assert.deepStrictEqual([c.seed, c.width, c.height, c.periodic], [world.seed, world.width, world.height, true]);
	assert.deepStrictEqual([c.x0, c.y0, c.spanX, c.spanY], [0, 0, world.width, world.height], 'torus shows one period');
	assert.strictEqual(c.time, clockSeconds(env));
	assertGridMatches(env, 'periodic');
	const stride = c.cols + 1;
	for (let y = 0; y <= c.rows; y++) {
		assert.ok(Math.abs(c.values[y * stride] - c.values[y * stride + c.cols]) < 1e-6, 'x seam row ' + y);
	}
	for (let x = 0; x <= c.cols; x++) {
		assert.ok(Math.abs(c.values[x] - c.values[c.rows * stride + x]) < 1e-6, 'y seam col ' + x);
	}
	const seed = c.seed;
	assert.ok(env.context.startMapRecord(periodicStart(12)), 'second periodic seed starts');
	run(env, 'GravityScene.drainCareerPlanning()');
	env.runFrames(1, 16);
	assert.strictEqual(c.resets, resets + 2, 'seed change recreates the fields');
	assert.notStrictEqual(c.seed, seed);
	assertGridMatches(env, 'periodic seed 12');
}

/* --- 9. factory reset, stored boot -------------------------------------- */
{
	assert.strictEqual(run(env, 'resetAllSettings()'), true, 'factory reset runs');
	assert.strictEqual(run(env, 'weatherView'), 'off', 'reset turns the preview off');
	assert.strictEqual(ui.get('weatherView').value, 'off');
	assert.ok(!('gravity.weatherView' in storage), 'reset clears the stored choice');
	const stored = loadPage({ search: mapSearch(42), storage: { 'gravity.weatherView': 'interference' } });
	stored.runFrames(1, 16);
	assert.strictEqual(stored.elements.get('weatherView').value, 'interference', 'stored choice boots');
	assert.strictEqual(stored.elements.get('weatherNote').hidden, false);
	assert.strictEqual(cache(stored).effect, Weather.INTERFERENCE);
	const bad = loadPage({ search: mapSearch(42), storage: { 'gravity.weatherView': 'storm' } });
	assert.strictEqual(run(bad, 'weatherView'), 'off', 'unknown stored value falls back to off');
}

/* --- 10. the same running career with and without the overlay ------------- */
{
	const play = view => {
		const page = loadPage({ search: mapSearch(42), storage: { 'gravity.weatherView': view } });
		page.click('careerClock');
		page.runFrames(90, 40);
		return [run(page, 'game.clockSteps'), savePayload(page), run(page, 'weatherCache.builds')];
	};
	const off = play('off');
	const on = play('wear');
	assert.ok(off[0] > 0, 'the clock ran');
	assert.strictEqual(on[0], off[0], 'same clock with the overlay');
	assert.strictEqual(on[1], off[1], 'same save payload with the overlay');
	assert.strictEqual(off[2], 0);
	assert.ok(on[2] >= 3, 'the overlay rebuilt while running: ' + on[2]);
}

console.log('SPACE WEATHER VIEW OK · career-only preview, shared clock, cache, topology, read-only');
