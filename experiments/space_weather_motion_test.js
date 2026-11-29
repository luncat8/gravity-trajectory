/* Prototype motion comparison: determinism, temporal behavior and torus seams. */
'use strict';
const assert = require('assert');
const { performance } = require('perf_hooks');
const World = require('../orbit_world.js');
const Motion = require('../drafts/prototype/space-weather-motion.js');

function map(seed, periodic) {
	return World.create(seed, World.seedRandom(seed), { periodic: periodic });
}
function near(a, b, message) {
	assert.ok(Math.abs(a - b) < 1e-10, message + ': ' + a + ' vs ' + b);
}
function sample(world, x, y, t, mode) {
	return Motion.sample(world, x, y, t, mode, {});
}

for (const periodic of [false, true]) {
	const world = map(42, periodic);
	const duplicate = map(42, periodic);
	for (const mode of [Motion.DRIFT, Motion.EVOLVE, Motion.COMBINED]) {
		const a = sample(world, 145, 256, 123, mode);
		assert.deepStrictEqual(a, sample(duplicate, 145, 256, 123, mode));
		assert.ok(a.wear >= 0 && a.wear <= 1 && a.interference >= 0 && a.interference <= 1);
		if (periodic) {
			const b = sample(world, 145 + world.width, 256 - world.height, 123, mode);
			near(a.wear, b.wear, 'wear seam');
			near(a.interference, b.interference, 'interference seam');
		}
	}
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
	/* In drift-only mode translating with the wind exactly preserves noise. */
	const t = 60;
	near(Motion.noise(42, 140, 220, 0, Motion.DRIFT, world),
		Motion.noise(42, 140 + world.width * t / (8 * 180),
			220 + world.height * t / (5 * 300), t, Motion.DRIFT, world), 'drift advection');
	assert.notStrictEqual(Motion.noise(42, 140, 220, 0, Motion.EVOLVE, world),
		Motion.noise(42, 140, 220, 120, Motion.EVOLVE, world));
	/* No jumps across a z-slice or the wrap seam. */
	const epsilon = 1e-5;
	for (const mode of [Motion.DRIFT, Motion.EVOLVE, Motion.COMBINED]) {
		const before = Motion.noise(42, 145, 256, 240 - epsilon, mode, world);
		const after = Motion.noise(42, 145, 256, 240 + epsilon, mode, world);
		assert.ok(Math.abs(before - after) < 1e-5, 'time continuity');
		if (periodic) {
			const left = Motion.noise(42, -epsilon, 256, 123, mode, world);
			const right = Motion.noise(42, epsilon, 256, 123, mode, world);
			assert.ok(Math.abs(left - right) < 1e-5, 'seam continuity');
		}
	}
}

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
