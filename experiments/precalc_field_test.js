/* 0.8.10 standalone grid: independent direct oracle, bounded construction,
 * snapshot ownership, open boundaries and scale-at-sample-time. No sim hook.
 * Run: node experiments/precalc_field_test.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const Grid = require('../gravity_grid.js');

let checks = 0;
function check(name, fn) {
	fn();
	checks++;
	console.log('PASS ' + name);
}

function options(bodies, extra) {
	return Object.assign({
		worldW: 2400, worldH: 1500, minX: -400, minY: -250,
		xs: bodies.map(b => b[0]), ys: bodies.map(b => b[1]),
		strengths: bodies.map(b => b[2]), count: bodies.length
	}, extra);
}

function build(o, chunk = 65536) {
	const job = Grid.createJob(o);
	while (!job.snapshot) job.step(chunk, 1000);
	return job.snapshot;
}

// Constants and the kernel are deliberately independent of the implementation.
function oracle(bodies, x, y, scale = 1) {
	let ax = 0;
	let ay = 0;
	for (const [bx, by, g] of bodies) {
		const dx = bx - x;
		const dy = by - y;
		const f = 400000 * g / Math.pow(dx * dx + dy * dy + 3600, 1.5);
		ax += dx * f;
		ay += dy * f;
	}
	return { ax: ax * scale, ay: ay * scale };
}

function close(actual, expected, tol = 1e-10) {
	assert(Math.hypot(actual.ax - expected.ax, actual.ay - expected.ay) <= tol,
		JSON.stringify({ actual, expected, tol }));
}

function rng(seed) {
	return () => {
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
		return seed / 4294967296;
	};
}

check('geometry covers classic and long-strip flight areas, invalid dimensions rejected', () => {
	assert.deepStrictEqual(Grid.gridFor(2400, 1500), { gridX: 512, gridY: 512 });
	assert.deepStrictEqual(Grid.gridFor(7200, 1500), { gridX: 2048, gridY: 512 });
	assert.throws(() => Grid.gridFor(Infinity, 100), RangeError);
	assert.throws(() => Grid.gridFor(100, 0), RangeError);
	assert.throws(() => Grid.createJob(options([], { gridX: 255 })), RangeError);
	assert.throws(() => Grid.createJob(options([], { gridX: 128 })), RangeError);
	assert.throws(() => Grid.createJob(options([[0, 0, NaN]])), RangeError);
	assert.throws(() => Grid.createJob(options([], { count: 1 })), RangeError);
});

check('jobs publish only complete snapshots; cell/time budgets and revision identity', () => {
	const o = options([[800, 500, 1]], { fieldRevision: 42 });
	const job = Grid.createJob(o);
	assert.strictEqual(job.snapshot, null);
	assert.strictEqual(job.step(99, 0), null);
	assert.strictEqual(job.completedCells, 0);
	assert.strictEqual(job.step(99, 1000), null);
	assert.strictEqual(job.completedCells, 99);
	assert.strictEqual(job.snapshot, null);
	while (!job.snapshot) {
		const before = job.completedCells;
		job.step(113, 1000);
		assert(job.completedCells - before <= 113);
	}
	const snap = job.snapshot;
	assert.strictEqual(job.completedCells, 512 * 512);
	assert.strictEqual(job.step(), snap);
	assert.strictEqual(snap.fieldRevision, 42);
	assert(Object.isFrozen(snap));
	assert(snap.ax instanceof Float32Array && snap.ay instanceof Float32Array);
	assert.strictEqual(snap.bytes, 2 * 1024 * 1024 + 24);
	assert.notStrictEqual(build(o).revision, snap.revision);
	const whole = build(o);
	assert.deepStrictEqual(snap.ax, whole.ax);
	assert.deepStrictEqual(snap.ay, whole.ay);
});

check('source snapshots survive mutations during and after construction, including direct fallback', () => {
	const bodies = [[300, 400, -2], [1300, 600, 5]];
	const o = options(bodies);
	const job = Grid.createJob(o);
	job.step(100, 1000);
	o.xs.fill(0); o.ys.fill(0); o.strengths.fill(0);
	while (!job.snapshot) job.step(4096, 1000);
	const original = build(options(bodies));
	assert.deepStrictEqual(job.snapshot.ax, original.ax);
	assert.deepStrictEqual(job.snapshot.ay, original.ay);
	close(job.snapshot.sample(-1000, 700, 1, {}), oracle(bodies, -1000, 700));
});

check('signed, zero-sum and 192-body fields meet oracle bounds at scattered/centre/corner/near-body samples', () => {
	const rand = rng(8910);
	const dense = Array.from({ length: 192 }, () => [rand() * 1600, rand() * 1000, -2 + rand() * 7]);
	const fields = [
		[[800, 500, 1]],
		[[600, 500, -2], [1000, 500, 2]],
		[[400, 300, -2], [1200, 700, 5], [800, 500, 0]],
		dense
	];
	let samples = 0;
	let worstRatio = 0;
	const out = {};
	for (const bodies of fields) {
		const snap = build(options(bodies));
		const points = [[800, 500], [-400, -250], [2000, 1250]];
		for (let i = 0; i < 2000; i++) {
			points.push([-400 + rand() * 2400, -250 + rand() * 1500]);
			const ix = Math.floor(rand() * (snap.gridX - 1));
			const iy = Math.floor(rand() * (snap.gridY - 1));
			points.push([-400 + (ix + 0.5) * snap.dx, -250 + (iy + 0.5) * snap.dy]);
			points.push([-400 + (ix + 1) * snap.dx, -250 + (iy + 1) * snap.dy]);
		}
		for (const [x, y] of bodies) {
			for (const offset of [0, 1, 30, 60, 119, 121]) points.push([x + offset, y]);
		}
		for (const [x, y] of points) {
			const expected = oracle(bodies, x, y);
			const near = bodies.some(b => Math.hypot(b[0] - x, b[1] - y) < 120);
			const bound = (near ? 0.05 : 0.02) * Math.hypot(expected.ax, expected.ay) + 0.01 * 400000 / 3600;
			snap.sample(x, y, 1, out);
			const err = Math.hypot(out.ax - expected.ax, out.ay - expected.ay);
			worstRatio = Math.max(worstRatio, err / bound);
			assert(err <= bound, JSON.stringify({ x, y, err, bound, count: bodies.length }));
			samples++;
		}
	}
	console.log('  oracle samples=' + samples + ' max error/bound=' + worstRatio.toFixed(4));
});

check('cell centres store correctly rounded direct sums; sample scaling never changes the grid', () => {
	const bodies = [[350, 700, -2], [1200, 300, 5]];
	const snap = build(options(bodies));
	const original = snap.ax.slice();
	for (let i = 0; i < snap.ax.length; i += 257) {
		const x = snap.minX + (i % snap.gridX + 0.5) * snap.dx;
		const y = snap.minY + (Math.floor(i / snap.gridX) + 0.5) * snap.dy;
		const expected = oracle(bodies, x, y);
		assert(Math.abs(snap.ax[i] - Math.fround(expected.ax)) <= 1e-7);
		assert(Math.abs(snap.ay[i] - Math.fround(expected.ay)) <= 1e-7);
		for (const scale of [0, 0.25, 1, 3, -1]) {
			const out = {};
			assert.strictEqual(snap.sample(x, y, scale, out), out);
			close(out, { ax: snap.ax[i] * scale, ay: snap.ay[i] * scale });
		}
	}
	assert.deepStrictEqual(snap.ax, original);
});

check('open boundaries clamp one guard cell, never wrap, then use the exact captured direct sum', () => {
	const bodies = [[20, 100, 5]];
	const snap = build(options(bodies, { worldW: 320, worldH: 160, minX: 0, minY: 0, gridX: 64, gridY: 32 }));
	for (const [x, y, cx, cy] of [
		[-5, 80, 2.5, 80], [325, 80, 317.5, 80],
		[100, -5, 100, 2.5], [100, 165, 100, 157.5], [0, 0, 2.5, 2.5]
	]) close(snap.sample(x, y, 1, {}), snap.sample(cx, cy, 1, {}));
	for (const [x, y] of [[-5.001, 80], [325.001, 80], [100, -5.001], [100, 165.001]]) {
		close(snap.sample(x, y, 2, {}), oracle(bodies, x, y, 2));
	}
	assert(Math.abs(snap.sample(0, 80, 1, {}).ax - snap.sample(320, 80, 1, {}).ax) > 1);
});

check('empty fields and rectangular long-strip geometry', () => {
	const empty = build(options([]));
	close(empty.sample(800, 500, 1, {}), { ax: 0, ay: 0 });
	close(empty.sample(-900, 500, 1, {}), { ax: 0, ay: 0 });
	const bodies = [[4200, 300, 5], [5500, 700, -2]];
	const snap = build(options(bodies, { worldW: 7200 }));
	assert.strictEqual(snap.gridX, 2048);
	assert.strictEqual(snap.gridY, 512);
	close(snap.sample(4800, 500, 1, {}), oracle(bodies, 4800, 500), 0.01);
});

check('classic-script load exports the same standalone API without Node or FFT', () => {
	const context = vm.createContext({ performance });
	vm.runInContext(fs.readFileSync(require.resolve('../gravity_grid.js'), 'utf8'), context);
	assert.strictEqual(typeof context.GravityGrid.createJob, 'function');
	const job = context.GravityGrid.createJob(options([], { worldW: 10, worldH: 10, gridX: 2, gridY: 2 }));
	const snap = job.step(4, 1000);
	close(snap.sample(10, 10, 1, {}), { ax: 0, ay: 0 });
});

check('wall-time slicing yields after at most 32 cells between clock checks', () => {
	let ticks = 0;
	const context = vm.createContext({ performance: { now: () => ticks++ } });
	vm.runInContext(fs.readFileSync(require.resolve('../gravity_grid.js'), 'utf8'), context);
	const job = context.GravityGrid.createJob(options([[800, 500, 1]]));
	assert.strictEqual(job.step(2048, 2), null);
	assert.strictEqual(job.completedCells, 32);
	assert.strictEqual(job.snapshot, null);
});

console.log('PRECALC FIELD OK (' + checks + ' checks)');
