'use strict';

const assert = require('assert');
const GravityGPU = require('../gravity_gpu.js');
const GravityGrid = require('../gravity_grid.js');

const caps = GravityGPU.probe();
if (!caps.available) {
	console.log('GPU SMOKE SKIP: ' + caps.reason);
	process.exit(0);
}

const sourcesX = new Float64Array([0]);
const sourcesY = new Float64Array([0]);
const strengths = new Float64Array([1]);
const job = GravityGrid.createJob({
	worldW: 128,
	worldH: 128,
	minX: -65,
	minY: -65,
	gridX: 64,
	gridY: 64,
	xs: sourcesX,
	ys: sourcesY,
	strengths,
	count: 1,
	builder: 'gpu'
});
const snapshot = job.step(1, 0);
assert(snapshot, 'GPU pass must publish one complete snapshot');
assert.strictEqual(snapshot.builder, 'gpu');
for (let i = 0; i < snapshot.ax.length; i++) {
	assert(Number.isFinite(snapshot.ax[i]) && Number.isFinite(snapshot.ay[i]), 'finite field readback');
}
const center = 32 * 64 + 32;
assert(Math.abs(snapshot.ax[center]) < 1e-5, 'symmetric cell has near-zero x force');
assert(Math.abs(snapshot.ay[center]) < 1e-5, 'symmetric cell has near-zero y force');
assert.strictEqual(GravityGPU.status().available, true);
console.log('GPU SMOKE OK: classic grid pass, finite readback, centered symmetry');
