/* World geometry groundwork for the max-distance modes. Run: node experiments/world_size_test.js */
'use strict';

const assert = require('assert');
const World = require('../orbit_world.js');
const OrbitSim = require('../orbit_sim.js');
const GravitySim = require('../gravity_sim.js');
const GravityFFT = require('../gravity_fft.js');

const WIDTH = 4800, HEIGHT = 1000, COUNT = 78;
const keys = ['planetX', 'planetY', 'planetR', 'orbitRX', 'orbitRY', 'orbitPhase',
	'orbitOmega', 'orbitTilt', 'orbitTiltCos', 'orbitTiltSin', 'planetType',
	'planetMetal', 'planetLight', 'planetHabitat', 'planetKind'];

for (let seed = 1; seed <= 100; seed++) {
	const options = { width: WIDTH, height: HEIGHT, planets: COUNT };
	const world = World.create(seed, World.seedRandom(seed), options);
	const again = World.create(seed, World.seedRandom(seed), options);
	const prefix = World.create(seed, World.seedRandom(seed), { width: WIDTH, height: HEIGHT });
	assert.strictEqual(world.planetCount, COUNT);
	for (const key of keys) {
		assert.deepStrictEqual(world[key], again[key], key + ' deterministic');
		assert.deepStrictEqual(world[key].slice(0, World.CLASSIC_PLANETS),
			prefix[key].slice(0, World.CLASSIC_PLANETS), key + ' retains classic prefix');
	}
	for (let i = 0; i < COUNT; i++) {
		assert.ok(world.planetX[i] >= 110 && world.planetX[i] <= WIDTH - 110);
		assert.ok(world.planetY[i] >= 90 && world.planetY[i] <= HEIGHT - 90);
		assert.ok(world.planetR[i] > 0 && world.orbitRX[i] > 0 && world.orbitRY[i] > 0);
		for (let j = 0; j < i; j++) {
			assert.ok(Math.hypot(world.planetX[i] - world.planetX[j],
				world.planetY[i] - world.planetY[j]) >= 165,
				'seed ' + seed + ': gap between ' + i + ' and ' + j);
		}
	}
	assert.strictEqual(world.planetX[COUNT], 0, 'unused capacity stays empty');
}

const constructed = new OrbitSim(42, { width: WIDTH, height: HEIGHT, planets: COUNT });
assert.strictEqual(constructed.world.width, WIDTH);
assert.strictEqual(constructed.planetCount, COUNT);
const sim = new OrbitSim(42);
assert.strictEqual(sim.setWorldSize(WIDTH, HEIGHT, COUNT), true);
sim.reset(42);
assert.strictEqual(sim.world.width, WIDTH);
assert.strictEqual(sim.world.height, HEIGHT);
assert.strictEqual(sim.planetCount, COUNT);
assert.strictEqual(sim.areaPadX(), 1200);
assert.strictEqual(sim.areaPadY(), 250);
assert.strictEqual(sim.areaW(), 7200);
assert.strictEqual(sim.areaH(), 1500);
const x = Array.from(sim.planetX);
sim.reset(42);
assert.deepStrictEqual(Array.from(sim.planetX), x, 'reset retains geometry configuration');
assert.strictEqual(sim.setWorldSize(Infinity, HEIGHT, COUNT), false);
assert.strictEqual(sim.setWorldSize(WIDTH, HEIGHT, 193), false);
assert.strictEqual(sim.worldW, WIDTH, 'invalid configuration leaves size intact');

sim.setPeriodic(true);
assert.strictEqual(sim.setWorldSize(WIDTH, HEIGHT, COUNT), true);
sim.reset(42);
assert.strictEqual(sim.world.periodic, true);
assert.strictEqual(sim.planetCount, COUNT);
assert.strictEqual(sim.tradePlanetLimit, COUNT, 'trade does not target ungenerated planets');
assert.strictEqual(sim.areaW(), WIDTH);
assert.strictEqual(sim.areaH(), HEIGHT);
for (let i = 0; i < COUNT; i++) {
	assert.ok(sim.planetX[i] >= 0 && sim.planetX[i] < WIDTH);
	assert.ok(sim.planetY[i] >= 0 && sim.planetY[i] < HEIGHT);
	assert.ok(sim.planetR[i] > 0 && sim.planetLight[i] > 0);
	for (let j = 0; j < i; j++) {
		const dx = Math.abs(sim.planetX[i] - sim.planetX[j]);
		const dy = Math.abs(sim.planetY[i] - sim.planetY[j]);
		assert.ok(Math.hypot(Math.min(dx, WIDTH - dx), Math.min(dy, HEIGHT - dy)) >= 48);
	}
}
sim.setPlanetLimit(192);
assert.strictEqual(sim.tradePlanetLimit, COUNT);
sim.advanceTo(60);
for (let i = 0; i < sim.portCount; i++) assert.ok(sim.portPlanet[i] < COUNT);
sim.reset(42, { periodic: false });
assert.strictEqual(sim.worldW, World.WORLD_W);
assert.strictEqual(sim.worldH, World.WORLD_H);
assert.strictEqual(sim.planetCount, World.CLASSIC_PLANETS);
assert.strictEqual(sim.areaW(), World.AREA_W);
assert.strictEqual(sim.areaH(), World.AREA_H);

const gravity = new GravitySim(World.WORLD_W, World.WORLD_H);
assert.strictEqual(gravity.setWorldSize(WIDTH, HEIGHT), true);
assert.strictEqual(gravity.padX, 1200);
assert.strictEqual(gravity.padY, 250);
gravity.setPeriodic(true);
assert.strictEqual(gravity.padX, 0);
assert.strictEqual(gravity.padY, 0);
assert.deepStrictEqual(GravityFFT.gridFor(gravity.worldW, gravity.worldH), { gridX: 512, gridY: 256 });
const px = new Float64Array([300]), py = new Float64Array([400]);
const radius = new Float64Array([8]), orbit = new Float64Array([60]);
const cos = new Float64Array([1]), sin = new Float64Array([0]);
gravity.setPlanets(1, px, py, radius, orbit, orbit, cos, sin);
gravity.setField(1, radius, new Float64Array([1]), (t, x, y) => {
	x[0] = px[0];
	y[0] = py[0];
}, true);
gravity.fieldAt(500, 500, { ax: 0, ay: 0 });
const grid = gravity.periodicGrid();
assert.strictEqual(grid.gridX, 512);
assert.strictEqual(grid.gridY, 256);
assert.strictEqual(grid.worldW, WIDTH);
assert.strictEqual(grid.worldH, HEIGHT);
gravity.setWorldSize(World.WORLD_W, World.WORLD_H);
assert.strictEqual(gravity.periodicGrid(), null, 'resize invalidates the old snapshot');
gravity.fieldAt(500, 500, { ax: 0, ay: 0 });
assert.strictEqual(gravity.periodicGrid().gridX, 256);
assert.notStrictEqual(gravity.periodicGrid(), grid);
gravity.setPeriodic(false);
assert.strictEqual(gravity.padX, World.AREA_PAD_X);
assert.strictEqual(gravity.padY, World.AREA_PAD_Y);
console.log('WORLD SIZE OK · 78-world strip, seeded prefix, resets, topology and FFT geometry');
