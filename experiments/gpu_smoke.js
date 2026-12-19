'use strict';

const assert = require('assert');
const GravityGPU = require('../gravity_gpu.js');
const GravityGrid = require('../gravity_grid.js');
const GravityFFT = require('../gravity_fft.js');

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

/* ── periodic FFT solve at 64² (0.8.11 plan §4): loose analytic checks —
 * GravityFFT is the oracle; tolerances catch wiring and indexing mistakes,
 * not float-rounding parity (builders differ by identity, not by bug). */

const MU = GravityFFT.MU;
const PS = GravityFFT.PERIODIC_STRENGTH;
const SOFT2 = GravityFFT.SOFT2;
const A_REF = MU * PS / SOFT2;
const W = 640;
const H = 640;
const GX = 64;
const GY = 64;

function solveBoth(xs, ys, ss, count) {
	const cpu = GravityFFT.solve(GX, GY, W, H, xs, ys, ss, count, 'cpu');
	const gpu = GravityFFT.solve(GX, GY, W, H, xs, ys, ss, count, 'gpu');
	return { cpu, gpu };
}

/* single source: GPU vs CPU round-trip relative error ≤ 1e-3, self-force
 * (kernel oddness) and DC-free potential */
{
	const { cpu, gpu } = solveBoth(
		new Float64Array([333.3]), new Float64Array([222.2]), new Float64Array([2.5]), 1);
	assert.strictEqual(gpu.builder, 'gpu', 'GPU FFT solve must report builder gpu');
	for (let i = 0; i < GX * GY; i++) {
		assert(Number.isFinite(gpu.ax[i]) && Number.isFinite(gpu.ay[i]) && Number.isFinite(gpu.phi[i]),
			'finite FFT readback at ' + i);
	}
	let ref = 0;
	for (let i = 0; i < GX * GY; i++) {
		ref = Math.max(ref, Math.abs(cpu.ax[i]), Math.abs(cpu.ay[i]), Math.abs(cpu.phi[i]));
	}
	let worst = 0;
	for (let i = 0; i < GX * GY; i++) {
		worst = Math.max(worst, Math.abs(gpu.ax[i] - cpu.ax[i]),
			Math.abs(gpu.ay[i] - cpu.ay[i]), Math.abs(gpu.phi[i] - cpu.phi[i]));
	}
	assert(worst <= 1e-3 * ref, 'GPU vs CPU round-trip ' + worst + ' / ' + ref);

	/* self-force: sampling at the source reads near-zero acceleration */
	const out = { ax: 0, ay: 0 };
	const g = gpu.sample(333.3, 222.2, 1, out);
	assert(Math.hypot(g.ax, g.ay) < 1e-3 * A_REF, 'FFT self-force ' + g.ax + ',' + g.ay);

	/* DC removal: the GPU potential is grid-mean-free like the CPU's */
	let mean = 0;
	for (let i = 0; i < GX * GY; i++) mean += gpu.phi[i];
	mean /= GX * GY;
	let maxPhi = 0;
	for (let i = 0; i < GX * GY; i++) maxPhi = Math.max(maxPhi, Math.abs(gpu.phi[i]));
	assert(Math.abs(mean) <= 1e-4 * maxPhi, 'phi DC ' + mean + ' vs ' + maxPhi);
}

/* mixed roster: the whole pipeline stays within the loose bound */
{
	const xs = new Float64Array([80.5, 300.25, 511.75, 400.125]);
	const ys = new Float64Array([90.5, 480.5, 120.25, 300.75]);
	const ss = new Float64Array([1, -0.6, 2, 0.35]);
	const { cpu, gpu } = solveBoth(xs, ys, ss, 4);
	assert.strictEqual(gpu.builder, 'gpu');
	let ref = 0;
	let worst = 0;
	for (let i = 0; i < GX * GY; i++) {
		ref = Math.max(ref, Math.abs(cpu.ax[i]), Math.abs(cpu.ay[i]), Math.abs(cpu.phi[i]));
		worst = Math.max(worst, Math.abs(gpu.ax[i] - cpu.ax[i]),
			Math.abs(gpu.ay[i] - cpu.ay[i]), Math.abs(gpu.phi[i] - cpu.phi[i]));
	}
	assert(worst <= 1e-3 * ref, 'roster round-trip ' + worst + ' / ' + ref);
}

/* one view pass + one weather pass with zero GL errors (plan step 5) */
{
	const xs = new Float64Array([300]);
	const ys = new Float64Array([200]);
	const ss = new Float64Array([1]);
	const { gpu } = solveBoth(xs, ys, ss, 1);
	const viewCanvas = GravityGPU.renderFieldView({
		width: 64, height: 64, mode: 0,
		originX: 0, originY: 600, stepX: 600 / 64, stepY: -600 / 64,
		worldW: 600, worldH: 600, periodic: true, repeat: true,
		gravityScale: 1, toneBase: 2, spanMag: 2, spanZone: 2, magAnchor: 111.11, zoneAnchor: 2, phiOffset: 0,
		snap: gpu, bodyX: xs, bodyY: ys, strength: ss, bodyCount: 1
	});
	assert(viewCanvas !== null, 'renderFieldView returned offscreen canvas');
	const vals = new Float32Array(9 * 9).fill(0.35);
	const wCanvas = GravityGPU.renderWeather({
		values: vals, cols: 8, rows: 8, width: 64, height: 64,
		contours: [0.16, 0.30, 0.47, 0.66],
		fills: new Float32Array([0, 0, 0, 0, 0.2, 0.4, 0.8, 0.3, 0.3, 0.5, 0.9, 0.4, 0.6, 0.4, 0.9, 0.5, 0.9, 0.5, 0.6, 0.6]),
		lines: new Float32Array([0.5, 0.4, 0.8, 0.7, 0.5, 0.9, 0.9, 0.6, 0.7, 1, 0.75, 0.6]),
		lineWidth: 1.2, key: 'smoke:1'
	});
	assert(wCanvas !== null, 'renderWeather returned offscreen canvas');
	/* one fog-noise frame (0.8.22 §8): animated static, same canvas transfer */
	const nCanvas = GravityGPU.renderFogNoise({
		width: 64, height: 48, step: 3, period: 8, lit: 0.31, floor: 40, span: 215
	});
	assert(nCanvas !== null, 'renderFogNoise returned offscreen canvas');
	const errs = GravityGPU.drainErrors();
	assert.strictEqual(errs.length, 0, 'GL errors after smoke: ' + errs.join(', '));
}

const status = GravityGPU.status();
assert(status.fftBuildCount >= 3, 'FFT builds counted: ' + status.fftBuildCount);
assert(status.viewDraws >= 1, 'view draws counted');
assert(status.weatherDraws >= 1, 'weather draws counted');
assert(status.noiseDraws >= 1, 'fog-noise draws counted');
assert(status.lastFFTBuildMs >= 0, 'FFT build time reported');
console.log('GPU SMOKE OK: FFT solve 64², view + weather pass, zero GL errors · fftBuildCount=' +
	status.fftBuildCount + ' lastFFTBuildMs=' + status.lastFFTBuildMs.toFixed(2) +
	' retainedBytes=' + status.retainedBytes);
