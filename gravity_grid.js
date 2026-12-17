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

	const GravityGrid = Object.freeze({ MU, SOFT, CELL_MAX_PX, GRID_MIN, gridFor, createJob });
	if (typeof module !== 'undefined' && module.exports) module.exports = GravityGrid;
	else root.GravityGrid = GravityGrid;
})(typeof globalThis !== 'undefined' ? globalThis : this);
