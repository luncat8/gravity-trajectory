/*
 * The shared sport race: its state, announce, close, expire, hold steps,
 * and settlement.
 * not here: the board slot it occupies → game_contracts.js
 *
 * Part of GravityGame (load order: PARTS in gravity_game.js).
 */
(typeof module !== 'undefined' && module.exports
	? attach => { module.exports = attach; }
	: attach => globalThis.GravityGame.part('game_sport.js', attach)
)(function (GravityGame, inner) {
	'use strict';
	const {
		GravitySim, OrbitWorld, OrbitEcon, CAREER, COMPETE_SLOT, SPORT_LENGTH, SPORT_MAXDIST,
		TASK_NONE, TASK_COMPETE, TASK_ACCEPTED, CAREER_OPEN, SALT_TASK, clearTask, draw01, round2,
		pay, colonyInPlay, planetInPlay
	} = inner;

	/* the shared race (0.7.41): one galaxy-wide event announced on a board
	 * refresh, `ANNOUNCE_SEC` of countdown before the starting gun, and a
	 * `COMPETE_ENTRY` stake every entrant pays into the prize pool */
	const ANNOUNCE_SEC = 45;

	/* --- the shared sport event (0.7.41) ----------------------------------- */

	/*
	 * One galaxy-wide competition lives on `galaxy.sport` and mirrors itself
	 * into every company's `COMPETE_SLOT` (the shape `MEDIC_SLOT` already uses
	 * across actors), so player and rivals see the same race. The event record
	 * owns the money (pool, entry masks); the mirror task carries the offer a
	 * shot prices against. Headless careers without a galaxy race on their own
	 * `career.sport` through `sportStateOf`.
	 */

	function sportStateOf(career) {
		return career.galaxy ? career.galaxy.sport : career.sport;
	}

	/* one draw from the event's own stream: the galaxy's, or the solo career's
	 * task stream — announce and close draws never touch the careers' own rolls */
	function sportDraw(career) {
		const galaxy = career.galaxy;
		if (!galaxy) return draw01(career, SALT_TASK);
		galaxy.sportSerial += 1;
		return OrbitWorld.hashBits(galaxy.seed, galaxy.sportSerial, SALT_TASK) / 4294967296;
	}

	/* mirror the shared event into one company's slot: the event owns kind,
	 * planet, length/farthest, window and pool; the company keeps its own
	 * entry state */
	function syncSportSlot(career, sport) {
		const task = career.tasks[COMPETE_SLOT];
		if (sport.kind === TASK_NONE) {
			clearTask(task);
			return;
		}
		task.kind = TASK_COMPETE;
		task.planet = sport.planet;
		task.discipline = sport.discipline;
		task.minLength = sport.minLength;
		task.minFarthest = sport.minFarthest;
		task.variant = sport.variant;
		task.reward = sport.pool;
		task.startsAt = sport.startsAt;
		task.deadline = sport.deadline;
	}

	function syncSportMirrors(career) {
		const sport = sportStateOf(career);
		const galaxy = career.galaxy;
		const count = galaxy ? galaxy.actors.length : 1;
		for (let i = 0; i < count; i++) {
			syncSportSlot(galaxy ? galaxy.actors[i] : career, sport);
		}
	}

	/* a rival's entry (or a fresh event) changed the shared offer behind the
	 * company's rendered board row */
	function sportMirrorStale(career) {
		const sport = sportStateOf(career);
		const task = career.tasks[COMPETE_SLOT];
		if (sport.kind !== task.kind) return true;
		return sport.kind === TASK_COMPETE &&
			(task.reward !== sport.pool || task.startsAt !== sport.startsAt ||
				task.deadline !== sport.deadline || task.planet !== sport.planet ||
				task.discipline !== sport.discipline || task.variant !== sport.variant ||
				task.minLength !== sport.minLength || task.minFarthest !== sport.minFarthest);
	}

	/* the race planet: a colonized, in-play planet with people still on it */
	function sportPlanetDraw(career, trade) {
		const colonies = trade && trade.colonies;
		const count = colonies ? colonies.length : 0;
		if (count < 1) return -1;
		const pick = Math.floor(sportDraw(career) * count);
		for (let k = 0; k < count; k++) {
			const colony = colonies[(pick + k) % count];
			if (!colonyInPlay(career, colony) || OrbitEcon.isAbandoned(colony)) continue;
			return colony.planet;
		}
		return -1;
	}

	/* Unlike odometer length, displacement is bounded on a wrapped map. Size
	 * the bar from the active map's spread, not the length race's 1500–3000 px. */
	function sportFarthestBar(career, trade, planet) {
		let spread = 0;
		for (let p = 0; p < trade.planetCount; p++) {
			if (!planetInPlay(career, p)) continue;
			let dx = trade.planetX[p] - trade.planetX[planet];
			let dy = trade.planetY[p] - trade.planetY[planet];
			if (trade.periodic) {
				dx = GravitySim.minImage(dx, trade.worldW);
				dy = GravitySim.minImage(dy, trade.worldH);
			}
			spread = Math.max(spread, Math.hypot(dx, dy));
		}
		return Math.max(1, Math.floor(spread * (0.35 + 0.3 * sportDraw(career)) / 50)) * 50;
	}

	/* announce the next event on a board refresh once the idle wait drawn at the
	 * last close has run out — a timed gate, not a per-refresh roll, so the
	 * race cadence follows the world clock and not how often companies land */
	function announceSport(career, trade, step) {
		const sport = sportStateOf(career);
		if (sport.kind !== TASK_NONE || step < sport.nextAt) return;
		const planet = sportPlanetDraw(career, trade);
		if (planet < 0) return;
		sport.kind = TASK_COMPETE;
		sport.serial += 1;
		/* the discipline and, for a max-distance event, the variant come from
		 * the event's own draw (0.8.1 §7): a length race or a farthest race,
		 * the latter either EMC-return or IMP-land-far */
		const roll = sportDraw(career);
		sport.discipline = roll < CAREER.maxdistShare ? SPORT_MAXDIST : SPORT_LENGTH;
		if (sport.discipline === SPORT_MAXDIST) {
			sport.variant = sportDraw(career) < 0.5 ? 'emc-return' : 'imp-landfar';
			sport.minFarthest = sportFarthestBar(career, trade, planet);
			sport.minLength = 0;
		} else {
			sport.variant = '';
			sport.minFarthest = 0;
			sport.minLength = Math.round((CAREER.competeMinPx +
				sportDraw(career) * CAREER.competeSpanPx) / 50) * 50;
		}
		sport.planet = planet;
		sport.baseReward = round2(CAREER.competeBase + sportDraw(career) * CAREER.competeSpan);
		sport.pool = sport.baseReward;
		sport.startsAt = step + Math.round(ANNOUNCE_SEC / GravitySim.DT);
		sport.deadline = sport.startsAt + Math.round(CAREER.competeSec / GravitySim.DT);
		sport.enteredMask = 0;
		sport.attemptedMask = 0;
		sport.placedMask = 0;
		sport.winner = -1;
		syncSportMirrors(career);
	}

	/* every entrant settles when the race closes: the winner takes the pool, a
	 * racer who genuinely launched from the planet keeps the Capital refund,
	 * an idle no-show pays it back; forfeited stakes stay in the pool */
	function closeSport(career, sport, winner, step) {
		const galaxy = career.galaxy;
		const count = galaxy ? galaxy.actors.length : 1;
		for (let i = 0; i < count; i++) {
			const actor = galaxy ? galaxy.actors[i] : career;
			const task = actor.tasks[COMPETE_SLOT];
		if (actor === winner) {
			pay(actor, sport.pool);
			actor.competitions += 1;
			actor.sportEarned += sport.pool;
			task.capitalRefund = 0;
			} else if ((sport.attemptedMask & (1 << actor.index)) === 0) {
				inner.clawbackTaskRefund(actor, task);
			} else {
				task.capitalRefund = 0;
			}
			clearTask(task);
		}
		sport.kind = TASK_NONE;
		sport.planet = -1;
		sport.pool = 0;
		sport.enteredMask = 0;
		sport.attemptedMask = 0;
		sport.placedMask = 0;
		sport.winner = winner ? winner.index : -1;
		/* the next event waits a few competition windows before it announces */
		sport.nextAt = step + Math.round(CAREER.competeEvery * CAREER.competeSec *
			(0.5 + sportDraw(career)) / GravitySim.DT);
	}

	/* the race expires at its deadline: no winner, the stakes stay forfeited */
	function expireSport(career, step) {
		const sport = sportStateOf(career);
		if (sport.kind === TASK_NONE || step <= sport.deadline) return;
		closeSport(career, sport, null, step);
	}

	/* the barrel hold: an entered company queued on the race planet before the
	 * gun waits for it — the first barrel alignment at or after `startsAt` */
	function sportHoldStep(career, planet, step) {
		const sport = sportStateOf(career);
		if (sport.kind === TASK_COMPETE && planet === sport.planet &&
			career.tasks[COMPETE_SLOT].state === TASK_ACCEPTED && step < sport.startsAt) {
			return sport.startsAt;
		}
		return step;
	}

	/* §7 single-attempt lifecycle: a max-distance entrant fires once from the
	 * start planet and the landing ends the run; a length race keeps its
	 * shipped relaunch-until-deadline flow. The attempt's own flight stays
	 * live until it ends (`career.sportShot`, cleared by careerEndFlight). */
	function sportAttemptLive(career, sport) {
		if (sport.kind !== TASK_COMPETE || sport.discipline !== SPORT_MAXDIST) return true;
		if ((sport.attemptedMask & (1 << career.index)) === 0) return true;
		return Boolean(career.sportShot);
	}

	/* §7 automatic race-start placement: a max-distance race puts every
	 * entrant's ship on the start planet — at the gun, or for an entrant that
	 * joined later, at its first placement check inside the window. A ship in
	 * flight, in an evacuation ride, under arrest, with a barrel queued or
	 * lost in space is placed when a later check finds it settled and landed;
	 * the flagship only, never a borrowed fleet context. The ship already on
	 * the start planet just spends its placed bit. */
	function sportGunStep(career, sim, step, queued) {
		const sport = sportStateOf(career);
		if (sport.kind !== TASK_COMPETE || sport.discipline !== SPORT_MAXDIST) return false;
		if (career.ended !== CAREER_OPEN || career.fleetShip) return false;
		const bit = 1 << career.index;
		if ((sport.enteredMask & bit) === 0 || (sport.placedMask & bit) !== 0) return false;
		if (step < sport.startsAt || step > sport.deadline) return false;
		if (career.flying || career.evacuating || career.arrested || queued ||
			career.at < 0) return false;
		sport.placedMask |= bit;
		if (career.at === sport.planet || !sim) return false;
		/* placeShip lands in a later part: called at call time, not load time */
		inner.placeShip(career, sim, sport.planet);
		return true;
	}

	/* Shared by settlement, forecasts and bot entry; a missing distance is not
	 * evidence of a winning trace. EMC-return permits no impulse assistance. */
	function sportFlightMeets(sport, origin, body, length, farthest, burned) {
		if (origin !== sport.planet || !(body >= 0)) return false;
		if (sport.discipline !== SPORT_MAXDIST) return length >= sport.minLength;
		if (!(farthest >= sport.minFarthest)) return false;
		return sport.variant !== 'emc-return' || (body === sport.planet && !burned);
	}

	/* Explicit intent policy for the offer (0.8.33 §5): lets search reuse
	 * one descriptor instead of branching on discipline/variant names. */
	function sportPolicy(out, sport) {
		const isMaxDist = sport.discipline === SPORT_MAXDIST;
		const isReturn = isMaxDist && sport.variant === 'emc-return';
		out.objective = isMaxDist ? 'farthest' : 'length';
		out.landingPolicy = isReturn ? 'required' : 'acceptable';
		out.requiredBody = isReturn ? sport.planet : -1;
		out.allowCorrection = !isReturn;
		out.singleAttempt = isMaxDist;
		out.minValue = isMaxDist ? sport.minFarthest : sport.minLength;
		return out;
	}

	function sportGoalText(sport) {
		if (sport.discipline !== SPORT_MAXDIST) return 'land ≥ ' + sport.minLength + ' px';
		return 'farthest ≥ ' + sport.minFarthest + ' px · ' +
			(sport.variant === 'emc-return' ? 'EMC · return to start' : 'IMP allowed · land anywhere') +
			' · one shot';
	}

	/* the race judged at a landing: an entered company that launched from the
	 * race planet at or after the gun, met the discipline's bar and lands
	 * inside the window takes the pool and closes the event for every actor.
	 * A max-distance event scores the geometric `farthest` from the race
	 * planet; the `emc-return` variant also requires landing back on it, so a
	 * flight that ends elsewhere is a DNF and does not settle (0.8.1 §7) */
	function settleSport(career, sim, step) {
		const sport = sportStateOf(career);
		if (sport.kind !== TASK_COMPETE) return;
		if (career.tasks[COMPETE_SLOT].state !== TASK_ACCEPTED) return;
		if (sim.origin !== sport.planet || career.flightStartStep < sport.startsAt ||
			step > sport.deadline) return;
		/* the settled landing must be the entrant's own attempt (0.8.1 §7) */
		if (!sportAttemptLive(career, sport)) return;
		if (!sportFlightMeets(sport, sim.origin, sim.endBody, sim.flightLength,
			sim.farthest, career.lastFuel > 0)) return;
		closeSport(career, sport, career, step);
	}

	Object.assign(GravityGame, {
		ANNOUNCE_SEC, sportStateOf, sportHoldStep, sportAttemptLive, sportGunStep,
		sportMirrorStale, sportFlightMeets, sportPolicy, sportGoalText
	});
	Object.assign(inner, {
		sportStateOf, syncSportSlot, syncSportMirrors, announceSport, expireSport, settleSport,
		sportAttemptLive, sportGunStep, sportFlightMeets
	});
});
