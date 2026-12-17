'use strict';

const assert = require('assert');
const GravityGPU = require('../gravity_gpu.js');
const GravityGrid = require('../gravity_grid.js');
const GravitySim = require('../gravity_sim.js');

function build(builder) {
	const job = GravityGrid.createJob({
		worldW: 32, worldH: 32, minX: -16, minY: -16,
		gridX: 8, gridY: 8,
		xs: new Float64Array([0, 7]),
		ys: new Float64Array([0, -4]),
		strengths: new Float64Array([1, 0.5]),
		count: 2, builder
	});
	let snapshot = job.step(1024, 1000);
	assert(snapshot);
	return snapshot;
}

const sim = new GravitySim(64, 64);
sim.setPrecalc(true, null, 'gpu');
assert.strictEqual(sim.precalcBuilder, 'gpu');
sim.setPrecalc(false);
assert.strictEqual(sim.precalcBuilder, 'cpu');

const cpu = build('cpu');
const requestedGpu = build('gpu');
assert.strictEqual(cpu.builder, 'cpu');
assert.strictEqual(requestedGpu.ax.length, cpu.ax.length);
for (let i = 0; i < cpu.ax.length; i++) {
	assert(Number.isFinite(requestedGpu.ax[i]) && Number.isFinite(requestedGpu.ay[i]));
	if (requestedGpu.builder === 'cpu') {
		assert.strictEqual(requestedGpu.ax[i], cpu.ax[i]);
		assert.strictEqual(requestedGpu.ay[i], cpu.ay[i]);
	}
}
if (!GravityGPU.probe().available) {
	assert.strictEqual(requestedGpu.builder, 'cpu');
	console.log('GPU ENGINE OK: CPU fallback matches exactly (' + GravityGPU.status().reason + ')');
} else {
	assert.strictEqual(requestedGpu.builder, 'gpu');
	console.log('GPU ENGINE OK: WebGL2 snapshot built; CPU and GPU snapshots both finite');
}
