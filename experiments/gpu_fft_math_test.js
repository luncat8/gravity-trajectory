/* Headless transcription of gravity_gpu.js's FFT shader math (0.8.11 step 4).
 * The GLSL of FS_BITREV / FS_BUTTERFLY / FS_KERNEL / FS_MULTIPLY / FS_PACK is
 * re-implemented here over the same RGBA-float "texture" layout and replayed
 * through fillFFT's exact pass and slot choreography, then compared against
 * GravityFFT — the reference implementation. This catches indexing, twiddle,
 * scaling, pairing and DC-removal mistakes without a GL context; the GL
 * plumbing itself is covered by gpu_smoke.js on a real browser.
 * Run: node experiments/gpu_fft_math_test.js */
'use strict';

const assert = require('assert');
const GravityFFT = require('../gravity_fft.js');

/* ── texture helpers: one Float32Array(w*h*4), texel (x, y) at (y*w+x)*4 ──
 * a pool is a plain array of four such textures plus its w/h, mirroring
 * fillFFT's ping slots; bitrev/butterfly return a fresh dst texture and the
 * slot bookkeeping swaps references, exactly like the ping-pong passes. */

function makeTex(w, h) {
	return new Float32Array(w * h * 4);
}

function makePool(w, h) {
	const pool = [makeTex(w, h), makeTex(w, h), makeTex(w, h), makeTex(w, h)];
	pool.w = w;
	pool.h = h;
	return pool;
}

/* FS_BITREV: revBits + axis gather, verbatim formulas */
function revBits(v, bits) {
	let r = 0;
	for (let b = 0; b < 16; b++) {
		if (b >= bits) break;
		if (((v >> b) & 1) === 1) r |= 1 << (bits - 1 - b);
	}
	return r;
}

function bitrev(src, w, h, logLen, axis) {
	const dst = makeTex(w, h);
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const i = axis === 0 ? x : y;
			const s = revBits(i, logLen);
			const sx = axis === 0 ? s : x;
			const sy = axis === 0 ? y : s;
			const from = (sy * w + sx) * 4;
			const to = (y * w + x) * 4;
			dst[to] = src[from];
			dst[to + 1] = src[from + 1];
			dst[to + 2] = src[from + 2];
			dst[to + 3] = src[from + 3];
		}
	}
	return dst;
}

function cmul(ar, ai, br, bi) {
	return [ar * br - ai * bi, ar * bi + ai * br];
}

/* FS_BUTTERFLY: base/j/a/tw/sgn, the twiddle and the two complex lanes,
 * verbatim — only the texture addressing is written with explicit indices */
function butterfly(src, w, h, stage, axis, inverse, scale) {
	const dst = makeTex(w, h);
	const m = 1 << stage;
	const mh = m >> 1;
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const i = axis === 0 ? x : y;
			const base = Math.floor(i / m) * m;
			const j = i - base;
			const a = j < mh ? i : i - mh;
			const tw = j < mh ? j : j - mh;
			const sgn = j < mh ? 1 : -1;
			const fromA = axis === 0 ? (y * w + a) * 4 : (a * w + x) * 4;
			const fromB = axis === 0 ? (y * w + a + mh) * 4 : ((a + mh) * w + x) * 4;
			const to = (y * w + x) * 4;
			const theta = 6.28318530717958647692 * tw / m;
			const c = Math.cos(theta);
			const s = Math.sin(theta);
			const wr = c;
			const wi = inverse ? s : -s;
			for (let lane = 0; lane < 2; lane++) {
				const ar = src[fromA + (lane << 1)];
				const ai = src[fromA + (lane << 1) + 1];
				const br = src[fromB + (lane << 1)];
				const bi = src[fromB + (lane << 1) + 1];
				const t = cmul(br, bi, wr, wi);
				const rr = sgn > 0 ? ar + t[0] : ar - t[0];
				const ri = sgn > 0 ? ai + t[1] : ai - t[1];
				dst[to + (lane << 1)] = scale * rr;
				dst[to + (lane << 1) + 1] = scale * ri;
			}
		}
	}
	return dst;
}

/* fillFFT's runAxis / run2D: bit-reversal then stages inside one pair, the
 * inverse scale 1/len folded into the last stage of each axis */
function runAxis(pool, src, partner, len, axis, inverse) {
	const logLen = Math.round(Math.log2(len));
	let a = src;
	let b = partner;
	pool[b] = bitrev(pool[a], pool.w, pool.h, logLen, axis);
	let t = a;
	a = b;
	b = t;
	for (let stage = 1; stage <= logLen; stage++) {
		const scale = inverse && stage === logLen ? 1 / len : 1;
		pool[b] = butterfly(pool[a], pool.w, pool.h, stage, axis, inverse, scale);
		t = a;
		a = b;
		b = t;
	}
	return a;
}

function run2D(pool, src, partner, gridX, gridY, inverse) {
	let cur = runAxis(pool, src, partner, gridX, 0, inverse);
	const mate = cur === src ? partner : src;
	return runAxis(pool, cur, mate, gridY, 1, inverse);
}

/* FS_KERNEL: the buildKernels() layout with the half-world ties */
function renderKernel(gridX, gridY, worldW, worldH) {
	const axAy = makeTex(gridX, gridY);
	const phi = makeTex(gridX, gridY);
	const dx = worldW / gridX;
	const dy = worldH / gridY;
	const halfX = gridX >> 1;
	const halfY = gridY >> 1;
	for (let iy = 0; iy < gridY; iy++) {
		for (let ix = 0; ix < gridX; ix++) {
			let cx = ix * dx;
			let cy = iy * dy;
			const tieX = ix === halfX;
			const tieY = iy === halfY;
			if (ix > halfX) cx -= worldW;
			if (iy > halfY) cy -= worldH;
			const inv = 1 / (cx * cx + cy * cy + 3600.0);
			const fall = inv * Math.sqrt(inv);
			const p = (iy * gridX + ix) * 4;
			axAy[p] = tieX ? 0 : -cx * fall;
			axAy[p + 2] = tieY ? 0 : -cy * fall;
			phi[p] = -Math.sqrt(inv);
		}
	}
	return { axAy, phi };
}

function kernelSpectra(gridX, gridY, worldW, worldH) {
	const real = renderKernel(gridX, gridY, worldW, worldH);
	const pool = makePool(gridX, gridY);
	pool[0] = real.axAy;
	pool[2] = real.phi;
	const p1 = run2D(pool, 0, 1, gridX, gridY, false);
	const p2 = run2D(pool, 2, 3, gridX, gridY, false);
	return { t1: pool[p1], t2: pool[p2] };
}

/* FS_MULTIPLY: per-bin product with the (0,0) bin forced to zero */
function multiply(dst, rho, spec, lanes) {
	dst.fill(0);
	const n = dst.length >> 2;
	for (let i = 1; i < n; i++) {
		const p = i << 2;
		const lo = cmul(rho[p], rho[p + 1], spec[p], spec[p + 1]);
		dst[p] = lo[0];
		dst[p + 1] = lo[1];
		if (lanes === 2) {
			const hi = cmul(rho[p], rho[p + 1], spec[p + 2], spec[p + 3]);
			dst[p + 2] = hi[0];
			dst[p + 3] = hi[1];
		}
	}
}

/* FS_PACK + readback deinterleave: (ax, ay, φ) → three grids */
function unpack(packed, n) {
	const ax = new Float32Array(n);
	const ay = new Float32Array(n);
	const phi = new Float32Array(n);
	for (let i = 0, p = 0; i < n; i++, p += 4) {
		ax[i] = packed[p];
		ay[i] = packed[p + 1];
		phi[i] = packed[p + 2];
	}
	return { ax, ay, phi };
}

/* the fillFFT() slot choreography, mirrored exactly */
function mirrorFillFFT(gridX, gridY, worldW, worldH, rho) {
	const n = gridX * gridY;
	const pool = makePool(gridX, gridY);
	for (let i = 0; i < n; i++) pool[0][i << 2] = rho[i];
	const r = run2D(pool, 0, 1, gridX, gridY, false);
	const spec = kernelSpectra(gridX, gridY, worldW, worldH);
	const d1 = (r + 1) & 3;
	const d2 = (r + 2) & 3;
	const d3 = (r + 3) & 3;
	multiply(pool[d1], pool[r], spec.t1, 2);
	multiply(pool[d2], pool[r], spec.t2, 1);
	const m1 = run2D(pool, d1, r, gridX, gridY, true);
	const m2 = run2D(pool, d2, d3, gridX, gridY, true);
	let pack = 0;
	while (pack === m1 || pack === m2) pack++;
	const packed = makeTex(gridX, gridY);
	for (let i = 0, p = 0; i < n; i++, p += 4) {
		/* FS_PACK: real parts of complex ax (.x) and ay (.z), φ, alpha */
		packed[p] = pool[m1][p];
		packed[p + 1] = pool[m1][p + 2];
		packed[p + 2] = pool[m2][p];
		packed[p + 3] = 1;
	}
	return unpack(packed, n);
}

function lcg(seed) {
	let s = seed >>> 0;
	return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function worstDiff(a, b) {
	let ref = 0;
	let worst = 0;
	for (let i = 0; i < a.length; i++) {
		ref = Math.max(ref, Math.abs(b[i]));
		worst = Math.max(worst, Math.abs(a[i] - b[i]));
	}
	return { worst, ref };
}

/* ── 1. kernel render matches buildKernels() elementwise ── */

for (const [gx, gy, W, H] of [[8, 8, 800, 600], [64, 32, 1600, 1000]]) {
	const cpu = GravityFFT.buildKernels(gx, gy, W, H);
	const gpu = renderKernel(gx, gy, W, H);
	for (let i = 0; i < gx * gy; i++) {
		const p = i << 2;
		assert.ok(Math.abs(gpu.axAy[p] - cpu.ax[i]) <= 1e-6 * Math.max(1, Math.abs(cpu.ax[i])),
			'kernel ax at ' + i);
		assert.ok(Math.abs(gpu.axAy[p + 2] - cpu.ay[i]) <= 1e-6 * Math.max(1, Math.abs(cpu.ay[i])),
			'kernel ay at ' + i);
		assert.ok(Math.abs(gpu.phi[p] - cpu.phi[i]) <= 1e-6 * Math.max(1, Math.abs(cpu.phi[i])),
			'kernel phi at ' + i);
	}
}

/* ── 2. transform: mirror run2D forward matches GravityFFT.fft2d ── */

for (const [gx, gy] of [[8, 8], [8, 4], [4, 8], [16, 2], [64, 32]]) {
	const n = gx * gy;
	const rand = lcg(0xc0ffee + gx * 31 + gy);
	const data = new Float64Array(n << 1);
	const pool = makePool(gx, gy);
	for (let i = 0; i < n; i++) {
		const re = rand() * 2 - 1;
		const im = rand() * 2 - 1;
		data[i << 1] = re;
		data[(i << 1) + 1] = im;
		pool[0][i << 2] = re;
		pool[0][(i << 2) + 1] = im;
	}
	GravityFFT.fft2d(data, gx, gy, false);
	const slot = run2D(pool, 0, 1, gx, gy, false);
	for (let i = 0; i < n; i++) {
		const re = Math.abs(pool[slot][i << 2] - data[i << 1]);
		const im = Math.abs(pool[slot][(i << 2) + 1] - data[(i << 1) + 1]);
		const mag = Math.hypot(data[i << 1], data[(i << 1) + 1]) + 1e-6;
		assert.ok(re / mag < 1e-4 && im / mag < 1e-4,
			'forward mismatch at ' + i + ' (' + gx + 'x' + gy + '): ' + re + ',' + im);
	}
}

/* round-trip: forward then inverse through the mirror recovers the input */
for (const [gx, gy] of [[8, 8], [8, 4], [16, 2]]) {
	const n = gx * gy;
	const rand = lcg(0xfeed + gx + gy * 7);
	const pool = makePool(gx, gy);
	const input = new Float32Array(n << 1);
	for (let i = 0; i < n; i++) {
		const re = rand() * 2 - 1;
		const im = rand() * 2 - 1;
		input[i << 1] = re;
		input[(i << 1) + 1] = im;
		pool[0][i << 2] = re;
		pool[0][(i << 2) + 1] = im;
	}
	const fwd = run2D(pool, 0, 1, gx, gy, false);
	const back = run2D(pool, fwd, fwd === 0 ? 1 : 0, gx, gy, true);
	for (let i = 0; i < n; i++) {
		const re = Math.abs(pool[back][i << 2] - input[i << 1]);
		const im = Math.abs(pool[back][(i << 2) + 1] - input[(i << 1) + 1]);
		assert.ok(re < 1e-4 && im < 1e-4, 'round-trip mismatch at ' + i + ': ' + re + ',' + im);
	}
}

/* ── 3. full pipeline: mirror fillFFT vs GravityFFT.solve CPU oracle ── */

function depositRho(gridX, gridY, W, H, xs, ys, ss, count) {
	const rho = new Float64Array(gridX * gridY);
	for (let i = 0; i < count; i++) {
		GravityFFT.deposit(rho, gridX, gridY, W, H, xs[i], ys[i],
			ss[i] * GravityFFT.PERIODIC_STRENGTH);
	}
	return rho;
}

for (const [gx, gy, W, H] of [[8, 8, 800, 600], [64, 32, 1600, 1000], [64, 64, 640, 640]]) {
	const bodies = [
		{ x: 123.4, y: 456.7, s: 1.3 },
		{ x: 700.1, y: 12.9, s: -0.7 },
		{ x: 333.3, y: 222.2, s: 2.5 },
		{ x: W * 0.5 + 7.5, y: H * 0.5 - 3.25, s: 0.4 }
	];
	const xs = new Float64Array(bodies.map(b => b.x));
	const ys = new Float64Array(bodies.map(b => b.y));
	const ss = new Float64Array(bodies.map(b => b.s));
	const cpu = GravityFFT.solve(gx, gy, W, H, xs, ys, ss, bodies.length, 'cpu');
	const rho = depositRho(gx, gy, W, H, xs, ys, ss, bodies.length);
	const gpu = mirrorFillFFT(gx, gy, W, H, rho);
	const ax = worstDiff(gpu.ax, cpu.ax);
	const ay = worstDiff(gpu.ay, cpu.ay);
	const phi = worstDiff(gpu.phi, cpu.phi);
	const ref = Math.max(ax.ref, ay.ref, phi.ref);
	const worst = Math.max(ax.worst, ay.worst, phi.worst);
	assert.ok(worst <= 1e-3 * ref,
		'pipeline mismatch ' + gx + 'x' + gy + ': ' + worst + ' / ' + ref);
}

console.log('GPU FFT MATH OK · kernel render, transform vs fft2d, round-trip, full pipeline ≤ 1e-3');
