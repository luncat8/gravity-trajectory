/* Prototype adapter: deterministic demo sources and torus seams. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { performance } = require('perf_hooks');
const World = require('../orbit_world.js');
const Motion = require('../drafts/prototype/space-weather-motion.js');

function map(seed, periodic) {
	return World.create(seed, World.seedRandom(seed), { periodic: periodic });
}
function near(a, b, message) {
	assert.ok(Math.abs(a - b) < 1e-10, message + ': ' + a + ' vs ' + b);
}

for (const periodic of [false, true]) {
	const world = map(42, periodic);
	const duplicate = map(42, periodic);
	for (const effect of [0, 1]) {
		for (const mode of [Motion.DRIFT, Motion.EVOLVE, Motion.COMBINED]) {
			const shape = Motion.prepareShape(Motion.createShape(world, effect), 123, mode);
			const duplicateShape = Motion.prepareShape(Motion.createShape(duplicate, effect), 123, mode);
			const a = Motion.shapeAt(shape, 145, 256, 123);
			assert.strictEqual(a, Motion.shapeAt(duplicateShape, 145, 256, 123));
			assert.ok(a >= 0 && a <= 1);
			if (periodic) near(a, Motion.shapeAt(shape, 145 + world.width,
				256 - world.height, 123), 'shape seam');
		}
	}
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
elements.time.value = '420';
elements.time.handlers.change();
elements.play.handlers.click();
page.frame(16);
page.frame(200);
assert.ok(Number(elements.time.value) > 421.7 && Number(elements.time.value) < 421.9, '10x animation clock');
assert.strictEqual(elements.play.textContent, 'Pause');
elements.play.handlers.click();
assert.strictEqual(elements.play.textContent, 'Play');

/* Report a reproducible work size, not a frame-time requirement. */
const world = map(42, true);
const start = performance.now();
for (let mode = 0; mode < 3; mode++) {
	for (let effect = 0; effect < 2; effect++) {
		const scene = Motion.prepareShape(Motion.createShape(world, effect), 120, mode);
		for (let y = 0; y < 100; y++) {
			for (let x = 0; x < 160; x++) {
				Motion.shapeAt(scene, x * world.width / 160, y * world.height / 100, 120);
			}
		}
	}
}
console.log('six 160×100 shape fields: ' + (performance.now() - start).toFixed(1) + ' ms');
console.log('space weather motion prototype checks passed');
