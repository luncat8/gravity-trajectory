/*
 * Career assets: the exit probe and reach, gear and research choice, site and
 * pad values, the next pad to claim.
 * not here: buying and upgrading → bot_career_shop.js
 *
 * Part of GravityBot (load order: PARTS in gravity_bot.js).
 */
(typeof module !== 'undefined' && module.exports
	? attach => { module.exports = attach; }
	: attach => globalThis.GravityBot.part('bot_career_assets.js', attach)
)(function (GravityBot, inner) {
	'use strict';
	const {
		GravitySim, GravityGame, OrbitWorld, OrbitTech, END_IMPACT, TAU, CAREER_EXIT_CACHE_WAYS,
		CAREER_REACH_VALUE, CAREER_PURSE_RESERVE, careerRefundEscrow, careerTraceIndex
	} = inner;

	const CAREER_EXIT_ANGLES = 16;
	const CAREER_EXIT_SPEED_FRACTIONS = [0.75, 1];
	const CAREER_EXIT_BARRIER_ANGLES = 32;
	const CAREER_EXIT_BARRIER_FRACS = [0.25, 0.5, 0.75, 0.9, 0.97];
	/* Conservative factor for discrete Euler DT and finite circle sampling on
	 * the static potential-barrier lower bound (0.8.33). */
	const CAREER_EXIT_BARRIER_SAFE = 0.95;
	const CAREER_NETWORK_PAD_VALUE = 4;
	/* A well that needs a stronger first rail is a more expensive claim. */
	const CAREER_STEEP_PAD_VALUE = 2;
	const CAREER_GRAVITY_COST = 1.5;
	const CAREER_SITE_BONUS = 0.5;

	/* --- solo career controller ---------------------------------------- */

	const RESEARCH_BRIDGE_RAIL = [52, 0.67];
	const RESEARCH_LIGHT_TANK = [50, 0.45];
	const RESEARCH_LIGHT_ENGINE = [16, 0.85];

	/* Lowest rung above `current` across both the stock table and unlocked
	 * prototypes, breaking ties on cheaper build cost. */
	function careerNextItem(career, kind, table, current) {
		const minTier = current === null ? -Infinity : current.tier;
		let best = null;
		for (let i = 0; i < table.length; i++) {
			const item = table[i];
			if (item.tier <= minTier) continue;
			if (!best || item.tier < best.tier ||
				(item.tier === best.tier && item.buildCost < best.buildCost)) best = item;
		}
		const protos = career.prototypes ? career.prototypes[kind] : null;
		for (let i = 0; protos && i < protos.length; i++) {
			const item = protos[i];
			if (item.tier <= minTier) continue;
			if (!best || item.tier < best.tier ||
				(item.tier === best.tier && item.buildCost < best.buildCost)) best = item;
		}
		return best;
	}

	function careerPrice(career, item) {
		return career.cheat === GravityGame.CHEAT_COMMUNISM ? 0 : (item.buildCost ?? item.cost);
	}

	function maskChangedSince(snap, wasNull, nextMask, cap) {
		if (!nextMask) return !wasNull;
		if (wasNull) return true;
		for (let i = 0; i < cap; i++) {
			if (snap[i] !== nextMask[i]) return true;
		}
		return false;
	}

	function saveMaskSnap(snap, nextMask, cap) {
		if (!nextMask) return true;
		for (let i = 0; i < cap; i++) snap[i] = nextMask[i];
		return false;
	}

	function strengthsDiffer(a, b, count) {
		if (!a || !b) return a !== b;
		for (let i = 0; i < count; i++) {
			if (a[i] !== b[i]) return true;
		}
		return false;
	}

	function coordsDiffer(ax, ay, bx, by, count) {
		for (let i = 0; i < count; i++) {
			if (ax[i] !== bx[i] || ay[i] !== by[i]) return true;
		}
		return false;
	}

	GravityBot.prototype.prepareCareerExitProbe = function (sourceSim) {
		if (!sourceSim) sourceSim = this.probe;
		const srcW = sourceSim.worldW || OrbitWorld.WORLD_W;
		const srcH = sourceSim.worldH || OrbitWorld.WORLD_H;
		if (this.exitProbe.worldW !== srcW || this.exitProbe.worldH !== srcH) {
			this.exitProbe = new GravitySim(srcW, srcH);
			this.departureSourceSim = null;
		}
		const cold = this.departureSourceSim === null;
		this.departureSourceSim = sourceSim;
		if (!this._exitMaskSnap) {
			this._exitMaskSnap = new Uint8Array(GravitySim.MAX_BODIES);
			this._exitMaskWasNull = true;
			this._exitStrengthSnap = new Float64Array(GravitySim.MAX_BODIES);
		}
		const sim = this.exitProbe;
		/* a source may be a plain geometry stub (benches): it flies at reach 1 */
		if (sourceSim.syncObsReach) sourceSim.syncObsReach();
		const reach = sourceSim.obsReach || 1;
		const periodicChanged = sim.periodic !== Boolean(sourceSim.periodic);
		sim.setPeriodic(sourceSim.periodic, sourceSim);
		/* the exit probe mirrors the source's numerical law: with precalc on it
		 * adopts the owner's grid snapshot instead of re-solving the field */
		sim.setPrecalc(sourceSim.precalc, sourceSim);
		sim.fieldT = sourceSim.fieldT;
		sim.fieldRate = sourceSim.fieldRate;
		sim.setScales(sourceSim.gravityScale, sourceSim.forceScale);
		const cap = sourceSim.planetCapacity !== undefined
			? sourceSim.planetCapacity : sim.planetCapacity;
		const planetsChanged = cold || periodicChanged ||
			sim.planetX !== sourceSim.planetX || sim.planetY !== sourceSim.planetY ||
			sim.planetR !== sourceSim.planetR || sim.planetCapacity !== cap ||
			sim.obsReach !== reach;
		if (planetsChanged) {
			if (sourceSim.planetCapacity !== undefined) sim.planetCapacity = sourceSim.planetCapacity;
			if (sourceSim.planetX) sim.planetX = sourceSim.planetX;
			if (sourceSim.planetY) sim.planetY = sourceSim.planetY;
			if (sourceSim.planetR) sim.planetR = sourceSim.planetR;
			/* the fitted ellipses carry the source ship's OBS reach */
			sim.obsReach = reach;
			sim.orbitRX = sourceSim.orbitRX;
			sim.orbitRY = sourceSim.orbitRY;
			sim.tiltCos = sourceSim.tiltCos;
			sim.tiltSin = sourceSim.tiltSin;
			if (sourceSim.sysCos) sim.sysCos.set(sourceSim.sysCos);
			if (sourceSim.sysSin) sim.sysSin.set(sourceSim.sysSin);
			if (sourceSim.sysInvRX) sim.sysInvRX.set(sourceSim.sysInvRX);
			if (sourceSim.sysInvRY) sim.sysInvRY.set(sourceSim.sysInvRY);
			if (sourceSim.sysBoundR2) sim.sysBoundR2.set(sourceSim.sysBoundR2);
			if (sourceSim.planetMinX !== undefined) sim.planetMinX = sourceSim.planetMinX;
			if (sourceSim.planetMaxX !== undefined) sim.planetMaxX = sourceSim.planetMaxX;
			if (sourceSim.planetMinY !== undefined) sim.planetMinY = sourceSim.planetMinY;
			if (sourceSim.planetMaxY !== undefined) sim.planetMaxY = sourceSim.planetMaxY;
		}
		/* the report scale is the world's live table: share it, never copy */
		if (sourceSim.sysScale2) sim.sysScale2 = sourceSim.sysScale2;
		const maskDiff = cold || maskChangedSince(this._exitMaskSnap,
			this._exitMaskWasNull, sourceSim.planetMask, cap);
		if (planetsChanged || maskDiff) {
			this._exitMaskWasNull = saveMaskSnap(this._exitMaskSnap, sourceSim.planetMask, cap);
			sim.setPlanetMask(sourceSim.planetMask);
			this._exitStampValid = false;
		}
		let srcCount = sourceSim.bodyCount;
		if (sourceSim.bodyR && srcCount <= sourceSim.bodyR.length) {
			while (srcCount > 0 && sourceSim.bodyR[srcCount - 1] === 0) srcCount--;
		}
		let fieldDiff = cold || periodicChanged || sim.bodyCount !== srcCount ||
			sim.fieldStatic !== sourceSim.fieldStatic ||
			strengthsDiffer(this._exitStrengthSnap, sourceSim.strength, srcCount);
		if (!fieldDiff && sourceSim.fillField &&
			(sourceSim.fillField !== sim.fillField || !sourceSim.fieldStatic || planetsChanged)) {
			sourceSim.fillField(sourceSim.fieldT, sim.velX, sim.velY, srcCount);
			if (coordsDiffer(sim.bodyX, sim.bodyY, sim.velX, sim.velY, srcCount)) {
				fieldDiff = true;
			}
		}
		if (fieldDiff || maskDiff) {
			for (let i = 0; i < srcCount; i++) this._exitStrengthSnap[i] = sourceSim.strength[i];
			const sharedStrength = sim.periodic && sim.periodicSource_ &&
				!strengthsDiffer(sim.periodicSource_.strength, sourceSim.strength, srcCount)
				? sim.periodicSource_.strength : sourceSim.strength;
			sim.setField(srcCount, sourceSim.bodyR, sharedStrength,
				sourceSim.fillField, sourceSim.fieldStatic);
			this.departureFieldVersion += 1;
			this._exitStampValid = false;
		} else if (!sim.fieldStatic) {
			sim.refreshField();
		}
		/* with the precalc law on, the exit probe samples a grid snapshot: drain
		 * the budgeted build/adoption to readiness before any trace flies */
		GravitySim.readyPrecalc(sim);
	};

	GravityBot.prototype.careerExitFieldStamp = function () {
		const sim = this.exitProbe;
		const trade = this.tradeSim;
		const seedVal = (trade ? trade.seed : this.seed) >>> 0;
		let snapRev = 0;
		if (sim.periodic && sim.fieldStatic) {
			const snap = sim.ensurePeriodicGrid();
			snapRev = snap ? snap.revision : 0;
		}
		/* the classic precalc identity (0.8.10): flag, grid geometry and
		 * snapshot revision folded into one value; 0 when the law does not
		 * apply. A not-ready grid (revision 0 under the flag) still differs
		 * from the direct law and from any ready snapshot. */
		let pgId = 0;
		if (sim.precalc && !sim.periodic && sim.fieldStatic) {
			const snap = sim.precalcGrid();
			const g = sim.precalcGeometry ? sim.precalcGeometry() : null;
			pgId = ((snap ? snap.revision : 0) * 1048576 +
				(g ? g.gridX * 1024 + g.gridY : 0)) | 0;
		}
		if (sim.fieldStatic && this._exitStampValid &&
			this._exitStampRev === snapRev &&
			this._exitStampPg === pgId &&
			this._exitStampGrav === sim.gravityScale &&
			this._exitStampSeed === seedVal) {
			return this._exitStampCached;
		}
		let stamp = 0x811c9dc5;
		stamp = Math.imul(stamp ^ sim.bodyCount, 0x01000193);
		stamp = Math.imul(stamp ^ this.departureFieldVersion, 0x01000193);
		stamp = Math.imul(stamp ^ (sim.fieldStatic ? 1 : 0), 0x01000193);
		for (let i = 0; i < sim.bodyCount; i++) {
			stamp = Math.imul(stamp ^ (Math.round(sim.strength[i] * 100) + i * 31), 0x01000193);
		}
		for (let i = 0; i < sim.planetCount; i++) {
			stamp = Math.imul(stamp ^ (sim.planetMask ? sim.planetMask[i] : 1), 0x01000193);
		}
		stamp = Math.imul(stamp ^ Math.round(sim.gravityScale * 100), 0x01000193);
		stamp = Math.imul(stamp ^ Math.round(sim.fieldRate * 1000), 0x01000193);
		stamp = Math.imul(stamp ^ seedVal, 0x01000193);
		if (sim.periodic) {
			stamp = Math.imul(stamp ^ 0x50455249, 0x01000193);
			stamp = Math.imul(stamp ^ Math.round(sim.worldW), 0x01000193);
			stamp = Math.imul(stamp ^ Math.round(sim.worldH), 0x01000193);
			if (sim.fieldStatic) {
				stamp = Math.imul(stamp ^ snapRev, 0x01000193);
			}
		} else if (sim.worldW !== OrbitWorld.WORLD_W || sim.worldH !== OrbitWorld.WORLD_H) {
			stamp = Math.imul(stamp ^ Math.round(sim.worldW), 0x01000193);
			stamp = Math.imul(stamp ^ Math.round(sim.worldH), 0x01000193);
		}
		stamp = Math.imul(stamp ^ pgId, 0x01000193);
		if (!sim.fieldStatic) stamp = Math.imul(stamp ^ Math.round(sim.fieldT * 120), 0x01000193);
		const out = stamp >>> 0;
		if (sim.fieldStatic) {
			this._exitStampValid = true;
			this._exitStampRev = snapRev;
			this._exitStampPg = pgId;
			this._exitStampGrav = sim.gravityScale;
			this._exitStampSeed = seedVal;
			this._exitStampCached = out;
		}
		return out;
	};

	/* The analytical escape model prices the summed softened wells at the
	 * impact surface; this relative error remains (spawn gap, field drift,
	 * integrator). The band claims 'clear' only above (1 + M)·escape and
	 * 'captured' only below (1 − M)·escape, so both claims stay sound inside
	 * the error bound and the corridor between them is exactly where
	 * careerDeparture must decide. Calibrated against exact exit checks in
	 * experiments/career_launch_profile_test.js. */
	const CAREER_EXIT_UNCERTAINTY = 0.15;

	/* Escape energy per unit mass at (x, y): the potential of `fieldAt`'s
	 * softened wells (its integral, not its gradient), so a heavy neighbour
	 * sitting on the departure side is priced before the margin applies. */
	function exitWellDepth(sim, x, y) {
		const mu = GravitySim.MU * sim.gravityScale *
			(sim.periodic ? GravitySim.PERIODIC_STRENGTH : 1);
		const halfW = sim.worldW * 0.5;
		const halfH = sim.worldH * 0.5;
		let depth = 0;
		for (let i = 0; i < sim.bodyCount; i++) {
			const s = sim.strength[i];
			if (s === 0) continue;
			let dx = sim.bodyX[i] - x;
			let dy = sim.bodyY[i] - y;
			if (sim.periodic) {
				/* same min-image sum as `fieldAt`; the torus seam never adds depth */
				if (dx < -halfW) dx += sim.worldW;
				else if (dx > halfW) dx -= sim.worldW;
				if (dy < -halfH) dy += sim.worldH;
				else if (dy > halfH) dy -= sim.worldH;
			}
			depth += mu * s / Math.sqrt(dx * dx + dy * dy + GravitySim.SOFT2);
		}
		return depth;
	}

	function careerWellEscape(sim, planet) {
		if (sim.periodic || sim.endless) return 0;
		const radius = sim.planetR[planet];
		const cx = sim.planetX[planet];
		const cy = sim.planetY[planet];
		let deepest = 0;
		for (let a = 0; a < CAREER_EXIT_ANGLES; a++) {
			const angle = (a + 0.5) / CAREER_EXIT_ANGLES * TAU;
			const depth = exitWellDepth(sim, cx + Math.cos(angle) * radius,
				cy + Math.sin(angle) * radius);
			if (depth > deepest) deepest = depth;
		}
		return deepest > 0 ? Math.sqrt(2 * deepest) : 0;
	}

	function fillLaunchProfile(out, escape, sim, mass, catapult, chargeKwh, forceScale, speed) {
		const limit = catapult
			? OrbitTech.speedLimit(chargeKwh, mass, catapult, forceScale) : 0;
		const energy = catapult
			? OrbitTech.launchEnergy(mass, catapult, speed) : Infinity;
		out.speedLimit = limit;
		out.energyKwh = energy;
		out.chargeMarginKwh = chargeKwh - energy;
		out.launchable = !!catapult && speed > 0 && speed <= limit + 1e-9;
		out.escapeSpeed = escape;
		out.exitNeedSpeed = escape * (1 + CAREER_EXIT_UNCERTAINTY);
		out.exitFloorSpeed = escape * (1 - CAREER_EXIT_UNCERTAINTY);
		out.exitMargin = speed - out.exitNeedSpeed;
		out.exitBand = sim.periodic || sim.endless ? 'boundary'
			: speed > 0 && speed >= out.exitNeedSpeed ? 'clear'
				: speed <= out.exitFloorSpeed ? 'captured' : 'boundary';
		return out;
	}

	/* Advisory launch profile (0.8.33): exact rail facts for this mass, charge
	 * and EMC, plus the conservative gravity/exit component of launching from
	 * `planet` toward `speed`. `exitBand` compares `speed` with the escape
	 * speed of the summed softened wells, worst-case over the exit bearings
	 * on the impact surface (slightly more demanding than the spawn circle):
	 * 'clear' only above the upper corridor edge, 'captured' only below the
	 * lower edge, 'boundary' between them must run the exact check. The bands
	 * price the wells, not reachability: 'clear' claims only that the launch
	 * is not captured (it never falls back to `planet`), and a 'captured' hop
	 * below escape speed can still land on a close neighbour — reaching any
	 * world stays `careerDeparture`'s fact. Periodic and endless fields have
	 * no calibrated escape model, so every query there is 'boundary'. Never a
	 * legal launch/exit fact, never a launch-book entry. */
	function careerLaunchProfile(out, sim, planet, mass, catapult, chargeKwh, forceScale, speed) {
		return fillLaunchProfile(out, careerWellEscape(sim, planet), sim, mass,
			catapult, chargeKwh, forceScale, speed);
	}

	GravityBot.careerLaunchProfile = careerLaunchProfile;
	GravityBot.CAREER_EXIT_UNCERTAINTY = CAREER_EXIT_UNCERTAINTY;
	GravityBot.CAREER_EXIT_BARRIER_SAFE = CAREER_EXIT_BARRIER_SAFE;

	/* Exact potential-barrier lower bound on the speed needed to cross a circle
	 * separating `planet` from every other active planet's impact disc on a
	 * static bounded or periodic FFT field. On a torus, minImage distances and
	 * `rb < min(W, H) * 0.5` keep the separating circle embedded in one
	 * fundamental domain while `snap.samplePhi` supplies the exact solved grid
	 * potential. Drag only removes energy, so any launch below
	 * `barrier * CAREER_EXIT_BARRIER_SAFE` cannot reach another planet and
	 * skips the 32-ray exit fan without approximation loss. */
	GravityBot.prototype.careerExitBarrier = function (planet, stamp) {
		const probe = this.exitProbe;
		if (!probe || !probe.fieldStatic || probe.endless ||
			probe.precalc || !probe.planetActive(planet)) return 0;
		const key = stamp === undefined ? this.careerExitFieldStamp() : stamp;
		if (this.careerBarrierValid[planet] && this.careerBarrierStamp[planet] === key) {
			return this.careerBarrierSpeed[planet];
		}
		const periodic = Boolean(probe.periodic);
		const snap = periodic ? probe.periodicGrid() : null;
		if (periodic && (!snap || typeof snap.samplePhi !== 'function')) return 0;
		const cx = probe.planetX[planet];
		const cy = probe.planetY[planet];
		const rSpawn = probe.planetR[planet] + GravitySim.SPAWN_GAP;
		const worldW = probe.worldW;
		const worldH = probe.worldH;
		const halfW = worldW * 0.5;
		const halfH = worldH * 0.5;
		const gs = probe.gravityScale;
		let minDist = Infinity;
		for (let q = 0; q < probe.planetCount; q++) {
			if (q === planet || !probe.planetActive(q)) continue;
			let dx = probe.planetX[q] - cx;
			let dy = probe.planetY[q] - cy;
			if (periodic) {
				if (dx < -halfW) dx += worldW; else if (dx > halfW) dx -= worldW;
				if (dy < -halfH) dy += worldH; else if (dy > halfH) dy -= worldH;
			}
			const d = Math.sqrt(dx * dx + dy * dy) - probe.planetR[q];
			if (d < minDist) minDist = d;
		}
		const rLimit = periodic ? Math.min(minDist, Math.min(halfW, halfH) * 0.99) : minDist;
		let bestV = 0;
		if (rLimit > rSpawn && Number.isFinite(rLimit)) {
			let startMin = Infinity;
			for (let a = 0; a < CAREER_EXIT_BARRIER_ANGLES; a++) {
				const angle = a / CAREER_EXIT_BARRIER_ANGLES * TAU;
				const px = cx + Math.cos(angle) * rSpawn;
				const py = cy + Math.sin(angle) * rSpawn;
				const d = snap ? -snap.samplePhi(px, py, gs) : exitWellDepth(probe, px, py);
				if (d < startMin) startMin = d;
			}
			for (let i = 0; i < probe.bodyCount; i++) {
				if (i === planet || probe.strength[i] === 0) continue;
				let dx = probe.bodyX[i] - cx;
				let dy = probe.bodyY[i] - cy;
				if (periodic) {
					if (dx < -halfW) dx += worldW; else if (dx > halfW) dx -= worldW;
					if (dy < -halfH) dy += worldH; else if (dy > halfH) dy -= worldH;
				}
				const len = Math.sqrt(dx * dx + dy * dy);
				if (len <= 0) continue;
				const px = cx + dx / len * rSpawn;
				const py = cy + dy / len * rSpawn;
				const d = snap ? -snap.samplePhi(px, py, gs) : exitWellDepth(probe, px, py);
				if (d < startMin) startMin = d;
			}
			const gap = rLimit - rSpawn;
			for (let f = 0; f < CAREER_EXIT_BARRIER_FRACS.length; f++) {
				const rb = rSpawn + gap * CAREER_EXIT_BARRIER_FRACS[f];
				let barMax = -Infinity;
				for (let a = 0; a < CAREER_EXIT_BARRIER_ANGLES; a++) {
					const angle = a / CAREER_EXIT_BARRIER_ANGLES * TAU;
					const px = cx + Math.cos(angle) * rb;
					const py = cy + Math.sin(angle) * rb;
					const d = snap ? -snap.samplePhi(px, py, gs) : exitWellDepth(probe, px, py);
					if (d > barMax) barMax = d;
				}
				for (let i = 0; i < probe.bodyCount; i++) {
					if (i === planet || probe.strength[i] <= 0) continue;
					let dx = probe.bodyX[i] - cx;
					let dy = probe.bodyY[i] - cy;
					if (periodic) {
						if (dx < -halfW) dx += worldW; else if (dx > halfW) dx -= worldW;
						if (dy < -halfH) dy += worldH; else if (dy > halfH) dy -= worldH;
					}
					const len = Math.sqrt(dx * dx + dy * dy);
					if (len <= 0) continue;
					const px = cx + dx / len * rb;
					const py = cy + dy / len * rb;
					const d = snap ? -snap.samplePhi(px, py, gs) : exitWellDepth(probe, px, py);
					if (d > barMax) barMax = d;
				}
				const diff = startMin - barMax;
				if (diff > 0) {
					const v = Math.sqrt(2 * diff);
					if (v > bestV) bestV = v;
				}
			}
		}
		this.careerBarrierValid[planet] = 1;
		this.careerBarrierStamp[planet] = key;
		this.careerBarrierSpeed[planet] = bestV;
		return bestV;
	};

	function careerProbeCacheSlot(caps, stamps, base, preferred, capU, stamp) {
		let reusable = -1;
		for (let way = 0; way < CAREER_EXIT_CACHE_WAYS; way++) {
			const slot = base + way;
			if (caps[slot] === capU && stamps[slot] === stamp) return slot;
			if (reusable < 0 && (caps[slot] < 0 || stamps[slot] !== stamp)) reusable = slot;
		}
		return reusable >= 0 ? reusable : preferred;
	}

	/* Sixteen bearings × two tiers (75 % of the cap, then the cap) keep one
	 * cached exit check cheap; the game's opening probe mirrors this law. */
	GravityBot.prototype.careerExitSpeed = function (planet, cap) {
		if (!Number.isFinite(cap) || !this.exitProbe.planetActive(planet)) return 0;
		const minU = GravitySim.SPEED_MIN * GravityGame.SPEED_STEPS;
		let capU = Math.floor(cap * GravityGame.SPEED_STEPS + 1e-9);
		const maxU = GravitySim.SPEED_MAX * GravityGame.SPEED_STEPS;
		if (capU > maxU) capU = maxU;
		if (capU < minU) return 0;
		const stamp = this.careerExitFieldStamp();
		const exitStats = this.careerActiveExitStats;
		const base = planet * CAREER_EXIT_CACHE_WAYS;
		const preferred = base + capU % CAREER_EXIT_CACHE_WAYS;
		const slot = careerProbeCacheSlot(this.careerExitCacheCap,
			this.careerExitCacheStamp, base, preferred, capU, stamp);
		if (this.careerExitCacheCap[slot] === capU &&
			this.careerExitCacheStamp[slot] === stamp) {
			if (exitStats) exitStats.exitCacheHits += 1;
			return this.careerExitCacheSpeed[slot];
		}
		const barrier = this.careerExitBarrier(planet, stamp);
		if (barrier > 0 && capU / GravityGame.SPEED_STEPS < barrier * CAREER_EXIT_BARRIER_SAFE) {
			this.careerExitCacheCap[slot] = capU;
			this.careerExitCacheStamp[slot] = stamp;
			this.careerExitCacheSpeed[slot] = 0;
			if (exitStats) exitStats.exitBarrierPrunes += 1;
			return 0;
		}
		if (exitStats) exitStats.exitCacheMisses += 1;

		let found = 0;
		let previous = -1;
		for (let f = 0; f < CAREER_EXIT_SPEED_FRACTIONS.length; f++) {
			/* 75 % of the cap first, the cap only where 75 % fails: a high-G
			 * world ends up probed at max (0.7.47 margin law) */
			const speedU = f === CAREER_EXIT_SPEED_FRACTIONS.length - 1
				? capU : Math.max(minU, Math.round(capU * CAREER_EXIT_SPEED_FRACTIONS[f]));
			if (speedU === previous) continue;
			previous = speedU;
			const speed = speedU / GravityGame.SPEED_STEPS;
			for (let a = 0; a < CAREER_EXIT_ANGLES; a++) {
				const angle = (a + 0.5) / CAREER_EXIT_ANGLES * TAU;
				this.exitProbe.predictFast(planet, angle, speed, GravityGame.CAP_SECONDS);
				if (exitStats) {
					exitStats.exitTraces += 1;
					exitStats.exitSteps += this.exitProbe.predSteps;
				}
				if (this.exitProbe.predReason !== END_IMPACT ||
					this.exitProbe.predBody < 0 || this.exitProbe.predBody === planet) continue;
				found = speed;
				break;
			}
			if (found > 0) break;
		}
		this.careerExitCacheCap[slot] = capU;
		this.careerExitCacheStamp[slot] = stamp;
		this.careerExitCacheSpeed[slot] = found;
		return found;
	};

	/* Distinct other systems one launch from `planet` reaches at `cap`: the
	 * breadth the pad adds to the network. A starter rail in a deep well leaves
	 * for one or two neighbours at best, which is why sunlight alone must not
	 * decide where an EMC is built. Same cache shape as the exit check. */
	GravityBot.prototype.careerReach = function (planet, cap) {
		if (!Number.isFinite(cap) || !this.exitProbe.planetActive(planet)) return 0;
		const minU = GravitySim.SPEED_MIN * GravityGame.SPEED_STEPS;
		let capU = Math.floor(cap * GravityGame.SPEED_STEPS + 1e-9);
		const maxU = GravitySim.SPEED_MAX * GravityGame.SPEED_STEPS;
		if (capU > maxU) capU = maxU;
		if (capU < minU) return 0;
		const stamp = this.careerExitFieldStamp();
		const base = planet * CAREER_EXIT_CACHE_WAYS;
		const preferred = base + capU % CAREER_EXIT_CACHE_WAYS;
		const slot = careerProbeCacheSlot(this.careerReachCacheCap,
			this.careerReachCacheStamp, base, preferred, capU, stamp);
		if (this.careerReachCacheCap[slot] === capU &&
			this.careerReachCacheStamp[slot] === stamp) return this.careerReachCacheCount[slot];
		const speed = capU / GravityGame.SPEED_STEPS;
		const mark = this.careerReachMark;
		mark.fill(0);
		const exitStats = this.careerActiveExitStats;
		let count = 0;
		for (let a = 0; a < CAREER_EXIT_ANGLES; a++) {
			const angle = (a + 0.5) / CAREER_EXIT_ANGLES * TAU;
			this.exitProbe.predictFast(planet, angle, speed, GravityGame.CAP_SECONDS);
			if (exitStats) exitStats.reachTraces += 1;
			if (this.exitProbe.predReason !== END_IMPACT) continue;
			const body = this.exitProbe.predBody;
			if (body < 0 || body === planet || mark[body]) continue;
			mark[body] = 1;
			count += 1;
		}
		this.careerReachCacheCap[slot] = capU;
		this.careerReachCacheStamp[slot] = stamp;
		this.careerReachCacheCount[slot] = count;
		return count;
	};

	GravityBot.prototype.careerArrivalMass = function (career, planet) {
		return GravityGame.careerArrivalMass(career, planet);
	};

	GravityBot.prototype.careerArrivalCharge = function (career, planet, flightSeconds) {
		return GravityGame.careerArrivalCharge(career, planet, flightSeconds);
	};

	GravityBot.prototype.careerDeparture = function (career, planet, cash, mass, sourceSim, condition, seekClaim, afterLanding = false, flightSeconds = 0, asFounded = false) {
		this.prepareCareerExitProbe(sourceSim || this.probe);
		return GravityGame.careerDeparture(this.careerExit, career, planet, cash, mass,
			this.exitProbe, condition, seekClaim, afterLanding, flightSeconds,
			this.careerExitFn, asFounded);
	};

	GravityBot.prototype.careerBuyGear = function (career, planet, kind, item, reserve, step, why) {
		const keep = (reserve || 0) + careerRefundEscrow(career);
		if (!item || career.ledger.purse + 1e-9 < careerPrice(career, item) + keep) return false;
		const fresh = kind === OrbitTech.KIND_CATAPULT && career.pads[planet].catapult === null;
		if (!GravityGame.buildGear(career, planet, kind, item)) return false;
		if (fresh) this.careerBuilds += 1;
		else this.careerUpgrades += 1;
		if (why) this.traceAdd(careerTraceIndex(career), 'gear', 'P' + planet + ' ' + item.id +
			' · ' + why + ' · −' + careerPrice(career, item).toFixed(2), step);
		return true;
	};

	/* R&D: unlock a mid-rung bridge rail when pads will need upgrades anywhere,
	 * and at HQ unlock + fit a lightweight composite tank + thruster kit. */
	GravityBot.prototype.careerResearch = function (career, sim, reserve) {
		if (career.ended !== GravityGame.CAREER_OPEN) return null;
		const keep = (reserve === undefined ? CAREER_PURSE_RESERVE : reserve) +
			careerRefundEscrow(career);
		if (GravityGame.prototypesOf(career, OrbitTech.KIND_CATAPULT).length === 0 &&
			(sim.forceScale < 0.85 || career.ship.hold.capacity >= 8)) {
			const fee = GravityGame.researchCost(career, OrbitTech.KIND_CATAPULT, RESEARCH_BRIDGE_RAIL);
			const proto = OrbitTech.catapultRecord('R', RESEARCH_BRIDGE_RAIL[0], RESEARCH_BRIDGE_RAIL[1]);
			if (career.ledger.purse + 1e-9 >= fee + careerPrice(career, proto) + keep) {
				const label = GravityGame.researchLabel(career);
				if (GravityGame.researchPoint(career, OrbitTech.KIND_CATAPULT, RESEARCH_BRIDGE_RAIL, label)) {
					this.careerResearches += 1;
					return OrbitTech.KIND_CATAPULT + ':' + label;
				}
			}
		}
		const researchBase = GravityGame.evacTarget(career);
		if (career.at < 0 || career.at !== researchBase) return null;
		if (career.ship.tank.tier === 0 &&
			GravityGame.prototypesOf(career, OrbitTech.KIND_TANK).length === 0) {
			const fee = GravityGame.researchCost(career, OrbitTech.KIND_TANK, RESEARCH_LIGHT_TANK);
			if (career.ledger.purse + 1e-9 >= fee + keep) {
				const label = GravityGame.researchLabel(career);
				if (GravityGame.researchPoint(career, OrbitTech.KIND_TANK, RESEARCH_LIGHT_TANK, label)) {
					GravityGame.installPart(career, OrbitTech.KIND_TANK,
						GravityGame.prototypeById(career, OrbitTech.KIND_TANK, label));
					this.careerResearches += 1;
					return OrbitTech.KIND_TANK + ':' + label;
				}
			}
		}
		if (career.ship.engine === null && career.ship.tank.fuelCap > 0 &&
			GravityGame.prototypesOf(career, OrbitTech.KIND_ENGINE).length === 0) {
			const fee = GravityGame.researchCost(career, OrbitTech.KIND_ENGINE, RESEARCH_LIGHT_ENGINE);
			if (career.ledger.purse + 1e-9 >= fee + keep) {
				const label = GravityGame.researchLabel(career);
				if (GravityGame.researchPoint(career, OrbitTech.KIND_ENGINE, RESEARCH_LIGHT_ENGINE, label)) {
					GravityGame.installPart(career, OrbitTech.KIND_ENGINE,
						GravityGame.prototypeById(career, OrbitTech.KIND_ENGINE, label));
					this.careerResearches += 1;
					return OrbitTech.KIND_ENGINE + ':' + label;
				}
			}
		}
		return null;
	};

	GravityBot.prototype.careerGravityCost = function (planet, sim = this.probe) {
		return Math.max(0, sim.strength[planet] * sim.gravityScale - 1) * CAREER_GRAVITY_COST;
	};

	/* Only called for a proven kit. The full-speed reach fan may miss the
	 * slower exit that careerDeparture found; that is still one neighbour. */
	GravityBot.prototype.careerSiteValue = function (career, planet, target, cap) {
		const reach = Math.max(1, this.careerReach(planet, cap));
		return career.light[planet] + reach * CAREER_REACH_VALUE +
			(planet === target ? CAREER_SITE_BONUS : 0);
	};

	/* Price the rail we would own, not the commercial ticket that may be the
	 * cheapest one-off exit. Use the same site valuation for a landing and a
	 * remote purchase, at the mass the kit actually has to launch.
	 * `careerClaimRaw` is the raw positive ownership benefit — the pad a rail
	 * opens plus its site worth — which a persona's property weight scales;
	 * the gravity penalty and the exit cost stay raw (0.8.2 §2). */
	GravityBot.prototype.careerClaimRaw = function (career, planet, target, departure, mass) {
		const cap = OrbitTech.speedLimit(departure.battery.capacity, mass, departure.catapult, this.exitProbe.forceScale);
		return (departure.canBuildStarter ? CAREER_NETWORK_PAD_VALUE : CAREER_STEEP_PAD_VALUE) +
			this.careerSiteValue(career, planet, target, cap);
	};

	GravityBot.prototype.careerClaimValue = function (career, planet, target, departure, mass) {
		return this.careerClaimRaw(career, planet, target, departure, mass) -
			this.careerGravityCost(planet, this.exitProbe) - departure.cost;
	};

	GravityBot.prototype.careerPadOffer = function (career, planet, cash, sim) {
		return this.careerDeparture(career, planet, cash, career.ship.mass, sim, undefined, true);
	};

	GravityBot.prototype.careerNextPad = function (career, cash = career.ledger.purse, sim = this.probe) {
		const target = career.contract >= 0 ? this.careerTarget(career) : -1;
		let best = -1;
		let bestValue = -Infinity;
		for (let p = 0; p < sim.planetCount; p++) {
			if (!sim.planetActive(p) || career.pads[p].catapult || this.careerContested(career, p) ||
				!GravityGame.planetBuildable(career, p)) continue;
			const exit = this.careerPadOffer(career, p, cash, sim);
			if (!exit.builds) continue;
			/* the persona's property weight ranks the same eligible offers;
			 * the eligibility fan and its budget are untouched (0.8.2 §3) */
			const value = this.careerPersona(career).property *
				this.careerClaimValue(career, p, target, exit, career.ship.mass);
			if (value <= bestValue) continue;
			best = p;
			bestValue = value;
		}
		return best;
	};

	Object.assign(inner, {
		careerNextItem, careerPrice, careerWellEscape, fillLaunchProfile, careerLaunchProfile
	});
});
