/*
 * Career weather view (0.8.8 slices B/D): the off-by-default view select and a
 * cached raster + contour bitmap, drawn under the world layers. The wear view
 * shows the live debris field (game_debris.js — the gameplay field the ship
 * wear reads); the interference view shows the interference that cuts the
 * OBS report ranges — the natural field (OrbitWeather) plus the planet
 * jammers (game_market.interferenceAt) — whose cut areas gui_draw_world.js
 * draws on top. Read-only: it owns its fields
 * and buffers and never touches careers, markets, trajectories, RNG or save
 * payloads.
 *
 * Time is the shared career clock in game seconds (game.clockSteps · DT): it stops with
 * the paused world clock, follows waits step by step, restarts with a replay and is the
 * same for every company and fleet ship. Wall time only throttles and slices the work.
 *
 * Part of the gui family (0.5 plan): a flat global script, no IIFE, no build,
 * file:// friendly. Loaded by index.html; nothing here is exported per file.
 */

'use strict';

const weatherViewEl = $('weatherView');
const weatherViewLabelEl = $('weatherViewLabel');
const weatherNoteEl = $('weatherNote');

/* grid cells per min(width, height): the approved prototype's 160 × 100 on a 1600 × 1000 map */
const WEATHER_CELLS_PER_SIZE = 100;
/* target bitmap width; contours are stroked at this resolution, then scaled with the view */
const WEATHER_BITMAP_PX = 1600;
/* a running clock rebuilds at most this often; sampling is sliced into frame budgets */
const WEATHER_REFRESH_MS = 250;
const WEATHER_SLICE_MS = 2;
/* overlay alpha per fill level: the approved colours over the backdrop, clear below the first contour */
const WEATHER_FILL_ALPHA = [0, 0.3, 0.4, 0.5, 0.6];
const WEATHER_LINE_PX = 1.2;
const WEATHER_EFFECTS = { [WEATHER_WEAR]: OrbitWeather.WEAR, [WEATHER_INTERFERENCE]: OrbitWeather.INTERFERENCE };

let weatherView = WEATHER_OFF;

/* RGBA per effect and fill level, built once */
const weatherRgba = new Uint8Array(OrbitWeather.FILL.length * WEATHER_FILL_ALPHA.length * 4);
const weatherGpuFills = [];
const weatherGpuLines = [];
for (let e = 0; e < OrbitWeather.FILL.length; e++) {
	const fills = new Float32Array(WEATHER_FILL_ALPHA.length * 4);
	for (let level = 0; level < WEATHER_FILL_ALPHA.length; level++) {
		const i = (e * WEATHER_FILL_ALPHA.length + level) * 4;
		const rgb = OrbitWeather.FILL[e][level];
		weatherRgba.set(rgb, i);
		weatherRgba[i + 3] = Math.round(WEATHER_FILL_ALPHA[level] * 255);
		const f = level * 4;
		fills[f] = rgb[0] / 255;
		fills[f + 1] = rgb[1] / 255;
		fills[f + 2] = rgb[2] / 255;
		fills[f + 3] = WEATHER_FILL_ALPHA[level];
	}
	weatherGpuFills.push(fills);
	const hexLines = OrbitWeather.LINES[e];
	const lines = new Float32Array(hexLines.length * 3);
	for (let k = 0; k < hexLines.length; k++) {
		const hex = parseInt(hexLines[k].slice(1), 16);
		lines[k * 3] = ((hex >> 16) & 255) / 255;
		lines[k * 3 + 1] = ((hex >> 8) & 255) / 255;
		lines[k * 3 + 2] = (hex & 255) / 255;
	}
	weatherGpuLines.push(lines);
}
const weatherGpuOpts = {
	values: null,
	cols: 0,
	rows: 0,
	width: 0,
	height: 0,
	contours: OrbitWeather.CONTOURS,
	fills: null,
	lines: null,
	lineWidth: WEATHER_LINE_PX,
	key: ''
};

/*
 * Render-owned state. `fields` are separate from any future live/forecast fields, so
 * preparing a render time cannot move gameplay. Geometry keys decide when the fields and
 * buffers are rebuilt; `effect`/`time` describe the finished bitmap, `build*` the slice
 * in progress (buildRow < 0 = idle). The counters are for tests and measurements.
 */
const weatherCache = {
	seed: 0, width: 0, height: 0, periodic: false,
	fields: [null, null],
	x0: 0, y0: 0, spanX: 0, spanY: 0, cols: 0, rows: 0, px: 1,
	values: null, raster: null, rasterCtx: null, image: null, bitmap: null, bitmapCtx: null,
	buildEffect: -1, buildTime: 0, buildRow: -1, buildMs: 0, startedAt: -Infinity,
	effect: -1, time: 0, ready: false, gpuPainted: false,
	builds: 0, resets: 0, samples: 0, sampleMs: 0, paintMs: 0, lastBuildMs: 0, lastPaintMs: 0
};

function weatherVisible() {
	return weatherView !== WEATHER_OFF && careerRule();
}

function weatherSeconds() {
	return GravitySim.gameSeconds(game.clockSteps);
}

function syncWeatherUi() {
	const career = careerRule();
	if (weatherViewLabelEl) weatherViewLabelEl.hidden = !career;
	if (weatherViewEl) weatherViewEl.value = weatherView;
	if (weatherNoteEl) {
		weatherNoteEl.hidden = !career || weatherView === WEATHER_OFF;
		weatherNoteEl.textContent = weatherView === WEATHER_WEAR
			? 'debris wear · live gameplay field'
			: 'interference · cuts OBS report range';
	}
}

function setWeatherView(next) {
	weatherView = WEATHER_VIEWS.includes(next) ? next : WEATHER_OFF;
	saveSetting('weatherView', weatherView);
	syncWeatherUi();
}

function weatherGeometryChanged(world) {
	const c = weatherCache;
	return c.fields[0] === null || c.seed !== world.seed || c.width !== world.width ||
		c.height !== world.height || c.periodic !== Boolean(world.periodic);
}

/* a torus shows one period; a bounded map the whole flight area, where ships still fly */
function resetWeatherGeometry(world) {
	const c = weatherCache;
	c.seed = world.seed;
	c.width = world.width;
	c.height = world.height;
	c.periodic = Boolean(world.periodic);
	c.fields[OrbitWeather.WEAR] = OrbitWeather.createField(world, OrbitWeather.WEAR);
	c.fields[OrbitWeather.INTERFERENCE] = OrbitWeather.createField(world, OrbitWeather.INTERFERENCE);
	c.x0 = c.periodic ? 0 : -tradeSim.areaPadX();
	c.y0 = c.periodic ? 0 : -tradeSim.areaPadY();
	c.spanX = world.width - 2 * c.x0;
	c.spanY = world.height - 2 * c.y0;
	const cell = Math.min(world.width, world.height) / WEATHER_CELLS_PER_SIZE;
	c.cols = Math.ceil(c.spanX / cell);
	c.rows = Math.ceil(c.spanY / cell);
	c.px = Math.max(2, Math.min(8, Math.round(WEATHER_BITMAP_PX / c.cols)));
	c.values = new Float32Array((c.cols + 1) * (c.rows + 1));
	c.raster = document.createElement('canvas');
	c.raster.width = c.cols;
	c.raster.height = c.rows;
	c.rasterCtx = c.raster.getContext('2d');
	c.image = c.rasterCtx.createImageData(c.cols, c.rows);
	c.bitmap = document.createElement('canvas');
	c.bitmap.width = c.cols * c.px;
	c.bitmap.height = c.rows * c.px;
	c.bitmapCtx = c.bitmap.getContext('2d');
	c.ready = false;
	c.effect = -1;
	c.buildRow = -1;
	c.resets += 1;
}

/* the wear view's source: the live debris field captured at build start,
 * with the fraction of the game second already accrued for the view blend
 * (game_debris.debrisViewAt). Null = no field on this map → empty view. */
let weatherDebris = null;
let weatherDebrisFrac = 0;

function startWeatherBuild(effect, t, now) {
	const c = weatherCache;
	if (effect === OrbitWeather.WEAR) {
		weatherDebris = game.market && game.market.debris ? game.market.debris : null;
		weatherDebrisFrac = weatherDebris
			? Math.max(0, Math.min(1, t - weatherDebris.engine.t)) : 0;
	} else {
		OrbitWeather.prepareField(c.fields[effect], t);
	}
	c.buildEffect = effect;
	c.buildTime = t;
	c.buildRow = 0;
	c.buildMs = 0;
	c.startedAt = now;
}

/* samples whole grid rows until the budget is spent; true when the grid is complete */
function sampleWeatherRows(budgetMs) {
	const c = weatherCache;
	const field = c.fields[c.buildEffect];
	const stride = c.cols + 1;
	const stepX = c.spanX / c.cols;
	const stepY = c.spanY / c.rows;
	const start = performance.now();
	let elapsed = 0;
	const debris = c.buildEffect === OrbitWeather.WEAR;
	while (c.buildRow <= c.rows && elapsed < budgetMs) {
		const y = c.y0 + c.buildRow * stepY;
		const row = c.buildRow * stride;
		for (let x = 0; x <= c.cols; x++) {
			const sx = c.x0 + x * stepX;
			c.values[row + x] = debris
				? (weatherDebris ? GravityGame.debrisViewAt(weatherDebris, sx, y, weatherDebrisFrac) : 0)
				: GravityGame.interferenceAt(game.market, tradeSim, field, sx, y);
		}
		c.buildRow += 1;
		elapsed = performance.now() - start;
	}
	c.buildMs += elapsed;
	c.sampleMs += elapsed;
	return c.buildRow > c.rows;
}

function weatherLevel(v) {
	const levels = OrbitWeather.CONTOURS;
	let level = 0;
	while (level < levels.length && v >= levels[level]) level++;
	return level;
}

/* marching squares as independent short segments, open at the raster edge (prototype rule) */
function traceWeatherContours(g, values, cols, rows, threshold, px) {
	const stride = cols + 1;
	g.beginPath();
	for (let y = 0; y < rows; y++) {
		for (let x = 0; x < cols; x++) {
			const i = y * stride + x;
			const a = values[i], b = values[i + 1];
			const c = values[i + stride + 1], d = values[i + stride];
			const ia = a >= threshold, ib = b >= threshold, ic = c >= threshold, id = d >= threshold;
			if (ia === ib && ib === ic && ic === id) continue;
			let open = false, x0 = 0, y0 = 0;
			if (ia !== ib) {
				x0 = x + (threshold - a) / (b - a); y0 = y; open = true;
			}
			if (ib !== ic) {
				const ex = x + 1, ey = y + (threshold - b) / (c - b);
				if (open) { g.moveTo(x0 * px, y0 * px); g.lineTo(ex * px, ey * px); open = false; }
				else { x0 = ex; y0 = ey; open = true; }
			}
			if (id !== ic) {
				const ex = x + (threshold - d) / (c - d), ey = y + 1;
				if (open) { g.moveTo(x0 * px, y0 * px); g.lineTo(ex * px, ey * px); open = false; }
				else { x0 = ex; y0 = ey; open = true; }
			}
			if (ia !== id && open) {
				g.moveTo(x0 * px, y0 * px);
				g.lineTo(x * px, (y + (threshold - a) / (d - a)) * px);
			}
		}
	}
	g.stroke();
}

function tryPaintWeatherGpu(c, g) {
	if (typeof gpuEngineMode === 'undefined' || !gpuEngineMode) return false;
	const gpu = root.GravityGPU;
	if (!gpu || typeof gpu.renderWeather !== 'function' || !gpu.probe || !gpu.probe().available) return false;
	weatherGpuOpts.values = c.values;
	weatherGpuOpts.cols = c.cols;
	weatherGpuOpts.rows = c.rows;
	weatherGpuOpts.width = c.bitmap.width;
	weatherGpuOpts.height = c.bitmap.height;
	weatherGpuOpts.contours = OrbitWeather.CONTOURS;
	weatherGpuOpts.fills = weatherGpuFills[c.buildEffect];
	weatherGpuOpts.lines = weatherGpuLines[c.buildEffect];
	weatherGpuOpts.lineWidth = WEATHER_LINE_PX;
	weatherGpuOpts.key = c.seed + ':' + c.cols + 'x' + c.rows + ':' + c.buildEffect + ':' + (c.builds + 1);
	const src = gpu.renderWeather(weatherGpuOpts);
	if (!src) return false;
	g.clearRect(0, 0, c.bitmap.width, c.bitmap.height);
	g.imageSmoothingEnabled = false;
	g.drawImage(src, 0, 0, c.bitmap.width, c.bitmap.height);
	return true;
}

/* fill each cell by its corner mean, upscale smoothly, then stroke the approved contours */
function paintWeather() {
	const c = weatherCache;
	const start = performance.now();
	const g = c.bitmapCtx;
	if (tryPaintWeatherGpu(c, g)) {
		c.gpuPainted = true;
	} else {
		c.gpuPainted = false;
		const values = c.values;
		const stride = c.cols + 1;
		const data = c.image.data;
		const base = c.buildEffect * WEATHER_FILL_ALPHA.length;
		for (let y = 0; y < c.rows; y++) {
			for (let x = 0; x < c.cols; x++) {
				const i = y * stride + x;
				const v = (values[i] + values[i + 1] + values[i + stride] + values[i + stride + 1]) * 0.25;
				const src = (base + weatherLevel(v)) * 4;
				const dst = (y * c.cols + x) * 4;
				data[dst] = weatherRgba[src];
				data[dst + 1] = weatherRgba[src + 1];
				data[dst + 2] = weatherRgba[src + 2];
				data[dst + 3] = weatherRgba[src + 3];
			}
		}
		c.rasterCtx.putImageData(c.image, 0, 0);
		g.clearRect(0, 0, c.bitmap.width, c.bitmap.height);
		g.imageSmoothingEnabled = true;
		g.drawImage(c.raster, 0, 0, c.bitmap.width, c.bitmap.height);
		g.lineWidth = WEATHER_LINE_PX;
		const lines = OrbitWeather.LINES[c.buildEffect];
		for (let level = 0; level < OrbitWeather.CONTOURS.length; level++) {
			g.strokeStyle = lines[level];
			traceWeatherContours(g, values, c.cols, c.rows, OrbitWeather.CONTOURS[level], c.px);
		}
	}
	c.effect = c.buildEffect;
	c.time = c.buildTime;
	c.ready = true;
	c.buildRow = -1;
	c.builds += 1;
	c.samples += (c.cols + 1) * (c.rows + 1);
	c.lastBuildMs = c.buildMs;
	c.lastPaintMs = performance.now() - start;
	c.paintMs += c.lastPaintMs;
}

/*
 * Keeps the bitmap at the shared clock: nothing while it matches (a paused clock costs one
 * comparison), an immediate full build when first shown or the effect changes, otherwise
 * a throttled rebuild sampled across frames and painted in the next one, while the old
 * bitmap stays on screen.
 */
function updateWeatherCache(now) {
	const c = weatherCache;
	const world = tradeSim.world;
	if (weatherGeometryChanged(world)) resetWeatherGeometry(world);
	const effect = WEATHER_EFFECTS[weatherView];
	const t = weatherSeconds();
	/* a clock rollback (a replay seek or a restored run) invalidates the bitmap at
	 * once: the cached frame shows a future the clock no longer has, and the wall-time
	 * throttle would leave it on screen for a quarter second */
	const rewound = t < c.time;
	const urgent = !c.ready || c.effect !== effect || rewound;
	if (c.buildRow >= 0 && c.buildEffect !== effect) c.buildRow = -1;
	/* a sliced grid is painted in a frame of its own */
	if (c.buildRow > c.rows) {
		paintWeather();
		return;
	}
	if (c.buildRow < 0) {
		if (!urgent && c.time === t) return;
		if (!urgent && now - c.startedAt < WEATHER_REFRESH_MS) return;
		startWeatherBuild(effect, t, now);
	}
	if (sampleWeatherRows(urgent ? Infinity : WEATHER_SLICE_MS) && urgent) paintWeather();
}

/* called inside the world transform (and the torus clip), under every world layer */
function drawWeather(now) {
	if (!weatherVisible()) return;
	updateWeatherCache(now);
	const c = weatherCache;
	if (!c.ready) return;
	if (c.periodic && cameraPeriodic()) {
		const firstX = Math.ceil((view.worldLeft - c.x0 - c.spanX) / c.width);
		const lastX = Math.floor((view.worldRight - c.x0) / c.width);
		const firstY = Math.ceil((view.worldTop - c.y0 - c.spanY) / c.height);
		const lastY = Math.floor((view.worldBottom - c.y0) / c.height);
		for (let iy = firstY; iy <= lastY; iy++) {
			for (let ix = firstX; ix <= lastX; ix++) {
				ctx.drawImage(c.bitmap, c.x0 + ix * c.width, c.y0 + iy * c.height,
					c.spanX, c.spanY);
			}
		}
		return;
	}
	ctx.drawImage(c.bitmap, c.x0, c.y0, c.spanX, c.spanY);
}

if (weatherViewEl) {
	weatherViewEl.addEventListener('change', () => setWeatherView(weatherViewEl.value));
}
