/* Debris wear field — the shared scenario both engines read, and the laws
 * `game_debris.js` runs in a career. Planets with orbital ports; source
 * planets (a level > 0) fill a noisy ring of debris up to cap · level; the
 * planet's gravity holds it against the space wind, gusts strip clumps where
 * the hold fades, and every planet (core and port) clears debris around it.
 * Every law is a function of position and simulation time, so the shapes
 * engine (blobs) and the WebGL engine (grid) differ only in how they carry
 * debris. The GLSL in drafts/prototype/debris-wear-gl.js mirrors
 * noise3/flowAt/sourceAt/clearAt line for line: change both together.
 * `create(params)` draws the prototype's own layout; `create(params, map)`
 * takes a caller's geometry (the game supplies the run's planets; a
 * periodic map wraps every distance, the gust pattern and the grid). The
 * wind is OrbitWeather's shared space wind for the seed. */
(function (root) {
	'use strict';

	const isNode = typeof module !== 'undefined' && module.exports;
	const World = isNode ? require('./orbit_world.js') : root.OrbitWorld;
	const Weather = isNode ? require('./orbit_weather.js') : root.OrbitWeather;

	const WORLD_W = 1600;
	const WORLD_H = 1000;
	const MAX_PLANETS = 12;
	const DT = 1;	// simulation seconds per step, both engines
	const TAU = Math.PI * 2;
	const SALT_LAYOUT = 0xdeb21;
	const SALT_GUST = 0x6a5;
	const SALT_PULSE = 0x9b1;

	/* Profiles in units of a planet's halo radius H (its gravity field). */
	const RING_U = 0.62;	// source debris ring centre
	const RING_W = 0.2;	// ring half width
	const HOLD_IN = 0.85;	// full hold over the whole source ring, fading to 1 (× holdR)
	const SWIRL_IN = 0.25;	// swirl ramps up from the centre to here
	const CORE_CLEAR_U = 0.5;	// planet clearing radius (× clearR)
	const PORT_U = 0.4;	// port orbit radius
	const PORT_CLEAR_R = 22;	// world px around the port

	/* name: [default, min, max, step, what]. `layout` keys rebuild the map. */
	const PARAMS = {
		seed: [42, 0, 9999, 1, 'map seed', 'layout'],
		planets: [7, 3, MAX_PLANETS, 1, 'planets with ports', 'layout'],
		sources: [2, 1, 4, 1, 'debris source planets', 'layout'],
		wind: [3, 0, 12, 0.1, 'space wind px/s'],
		gust: [1, 0, 1.5, 0.05, 'gust contrast'],
		gustScale: [150, 40, 400, 5, 'gust patch px'],
		gustLife: [90, 10, 400, 5, 'gust life s'],
		hold: [1.6, 0, 3, 0.05, 'gravity hold (gust)'],
		holdR: [1, 0.5, 1.6, 0.05, 'hold radius ×H'],
		swirl: [3, 0, 10, 0.1, 'orbit swirl px/s'],
		produce: [0.02, 0, 0.1, 0.001, 'source fill /s'],
		blobR: [0.22, 0.1, 0.6, 0.01, 'new blob radius ×H (shapes)'],
		spawnU: [0.62, 0.1, 0.9, 0.01, 'new blob ring ×H (shapes)'],
		pulse: [1, 0, 2, 0.05, 'source clumping'],
		cap: [1, 0.2, 2, 0.05, 'source density cap'],
		clear: [0.03, 0, 0.2, 0.002, 'planet clearing /s'],
		clearR: [1, 0.3, 2, 0.05, 'clear radius ×'],
		portClear: [3, 0, 10, 0.1, 'port clearing ×'],
		spread: [0.8, 0, 6, 0.1, 'diffusion px²/s'],
		decay: [0.001, 0, 0.02, 0.0005, 'natural thinning /s'],
		gain: [1, 0.2, 4, 0.05, 'view gain']
	};

	function defaults() {
		const p = {};
		for (const key in PARAMS) p[key] = PARAMS[key][0];
		return p;
	}

	/* ── the career's profile: game_debris.js builds every run with it and the
	 * motion prototype's demo rebels use it, so both show the same debris ── */

	/* well radius from the gravity: heavy planets grow the bigger belts */
	const WELL_BASE = 56;
	const WELL_PER_G = 9;
	const WELL_MIN = 46;
	const WELL_MAX = 110;
	/* The halo (hold, swirl) spans GAME_HALO wells; new blobs are
	 * GAME_BLOB_R halos in radius and spawn on a ring at GAME_SPAWN_U halos —
	 * inside their own reach, so each cloud envelops its planet and reads at
	 * the natural clouds' scale (~180 px across instead of ~40 px rings). A
	 * wider halo or a farther ring put the debris between planets, off its
	 * source. The core clears only its own well (CORE_CLEAR_U of it). */
	const GAME_HALO = 1.8;
	const GAME_SPAWN_U = 0.35;
	const GAME_BLOB_R = 0.42;
	/* Hold grip by the well: light planets lose clumps to ordinary gusts,
	 * heavy ones only to strong patches (hold · grip vs gust 0–2.8, mean 1).
	 * The wind and its gust patches are scaled up with the clouds (the
	 * prototype's 3 px/s and 150 px read slow against 50–80 px blobs). */
	const GRIP_PER_G = 1 / 4;
	const GRIP_MIN = 0.25;
	const GRIP_MAX = 1.1;
	const GAME_WIND = 5;
	const GAME_GUST_SCALE = 220;
	/* one density cell per GAME_GRID_CELL world px. New blobs are >= 35 px
	 * in radius, so 16 px cells read them smoothly at a quarter of the 8 px
	 * splat cost (per-cell rim lookups dominate). */
	const GAME_GRID_CELL = 16;

	/* ports clear at 0: port exposure is deferred (0.8.8 slice D), only ship
	 * wear reads the field */
	function gameParams(seed) {
		const p = defaults();
		p.seed = seed >>> 0;
		p.portClear = 0;
		p.blobR = GAME_BLOB_R;
		p.wind = GAME_WIND;
		p.gustScale = GAME_GUST_SCALE;
		p.spawnU = GAME_SPAWN_U;
		return p;
	}

	function createGameMap(count, width, height, periodic) {
		return {
			x: new Float64Array(count), y: new Float64Array(count),
			H: new Float64Array(count), spin: new Float64Array(count),
			clearC: new Float64Array(count), grip: new Float64Array(count),
			count: count, width: width, height: height, periodic: !!periodic
		};
	}

	/* planet i of a game map at scene (x, y) with gravity g */
	function setGamePlanet(map, i, x, y, g, spin) {
		const w = WELL_BASE + WELL_PER_G * g;
		const well = w < WELL_MIN ? WELL_MIN : w > WELL_MAX ? WELL_MAX : w;
		const hold = GRIP_PER_G * g;
		map.x[i] = x;
		map.y[i] = y;
		map.H[i] = GAME_HALO * well;
		map.clearC[i] = CORE_CLEAR_U * well;
		map.grip[i] = hold < GRIP_MIN ? GRIP_MIN : hold > GRIP_MAX ? GRIP_MAX : hold;
		map.spin[i] = spin;
	}

	/* `params` is owned by the caller and read live (sliders mutate it);
	 * layout keys take effect on create/layout only. `map` supplies the
	 * caller's planets ({x, y, H, spin, count, width, height}); level and
	 * source start at 0 and the caller raises them (see game_debris.js). */
	function create(params, map) {
		const p = params || defaults();
		const count = map ? map.count : Math.min(MAX_PLANETS, p.planets);
		const scene = {
			p: p,
			width: map ? map.width : WORLD_W, height: map ? map.height : WORLD_H, count: count,
			periodic: !!(map && map.periodic), wind: Weather.createWind(p.seed),
			/* gust lattice cells per period on a torus (0 = unwrapped) */
			gustCellsX: 0, gustCellsY: 0,
			x: new Float64Array(count), y: new Float64Array(count),
			H: new Float64Array(count), spin: new Float64Array(count),
			clearC: new Float64Array(count), grip: new Float64Array(count),
			level: new Float64Array(count), source: new Uint8Array(count),
			ringArea: new Float64Array(count),
			portPhase: new Float64Array(count), portOmega: new Float64Array(count),
			portX: new Float64Array(count), portY: new Float64Array(count),
			seedGust: (p.seed ^ SALT_GUST) >>> 0, seedPulse: (p.seed ^ SALT_PULSE) >>> 0,
			t: 0, windX: 0, windY: 0, gustX: 0, gustY: 0
		};
		if (map) applyMap(scene, map);
		else layout(scene);
		prepare(scene, 0);
		return scene;
	}

	/* Caller-supplied geometry: positions, halo radii, core clearing radii,
	 * hold grip and spin; the ring area follows H and the source levels are
	 * the caller's to set. The game's halo outgrows the planet (a wide
	 * debris cloud), so its core clearing radius is supplied apart from H,
	 * and light planets hold their debris less (grip < 1) than heavy ones. */
	function applyMap(scene, map) {
		const n = scene.count;
		scene.x.set(map.x.subarray(0, n));
		scene.y.set(map.y.subarray(0, n));
		scene.H.set(map.H.subarray(0, n));
		scene.clearC.set(map.clearC.subarray(0, n));
		scene.grip.set(map.grip.subarray(0, n));
		scene.spin.set(map.spin.subarray(0, n));
		for (let i = 0; i < n; i++) scene.ringArea[i] = scene.H[i] * scene.H[i] * ringIntegral();
	}

	/* Sources draw bigger halos so their ring is worth watching. */
	function layout(scene) {
		const p = scene.p;
		const rand = World.seedRandom((p.seed ^ SALT_LAYOUT) >>> 0);
		const margin = 110;
		for (let i = 0; i < scene.count; i++) {
			const source = i < p.sources;
			const H = source ? 85 + 35 * rand() : 50 + 45 * rand();
			let bestX = 0, bestY = 0, bestRoom = -Infinity;
			for (let k = 0; k < 200 && bestRoom < 0; k++) {
				const x = margin + rand() * (WORLD_W - 2 * margin);
				const y = margin + rand() * (WORLD_H - 2 * margin);
				const room = roomAt(scene, i, x, y, H);
				if (room > bestRoom) { bestRoom = room; bestX = x; bestY = y; }
			}
			scene.x[i] = bestX;
			scene.y[i] = bestY;
			scene.H[i] = H;
			scene.clearC[i] = CORE_CLEAR_U * H;
			scene.grip[i] = 1;
			scene.spin[i] = rand() < 0.5 ? -1 : 1;
			scene.source[i] = source ? 1 : 0;
			scene.level[i] = source ? 1 : 0;
			scene.portPhase[i] = TAU * rand();
			scene.portOmega[i] = scene.spin[i] * TAU / (240 + 240 * rand());
			scene.ringArea[i] = H * H * ringIntegral();
		}
	}

	/* Free distance to the nearest placed halo; >= 0 means no overlap. */
	function roomAt(scene, n, x, y, H) {
		let room = Infinity;
		for (let j = 0; j < n; j++) {
			const gap = Math.hypot(x - scene.x[j], y - scene.y[j]) - (H + scene.H[j]) * 1.15 - 40;
			room = Math.min(room, gap);
		}
		return room;
	}

	/* ∫ ring(u) dA for H = 1: the source area that the blob engine's budget uses. */
	function ringIntegral() {
		let sum = 0;
		const steps = 400, du = 2 * RING_W / steps;
		for (let k = 0; k < steps; k++) {
			const u = RING_U - RING_W + (k + 0.5) * du;
			sum += ring(u) * TAU * u * du;
		}
		return sum;
	}

	function ring(u) {
		const w = (u - RING_U) / RING_W;
		return w > -1 && w < 1 ? (1 - w * w) * (1 - w * w) : 0;
	}

	/* minimum-image offset on a torus; plain offset otherwise */
	function delta(d, size, periodic) {
		return periodic ? d - size * Math.round(d / size) : d;
	}

	function wrap(v, size) {
		return v - size * Math.floor(v / size);
	}

	function smoothstep(a, b, x) {
		const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
		return t * t * (3 - 2 * t);
	}

	/* Per-step state: the shared wind, the frozen-turbulence frame the gust
	 * pattern rides in (the path the wind has blown, so gusts travel with
	 * it) and ports. A torus fits a whole number of gust cells per period. */
	function prepare(scene, t) {
		const p = scene.p;
		if (scene.wind.seed !== p.seed >>> 0) scene.wind = Weather.createWind(p.seed);
		const wind = Weather.windAt(scene.wind, t);
		scene.t = t;
		scene.windX = p.wind * Math.cos(wind.angle);
		scene.windY = p.wind * Math.sin(wind.angle);
		scene.gustX = p.wind * wind.x;
		scene.gustY = p.wind * wind.y;
		scene.gustCellsX = scene.periodic ? Math.max(1, Math.round(scene.width / p.gustScale)) : 0;
		scene.gustCellsY = scene.periodic ? Math.max(1, Math.round(scene.height / p.gustScale)) : 0;
		for (let i = 0; i < scene.count; i++) {
			const a = scene.portPhase[i] + scene.portOmega[i] * t;
			const r = PORT_U * scene.H[i];
			scene.portX[i] = scene.x[i] + r * Math.cos(a);
			scene.portY[i] = scene.y[i] + r * Math.sin(a);
		}
		return scene;
	}

	function fade(t) {
		return t * t * (3 - 2 * t);
	}

	function lattice(seed, x, y, z) {
		return World.hash01(World.hashBits(seed, z, 0x719), x, y);
	}

	function cellIndex(i, period) {
		return period ? i - period * Math.floor(i / period) : i;
	}

	/* Trilinear value noise in [0, 1]; the integer lattice hash is the same
	 * 32-bit avalanche as OrbitWorld, which GLSL reproduces with uint math.
	 * Optional lattice periods tile it on a torus (CPU only: the WebGL
	 * prototype is a bounded map). */
	function noise3(seed, x, y, z, periodX = 0, periodY = 0) {
		const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
		const u = fade(x - ix), v = fade(y - iy), w = fade(z - iz);
		const x0 = cellIndex(ix, periodX), x1 = cellIndex(ix + 1, periodX);
		const y0 = cellIndex(iy, periodY), y1 = cellIndex(iy + 1, periodY);
		const a0 = lattice(seed, x0, y0, iz), b0 = lattice(seed, x1, y0, iz);
		const c0 = lattice(seed, x0, y1, iz), d0 = lattice(seed, x1, y1, iz);
		const a1 = lattice(seed, x0, y0, iz + 1), b1 = lattice(seed, x1, y0, iz + 1);
		const c1 = lattice(seed, x0, y1, iz + 1), d1 = lattice(seed, x1, y1, iz + 1);
		const z0 = (a0 + (b0 - a0) * u) * (1 - v) + (c0 + (d0 - c0) * u) * v;
		const z1 = (a1 + (b1 - a1) * u) * (1 - v) + (c1 + (d1 - c1) * u) * v;
		return z0 + (z1 - z0) * w;
	}

	function gustAt(scene, x, y) {
		const p = scene.p, cx = scene.gustCellsX, cy = scene.gustCellsY;
		const sx = cx ? scene.width / cx : p.gustScale, sy = cy ? scene.height / cy : p.gustScale;
		const n = noise3(scene.seedGust, (x - scene.gustX) / sx,
			(y - scene.gustY) / sy, scene.t / p.gustLife, cx, cy);
		return Math.max(0, 1 + p.gust * (2 * n - 1) * 1.8);
	}

	/* Debris velocity (px/s) into out[0..1]. Gravity is a threshold, not a
	 * damping: debris moves with the wind only by the part of the gust that
	 * exceeds the hold (hold = gust needed at full hold, summed over halos).
	 * Continuous damping leaked a steady plume; the threshold releases clumps
	 * while a strong gust patch passes. Plus an orbital swirl inside each halo.
	 * Each halo's hold is scaled by its grip (1 in the prototype layout, which
	 * the GLSL assumes; the game grades it by the planet's well). */
	function flowAt(scene, x, y, out) {
		const p = scene.p;
		let resist = 0, sx = 0, sy = 0;
		for (let i = 0; i < scene.count; i++) {
			const dx = delta(x - scene.x[i], scene.width, scene.periodic);
			const dy = delta(y - scene.y[i], scene.height, scene.periodic);
			const R = scene.H[i] * p.holdR;
			const d2 = dx * dx + dy * dy;
			if (d2 >= R * R) continue;
			const d = Math.sqrt(d2) + 1e-6;
			const u = d / R;
			const g = 1 - smoothstep(HOLD_IN, 1, u);
			resist += g * scene.grip[i];
			const s = p.swirl * g * Math.min(1, u / SWIRL_IN) * scene.spin[i] / d;
			sx -= dy * s;
			sy += dx * s;
		}
		const gust = Math.max(0, gustAt(scene, x, y) - p.hold * resist);
		out[0] = scene.windX * gust + sx;
		out[1] = scene.windY * gust + sy;
		return out;
	}

	/* Clumpy production around a source ring, sampled on the unit circle so
	 * the pulse noise loops seamlessly around the ring. */
	function pulseAt(scene, i, cx, cy) {
		const n = noise3(scene.seedPulse, cx * 1.6 + i * 17, cy * 1.6, scene.t / 40);
		return Math.max(0, 1 + scene.p.pulse * (2 * n - 1) * 1.5);
	}

	/* Local fill target in units of cap: the ring profile × moving pulse noise.
	 * Production relaxes toward it, dρ/dt = produce · max(0, cap · target − ρ),
	 * so a saturated ring stays clumpy instead of a flat band at cap.
	 * The level scales the target (1 for the prototype's sources), so a
	 * fading rebellion thins its ring. */
	function sourceAt(scene, x, y) {
		let sum = 0;
		for (let i = 0; i < scene.count; i++) {
			if (!scene.source[i]) continue;
			const dx = delta(x - scene.x[i], scene.width, scene.periodic);
			const dy = delta(y - scene.y[i], scene.height, scene.periodic);
			const d = Math.sqrt(dx * dx + dy * dy) + 1e-6;
			const r = ring(d / scene.H[i]);
			if (r > 0) sum += scene.level[i] * r * pulseAt(scene, i, dx / d, dy / d);
		}
		return sum;
	}

	/* Clearing rate of planet i alone (1/s): core + its port. The prototype
	 * layout's core radius is CORE_CLEAR_U · H, which the GLSL assumes. */
	function planetClearAt(scene, i, x, y) {
		const p = scene.p;
		let k = 0;
		const C = scene.clearC[i] * p.clearR;
		const dx = delta(x - scene.x[i], scene.width, scene.periodic);
		const dy = delta(y - scene.y[i], scene.height, scene.periodic);
		const c2 = (dx * dx + dy * dy) / (C * C);
		if (c2 < 1) k += p.clear * (1 - c2) * (1 - c2);
		const px = delta(x - scene.portX[i], scene.width, scene.periodic);
		const py = delta(y - scene.portY[i], scene.height, scene.periodic);
		const p2 = (px * px + py * py) / (PORT_CLEAR_R * PORT_CLEAR_R);
		if (p2 < 1) k += p.clear * p.portClear * (1 - p2) * (1 - p2);
		return k;
	}

	/* Total loss rate (1/s): natural thinning plus every planet and port. */
	function clearAt(scene, x, y) {
		let k = scene.p.decay;
		for (let i = 0; i < scene.count; i++) k += planetClearAt(scene, i, x, y);
		return k;
	}

	/* ── metrics: one definition for both engines, read on a cell-centred grid ── */

	function createMetrics() {
		return {
			t: 0, mass: 0, max: 0, produceRate: 0, clearRate: 0,
			cover: new Float64Array(Weather.CONTOURS.length),
			halo: new Float64Array(MAX_PLANETS), port: new Float64Array(MAX_PLANETS),
			planetClear: new Float64Array(MAX_PLANETS)
		};
	}

	/* Cell-centred bilinear read; outside a bounded map is empty space, a
	 * torus wraps. */
	function gridAt(scene, grid, gw, gh, x, y) {
		const fx = x / scene.width * gw - 0.5, fy = y / scene.height * gh - 0.5;
		const ix = Math.floor(fx), iy = Math.floor(fy);
		const u = fx - ix, v = fy - iy;
		const w = scene.periodic;
		return (cell(grid, gw, gh, ix, iy, w) * (1 - u) + cell(grid, gw, gh, ix + 1, iy, w) * u) * (1 - v) +
			(cell(grid, gw, gh, ix, iy + 1, w) * (1 - u) + cell(grid, gw, gh, ix + 1, iy + 1, w) * u) * v;
	}

	function cell(grid, gw, gh, i, j, periodic) {
		if (periodic) return grid[cellIndex(j, gh) * gw + cellIndex(i, gw)];
		return i < 0 || j < 0 || i >= gw || j >= gh ? 0 : grid[j * gw + i];
	}

	/* mass = Σρ·dA (world px²); cover = share of the map at or above each contour
	 * after view gain; halo = mass within H; port = ρ at the port (its wear);
	 * produceRate / planetClear are instantaneous mass rates of the shared laws. */
	function measure(scene, grid, gw, gh, m) {
		const p = scene.p;
		const levels = Weather.CONTOURS;
		const cw = scene.width / gw, ch = scene.height / gh, area = cw * ch;
		m.t = scene.t;
		m.mass = m.max = m.produceRate = m.clearRate = 0;
		m.cover.fill(0);
		m.halo.fill(0);
		m.planetClear.fill(0);
		for (let j = 0; j < gh; j++) {
			const y = (j + 0.5) * ch;
			for (let i = 0; i < gw; i++) {
				const x = (i + 0.5) * cw;
				const rho = grid[j * gw + i];
				const view = rho * p.gain;
				m.mass += rho * area;
				if (rho > m.max) m.max = rho;
				for (let k = 0; k < levels.length && view >= levels[k]; k++) m.cover[k]++;
				m.produceRate += p.produce * Math.max(0, p.cap * sourceAt(scene, x, y) - rho) * area;
				if (rho <= 0) continue;
				for (let n = 0; n < scene.count; n++) {
					const dx = delta(x - scene.x[n], scene.width, scene.periodic);
					const dy = delta(y - scene.y[n], scene.height, scene.periodic);
					if (dx * dx + dy * dy < scene.H[n] * scene.H[n]) m.halo[n] += rho * area;
					m.planetClear[n] += planetClearAt(scene, n, x, y) * rho * area;
				}
			}
		}
		m.clearRate = p.decay * m.mass;
		for (let n = 0; n < scene.count; n++) m.clearRate += m.planetClear[n];
		for (let k = 0; k < levels.length; k++) m.cover[k] /= gw * gh;
		for (let n = 0; n < scene.count; n++) m.port[n] = gridAt(scene, grid, gw, gh, scene.portX[n], scene.portY[n]);
		return m;
	}

	const api = {
		WORLD_W, WORLD_H, MAX_PLANETS, DT, PARAMS, SALT_GUST, SALT_PULSE,
		RING_U, RING_W, HOLD_IN, SWIRL_IN, CORE_CLEAR_U, PORT_U, PORT_CLEAR_R,
		CONTOURS: Weather.CONTOURS, FILL: Weather.FILL[Weather.WEAR], LINES: Weather.LINES[Weather.WEAR],
		GAME_GRID_CELL, gameParams, createGameMap, setGamePlanet,
		defaults, create, layout, prepare, delta, wrap, noise3, gustAt, flowAt, pulseAt, sourceAt,
		planetClearAt, clearAt, ring, createMetrics, measure, gridAt
	};
	if (isNode) module.exports = api;
	else root.OrbitDebris = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
