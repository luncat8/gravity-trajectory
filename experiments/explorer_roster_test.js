'use strict';

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const OrbitWorld = require('../orbit_world.js');
const Roster = require('../explorer_roster.js');

function world(seed) {
	return OrbitWorld.create(seed, OrbitWorld.seedRandom(seed), { periodic: true });
}
function maskFor(ids) {
	const mask = new Uint8Array(OrbitWorld.PLANETS);
	for (const id of ids) mask[id] = 1;
	return mask;
}
const ids = Array.from({ length: Roster.BODY_COUNT }, (_, i) => i);
const mask = maskFor(ids);
const count = flags => flags.reduce((sum, value) => sum + value, 0);
for (let seed = 0; seed < 100; seed++) {
	const w = world(seed);
	const before = w.planetKind.slice();
	const result = Roster.derive(w, mask);
	assert.deepStrictEqual(result, Roster.derive(w, mask));
	assert.deepStrictEqual(w.planetKind, before);
	assert.strictEqual(count(result.star), 3);
	assert.strictEqual(count(result.empty), 14);
	assert.strictEqual(count(result.gas), 3);
	for (let p = 0; p < OrbitWorld.PLANETS; p++) {
		if (!mask[p] || w.planetKind[p] !== OrbitWorld.KIND_NORMAL) {
			assert.strictEqual(result.star[p] + result.empty[p] + result.gas[p], 0);
		}
		if (result.star[p]) assert.strictEqual(result.empty[p] + result.gas[p], 0);
	}
}
assert.notDeepStrictEqual(Roster.derive(world(1), mask), Roster.derive(world(2), mask));
const golden = Roster.derive(world(42), mask);
const selected = flags => Array.from(flags, (value, id) => value ? id : -1).filter(id => id >= 0);
assert.deepStrictEqual(selected(golden.star), [9, 14, 22]);
assert.deepStrictEqual(selected(golden.empty), [5, 6, 10, 12, 13, 16, 18, 20, 21, 23, 25, 28, 29, 30]);
assert.deepStrictEqual(selected(golden.gas), [6, 20, 30]);
const sparse = maskFor([0, 2, 5, 7, 11]);
const w = world(42);
const sparseResult = Roster.derive(w, sparse);
for (let p = 0; p < sparse.length; p++) {
	if (!sparse[p]) assert.strictEqual(sparseResult.star[p] + sparseResult.empty[p] + sparseResult.gas[p], 0);
}
const context = { OrbitWorld };
vm.runInNewContext(fs.readFileSync(require.resolve('../explorer_roster.js'), 'utf8'), context);
assert.deepStrictEqual(Array.from(context.ExplorerRoster.derive(w, mask).star), Array.from(Roster.derive(w, mask).star));
console.log('Explorer roster tests passed');
