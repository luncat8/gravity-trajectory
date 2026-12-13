'use strict';

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const EndlessWorld = require('../endless_world.js');
const GravityGame = require('../gravity_game.js');

/* the page loads this as a classic script: the global it exposes is the only
 * way gravity_sim.js can see the module in a browser */
const browser = vm.createContext(vm.constants.DONT_CONTEXTIFY);
browser.window = browser;
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'endless_world.js'), 'utf8'),
	browser, { filename: 'endless_world.js' });
assert.strictEqual(vm.runInContext('typeof EndlessWorld', browser), 'object',
	'classic script exposes EndlessWorld on the page global');

const seed = 193847;
const original = EndlessWorld.chunk(seed, -19, 23);
EndlessWorld.chunk(seed, 400, -120);
EndlessWorld.chunk(seed, -800, 17);
const reload = EndlessWorld.chunk(seed, -19, 23);
assert.deepStrictEqual(original, reload, 'chunk content is independent of other load order');
assert.ok(original.planets.some(planet => !Number.isInteger(planet.mass)), 'seeded split includes fractional masses');
for (let i = 0; i < original.planets.length; i++) {
	assert.ok(original.planets[i].mass > 0);
	assert.ok(original.planets[i].localX >= 0 && original.planets[i].localX < EndlessWorld.CHUNK_SIZE);
	assert.ok(original.planets[i].localY >= 0 && original.planets[i].localY < EndlessWorld.CHUNK_SIZE);
}
assert.notStrictEqual(original.id, EndlessWorld.chunk(seed, -18, 23).id);
assert.strictEqual(EndlessWorld.rootAddress(-1, -1).rootX, -1);
assert.strictEqual(EndlessWorld.rootAddress(-1, -1).chunkX, 15);

for (let ry = -2; ry <= 2; ry++) {
	for (let rx = -2; rx <= 2; rx++) {
		const generatedRoot = EndlessWorld.root(seed, rx, ry);
		function verifyTree(current) {
			if (current.level === EndlessWorld.MAX_LEVEL) {
				let planetMass = 0;
				let momentX = 0;
				let momentY = 0;
				for (let i = 0; i < current.planets.length; i++) {
					const planet = current.planets[i];
					planetMass += planet.mass;
					momentX += planet.mass * (planet.chunkX * EndlessWorld.CHUNK_SIZE + planet.localX);
					momentY += planet.mass * (planet.chunkY * EndlessWorld.CHUNK_SIZE + planet.localY);
				}
				assert.strictEqual(planetMass, current.mass);
				assert.strictEqual(current.centerX, momentX / planetMass);
				assert.strictEqual(current.centerY, momentY / planetMass);
				return current.mass;
			}
			let childMass = 0;
			let momentX = 0;
			let momentY = 0;
			for (let i = 0; i < current.children.length; i++) {
				const child = current.children[i];
				verifyTree(child);
				childMass += child.mass;
				momentX += child.mass * child.centerX;
				momentY += child.mass * child.centerY;
			}
			assert.strictEqual(childMass, current.mass);
			assert.strictEqual(current.centerX, momentX / childMass);
			assert.strictEqual(current.centerY, momentY / childMass);
			return current.mass;
		}
		assert.strictEqual(verifyTree(generatedRoot), generatedRoot.mass);
		for (let y = 0; y < EndlessWorld.CHUNKS_PER_ROOT; y++) {
			for (let x = 0; x < EndlessWorld.CHUNKS_PER_ROOT; x++) {
				const chunk = EndlessWorld.chunkFromRoot(generatedRoot, x, y);
				assert.strictEqual(chunk.mass, generatedRoot.children
					[(y >> 3) * 2 + (x >> 3)].children
					[((y >> 2) & 1) * 2 + ((x >> 2) & 1)].children
					[((y >> 1) & 1) * 2 + ((x >> 1) & 1)].children
					[(y & 1) * 2 + (x & 1)].mass);
				assert.ok(chunk.planets.length >= 1 && chunk.planets.length <= 4);
			}
		}
	}
}

const coarse = EndlessWorld.node(seed, -1, 2, 0, 0, 0);
assert.ok(coarse.mass > 0);
assert.ok(coarse.centerX >= 0 && coarse.centerX < EndlessWorld.ROOT_SIZE);
assert.ok(coarse.centerY >= 0 && coarse.centerY < EndlessWorld.ROOT_SIZE);
assert.strictEqual(EndlessWorld.node(seed, -1, 2, 0, 0, 0).id, coarse.id);
assert.throws(() => EndlessWorld.chunk(seed, Number.MAX_SAFE_INTEGER + 1, 0), RangeError);

const centeredSheet = EndlessWorld.uniformSheetField(-8000, -8000, 8000, 8000);
assert.ok(Math.abs(centeredSheet.x) < 1e-12 && Math.abs(centeredSheet.y) < 1e-12);
const rightSheet = EndlessWorld.uniformSheetField(10, -20, 40, 20);
assert.ok(rightSheet.x > 0);
assert.ok(Math.abs(rightSheet.y) < 1e-12);
const direct = EndlessWorld.directRootField(seed, -1, 2, 0, 0, 4300, 9200);
const source = EndlessWorld.root(seed, -1, 2);
let rawX = 0;
let rawY = 0;
function sumBodies(current) {
	if (current.level === EndlessWorld.MAX_LEVEL) {
		for (let i = 0; i < current.planets.length; i++) {
			const planet = current.planets[i];
			const dx = (-1 * EndlessWorld.ROOT_SIZE) + planet.chunkX * EndlessWorld.CHUNK_SIZE +
				planet.localX - 4300;
			const dy = (2 * EndlessWorld.ROOT_SIZE) + planet.chunkY * EndlessWorld.CHUNK_SIZE +
				planet.localY - 9200;
			const inv = 1 / (dx * dx + dy * dy + 60 * 60);
			const pull = 400000 * planet.mass * EndlessWorld.MASS_TO_STRENGTH * inv * Math.sqrt(inv);
			rawX += pull * dx;
			rawY += pull * dy;
		}
		return;
	}
	for (let i = 0; i < current.children.length; i++) sumBodies(current.children[i]);
}
sumBodies(source);
const sheet = EndlessWorld.uniformSheetField(-EndlessWorld.ROOT_SIZE - 4300,
	2 * EndlessWorld.ROOT_SIZE - 9200,
	-EndlessWorld.ROOT_SIZE - 4300 + EndlessWorld.ROOT_SIZE,
	2 * EndlessWorld.ROOT_SIZE - 9200 + EndlessWorld.ROOT_SIZE);
assert.ok(Math.abs(direct.x - (rawX - sheet.x)) < 1e-12);
assert.ok(Math.abs(direct.y - (rawY - sheet.y)) < 1e-12);
for (let level = 0; level <= EndlessWorld.MAX_LEVEL; level++) {
	const field = EndlessWorld.rootField(seed, -1, 2, 0, 0, 4300, 9200, { level: level });
	assert.ok(Number.isFinite(field.x) && Number.isFinite(field.y));
	if (level === EndlessWorld.MAX_LEVEL) {
		assert.strictEqual(field.x, direct.x);
		assert.strictEqual(field.y, direct.y);
	}
}

function finishQuery(rootBudget) {
	const query = EndlessWorld.createFieldQuery(seed, 0, 0, 8000, 8000, { tolerance: 1e9 });
	let calls = 0;
	while (!query.done && calls++ < 1000) {
		query.step(rootBudget);
		assert.ok(query.lastStepRoots <= rootBudget);
	}
	assert.ok(query.done, 'shell query reaches its deterministic convergence condition');
	return query;
}
const oneRootSteps = finishQuery(1);
const budgetedSteps = finishQuery(37);
assert.strictEqual(oneRootSteps.rootsProcessed, budgetedSteps.rootsProcessed);
assert.strictEqual(oneRootSteps.fieldX, budgetedSteps.fieldX);
assert.strictEqual(oneRootSteps.fieldY, budgetedSteps.fieldY);
assert.strictEqual(oneRootSteps.tailEstimate, budgetedSteps.tailEstimate);
const calibratedQuery = EndlessWorld.createFieldQuery(seed, -2, 3, 8000, 8000);
let calibratedSteps = 0;
while (!calibratedQuery.done && calibratedSteps++ < 200) calibratedQuery.step(128);
assert.ok(calibratedQuery.done, 'default tolerance converges on the deterministic fixture');
assert.ok(calibratedQuery.tailEstimate <= EndlessWorld.DEFAULT_TAIL_TOLERANCE);
assert.ok(Number.isFinite(calibratedQuery.fieldX) && Number.isFinite(calibratedQuery.fieldY));

for (let dx = -2; dx <= 2; dx++) {
	for (let dy = -2; dy <= 2; dy++) {
		const levels = EndlessWorld.rootFieldLevels(seed, dx, dy, 0, 0, 5000, 5000, { gravityScale: 1, softening: 60 });
		for (let lo = 0; lo <= EndlessWorld.MAX_LEVEL; lo++) {
			for (let hi = lo; hi <= EndlessWorld.MAX_LEVEL; hi++) {
				const frac = lo === hi ? 0 : 0.37;
				const ref = {
					x: levels[lo].x * (1 - frac) + levels[hi].x * frac,
					y: levels[lo].y * (1 - frac) + levels[hi].y * frac
				};
				const got = EndlessWorld.rootFieldBlended(seed, dx, dy, 0, 0, 5000, 5000, lo, hi, frac, { gravityScale: 1, softening: 60 });
				assert.ok(Math.abs(ref.x - got.x) < 1e-9);
				assert.ok(Math.abs(ref.y - got.y) < 1e-9);
			}
		}
	}
}
const practiceLink = GravityGame.encodeLink({
	seed: seed,
	rate: 1,
	rule: 'career',
	bot: 'off',
	player: 'user',
	endless: true,
	freeFly: true,
	shots: []
});
const decodedPractice = GravityGame.decodeLink('#' + practiceLink);
assert.strictEqual(decodedPractice.endless, true);
assert.strictEqual(decodedPractice.freeFly, true);
assert.strictEqual(GravityGame.decodeLink('#game=1&seed=193847&rate=1&rule=career&endless=1'), null,
	'career endless links are restricted to free-fly practice');
assert.strictEqual(GravityGame.decodeLink('#game=1&seed=193847&rate=1&rule=career&endless=1&ff=1&pg=1'), null,
	'endless practice cannot request a precalculated field');
console.log('endless world deterministic hierarchy, compensated gravity, and practice identity: passed');
