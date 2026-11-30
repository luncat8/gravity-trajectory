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
function near(a, b, message, eps = 1e-10) {
	assert.ok(Math.abs(a - b) < eps, message + ': ' + a + ' vs ' + b);
}

/* The shared wind: seeded legs of WIND_LEG s, each turning to the next
 * heading by the shorter arc at a steady rate (at most 0.1°/s); the path is
 * the integral of the unit heading; any call order gives the same values. */
{
	const wrapAngle = a => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
	const LEG = Weather.WIND_LEG;
	assert.strictEqual(LEG, 1800);
	const wind = Weather.createWind(42);
	const quadrants = new Set();
	let maxRate = 0;
	for (let k = 0; k < 40; k++) {
		Weather.windAt(wind, k * LEG);
		const start = wind.angle;
		quadrants.add(Math.floor((wrapAngle(start) + Math.PI) / (Math.PI / 2)));
		Weather.windAt(wind, (k + 1) * LEG - 1e-6);
		const end = wind.angle;
		const turn = end - start;
		assert.ok(Math.abs(turn) <= Math.PI + 1e-6, 'the shorter arc');
		maxRate = Math.max(maxRate, Math.abs(turn) / LEG);
		Weather.windAt(wind, (k + 1) * LEG);
		near(wrapAngle(wind.angle - end), 0, 'heading continuous across a leg boundary', 1e-6);
		Weather.windAt(wind, k * LEG + LEG / 2);
		near(wind.angle, start + turn / 2, 'steady turn within a leg', 1e-6);
	}
	assert.ok(maxRate <= Math.PI / 1800 + 1e-12 && maxRate > Math.PI / 1800 * 0.5,
		'at most 0.1°/s: ' + (maxRate * 180 / Math.PI).toFixed(4));
	assert.strictEqual(quadrants.size, 4, 'headings cover the compass');
	for (const t of [0.5, 900, 1799.5, 1800.5, 5000, 33333]) {
		const h = 0.25;
		const ahead = Weather.windAt(Weather.createWind(42), t + h);
		const behind = Weather.windAt(Weather.createWind(42), t - h);
		const here = Weather.windAt(Weather.createWind(42), t);
		near((ahead.x - behind.x) / (2 * h), Math.cos(here.angle), 'path follows the heading x', 1e-5);
		near((ahead.y - behind.y) / (2 * h), Math.sin(here.angle), 'path follows the heading y', 1e-5);
	}
	const direct = Weather.windAt(Weather.createWind(42), 20000);
	const visited = Weather.createWind(42);
	for (const t of [50000, 3, 19000, 7000, 20000]) Weather.windAt(visited, t);
	assert.ok(direct.x === visited.x && direct.y === visited.y && direct.angle === visited.angle,
		'the wind is a pure function of seed and time');
	assert.notStrictEqual(Weather.windAt(Weather.createWind(43), 20000).angle, direct.angle, 'seeded');
}

/* The open front: continuous along its tapered profile (no accents),
 * including after drift crosses a seam; it lies across the wind with the
 * decided length; the clouds and the front ride the wind. */
const taper = u => 4 * u * (1 - u);
for (const seed of [1, 7, 42, 99, 1234]) {
	for (const periodic of [false, true]) {
		const world = map(seed, periodic);
		const size = Math.min(world.width, world.height);
		for (const mode of [Weather.DRIFT, Weather.EVOLVE, Weather.COMBINED]) {
			for (const t of [0, 240, 420, 5000]) {
				const scene = Weather.prepareField(Weather.createField(world, 1), t, mode);
				assert.strictEqual(scene.strength.length, 9 + 12, 'sparse clouds plus 12 front accents');
				let chordX = 0, chordY = 0;
				for (let i = 0; i < scene.beltX.length; i++) {
					chordX += scene.beltDX[i];
					chordY += scene.beltDY[i];
				}
				const wind = Weather.windAt(Weather.createWind(seed), t);
				near(chordX, -Math.sin(wind.angle) * 0.9 * size, 'front across the wind x', 1e-6);
				near(chordY, Math.cos(wind.angle) * 0.9 * size, 'front across the wind y', 1e-6);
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
						const k = taper((i + 0.5 + u) / scene.beltX.length);
						assert.ok(v >= scene.beltPeak * k - 1e-10 && v <= 1, 'continuous tapered front');
						if (periodic) near(v, Weather.sampleField(scene, x + world.width,
							y - world.height), 'front seam');
					}
				}
			}
			const before = Weather.prepareField(Weather.createField(world, 0), 0, mode);
			const after = Weather.prepareField(Weather.createField(world, 0), 60, mode);
			if (mode !== Weather.EVOLVE) {
				const w = Weather.windAt(Weather.createWind(seed), 60);
				const speed = Math.hypot(1 / 1600, 1 / 2600) * size;
				for (let i = 0; i < 9; i++) {
					const dx = after.x[i] - before.x[i] - speed * w.x, dy = after.y[i] - before.y[i] - speed * w.y;
					near(dx - before.spanX * Math.round(dx / before.spanX), 0, 'cloud rides the wind x', 1e-8);
					near(dy - before.spanY * Math.round(dy / before.spanY), 0, 'cloud rides the wind y', 1e-8);
				}
			}
			if (mode === Weather.DRIFT) {
				assert.deepStrictEqual(before.rim, after.rim, 'drift preserves blob shape');
			} else {
				assert.notDeepStrictEqual(before.beltDY, after.beltDY, 'curve evolves');
			}
			if (mode === Weather.EVOLVE) {
				assert.deepStrictEqual(before.x.slice(0, 9), after.x.slice(0, 9), 'no drift');
				assert.deepStrictEqual(before.y.slice(0, 9), after.y.slice(0, 9), 'cloud centers stay fixed');
			}
		}
	}
}

/* Fingerprints of the approved natural field (prototype 2026-11-29),
 * re-captured with the shared wind and the open front (2026-11-30). */
const approved = [
	'd7ae3641b6f6fcd2561fedf648f6abc9cfe526030ab7977d6053d35757d9ad48',
	'b89f8b1b9190db42b6077d8c066736290e90f12c07042711e5ef4d55eb182d71'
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
