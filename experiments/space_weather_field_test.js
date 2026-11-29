/* Natural weather kernel: approved appearance, deterministic time and topology. */
'use strict';
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const vm = require('vm');
const World = require('../orbit_world.js');
const Weather = require('../orbit_weather.js');

function map(seed, periodic) {
	return World.create(seed, World.seedRandom(seed), { periodic: periodic });
}
function near(a, b, message) {
	assert.ok(Math.abs(a - b) < 1e-10, message + ': ' + a + ' vs ' + b);
}

/* The distance-field belt must stay continuous without any accent blobs,
 * including after drift crosses a seam. Probe segment interiors and joints. */
for (const seed of [1, 7, 42, 99, 1234]) {
	for (const periodic of [false, true]) {
		const world = map(seed, periodic);
		for (const mode of [Weather.DRIFT, Weather.EVOLVE, Weather.COMBINED]) {
			for (const t of [0, 240, 420, 5000]) {
				const scene = Weather.prepareField(Weather.createField(world, 1), t, mode);
				assert.strictEqual(scene.strength.length, 9 + 12, 'sparse clouds plus 12 belt accents');
				scene.strength.fill(0);
				for (let i = 0; i < scene.beltX.length; i++) {
					for (const u of [-0.5, -0.25, 0, 0.25, 0.5]) {
						let x = scene.beltX[i] + u * scene.beltDX[i];
						let y = scene.beltY[i] + u * scene.beltDY[i];
						if (periodic) {
							x = ((x % world.width) + world.width) % world.width;
							y = ((y % world.height) + world.height) % world.height;
						}
						const v = Weather.sampleField(scene, x, y);
						assert.ok(v >= scene.beltPeak - 1e-10 && v <= 1, 'continuous low-value belt');
						if (periodic) near(v, Weather.sampleField(scene, x + world.width,
							y - world.height), 'nonzero belt seam');
					}
				}
			}
			const before = Weather.prepareField(Weather.createField(world, 0), 0, mode);
			const after = Weather.prepareField(Weather.createField(world, 0), 60, mode);
			const size = Math.min(world.width, world.height);
			if (mode === Weather.DRIFT) {
				for (let i = 0; i < before.beltX.length; i++) {
					near(after.beltX[i] - before.beltX[i], 60 * size / 1600, 'belt drift x');
					near(after.beltY[i] - before.beltY[i], -60 * size / 2600, 'belt drift y');
					near(after.beltDY[i], before.beltDY[i], 'drift preserves curve');
				}
				assert.deepStrictEqual(before.rim, after.rim, 'drift preserves blob shape');
			} else {
				assert.notDeepStrictEqual(before.beltDY, after.beltDY, 'curve evolves');
			}
			if (mode === Weather.EVOLVE) {
				assert.deepStrictEqual(before.x, after.x, 'no horizontal drift');
				assert.deepStrictEqual(before.y.slice(0, 9), after.y.slice(0, 9), 'cloud centers stay fixed');
			}
		}
	}
}

/* Fingerprints captured from the approved prototype's natural field before
 * extraction, excluding its two demonstration planet sources. */
const approved = [
	'7d37b9fa375eb3869307118ba8f4417d124bb338c7469622bc3492063f8851fb',
	'511cf25df7316eace865d4bc5b2708f7b2413aa66750872b9f14af9672337037'
];
for (const periodic of [false, true]) {
	const world = map(42, periodic);
	const hash = crypto.createHash('sha256');
	for (const t of [0, 420, 5000]) {
		for (const effect of [Weather.WEAR, Weather.INTERFERENCE]) {
			const field = Weather.prepareField(Weather.createField(world, effect), t);
			for (let y = 0; y <= 10; y++) {
				for (let x = 0; x <= 16; x++) {
					hash.update(Math.round(Weather.sampleField(field, x * world.width / 16,
						y * world.height / 10) * 1e9) + ',');
				}
			}
		}
	}
	assert.strictEqual(hash.digest('hex'), approved[Number(periodic)], 'approved appearance');
}

/* Geometry-only inputs, arbitrary seeks, separate forecast scratch buffers and
 * read-only sampling. No planets, careers, RNG stream or event history needed. */
for (const periodic of [false, true]) {
	const geometry = Object.freeze({ seed: 42, width: 1600, height: 1000, periodic: periodic });
	for (const effect of [Weather.WEAR, Weather.INTERFERENCE]) {
		const live = Weather.createField(geometry, effect);
		const direct = Weather.prepareField(Weather.createField(geometry, effect), 420, Weather.COMBINED);
		const buffers = Object.values(live).filter(ArrayBuffer.isView);
		for (const t of [0, 1, 2, 17, 80, 240, 419, 420]) Weather.prepareField(live, t);
		assert.deepStrictEqual(live, direct, 'cadence-independent natural field');
		const snapshot = structuredClone(live);
		const forecast = Weather.createField(geometry, effect);
		for (const t of [1e6, 800, 0, 420]) Weather.prepareField(forecast, t);
		assert.deepStrictEqual(live, snapshot, 'forecast must not advance live buffers');
		assert.deepStrictEqual(forecast, live, 'restore from seed, geometry and time');
		assert.notStrictEqual(forecast.rim, live.rim, 'buffers are not shared');
		for (let y = -2; y <= 12; y++) {
			for (let x = -2; x <= 18; x++) {
				const px = x * geometry.width / 16, py = y * geometry.height / 10;
				const value = Weather.sampleField(live, px, py);
				assert.ok(Number.isFinite(value) && value >= 0 && value <= 1, 'normalized finite intensity');
				if (periodic) near(value, Weather.sampleField(live,
					px + 2 * geometry.width, py - 3 * geometry.height), 'whole-field seam');
			}
		}
		assert.deepStrictEqual(live, snapshot, 'sampling must not mutate field');
		Weather.prepareField(live, 600);
		const reused = Object.values(live).filter(ArrayBuffer.isView);
		reused.forEach((buffer, i) => assert.strictEqual(buffer, buffers[i], 'prepare reuses buffers'));
		for (const t of [240, 1600 * (geometry.width + (periodic ? 0 : 600)) / 1000]) {
			Weather.prepareField(live, t - 1e-5);
			Weather.prepareField(forecast, t + 1e-5);
			for (let y = 0; y <= 10; y++) {
				for (let x = 0; x <= 16; x++) {
					const px = x * 100, py = y * 100;
					assert.ok(Math.abs(Weather.sampleField(live, px, py) -
						Weather.sampleField(forecast, px, py)) < 1e-5, 'time continuity at evolution/drift wrap');
				}
			}
		}
	}
}

const input = { seed: 7, width: 1600, height: 1000, periodic: false };
const detached = Weather.createField(input, Weather.WEAR);
input.seed = 99;
input.width = 9999;
assert.strictEqual(detached.world.seed, 7, 'field captures original geometry');
assert.strictEqual(detached.world.width, 1600);
const wear = Weather.prepareField(Weather.createField(input, Weather.WEAR), 123);
const interference = Weather.prepareField(Weather.createField(input, Weather.INTERFERENCE), 123);
assert.notDeepStrictEqual(wear.strength, interference.strength, 'effects use separate seeded fields');

/* Classic script global and CommonJS must produce the same natural field. */
const browser = vm.createContext({});
for (const file of ['orbit_world.js', 'orbit_weather.js']) {
	vm.runInContext(fs.readFileSync(require.resolve('../' + file), 'utf8'), browser, { filename: file });
}
vm.runInContext('Math.random = () => { throw new Error("weather must not use Math.random"); };', browser);
const js = browser.OrbitWeather;
const field = js.prepareField(js.createField(input, js.WEAR), 123);
for (const x of [0, 145, 800, 1500]) {
	near(js.sampleField(field, x, 256), Weather.sampleField(wear, x, 256), 'browser/Node parity');
}
console.log('space weather natural field checks passed');
