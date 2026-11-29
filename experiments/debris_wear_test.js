/* Debris wear prototype (drafts/prototype/debris-wear-*): shared laws, the
 * shapes engine's determinism and mass ledger, and the GLSL mirror's static
 * contract. GPU compile/link and GPU-vs-JS law parity run in the page's own
 * checks panel (real browser) or debris_wear_browser_check.mjs (headless). */
'use strict';
const assert = require('assert');
const World = require('../orbit_world.js');
const Scene = require('../drafts/prototype/debris-wear-scene.js');
const Shapes = require('../drafts/prototype/debris-wear-shapes.js');
const GL = require('../drafts/prototype/debris-wear-gl.js');

const flow = new Float64Array(2);

/* layout: seeded, inside the map, sources first */
for (const seed of [1, 42, 777]) {
	const p = Object.assign(Scene.defaults(), { seed });
	const a = Scene.create(p), b = Scene.create(Object.assign({}, p));
	assert.strictEqual(a.count, p.planets);
	for (let i = 0; i < a.count; i++) {
		assert.strictEqual(a.x[i], b.x[i]);
		assert.ok(a.x[i] > 0 && a.x[i] < Scene.WORLD_W && a.y[i] > 0 && a.y[i] < Scene.WORLD_H);
		assert.strictEqual(a.source[i], i < p.sources ? 1 : 0);
	}
}

/* noise: the OrbitWorld lattice the GLSL hash reproduces */
const scene = Scene.create(Scene.defaults());
const seed = scene.seedGust;
assert.strictEqual(Scene.noise3(seed, 3, -2, 5), World.hash01(World.hashBits(seed, 5, 0x719), 3, -2));
for (let k = 0; k < 200; k++) {
	const n = Scene.noise3(seed, k * 0.37 - 20, k * 0.11, k * 0.05);
	assert.ok(n >= 0 && n <= 1);
}

/* flow: free wind far away; inside full hold a sub-threshold gust leaves only
 * the tangential swirl (no radial motion) */
Scene.prepare(scene, 300);
const p = scene.p;
const fx = 5, fy = 5;
Scene.flowAt(scene, fx, fy, flow);
const gust = Scene.gustAt(scene, fx, fy);
assert.ok(Math.abs(flow[0] - scene.windX * gust) < 1e-12 && Math.abs(flow[1] - scene.windY * gust) < 1e-12);
let held = 0;
for (let k = 0; k < 64; k++) {
	const a = k / 64 * Math.PI * 2, d = 0.4 * scene.H[0];
	const x = scene.x[0] + d * Math.cos(a), y = scene.y[0] + d * Math.sin(a);
	if (Scene.gustAt(scene, x, y) > p.hold) continue;
	Scene.flowAt(scene, x, y, flow);
	const radial = (flow[0] * Math.cos(a) + flow[1] * Math.sin(a));
	assert.ok(Math.abs(radial) < 1e-9, 'held debris moves radially: ' + radial);
	held++;
}
assert.ok(held > 0, 'no held sample');

/* source only on source rings; clearing never below natural thinning */
for (let i = 0; i < scene.count; i++) {
	const x = scene.x[i] + Scene.RING_U * scene.H[i], y = scene.y[i];
	assert.strictEqual(Scene.sourceAt(scene, x, y) > 0 || scene.source[i] === 0, true);
	if (!scene.source[i]) assert.strictEqual(Scene.sourceAt(scene, scene.x[i] + 1, scene.y[i]), 0);
	assert.ok(Scene.clearAt(scene, scene.x[i], scene.y[i]) >= p.decay + p.clear * 0.999);
}

/* shapes: frame-independent, splat is read-only, ledger closes, grid mass ≈ live mass */
const one = Shapes.create(Scene.create(Scene.defaults()), 200, 125);
const split = Shapes.create(Scene.create(Scene.defaults()), 200, 125);
Shapes.run(one, 900);
for (let k = 0; k < 900; k += 41) { Shapes.run(split, Math.min(41, 900 - k)); Shapes.splat(split); }
assert.strictEqual(Shapes.checksum(one), Shapes.checksum(split));
assert.ok(one.live > 50 && one.dropped === 0, 'blobs ' + one.live);
assert.ok(one.exported > 0, 'gusts never strip debris off the map');
let live = 0;
for (let b = 0; b < Shapes.MAX_BLOBS; b++) if (one.alive[b]) live += one.m[b];
assert.ok(Math.abs(one.produced - one.cleared - one.exported - live) < 1e-6 * one.produced, 'ledger');
const metrics = Scene.createMetrics();
Shapes.splat(one);
Scene.prepare(one.scene, one.t);
Scene.measure(one.scene, one.grid, one.gw, one.gh, metrics);
assert.ok(Math.abs(metrics.mass / live - 1) < 0.1, 'grid mass ' + metrics.mass + ' vs blobs ' + live);
assert.ok(metrics.halo[0] > 0 && metrics.produceRate > 0 && metrics.clearRate > 0);

/* view blend: splat(0) rebuilds the previous step's exact grid, splat(1) is
 * the current one and the same as splat() without f */
Shapes.run(one, 40);
Shapes.splat(one);
const prevGrid = Float32Array.from(one.grid);
Shapes.run(one, 1);
Shapes.splat(one, 0);
let same = true;
for (let c = 0; c < prevGrid.length; c++) if (prevGrid[c] !== one.grid[c]) { same = false; break; }
assert.ok(same, 'splat(0) is not the previous step grid');
Shapes.splat(one, 1);
const curGrid = Float32Array.from(one.grid);
Shapes.splat(one);
for (let c = 0; c < curGrid.length; c++) if (curGrid[c] !== one.grid[c]) { same = false; break; }
assert.ok(same, 'splat(1) differs from the exact splat');
const mid = Shapes.create(Scene.create(Scene.defaults()), 200, 125);
Shapes.run(mid, 100);
Shapes.splat(mid, 0.5);
let clean = true;
for (let c = 0; c < mid.grid.length; c++) if (!(mid.grid[c] >= 0)) { clean = false; break; }
assert.ok(clean, 'blended splat produced a negative cell');

/* GLSL mirror: constants come from the scene, one entry point per pass */
for (const name of ['RING_U', 'RING_W', 'HOLD_IN', 'SWIRL_IN', 'CORE_CLEAR_U', 'PORT_CLEAR_R']) {
	assert.ok(GL.STEP.includes(`const float ${name} = ${Scene[name].toFixed(4)};`), name);
}
for (const [label, source] of [['vertex', GL.VERTEX], ['step', GL.STEP], ['view', GL.VIEW]]) {
	assert.ok(source.startsWith('#version 300 es\n'), label + ' version line');
	assert.strictEqual(source.split('{').length, source.split('}').length, label + ' braces');
	assert.strictEqual(source.split('void main()').length, 2, label + ' main');
}
assert.ok(GL.STEP.includes(`#define MAX_PLANETS ${Scene.MAX_PLANETS}`));
console.log('debris wear: ok', one.live, 'blobs, mass', Math.round(live), 'grid', Math.round(metrics.mass));
