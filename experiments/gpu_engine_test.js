'use strict';

const assert = require('assert');
const GravityGPU = require('../gravity_gpu.js');
const GravityGrid = require('../gravity_grid.js');
const GravitySim = require('../gravity_sim.js');
const GravityFFT = require('../gravity_fft.js');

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
/* ── periodic FFT builder (0.8.11 step 4): request, fallback and cache ── */

const W = 640;
const H = 640;
const bx = new Float64Array([120.5, 400.25, 511.75]);
const by = new Float64Array([90.5, 300.5, 555.125]);
const bs = new Float64Array([1, 0.5, -0.8]);
const cpuFft = GravityFFT.solve(64, 64, W, H, bx, by, bs, 3, 'cpu');
const gpuFft = GravityFFT.solve(64, 64, W, H, bx, by, bs, 3, 'gpu');
assert.strictEqual(cpuFft.builder, 'cpu');
assert.ok(cpuFft.buildMs >= 0, 'CPU solve reports its build time');
for (let i = 0; i < cpuFft.ax.length; i++) {
	assert(Number.isFinite(gpuFft.ax[i]) && Number.isFinite(gpuFft.ay[i]) &&
		Number.isFinite(gpuFft.phi[i]), 'finite FFT readback');
}
const gpuAvailable = GravityGPU.probe().available;
assert.strictEqual(gpuFft.builder, gpuAvailable ? 'gpu' : 'cpu');
if (!gpuAvailable) {
	/* a refused GPU request solves through the identical CPU path */
	for (let i = 0; i < cpuFft.ax.length; i++) {
		assert.strictEqual(gpuFft.ax[i], cpuFft.ax[i], 'fallback ax matches at ' + i);
		assert.strictEqual(gpuFft.ay[i], cpuFft.ay[i], 'fallback ay matches at ' + i);
		assert.strictEqual(gpuFft.phi[i], cpuFft.phi[i], 'fallback phi matches at ' + i);
	}
}

/* the sim adopts the requested builder for its periodic snapshot, caches per
 * request (a refused GPU build is not retried every sample) and re-solves on
 * a builder switch */
const psim = new GravitySim(W, H);
psim.setPeriodic(true);
psim.setPrecalc(false, null, 'gpu');
assert.strictEqual(psim.precalcBuilder, 'gpu');
const bodyR = new Float64Array([20, 20, 20]);
const strength = new Float64Array([1, 0.5, -0.8]);
const fill = (t, x, y, c) => { for (let i = 0; i < c; i++) { x[i] = bx[i]; y[i] = by[i]; } };
psim.setField(3, bodyR, strength, fill, true);
const solvesBefore = GravityFFT.solves;
const grid1 = psim.ensurePeriodicGrid();
const grid2 = psim.ensurePeriodicGrid();
assert.strictEqual(grid1, grid2, 'requested builder caches its snapshot');
assert.strictEqual(GravityFFT.solves, solvesBefore + 1, 'one solve per request');
assert.strictEqual(grid1.builder, gpuAvailable ? 'gpu' : 'cpu');
psim.setPrecalc(false, null, 'cpu');
const grid3 = psim.ensurePeriodicGrid();
assert.notStrictEqual(grid3, grid1, 'builder switch re-solves');
assert.strictEqual(grid3.builder, 'cpu');

if (!gpuAvailable) {
	assert.strictEqual(requestedGpu.builder, 'cpu');
	console.log('GPU ENGINE OK: CPU fallback matches exactly (' + GravityGPU.status().reason + ')');
} else {
	assert.strictEqual(requestedGpu.builder, 'gpu');
	console.log('GPU ENGINE OK: WebGL2 snapshots built (classic + FFT); both finite');
}
