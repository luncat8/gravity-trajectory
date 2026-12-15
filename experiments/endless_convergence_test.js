'use strict';

/* 0.8.25 §0.4/§4: the live endless field is a converged, resumable shell
 * query — not a fixed root window. A source budget may defer work but must
 * never choose a different shell cutoff or a different field. These checks
 * compare fieldAtEndless against the standalone oracle at several absolute
 * coordinates, step a pending query with tiny budgets, and prove that chunk
 * load order, a cleared root cache and a changed gravity scale all read the
 * same law. The separate endless_world_test.js covers live advance matching
 * fieldAtEndless at a far-correction refresh. */

const assert = require('assert');
const EndlessWorld = require('../endless_world.js');
const GravitySim = require('../gravity_sim.js');

const seed = 193847;
const RS = EndlessWorld.ROOT_SIZE;
const SCALE = GravitySim.ENDLESS_GRAVITY_SCALE;
const SOFT = 60;
const points = [
	[8000, 8000],
	[3 * RS + 3699.817, 2 * RS + 2194.283],
	[-4000, 9000]
];

function reference(x, y, gravityScale) {
	const scale = (gravityScale === undefined ? 1 : gravityScale) * SCALE;
	const qx = Math.floor(x / RS);
	const qy = Math.floor(y / RS);
	const query = EndlessWorld.createFieldQuery(seed, qx, qy,
		x - qx * RS, y - qy * RS, {
			gravityScale: scale,
			softening: SOFT,
			tolerance: EndlessWorld.DEFAULT_TAIL_TOLERANCE * scale
		});
	let steps = 0;
	while (!query.done && steps++ < 1000) query.step(37);
	assert.ok(query.done, 'the standalone oracle converges at ' + x + ',' + y);
	assert.ok(query.tailEstimate <= EndlessWorld.DEFAULT_TAIL_TOLERANCE * scale,
		'the converged tail is inside the scaled tolerance');
	return {
		x: query.fieldX, y: query.fieldY,
		roots: query.rootsProcessed,
		tail: query.tailEstimate
	};
}

function simField(sim, x, y, budget) {
	const out = { ax: 0, ay: 0 };
	sim.fieldAtEndless(x, y, out, budget);
	return { x: out.ax, y: out.ay };
}

let checks = 0;
function check(condition, message) {
	assert.ok(condition, message);
	checks++;
	console.log('ok - ' + message);
}

check(Number.isInteger(EndlessWorld.FIELD_ROOT_CACHE_MAX) &&
	EndlessWorld.FIELD_ROOT_CACHE_MAX >= 1024 &&
	EndlessWorld.FIELD_ROOT_CACHE_MAX <= 8192,
	'the compact root cache is bounded and independent of travel distance');
check(Number.isInteger(GravitySim.ENDLESS_SOURCE_BUDGET) &&
	GravitySim.ENDLESS_SOURCE_BUDGET > 0,
	'a positive source budget is published for live queries');

EndlessWorld.clearRootCache();
EndlessWorld.__cacheStats = { detailBuilds: 0, centroidBuilds: 0 };
const farPoint = EndlessWorld.rootFieldBlended(seed, 300, 0, 0, 0, 8000, 8000,
	0, 0, 0, {}, {});
const farStats = { ...EndlessWorld.__cacheStats };
const detailedPoint = EndlessWorld.rootFieldLevels(seed, 300, 0, 0, 0,
	8000, 8000, {})[0];
check(farStats.detailBuilds === 0 && farStats.centroidBuilds === 1 &&
	farPoint.x === detailedPoint.x && farPoint.y === detailedPoint.y,
	'a far level-zero source builds only its root centroid and matches the detailed hierarchy');
EndlessWorld.clearRootCache();
EndlessWorld.__cacheStats = { detailBuilds: 0, centroidBuilds: 0 };
EndlessWorld.rootFieldBlended(seed, 301, 0, 0, 0, 8000, 8000,
	1, 1, 0, {}, {});
EndlessWorld.rootFieldBlended(seed, 301, 0, 0, 0, 8000, 8000,
	0, 0, 0, {}, {});
check(EndlessWorld.__cacheStats.detailBuilds === 1 &&
	EndlessWorld.__cacheStats.centroidBuilds === 0,
	'a cached detailed root supplies its centroid without duplicate generation');
delete EndlessWorld.__cacheStats;
EndlessWorld.clearRootCache();

const sim = new GravitySim(1600, 1000);
sim.setEndless(true, seed);
const budgets = [1, 7, 256, 4096];

for (const [x, y] of points) {
	const want = reference(x, y);
	check(want.roots > 17 * 17,
		'a converged query evaluates more than the old 17×17 root window at ' +
		x + ',' + y + ' (' + want.roots + ' roots)');
	for (const budget of budgets) {
		GravitySim.__fieldStats = { calls: 0, roots: 0 };
		const got = simField(sim, x, y, budget);
		const stats = GravitySim.__fieldStats;
		assert.strictEqual(got.x, want.x, 'budget ' + budget + ': converged ax');
		assert.strictEqual(got.y, want.y, 'budget ' + budget + ': converged ay');
		assert.strictEqual(stats.calls, 1, 'budget ' + budget + ': one converged query');
		assert.strictEqual(stats.roots, want.roots,
			'budget ' + budget + ': the same shell cutoff and root count');
	}
	check(true, 'source budgets 1, 7, 256 and 4096 give the identical converged field at ' +
		x + ',' + y);
}

/* A pending query is resumable: its partial field is not a legal field value,
 * and stepping it with another budget reaches exactly the same cutoff. */
const pendingAt = points[0];
const qx = Math.floor(pendingAt[0] / RS);
const qy = Math.floor(pendingAt[1] / RS);
const pending = EndlessWorld.createFieldQuery(seed, qx, qy,
	pendingAt[0] - qx * RS, pendingAt[1] - qy * RS, {
		gravityScale: SCALE,
		softening: SOFT,
		tolerance: EndlessWorld.DEFAULT_TAIL_TOLERANCE * SCALE
	});
pending.step(1);
check(!pending.done && pending.rootsProcessed < reference(pendingAt[0], pendingAt[1]).roots,
	'a one-root step leaves the shell query pending, not truncated');
const partial = { x: pending.fieldX, y: pending.fieldY };
let guard = 0;
while (!pending.done && guard++ < 1000) pending.step(3);
const full = reference(pendingAt[0], pendingAt[1]);
check(pending.done && pending.fieldX === full.x && pending.fieldY === full.y &&
	pending.rootsProcessed === full.roots,
	'resuming a pending query with another budget reaches the same converged field');
check(partial.x !== full.x || partial.y !== full.y,
	'a pending partial field is not the field the live law samples');

/* The compact typed roots are pure seed/address functions: loading other
 * chunks first, or clearing the cache and regenerating, cannot move the field. */
EndlessWorld.chunk(seed, 400, -120);
EndlessWorld.chunk(seed, -800, 17);
let got = simField(sim, points[1][0], points[1][1]);
let want = reference(points[1][0], points[1][1]);
check(got.x === want.x && got.y === want.y,
	'loading distant chunks first leaves the converged field unchanged');
EndlessWorld.clearRootCache();
got = simField(sim, points[1][0], points[1][1]);
check(got.x === want.x && got.y === want.y,
	'clearing and regenerating the compact root cache leaves the field unchanged');

/* The tail tolerance is in hierarchy field units, so the live 1024× gravity
 * scale must scale the convergence bound with it, including a user gs knob. */
sim.setScales(0.5, 1);
got = simField(sim, points[2][0], points[2][1]);
want = reference(points[2][0], points[2][1], 0.5);
check(got.x === want.x && got.y === want.y,
	'a changed gravity scale keeps the same converged law with a scaled tolerance');
sim.setScales(1, 1);
GravitySim.__fieldStats = null;

/* Leaving endless mode (or changing its seed) releases the bounded cache. */
const originalClear = EndlessWorld.clearRootCache;
let clears = 0;
EndlessWorld.clearRootCache = function () {
	clears++;
	return originalClear.apply(this, arguments);
};
sim.setEndless(false, 0);
check(clears === 1, 'leaving endless mode releases the compact root cache');
sim.setEndless(true, seed);
check(clears === 2, 'restarting on a different seed releases the old cache');
EndlessWorld.clearRootCache = originalClear;

console.log('ENDLESS CONVERGENCE OK · ' + checks + ' checks');
