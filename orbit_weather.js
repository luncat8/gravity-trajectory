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

	const TAU = Math.PI * 2;

	/* The shared space wind (user decision 2026-11-30): every WIND_LEG
	 * seconds the heading turns to the next seeded compass direction by the
	 * shorter arc at a steady rate (at most 0.1°/s). Leg k's heading is a
	 * hash of the map seed and k, so the wind at any time is a pure function
	 * of seed and time — nothing to save. The debris field and the natural
	 * weather both read it. */
	const WIND_LEG = 1800;
	const SALT_WIND = 0x3d1;

	/* `angle` (radians, world axes) and the unit-speed path travelled since
	 * t = 0 (`x`, `y`) after windAt; `leg`/`sum*` cache the finished legs,
	 * summed in leg order from 0 whatever the call cadence, so results never
	 * depend on which times were asked before. */
	function createWind(seed) {
		return { seed: seed >>> 0, leg: 0, sumX: 0, sumY: 0, angle: 0, x: 0, y: 0 };
	}

	function legHeading(seed, k) {
		return TAU * World.hash01(seed, k, SALT_WIND);
	}

	function legArc(seed, k, heading) {
		const arc = legHeading(seed, k + 1) - heading;
		return arc - TAU * Math.round(arc / TAU);
	}

	/* unit-speed travel over the first f of a leg turning steadily from h by
	 * arc: ∫cos(h + arc·s) ds = f·cos(h + arc·f/2)·sinc(arc·f/2), into x/y */
	function legTravel(wind, h, arc, f) {
		const half = arc * f * 0.5;
		const d = f * WIND_LEG * (half === 0 ? 1 : Math.sin(half) / half);
		wind.x = d * Math.cos(h + half);
		wind.y = d * Math.sin(h + half);
	}

	/* the wind at simulation time t >= 0 */
	function windAt(wind, t) {
		const k = Math.floor(t / WIND_LEG);
		if (k < wind.leg) {
			wind.leg = 0;
			wind.sumX = 0;
			wind.sumY = 0;
		}
		while (wind.leg < k) {
			const h = legHeading(wind.seed, wind.leg);
			legTravel(wind, h, legArc(wind.seed, wind.leg, h), 1);
			wind.sumX += wind.x;
			wind.sumY += wind.y;
			wind.leg += 1;
		}
		const h = legHeading(wind.seed, k);
		const arc = legArc(wind.seed, k, h);
		const f = t / WIND_LEG - k;
		legTravel(wind, h, arc, f);
		wind.x += wind.sumX;
		wind.y += wind.sumY;
		wind.angle = h + arc * f;
		return wind;
	}

	/* Shape field: sparse polar-noise clouds and a curved distance-field
	 * front. The L4/L2 blend follows the reference's metaball rule.
	 * prepareField is called once per requested time, never per sample. */
	const ANGLES = 32;
	const CLOUDS = 9;
	const BELT_POINTS = 12;
	const BELT_SEGMENTS = 12;
	const SOURCES = CLOUDS + BELT_POINTS;
	/* the approved prototype drift (size/1600, −size/2600 per second): its
	 * speed, now along the shared wind */
	const DRIFT_SPEED = Math.hypot(1 / 1600, 1 / 2600);
	/* An open front across the wind (user decision 2026-11-30), shorter than
	 * the shortest torus period so it never meets its own image; the ends
	 * taper to nothing. */
	const FRONT_LENGTH = 0.9;

	function createField(world, effect) {
		return {
			world: { seed: world.seed, width: world.width, height: world.height, periodic: !!world.periodic },
			effect: effect,
			wind: createWind(world.seed),
			x: new Float64Array(SOURCES), y: new Float64Array(SOURCES),
			radius: new Float64Array(SOURCES), strength: new Float64Array(SOURCES),
			rim: new Float64Array(SOURCES * ANGLES),
			// Segment midpoint, vector and inverse squared length; no per-sample setup.
			beltX: new Float64Array(BELT_SEGMENTS), beltY: new Float64Array(BELT_SEGMENTS),
			beltDX: new Float64Array(BELT_SEGMENTS), beltDY: new Float64Array(BELT_SEGMENTS),
			beltInvLength2: new Float64Array(BELT_SEGMENTS),
			beltWidth: 0, beltPeak: 0, spanX: 0, spanY: 0,
			/* front centre, wind unit vector, length; a point scratch */
			frontX: 0, frontY: 0, windX: 1, windY: 0, frontLength: 0, pointX: 0, pointY: 0
		};
	}

	function random(seed, i, salt) {
		return World.hash01(seed, i, salt);
	}

	/* along-front taper: 0 at both ends, 1 at the middle */
	function taper(u) {
		return 4 * u * (1 - u);
	}

	/* The point at u (0..1 along the front) bent along the wind by a smooth
	 * seeded curve, plus `across` world units downwind, into pointX/Y. The
	 * segments and the accents share it, so accents stay attached as it
	 * evolves. */
	function frontPoint(scene, seed, u, z, across) {
		const size = Math.min(scene.world.width, scene.world.height);
		const phase = TAU * random(seed, 0, 21);
		const bend = 0.06 + 0.07 * random(seed, 0, 22);
		const off = size * (bend * Math.sin(TAU * u + phase + z * 0.7) +
			0.025 * Math.sin(2 * TAU * u - phase - z * 0.9)) + across;
		const along = (u - 0.5) * scene.frontLength;
		scene.pointX = scene.frontX - scene.windY * along + scene.windX * off;
		scene.pointY = scene.frontY + scene.windX * along + scene.windY * off;
	}

	function prepareBelt(scene, seed, z) {
		const size = Math.min(scene.world.width, scene.world.height);
		scene.beltWidth = size * (0.035 + 0.01 * random(seed, 0, 24));
		scene.beltPeak = 0.23 + 0.04 * random(seed, 0, 25);
		frontPoint(scene, seed, 0, z, 0);
		let x = scene.pointX;
		let y = scene.pointY;
		for (let i = 0; i < BELT_SEGMENTS; i++) {
			frontPoint(scene, seed, (i + 1) / BELT_SEGMENTS, z, 0);
			const nextX = scene.pointX, nextY = scene.pointY;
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

	/* the front's value: the strongest tapered segment profile (the front
	 * thins and fades toward its ends) */
	function beltAt(scene, x, y) {
		let best = 0;
		for (let i = 0; i < BELT_SEGMENTS; i++) {
			const dx = delta(x - scene.beltX[i], scene.spanX, true);
			const dy = delta(y - scene.beltY[i], scene.spanY, true);
			const vx = scene.beltDX[i], vy = scene.beltDY[i];
			if (Math.abs(dx) > Math.abs(vx) * 0.5 + scene.beltWidth ||
				Math.abs(dy) > Math.abs(vy) * 0.5 + scene.beltWidth) continue;
			const u = Math.max(-0.5, Math.min(0.5, (dx * vx + dy * vy) * scene.beltInvLength2[i]));
			const ex = dx - u * vx, ey = dy - u * vy;
			const k = taper((i + 0.5 + u) / BELT_SEGMENTS);
			const width = scene.beltWidth * (0.4 + 0.6 * k);
			const falloff = 1 - (ex * ex + ey * ey) / (width * width);
			if (falloff <= 0) continue;
			const v = scene.beltPeak * k * falloff * falloff;
			if (v > best) best = v;
		}
		return best;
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
		const wind = windAt(scene.wind, t);
		const shiftX = drift ? (DRIFT_SPEED * size * wind.x) % spanX : 0;
		const shiftY = drift ? (DRIFT_SPEED * size * wind.y) % spanY : 0;
		scene.spanX = spanX;
		scene.spanY = spanY;
		/* the front lies across the wind and rides it like the clouds */
		scene.windX = Math.cos(wind.angle);
		scene.windY = Math.sin(wind.angle);
		scene.frontLength = FRONT_LENGTH * size;
		scene.frontX = random(seed, 0, 26) * world.width + shiftX;
		scene.frontY = random(seed, 0, 27) * world.height + shiftY;
		prepareBelt(scene, seed, z);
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
				frontPoint(scene, seed, u, z, size * 0.045 * (random(seed, i, 5) - 0.5));
				/* already carried by the wind with the front centre */
				x = scene.pointX - shiftX;
				y = scene.pointY - shiftY;
				r = size * (0.05 + 0.03 * random(seed, i, 6));
				/* Low-value accents thicken the continuous front locally. */
				peak = (0.16 + 0.26 * random(seed, i, 7)) * taper(u);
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
		WIND_LEG, createWind, windAt, createField, prepareField, sampleField };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.OrbitWeather = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
