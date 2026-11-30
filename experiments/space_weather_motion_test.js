/* Prototype adapter: deterministic demo sources and torus seams; the two
 * rebels run the career's debris profile and the light one sheds more. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { performance } = require('perf_hooks');
const World = require('../orbit_world.js');
const Motion = require('../drafts/prototype/space-weather-motion.js');
const Shapes = require('../orbit_debris_shapes.js');

function map(seed, periodic) {
	return World.create(seed, World.seedRandom(seed), { periodic: periodic });
}
function near(a, b, message) {
	assert.ok(Math.abs(a - b) < 1e-10, message + ': ' + a + ' vs ' + b);
}

for (const periodic of [false, true]) {
	const world = map(42, periodic);
	const duplicate = map(42, periodic);
	const rebels = Motion.advanceRebels(Motion.createRebels(world), 123);
	const twin = Motion.advanceRebels(Motion.createRebels(duplicate), 123);
	for (const effect of [0, 1]) {
		for (const mode of [Motion.DRIFT, Motion.EVOLVE, Motion.COMBINED]) {
			const shape = Motion.prepareShape(Motion.createShape(world, effect, rebels), 123, mode);
			const duplicateShape = Motion.prepareShape(Motion.createShape(duplicate, effect, twin), 123, mode);
			for (const [x, y] of [[145, 256], [world.planetX[rebels.light], world.planetY[rebels.light]]]) {
				const a = Motion.shapeAt(shape, x, y);
				assert.strictEqual(a, Motion.shapeAt(duplicateShape, x, y));
				assert.ok(a >= 0 && a <= 1);
				if (periodic) near(a, Motion.shapeAt(shape, x + world.width, y - world.height), 'shape seam');
			}
		}
	}
}

/* the rebels: the lightest and heaviest planet, game halos and grip; after a
 * while the light one has shed a larger share of its debris past its halo;
 * an earlier time rebuilds the same field */
{
	const world = map(42, false);
	const rebels = Motion.createRebels(world);
	const { light, heavy, scene } = rebels;
	assert.ok(rebels.g[light] < rebels.g[heavy] && scene.grip[light] < scene.grip[heavy], 'light vs heavy');
	assert.ok(scene.H[light] < scene.H[heavy], 'the heavy well grows the bigger halo');
	assert.strictEqual(scene.p.wind, 5, 'the career profile');
	Motion.advanceRebels(rebels, 1800);
	const e = rebels.engine, s = rebels.scene;
	const shed = new Float64Array(2), held = new Float64Array(2);
	for (let b = 0; b < e.x.length; b++) {
		if (!e.alive[b]) continue;
		let near2 = Infinity, k = 0;
		[light, heavy].forEach((p, i) => {
			const d = Math.hypot(e.x[b] - s.x[p], e.y[b] - s.y[p]) / s.H[p];
			if (d < near2) { near2 = d; k = i; }
		});
		if (near2 < 1) held[k] += e.m[b];
		else shed[k] += e.m[b];
	}
	const share = i => shed[i] / (shed[i] + held[i] || 1);
	assert.ok(held[1] > 0 && share(0) > share(1),
		'light sheds more: ' + share(0).toFixed(2) + ' vs heavy ' + share(1).toFixed(2));
	const at = Motion.rebelsAt(rebels, s.x[heavy], s.y[heavy]);
	assert.ok(at > 0.16, 'the heavy rebel shows on the wear map: ' + at.toFixed(2));
	const replay = Motion.advanceRebels(Motion.createRebels(world), 900);
	Motion.advanceRebels(rebels, 900);
	assert.strictEqual(rebels.engine.t, 900);
	assert.strictEqual(Shapes.checksum(rebels.engine), Shapes.checksum(replay.engine), 'seek back rebuilds');
}

/* Boot the actual classic-script page with a small canvas stub. This checks
 * script order, all six renders, controls and 10x playback, not visual quality. */
const htmlPath = path.resolve(__dirname, '../drafts/prototype/space-weather-motion.html');
const html = fs.readFileSync(htmlPath, 'utf8');
let rasterCount = 0;
const context = {
	createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
	putImageData: () => { rasterCount++; },
	drawImage() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fillText() {}
};
const elements = {};
for (const match of html.matchAll(/id="([^"]+)"/g)) {
	elements[match[1]] = {
		value: '', handlers: {}, getContext: () => context,
		addEventListener(event, handler) { this.handlers[event] = handler; }
	};
}
elements.seed.value = '42';
elements.topology.value = 'bounded';
elements.time.value = '0';
assert.match(html, /<option value="10" selected>10×<\/option>/, '10x remains the default');
elements.speed.value = '10';
const page = vm.createContext({
	document: {
		getElementById: id => elements[id],
		createElement: () => ({ getContext: () => context })
	},
	performance: performance,
	requestAnimationFrame() {}
});
for (const match of html.matchAll(/<script(?: src="([^"]+)")?>([\s\S]*?)<\/script>/g)) {
	const filename = match[1] ? path.resolve(path.dirname(htmlPath), match[1]) : htmlPath + ':inline';
	vm.runInContext(match[1] ? fs.readFileSync(filename, 'utf8') : match[2], page, { filename: filename });
}
assert.strictEqual(rasterCount, 6, 'all six panels boot');
elements.topology.value = 'periodic';
elements.topology.handlers.change();
assert.strictEqual(rasterCount, 12, 'topology reset redraws');
/* a short seek: the page steps the rebels' debris from second 0, and vm
 * global lookups (Math) make that far slower here than in a browser */
elements.time.value = '60';
elements.time.handlers.change();
elements.play.handlers.click();
page.frame(16);
page.frame(200);
assert.ok(Number(elements.time.value) > 61.7 && Number(elements.time.value) < 61.9, '10x animation clock');
assert.strictEqual(elements.play.textContent, 'Pause');
elements.play.handlers.click();
assert.strictEqual(elements.play.textContent, 'Play');

/* Report a reproducible work size, not a frame-time requirement. */
const world = map(42, true);
const rebels120 = Motion.advanceRebels(Motion.createRebels(world), 120);
const start = performance.now();
for (let mode = 0; mode < 3; mode++) {
	for (let effect = 0; effect < 2; effect++) {
		const scene = Motion.prepareShape(Motion.createShape(world, effect, rebels120), 120, mode);
		for (let y = 0; y < 100; y++) {
			for (let x = 0; x < 160; x++) {
				Motion.shapeAt(scene, x * world.width / 160, y * world.height / 100);
			}
		}
	}
}
console.log('six 160×100 shape fields: ' + (performance.now() - start).toFixed(1) + ' ms');
console.log('space weather motion prototype checks passed');
