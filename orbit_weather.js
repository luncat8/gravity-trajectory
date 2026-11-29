/* Seeded natural weather intensity only; no career balance or planet events.
 * createField allocates once; prepareField mutates only its reusable buffers.
 * Time is elapsed simulation seconds, never wall-clock or accumulated steps.
 * Call prepareField before sampling a new time (COMBINED by default).
 * Separate buffers may be prepared for forecasts without advancing live state.
 * Only seed/width/height/periodic are read from the supplied world geometry. */
(function (root) {
	'use strict';

	const World = typeof module !== 'undefined' && module.exports
		? require('./orbit_world.js') : root.OrbitWorld;
	const WEAR = 0;
	const INTERFERENCE = 1;
	const DRIFT = 0;
	const EVOLVE = 1;
	const COMBINED = 2;

	function fade(t) {
		return t * t * (3 - 2 * t);
	}

	function lattice(seed, x, y, z) {
		return World.hash01(World.hashBits(seed, z, 0x719), x, y);
	}

	function plane(seed, x, y, z) {
		const ix = Math.floor(x);
		const iy = Math.floor(y);
		const u = fade(x - ix);
		const v = fade(y - iy);
		const a = lattice(seed, ix, iy, z);
		const b = lattice(seed, ix + 1, iy, z);
		const c = lattice(seed, ix, iy + 1, z);
		const d = lattice(seed, ix + 1, iy + 1, z);
		return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
	}

	function delta(d, size, periodic) {
		return periodic ? d - size * Math.round(d / size) : d;
	}

	/* Shape field: sparse polar-noise clouds and a curved distance-field belt.
	 * The L4/L2 blend follows the reference's metaball rule.
	 * prepareField is called once per requested time, never per sample. */
	const ANGLES = 32;
	const CLOUDS = 9;
	const BELT_POINTS = 12;
	const BELT_SEGMENTS = 12;
	const SOURCES = CLOUDS + BELT_POINTS;
	const TAU = Math.PI * 2;

	function createField(world, effect) {
		return {
			world: { seed: world.seed, width: world.width, height: world.height, periodic: !!world.periodic },
			effect: effect,
			x: new Float64Array(SOURCES), y: new Float64Array(SOURCES),
			radius: new Float64Array(SOURCES), strength: new Float64Array(SOURCES),
			rim: new Float64Array(SOURCES * ANGLES),
			// Segment midpoint, vector and inverse squared length; no per-sample setup.
			beltX: new Float64Array(BELT_SEGMENTS), beltY: new Float64Array(BELT_SEGMENTS),
			beltDX: new Float64Array(BELT_SEGMENTS), beltDY: new Float64Array(BELT_SEGMENTS),
			beltInvLength2: new Float64Array(BELT_SEGMENTS),
			beltWidth: 0, beltPeak: 0, spanX: 0, spanY: 0
		};
	}

	function random(seed, i, salt) {
		return World.hash01(seed, i, salt);
	}

	/* A smooth seeded curve. Points and
	 * distance segments share this curve, so accents stay attached as it evolves. */
	function beltY(seed, u, z) {
		const phase = TAU * random(seed, 0, 21);
		const bend = 0.06 + 0.07 * random(seed, 0, 22);
		const slope = 0.35 + 0.20 * random(seed, 0, 23);
		return 0.5 + slope * (u - 0.5) +
			bend * Math.sin(TAU * u + phase + z * 0.7) +
			0.025 * Math.sin(2 * TAU * u - phase - z * 0.9);
	}

	function prepareBelt(scene, seed, z, shiftX, shiftY) {
		const world = scene.world;
		const size = Math.min(world.width, world.height);
		scene.beltWidth = size * (0.035 + 0.01 * random(seed, 0, 24));
		scene.beltPeak = 0.23 + 0.04 * random(seed, 0, 25);
		let x = 0.12 * world.width + shiftX;
		let y = beltY(seed, 0, z) * world.height + shiftY;
		for (let i = 0; i < BELT_SEGMENTS; i++) {
			const u = (i + 1) / BELT_SEGMENTS;
			const nextX = (0.12 + 0.76 * u) * world.width + shiftX;
			const nextY = beltY(seed, u, z) * world.height + shiftY;
			const dx = nextX - x, dy = nextY - y;
			scene.beltX[i] = (x + nextX) * 0.5;
			scene.beltY[i] = (y + nextY) * 0.5;
			scene.beltDX[i] = dx;
			scene.beltDY[i] = dy;
			scene.beltInvLength2[i] = 1 / (dx * dx + dy * dy);
			x = nextX;
			y = nextY;
		}
	}

	function beltAt(scene, x, y) {
		const width2 = scene.beltWidth * scene.beltWidth;
		let nearest2 = width2;
		for (let i = 0; i < BELT_SEGMENTS; i++) {
			const dx = delta(x - scene.beltX[i], scene.spanX, true);
			const dy = delta(y - scene.beltY[i], scene.spanY, true);
			const vx = scene.beltDX[i], vy = scene.beltDY[i];
			if (Math.abs(dx) > Math.abs(vx) * 0.5 + scene.beltWidth ||
				Math.abs(dy) > Math.abs(vy) * 0.5 + scene.beltWidth) continue;
			const u = Math.max(-0.5, Math.min(0.5, (dx * vx + dy * vy) * scene.beltInvLength2[i]));
			const ex = dx - u * vx, ey = dy - u * vy;
			nearest2 = Math.min(nearest2, ex * ex + ey * ey);
		}
		const falloff = 1 - nearest2 / width2;
		return scene.beltPeak * falloff * falloff;
	}

	function prepareField(scene, t, mode = COMBINED) {
		const world = scene.world;
		const seed = world.seed ^ (scene.effect === WEAR ? 0x94e : 0x785);
		const size = Math.min(world.width, world.height);
		const drift = mode !== EVOLVE;
		const evolve = mode !== DRIFT;
		const z = evolve ? t / 240 : 0;
		const pad = world.periodic ? 0 : size * 0.3;
		const spanX = world.width + 2 * pad;
		const spanY = world.height + 2 * pad;
		const shiftX = drift ? (t * size / 1600) % spanX : 0;
		const shiftY = drift ? (-t * size / 2600) % spanY : 0;
		scene.spanX = spanX;
		scene.spanY = spanY;
		prepareBelt(scene, seed, z, shiftX, shiftY);
		for (let i = 0; i < SOURCES; i++) {
			let x, y, r, peak;
			if (i < CLOUDS) {
				x = random(seed, i, 1) * world.width;
				y = random(seed, i, 2) * world.height;
				r = size * (0.08 + 0.13 * random(seed, i, 3));
				/* Wide low-skewed peak: some clouds stop at a single band. */
				peak = 0.20 + 0.75 * Math.pow(random(seed, i, 7), 1.6);
			} else {
				const u = (i - CLOUDS + 0.15 + 0.7 * random(seed, i, 4)) / BELT_POINTS;
				x = (0.12 + 0.76 * u) * world.width;
				y = beltY(seed, u, z) * world.height + size * 0.045 * (random(seed, i, 5) - 0.5);
				r = size * (0.05 + 0.03 * random(seed, i, 6));
				/* Low-value accents thicken the continuous belt locally. */
				peak = 0.16 + 0.26 * random(seed, i, 7);
			}
			/* Bounded maps recycle beyond the viewport; periodic maps wrap at
			 * the seam itself. The pad is wider than every natural cloud. */
			const shiftedX = x + shiftX + pad;
			const shiftedY = y + shiftY + pad;
			scene.x[i] = shiftedX - spanX * Math.floor(shiftedX / spanX) - pad;
			scene.y[i] = shiftedY - spanY * Math.floor(shiftedY / spanY) - pad;
			scene.radius[i] = r;
			scene.strength[i] = peak;
			for (let k = 0; k < ANGLES; k++) {
				const angle = TAU * k / ANGLES;
				const nx = i * 2.3 + Math.cos(angle) * 1.1;
				const ny = i * 1.7 + Math.sin(angle) * 1.1;
				const iz = Math.floor(z);
				const a = plane(seed, nx, ny, iz);
				const b = evolve ? plane(seed, nx, ny, iz + 1) : a;
				scene.rim[i * ANGLES + k] = 0.74 + 0.52 * (a + (b - a) * fade(z - iz));
			}
		}
		return scene;
	}

	function sampleField(scene, x, y) {
		const world = scene.world;
		const belt = beltAt(scene, x, y);
		let sum2 = belt * belt, sum4 = sum2 * sum2;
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
		return Math.min(1, natural);
	}

	/* Approved appearance (2026-11-29): contour levels, the fill below/between
	 * them (index = levels reached) and one line colour per level, per effect.
	 * Rendering only; intensity is not a wear or report factor. */
	const CONTOURS = [0.16, 0.30, 0.47, 0.66];
	const FILL = [
		[[8, 14, 28], [54, 35, 91], [102, 49, 112], [171, 67, 105], [232, 114, 77]],
		[[8, 14, 28], [35, 41, 104], [52, 66, 152], [77, 102, 192], [133, 160, 235]]
	];
	const LINES = [
		['#8170d5', '#b389e6', '#e6a0bb', '#ffc099'],
		['#7c80d4', '#899ee8', '#a2bdf2', '#d0dfff']
	];

	const api = { WEAR, INTERFERENCE, DRIFT, EVOLVE, COMBINED, CONTOURS, FILL, LINES,
		createField, prepareField, sampleField };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.OrbitWeather = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
