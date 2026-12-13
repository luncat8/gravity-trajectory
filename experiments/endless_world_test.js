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

/* fastChunkPlanets (0.8.25 sliding residency) reads the cached typed root
 * and must be field-identical to the full chunk() planet records. */
for (const [chunkX, chunkY] of [[0, 0], [17, 11], [-3, 4], [16, -1]]) {
	const full = EndlessWorld.chunk(seed, chunkX, chunkY).planets;
	const fast = EndlessWorld.fastChunkPlanets(seed, chunkX, chunkY);
	assert.strictEqual(fast.length, full.length, 'fastChunkPlanets count');
	for (let i = 0; i < full.length; i++) {
		assert.strictEqual(fast[i].id, full[i].id);
		assert.strictEqual(fast[i].mass, full[i].mass);
		assert.strictEqual(fast[i].localX, full[i].localX);
		assert.strictEqual(fast[i].localY, full[i].localY);
		assert.strictEqual(fast[i].rootX, full[i].rootX);
		assert.strictEqual(fast[i].rootY, full[i].rootY);
		assert.strictEqual(fast[i].chunkX, full[i].chunkX);
		assert.strictEqual(fast[i].chunkY, full[i].chunkY);
	}
}

/* noSheet (0.8.25): per-root sheet subtraction is additive over a rect
 * partition, so summing root fields with noSheet and subtracting one union
 * sheet must equal the default per-root sheet path bit-for-bit. */
{
	const qRootX = 1, qRootY = -2;
	const qLocalX = 321.7, qLocalY = 900.3;
	const R = 2;
	const opts = { gravityScale: 7, softening: 60 };
	let ax = 0, ay = 0;
	let axRef = 0, ayRef = 0;
	for (let dy = -R; dy <= R; dy++) {
		for (let dx = -R; dx <= R; dx++) {
			const ref = EndlessWorld.rootFieldBlended(seed, qRootX + dx, qRootY + dy,
				qRootX, qRootY, qLocalX, qLocalY, 0, 4, 0.25, opts);
			axRef += ref.x; ayRef += ref.y;
			const noSheet = EndlessWorld.rootFieldBlended(seed, qRootX + dx, qRootY + dy,
				qRootX, qRootY, qLocalX, qLocalY, 0, 4, 0.25, { ...opts, noSheet: true });
			ax += noSheet.x; ay += noSheet.y;
		}
	}
	const RS = EndlessWorld.ROOT_SIZE;
	const bg = EndlessWorld.uniformSheetField(-R * RS - qLocalX, -R * RS - qLocalY,
		(R + 1) * RS - qLocalX, (R + 1) * RS - qLocalY, opts.softening);
	ax -= opts.gravityScale * bg.x;
	ay -= opts.gravityScale * bg.y;
	assert.ok(Math.abs(ax - axRef) < 1e-9, 'noSheet+union matches per-root: x');
	assert.ok(Math.abs(ay - ayRef) < 1e-9, 'noSheet+union matches per-root: y');
}
/* 0.8.25 far correction (sliding residency): live advance() must equal the
 * full hierarchy field at the refresh point, and a trace-span hold must
 * drift only by a fraction of a px/s² when the roster is centered on the
 * ship (the local direct sum carries the fast-changing near field). */
{
	const GravitySim = require('../gravity_sim.js');
	function roster(cx, cy, r) {
		const xs = [], ys = [], str = [];
		for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
			const chx = cx + dx, chy = cy + dy;
			const planets = EndlessWorld.fastChunkPlanets(seed, chx, chy);
			for (let i = 0; i < planets.length; i++) {
				const p = planets[i];
				xs.push(chx * EndlessWorld.CHUNK_SIZE + p.localX);
				ys.push(chy * EndlessWorld.CHUNK_SIZE + p.localY);
				str.push(p.mass * EndlessWorld.MASS_TO_STRENGTH * GravitySim.ENDLESS_GRAVITY_SCALE);
			}
		}
		return { xs, ys, str, n: xs.length };
	}
	function makeSim(x, y) {
		const cx = Math.floor(x / EndlessWorld.CHUNK_SIZE);
		const cy = Math.floor(y / EndlessWorld.CHUNK_SIZE);
		const r = roster(cx, cy, 2);
		const sim = new GravitySim(1600, 1000);
		sim.setEndless(true, seed);
		const px = new Float64Array(192), py = new Float64Array(192), pr = new Float64Array(192).fill(20);
		const oR = new Float64Array(192).fill(60);
		const tC = new Float64Array(192).fill(1), tS = new Float64Array(192);
		const st = new Float64Array(192);
		for (let i = 0; i < r.n; i++) { px[i] = r.xs[i]; py[i] = r.ys[i]; st[i] = r.str[i]; }
		sim.setPlanets(r.n, px, py, pr, oR, oR, tC, tS, null);
		sim.setField(r.n, pr, st, function (t, ox, oy, count) {
			for (let i = 0; i < count; i++) { ox[i] = px[i]; oy[i] = py[i]; }
		}, true);
		sim.fillStep(0);
		return sim;
	}
	const out = { ax: 0, ay: 0 };
	const sim = makeSim(500, 400);
	const st = { x: 500, y: 400, vx: 0, vy: 0 };
	sim.fieldAtEndless(500, 400, out);
	sim.advance(st, 1 / 120);
	const err = Math.hypot(st.vx * 120 - out.ax, st.vy * 120 - out.ay);
	assert.ok(err < 1e-9, 'live advance equals fieldAtEndless at refresh: ' + err);

	// A roster rebuild invalidates the held correction.
	sim.setPlanets(sim.bodyCount, sim.planetX, sim.planetY, sim.planetR,
		sim.orbitRX, sim.orbitRY, sim.tiltCos, sim.tiltSin, null);
	assert.strictEqual(sim.endlessFar.valid, false, 'setPlanets invalidates far correction');

	// Held drift is small when the roster is centered on the query point.
	let worst = 0;
	for (const [qx, qy] of [[500, 400], [18137, 12271], [-4000, 9000], [6137, -8729]]) {
		const s = makeSim(qx, qy);
		s.endlessFar.valid = false;
		const a = { x: qx, y: qy, vx: 0, vy: 0 };
		s.advance(a, 1 / 120, GravitySim.ENDLESS_FAR_SPAN_TRACE);
		const b = { x: qx + 190, y: qy, vx: 0, vy: 0 };
		s.fieldAtEndless(qx + 190, qy, out);
		const wantAx = out.ax, wantAy = out.ay;
		s.advance(b, 1 / 120, GravitySim.ENDLESS_FAR_SPAN_TRACE);
		worst = Math.max(worst, Math.hypot(b.vx * 120 - wantAx, b.vy * 120 - wantAy));
	}
	assert.ok(worst < 2, 'trace-span far drift with centered roster stays small: ' + worst);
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
