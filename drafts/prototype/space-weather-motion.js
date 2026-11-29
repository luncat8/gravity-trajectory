/* Motion comparison only: not the career weather rules. */
(function (root) {
	'use strict';

	const World = typeof module !== 'undefined' && module.exports
		? require('../../orbit_world.js') : root.OrbitWorld;
	const DRIFT = 0;
	const EVOLVE = 1;
	const COMBINED = 2;
	const GRID_X = 8;
	const GRID_Y = 5;

	function wrap(i, n) {
		return ((i % n) + n) % n;
	}

	function fade(t) {
		return t * t * (3 - 2 * t);
	}

	function lattice(seed, x, y, z, periodic) {
		if (periodic) {
			x = wrap(x, GRID_X);
			y = wrap(y, GRID_Y);
		}
		return World.hash01(World.hashBits(seed, z, 0x719), x, y);
	}

	function plane(seed, x, y, z, periodic) {
		const ix = Math.floor(x);
		const iy = Math.floor(y);
		const u = fade(x - ix);
		const v = fade(y - iy);
		const a = lattice(seed, ix, iy, z, periodic);
		const b = lattice(seed, ix + 1, iy, z, periodic);
		const c = lattice(seed, ix, iy + 1, z, periodic);
		const d = lattice(seed, ix + 1, iy + 1, z, periodic);
		return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
	}

	function noise(seed, x, y, t, mode, world) {
		const drift = mode !== EVOLVE;
		const evolve = mode !== DRIFT;
		const gx = x * GRID_X / world.width - (drift ? t / 180 : 0);
		const gy = y * GRID_Y / world.height - (drift ? t / 300 : 0);
		const z = evolve ? t / 240 : 0;
		const iz = Math.floor(z);
		const a = plane(seed, gx, gy, iz, world.periodic);
		if (!evolve) return a;
		const b = plane(seed, gx, gy, iz + 1, world.periodic);
		return a + (b - a) * fade(z - iz);
	}

	function delta(d, size, periodic) {
		return periodic ? d - size * Math.round(d / size) : d;
	}

	function blob(x, y, cx, cy, radius, world) {
		const dx = delta(x - cx, world.width, world.periodic);
		const dy = delta(y - cy, world.height, world.periodic);
		const d = Math.sqrt(dx * dx + dy * dy) / radius;
		return d < 1 ? (1 - d) * (1 - d) : 0;
	}

	/* Fixed example sources, independent of candidate: planet 0 jams, planet 1
	 * emits a moving cloud. The clock is seconds supplied by the caller. */
	function sample(world, x, y, t, mode, out) {
		const wear = noise(world.seed ^ 0x94e, x, y, t, mode, world);
		const interference = noise(world.seed ^ 0x785, x, y, t, mode, world);
		const size = Math.min(world.width, world.height);
		const jammer = blob(x, y, world.planetX[0], world.planetY[0], size * 0.16, world);
		const debris = blob(x, y, world.planetX[1] + t * size / 1800,
			world.planetY[1] + t * size / 3000, size * 0.12, world);
		out.wear = Math.min(1, Math.max(0, (wear - 0.38) * 1.6) + debris * 0.6);
		out.interference = Math.min(1, Math.max(0, (interference - 0.38) * 1.6) + jammer * 0.7);
		return out;
	}

	/* Shape field: compact polar-noise rounds, including a band of overlapping
	 * small rounds. The L4/L2 blend follows the reference's metaball rule.
	 * prepareShape is called once per displayed time, never per sample. */
	const ANGLES = 32;
	const CLOUDS = 9;
	const BAND_ROUNDS = 40;
	const SOURCES = CLOUDS + BAND_ROUNDS;
	const TAU = Math.PI * 2;

	function createShape(world, effect) {
		return {
			world: world, effect: effect,
			x: new Float64Array(SOURCES), y: new Float64Array(SOURCES),
			radius: new Float64Array(SOURCES), strength: new Float64Array(SOURCES),
			rim: new Float64Array(SOURCES * ANGLES)
		};
	}

	function random(seed, i, salt) {
		return World.hash01(seed, i, salt);
	}

	function prepareShape(scene, t, mode) {
		const world = scene.world;
		const seed = world.seed ^ (scene.effect === 0 ? 0x94e : 0x785);
		const size = Math.min(world.width, world.height);
		const drift = mode !== EVOLVE;
		const evolve = mode !== DRIFT;
		for (let i = 0; i < SOURCES; i++) {
			let x, y, r, peak;
			if (i < CLOUDS) {
				x = random(seed, i, 1) * world.width;
				y = random(seed, i, 2) * world.height;
				r = size * (0.08 + 0.13 * random(seed, i, 3));
				/* Wide low-skewed peak: some clouds stop at a single band. */
				peak = 0.20 + 0.75 * Math.pow(random(seed, i, 7), 1.6);
			} else {
				const u = (i - CLOUDS + 0.5) / BAND_ROUNDS;
				x = (0.16 + 0.66 * u + 0.035 * (random(seed, i, 4) - 0.5)) * world.width;
				y = (0.17 + 0.58 * u + 0.08 * (random(seed, i, 5) - 0.5)) * world.height;
				r = size * (0.05 + 0.03 * random(seed, i, 6));
				/* Belt points stay dense but sit at lower values. */
				peak = 0.16 + 0.26 * random(seed, i, 7);
			}
			/* Bounded maps recycle beyond the viewport; periodic maps wrap at
			 * the seam itself. The pad is wider than every natural cloud. */
			const pad = world.periodic ? 0 : size * 0.3;
			const spanX = world.width + 2 * pad;
			const spanY = world.height + 2 * pad;
			const shiftedX = x + (drift ? t * size / 1600 : 0) + pad;
			const shiftedY = y - (drift ? t * size / 2600 : 0) + pad;
			scene.x[i] = shiftedX - spanX * Math.floor(shiftedX / spanX) - pad;
			scene.y[i] = shiftedY - spanY * Math.floor(shiftedY / spanY) - pad;
			scene.radius[i] = r;
			scene.strength[i] = peak;
			const z = evolve ? t / 240 : 0;
			for (let k = 0; k < ANGLES; k++) {
				const angle = TAU * k / ANGLES;
				const nx = i * 2.3 + Math.cos(angle) * 1.1;
				const ny = i * 1.7 + Math.sin(angle) * 1.1;
				const iz = Math.floor(z);
				const a = plane(seed, nx, ny, iz, false);
				const b = evolve ? plane(seed, nx, ny, iz + 1, false) : a;
				scene.rim[i * ANGLES + k] = 0.74 + 0.52 * (a + (b - a) * fade(z - iz));
			}
		}
		return scene;
	}

	function shapeAt(scene, x, y, t) {
		const world = scene.world;
		let sum2 = 0, sum4 = 0;
		for (let i = 0; i < SOURCES; i++) {
			const dx = delta(x - scene.x[i], world.width, world.periodic);
			const dy = delta(y - scene.y[i], world.height, world.periodic);
			const r = scene.radius[i];
			const d2 = dx * dx + dy * dy;
			if (d2 > r * r * 1.6) continue;
			const a = (Math.atan2(dy, dx) / TAU + 1) * ANGLES;
			const k = Math.floor(a) % ANGLES;
			const f = a - Math.floor(a);
			const rim = scene.rim[i * ANGLES + k] * (1 - f) +
				scene.rim[i * ANGLES + (k + 1) % ANGLES] * f;
			const u2 = d2 / (r * r * rim * rim);
			if (u2 >= 1) continue;
			const v = scene.strength[i] * (1 - u2) * (1 - u2);
			const v2 = v * v;
			sum2 += v2;
			sum4 += v2 * v2;
		}
		const natural = 0.76 * Math.sqrt(Math.sqrt(sum4)) + 0.24 * Math.sqrt(sum2);
		const size = Math.min(world.width, world.height);
		const source = scene.effect === 0
			? blob(x, y, world.planetX[1] + t * size / 1800,
				world.planetY[1] + t * size / 3000, size * 0.12, world) * 0.7
			: blob(x, y, world.planetX[0], world.planetY[0], size * 0.16, world) * 0.8;
		return Math.min(1, natural + source);
	}

	const api = { DRIFT, EVOLVE, COMBINED, noise, sample, createShape, prepareShape, shapeAt };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.WeatherMotion = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
