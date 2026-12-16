/*
 * Shared candidate launch scan (`0.8.21` §2): sliced, deterministic starter
 * `EMC-1 + BAT-1` reachability and trajectory probe for Explorer career and
 * the planet rights auction.
 *
 * One shared model feeds both the auction valuation/UI and the human route
 * readout so neither runs a duplicate search. Steps run inside a caller-given
 * millisecond budget, checked after every ray (a slice overruns by at most
 * one ray), without heap allocations inside the inner fan loop.
 */
(function (root) {
	'use strict';

	const OrbitWorld = typeof module !== 'undefined' && module.exports
		? require('./orbit_world.js') : root.OrbitWorld;
	const OrbitTech = typeof module !== 'undefined' && module.exports
		? require('./orbit_tech.js') : root.OrbitTech;
	const GravitySim = typeof module !== 'undefined' && module.exports
		? require('./gravity_sim.js') : root.GravitySim;
	const GravityGame = typeof module !== 'undefined' && module.exports
		? require('./gravity_game.js') : root.GravityGame;

	const ANGLES = 12;
	const SPEEDS = 4;
	const HORIZON = GravityGame.CAP_SECONDS;
	const LIGHT_G_MAX = 1.15;
	const CACHE_MAX = 6;
	const TAU = Math.PI * 2;
	const nowMs = () => (typeof performance !== 'undefined' && performance.now
		? performance.now() : Date.now());

	const cache = new Map();
	let probeSim = null;
	let probeTrade = null;
	/* the scan state the shared probe is built for: rebuilding its field costs
	 * tens of ms, so a slice of the same state reuses it */
	let probeOwner = null;
	const probeStrengths = new Float64Array(GravitySim.MAX_BODIES);
	const hitScratch = new Uint8Array(OrbitWorld.PLANETS);
	const flyScratch = new Uint8Array(OrbitWorld.PLANETS);

	function probeFill(t, outX, outY, count) {
		const trade = probeTrade;
		for (let i = 0; i < count; i++) {
			outX[i] = trade.planetX[i];
			outY[i] = trade.planetY[i];
		}
	}

	function atmosphereConfigOf(sourceSim) {
		return {
			atmosR: sourceSim && sourceSim.atmosR ? sourceSim.atmosR.slice() : null,
			gasR: sourceSim && sourceSim.gasR ? sourceSim.gasR.slice() : null,
			atmosDrag: sourceSim && Number.isFinite(sourceSim.atmosDrag) ? sourceSim.atmosDrag : 1,
			atmosDensity: sourceSim && Number.isFinite(sourceSim.atmosDensity) ? sourceSim.atmosDensity : 1,
			atmosProfile: sourceSim && sourceSim.atmosProfile === GravitySim.ATMOS_PROFILE_SQUARED
				? GravitySim.ATMOS_PROFILE_SQUARED : GravitySim.ATMOS_PROFILE_LINEAR
		};
	}

	function ensureProbe(trade, sourceSim, strengths, mask) {
		const w = sourceSim && sourceSim.worldW ? sourceSim.worldW : OrbitWorld.PERIODIC_WORLD_W;
		const h = sourceSim && sourceSim.worldH ? sourceSim.worldH : OrbitWorld.PERIODIC_WORLD_H;
		const periodic = Boolean(sourceSim ? sourceSim.periodic : (trade && trade.periodic));
		if (!probeSim || probeSim.worldW !== w || probeSim.worldH !== h) {
			probeSim = new GravitySim(w, h);
		}
		if (probeSim.periodic !== periodic) probeSim.setPeriodic(periodic);
		const precalc = Boolean(!periodic && sourceSim && sourceSim.precalc);
		if (probeSim.precalc !== precalc) probeSim.setPrecalc(precalc, sourceSim);
		const gs = sourceSim && Number.isFinite(sourceSim.gravityScale) ? sourceSim.gravityScale : 1;
		const fs = sourceSim && Number.isFinite(sourceSim.forceScale) ? sourceSim.forceScale : 1;
		probeSim.setScales(gs, fs);
		probeTrade = trade;
		const extent = trade && trade.planetCount ? trade.planetCount : OrbitWorld.PLANETS;
		probeSim.setPlanets(extent, trade.planetX, trade.planetY, trade.planetR,
			trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
		probeSim.setPlanetMask(mask || null);
		probeSim.setAtmosphere(sourceSim ? sourceSim.atmosR : null);
		probeSim.setGas(sourceSim ? sourceSim.gasR : null);
		/* Starter EMC-1 + BAT-1 scan flies without a fuel collector, while
		 * drag/density/profile must match the world's atmosphere settings. */
		const drag = sourceSim && Number.isFinite(sourceSim.atmosDrag) ? sourceSim.atmosDrag : 1;
		const density = sourceSim && Number.isFinite(sourceSim.atmosDensity) ? sourceSim.atmosDensity : 1;
		const profile = sourceSim && sourceSim.atmosProfile === GravitySim.ATMOS_PROFILE_SQUARED
			? GravitySim.ATMOS_PROFILE_SQUARED : GravitySim.ATMOS_PROFILE_LINEAR;
		probeSim.setCollector(false, drag, profile, density);
		probeStrengths.fill(0);
		if (strengths) {
			const lim = Math.min(strengths.length, probeStrengths.length);
			for (let i = 0; i < lim; i++) {
				probeStrengths[i] = !mask || mask[i] ? strengths[i] : 0;
			}
		}
		probeSim.invalidateField();
		probeSim.setField(extent, trade.planetR, probeStrengths, probeFill, true);
		if (probeSim.precalc) GravitySim.readyPrecalc(probeSim);
		return probeSim;
	}

	function periodicDist(world, trade, a, b) {
		if (a < 0 || b < 0) return Infinity;
		let dx = trade.planetX[b] - trade.planetX[a];
		let dy = trade.planetY[b] - trade.planetY[a];
		if (world && world.periodic) {
			dx = GravitySim.minImage(dx, world.width);
			dy = GravitySim.minImage(dy, world.height);
		}
		return Math.hypot(dx, dy);
	}

	function makeKey(seed, periodic, mask, strengths, gs, fs, tradeT, market, sourceSim) {
		let h = Math.imul((seed >>> 0) ^ (periodic ? 0x9e37 : 0x1357), 0x01000193) >>> 0;
		h = Math.imul(h ^ Math.round(gs * 1000), 0x01000193) >>> 0;
		h = Math.imul(h ^ Math.round(fs * 1000), 0x85ebca6b) >>> 0;
		h = Math.imul(h ^ Math.round((tradeT || 0) * 120), 0x01000193) >>> 0;
		if (sourceSim) {
			h = Math.imul(h ^ Math.round(sourceSim.worldW), 0x01000193) >>> 0;
			h = Math.imul(h ^ Math.round(sourceSim.worldH), 0x01000193) >>> 0;
			h = Math.imul(h ^ (sourceSim.precalc ? 1 : 0), 0x01000193) >>> 0;
			const drag = Number.isFinite(sourceSim.atmosDrag) ? sourceSim.atmosDrag : 1;
			const density = Number.isFinite(sourceSim.atmosDensity) ? sourceSim.atmosDensity : 1;
			const profile = sourceSim.atmosProfile === GravitySim.ATMOS_PROFILE_SQUARED ? 1 : 0;
			h = Math.imul(h ^ (Math.round(drag * 1000) * 4 + profile), 0x01000193) >>> 0;
			h = Math.imul(h ^ Math.round(density * 1000), 0x85ebca6b) >>> 0;
			h = Math.imul(h ^ (sourceSim.atmosR ? 1 : 0) ^ (sourceSim.gasR ? 2 : 0), 0x01000193) >>> 0;
		}
		const atmosR = sourceSim ? sourceSim.atmosR : null;
		const gasR = sourceSim ? sourceSim.gasR : null;
		const capPlanet = market ? market.capitalPlanet : -1;
		const arfPlanet = market ? market.arfPlanet : -1;
		h = Math.imul(h ^ (((capPlanet + 2) << 8) ^ (arfPlanet + 2)), 0x85ebca6b) >>> 0;
		for (let p = 0; p < OrbitWorld.PLANETS; p++) {
			const m = !mask || mask[p] ? 1 : 0;
			if (!m) continue;
			const g = strengths ? Math.round(strengths[p] * 10000) | 0 : 10000;
			const role = market ? ((market.star[p] ? 1 : 0) | (market.empty[p] ? 2 : 0)) : 0;
			h = Math.imul(h ^ ((p + 1) * 257 + g * 4 + role), 0x01000193) >>> 0;
			if (atmosR && p < atmosR.length && atmosR[p] > 0) {
				h = Math.imul(h ^ ((p + 1) * 131 + Math.round(atmosR[p] * 100)), 0x01000193) >>> 0;
			}
			if (gasR && p < gasR.length && gasR[p] > 0) {
				h = Math.imul(h ^ ((p + 1) * 193 + Math.round(gasR[p] * 100)), 0x85ebca6b) >>> 0;
			}
		}
		return seed + ':' + (periodic ? 'p' : 'c') + ':' + (h >>> 0);
	}

	function starterShipMass() {
		const ship = {
			hold: OrbitTech.HOLDS[0],
			engine: null,
			tank: OrbitTech.TANKS[0],
			obs: OrbitTech.OBS[1],
			cargoTons: 0,
			fuelKg: 0,
			colonyKit: false
		};
		return OrbitTech.shipMass(ship, 0);
	}

	function createEntry(planet, g, distCap, speedCap, minExitKwh, nearestLight, nearestLightDist,
		isCapital, catapultTier) {
		return {
			planet,
			g,
			isCapital: Boolean(isCapital),
			catapultTier: catapultTier || 1,
			distCapital: distCap,
			speedCap,
			liftMargin: Math.max(0, speedCap - GravitySim.SPEED_MIN),
			minExitKwh,
			nearestLight,
			nearestLightDist,
			scanned: false,
			pass: 0,
			rayCursor: 0,
			reachableCount: 0,
			settledReachCount: 0,
			flybyCount: 0,
			escapeBearings: 0,
			reachable: [],
			flybyOnly: [],
			bestShot: null
		};
	}

	function flushScratchToEntry(state, entry) {
		const p = entry.planet;
		const mask = state.mask;
		const market = state.market;
		entry.reachable.length = 0;
		entry.flybyOnly.length = 0;
		let settledCount = 0;
		for (let q = 0; q < OrbitWorld.PLANETS; q++) {
			if (q === p || (mask && !mask[q])) continue;
			if (hitScratch[q]) {
				entry.reachable.push(q);
				if (!market || (!market.empty[q] && !market.star[q])) settledCount++;
			} else if (flyScratch[q]) {
				entry.flybyOnly.push(q);
			}
		}
		entry.reachableCount = entry.reachable.length;
		entry.settledReachCount = settledCount;
		entry.flybyCount = entry.flybyOnly.length;
	}

	/* Returns true when `entry` finishes `passIndex`; false if interrupted by
	 * `deadline` with `entry.rayCursor` saved so the next slice resumes cleanly. */
	function scanPlanetPass(state, entry, passIndex, deadline) {
		const sim = state.sim;
		const market = state.market;
		const mask = state.mask;
		const p = entry.planet;
		const cap = entry.speedCap;
		const totalRays = SPEEDS * ANGLES;
		if (cap < GravitySim.SPEED_MIN + 1e-9) {
			entry.rayCursor = 0;
			entry.scanned = true;
			entry.pass = passIndex + 1;
			return true;
		}
		hitScratch.fill(0);
		flyScratch.fill(0);
		for (let i = 0; i < entry.reachable.length; i++) hitScratch[entry.reachable[i]] = 1;
		for (let i = 0; i < entry.flybyOnly.length; i++) flyScratch[entry.flybyOnly[i]] = 1;

		const span = Math.max(0, cap - GravitySim.SPEED_MIN);
		const phaseOff = passIndex === 0 ? 0 : (TAU / (ANGLES * 2));
		let bestScore = entry.bestShot ? entry.bestShot.score : -Infinity;
		let escapes = entry.escapeBearings;
		let ray = entry.rayCursor || 0;

		while (ray < totalRays) {
			const si = Math.floor(ray / ANGLES);
			const ai = ray - si * ANGLES;
			const frac = SPEEDS === 1 ? 1 : (si + 1) / SPEEDS;
			const speed = GravitySim.SPEED_MIN + span * (0.25 + 0.75 * frac);
			const speedU = GravityGame.speedUnits(speed);
			const snapSpeed = GravityGame.speedOf(speedU);
			const rawAngle = (ai / ANGLES) * TAU + phaseOff;
			const angleU = GravityGame.angleUnits(rawAngle % TAU);
			const snapAngle = GravityGame.angleOf(angleU);
			sim.predictFast(p, snapAngle, snapSpeed, HORIZON);
			const endBody = sim.predReason === GravitySim.END_IMPACT ? sim.predBody : -1;
			if (endBody !== p) escapes += 1;
			for (let k = 0; k < sim.predLogCount; k++) {
				const v = sim.predLogPlanet[k];
				if (v >= 0 && v !== p && (!mask || mask[v])) flyScratch[v] = 1;
			}
			if (endBody >= 0 && endBody !== p && (!mask || mask[endBody])) {
				if (!market || !market.star[endBody]) {
					hitScratch[endBody] = 1;
					const settled = !market || (!market.empty[endBody] && !market.star[endBody]);
					const destG = state.strengths ? state.strengths[endBody] : 1;
					const score = (settled ? 10 : 2) - Math.max(0, destG - 0.8) * 2.5 +
						sim.predLogCount * 0.6 - sim.predSteps * 0.0002;
					if (score > bestScore) {
						bestScore = score;
						entry.bestShot = {
							origin: p,
							body: endBody,
							angleU,
							speedU,
							steps: sim.predSteps,
							length: Math.round(sim.predLength),
							flybys: sim.predLogCount,
							settled,
							score
						};
					}
				}
			}
			ray += 1;
			if (deadline !== Infinity && ray < totalRays && nowMs() >= deadline) {
				entry.escapeBearings = escapes;
				entry.rayCursor = ray;
				flushScratchToEntry(state, entry);
				return false;
			}
		}

		entry.escapeBearings = escapes;
		entry.rayCursor = 0;
		flushScratchToEntry(state, entry);
		entry.scanned = true;
		entry.pass = passIndex + 1;
		return true;
	}

	function create(opts) {
		const liveTrade = opts.trade;
		const world = opts.world || (liveTrade && liveTrade.world);
		const liveMarket = opts.market || null;
		const mask = opts.mask || null;
		const sourceSim = opts.sim || null;
		const strengths = opts.strengths || null;
		const gs = sourceSim && Number.isFinite(sourceSim.gravityScale) ? sourceSim.gravityScale : 1;
		const fs = sourceSim && Number.isFinite(sourceSim.forceScale) ? sourceSim.forceScale : 1;
		const periodic = Boolean(sourceSim ? sourceSim.periodic : (world && world.periodic));
		const tradeT = liveTrade && Number.isFinite(liveTrade.t) ? liveTrade.t : 0;
		const key = makeKey(world ? world.seed : 1, periodic, mask, strengths, gs, fs, tradeT, liveMarket, sourceSim);
		const hit = cache.get(key);
		if (hit && !opts.fresh) return hit;

		/* A sliced fan must describe one field even if the live world moves or a
		 * colony changes while it is in progress. */
		const trade = {
			world, periodic: liveTrade.periodic, t: tradeT, planetCount: liveTrade.planetCount,
			planetX: liveTrade.planetX.slice(), planetY: liveTrade.planetY.slice(),
			planetR: liveTrade.planetR.slice(), orbitRX: liveTrade.orbitRX.slice(),
			orbitRY: liveTrade.orbitRY.slice(), orbitTiltCos: liveTrade.orbitTiltCos.slice(),
			orbitTiltSin: liveTrade.orbitTiltSin.slice()
		};
		const market = liveMarket ? {
			capitalPlanet: liveMarket.capitalPlanet, arfPlanet: liveMarket.arfPlanet,
			star: liveMarket.star.slice(), empty: liveMarket.empty.slice()
		} : null;
		const sim = ensureProbe(trade, sourceSim, strengths, mask);
		const mass = starterShipMass();
		const cat = OrbitTech.CATAPULTS[0];
		const bat = OrbitTech.BATTERIES[0];
		const capPlanet = market && market.capitalPlanet >= 0
			? market.capitalPlanet : (world ? world.capitalPlanet : -1);
		const arfPlanet = market && market.arfPlanet >= 0
			? market.arfPlanet : (world ? world.arfPlanet : -1);
		const minKwh = OrbitTech.launchEnergy(mass, cat, GravitySim.SPEED_MIN);
		const rawCap = OrbitTech.speedLimit(bat.capacity, mass, cat, fs);
		const speedCap = Math.min(GravitySim.SPEED_MAX, rawCap);

		const candidates = [];
		const byPlanet = new Array(OrbitWorld.PLANETS).fill(null);
		const settledNormal = [];
		for (let p = 0; p < OrbitWorld.PLANETS; p++) {
			if (mask && !mask[p]) continue;
			if (p >= (world ? world.planetCount : OrbitWorld.PLANETS)) continue;
			if (market && (market.star[p] || market.empty[p])) continue;
			if (p === capPlanet || p === arfPlanet) continue;
			settledNormal.push(p);
		}

		for (let i = 0; i < settledNormal.length; i++) {
			const p = settledNormal[i];
			const g = strengths ? strengths[p] : GravityGame.planetGravity(world.seed, p);
			const distCap = periodicDist(world, trade, capPlanet, p);
			let nearId = -1;
			let nearDist = Infinity;
			for (let j = 0; j < settledNormal.length; j++) {
				const q = settledNormal[j];
				if (q === p) continue;
				const qg = strengths ? strengths[q] : GravityGame.planetGravity(world.seed, q);
				if (qg > LIGHT_G_MAX) continue;
				const d = periodicDist(world, trade, p, q);
				if (d < nearDist) {
					nearDist = d;
					nearId = q;
				}
			}
			const entry = createEntry(p, g, distCap, speedCap, minKwh, nearId, nearDist);
			candidates.push(entry);
			byPlanet[p] = entry;
		}

		/* Also include Capital launch reachability so players/bots know what
		 * the free Capital EMC-3 reaches on turn 1 */
		let capitalEntry = null;
		if (capPlanet >= 0 && (!mask || mask[capPlanet])) {
			const capRail = GravityGame.CAPITAL_PAD;
			const capSpeed = Math.min(GravitySim.SPEED_MAX,
				OrbitTech.speedLimit(capRail.battery.capacity, mass, capRail.catapult, fs));
			capitalEntry = createEntry(capPlanet, strengths ? strengths[capPlanet] : 1, 0,
				capSpeed, 0, -1, Infinity, true, capRail.catapult.tier);
			byPlanet[capPlanet] = capitalEntry;
		}

		/* Order settled candidates low-gravity first, then distance to Capital,
		 * then seeded tie-break (`0.8.21` §2 & §3). */
		const seed = world ? (world.seed >>> 0) : 1;
		candidates.sort((a, b) => {
			if (Math.abs(a.g - b.g) > 1e-6) return a.g - b.g;
			if (Math.abs(a.distCapital - b.distCapital) > 1e-3) return a.distCapital - b.distCapital;
			return OrbitWorld.hashBits(seed, a.planet, 0x455310) -
				OrbitWorld.hashBits(seed, b.planet, 0x455310) || (a.planet - b.planet);
		});

		const queue = capitalEntry ? [capitalEntry, ...candidates] : candidates.slice();
		const atmosCfg = atmosphereConfigOf(sourceSim);
		const probeConfig = {
			worldW: sim.worldW, worldH: sim.worldH, periodic: sim.periodic,
			precalc: sim.precalc, gravityScale: gs, forceScale: fs,
			atmosR: atmosCfg.atmosR, gasR: atmosCfg.gasR,
			atmosDrag: atmosCfg.atmosDrag, atmosDensity: atmosCfg.atmosDensity,
			atmosProfile: atmosCfg.atmosProfile
		};
		function activateProbe() {
			if (probeOwner === state) return;
			state.sim = ensureProbe(state.trade, probeConfig, state.strengths, state.mask);
			probeOwner = state;
		}
		function targetPasses(item) {
			return item === capitalEntry || item.g <= LIGHT_G_MAX ? state.maxPasses : 1;
		}
		const state = {
			key,
			seed,
			sim,
			trade,
			world,
			market,
			mask: mask ? mask.slice() : null,
			strengths: strengths ? Float64Array.from(strengths) : null,
			candidates,
			capital: capitalEntry,
			capitalEntry,
			byPlanet,
			cursor: 0,
			pass: 0,
			maxPasses: 2,
			done: queue.length === 0,
			step(budgetMs) {
				if (state.done) return true;
				const limit = budgetMs === undefined ? 4 : budgetMs;
				const deadline = nowMs() + Math.max(0, limit);
				activateProbe();
				do {
					if (state.cursor >= queue.length) {
						state.pass += 1;
						if (state.pass >= state.maxPasses) {
							state.done = true;
							break;
						}
						state.cursor = 0;
					}
					const item = queue[state.cursor];
					if (item.pass > state.pass || (state.pass > 0 && targetPasses(item) <= state.pass)) {
						state.cursor += 1;
						continue;
					}
					if (!scanPlanetPass(state, item, state.pass, deadline)) break;
					state.cursor += 1;
				} while (!state.done && nowMs() < deadline);
				return state.done;
			},
			/* `planet` has every pass it gets (or is not a candidate) */
			complete(planet) {
				const item = byPlanet[planet];
				return !item || item.pass >= targetPasses(item);
			},
			/* one budgeted slice of `planet` alone, ahead of the queue; true
			 * once it is complete. The result does not depend on the slicing. */
			stepPlanet(planet, budgetMs) {
				const item = byPlanet[planet];
				if (state.complete(planet)) return true;
				const deadline = nowMs() + Math.max(0, budgetMs);
				activateProbe();
				while (scanPlanetPass(state, item, item.pass, deadline)) {
					if (item.pass >= targetPasses(item)) return true;
					if (nowMs() >= deadline) return false;
				}
				return false;
			},
			ensurePlanet(planet) {
				state.stepPlanet(planet, Infinity);
				return byPlanet[planet] || null;
			},
			drain() {
				while (!state.done) state.step(50);
				return state;
			},
			entryFor(planet) {
				return byPlanet[planet] || null;
			},
			progress() {
				const total = queue.length * state.maxPasses;
				if (total <= 0 || state.done) return 1;
				const cur = state.cursor < queue.length ? queue[state.cursor] : null;
				const sub = cur && cur.rayCursor > 0 ? cur.rayCursor / (SPEEDS * ANGLES) : 0;
				return Math.min(1, (state.pass * queue.length + state.cursor + sub) / total);
			}
		};

		probeOwner = state;
		cache.set(key, state);
		if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
		return state;
	}

	function clearCache() {
		cache.clear();
		probeOwner = null;
	}

	const ExplorerScan = {
		ANGLES,
		SPEEDS,
		LIGHT_G_MAX,
		create,
		clearCache
	};

	if (typeof module !== 'undefined' && module.exports) module.exports = ExplorerScan;
	else root.ExplorerScan = ExplorerScan;
})(typeof globalThis !== 'undefined' ? globalThis : this);
