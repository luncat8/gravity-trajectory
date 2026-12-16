/* Gravity zone ("potential") view, planet profit+gravity cards, and view cycling.
 * Run: node experiments/gravity_view_test.js
 */
'use strict';

const assert = require('assert');
const vm = require('vm');
const GravitySim = require('../gravity_sim.js');
const GravityField = require('../gravity_field.js');
const { loadPage, mapSearch } = require('./dom_stub.js');

/* Z sums each body's signed g spread over a bump: a lone body reads its own g. */
const sim = new GravitySim(1000, 1000);
const radius = new Float64Array([10, 10]);
const strength = new Float64Array([1, -1]);
sim.setField(2, radius, strength, (t, x, y) => {
	x[0] = 300; y[0] = 300; x[1] = 700; y[1] = 300;
}, true);
const pull = GravityField.zoneAt(sim, 300, 300);
const push = GravityField.zoneAt(sim, 700, 300);
assert.ok(Math.abs(pull - 1) < 0.01 && Math.abs(push + 1) < 0.01,
	'a body reads its own g at its centre: ' + pull + ' / ' + push);
assert.ok(Math.abs(GravityField.zoneAt(sim, 300, 300 + GravityField.ZONE_R) - 0.25) < 0.01,
	'one spread radius out the bump is a quarter of the centre');
assert.ok(Math.abs(GravityField.zoneAt(sim, 500, 300)) < 0.1, 'between distant bodies it fades out');
sim.setScales(2, 1);
assert.ok(Math.abs(GravityField.zoneAt(sim, 300, 300) - 2 * pull) < 1e-9, 'the world multiplier scales every zone');
sim.setScales(1, 1);

/* Magnitude tone is normalized at A_REF and keeps the reference point fixed for every base. */
const anchors = [
	{ base: 3, accelerations: [3.1, 17.6, 40.7, 111.1, 810.5] },
	{ base: 200, accelerations: [0.2, 1.5, 7.3, 111.1, 315848] }
];
for (const pin of anchors) {
	for (let i = 0; i < GravityField.MAG_TICKS.length; i++) {
		const z = GravityField.MAG_TICKS[i];
		const m = (Math.pow(pin.base, z / 2) - 1) / (pin.base - 1);
		assert.ok(Math.abs(GravityField.toneMagnitude(m, pin.base) - z) < 1e-10,
			'tone anchor b ' + pin.base + ' z ' + z);
	}
	assert.ok(Math.abs(GravityField.toneMagnitude(1, pin.base) - 2) < 1e-12,
		'A_REF remains z=2 at base ' + pin.base);
	for (let i = 0; i < pin.accelerations.length; i++) {
		const z = GravityField.toneMagnitude(pin.accelerations[i] / GravityField.A_REF, pin.base);
		assert.ok(Math.abs(z - GravityField.MAG_TICKS[i]) < 0.04,
			'published acceleration anchor b ' + pin.base + ' z ' + z);
	}
}
assert.strictEqual(Math.round(GravityField.tonePosition(3)), 142, 'log slider maps base 3 to position 142');
assert.strictEqual(GravityField.MAG_DIV, 8);
/* the legend ticks read real values off the fitted law: 1, 2 and 5 of the tone ramp */
assert.deepStrictEqual(GravityField.MAG_LEGEND_TICKS, [1, 2, 5]);
assert.strictEqual(Math.round(GravityField.A_REF), 111, 'A_REF stays as the fallback anchor');

/* Palette: negative blue, near zero clear, positive green, heavy red; alpha = |Z|. */
const colour = { zone: 0, alpha: 0, a: 0, r: 0, g: 0, b: 0 };
const zone = z => GravityField.sampleZone(z, colour);
const label = () => colour.r + '/' + colour.g + '/' + colour.b + '/' + colour.a;
zone(-1);
assert.ok(colour.b > colour.g && colour.b > colour.r && colour.a === 255, 'negative gravity is blue: ' + label());
zone(1.2);
assert.ok(colour.g > colour.r + 40 && colour.g > colour.b + 40 && colour.a === 255,
	'positive gravity is green, not red or blue: ' + label());
zone(3);
assert.ok(colour.r > colour.g + 60 && colour.r > colour.b + 60, 'a heavy planet is red: ' + label());
zone(GravityField.HEAVY_G);
assert.deepStrictEqual([colour.r, colour.g, colour.b], [255, 72, 56], 'red is solid from the heavy line');
zone(1.5);
assert.ok(colour.r > 240 && colour.g > 190 && colour.b < 100, 'green reaches red through amber: ' + label());
zone(0);
assert.strictEqual(colour.a, 0, 'zero gravity is fully transparent');
for (const z of [-0.8, -0.5, -0.1, 0.1, 0.3, 0.75, 1, 1.7, -2.5, 6]) {
	zone(z);
	assert.strictEqual(colour.a, Math.round(Math.min(1, Math.abs(z)) * 255), 'alpha is |Z| up to 1 at ' + z);
}
/* smooth: premultiplied colour never jumps, not at the sign flip nor where alpha saturates */
let prev = null;
let maxStep = 0;
for (let z = -2; z <= 6; z += 0.001) {
	zone(z);
	const now = [colour.r * colour.a / 255, colour.g * colour.a / 255, colour.b * colour.a / 255];
	if (prev) maxStep = Math.max(maxStep, ...now.map((v, i) => Math.abs(v - prev[i])));
	prev = now;
}
assert.ok(maxStep < 1.5, 'palette steps at most ' + maxStep.toFixed(2) + ' levels per 0.001 of Z');

/* The legend key is the same palette: clear in the middle, blue and red at its ends. */
const key = GravityField.legendGradient(-1, 3.5);
assert.ok(/^linear-gradient\(90deg, rgba\(42, 116, 255, 1\.000\) 0\.00%/.test(key), 'key starts blue: ' + key.slice(0, 60));
assert.ok(key.includes('rgba(72, 235, 139, 0.000) 22.22%'), 'key is clear at g = 0');
assert.ok(/rgba\(255, 72, 56, 1\.000\) 66\.67%/.test(key), 'key is red at the heavy line');

/* The 1/4-res fallback uses the same palette as the reference sampler. */
const w = 160, hgt = 100;
const view = { dpr: 1, scale: 0.8, offX: 0, offY: 0 };
const pixels = new Uint8ClampedArray(w * hgt * 4);
GravityField.renderBuffer(pixels, w, hgt, sim, view, 640, 400, 'potential');
let maxDiff = 0;
for (let y = 0; y < hgt; y++) {
	for (let x = 0; x < w; x++) {
		const wx = (2 - view.offX) / view.scale + x * (4 / view.scale);
		const wy = (2 - view.offY) / view.scale + y * (4 / view.scale);
		zone(GravityField.zoneAt(sim, wx, wy));
		const p = (y * w + x) * 4;
		maxDiff = Math.max(maxDiff, Math.abs(pixels[p] - colour.r), Math.abs(pixels[p + 1] - colour.g),
			Math.abs(pixels[p + 2] - colour.b), Math.abs(pixels[p + 3] - colour.a));
	}
}
assert.ok(maxDiff <= 1, 'zone raster differs from reference by ' + maxDiff);
sim.setScales(0, 1);
GravityField.renderBuffer(pixels, w, hgt, sim, view, 640, 400, 'potential');
assert.ok(pixels.every((v, i) => i % 4 !== 3 || v === 0), 'zero gravity collapses the zone map to transparent');
sim.setScales(1, 1);
GravityField.renderBuffer(pixels, w, hgt, sim, view, 640, 400, 'field');
assert.ok(pixels.every((v, i) => i % 4 !== 3 || v === 255), 'the direction field stays opaque');

/* The magnitude grid gathers a smooth signed zone and uses direct |a| as its reference. */
const magSim = new GravitySim(800, 500);
const magStrength = new Float64Array([0.25, -0.25]);
magSim.setField(2, radius, magStrength, (_t, x, y) => {
	x[0] = 200; y[0] = 250; x[1] = 600; y[1] = 250;
}, true);
const magW = 160, magH = 100, magCssW = 640, magCssH = 400;
const magView = { scale: 1, offX: 0, offY: 0 };
const magPixels = new Uint8ClampedArray(magW * magH * 4);
GravityField.renderBuffer(magPixels, magW, magH, magSim, magView, magCssW, magCssH, 'magnitude');
/* the zone radius is the fixed spread law; the tone reference is whatever the
 * one-shot auto-fit produced — the comparison below reads both back */
const magZoneR = GravityField.ZONE_R;
const magRef = GravityField.toneRefValue();
assert.ok(magRef > 0 && isFinite(magRef), 'auto-fit produced a positive tone reference');
const magColour = { zone: 0, alpha: 0, a: 0, r: 0, g: 0, b: 0 };
let magMaxDiff = 0, magDiffSum = 0;
for (let y = 0; y < magH; y++) {
	for (let x = 0; x < magW; x++) {
		const wx = (x + 0.5) * magCssW / magW;
		const wy = (y + 0.5) * magCssH / magH;
		let zoneValue = 0, ax = 0, ay = 0;
		for (let i = 0; i < 2; i++) {
			const dx = magSim.bodyX[i] - wx, dy = magSim.bodyY[i] - wy;
			const d2 = dx * dx + dy * dy;
			const bump = 1 / (1 + d2 / (magZoneR * magZoneR));
			zoneValue += magStrength[i] * bump * bump;
			const r2 = d2 + 3600;
			const factor = 400000 * magStrength[i] / (r2 * Math.sqrt(r2));
			ax += dx * factor; ay += dy * factor;
		}
		const displayZone = zoneValue < 0 ? zoneValue
			: GravityField.toneMagnitude(Math.hypot(ax, ay) / magRef, 3);
		GravityField.sampleZone(displayZone, magColour);
		magColour.alpha = Math.min(Math.abs(zoneValue), 1);
		magColour.a = Math.round(magColour.alpha * 255);
		const p = (y * magW + x) * 4, alpha = magPixels[p + 3] / 255;
		const diff = Math.max(
			Math.abs(magPixels[p] * alpha - magColour.r * magColour.alpha),
			Math.abs(magPixels[p + 1] * alpha - magColour.g * magColour.alpha),
			Math.abs(magPixels[p + 2] * alpha - magColour.b * magColour.alpha),
			Math.abs(magPixels[p + 3] - magColour.a));
		magMaxDiff = Math.max(magMaxDiff, diff);
		magDiffSum += diff;
	}
}
assert.ok(magMaxDiff <= 2 && magDiffSum / (magW * magH) < 0.5,
	'magnitude cell gather tracks direct output (max ' + magMaxDiff.toFixed(2) +
	', mean ' + (magDiffSum / (magW * magH)).toFixed(2) + ')');
const negativePixel = (62 * magW + 149) * 4;
assert.ok(magPixels[negativePixel + 2] > magPixels[negativePixel] + 40,
	'a negative-strength body paints blue at its centre');
magSim.setScales(0, 1);
GravityField.renderBuffer(magPixels, magW, magH, magSim, magView, magCssW, magCssH, 'magnitude');
assert.ok(magPixels.every((v, i) => i % 4 !== 3 || v === 0), 'zero-gravity magnitude alpha is clear');

/* The border samples beyond the view, paints a warm strip for repelling sources,
 * and does no source work while hidden or disabled. */
const borderRenderer = GravityField.create({ getContext: () => null });
borderRenderer.setMode('magnitude');
borderRenderer.setMagnitudeOptions(3, true);
const borderSim = {
	bodyCount: 1,
	bodyX: new Float64Array([320]),
	bodyY: new Float64Array([200]),
	strength: new Float64Array([-2000]),
	gravityScale: 1,
	periodic: false
};
const borderView = { scale: 1, offX: 0, offY: 0 };
assert.strictEqual(borderRenderer.stepFarBorder(borderSim, borderView, 640, 400, 6, false), true,
	'bounded border stations finish in one pass');
const borderRects = [];
const borderCtx = {
	globalAlpha: 1,
	save() {},
	restore() {},
	fillRect(x, y, w, h) { borderRects.push({ color: this.fillStyle, x, y, w, h }); }
};
assert.ok(borderRenderer.drawFarBorder(borderCtx, 640, 400));
/* four stacked levels (L2..L5): every station span paints its own quarter-band
 * of the 5%-of-min-edge strip; bands whose tone stays under the floor draw
 * nothing (this seed's far levels fall below it — that is the LOD floor) */
const borderBand = Math.min(640, 400) * 0.05 / GravityField.BORDER_LEVELS;
assert.strictEqual(GravityField.BORDER_LEVELS, 4, 'four stacked far levels');
assert.ok(borderRects.length >= 18, 'the nearest band draws every station span: ' + borderRects.length);
assert.ok(borderRects.every(rect => rect.color.startsWith('rgba(')), 'every band span carries an rgba fill');
assert.ok(borderRects.every(rect => rect.w === borderBand + 1 || rect.h === borderBand + 1),
	'each span is one quarter-strip band deep (band ' + borderBand + ')');
borderRenderer.invalidate();
assert.strictEqual(borderRenderer.stepFarBorder(new Proxy({}, { get() { throw new Error('fog read a hidden field'); } }),
	borderView, 640, 400, 6, true), false, 'fog suppresses border sampling');
borderRenderer.setMagnitudeOptions(3, false);
assert.strictEqual(borderRenderer.stepFarBorder(new Proxy({}, { get() { throw new Error('disabled border sampled'); } }),
	borderView, 640, 400, 6, false), false, 'disabled border does no sampling');

/* the lazy per-level cadence: once every band is done, a pan inside the
 * nearest level's chunk (2048 × 0.1 world px) must not re-sample anything,
 * while a chunk crossing re-samples the near band only */
borderRenderer.setMagnitudeOptions(3, true);
{
	let passes = 0;
	while (!borderRenderer.stepFarBorder(borderSim, borderView, 640, 400, 6, false)) {
		assert.ok(++passes < 50, 'the border finishes in a bounded number of passes');
	}
}
assert.strictEqual(borderRenderer.farBorderReady(), true, 'all four bands finish');
const samplesReady = borderRenderer.borderSamples();
const nearView = { scale: 1, offX: borderView.offX - 100, offY: borderView.offY };
assert.strictEqual(borderRenderer.stepFarBorder(borderSim, nearView, 640, 400, 6, false), true,
	'a pan inside the chunk leaves the bands done');
assert.strictEqual(borderRenderer.borderSamples(), samplesReady,
	'a small pan does not re-sample a finished band (no per-frame border work)');
const chunkView = { scale: 1, offX: borderView.offX - 400, offY: borderView.offY };
{
	let passes = 0;
	while (!borderRenderer.stepFarBorder(borderSim, chunkView, 640, 400, 6, false)) {
		assert.ok(++passes < 50, 'the border finishes after a chunk crossing');
	}
}
assert.ok(borderRenderer.borderSamples() > samplesReady,
	'a chunk crossing re-samples the near band: ' + samplesReady + ' -> ' + borderRenderer.borderSamples());

/* GUI: URL, radio, legend, f cycle, and renderer mode stay in sync. */
const env = loadPage({ search: mapSearch(42) + '&rate=0.5&view=potential' });
env.runFrames(2, 16);
const scene = env.context.GravityScene;
const ui = env.elements;
assert.strictEqual(scene.viewMode(), 'potential');
assert.ok(ui.get('viewPotential').checked);
assert.ok(!ui.get('potentialLegend').hidden);
assert.ok(!ui.get('f').hidden);
assert.strictEqual(env.context.OrbitScene.backdropVisible(), false);
assert.strictEqual(scene.fieldRenderer().mode(), 'potential');
assert.match(ui.get('viewTag').textContent, /^potential · /);
assert.ok(ui.get('zoneBar').style.backgroundImage.startsWith('linear-gradient(90deg, rgba(42, 116, 255'),
	'legend bar is painted from the zone palette');
env.fireWindow('keydown', { code: 'KeyF', key: 'f', target: { tagName: 'BODY' } });
assert.strictEqual(scene.viewMode(), 'magnitude');
assert.ok(ui.get('viewMagnitude').checked);
assert.match(ui.get('viewTag').textContent, /^magnitude · /);
assert.ok(!ui.get('potentialLegend').hidden);
assert.ok(ui.get('zoneMagnitudeTicks'));
env.fireWindow('keydown', { code: 'KeyF', key: 'f', target: { tagName: 'BODY' } });
assert.strictEqual(scene.viewMode(), 'space');
assert.ok(ui.get('potentialLegend').hidden);
env.fireWindow('keydown', { code: 'KeyF', key: 'f', target: { tagName: 'BODY' } });
assert.strictEqual(scene.viewMode(), 'field');
env.fireWindow('keydown', { code: 'KeyF', key: 'f', target: { tagName: 'BODY' } });
assert.strictEqual(scene.viewMode(), 'potential');
env.choose('viewSpace');
assert.strictEqual(scene.viewMode(), 'space');
env.choose('viewPotential');
assert.strictEqual(scene.viewMode(), 'potential');

/* the page raster of a seed with repelling, pulling and heavy planets: every zone colour
 * shows, most of the map stays clear, and red marks heavy planets instead of washing it */
const zoneEnv = loadPage({ search: '?mode=career&seed=61&view=potential' });
zoneEnv.runFrames(3, 16);
const zonePix = zoneEnv.context.GravityScene.fieldRenderer().pixels();
const seen = { blue: 0, green: 0, red: 0, clear: 0 };
for (let i = 0; i < zonePix.length; i += 4) {
	const r = zonePix[i], g = zonePix[i + 1], b = zonePix[i + 2], a = zonePix[i + 3];
	if (a < 26) seen.clear += 1;
	if (a < 128) continue;
	if (b > r + 40 && b > g) seen.blue += 1;
	else if (g > r + 40 && g > b + 40) seen.green += 1;
	else if (r > g + 60 && r > b + 60) seen.red += 1;
}
const zoneTotal = zonePix.length / 4;
/* seed 61's career keeps three repelling planets in play (-0.1, -0.55, -0.8):
 * HQ pinning (0.6.8) lifted the two stronger ones to +1, and a body near 0
 * can never reach alpha 0.5. The raster measures 112 blue here, against 984
 * on the unpinned lab world, so the bar is the three-zone check, not the old 200.
 * Uninhabited planets use their seeded 1.5..5 band, not the normal draw.
 * For this seed the resulting red area measures about 480 pixels. */
assert.ok(seen.blue > 50 && seen.green > 2000 && seen.red > 300,
	'blue, green and red zones all show: ' + JSON.stringify(seen));
assert.ok(seen.red < zoneTotal / 4, 'red marks heavy planets, it does not wash the screen: ' + seen.red);
assert.ok(seen.clear > zoneTotal / 3, 'most of the map stays clear: ' + seen.clear);
const magnitudeEnv = loadPage({ search: '?mode=career&seed=61&view=magnitude' });
magnitudeEnv.runFrames(3, 16);
const magnitudePixels = magnitudeEnv.context.GravityScene.fieldRenderer().pixels();
const magnitudeSeen = { blue: 0, green: 0, amber: 0, red: 0, clear: 0 };
for (let i = 0; i < magnitudePixels.length; i += 4) {
	const r = magnitudePixels[i], g = magnitudePixels[i + 1], b = magnitudePixels[i + 2], a = magnitudePixels[i + 3];
	if (a < 26) magnitudeSeen.clear++;
	if (a < 128) continue;
	if (b > r + 40 && b > g) magnitudeSeen.blue++;
	else if (r > 220 && g > 150 && b < 140) magnitudeSeen.amber++;
	else if (r > g + 60 && r > b + 60) magnitudeSeen.red++;
	else if (g > r + 40 && g > b + 40) magnitudeSeen.green++;
}
/* under the auto-fit the red band is the top decile of the on-screen pull
 * (p90 fit — about 11% of the map here, vs the flat A_REF calibration that
 * used to leave ~480 red pixels); every zone colour must still show */
assert.ok(magnitudeSeen.blue > 50 && magnitudeSeen.green > 1000 && magnitudeSeen.red > 300 &&
	magnitudeSeen.clear > 5000, 'seed-61 magnitude zones: ' + JSON.stringify(magnitudeSeen));
assert.ok(magnitudeSeen.red < magnitudeSeen.clear, 'red marks the strong pulls, it does not wash the map: ' +
	JSON.stringify(magnitudeSeen));

/* the zoom switch: main frames the planet field, full the whole flight area */
const OrbitSim = require('../orbit_sim.js');
const sceneView = env.context.OrbitScene.view;
const mainScale = sceneView.scale;
assert.strictEqual(scene.frame(), 'main');
assert.ok(Math.abs(sceneView.scale - Math.min((1280 - 28) / OrbitSim.WORLD_W,
	(800 - 14 - 76) / OrbitSim.WORLD_H)) < 1e-9, 'main frame fits the planet field');
env.choose('viewFull');
assert.strictEqual(scene.frame(), 'full');
assert.ok(ui.get('viewFull').checked, 'full view checkbox checked');
const areaScale = Math.min((1280 - 28) / OrbitSim.AREA_W, (800 - 14 - 76) / OrbitSim.AREA_H);
assert.ok(Math.abs(sceneView.scale - areaScale) < 1e-9, 'full frame fits the flight area');
assert.ok(sceneView.scale < mainScale, 'full frame is zoomed out');
/* the field stays centred inside the area: its screen centre is the area centre */
const fieldMidX = (OrbitSim.WORLD_W / 2) * sceneView.scale + sceneView.offX;
const areaMidX = (OrbitSim.AREA_W / 2 - OrbitSim.AREA_PAD_X) * sceneView.scale + sceneView.offX;
assert.ok(Math.abs(fieldMidX - areaMidX) < 1e-9, 'field centred in the area');
env.fireWindow('keydown', { code: 'KeyZ', key: 'z', target: { tagName: 'BODY' } });
assert.strictEqual(scene.frame(), 'main');
assert.ok(Math.abs(sceneView.scale - mainScale) < 1e-9, 'z toggles back to main');
env.choose('viewFull');

/* the auto-fit moves only on a run start or a settings change — a camera
 * change must never re-fit (that was the in-flight flicker) — and the legend
 * ticks read the fitted ref back as real px/s² values */
env.choose('viewMagnitude');
const fitRevBefore = env.context.GravityField.fitRevision();
const fittedRef = env.context.GravityField.toneRefValue();
vm.runInContext('changeCameraZoom(1.2, 640, 400)', env.context);
env.runFrames(2, 16);
assert.strictEqual(env.context.GravityField.fitRevision(), fitRevBefore,
	'a zoom never re-fits the tone range');
assert.strictEqual(env.context.GravityField.toneRefValue(), fittedRef,
	'the fitted ref holds across a camera change');
const tick1 = Number(ui.get('zoneMagTick1').textContent);
assert.ok(Math.abs(tick1 - fittedRef) <= Math.max(0.5, fittedRef * 0.02),
	'legend tone-2 tick reads the fitted ref: ' + ui.get('zoneMagTick1').textContent +
	' vs ' + fittedRef.toFixed(2));
assert.match(ui.get('zoneMagHeavy').textContent, /^red at /, 'the legend names the real red anchor');
assert.ok(ui.get('zoneMagTick0').textContent !== '—' && ui.get('zoneMagTick2').textContent !== '—',
	'all three legend ticks carry values: ' + [0, 1, 2].map(i => ui.get('zoneMagTick' + i).textContent).join(' '));
/* the popover slider sets the log parameter, and that settings change re-fits */
ui.get('viewToneBase').value = String(Math.round(env.context.GravityField.tonePosition(50)));
env.fireElement(ui.get('viewToneBase'), 'input');
env.runFrames(2, 16);
/* the 0..1000 log slider's own granularity near b=50 is ~0.27 per step */
assert.ok(Math.abs(scene.fieldRenderer().toneBase() - 50) < 0.5,
	'the slider sets the log parameter: b ' + scene.fieldRenderer().toneBase());
assert.ok(env.context.GravityField.fitRevision() > fitRevBefore,
	'a settings change re-fits the range');

/* Planet cards print profit then gravity; EMC claims colour the border. */
env.calls.texts.length = 0;
env.calls.textColors.length = 0;
env.calls.gStrokeStyles.length = 0;
vm.runInContext('drawPlanetProfits()', env.context);
/* 16-planet career (saved maps since 0.7.44): k = 0.009375 × 26/16 =
 * 0.015234375, cap 4 (since 0.7.7), 40 s of accrual ->
 * 4·(1 − e^(−0.609/4)) = +0.57 */
assert.ok(env.calls.texts.includes('+0.57'), 'visit profit line drawn');
assert.ok(env.calls.texts.some(t => /^g [+-]/.test(t)), 'gravity line drawn after profit');
const hq = scene.career.hq;
assert.strictEqual(env.context.GravityGame.claimOwner(scene.game.galaxy, hq), 0);
assert.ok(env.calls.gStrokeStyles.includes('#8ef0c0'), 'own EMC border uses player mint');
assert.ok(env.calls.gStrokeStyles.includes('#b99aff') || env.calls.gStrokeStyles.includes('#ff85a8'),
	'rival EMC border uses rival colour');
const heavyIndex = env.calls.texts.findIndex(t => t === 'g +3.00');
if (heavyIndex >= 0) assert.strictEqual(env.calls.textColors[heavyIndex], '#ff5f57');

/* Port-source cards read the parent port strength, not a stale planet value. */
env.choose('srcPorts');
env.runFrames(1, 16);
env.calls.texts.length = 0;
vm.runInContext('drawPlanetProfits()', env.context);
assert.ok(env.calls.texts.some(t => /^g [+-]/.test(t)), 'port-source planet card still prints gravity');

console.log('GRAVITY VIEW OK · zone raster parity max diff ' + maxDiff + ' · palette + legend + cards + owner borders + f cycle');
