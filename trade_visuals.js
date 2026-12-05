/*
 * Visual-only background trade (0.8.9): the three-stage
 * port–planet~planet–port trip, cached bent/flock middle legs, exploratory
 * agents and the delayed discovery flash. Presentation only — it reads flight
 * facts and world geometry and never writes the economy, `sim.rand` or the
 * shared clock. Pools, caches and per-frame work are bounded (§4); the off and
 * lines modes allocate no pool and schedule no work.
 *
 * Timing follows §1: the authoritative span is `shipArrive - shipDepart`,
 * both port shuttles keep their deadline, a middle leg that finishes early
 * parks at the destination planet and a late one is compressed — never a
 * postponed arrival. Paths are built in minimum-image unwrapped coordinates
 * and wrapped only for drawing.
 */
(function (root) {
	'use strict';

	const OrbitWorld = typeof module !== 'undefined' && module.exports
		? require('./orbit_world.js')
		: root.OrbitWorld;

	const PLANETS = OrbitWorld.PLANETS;

	/* §4 ceilings: measure and lower if needed */
	const PATH_POINTS = 32;
	const TRAIL_CAP = 256;
	const AGENT_CAP = 64;
	const ROUTE_CACHE_CAP = 128;
	const STORAGE_CAP = 4 * 1024 * 1024;
	const FRAME_BUDGET_MS = 0.5;
	const FRAME_STEP_CAP = 128;
	const PATH_BATCH = 2;
	const JOB_CAP = 32;
	const REQUEST_CAP = 8;
	const FLASH_CAP = 4;
	const SUCCESS_VARIANTS = 2;
	const AGENTS_PER_PAIR = 3;
	const INFLUENCE_CAP = 6;

	/* path construction (§2) */
	const ANCHOR_GAP = 10;
	const SURFACE_CLEAR = 8;
	const BEND_FRAC = 0.16;
	const SOFT = 60;
	const MU = 400000;
	/* characteristic pull (px/s²) of g=1 at 150 px: below PULL_FLOOR·scale the
	 * line stays straight, between the two the bend grows in, above the
	 * reference it saturates at BEND_FRAC of the leg length */
	const PULL_REF = MU * 150 / Math.pow(150 * 150 + SOFT * SOFT, 1.5);
	const PULL_FLOOR = 0.3;
	/* characteristic potential step (MU·g/r, g=1 at 150 px) for the work-based
	 * speed profile; segment speeds clamp to √[SPEED_MIN2, SPEED_MAX2]·base */
	const PHI_REF = MU / 150;
	const SPEED_MIN2 = 0.16;
	const SPEED_MAX2 = 6.25;

	/* flock agents (§3): decorative continuous engines, not propulsion */
	const VIS_GRAV = 0.03;
	const GRAV_CONV = 4 * VIS_GRAV; /* game px/s² → visual px/trade-min² */
	const STEER_RATE = 1.4;
	const CRUISE_MIN = 24;
	const CRUISE_SPREAD = 16;
	const LAUNCH_SPREAD = 0.55;
	const LAUNCH_OFFSET = 24;
	const MAX_AGE = 70;
	const COLLIDE_CLEAR = 4;
	const AVOID_REACH = 16;
	const AVOID_ACCEL = 30;
	const CAPTURE_GAP = 18;
	const SAMPLE_PX = 6;
	const FADE_MS = 900;

	/* clocks: travel on the simulation clock, flashes on presentation time */
	const SPAWN_MIN = 3;
	const SPAWN_SPREAD = 6;
	const DT_CLAMP = 1;
	const FLASH_DELAY_MS = 1000;
	const FLASH_MS = 800;

	const KIND_BENT = 0;
	const KIND_FLOCK = 1;
	const KIND_LINE = 2;
	const TRIP_FRESH = 0;
	const TRIP_WAIT = 1;
	const TRIP_READY = 2;
	const TRIP_DEAD = 3;

	/* paced mode (the career's game clock): every ship slot runs a continuous
	 * decorative shuttle whose hop lasts the free-evac law's seconds — the
	 * background can never outrun the tow — while the economy underneath keeps
	 * its own rate. The visual clock is game seconds; agents read it in
	 * lab-equivalent trade minutes (the default rate's look). */
	const PACE_REST_FRAC = 0.05;
	const PACE_AGENT_SCALE = 0.125;
	let paceHop = 0;
	let paceRate = 1;

	const MODE_OFF = 'off';
	const MODE_LINES = 'lines';
	const MODE_BENT = 'bent';
	const MODE_FLOCK = 'flock';

	const clock = typeof performance !== 'undefined' && performance.now
		? () => performance.now()
		: () => Date.now();

	function minImage(d, span) {
		return d - span * Math.round(d / span);
	}

	function clamp(v, lo, hi) {
		return v < lo ? lo : v > hi ? hi : v;
	}

	function create() {
		let mode = MODE_LINES;
		let reducedMotion = typeof matchMedia === 'function' &&
			!!matchMedia('(prefers-reduced-motion: reduce)').matches;
		/* read-only facts the view supplies: the effective per-planet strengths */
		let facts = null;
		/* the ready field-map snapshot accessor (§Ownership): a missing or
		 * stale-geometry map falls back to the cheap geometric bend, never a
		 * new grid, FFT or direct-sum solve per frame */
		let field = null;
		let pool = null;
		let rand = OrbitWorld.seedRandom(1);
		let rev = 0;
		let snap = null;
		let scale = 1;
		let lastSimT = null;
		let lastSteps = 0;
		let pendCount = 0;
		let actCount = 0;
		let useCounter = 0;
		let flashNow = 0;
		/* per-tick scratch: no frame-loop allocation */
		const pull = new Float64Array(PATH_POINTS);
		const phi = new Float64Array(PATH_POINTS);
		const inflX = new Float64Array(INFLUENCE_CAP);
		const inflY = new Float64Array(INFLUENCE_CAP);
		const inflG = new Float64Array(INFLUENCE_CAP);
		const inflR = new Float64Array(INFLUENCE_CAP);
		const inflN = new Int32Array(INFLUENCE_CAP);
		const inflD = new Float64Array(PLANETS);
		const routeScratch = new Float64Array((TRAIL_CAP + 4) * 2);
		const flashScratch = new Float64Array((TRAIL_CAP + 4) * 2);
		const vertex = { x: 0, y: 0 };
		const fieldOut = { ax: 0, ay: 0 };
		/* pair anchors in the directed pair's own frame (module-scope holders
		 * keep the hot helpers allocation-free) */
		let anchorAx = 0;
		let anchorAy = 0;
		let anchorBx = 0;
		let anchorBy = 0;
		let anchorUx = 0;
		let anchorUy = 0;
		let anchorLen = 0;
		let inflCount = 0;

		/* ── pool setup & lifecycle ── */

		function ensureAgents() {
			if (pool.agents) return;
			const n = AGENT_CAP;
			pool.agents = {
				state: new Uint8Array(n),
				x: new Float64Array(n),
				y: new Float64Array(n),
				vx: new Float64Array(n),
				vy: new Float64Array(n),
				angle: new Float64Array(n),
				alpha: new Float64Array(n).fill(1),
				fadeAt: new Float64Array(n),
				age: new Float64Array(n),
				cruise: new Float64Array(n),
				from: new Int16Array(n),
				to: new Int16Array(n),
				variant: new Uint8Array(n),
				destX: new Float64Array(n),
				destY: new Float64Array(n),
				lastX: new Float64Array(n),
				lastY: new Float64Array(n),
				trailX: new Float64Array(n * TRAIL_CAP),
				trailY: new Float64Array(n * TRAIL_CAP),
				trailT: new Float64Array(n * TRAIL_CAP),
				trailN: new Uint16Array(n),
				bodyIdx: new Int16Array(n * INFLUENCE_CAP),
				bodyN: new Uint8Array(n),
				nextSpawnT: 0,
				count: n
			};
		}

		function ensurePool() {
			if (pool) return pool;
			pool = {
				trips: new Array(PLANETS).fill(null),
				cache: [],
				jobFrom: new Int16Array(JOB_CAP),
				jobTo: new Int16Array(JOB_CAP),
				jobHead: 0,
				jobCount: 0,
				reqFrom: new Int16Array(REQUEST_CAP),
				reqTo: new Int16Array(REQUEST_CAP),
				reqHead: 0,
				reqCount: 0,
				bytes: 0,
				agents: null,
				flashPendEntry: new Array(FLASH_CAP).fill(null),
				flashPendDue: new Float64Array(FLASH_CAP),
				flashActEntry: new Array(FLASH_CAP).fill(null),
				flashActStart: new Float64Array(FLASH_CAP)
			};
			if (mode === MODE_FLOCK) ensureAgents();
			return pool;
		}

		function dropPool() {
			pool = null;
			pendCount = 0;
			actCount = 0;
			lastSimT = null;
		}

		/* bent/flock always run their visual machinery; lines joins them only
		 * while a paced hop is on (the career), so the lab's off/lines
		 * contract — allocate nothing, never touch the world — holds (§5) */
		function visualsRun() {
			return mode === MODE_BENT || mode === MODE_FLOCK ||
				(mode === MODE_LINES && paceHop > 0);
		}

		/* the decorative hop clock: hopSeconds in game-seconds (0 = the
		 * economic contract), rate only steers the landing aim ahead of the
		 * moving destination port */
		function setPace(hopSeconds, rate) {
			paceHop = Number.isFinite(hopSeconds) && hopSeconds > 0 ? hopSeconds : 0;
			if (Number.isFinite(rate) && rate > 0) paceRate = rate;
			if (!paceHop && (mode === MODE_OFF || mode === MODE_LINES)) dropPool();
		}

		function paced() {
			return paceHop > 0;
		}

		function setMode(next) {
			if (next !== MODE_OFF && next !== MODE_LINES &&
				next !== MODE_BENT && next !== MODE_FLOCK) next = MODE_LINES;
			if (next === mode) return;
			mode = next;
			reducedMotion = typeof matchMedia === 'function' &&
				!!matchMedia('(prefers-reduced-motion: reduce)').matches;
			/* a mode switch cancels pending work and flashes, never the world */
			pendCount = 0;
			actCount = 0;
			if (mode === MODE_OFF || (mode === MODE_LINES && !paced())) dropPool();
			else if (pool && mode === MODE_BENT && pool.agents) pool.agents.state.fill(0);
		}

		function setFacts(next) {
			facts = next || null;
		}

		function setField(next) {
			field = next || null;
		}

		function setReducedMotion(on) {
			reducedMotion = Boolean(on);
		}

		function reset(seed) {
			rand = OrbitWorld.seedRandom((seed >>> 0) ^ 0x7ade51);
			rev = 0;
			snap = null;
			lastSimT = null;
			pendCount = 0;
			actCount = 0;
			if (!pool) return;
			for (let i = 0; i < pool.trips.length; i++) {
				const rec = pool.trips[i];
				if (!rec) continue;
				rec.state = TRIP_FRESH;
				rec.depart = -1;
				rec.target = -1;
				rec.entry = null;
				rec.scan = 0;
			}
			pool.cache.length = 0;
			pool.bytes = 0;
			pool.jobHead = 0;
			pool.jobCount = 0;
			pool.reqHead = 0;
			pool.reqCount = 0;
			if (pool.agents) pool.agents.state.fill(0);
		}

		/* ── revision & field adapter ── */

		function readSnap(sim) {
			if (!field) return null;
			const got = field.snapshot();
			if (!got) return null;
			if (got.worldW !== sim.worldW || got.worldH !== sim.worldH) return null;
			return got;
		}

		function computeRev(sim) {
			let h = 2166136261;
			h = Math.imul(h ^ sim.worldW, 16777619);
			h = Math.imul(h ^ sim.worldH, 16777619);
			h = Math.imul(h ^ (sim.periodic ? 1 : 0), 16777619);
			const count = sim.planetCount || 0;
			h = Math.imul(h ^ count, 16777619);
			const g = facts && facts.planetG;
			if (g) {
				for (let i = 0; i < count; i++) h = Math.imul(h ^ Math.round(g[i] * 64), 16777619);
			}
			if (snap) h = Math.imul(h ^ (snap.revision | 0), 16777619);
			return h >>> 0;
		}

		function scaleOf() {
			return field && field.scale ? field.scale() : 1;
		}

		/* ── world helpers (read-only) ── */

		function strengthAt(sim, planet) {
			const g = facts && facts.planetG;
			return g ? g[planet] : 0;
		}

		function bodyCountOf(sim) {
			return sim.planetCount || (sim.world && sim.world.planetCount) || 0;
		}

		/* a body's centre in the directed pair's frame: every cached path
		 * lives there, so seam crossings stay short hops */
		function bodyX(sim, from, body) {
			const x = sim.planetX[body];
			return sim.periodic
				? sim.planetX[from] + minImage(x - sim.planetX[from], sim.worldW)
				: x;
		}

		function bodyY(sim, from, body) {
			const y = sim.planetY[body];
			return sim.periodic
				? sim.planetY[from] + minImage(y - sim.planetY[from], sim.worldH)
				: y;
		}

		/* safe boundary anchors for the directed pair; 0 when degenerate (§1) */
		function pairAnchors(sim, from, to) {
			let dx = sim.planetX[to] - sim.planetX[from];
			let dy = sim.planetY[to] - sim.planetY[from];
			if (sim.periodic) {
				dx = minImage(dx, sim.worldW);
				dy = minImage(dy, sim.worldH);
			}
			const len = Math.hypot(dx, dy);
			if (!(len > 0)) return 0;
			const ux = dx / len;
			const uy = dy / len;
			const a1 = Math.min(sim.planetR[from] + ANCHOR_GAP, len * 0.4);
			const a2 = Math.min(sim.planetR[to] + ANCHOR_GAP, len * 0.4);
			if (a1 + a2 > len * 0.85) return 0;
			anchorAx = sim.planetX[from] + ux * a1;
			anchorAy = sim.planetY[from] + uy * a1;
			anchorBx = sim.planetX[from] + ux * (len - a2);
			anchorBy = sim.planetY[from] + uy * (len - a2);
			anchorUx = ux;
			anchorUy = uy;
			anchorLen = len;
			return len;
		}

		/* the nearest INFLUENCE_CAP bodies to the current leg, capped list (§2) */
		function selectInfluences(sim, from) {
			const count = bodyCountOf(sim);
			for (let b = 0; b < count; b++) {
				inflD[b] = Infinity;
				const g = strengthAt(sim, b);
				if (g === 0) continue;
				let dx = bodyX(sim, from, b) - anchorAx;
				let dy = bodyY(sim, from, b) - anchorAy;
				if (sim.periodic) {
					dx = minImage(dx, sim.worldW);
					dy = minImage(dy, sim.worldH);
				}
				const along = clamp(dx * anchorUx + dy * anchorUy, 0, anchorLen);
				const px = dx - anchorUx * along;
				const py = dy - anchorUy * along;
				inflD[b] = px * px + py * py;
			}
			let found = 0;
			for (let k = 0; k < INFLUENCE_CAP; k++) {
				let best = -1;
				let bestD = Infinity;
				for (let b = 0; b < count; b++) {
					if (inflD[b] < bestD) {
						bestD = inflD[b];
						best = b;
					}
				}
				if (best < 0 || !isFinite(bestD)) break;
				inflN[found] = best;
				inflX[found] = bodyX(sim, from, best);
				inflY[found] = bodyY(sim, from, best);
				inflG[found] = strengthAt(sim, best);
				inflR[found] = sim.planetR[best];
				inflD[best] = Infinity;
				found++;
			}
			return found;
		}

		/* transverse pull of the capped list at p along the unit normal (n) */
		function transversePull(sim, px, py, nx, ny) {
			let sum = 0;
			for (let k = 0; k < inflCount; k++) {
				let dx = inflX[k] - px;
				let dy = inflY[k] - py;
				if (sim.periodic) {
					dx = minImage(dx, sim.worldW);
					dy = minImage(dy, sim.worldH);
				}
				const d2 = dx * dx + dy * dy + SOFT * SOFT;
				const a = MU * scale * inflG[k] / (d2 * Math.sqrt(d2));
				sum += (dx * nx + dy * ny) * a;
			}
			return sum;
		}

		/* ── middle-leg cache (§2, §3) ── */

		function cacheFind(from, to, wantKind) {
			const cache = pool.cache;
			let foundBent = -1;
			let foundLine = -1;
			let hits = 0;
			let pick = -1;
			for (let i = 0; i < cache.length; i++) {
				const e = cache[i];
				if (e.from !== from || e.to !== to || e.rev !== rev) continue;
				if (e.kind === KIND_FLOCK) {
					/* visual variety: one uniform random pick among variants */
					hits++;
					if (hits === 1 || rand() < 1 / hits) pick = i;
				} else if (e.kind === KIND_BENT && foundBent < 0) foundBent = i;
				else if (e.kind === KIND_LINE && foundLine < 0) foundLine = i;
			}
			if (wantKind === KIND_FLOCK && pick >= 0) return pick;
			if (foundBent >= 0) return foundBent;
			return foundLine;
		}

		function cachePut(entry) {
			const cache = pool.cache;
			for (let i = 0; i < cache.length; i++) {
				const e = cache[i];
				if (e.from === entry.from && e.to === entry.to &&
					e.kind === entry.kind && e.variant === entry.variant && e.rev === entry.rev) {
					pool.bytes -= e.bytes;
					cache[i] = entry;
					pool.bytes += entry.bytes;
					return;
				}
			}
			if (cache.length >= ROUTE_CACHE_CAP) evictLRU();
			cache.push(entry);
			pool.bytes += entry.bytes;
			while (pool.bytes > STORAGE_CAP && cache.length > 1) evictLRU();
		}

		function evictLRU() {
			const cache = pool.cache;
			let worst = 0;
			for (let i = 1; i < cache.length; i++) {
				if (cache[i].usedAt < cache[worst].usedAt) worst = i;
			}
			pool.bytes -= cache[worst].bytes;
			cache[worst] = cache[cache.length - 1];
			cache.pop();
		}

		function successCount(from, to) {
			let n = 0;
			const cache = pool.cache;
			for (let i = 0; i < cache.length; i++) {
				const e = cache[i];
				if (e.kind === KIND_FLOCK && e.from === from && e.to === to && e.rev === rev) n++;
			}
			return n;
		}

		function hasVariant(from, to, variant) {
			const cache = pool.cache;
			for (let i = 0; i < cache.length; i++) {
				const e = cache[i];
				if (e.kind === KIND_FLOCK && e.from === from && e.to === to &&
					e.variant === variant && e.rev === rev) return true;
			}
			return false;
		}

		function makeEntry(from, to, kind, variant, count) {
			return {
				from: from, to: to, kind: kind, variant: variant, rev: rev,
				count: count, pts: null, times: null, len: 0, timeWeight: 0,
				duration: 0, usedAt: 0, bytes: 0
			};
		}

		function lineEntry(from, to) {
			const e = makeEntry(from, to, KIND_LINE, 0, 0);
			e.pts = new Float64Array(0);
			e.times = new Float64Array(0);
			e.bytes = 64;
			return e;
		}

		/* the bent-line transform (§2): sample the straight leg, pull interior
		 * samples transversely with a bounded envelope, keep clear of surfaces,
		 * one smoothing pass, then the speed profile — a geometric transform,
		 * never a launch search or an integrated orbit */
		function buildBent(sim, from, to) {
			if (!facts || !facts.planetG) return lineEntry(from, to);
			if (!pairAnchors(sim, from, to)) return lineEntry(from, to);
			const midLen = Math.hypot(anchorBx - anchorAx, anchorBy - anchorAy);
			if (!(midLen > 1)) return lineEntry(from, to);
			scale = scaleOf();
			inflCount = selectInfluences(sim, from);
			const ux = anchorUx;
			const uy = anchorUy;
			const nx = -uy;
			const ny = ux;
			const N = PATH_POINTS;
			for (let i = 0; i < N; i++) {
				const s = i / (N - 1);
				pull[i] = inflCount
					? transversePull(sim, anchorAx + ux * midLen * s,
						anchorAy + uy * midLen * s, nx, ny)
					: 0;
			}
			let maxAbs = 0;
			for (let i = 1; i < N - 1; i++) maxAbs = Math.max(maxAbs, Math.abs(pull[i]));
			const floor = PULL_FLOOR * scale;
			let denom = 0;
			if (maxAbs > floor && inflCount) {
				let gMax = 0;
				for (let k = 0; k < inflCount; k++) gMax = Math.max(gMax, Math.abs(inflG[k]));
				const dchar = midLen * 0.5;
				const pullRef = MU * scale * gMax * dchar /
					Math.pow(dchar * dchar + SOFT * SOFT, 1.5);
				denom = Math.max(maxAbs, Math.max(pullRef, floor));
			}
			const pts = new Float64Array(N * 2);
			for (let i = 0; i < N; i++) {
				const u = i / (N - 1);
				let qx = anchorAx + ux * midLen * u;
				let qy = anchorAy + uy * midLen * u;
				if (denom > 0 && i > 0 && i < N - 1) {
					const env = 4 * u * (1 - u);
					const disp = env * BEND_FRAC * midLen * clamp(pull[i] / denom, -1, 1);
					qx += nx * disp;
					qy += ny * disp;
				}
				pts[i * 2] = qx;
				pts[i * 2 + 1] = qy;
			}
			/* one bounded smoothing pass: anchors stay fixed */
			for (let i = 1; i < N - 1; i++) {
				const x = pts[(i - 1) * 2] + 2 * pts[i * 2] + pts[(i + 1) * 2];
				const y = pts[(i - 1) * 2 + 1] + 2 * pts[i * 2 + 1] + pts[(i + 1) * 2 + 1];
				pts[i * 2] = x * 0.25;
				pts[i * 2 + 1] = y * 0.25;
			}
			/* constrain deformation away from the capped surfaces */
			for (let i = 1; i < N - 1; i++) {
				for (let k = 0; k < inflCount; k++) {
					let dx = pts[i * 2] - inflX[k];
					let dy = pts[i * 2 + 1] - inflY[k];
					if (sim.periodic) {
						dx = minImage(dx, sim.worldW);
						dy = minImage(dy, sim.worldH);
					}
					const need = inflR[k] + SURFACE_CLEAR;
					const d = Math.hypot(dx, dy);
					if (d < need && d > 1e-6) {
						pts[i * 2] = inflX[k] + dx / d * need;
						pts[i * 2 + 1] = inflY[k] + dy / d * need;
					}
				}
			}
			/* length and the time table: constant speed without a map, a
			 * sampled potential/work profile with one (§1) */
			let pathLen = 0;
			for (let i = 1; i < N; i++) {
				pathLen += Math.hypot(pts[i * 2] - pts[i * 2 - 2],
					pts[i * 2 + 1] - pts[i * 2 - 1]);
			}
			const times = new Float64Array(N);
			if (snap) {
				for (let i = 0; i < N; i++) {
					phi[i] = snap.samplePhi(pts[i * 2], pts[i * 2 + 1], scale);
				}
				const ref = PHI_REF * scale;
				for (let i = 1; i < N; i++) {
					const seg = Math.hypot(pts[i * 2] - pts[i * 2 - 2],
						pts[i * 2 + 1] - pts[i * 2 - 1]);
					const arg = clamp(1 + 2 * (phi[i - 1] - phi[i]) / ref,
						SPEED_MIN2, SPEED_MAX2);
					times[i] = times[i - 1] + seg / Math.sqrt(arg);
				}
			} else {
				for (let i = 1; i < N; i++) {
					times[i] = times[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2],
						pts[i * 2 + 1] - pts[i * 2 - 1]);
				}
			}
			const e = makeEntry(from, to, KIND_BENT, 0, N);
			e.pts = pts;
			e.times = times;
			e.len = pathLen;
			e.timeWeight = times[N - 1];
			e.bytes = pts.byteLength + times.byteLength + 96;
			return e;
		}

		/* a flock success: the sampled trail plus its natural duration, spliced
		 * to the pair anchors with a short visual join (§3) */
		function storeSuccess(sim, from, to, variant, agent) {
			const ag = pool.agents;
			const n = ag.trailN[agent];
			if (n < 1) return null;
			const stride = Math.max(1, Math.ceil((n + 2) / TRAIL_CAP));
			let samples = 0;
			for (let i = 0; i < n; i += stride) samples++;
			const prepend = Math.hypot(
				ag.trailX[agent * TRAIL_CAP] - anchorAx,
				ag.trailY[agent * TRAIL_CAP] - anchorAy) > 0.5;
			const count = samples + (prepend ? 1 : 0);
			const pts = new Float64Array(count * 2);
			const times = new Float64Array(count);
			let k = 0;
			if (prepend) {
				pts[0] = anchorAx;
				pts[1] = anchorAy;
				times[0] = 0;
				k = 1;
			}
			for (let i = 0; i < n; i += stride) {
				pts[k * 2] = ag.trailX[agent * TRAIL_CAP + i];
				pts[k * 2 + 1] = ag.trailY[agent * TRAIL_CAP + i];
				times[k] = ag.trailT[agent * TRAIL_CAP + i];
				k++;
			}
			/* splice the capture point to the destination anchor */
			pts[(k - 1) * 2] = anchorBx;
			pts[(k - 1) * 2 + 1] = anchorBy;
			times[k - 1] = ag.age[agent];
			let len = 0;
			for (let i = 1; i < k; i++) {
				len += Math.hypot(pts[i * 2] - pts[i * 2 - 2],
					pts[i * 2 + 1] - pts[i * 2 - 1]);
			}
			const e = makeEntry(from, to, KIND_FLOCK, variant, k);
			e.pts = pts;
			e.times = times;
			e.len = len;
			e.timeWeight = times[k - 1];
			e.duration = ag.age[agent];
			e.bytes = k * 16 + 96;
			return e;
		}

		/* ── jobs & exploration requests (bounded queues, tick batches) ── */

		function jobPush(from, to) {
			for (let i = 0; i < pool.jobCount; i++) {
				const idx = (pool.jobHead + i) % JOB_CAP;
				if (pool.jobFrom[idx] === from && pool.jobTo[idx] === to) return;
			}
			if (pool.jobCount >= JOB_CAP) return;
			const idx = (pool.jobHead + pool.jobCount) % JOB_CAP;
			pool.jobFrom[idx] = from;
			pool.jobTo[idx] = to;
			pool.jobCount++;
		}

		function requestPush(from, to) {
			for (let i = 0; i < pool.reqCount; i++) {
				const idx = (pool.reqHead + i) % REQUEST_CAP;
				if (pool.reqFrom[idx] === from && pool.reqTo[idx] === to) return;
			}
			if (pool.reqCount >= REQUEST_CAP) return;
			const idx = (pool.reqHead + pool.reqCount) % REQUEST_CAP;
			pool.reqFrom[idx] = from;
			pool.reqTo[idx] = to;
			pool.reqCount++;
		}

		/* ── flights: identity, assembly, positioning (§1) ── */

		function tripFor(ship) {
			let rec = pool.trips[ship];
			if (rec) return rec;
			rec = {
				state: TRIP_FRESH, depart: -1, target: -1, src: -1, dst: -1,
				arrive: 0, startX: 0, startY: 0, aimX: 0, aimY: 0,
				entry: null, midCount: 0, offX: 0, offY: 0,
				span: 0, vertCount: 0, park: 0, scan: 0,
				times: new Float64Array(TRAIL_CAP + 3)
			};
			pool.trips[ship] = rec;
			return rec;
		}

		function lookup(rec, sim) {
			/* lines flies a straight port–planet–planet–port chord and never
			 * touches the path cache (§2) */
			if (mode === MODE_LINES && paceHop > 0) return straightEntry(sim, rec.src, rec.dst);
			const want = mode === MODE_FLOCK ? KIND_FLOCK : KIND_BENT;
			const idx = cacheFind(rec.src, rec.dst, want);
			if (idx < 0) return null;
			const e = pool.cache[idx];
			e.usedAt = ++useCounter;
			return e;
		}

		/* the two-point chord of a pair, assembled fresh: lines' paced hop is
		 * presentational, so it is never cached or built through a job */
		function straightEntry(sim, from, to) {
			const e = makeEntry(from, to, KIND_LINE, 0, 2);
			e.pts = new Float64Array(4);
			e.pts[0] = sim.planetX[from];
			e.pts[1] = sim.planetY[from];
			e.pts[2] = sim.planetX[to];
			e.pts[3] = sim.planetY[to];
			e.len = Math.hypot(e.pts[2] - e.pts[0], e.pts[3] - e.pts[1]);
			e.times = new Float64Array(2);
			e.times[1] = e.len;
			e.timeWeight = e.len;
			e.bytes = 64;
			return e;
		}

		function tryAssemble(sim, rec) {
			const entry = lookup(rec, sim);
			if (entry) {
				assembleTrip(sim, rec, entry);
				return;
			}
			jobPush(rec.src, rec.dst);
			if (mode === MODE_FLOCK && successCount(rec.src, rec.dst) < SUCCESS_VARIANTS) {
				requestPush(rec.src, rec.dst);
			}
		}

		/* build the per-flight time table: shuttles keep their deadline, the
		 * middle leg fits or is compressed, early passage parks (§1) */
		function assembleTrip(sim, rec, entry) {
			rec.entry = entry;
			const M = entry.count;
			if (M < 2) {
				rec.state = TRIP_DEAD;
				return;
			}
			const S = rec.arrive - rec.depart;
			const period = sim.periodic;
			const ax = entry.pts[0];
			const ay = entry.pts[1];
			const gax = period ? rec.startX + minImage(ax - rec.startX, sim.worldW) : ax;
			const gay = period ? rec.startY + minImage(ay - rec.startY, sim.worldH) : ay;
			const offX = gax - ax;
			const offY = gay - ay;
			const lx = entry.pts[(M - 1) * 2] + offX;
			const ly = entry.pts[(M - 1) * 2 + 1] + offY;
			let d3x = rec.aimX - lx;
			let d3y = rec.aimY - ly;
			if (period) {
				d3x = minImage(d3x, sim.worldW);
				d3y = minImage(d3y, sim.worldH);
			}
			const d1 = Math.hypot(gax - rec.startX, gay - rec.startY);
			const d3 = Math.hypot(d3x, d3y);
			const L = d1 + entry.len + d3;
			if (!(S > 0) || !(L > 1e-6)) {
				rec.state = TRIP_DEAD;
				return;
			}
			const v = L / S;
			const t1 = d1 / v;
			const t3 = d3 / v;
			const t2 = entry.kind === KIND_FLOCK ? entry.duration : entry.timeWeight / v;
			const total = t1 + t2 + t3;
			const compress = total > S;
			const k = compress ? S / total : 1;
			const park = !compress && total < S - 1e-6 ? S - total : 0;
			const times = rec.times;
			times[0] = 0;
			times[1] = t1 * k;
			for (let i = 1; i < M - 1; i++) {
				const mid = entry.kind === KIND_FLOCK ? entry.times[i] : entry.times[i] / v;
				times[1 + i] = (t1 + mid) * k;
			}
			times[M] = (t1 + t2) * k;
			if (park > 0) {
				times[M + 1] = S - t3 * k;
				times[M + 2] = S;
				rec.vertCount = M + 3;
			} else {
				times[M + 1] = S;
				rec.vertCount = M + 2;
			}
			rec.midCount = M;
			rec.offX = offX;
			rec.offY = offY;
			rec.span = S;
			rec.park = park > 0 ? 1 : 0;
			rec.scan = 0;
			rec.state = TRIP_READY;
		}

		function vertexAt(rec, i) {
			const M = rec.midCount;
			if (i <= 0) {
				vertex.x = rec.startX;
				vertex.y = rec.startY;
				return;
			}
			if (i <= M) {
				vertex.x = rec.entry.pts[(i - 1) * 2] + rec.offX;
				vertex.y = rec.entry.pts[(i - 1) * 2 + 1] + rec.offY;
				return;
			}
			if (i < rec.vertCount - 1) {
				vertex.x = rec.entry.pts[(M - 1) * 2] + rec.offX;
				vertex.y = rec.entry.pts[(M - 1) * 2 + 1] + rec.offY;
				return;
			}
			vertex.x = rec.aimX;
			vertex.y = rec.aimY;
		}

		/* ── the shared path evaluator & pair lookup (§3): the flight advance,
		 * the tow draw and the pair fetch all speak through these — one
		 * source of truth for the three-stage law ── */

		const evalRec = {
			state: 0, depart: 0, arrive: 0, target: -1, src: -1, dst: -1,
			startX: 0, startY: 0, aimX: 0, aimY: 0,
			entry: null, midCount: 0, offX: 0, offY: 0,
			span: 0, vertCount: 0, park: 0, scan: 0,
			times: new Float64Array(TRAIL_CAP + 3)
		};

		function straightChord(startX, startY, aimX, aimY, p, out) {
			const t = Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : 0;
			out.x = startX + (aimX - startX) * t;
			out.y = startY + (aimY - startY) * t;
			out.angle = Math.atan2(aimY - startY, aimX - startX);
			return out;
		}

		/* position (and heading) along a three-stage trip at progress p ∈ [0,1]:
		 * start → entry polyline → aim, timed exactly as assembleTrip times a
		 * flight, so the sampled path and the flown path cannot disagree.
		 * span only sets the fit (compress/park); callers pass the trip's own
		 * duration in its own clock units. A degenerate entry — or no
		 * TradeVisuals-backed path at all — is the straight chord (§1). */
		function evalTrip(sim, entry, startX, startY, aimX, aimY, span, p, out) {
			out = out || { x: 0, y: 0, angle: 0 };
			if (!entry || entry.count < 2 || !(span > 0)) {
				return straightChord(startX, startY, aimX, aimY, p, out);
			}
			const rec = evalRec;
			rec.depart = 0;
			rec.arrive = span;
			rec.startX = startX;
			rec.startY = startY;
			rec.aimX = aimX;
			rec.aimY = aimY;
			rec.entry = null;
			rec.scan = 0;
			assembleTrip(sim, rec, entry);
			if (rec.state !== TRIP_READY) {
				return straightChord(startX, startY, aimX, aimY, p, out);
			}
			const tau = Math.max(0, Math.min(1, Number.isFinite(p) ? p : 0)) * rec.span;
			const times = rec.times;
			const last = rec.vertCount - 1;
			let i = 0;
			while (i < last && times[i + 1] < tau) i++;
			const t0 = times[i];
			const t1 = times[i + 1];
			const f = t1 > t0 ? (tau - t0) / (t1 - t0) : 0;
			vertexAt(rec, i);
			const x0 = vertex.x;
			const y0 = vertex.y;
			vertexAt(rec, i + 1);
			out.x = x0 + (vertex.x - x0) * f;
			out.y = y0 + (vertex.y - y0) * f;
			out.angle = Math.atan2(vertex.y - y0, vertex.x - x0);
			return out;
		}

		/* the cached route for a directed pair: reuse what the background
		 * traffic already flew, otherwise one synchronous bounded build — the
		 * tow rides the very line the ships fly (§3) */
		function pairRoute(sim, from, to) {
			if (!(from >= 0) || !(to >= 0) || from === to) return null;
			ensurePool();
			rev = computeRev(sim);
			const idx = cacheFind(from, to, KIND_BENT);
			if (idx >= 0) {
				const hit = pool.cache[idx];
				hit.usedAt = ++useCounter;
				return hit;
			}
			const e = buildBent(sim, from, to);
			cachePut(e);
			return e;
		}

		/* called per visible flight per frame: identity check only when settled */
		function observe(sim, ship, clock) {
			if (!visualsRun()) return;
			ensurePool();
			const rec = tripFor(ship);
			if (paceHop <= 0) {
				/* the contract: one trip per economic flight (§1) */
				const depart = sim.shipDepart[ship];
				const target = sim.shipTarget[ship];
				if (rec.state !== TRIP_FRESH && rec.depart === depart && rec.target === target) return;
				rec.depart = depart;
				rec.arrive = sim.shipArrive[ship];
				rec.target = target;
				rec.src = sim.portPlanet[sim.shipDock[ship]];
				rec.dst = sim.portPlanet[target];
				rec.startX = sim.shipStartX[ship];
				rec.startY = sim.shipStartY[ship];
				rec.aimX = sim.shipAimX[ship];
				rec.aimY = sim.shipAimY[ship];
				rec.state = TRIP_WAIT;
				rec.entry = null;
				rec.scan = 0;
				tryAssemble(sim, rec);
				return;
			}
			/* paced (§): a continuous decorative shuttle on the game clock.
			 * The economy only picks the pair — a hop in progress is never
			 * interrupted, and the next launch refreshes from the latest
			 * economic identity. */
			const t = Number.isFinite(clock) ? clock : 0;
			const rest = paceHop * PACE_REST_FRAC;
			if (rec.state === TRIP_READY && t <= rec.depart + rec.span + rest) return;
			if (rec.state === TRIP_WAIT) return;   /* a job is building it; ensureWaiting self-heals */
			if (rec.state === TRIP_DEAD && rec.src < 0) return;
			const flying = sim.shipState[ship] === 1;
			const dock = sim.shipDock[ship];
			let src = rec.src;
			let dstPort = rec.target;
			if (flying) {
				const target = sim.shipTarget[ship];
				if (dock < 0 || target < 0) return;
				src = sim.portPlanet[dock];
				dstPort = target;
			} else if (rec.target >= 0 && dock >= 0) {
				/* between flights: relaunch from the current dock along the last pair */
				src = sim.portPlanet[dock];
			} else {
				return;   /* no route yet: stay docked */
			}
			if (!(src >= 0) || !(dstPort >= 0)) return;
			rec.depart = t;
			rec.arrive = t + paceHop;
			rec.target = dstPort;
			rec.src = src;
			rec.dst = sim.portPlanet[dstPort];
			rec.startX = sim.portX(dock, sim.t);
			rec.startY = sim.portY(dock, sim.t);
			/* aim at where the destination port will be when the hop lands */
			const landT = sim.t + paceHop * paceRate;
			rec.aimX = sim.portX(dstPort, landT);
			rec.aimY = sim.portY(dstPort, landT);
			rec.state = TRIP_WAIT;
			rec.entry = null;
			rec.scan = 0;
			tryAssemble(sim, rec);
		}

		function move(ship, t, out) {
			if (!pool) return false;
			const rec = pool.trips[ship];
			if (!rec || rec.state !== TRIP_READY) return false;
			let tau = t - rec.depart;
			if (!(tau > 0)) tau = 0;
			else if (tau > rec.span) tau = rec.span;
			const times = rec.times;
			const last = rec.vertCount - 1;
			let i = rec.scan;
			if (i > last) i = last;
			while (i < last && times[i + 1] < tau) i++;
			while (i > 0 && times[i] > tau) i--;
			rec.scan = i;
			const t0 = times[i];
			const t1 = times[i + 1];
			const f = t1 > t0 ? (tau - t0) / (t1 - t0) : 0;
			vertexAt(rec, i);
			const x0 = vertex.x;
			const y0 = vertex.y;
			vertexAt(rec, i + 1);
			let dx = vertex.x - x0;
			let dy = vertex.y - y0;
			out.x = x0 + dx * f;
			out.y = y0 + dy * f;
			if (dx * dx + dy * dy < 1e-12) {
				/* parked at the destination planet: face the final shuttle */
				if (i + 2 <= last) {
					vertexAt(rec, i + 1);
					const px = vertex.x;
					const py = vertex.y;
					vertexAt(rec, i + 2);
					dx = vertex.x - px;
					dy = vertex.y - py;
				} else if (i > 0) {
					vertexAt(rec, i - 1);
					const px = vertex.x;
					const py = vertex.y;
					vertexAt(rec, i);
					dx = px - vertex.x;
					dy = py - vertex.y;
				}
			}
			out.angle = Math.atan2(dy, dx);
			return true;
		}

		/* the drawn polyline in unwrapped coordinates; the view wraps and
		 * replicates seam-crossing segments itself */
		function route(ship) {
			if (!pool) return null;
			const rec = pool.trips[ship];
			if (!rec || rec.state !== TRIP_READY) return null;
			const M = rec.midCount;
			routeScratch[0] = rec.startX;
			routeScratch[1] = rec.startY;
			for (let i = 0; i < M; i++) {
				routeScratch[(1 + i) * 2] = rec.entry.pts[i * 2] + rec.offX;
				routeScratch[(1 + i) * 2 + 1] = rec.entry.pts[i * 2 + 1] + rec.offY;
			}
			routeScratch[(M + 1) * 2] = rec.aimX;
			routeScratch[(M + 1) * 2 + 1] = rec.aimY;
			return { pts: routeScratch, count: M + 2 };
		}

		/* a snapshot for tests: never hand out the live record or its table */
		function tripInfo(ship) {
			if (!pool) return null;
			const rec = pool.trips[ship];
			if (!rec) return null;
			return {
				state: rec.state,
				depart: rec.depart,
				arrive: rec.arrive,
				target: rec.target,
				src: rec.src,
				dst: rec.dst,
				span: rec.span,
				park: rec.park,
				vertCount: rec.vertCount,
				midCount: rec.midCount,
				entry: rec.entry,
				times: rec.times.slice(0, rec.vertCount)
			};
		}

		/* ── tick: bounded batch of builds, agent steps and flashes (§4) ── */

		function tick(sim, nowMs, clockT) {
			if (!visualsRun()) return;
			ensurePool();
			if (mode === MODE_FLOCK) ensureAgents();
			const t0 = clock();
			snap = readSnap(sim);
			rev = computeRev(sim);
			scale = scaleOf();
			flashNow = nowMs;
			advanceFlashes(nowMs);
			/* agents read the clock the markers fly on: the economic sim.t in
			 * the contract, the game clock in lab-equivalent minutes while
			 * paced, so an explorer never outpaces a shuttle */
			const pacedMode = paceHop > 0 && Number.isFinite(clockT);
			const agentT = pacedMode ? clockT * PACE_AGENT_SCALE : sim.t;
			let dt = 0;
			if (lastSimT !== null) {
				dt = agentT - lastSimT;
				if (!(dt > 0)) dt = 0;
				else if (dt > DT_CLAMP) dt = DT_CLAMP;
			}
			lastSimT = agentT;
			ensureWaiting(sim);
			runJobs(sim, t0);
			lastSteps = 0;
			if (mode === MODE_FLOCK) {
				maybeSpawn(sim, t0, agentT);
				stepAgents(sim, dt, nowMs, t0);
				fadeAgents(nowMs);
			}
		}

		/* a WAIT trip whose job left the queue (cap, reset) re-queues itself */
		function ensureWaiting(sim) {
			const trips = pool.trips;
			for (let s = 0; s < trips.length; s++) {
				const rec = trips[s];
				if (!rec || rec.state !== TRIP_WAIT) continue;
				jobPush(rec.src, rec.dst);
			}
		}

		function runJobs(sim, t0) {
			let built = 0;
			while (pool.jobCount > 0 && built < PATH_BATCH) {
				if (clock() - t0 > FRAME_BUDGET_MS) return;
				const idx = pool.jobHead;
				const from = pool.jobFrom[idx];
				const to = pool.jobTo[idx];
				pool.jobHead = (pool.jobHead + 1) % JOB_CAP;
				pool.jobCount--;
				const entry = buildBent(sim, from, to);
				if (entry) cachePut(entry);
				built++;
				resolveWaiting(sim, from, to);
			}
		}

		function resolveWaiting(sim, from, to) {
			const trips = pool.trips;
			for (let s = 0; s < trips.length; s++) {
				const rec = trips[s];
				if (!rec || rec.state !== TRIP_WAIT) continue;
				if (rec.src !== from || rec.dst !== to) continue;
				tryAssemble(sim, rec);
			}
		}

		/* ── flock agents (§3) ── */

		/* explorers launch only for pairs a flock flight asked for (§3): a
		 * bounded request queue, at most one spawn per cadence window */
		function maybeSpawn(sim, t0, agentT) {
			const p = pool;
			if (p.reqCount === 0 || agentT < p.agents.nextSpawnT) return;
			if (clock() - t0 > FRAME_BUDGET_MS) return;
			const from = p.reqFrom[p.reqHead];
			const to = p.reqTo[p.reqHead];
			p.reqHead = (p.reqHead + 1) % REQUEST_CAP;
			p.reqCount--;
			p.agents.nextSpawnT = agentT + SPAWN_MIN + rand() * SPAWN_SPREAD;
			if (successCount(from, to) >= SUCCESS_VARIANTS) return;
			if (pairAgents(from, to) >= AGENTS_PER_PAIR) return;
			spawnAgent(sim, from, to);
		}

		function pairAgents(from, to) {
			const ag = pool.agents;
			let n = 0;
			for (let i = 0; i < AGENT_CAP; i++) {
				if (ag.state[i] && ag.from[i] === from && ag.to[i] === to) n++;
			}
			return n;
		}

		function spawnAgent(sim, from, to) {
			const ag = pool.agents;
			let slot = -1;
			for (let i = 0; i < AGENT_CAP; i++) {
				if (ag.state[i] === 0) { slot = i; break; }
			}
			if (slot < 0) return;
			if (!pairAnchors(sim, from, to)) return;
			const side = rand() < 0.5 ? -1 : 1;
			const offset = LAUNCH_OFFSET * rand();
			const x = anchorAx - anchorUy * side * offset;
			const y = anchorAy + anchorUx * side * offset;
			const bearing = Math.atan2(anchorBy - anchorAy, anchorBx - anchorAx) +
				(rand() - 0.5) * 2 * LAUNCH_SPREAD;
			const variant = Math.floor(rand() * SUCCESS_VARIANTS);
			const cruise = CRUISE_MIN + rand() * CRUISE_SPREAD;
			ag.state[slot] = 1;
			ag.x[slot] = x;
			ag.y[slot] = y;
			ag.vx[slot] = Math.cos(bearing) * cruise;
			ag.vy[slot] = Math.sin(bearing) * cruise;
			ag.angle[slot] = bearing;
			ag.alpha[slot] = 1;
			ag.age[slot] = 0;
			ag.cruise[slot] = cruise;
			ag.from[slot] = from;
			ag.to[slot] = to;
			ag.variant[slot] = variant;
			ag.destX[slot] = bodyX(sim, from, to);
			ag.destY[slot] = bodyY(sim, from, to);
			ag.lastX[slot] = x;
			ag.lastY[slot] = y;
			ag.trailN[slot] = 1;
			ag.trailX[slot * TRAIL_CAP] = x;
			ag.trailY[slot * TRAIL_CAP] = y;
			ag.trailT[slot * TRAIL_CAP] = 0;
			/* a capped, static influence list for integration and avoidance */
			const n = selectInfluences(sim, from);
			ag.bodyN[slot] = n;
			for (let k = 0; k < n; k++) ag.bodyIdx[slot * INFLUENCE_CAP + k] = inflN[k];
		}

		function stepAgents(sim, dt, nowMs, t0) {
			const ag = pool.agents;
			if (!ag || dt <= 0) return;
			const count = bodyCountOf(sim);
			for (let i = 0; i < AGENT_CAP && lastSteps < FRAME_STEP_CAP; i++) {
				if (ag.state[i] !== 1) continue;
				if (clock() - t0 > FRAME_BUDGET_MS) return;
				const from = ag.from[i];
				let ax = 0;
				let ay = 0;
				if (snap) {
					snap.sample(ag.x[i], ag.y[i], scale, fieldOut);
					ax = fieldOut.ax * GRAV_CONV;
					ay = fieldOut.ay * GRAV_CONV;
				} else {
					const bodies0 = ag.bodyN[i];
					for (let k = 0; k < bodies0; k++) {
						const b = ag.bodyIdx[i * INFLUENCE_CAP + k];
						if (b < 0 || b >= count) continue;
						let dx = bodyX(sim, from, b) - ag.x[i];
						let dy = bodyY(sim, from, b) - ag.y[i];
						if (sim.periodic) {
							dx = minImage(dx, sim.worldW);
							dy = minImage(dy, sim.worldH);
						}
						const d2 = dx * dx + dy * dy + SOFT * SOFT;
						const acc = MU * scale * strengthAt(sim, b) /
							(d2 * Math.sqrt(d2)) * GRAV_CONV;
						ax += dx * acc;
						ay += dy * acc;
					}
				}
				/* continuous steering toward the destination anchor */
				let dx = ag.destX[i] - ag.x[i];
				let dy = ag.destY[i] - ag.y[i];
				const dist = Math.hypot(dx, dy) || 1;
				const k = Math.min(1, STEER_RATE * dt);
				ag.vx[i] += (dx / dist * ag.cruise[i] - ag.vx[i]) * k + ax * dt;
				ag.vy[i] += (dy / dist * ag.cruise[i] - ag.vy[i]) * k + ay * dt;
				/* bounded local avoidance of the capped bodies */
				const bodies = ag.bodyN[i];
				for (let b = 0; b < bodies; b++) {
					const body = ag.bodyIdx[i * INFLUENCE_CAP + b];
					if (body === ag.to[i] || body < 0 || body >= count) continue;
					let bx = ag.x[i] - bodyX(sim, from, body);
					let by = ag.y[i] - bodyY(sim, from, body);
					if (sim.periodic) {
						bx = minImage(bx, sim.worldW);
						by = minImage(by, sim.worldH);
					}
					const bd = Math.hypot(bx, by);
					const reach = sim.planetR[body] + AVOID_REACH;
					if (bd < reach && bd > 1e-6) {
						const push = AVOID_ACCEL * (1 - bd / reach) * dt;
						ag.vx[i] += bx / bd * push;
						ag.vy[i] += by / bd * push;
					}
				}
				const speed = Math.hypot(ag.vx[i], ag.vy[i]);
				const lo = ag.cruise[i] * 0.55;
				const hi = ag.cruise[i] * 3;
				if (speed > hi) {
					ag.vx[i] *= hi / speed;
					ag.vy[i] *= hi / speed;
				} else if (speed < lo && speed > 1e-6) {
					ag.vx[i] *= lo / speed;
					ag.vy[i] *= lo / speed;
				}
				ag.x[i] += ag.vx[i] * dt;
				ag.y[i] += ag.vy[i] * dt;
				ag.age[i] += dt;
				ag.angle[i] = Math.atan2(ag.vy[i], ag.vx[i]);
				lastSteps++;
				/* trail: record by distance, capped per §4 */
				if (Math.hypot(ag.x[i] - ag.lastX[i], ag.y[i] - ag.lastY[i]) >= SAMPLE_PX) {
					const n = ag.trailN[i];
					if (n < TRAIL_CAP) {
						ag.trailX[i * TRAIL_CAP + n] = ag.x[i];
						ag.trailY[i * TRAIL_CAP + n] = ag.y[i];
						ag.trailT[i * TRAIL_CAP + n] = ag.age[i];
						ag.trailN[i] = n + 1;
					}
					ag.lastX[i] = ag.x[i];
					ag.lastY[i] = ag.y[i];
				}
				/* success: inside the target planet's capture boundary */
				const tx = ag.x[i] - ag.destX[i];
				const ty = ag.y[i] - ag.destY[i];
				const capture = sim.planetR[ag.to[i]] + CAPTURE_GAP;
				if (tx * tx + ty * ty <= capture * capture) {
					onSuccess(sim, i, nowMs);
					continue;
				}
				if (ag.age[i] > MAX_AGE) {
					failAgent(i, nowMs);
					continue;
				}
				if (!sim.periodic) {
					const padX = sim.worldW * 0.25;
					const padY = sim.worldH * 0.25;
					if (ag.x[i] < -padX || ag.x[i] > sim.worldW + padX ||
						ag.y[i] < -padY || ag.y[i] > sim.worldH + padY) {
						failAgent(i, nowMs);
						continue;
					}
				}
				/* collision with any non-target body of the capped list */
				for (let b = 0; b < bodies; b++) {
					const body = ag.bodyIdx[i * INFLUENCE_CAP + b];
					if (body === ag.to[i] || body < 0 || body >= count) continue;
					let bx = ag.x[i] - bodyX(sim, from, body);
					let by = ag.y[i] - bodyY(sim, from, body);
					if (sim.periodic) {
						bx = minImage(bx, sim.worldW);
						by = minImage(by, sim.worldH);
					}
					const need = sim.planetR[body] + COLLIDE_CLEAR;
					if (bx * bx + by * by < need * need) {
						failAgent(i, nowMs);
						break;
					}
				}
			}
		}

		function failAgent(i, nowMs) {
			pool.agents.state[i] = 2;
			pool.agents.fadeAt[i] = nowMs;
		}

		function fadeAgents(nowMs) {
			const ag = pool.agents;
			for (let i = 0; i < AGENT_CAP; i++) {
				if (ag.state[i] !== 2) continue;
				const f = (nowMs - ag.fadeAt[i]) / FADE_MS;
				if (f >= 1) {
					ag.state[i] = 0;
					ag.alpha[i] = 1;
				} else {
					ag.alpha[i] = 1 - f;
				}
			}
		}

		function onSuccess(sim, i, nowMs) {
			const ag = pool.agents;
			const from = ag.from[i];
			const to = ag.to[i];
			const variant = ag.variant[i];
			ag.state[i] = 0;
			/* keep at most SUCCESS_VARIANTS per pair, replacing our own variant */
			if (!hasVariant(from, to, variant) && successCount(from, to) >= SUCCESS_VARIANTS) return;
			if (!pairAnchors(sim, from, to)) return;
			const entry = storeSuccess(sim, from, to, variant, i);
			if (!entry) return;
			cachePut(entry);
			if (!reducedMotion) queueFlash(entry, nowMs);
		}

		/* ── discovery flash: ~1 s after discovery, once, presentation clock ── */

		function queueFlash(entry, nowMs) {
			if (pendCount >= FLASH_CAP) return;
			pool.flashPendEntry[pendCount] = entry;
			pool.flashPendDue[pendCount] = nowMs + FLASH_DELAY_MS;
			pendCount++;
		}

		function advanceFlashes(nowMs) {
			for (let i = pendCount - 1; i >= 0; i--) {
				if (nowMs < pool.flashPendDue[i]) continue;
				if (actCount < FLASH_CAP) {
					pool.flashActEntry[actCount] = pool.flashPendEntry[i];
					pool.flashActStart[actCount] = nowMs;
					actCount++;
				}
				pendCount--;
				pool.flashPendEntry[i] = pool.flashPendEntry[pendCount];
				pool.flashPendDue[i] = pool.flashPendDue[pendCount];
			}
			for (let i = actCount - 1; i >= 0; i--) {
				if (nowMs - pool.flashActStart[i] < FLASH_MS) continue;
				actCount--;
				pool.flashActEntry[i] = pool.flashActEntry[actCount];
				pool.flashActStart[i] = pool.flashActStart[actCount];
			}
		}

		function flashCount() {
			return actCount;
		}

		function flashPath(i) {
			const entry = pool && pool.flashActEntry[i];
			if (!entry) return null;
			flashScratch.set(entry.pts);
			return { pts: flashScratch, count: entry.count };
		}

		function flashAlpha(i) {
			const f = (flashNow - pool.flashActStart[i]) / FLASH_MS;
			if (f <= 0 || f >= 1) return 0;
			return Math.sin(Math.PI * f) * 0.85;
		}

		/* the view reads agent state directly, like the moon pools */
		function agents() {
			return pool ? pool.agents : null;
		}

		function stats() {
			let ready = 0;
			let wait = 0;
			let bentRoutes = 0;
			let flockRoutes = 0;
			let lineRoutes = 0;
			if (pool) {
				for (let i = 0; i < pool.trips.length; i++) {
					const rec = pool.trips[i];
					if (!rec) continue;
					if (rec.state === TRIP_READY) ready++;
					else if (rec.state === TRIP_WAIT) wait++;
				}
				for (let i = 0; i < pool.cache.length; i++) {
					const kind = pool.cache[i].kind;
					if (kind === KIND_BENT) bentRoutes++;
					else if (kind === KIND_FLOCK) flockRoutes++;
					else lineRoutes++;
				}
			}
			return {
				mode: mode,
				pool: !!pool,
				cache: pool ? pool.cache.length : 0,
				bentRoutes: bentRoutes,
				flockRoutes: flockRoutes,
				lineRoutes: lineRoutes,
				bytes: pool ? pool.bytes : 0,
				ready: ready,
				wait: wait,
				steps: lastSteps,
				jobs: pool ? pool.jobCount : 0,
				requests: pool ? pool.reqCount : 0,
				flashPending: pendCount,
				flashActive: actCount,
				rev: rev,
				reducedMotion: reducedMotion
			};
		}

		return {
			setMode,
			mode: () => mode,
			setPace,
			paced,
			setFacts,
			setField,
			setReducedMotion,
			reset,
			tick,
			observe,
			move,
			route,
			tripInfo,
			agents,
			flashCount,
			flashPath,
			flashAlpha,
			stats,
			pairRoute,
			evalTrip
		};
	}

	const TradeVisuals = create();

	if (typeof module !== 'undefined' && module.exports) {
		module.exports = {
			create,
			PATH_POINTS, TRAIL_CAP, AGENT_CAP, ROUTE_CACHE_CAP, STORAGE_CAP,
			FRAME_BUDGET_MS, FRAME_STEP_CAP, PATH_BATCH,
			KIND_BENT, KIND_FLOCK, KIND_LINE,
			TRIP_FRESH, TRIP_WAIT, TRIP_READY, TRIP_DEAD
		};
	} else {
		root.TradeVisuals = TradeVisuals;
	}
})(typeof globalThis !== 'undefined' ? globalThis : this);
