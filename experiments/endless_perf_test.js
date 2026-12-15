'use strict';

/* Run with node experiments/endless_perf_test.js. Timings are diagnostic only. */
const assert = require('assert');
const crypto = require('crypto');
const { performance } = require('perf_hooks');
const vm = require('vm');
const EW = require('../endless_world.js');
const GravitySim = require('../gravity_sim.js');
const { loadPage } = require('./dom_stub.js');

function fieldFixture(seed, x, y) {
	EW.clearRootCache();
	const sim = new GravitySim(1600, 1000);
	sim.setEndless(true, seed);
	EW.__cacheStats = { detailBuilds: 0, centroidBuilds: 0 };
	GravitySim.__fieldStats = { calls: 0, roots: 0 };
	function sample() {
		const out = {};
		const start = performance.now();
		sim.fieldAtEndless(x, y, out);
		return { out, ms: performance.now() - start };
	}
	const cold = sample();
	const builds = { ...EW.__cacheStats };
	const warm = sample();
	assert.deepStrictEqual(warm.out, cold.out);
	assert.deepStrictEqual(EW.__cacheStats, builds, 'warm query must reuse both detailed roots and centroids');
	console.log(`seed ${seed} at ${x},${y}: ${GravitySim.__fieldStats.roots / 2} roots, cold ${cold.ms.toFixed(1)} ms, warm ${warm.ms.toFixed(1)} ms, builds ${JSON.stringify(builds)}`);
	delete EW.__cacheStats;
	delete GravitySim.__fieldStats;
}

/* Snapshot from the original generator: guards stable world IDs, mass,
 * positions and compact gravity against accidental changes to hash batching. */
const originalRows = [];
for (const [seed, cx, cy] of [[193847, 0, 0], [8, -32, 26], [4294967295, 100000, -80000]]) {
	const rx = Math.floor(cx / 16), ry = Math.floor(cy / 16);
	originalRows.push(EW.chunk(seed, cx, cy), EW.node(seed, rx, ry, 0, 0, 0));
	for (let i = 0; i < 8; i++) originalRows.push(EW.fastChunkPlanets(seed, cx + i, cy - i));
	for (let level = 0; level < 5; level++) {
		originalRows.push(EW.rootFieldBlended(seed, rx, ry, 0, 0, 123, 456, level, level, 0, {}));
	}
}
assert.strictEqual(crypto.createHash('sha256').update(JSON.stringify(originalRows)).digest('hex'),
	'690372fa6336153184acefee938184f9046c28af060a4d141297e81fafa698f0');
console.log('original deterministic generator snapshot: passed');

fieldFixture(193847, 8000, 8000);
fieldFixture(8, 8000, 8000);
fieldFixture(193847, 1638400, 3276800);

const page = loadPage({ search: '?mode=freefly&seed=193847&endless=1' });
page.runFrames(2, 16);
const initialChunk = vm.runInContext('endlessCenterChunkX', page.context);
for (const chunk of [initialChunk + 1, initialChunk + 100, initialChunk + 101]) {
	const start = performance.now();
	vm.runInContext(`cargoSim.cargo.x = ${chunk} * EndlessWorld.CHUNK_SIZE; slideEndlessWorldIfMoved()`, page.context);
	console.log(`headless roster slide to chunk ${chunk}: ${(performance.now() - start).toFixed(1)} ms`);
}
