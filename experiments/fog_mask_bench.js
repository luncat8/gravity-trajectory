/*
 * Fog-mask correctness and architecture benchmark (manual, Node only).
 *
 * Runs the actual fogMask* source from gui_draw_world.js on @napi-rs/canvas
 * (Skia CPU raster). A/B fixtures change only FOG_MASK_PIXEL and the history
 * cap. This replaces the old benchmark's misleading chunk case, which scaled
 * every "tile" to the full screen width instead of tiling the viewport.
 * Timings are flushed microbenchmarks, not evidence of a real-browser speedup;
 * the PIXELS cases isolate write/upload costs rather than a complete mask solve.
 *
 * Run: node experiments/fog_mask_bench.js
 * Needs: npm install --no-save @napi-rs/canvas
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let createCanvas;
try {
	({ createCanvas } = require('@napi-rs/canvas'));
} catch (err) {
	console.error('fog_mask_bench needs @napi-rs/canvas (prebuilt skia rasterizer):');
	console.error('  npm install --no-save @napi-rs/canvas');
	process.exit(1);
}

const PAGE = 200;
const PLANETS = 192;
const sourceFile = fs.readFileSync(path.join(__dirname, '..', 'gui_draw_world.js'), 'utf8');
const sourceStart = sourceFile.indexOf('const FOG_MASK_CHUNK = 200;');
const sourceEnd = sourceFile.indexOf('/* called first on the cargo canvas', sourceStart);
assert.ok(sourceStart >= 0 && sourceEnd > sourceStart, 'fog mask source markers exist');
const MASK_SOURCE = sourceFile.slice(sourceStart, sourceEnd);

function harness(options = {}) {
	const width = options.width || 1200;
	const height = options.height || 200;
	const dpr = options.dpr || 1;
	const pixel = options.pixel || 4;
	const cap = options.cap || 4096;
	const screen = createCanvas(width * dpr, height * dpr);
	const ctx = screen.getContext('2d');
	const env = {
		console,
		document: { createElement: () => createCanvas(1, 1) },
		PLANETS,
		TAU: Math.PI * 2,
		periodicMode: Boolean(options.periodic),
		tradeSim: { worldW: 3200, worldH: 2000 },
		fogDiscCleared: new Float64Array((PLANETS + 12) * 3),
		fogDiscMoving: new Int32Array(PLANETS + 12).fill(-1),
		fogDiscSteps: new Float64Array(PLANETS + 12),
		fogClearedCount: 0,
		fogRefogOn: false,
		canvas: screen,
		ctx,
		view: { scale: 1, dpr, offX: 0, offY: 0, cameraX: 0, cameraY: 0 },
		benchX: new Float64Array(44),
		benchY: new Float64Array(44),
		benchR: new Float64Array(44)
	};
	env.wrapWorldX = x => env.periodicMode ? (x % 3200 + 3200) % 3200 : x;
	env.wrapWorldY = y => env.periodicMode ? (y % 2000 + 2000) % 2000 : y;
	env.worldDeltaX = dx => env.periodicMode
		? ((dx + 1600) % 3200 + 3200) % 3200 - 1600 : dx;
	env.worldDeltaY = dy => env.periodicMode
		? ((dy + 1000) % 2000 + 2000) % 2000 - 1000 : dy;
	env.cameraImageX = x => {
		if (!env.periodicMode) return x;
		const wrapped = env.wrapWorldX(x);
		return wrapped + 3200 * Math.round((env.view.cameraX - wrapped) / 3200);
	};
	env.cameraImageY = y => {
		if (!env.periodicMode) return y;
		const wrapped = env.wrapWorldY(y);
		return wrapped + 2000 * Math.round((env.view.cameraY - wrapped) / 2000);
	};
	vm.createContext(env);
	const source = MASK_SOURCE
		.replace('const FOG_MASK_PIXEL = 4;', 'const FOG_MASK_PIXEL = ' + pixel + ';')
		.replace('const FOG_MASK_CHUNK_CAP = 4096;', 'const FOG_MASK_CHUNK_CAP = ' + cap + ';');
	vm.runInContext(source, env, { filename: 'gui_draw_world.js#fogMask' });
	const get = expression => vm.runInContext(expression, env);
	return { env, get, screen, ctx, width, height, dpr, pixel };
}

function paintNoise(h) {
	h.ctx.setTransform(1, 0, 0, 1, 0, 0);
	h.ctx.globalCompositeOperation = 'source-over';
	h.ctx.globalAlpha = 1;
	h.ctx.fillStyle = 'rgb(100,100,100)';
	h.ctx.fillRect(0, 0, h.screen.width, h.screen.height);
	h.ctx.setTransform(h.dpr, 0, 0, h.dpr, 0, 0);
}

function alphaAt(h, x, y) {
	return h.ctx.getImageData(Math.round(x * h.dpr), Math.round(y * h.dpr), 1, 1).data[3];
}

console.log('SKIA CPU · readback-flushed microbenchmarks; not real-browser/endless frame timings');

/* Correctness: the old cap really does cut this trajectory; the new one does not. */
const legacy = harness({ width: 1200, height: 100, pixel: 1, cap: 256 });
const current = harness({ width: 1200, height: 100, pixel: 4, cap: 4096 });
for (const h of [legacy, current]) {
	h.get(`fogMaskReset(); fogMaskFrame = 1;
		for (let i = 0; i < 300; i++) fogMaskStamp(i * 200 + 100, 100, 60, false);
		fogMaskTrim();`);
}
assert.strictEqual(legacy.get('fogMaskChunks.size'), 256, 'the old cap reproduces the history cut');
assert.strictEqual(current.get('fogMaskChunks.size'), 300, 'the new cap retains the same flight');
assert.strictEqual(current.get(`fogMaskChunks.get('0,0').canvas.width`), 50);
current.env.view.scale = 0.02;
paintNoise(current);
current.get('fogMaskComposite()');
for (const i of [0, 150, 299]) {
	assert.strictEqual(alphaAt(current, i * 4 + 2, 2), 0,
		'cleared alpha survives at trajectory page ' + i);
}
assert.strictEqual(alphaAt(current, 600, 20), 255, 'unknown space remains opaque');
console.log('PASS raster history: old cap 256 → new cap retains all 300 pages; first/middle/last pixels clear');

/* Correctness: endpoints alone would leave this entire midpoint fogged. */
const swept = harness({ width: 1200, height: 200 });
swept.get(`fogMaskReset(); fogMaskFrame = 1; fogClearedCount = 1;
	fogDiscMoving[0] = 7; fogDiscSteps[0] = 1;
	fogDiscCleared[0] = 100; fogDiscCleared[1] = 100; fogDiscCleared[2] = 40;
	fogMaskStampCurrent();
	fogMaskFrame++; fogDiscSteps[0] = 2; fogDiscCleared[0] = 1100; fogMaskStampCurrent();`);
paintNoise(swept);
swept.get('fogMaskComposite()');
for (let x = 100; x <= 1100; x += 20) {
	assert.strictEqual(alphaAt(swept, x, 100), 0, 'swept brush is continuous at x=' + x);
}
assert.strictEqual(alphaAt(swept, 600, 160), 255, 'the sweep does not clear outside its brush');
console.log('PASS raster sweep: every 20-unit sample across a 1000-unit frame segment is clear');

/* A seek with an unchanged flight counter must not paint the space between
 * the old and new absolute positions, even when the distance is large. */
const sought = harness({ width: 5200, height: 200 });
sought.get(`fogMaskReset(); fogMaskFrame = 1; fogClearedCount = 1;
	fogDiscMoving[0] = 4; fogDiscSteps[0] = 10;
	fogDiscCleared[0] = 100; fogDiscCleared[1] = 100; fogDiscCleared[2] = 40;
	fogMaskStampCurrent();
	fogMaskFrame++; fogDiscCleared[0] = 5000; fogMaskStampCurrent();`);
paintNoise(sought);
sought.get('fogMaskComposite()');
assert.strictEqual(alphaAt(sought, 2500, 100), 255, 'a same-step seek leaves the midpoint fogged');
assert.strictEqual(alphaAt(sought, 5000, 100), 0, 'the sought endpoint is cleared');
console.log('PASS raster same-step seek: endpoint clear, midpoint remains opaque');

/* Correctness: wrapped images share storage, and re-fog still restores current discs. */
const periodic = harness({ periodic: true });
periodic.get('fogMaskReset(); fogMaskStamp(-100, 500, 150, false)');
const periodicBefore = periodic.get('fogMaskChunks.size');
periodic.get('fogMaskStamp(3100, 500, 150, false)');
assert.strictEqual(periodic.get('fogMaskChunks.size'), periodicBefore);
const seamSweep = harness({ periodic: true, width: 400, height: 200 });
seamSweep.get(`fogMaskReset(); fogMaskFrame = 1; fogClearedCount = 1;
	fogDiscMoving[0] = 9; fogDiscSteps[0] = 1;
	fogDiscCleared[0] = 3180; fogDiscCleared[1] = 500; fogDiscCleared[2] = 40;
	fogMaskStampCurrent();
	fogMaskFrame++; fogDiscSteps[0] = 2; fogDiscCleared[0] = 20; fogMaskStampCurrent();`);
assert.strictEqual(seamSweep.get(`fogMaskChunks.has('8,2')`), false,
	'a wrapped sweep does not paint the world midpoint');
assert.strictEqual(seamSweep.get(`fogMaskChunks.get('15,2').ctx.getImageData(45, 25, 1, 1).data[3]`), 255,
	'the left seam page has real cleared pixels');
assert.strictEqual(seamSweep.get(`fogMaskChunks.get('0,2').ctx.getImageData(5, 25, 1, 1).data[3]`), 255,
	'the right seam page has real cleared pixels');
console.log('PASS raster periodic sweep: short seam segment, no world-long corridor');
const faded = harness({ width: 200, height: 200 });
faded.get(`fogMaskReset(); fogClearedCount = 1; fogDiscMoving[0] = -1;
	fogDiscCleared[0] = 100; fogDiscCleared[1] = 100; fogDiscCleared[2] = 60;
	fogMaskStampCurrent();`);
const centreAlpha = () => faded.get(`fogMaskChunks.get('0,0').ctx.getImageData(25, 25, 1, 1).data[3]`);
assert.strictEqual(centreAlpha(), 255);
faded.get('fogRefogOn = true; fogMaskNextFadeAt = 0; fogMaskRefog(1000);');
assert.ok(centreAlpha() < 255 && centreAlpha() > 0, 're-fog reduces old alpha');
faded.get('fogMaskStampCurrent()');
assert.strictEqual(centreAlpha(), 255, 'the current fixed disc is restored after re-fog');
console.log('PASS raster periodic canonicalization and re-fog/current-disc alpha');

function ms(fn, frames, flush) {
	for (let i = 0; i < 4; i++) {
		fn();
		if (flush) flush();
	}
	const start = process.hrtime.bigint();
	for (let i = 0; i < frames; i++) {
		fn();
		/* Skia may defer raster work. A tiny readback makes each timing include
		 * the frame it names instead of charging it to a later operation. */
		if (flush) flush();
	}
	return Number(process.hrtime.bigint() - start) / 1e6 / frames;
}

function compositeFixture(pixel, dpr) {
	const h = harness({ width: 1920, height: 1080, dpr, pixel });
	h.env.view.scale = 0.91;
	h.env.view.offX = 13.37;
	h.env.view.offY = -207.91;
	const minX = Math.floor((-h.env.view.offX / 0.91) / PAGE) - 1;
	const maxX = Math.ceil(((1920 - h.env.view.offX) / 0.91) / PAGE) + 1;
	const minY = Math.floor((-h.env.view.offY / 0.91) / PAGE) - 1;
	const maxY = Math.ceil(((1080 - h.env.view.offY) / 0.91) / PAGE) + 1;
	let id = 0;
	for (let cy = minY; cy <= maxY; cy++) for (let cx = minX; cx <= maxX; cx++) {
		h.get(`fogMaskStamp(${cx * PAGE + 100}, ${cy * PAGE + 100}, ${70 + id++ % 3 * 20}, false)`);
	}
	/* Offscreen history is included: the compositor still scans the Map, while
	 * only the visible page images reach the rasterizer. */
	for (let i = 0; i < 300; i++) h.get(`fogMaskStamp(${100000 + i * PAGE}, 100000, 60, false)`);
	const noise = createCanvas(h.screen.width, h.screen.height);
	const nctx = noise.getContext('2d');
	nctx.fillStyle = 'rgb(90,90,90)';
	nctx.fillRect(0, 0, noise.width, noise.height);
	const run = () => {
		h.ctx.setTransform(1, 0, 0, 1, 0, 0);
		h.ctx.drawImage(noise, 0, 0);
		h.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		h.get('fogMaskComposite()');
	};
	run.flush = () => h.ctx.getImageData(0, 0, 1, 1);
	return run;
}

function median(values) {
	const sorted = values.slice().sort((a, b) => a - b);
	return sorted[sorted.length >> 1];
}

for (const dpr of [1, 2]) {
	const frames = dpr === 1 ? 15 : 3;
	const full = compositeFixture(1, dpr);
	const compact = compositeFixture(4, dpr);
	const fullTimes = [], compactTimes = [];
	for (let round = 0; round < 3; round++) {
		if (round % 2 === 0) {
			fullTimes.push(ms(full, frames, full.flush));
			compactTimes.push(ms(compact, frames, compact.flush));
		} else {
			compactTimes.push(ms(compact, frames, compact.flush));
			fullTimes.push(ms(full, frames, full.flush));
		}
	}
	console.log(`COMPOSITE 1920×1080 CSS @dpr${dpr}: 200×200 pages ${median(fullTimes).toFixed(3)} ms · ` +
		`50×50 pages ${median(compactTimes).toFixed(3)} ms (150 visible + 300 offscreen pages; ` +
		`runs ${fullTimes.map(v => v.toFixed(2)).join('/')} vs ${compactTimes.map(v => v.toFixed(2)).join('/')})`);
}

for (const pixel of [1, 4]) {
	const h = harness({ width: 200, height: 200, pixel });
	for (let i = 0; i < 44; i++) {
		h.env.benchX[i] = (i * 197) % 3200;
		h.env.benchY[i] = (i * 61) % 2000;
		h.env.benchR[i] = 60 + i % 5 * 80;
	}
	const stamp = () => h.get(`for (let i = 0; i < 44; i++)
		fogMaskStamp(benchX[i], benchY[i], benchR[i], false)`);
	const sweep = () => h.get('fogMaskSweep(0, 100, 1000, 100, 40, false)');
	console.log(`STAMP ${pixel === 1 ? '200×200' : '50×50'} pages: 44 discs ` +
		`${ms(stamp, 60).toFixed(3)} ms · swept 1000 units/r40 ${ms(sweep, 20).toFixed(3)} ms`);
}

/* Isolated pixel-write/upload costs, not a complete alternative mask solve. */
const W = 1920, H = 1080;
const pixelScreen = createCanvas(W, H);
const pixelCtx = pixelScreen.getContext('2d');
const fullImage = pixelCtx.createImageData(W, H);
for (let i = 0; i < fullImage.data.length; i += 4) {
	fullImage.data[i] = fullImage.data[i + 1] = fullImage.data[i + 2] = 255;
	fullImage.data[i + 3] = (i / 4) % 7 ? 255 : 0;
}
const fullPixels = () => {
	const data = fullImage.data;
	for (let i = 3; i < data.length; i += 4) data[i] = (i & 255);
	pixelCtx.putImageData(fullImage, 0, 0);
};
const pixelFlush = () => pixelCtx.getImageData(0, 0, 1, 1);
console.log(`PIXELS isolated full-screen JS write + putImageData: ${ms(fullPixels, 10, pixelFlush).toFixed(3)} ms/frame @1080p`);

const small = createCanvas(640, 360);
const smallCtx = small.getContext('2d');
const smallImage = smallCtx.createImageData(640, 360);
for (let i = 0; i < smallImage.data.length; i += 4) {
	smallImage.data[i] = smallImage.data[i + 1] = smallImage.data[i + 2] = 255;
	smallImage.data[i + 3] = (i / 4) % 7 ? 255 : 0;
}
const noise = createCanvas(W, H);
const nctx = noise.getContext('2d');
nctx.fillStyle = 'rgb(90,90,90)';
nctx.fillRect(0, 0, W, H);
const uploadedPixels = () => {
	smallCtx.putImageData(smallImage, 0, 0);
	pixelCtx.setTransform(1, 0, 0, 1, 0, 0);
	pixelCtx.drawImage(noise, 0, 0);
	pixelCtx.save();
	pixelCtx.globalCompositeOperation = 'destination-out';
	pixelCtx.drawImage(small, 0, 0, W, H);
	pixelCtx.restore();
};
console.log(`PIXELS isolated 640×360 putImageData + scaled composite: ${ms(uploadedPixels, 10, pixelFlush).toFixed(3)} ms/frame @1080p`);
console.log('FOG MASK RASTER/BENCH OK');
