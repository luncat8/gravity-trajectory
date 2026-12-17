/* Classic open-map acceleration grid (0.8.10). Cell-centred direct sum,
 * Float32 storage, allocation-free bilinear
 * gather. A job owns its copied sources; only a finished snapshot is shared.
 * No periodic wrapping, potential raster, FFT dependency or global cache.
 */
(function (root) {
	'use strict';

	const MU = 400000;
	const SOFT = 60;
	const CELL_MAX_PX = 5;
	const GRID_MIN = 256;
	let revisions = 0;
	let gpuBackend = null;

	function getGpuBackend() {
		if (gpuBackend) return gpuBackend;
		if (root.GravityGPU) gpuBackend = root.GravityGPU;
		else if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
			try { gpuBackend = require('./gravity_gpu.js'); } catch (err) { gpuBackend = null; }
		}
		return gpuBackend;
	}

	function checkExtent(worldW, worldH) {
		if (!Number.isFinite(worldW) || !Number.isFinite(worldH) || worldW <= 0 || worldH <= 0) {
			throw new RangeError('GravityGrid: positive finite extent required');
		}
	}

	function gridFor(worldW, worldH) {
		checkExtent(worldW, worldH);
		let gridX = GRID_MIN;
		let gridY = GRID_MIN;
		while (worldW / gridX > CELL_MAX_PX) gridX *= 2;
		while (worldH / gridY > CELL_MAX_PX) gridY *= 2;
		return { gridX, gridY };
	}

	function checkAxis(n, span) {
		if (!Number.isSafeInteger(n) || n < 2 || !Number.isInteger(Math.log2(n)) || span / n > CELL_MAX_PX) {
			throw new RangeError('GravityGrid: power-of-two axes with cells <= 5 px required');
		}
	}

	function direct(xs, ys, strengths, x, y, scale, out) {
		let ax = 0;
		let ay = 0;
		for (let i = 0; i < xs.length; i++) {
			const dx = xs[i] - x;
			const dy = ys[i] - y;
			const inv = 1 / (dx * dx + dy * dy + SOFT * SOFT);
			const f = MU * strengths[i] * inv * Math.sqrt(inv);
			ax += dx * f;
			ay += dy * f;
		}
		out.ax = ax * scale;
		out.ay = ay * scale;
		return out;
	}

	function createJob(options) {
		const { worldW, worldH, xs, ys, strengths, count } = options;
		checkExtent(worldW, worldH);
		const minX = options.minX === undefined ? 0 : options.minX;
		const minY = options.minY === undefined ? 0 : options.minY;
		if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
			throw new RangeError('GravityGrid: finite origin required');
		}
		const size = gridFor(worldW, worldH);
		const gridX = options.gridX === undefined ? size.gridX : options.gridX;
		const gridY = options.gridY === undefined ? size.gridY : options.gridY;
		checkAxis(gridX, worldW);
		checkAxis(gridY, worldH);
		if (!Number.isInteger(count) || count < 0 || count > xs.length || count > ys.length || count > strengths.length) {
			throw new RangeError('GravityGrid: invalid source count');
		}
		const sourceX = new Float64Array(count);
		const sourceY = new Float64Array(count);
		const sourceG = new Float64Array(count);
		for (let i = 0; i < count; i++) {
			if (!Number.isFinite(xs[i]) || !Number.isFinite(ys[i]) || !Number.isFinite(strengths[i])) {
				throw new RangeError('GravityGrid: finite sources required');
			}
			sourceX[i] = xs[i];
			sourceY[i] = ys[i];
			sourceG[i] = strengths[i];
		}
		const dx = worldW / gridX;
		const dy = worldH / gridY;
		const maxX = minX + worldW;
		const maxY = minY + worldH;
		const ax = new Float32Array(gridX * gridY);
		const ay = new Float32Array(gridX * gridY);
		const scratch = { ax: 0, ay: 0 };
		const fieldRevision = options.fieldRevision === undefined ? 0 : options.fieldRevision;
		let cursor = 0;
		let snapshot = null;
		let builtBy = 'cpu';
		let gpuAttempted = false;
		let buildMs = 0;
		const requestedBuilder = options.builder === 'gpu' ? 'gpu' : 'cpu';

		function sample(x, y, scale, out) {
			// The exit step may overrun one cell; beyond that the law is direct.
			if (x < minX - dx || x > maxX + dx || y < minY - dy || y > maxY + dy) {
				return direct(sourceX, sourceY, sourceG, x, y, scale, out);
			}
			const tx = Math.max(0, Math.min(gridX - 1, (x - minX) / dx - 0.5));
			const ty = Math.max(0, Math.min(gridY - 1, (y - minY) / dy - 0.5));
			const ix = Math.min(gridX - 2, Math.floor(tx));
			const iy = Math.min(gridY - 2, Math.floor(ty));
			const wx = tx - ix;
			const wy = ty - iy;
			const ox = 1 - wx;
			const oy = 1 - wy;
			const a = iy * gridX + ix;
			const b = a + gridX;
			out.ax = scale * (ax[a] * ox * oy + ax[a + 1] * wx * oy + ax[b] * ox * wy + ax[b + 1] * wx * wy);
			out.ay = scale * (ay[a] * ox * oy + ay[a + 1] * wx * oy + ay[b] * ox * wy + ay[b + 1] * wx * wy);
			return out;
		}

		function finish() {
			snapshot = Object.freeze({
				gridX, gridY, worldW, worldH, minX, minY, dx, dy, ax, ay,
				revision: ++revisions, fieldRevision, builder: builtBy, buildMs,
				sample,
				bytes: ax.byteLength + ay.byteLength + sourceX.byteLength + sourceY.byteLength + sourceG.byteLength
			});
			return snapshot;
		}

		function step(maxCells = 256, budgetMs = 4) {
			if (snapshot) return snapshot;
			if (!Number.isInteger(maxCells) || maxCells < 1 || !Number.isFinite(budgetMs) || budgetMs < 0) {
				throw new RangeError('GravityGrid: positive cell budget and nonnegative finite time budget required');
			}
			if (!gpuAttempted && requestedBuilder === 'gpu') {
				gpuAttempted = true;
				const gpu = getGpuBackend();
				if (gpu && gpu.fillClassic({
					worldW, worldH, minX, minY, gridX, gridY,
					sourceX, sourceY, sourceG, count
				}, ax, ay)) {
					cursor = ax.length;
					builtBy = 'gpu';
					const gpuStatus = gpu.status();
					buildMs = gpuStatus.lastBuildMs || 0;
					return finish();
				}
			}
			const end = Math.min(ax.length, cursor + maxCells);
			const cpuStart = performance.now();
			const deadline = cpuStart + budgetMs;
			let batch = 0;
			while (cursor < end) {
				if ((batch++ & 31) === 0 && performance.now() >= deadline) break;
				const x = minX + (cursor % gridX + 0.5) * dx;
				const y = minY + (Math.floor(cursor / gridX) + 0.5) * dy;
				direct(sourceX, sourceY, sourceG, x, y, 1, scratch);
				ax[cursor] = scratch.ax;
				ay[cursor] = scratch.ay;
				cursor++;
			}
			buildMs += performance.now() - cpuStart;
			if (cursor !== ax.length) return null;
			// Arrays are read-only by ownership, like GravityFFT's snapshots.
			return finish();
		}

		return Object.freeze({
			step,
			get completedCells() { return cursor; },
			get totalCells() { return ax.length; },
			get snapshot() { return snapshot; }
		});
	}

	/* ── 0.8.22 §3 mask fog: weight axes, disc weights, wrapped snapshot ──
	 * Pure JS throughout: snapshots are sampled in JS (`snapshot.sample`), so
	 * the weight map never needs a GL pass, a shader or a readback. */

	/*
	 * The weight axes for a visibility mask. The cpu builder gets a
	 * deliberately coarse, aspect-correct grid of square cells — about 16
	 * across the snapshot's padded world extent (16 × 10 on a 3200 × 2000
	 * map, the 9 × 16 class on other aspects) — whose bilinear interpolation
	 * of the cell-centre weight *is* the smoothing. A gpu-built snapshot keeps
	 * the force grid's full resolution, where the ship is a round brush in
	 * world space at cell precision.
	 */
	function maskGeometry(snapshot, builder) {
		if (!snapshot || !Number.isFinite(snapshot.worldW) || !Number.isFinite(snapshot.worldH) ||
			snapshot.worldW <= 0 || snapshot.worldH <= 0) {
			throw new RangeError('GravityGrid: mask needs a finished snapshot');
		}
		if (builder === 'gpu' && Number.isInteger(snapshot.gridX) && Number.isInteger(snapshot.gridY)) {
			return {
				maskX: snapshot.gridX, maskY: snapshot.gridY,
				dx: snapshot.dx, dy: snapshot.dy,
				minX: snapshot.minX, minY: snapshot.minY, coarse: false
			};
		}
		const cell = Math.max(snapshot.worldW, snapshot.worldH) / 16;
		const maskX = Math.max(2, Math.round(snapshot.worldW / cell));
		const maskY = Math.max(2, Math.round(snapshot.worldH / cell));
		return {
			maskX, maskY,
			dx: snapshot.worldW / maskX, dy: snapshot.worldH / maskY,
			minX: snapshot.minX, minY: snapshot.minY, coarse: true
		};
	}

	/* one disc's weight at a cell centre: full visibility through the core,
	 * a smoothstep across a narrow edge band (a quarter of the radius) at the
	 * rim; the coarse grid reads it as a plain inside/outside bit instead —
	 * its bilinear interpolation performs the same smoothing one level up */
	function discWeight(cx, cy, disc, coarse) {
		const ddx = cx - disc.x;
		const ddy = cy - disc.y;
		const r = disc.r;
		if (coarse) return ddx * ddx + ddy * ddy < r * r ? 1 : 0;
		const d = Math.sqrt(ddx * ddx + ddy * ddy);
		const band = r * 0.25;
		if (d <= r - band) return 1;
		if (d >= r) return 0;
		const t = (d - (r - band)) / band;
		return 1 - t * t * (3 - 2 * t);
	}

	/*
	 * A Float32 weight per cell: cleared AND NOT hidden — the hidden disc wins
	 * even inside a brush, so a cell inside a hidden well is never readable.
	 * `cleared` are the readable discs (visible bodies × 1.6, the ship, the
	 * satellite); `hidden` one disc per unseen body, its system reach.
	 */
	function buildMask(geometry, cleared, hidden) {
		if (!geometry || !Number.isInteger(geometry.maskX) || !Number.isInteger(geometry.maskY) ||
			geometry.maskX < 2 || geometry.maskY < 2) {
			throw new RangeError('GravityGrid: mask needs axes of at least 2 × 2');
		}
		const { maskX, maskY, dx, dy, minX, minY, coarse } = geometry;
		const clearedList = cleared || [];
		const hiddenList = hidden || [];
		const weight = new Float32Array(maskX * maskY);
		for (let iy = 0; iy < maskY; iy++) {
			const cy = minY + (iy + 0.5) * dy;
			for (let ix = 0; ix < maskX; ix++) {
				const cx = minX + (ix + 0.5) * dx;
				let readable = 0;
				for (let i = 0; i < clearedList.length; i++) {
					const v = discWeight(cx, cy, clearedList[i], coarse);
					if (v > readable) readable = v;
					if (readable === 1) break;
				}
				/* most of a low-res/full-res map is still masked. Nothing hidden
				 * can make an unreadable cell readable, so skip its disc scans */
				if (readable === 0) continue;
				let open = 1;
				for (let i = 0; i < hiddenList.length; i++) {
					/* the complement: a hidden well reads 0 through its core
					 * and opens across its rim, wherever a brush reaches */
					const v = 1 - discWeight(cx, cy, hiddenList[i], coarse);
					if (v < open) open = v;
					if (open === 0) break;
				}
				weight[iy * maskX + ix] = readable * open;
			}
		}
		return { maskX, maskY, dx, dy, minX, minY, weight };
	}

	/*
	 * A snapshot whose `sample` calls the true snapshot and multiplies the
	 * result by the bilinear weight; the metadata carries maskX × maskY for
	 * the HUD. It wraps a *completed* true snapshot and never mutates or
	 * replaces it, so readiness (requirePrecalcGrid, the frame pump) is
	 * unchanged.
	 */
	function maskedSnapshot(base, mask) {
		if (!base || !mask || !(mask.weight instanceof Float32Array)) {
			throw new RangeError('GravityGrid: mask wrap needs a snapshot and a weight');
		}
		const weight = mask.weight;
		const maskX = mask.maskX;
		const maskY = mask.maskY;
		const mdx = mask.dx;
		const mdy = mask.dy;
		const mMinX = mask.minX;
		const mMinY = mask.minY;
		function sample(x, y, scale, out) {
			base.sample(x, y, scale, out);
			/* same clamped bilinear gather as the force grid: square cells
			 * keep the brush round in world space at any resolution */
			const tx = Math.max(0, Math.min(maskX - 1, (x - mMinX) / mdx - 0.5));
			const ty = Math.max(0, Math.min(maskY - 1, (y - mMinY) / mdy - 0.5));
			const ix = Math.min(maskX - 2, Math.floor(tx));
			const iy = Math.min(maskY - 2, Math.floor(ty));
			const wx = tx - ix;
			const wy = ty - iy;
			const ox = 1 - wx;
			const oy = 1 - wy;
			const a = iy * maskX + ix;
			const b = a + maskX;
			const w = weight[a] * ox * oy + weight[a + 1] * wx * oy +
				weight[b] * ox * wy + weight[b + 1] * wx * wy;
			out.ax *= w;
			out.ay *= w;
			return out;
		}
		return Object.freeze({
			gridX: base.gridX, gridY: base.gridY,
			worldW: base.worldW, worldH: base.worldH,
			minX: base.minX, minY: base.minY, dx: base.dx, dy: base.dy,
			ax: base.ax, ay: base.ay,
			revision: base.revision, fieldRevision: base.fieldRevision,
			builder: base.builder, buildMs: base.buildMs,
			maskX, maskY, masked: true,
			sample,
			bytes: base.bytes + weight.byteLength
		});
	}

	const GravityGrid = Object.freeze({
		MU, SOFT, CELL_MAX_PX, GRID_MIN, gridFor, createJob,
		maskGeometry, buildMask, maskedSnapshot
	});
	if (typeof module !== 'undefined' && module.exports) module.exports = GravityGrid;
	else root.GravityGrid = GravityGrid;
})(typeof globalThis !== 'undefined' ? globalThis : this);
