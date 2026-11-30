/*
 * Debris wear field (0.8.8 slice D): the run's source levels — the seeded
 * natural draw and the rebellion spike/decay — the shared shapes engine
 * stepped on the world clock, and the density grid every wear read and
 * forecast samples. The pool and levels are saved with a run: seed and time
 * alone do not rebuild them, and the restore is deliberately soft (positions
 * and values rounded, slot order re-packed) — the field is allowed to be
 * somewhat random after a load.
 * not here: the wear law (gain, caps) → game_ship.js; the overlay →
 * gui_weather.js; forecasts price it through game_ship's debrisWear*.
 *
 * Part of GravityGame (load order: PARTS in gravity_game.js).
 */
(typeof module !== 'undefined' && module.exports
	? attach => { module.exports = attach; }
	: attach => globalThis.GravityGame.part('game_debris.js', attach)
)(function (GravityGame, inner) {
	'use strict';
	const { GravitySim, OrbitWorld, PlanetGravity, OrbitDebris, OrbitDebrisShapes,
		WEAR_DEBRIS_GAIN, WEAR_DEBRIS_RHO_CAP } = inner;

	/* Natural levels: a share of the world's planets carry a permanent ring
	 * at NATURAL_MIN..MAX of the rebellion peak — heavy wells often (they
	 * gather rubble), light ones rarely — while the Capital, the A.R.F. and
	 * every company's starting HQ stay clean. */
	const SALT_CHANCE = 0xde4;
	const SALT_LEVEL = 0xde5;
	const SALT_SPIN = 0xde6;
	const CHANCE_HEAVY = 0.30;
	const CHANCE_LIGHT = 0.05;
	const NATURAL_MIN = 0.2;
	const NATURAL_MAX = 0.5;
	/* the card's heavy line (gravity_field.js): g >= 2 reads heavy */
	const HEAVY_G = 2;
	/* rebellion: peak at seizure, easing to the med-high plateau, then a slow
	 * (>= 1000 s) fall back to the natural level once the planet is normal */
	const REBEL_BIG = 1;
	const REBEL_MED = 0.65;
	const REBEL_SETTLE_SEC = 300;
	const DECAY_SEC = 1200;
	/* well radius from the gravity: heavy planets grow the bigger belts */
	const H_BASE = 56;
	const H_PER_G = 9;
	const H_MIN = 46;
	const H_MAX = 110;
	/* The debris halo (hold, swirl) spans HALO_SCALE wells; new blobs are
	 * BLOB_R halos in radius and spawn on a ring at SPAWN_U halos — inside their
	 * own reach, so each cloud envelops its planet and reads at the natural
	 * clouds' scale (~180 px across instead of ~40 px rings). A wider halo
	 * or a farther ring put the debris between planets, off its source. The
	 * core clears only its own well (CORE_CLEAR_U of it). */
	const HALO_SCALE = 1.8;
	const SPAWN_U = 0.35;
	const BLOB_R = 0.42;
	/* Hold grip by the well: light planets lose clumps to ordinary gusts,
	 * heavy ones only to strong patches (hold · grip vs gust 0–2.8, mean 1).
	 * The wind and its gust patches are scaled up with the clouds (the
	 * prototype's 3 px/s and 150 px read slow against 50–80 px blobs). */
	const GRIP_PER_G = 1 / 4;
	const GRIP_MIN = 0.25;
	const GRIP_MAX = 1.1;
	const WIND = 5;
	const GUST_SCALE = 220;
	/* saved-pool layout version: 2 = flight-area scene coordinates and the
	 * scaled halo above; a pool of another format restarts the field */
	const DEBRIS_FORMAT = 2;
	/* one density cell per GRID_CELL world px; the pool splats into it lazily.
	 * New blobs are >= 35 px in radius, so 16 px cells read them smoothly at
	 * a quarter of the 8 px splat cost (per-cell rim lookups dominate). */
	const GRID_CELL = 16;

	function debrisParams(seed) {
		const p = OrbitDebris.defaults();
		p.seed = seed >>> 0;
		/* port exposure is deferred (0.8.8 slice D): only ship wear reads
		 * this field, so the ports do not clear debris around themselves */
		p.portClear = 0;
		p.blobR = BLOB_R;
		p.wind = WIND;
		p.gustScale = GUST_SCALE;
		p.spawnU = SPAWN_U;
		return p;
	}

	function hRadius(g) {
		const h = H_BASE + H_PER_G * g;
		return h < H_MIN ? H_MIN : h > H_MAX ? H_MAX : h;
	}

	function planetInPlay(market, p) {
		if (market.planetMask) return market.planetMask[p] === 1;
		return p < (market.planetCount || OrbitWorld.CLASSIC_PLANETS);
	}

	function wellAt(market, seed, p) {
		return market.heavy[p] === 1
			? PlanetGravity.emptyGravity(seed, p) : PlanetGravity.gravity(seed, p);
	}

	/* the one seeded natural draw:0 unless the roll passes the planet's
	 * chance, then a level in NATURAL_MIN..MAX of the rebellion peak */
	function naturalLevel(market, seed, p, hq, g) {
		if (p === market.capitalPlanet || p === market.arfPlanet || hq[p]) return 0;
		const chance = g >= HEAVY_G ? CHANCE_HEAVY : CHANCE_LIGHT;
		if (OrbitWorld.hash01(seed, p, SALT_CHANCE) >= chance) return 0;
		return NATURAL_MIN + (NATURAL_MAX - NATURAL_MIN) * OrbitWorld.hash01(seed, p, SALT_LEVEL);
	}

	/* Build the run's field once the world is bound (galaxy + universe + a
	 * trade sim): in-play planets as halos, an empty blob pool standing at
	 * `fromSecond`, and every planet's starting level. The page builds at
	 * game second 0 and lets advanceDebris step history; a load without a
	 * saved pool builds at the current second instead (soft restore). */
	function ensureDebris(market, trade, fromSecond) {
		if (market.debris) return market.debris;
		if (!market.galaxy || !market.planetMask || !trade) return null;
		const seed = market.politicsSeed;
		const planets = [];
		for (let p = 0; p < OrbitWorld.PLANETS; p++) if (planetInPlay(market, p)) planets.push(p);
		const count = planets.length;
		if (count === 0) return null;
		const x = new Float64Array(count), y = new Float64Array(count);
		const H = new Float64Array(count), spin = new Float64Array(count);
		const clearC = new Float64Array(count), grip = new Float64Array(count);
		/* the grid spans the flight area (one period on a torus, pad 0):
		 * scene coordinates = world + pad */
		const ox = trade.areaPadX(), oy = trade.areaPadY();
		const hq = new Uint8Array(OrbitWorld.PLANETS);
		const actors = market.galaxy.actors;
		for (let i = 0; i < actors.length; i++) {
			if (actors[i].hq >= 0) hq[actors[i].hq] = 1;
		}
		const g = new Float64Array(count);
		for (let i = 0; i < count; i++) {
			const p = planets[i];
			g[i] = wellAt(market, seed, p);
			x[i] = trade.planetX[p] + ox;
			y[i] = trade.planetY[p] + oy;
			const well = hRadius(g[i]);
			H[i] = HALO_SCALE * well;
			clearC[i] = OrbitDebris.CORE_CLEAR_U * well;
			const hold = GRIP_PER_G * g[i];
			grip[i] = hold < GRIP_MIN ? GRIP_MIN : hold > GRIP_MAX ? GRIP_MAX : hold;
			spin[i] = OrbitWorld.hash01(seed, p, SALT_SPIN) < 0.5 ? -1 : 1;
		}
		const scene = OrbitDebris.create(debrisParams(seed), {
			x: x, y: y, H: H, clearC: clearC, grip: grip, spin: spin, count: count,
			width: trade.areaW(), height: trade.areaH(), periodic: trade.periodic
		});
		const engine = OrbitDebrisShapes.create(scene,
			Math.ceil(scene.width / GRID_CELL), Math.ceil(scene.height / GRID_CELL));
		engine.t = fromSecond;
		const natural = new Float64Array(count), level = new Float64Array(count);
		const timer = new Float64Array(count), decayFrom = new Float64Array(count);
		const prevRebel = new Uint8Array(count);
		for (let i = 0; i < count; i++) {
			const p = planets[i];
			natural[i] = naturalLevel(market, seed, p, hq, g[i]);
			const rebel = market.rebel[p] === 1 ? 1 : 0;
			prevRebel[i] = rebel;
			/* a mid-run build meets a live rebellion already settled at the
			 * plateau; at game start nothing has happened yet */
			level[i] = rebel ? REBEL_MED : natural[i];
			timer[i] = rebel ? REBEL_SETTLE_SEC : 0;
			decayFrom[i] = level[i];
			scene.level[i] = level[i];
			scene.source[i] = level[i] > 0 ? 1 : 0;
		}
		market.debris = {
			scene: scene, engine: engine, ox: ox, oy: oy, planet: Int32Array.from(planets),
			natural: natural, level: level, timer: timer, decayFrom: decayFrom,
			prevRebel: prevRebel, pgrid: new Float32Array(engine.grid.length),
			gridT: -1, pgridT: -1
		};
		return market.debris;
	}

	/* one game second: the source levels follow the rebellion clocks, then
	 * the pool produces, rides, spreads and clears (OrbitDebrisShapes.step) */
	function stepField(field, market) {
		const count = field.scene.count;
		for (let i = 0; i < count; i++) {
			const p = field.planet[i];
			const rebel = market.rebel[p] === 1 ? 1 : 0;
			if (rebel !== field.prevRebel[i]) {
				if (rebel) { field.level[i] = REBEL_BIG; field.timer[i] = 0; }
				else { field.decayFrom[i] = field.level[i]; field.timer[i] = 0; }
				field.prevRebel[i] = rebel;
			}
			if (rebel) {
				field.timer[i] += 1;
				const k = field.timer[i] >= REBEL_SETTLE_SEC ? 0 : 1 - field.timer[i] / REBEL_SETTLE_SEC;
				field.level[i] = REBEL_MED + (REBEL_BIG - REBEL_MED) * k;
			} else if (field.level[i] > field.natural[i]) {
				field.timer[i] += 1;
				const k = field.timer[i] >= DECAY_SEC ? 0 : 1 - field.timer[i] / DECAY_SEC;
				const next = field.natural[i] + (field.decayFrom[i] - field.natural[i]) * k;
				field.level[i] = next <= field.natural[i] ? field.natural[i] : next;
			}
			field.scene.level[i] = field.level[i];
			field.scene.source[i] = field.level[i] > 0 ? 1 : 0;
		}
		/* the view blend keeps the grid one step back when it was current;
		 * a stale grid stays stale and ensureGrid re-splats on the next read */
		if (field.gridT === field.engine.t) {
			field.pgrid.set(field.engine.grid);
			field.pgridT = field.gridT;
		}
		OrbitDebrisShapes.step(field.engine);
	}

	/* one shared world clock step (GravityBot.stepCareer and the page's two
	 * step paths): field time is game seconds, so 120 clock steps = one
	 * debris step no matter how the calls batch */
	function advanceDebris(market, trade, runStep) {
		if (!market || market.debrisStep === runStep) return;
		if (!market.galaxy || !market.planetMask || !trade) return;
		market.debrisStep = runStep;
		const target = GravitySim.gameSeconds(runStep);
		const field = market.debris || ensureDebris(market, trade, 0);
		if (!field) return;
		while (field.engine.t + OrbitDebris.DT <= target + 1e-9) stepField(field, market);
	}

	/* the exact current density grid (splatted from the pool when stale) */
	function ensureGrid(field) {
		if (field.gridT !== field.engine.t) {
			OrbitDebrisShapes.splat(field.engine);
			field.gridT = field.engine.t;
		}
		return field.engine.grid;
	}

	/* the live wear multiplier at a world point: constant base + gain · density */
	function debrisWearAt(career, x, y) {
		const market = career && career.market;
		const field = market && market.debris;
		if (!field) return 1;
		const grid = ensureGrid(field);
		const rho = OrbitDebris.gridAt(field.scene, grid, field.engine.gw, field.engine.gh,
			x + field.ox, y + field.oy);
		return 1 + WEAR_DEBRIS_GAIN * (rho > WEAR_DEBRIS_RHO_CAP ? WEAR_DEBRIS_RHO_CAP : rho);
	}

	/* the frozen field's mean density along a predicted path — each point
	 * capped like the live law, so the mean is the path's mean wear factor:
	 * forecasts and the helper price the debris already in space; future
	 * rebellions are not predicted (an estimate, not a guarantee) */
	function debrisPathDensity(career, sim) {
		const market = career && career.market;
		const field = market && market.debris;
		if (!field || !sim || sim.predCount < 2) return 0;
		const grid = ensureGrid(field);
		const scene = field.scene, gw = field.engine.gw, gh = field.engine.gh;
		const ox = field.ox, oy = field.oy;
		let sum = 0;
		for (let k = 0; k < sim.predCount; k++) {
			const rho = OrbitDebris.gridAt(scene, grid, gw, gh, sim.predX[k] + ox, sim.predY[k] + oy);
			sum += rho > WEAR_DEBRIS_RHO_CAP ? WEAR_DEBRIS_RHO_CAP : rho;
		}
		return sum / sim.predCount;
	}

	/* the overlay read: the state one step back mixed toward the current by
	 * the fraction of the game second already accrued (the prototype's view
	 * blend); wear and forecasts always read the exact current grid */
	function debrisViewAt(field, x, y, frac) {
		const grid = ensureGrid(field);
		const scene = field.scene, gw = field.engine.gw, gh = field.engine.gh;
		const sx = x + field.ox, sy = y + field.oy;
		const cur = OrbitDebris.gridAt(scene, grid, gw, gh, sx, sy);
		if (field.pgridT !== field.engine.t - 1) return cur;
		const prev = OrbitDebris.gridAt(scene, field.pgrid, gw, gh, sx, sy);
		return prev + (cur - prev) * (frac > 0 ? frac < 1 ? frac : 1 : 0);
	}

	/* ── persistence: pool + levels ride the run record ──────────────────── */

	/* Full precision, blobs at their original slots: a restore continues the
	 * field bit-for-bit (the saved-map exact-state contract), while the
	 * layout is re-derived from the live world — the pool and the level
	 * clocks are the part seed and time alone cannot rebuild. */
	function captureDebris(market) {
		const field = market && market.debris;
		if (!field) return null;
		const engine = field.engine;
		const blobs = [];
		for (let b = 0; b < OrbitDebrisShapes.MAX_BLOBS; b++) {
			if (!engine.alive[b]) continue;
			blobs.push([b, engine.x[b], engine.y[b], engine.m[b], engine.r2[b], engine.age[b]]);
		}
		return {
			format: DEBRIS_FORMAT,
			t: engine.t, rand: engine.rand.getState(), steps: engine.steps,
			produced: engine.produced, cleared: engine.cleared,
			exported: engine.exported, dropped: engine.dropped,
			planet: Array.from(field.planet),
			budget: Array.from(engine.budget),
			natural: Array.from(field.natural), level: Array.from(field.level),
			timer: Array.from(field.timer), decayFrom: Array.from(field.decayFrom),
			prevRebel: Array.from(field.prevRebel),
			blobs: blobs
		};
	}

	function restoreDebris(market, data, trade, runStep) {
		market.debris = null;
		market.debrisStep = runStep;
		if (!trade || !market.galaxy || !market.planetMask) return;
		const second = Math.floor(GravitySim.gameSeconds(runStep) + 1e-9);
		/* rebuild the layout from the live world (same inputs → same floats),
		 * then overwrite every run-carried value with the record */
		const field = ensureDebris(market, trade, second);
		/* a pool saved in another layout (coordinates, halo scale) would sit
		 * off its planets: start a fresh field instead, like a run saved
		 * without one */
		if (!field || !data || data.format !== DEBRIS_FORMAT) return;
		const engine = field.engine, scene = field.scene;
		engine.t = data.t;
		engine.steps = data.steps || 0;
		engine.produced = data.produced || 0;
		engine.cleared = data.cleared || 0;
		engine.exported = data.exported || 0;
		engine.dropped = data.dropped || 0;
		if (data.rand !== undefined && engine.rand.setState) engine.rand.setState(data.rand >>> 0);
		for (let i = 0; i < engine.budget.length && i < data.budget.length; i++) {
			engine.budget[i] = data.budget[i];
		}
		for (let k = 0; k < data.blobs.length; k++) {
			const blob = data.blobs[k];
			const b = blob[0];
			if (b < 0 || b >= OrbitDebrisShapes.MAX_BLOBS) continue;
			engine.alive[b] = 1;
			engine.x[b] = blob[1]; engine.y[b] = blob[2];
			engine.m[b] = blob[3]; engine.r2[b] = blob[4]; engine.age[b] = blob[5];
		}
		const count = Math.min(scene.count, data.planet.length);
		for (let i = 0; i < count; i++) {
			field.planet[i] = data.planet[i];
			field.natural[i] = data.natural[i];
			field.level[i] = data.level[i];
			field.timer[i] = data.timer[i];
			field.decayFrom[i] = data.decayFrom[i];
			field.prevRebel[i] = data.prevRebel[i];
			scene.level[i] = field.level[i];
			scene.source[i] = field.level[i] > 0 ? 1 : 0;
		}
	}

	Object.assign(GravityGame, {
		advanceDebris, captureDebris, restoreDebris,
		debrisWearAt, debrisPathDensity, debrisViewAt
	});
	Object.assign(inner, { debrisWearAt });
});
