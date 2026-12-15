/*
 * A company's life: create, reset and start (planet, space and Capital
 * starts), join the galaxy, placement, map statistics, the endgame cheat,
 * checkEnded and liquidation.
 * not here: the career tables and enums → gravity_game.js
 *
 * Part of GravityGame (load order: PARTS in gravity_game.js).
 */
(typeof module !== 'undefined' && module.exports
	? attach => { module.exports = attach; }
	: attach => globalThis.GravityGame.part('game_career.js', attach)
)(function (GravityGame, inner) {
	'use strict';
	const {
		GravitySim, OrbitWorld, OrbitTech, OrbitScience, ExplorerFog, STATS_SAMPLES, RULES, CHEAT_ENDGAME,
		CAREER, BOARD_SIZE, SPORT_LENGTH, TASK_NONE, TASK_OFFERED, CAREER_OPEN, CAREER_STAR_BURN, SALT_HQ,
		COMMERCIAL_PAD,
		specialPlanetsOn, freeFlyOn, setFreeFly, setSpecialPlanets, OWNER_COMMERCIAL, OWNER_CAPITAL, OWNER_REBEL, padAt, padOwner, launchFee,
		releaseEnergy, canPay, negativeBalanceLaunchOn,
		price, round2, clearTask, careerShipUsable, refitShip, repairCost, rebelRail, planetProfit, resetLedger,
		openFlight, planetInPlay, createLaunchBook, resetLaunchBook, createSportRecord,
		setCommercial, refreshNetwork, syncCareerNetwork, returnLandingVisits, hqMask, pickHq,
		syncSportSlot, refreshBoard, clearPad, fitPad, ownPart, newPrototypes, seedScience,
		giftBudget, grantStartGifts, emptyWorld, starWorld, refreshCareerMedic
	} = inner;

	const START_PLANET = 'planet';
	const START_SPACE = 'space';
	const START_CAPITAL = 'capital';
	const START_AUCTION = 'auction';
	const SPACE_START_FUEL_KG = OrbitTech.TANKS[1].fuelCap;
	const SPACE_START_BONUS = 15;
	const CAPITAL_START_BONUS = 10;
	/* auction start (`0.8.21` §3): 3 × EMC-1 build cost (9.12 cr) total purse
	 * before gifts, giving margin for contested bids or up to 3 floor lots */
	const AUCTION_START_PURSE = round2(3 * OrbitTech.CATAPULTS[0].buildCost);
	const SPACE_START_OFFSET_PX = 22;
	const CAREER_BROKE = 1;
	const CAREER_COMPLETE = 2;

	/* the one name of an ended career, read by the HUD, the bot log, the shop
	 * status line and the comms facts */
	function careerEndedTag(career) {
		if (!career || career.ended === CAREER_OPEN) return '';
		if (career.ended === CAREER_BROKE) return 'broke';
		if (career.ended === CAREER_COMPLETE) return 'complete';
		if (career.ended === CAREER_STAR_BURN) return 'burned up';
		return 'over';
	}
	/* a bought fleet ship costs this much, flat (0.7.45) */
	const FLEET_COST = 30;
	const FLEET_RESERVE = 0;
	/* the first gap mirrors GravityBot.CAREER_RIVAL_GAP; the phase spacing
	 * mirrors its CAREER_RIVAL_PHASE, so ships never plan on one step */
	const FLEET_GAP = Math.round(8 / GravitySim.DT);
	const FLEET_PHASE = Math.round(3 / GravitySim.DT);

	/* ── records & creation ── pad and task records, joinGalaxy, createCareer, pad sunlight */

	/* `reservedKwh` is the charge queued launches have already claimed */
	function createPad() {
		return { catapult: null, panel: null, battery: null, chargeKwh: 0, reservedKwh: 0 };
	}

	function createTask() {
		return { kind: TASK_NONE, state: TASK_OFFERED, good: 0, tons: 0, from: -1, to: -1,
			planet: -1, discipline: SPORT_LENGTH, minLength: 0, minFarthest: 0, variant: '', reward: 0, deadline: 0, startsAt: 0, tourist: false,
			fragile: false, deep: false, medics: 0, patients: 0, aboard: 0, capitalRefund: 0 };
	}

	function joinGalaxy(career, galaxy) {
		career.galaxy = galaxy;
		career.market = galaxy.market || career.market || null;
		career.index = galaxy.actors.indexOf(career);
		if (career.index < 0) {
			career.index = galaxy.actors.length;
			galaxy.actors.push(career);
			if (galaxy.stats) {
				/* four stat series per company — profit, property, science, flown.
				 * a company joining mid-run backfills its past at its starting
				 * values, so its line starts flat instead of inheriting the
				 * history a removed company left in a reused series */
				while (galaxy.stats.series.length < 2 + galaxy.actors.length * 4) {
					galaxy.stats.series.push(new Float32Array(STATS_SAMPLES));
				}
				careerStats(sampleCareerOut, career);
				const base = 2 + career.index * 4;
				for (let s = 0; s < galaxy.stats.count; s++) {
					galaxy.stats.series[base][s] = sampleCareerOut.profit;
					galaxy.stats.series[base + 1][s] = sampleCareerOut.property;
					galaxy.stats.series[base + 2][s] = sampleCareerOut.science;
					galaxy.stats.series[base + 3][s] = sampleCareerOut.flown;
				}
			}
		}
		refreshNetwork(galaxy);
		/* a company joining mid-run mirrors the live event at once */
		syncSportSlot(career, galaxy.sport);
	}

	/* ── fleet context swap (0.7.45) ─────────────────────────────────────
	 * A bought ship is a record inside the company career, not a second
	 * career: one ledger, one pad network, one science hull. For one
	 * synchronous step the company's per-ship context is swapped for the
	 * record's, every shared function runs, then the swap is stored back.
	 * The ledger rides along because a flight owns ledger state (fee,
	 * shotGain, visit mask, reports) — the purse alone stays shared. */
	const CONTEXT_KEYS = [
		'at', 'ship', 'contract', 'tasks', 'stranded', 'flying', 'commercialPlanet',
		'fragileLost', 'wearScale', 'plannedLanding', 'flightStartStep',
		'lastEnergy', 'lastFee', 'lastReward', 'lastFuel',
		'arrested', 'arrestUntilStep',
		'evacuating', 'evacUntilStep', 'evacStartStep', 'evacDurationSteps',
		'evacFromX', 'evacFromY', 'evacToX', 'evacToY', 'evacLastPaid', 'evacLastSteps',
		'evacFrom', 'evacProgress'
	];
	const LEDGER_KEYS = ['fee', 'shotGain', 'shotVisits', 'lastPlanet', 'reports'];

	function createFlightBlock() {
		return {
			fee: 0, shotGain: 0, shotVisits: 0, lastPlanet: -1, reports: true,
			inside: new Uint8Array(GravitySim.MAX_BODIES)
		};
	}

	function saveCareerContext(career, out) {
		for (let i = 0; i < CONTEXT_KEYS.length; i++) out[CONTEXT_KEYS[i]] = career[CONTEXT_KEYS[i]];
		for (let i = 0; i < LEDGER_KEYS.length; i++) out[LEDGER_KEYS[i]] = career.ledger[LEDGER_KEYS[i]];
		out.inside = career.ledger.inside;
		return out;
	}

	function loadCareerContext(career, f) {
		for (let i = 0; i < CONTEXT_KEYS.length; i++) career[CONTEXT_KEYS[i]] = f[CONTEXT_KEYS[i]];
		for (let i = 0; i < LEDGER_KEYS.length; i++) career.ledger[LEDGER_KEYS[i]] = f.flight[LEDGER_KEYS[i]];
		career.ledger.inside = f.flight.inside;
		f.purseBefore = career.ledger.purse;
		career.fleetShip = f;
	}

	function storeCareerContext(career, f) {
		f.profit += career.ledger.purse - f.purseBefore;
		for (let i = 0; i < CONTEXT_KEYS.length; i++) f[CONTEXT_KEYS[i]] = career[CONTEXT_KEYS[i]];
		for (let i = 0; i < LEDGER_KEYS.length; i++) f.flight[LEDGER_KEYS[i]] = career.ledger[LEDGER_KEYS[i]];
	}

	function restoreCareerContext(career, saved) {
		for (let i = 0; i < CONTEXT_KEYS.length; i++) career[CONTEXT_KEYS[i]] = saved[CONTEXT_KEYS[i]];
		for (let i = 0; i < LEDGER_KEYS.length; i++) career.ledger[LEDGER_KEYS[i]] = saved[LEDGER_KEYS[i]];
		career.ledger.inside = saved.inside;
		career.fleetShip = null;
	}

	function fleetBuyRefusal(career, sim) {
		/* the practice has one company and no second ship (0.8.22 §3.2) */
		if (freeFlyOn()) return 'the practice has one company';
		if (!career.fleetUnlocked) return 'enable allow automatic ships in experimental';
		if (career.ended !== CAREER_OPEN) return 'career over';
		if (career.at < 0 || !planetInPlay(career, career.at) || emptyWorld(career, career.at)) {
			return 'buy a ship on an inhabited planet';
		}
		if (career.arrested || career.evacuating) return 'ship unavailable';
		if (sim && sim.status === GravitySim.STATUS_FLYING) return 'land the flagship first';
		if (!canPay(career, price(career, FLEET_COST) + FLEET_RESERVE)) {
			return 'purse too small';
		}
		return '';
	}

	/* buy one automatic ship: it stays inside the company (shared purse, pads,
	 * owned gear and science) and flies itself from now on. No new planet, no
	 * new scoreboard slot: planCareerExpansion, setPlanetUniverseSize,
	 * MAX_PLAYERS and PLAYER_INDEX are untouched. */
	/* one sim per ship, mirroring the flagship's numerical law so a bought or
	 * uncrewed vessel flies the same field: periodic wrap, precalc snapshot,
	 * planet mask, atmospheres, scales and the gravity field, with the launch
	 * gate reading the ship's own fit. The fleet buy/restore and the satellite
	 * all start here. */
	function careerShipSim(career, trade, sim, ship) {
		const shipSim = new GravitySim(sim.worldW, sim.worldH);
		shipSim.setPeriodic(sim.periodic, sim);
		shipSim.setPrecalc(sim.precalc, sim);
		shipSim.setPlanets(trade.planetCount || OrbitWorld.PLANETS,
			trade.planetX, trade.planetY, trade.planetR,
			trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin,
			trade.reportScale2);
		shipSim.setPlanetMask(sim.planetMask);
		shipSim.setAtmosphere(sim.atmosR);
		shipSim.setGas(sim.gasR);
		shipSim.setScales(sim.gravityScale, sim.forceScale);
		shipSim.setField(sim.bodyCount, sim.bodyR, sim.strength, sim.fillField, sim.fieldStatic);
		GravitySim.readyPrecalc(shipSim);
		shipSim.fieldT = trade.t;
		shipSim.fieldRate = sim.fieldRate;
		shipSim.setLaunchNetwork(career.launchPads, ship);
		return shipSim;
	}

	function buyFleetShip(career, trade, sim, runStep) {
		if (!career || !trade || !sim || fleetBuyRefusal(career, sim) !== '') return null;
		const cost = price(career, FLEET_COST);
		career.ledger.purse -= cost;
		career.fleetSpent += cost;
		const s = career.ship;
		const ship = {
			hold: s.hold, engine: s.engine, tank: s.tank,
			obs: Object.assign({}, s.obs),
			cargoTons: 0, fuelKg: 0, mass: 0,
			/* the kit is per-ship: the flagship keeps flying it (plan §7) */
			colonyKit: false,
			condition: 1
		};
		ship.mass = OrbitTech.shipMass(ship, 0);
		const fleetSim = careerShipSim(career, trade, sim, ship);
		/* purchases depart from the inhabited world where they were bought */
		fleetSim.relocate(career.at);
		const gapPhase = career.fleetSeq * FLEET_PHASE;
		const record = {
			career: career,
			fleet: true,
			id: career.fleetSeq + 1,
			automatic: true,
			profit: -cost,
			purchaseCost: cost,
			purseBefore: 0,
			log: [],
			radarStamp: { steps: -1, t0: -1, vx: 0, vy: 0 },
			at: career.at,
			ship: ship,
			contract: -1,
			tasks: career.fleetTasks,
			stranded: false,
			flying: false,
			commercialPlanet: -1,
			fragileLost: false,
			wearScale: 2,
			flight: createFlightBlock(),
			plannedLanding: -1,
			flightStartStep: 0,
			lastEnergy: 0,
			lastFee: 0,
			lastReward: 0,
			lastFuel: 0,
			lastVisit: 0,
			sim: fleetSim,
			readyStep: runStep + FLEET_GAP + gapPhase,
			gapPhase: gapPhase,
			idleTries: 0,
			waitTries: 0,
			panelTried: false,
			burn: 0,
			burnTries: 0,
			burnNext: 0,
			burnStep: 0,
			basePlanet: career.at,
			turret: null,
			shots: []
		};
		career.fleet.push(record);
		career.fleetSeq += 1;
		return record;
	}

	/* rebuild a saved fleet ship record on a fresh career (save/restore round
	 * trip, 0.7.45). A loaded page starts with an empty career.fleet, so the
	 * records cannot be unpacked in place — each is recreated here from its
	 * saved fit and the flagship sim's geometry, and the saved flight state is
	 * then written over it by saved_map.js applyState. `sim` is the flagship
	 * sim (info.sims[career.index]); the fleet sim must share its world, planet
	 * mask and gravity field. The live fields (career, sim, tasks, turret) are
	 * rebuilt here; `ship`, `at`, `flight` and the rest are overwritten by the
	 * unpack pass. */
	function restoreFleetShip(career, trade, sim, saved) {
		const s = saved.ship || career.ship;
		const ship = {
			hold: s.hold, engine: s.engine, tank: s.tank,
			obs: Object.assign({}, s.obs),
			cargoTons: 0, fuelKg: 0, mass: 0,
			colonyKit: !!s.colonyKit,
			condition: s.condition != null ? s.condition : 1
		};
		ship.mass = OrbitTech.shipMass(ship, 0);
		const fleetSim = careerShipSim(career, trade, sim, ship);
		fleetSim.relocate(saved.at != null ? saved.at : career.hq);
		const id = saved.id != null ? saved.id : career.fleetSeq + 1;
		const record = {
			career: career,
			fleet: true,
			id: id,
			automatic: true,
			profit: 0,
			purchaseCost: 0,
			purseBefore: 0,
			log: [],
			radarStamp: { steps: -1, t0: -1, vx: 0, vy: 0 },
			at: saved.at != null ? saved.at : career.hq,
			ship: ship,
			contract: -1,
			tasks: career.fleetTasks,
			stranded: false,
			flying: false,
			commercialPlanet: -1,
			fragileLost: false,
			wearScale: saved.wearScale != null ? saved.wearScale : 2,
			flight: createFlightBlock(),
			plannedLanding: -1,
			flightStartStep: 0,
			lastEnergy: 0,
			lastFee: 0,
			lastReward: 0,
			lastFuel: 0,
			lastVisit: 0,
			sim: fleetSim,
			readyStep: saved.readyStep || 0,
			gapPhase: saved.gapPhase || 0,
			idleTries: 0,
			waitTries: 0,
			panelTried: false,
			burn: 0,
			burnTries: 0,
			burnNext: 0,
			burnStep: 0,
			basePlanet: saved.basePlanet != null ? saved.basePlanet
				: (saved.at != null ? saved.at : career.hq),
			turret: null,
			shots: []
		};
		career.fleet.push(record);
		if (id > career.fleetSeq) career.fleetSeq = id;
		return record;
	}

	/* ── reconnaissance satellite (0.8.21 §7) ───────────────────────────
	 * A single-use, uncrewed scout bought and thrown in one act: it launches
	 * from the rail under the flagship (paying its energy and fee for one ton),
	 * flies on the true field, reveals the fog along the way, and is consumed
	 * by any flight end. It claims no pad, is no company vessel (the flagship's
	 * at/flying/stranded never move) and earns nothing — the run only pays for
	 * the map. */

	function satelliteRefusal(career) {
		if (!career || career.ended !== CAREER_OPEN) return 'career closed';
		/* the practice is one hull and no infrastructure (0.8.22 §3.2) */
		if (freeFlyOn()) return 'no scout in a practice';
		if (career.satellite) return 'the scout from the last launch is still flying';
		if (career.at < 0) return 'land on an inhabited world to launch a scout';
		if (career.arrested || career.evacuating) return 'ship unavailable';
		if (emptyWorld(career, career.at) || starWorld(career, career.at)) {
			return 'no rail under an uninhabited world or a star';
		}
		if (padAt(career, career.at).catapult === null) return 'no rail here';
		if (!canPay(career, OrbitTech.SATELLITE.cost)) return 'purse too small';
		return '';
	}

	/*
	 * Buy and launch in one human act (the recorded act carries the aim, so a
	 * replay throws the same scout). The pad spends its charge exactly like a
	 * flagship launch — the commercial, imperial and rebel rails are kept
	 * charged — and the fee is priced for the scout's own mass.
	 */
	function launchSatellite(career, trade, sim, angle, speed, runStep) {
		if (!career || !trade || !sim || satelliteRefusal(career) !== '') return null;
		const planet = career.at;
		const pad = padAt(career, planet);
		const owner = padOwner(career, planet);
		const ship = OrbitTech.satelliteShip();
		const cost = price(career, OrbitTech.SATELLITE.cost);
		const energy = OrbitTech.launchEnergy(ship.mass, pad.catapult, speed);
		const freeRail = owner === OWNER_COMMERCIAL || owner === OWNER_CAPITAL || owner === OWNER_REBEL;
		if (!freeRail) {
			if (pad.chargeKwh + 1e-9 < energy) return null;
			pad.chargeKwh -= energy;
			releaseEnergy(pad, energy);
		}
		const fee = launchFee(career, planet, speed, ship.mass);
		if (!Number.isFinite(fee)) return null;
		career.ledger.purse -= cost + fee;
		career.buildSpent += cost;
		career.feesPaid += fee;
		if (!freeRail && owner !== career.index) {
			const host = career.galaxy.actors[owner];
			host.ledger.purse += fee;
			host.taxEarned += fee;
			career.taxPaid += fee;
		}
		const satSim = careerShipSim(career, trade, sim, ship);
		satSim.relocate(planet);
		satSim.launch(planet, angle, speed);
		const record = {
			career: career, ship: ship, sim: satSim, from: planet,
			launchStep: Number.isFinite(runStep) ? runStep : 0, angle: angle, speed: speed
		};
		career.satellite = record;
		inner.checkEnded(career);
		return record;
	}

	/*
	 * One step of every scout in the galaxy. `field` is the fog view (its
	 * planet positions and play mask); a null field still flies the scout, it
	 * just reveals nothing. Returns how many bodies the step revealed; each
	 * consumed scout is pushed onto `endedOut` (a reusable caller array) so the
	 * page can print the notice.
	 */
	function stepSatellites(galaxy, runStep, field, endedOut) {
		if (!galaxy || !galaxy.actors) return 0;
		let fresh = 0;
		for (let i = 0; i < galaxy.actors.length; i++) {
			const record = galaxy.actors[i].satellite;
			if (!record) continue;
			const sim = record.sim;
			sim.stepOne();
			if (field) fresh += ExplorerFog.revealShip(record.career.revealed, field,
				sim.cargo.x, sim.cargo.y, record.ship);
			if (sim.status !== GravitySim.STATUS_FLYING) {
				/* any end consumes the scout: a planet impact, a star burn-up or
				 * the flight clock cap. The impact zone is revealed wider than the
				 * sensor — the reason the run paid for it */
				if (field) {
					fresh += ExplorerFog.revealCircle(record.career.revealed, field,
						sim.cargo.x, sim.cargo.y, ExplorerFog.R_BASE);
				}
				record.career.satellite = null;
				record.endBody = sim.endBody;
				record.endReason = sim.endReason;
				record.endStep = runStep;
				if (endedOut) endedOut.push(record);
			}
		}
		return fresh;
	}

	/* `ledger` is the purse shared with the page's score rows; pads and ship
	 * are the objects a GravitySim gates on (setLaunchNetwork) */
	function createCareer(ledger) {
		const pads = [];
		for (let i = 0; i < OrbitWorld.PLANETS; i++) pads.push(createPad());
		const launchPads = [];
		for (let i = 0; i < OrbitWorld.PLANETS; i++) launchPads.push(COMMERCIAL_PAD);
		const tasks = [];
		for (let i = 0; i < BOARD_SIZE; i++) tasks.push(createTask());
		/* the fleet ships' own empty board: never refreshed, never accepted
		 * from, but present because landing facts read COMPETE_SLOT */
		const fleetTasks = [];
		for (let i = 0; i < BOARD_SIZE; i++) fleetTasks.push(createTask());
		return {
			ledger: ledger,
			seed: 0,
			cheat: null,
			galaxy: null,
			index: 0,
			/* the vessel's sim, set at startCareer — the radar reveal predicts
			 * through it; live references like these are never saved */
			sim: null,
			radar: false,
			radarStamp: { steps: -1, t0: -1, vx: 0, vy: 0 },
			/* permanent exploration discoveries; saved with the career */
			revealed: new Uint8Array(OrbitWorld.PLANETS),
			/* the run's active planet subset; null = every planet in play */
			planetMask: null,
			planetCount: OrbitWorld.CLASSIC_PLANETS,
			hq: -1,
			at: -1,
			flying: false,
			stranded: false,
			/* the last launch broke a fragile load (the notice the HUD prints) */
			fragileLost: false,
			commercialPlanet: -1,
			commercialPads: null,
			capitalPlanet: -1,
			arfPlanet: -1,
			launchBook: createLaunchBook(),
			pads: pads,
			launchPads: launchPads,
			padCount: 0,
			light: new Float64Array(OrbitWorld.PLANETS),
			ship: {
				hold: OrbitTech.HOLDS[0], engine: null, tank: OrbitTech.TANKS[0],
				obs: OrbitTech.OBS[1],
				cargoTons: 0, fuelKg: 0, mass: 0,
				colonyKit: false, repairDrone: null,
				condition: 1
			},
		/* 1 flagship; a bought ship wears WEAR_FLEET times faster */
		wearScale: 1,
		repairs: 0,
		maintenanceSpent: 0,
		owned: {},
		/* rival character (0.8.2): the persona ID this company acts by; the
		 * weights live in the persona table, only the ID is saved here */
		character: 'uniform',
		/* per-company activity counters (0.8.2 §4): own fresh pads built
		 * (HQ and start gifts excluded), race entries, attempts and pool wins */
		padsBuilt: 0,
		sportEntries: 0,
		sportAttempts: 0,
		sportEarned: 0,
		science: OrbitScience.createHull(),
			prototypes: newPrototypes(),
			research: 0,
			/* hull science (0.7.3): the share of the hull base it adds, 0..1 */
			hullScience: 0,
			tasks: tasks,
			contract: -1,
			serial: 0,
			flights: 0,
			burns: 0,
			evacuations: 0,
			evacuationSpent: 0,
			delivered: 0,
			competitions: 0,
			/* the 0.50 race stakes this company paid into the shared pool, so the
			 * purse identity and the map statistics keep balancing */
			stakeSpent: 0,
			/* the world step this company's current flight launched at (the race
			 * judges it against `startsAt`, so the stamp rides on the career) */
			flightStartStep: 0,
			/* the current flight is this max-distance entrant's one attempt
			 * (0.8.1 §7); set at launch, cleared when the flight ends */
			sportShot: false,
			/* solo fallback event: headless careers without a galaxy race here */
			sport: createSportRecord(),
			earned: 0,
			taxPaid: 0,
			taxEarned: 0,
			lastEnergy: 0,
			lastFee: 0,
			lastReward: 0,
			lastFuel: 0,
			fuelBoughtKg: 0,
			fuelProducedKg: 0,
			fuelSpent: 0,
			lastResearch: 0,
			forceScale: 1,
			ended: CAREER_OPEN,
			recoverySteps: -1,
			recoveryEpisode: 0,
			market: null,
			arrested: false,
			arrestUntilStep: 0,
			evacuating: false,
			evacUntilStep: 0,
			evacStartStep: 0,
			evacFromX: 0,
			evacFromY: 0,
			evacToX: 0,
			evacToY: 0,
			evacProgress: 0,
			evacDurationSteps: 0,
			evacLastPaid: 0,
			evacLastSteps: 0,
			evacFrom: -1,
			arrests: 0,
			bribes: 0,
			bribeIncome: 0,
			patientsDelivered: 0,
	medicTrips: 0,
	/* where the run's money came from and where it went:
	 * visitIncome + earned + bribeIncome + taxEarned is what flying brought in;
	 * feesPaid + fuelSpent + evacuations + stakeSpent is what flying cost;
	 * buildSpent and sciSpent are where profit was put.
	 * purse = starter purse + profit − property − science */
		visitIncome: 0,
		flownPx: 0,
		feesPaid: 0,
		buildSpent: 0,
		sciSpent: 0,
		giftCredit: 0,
		giftCash: 0,
		giftDrawn: [],
		/* bought automatic ships (0.7.45): records inside this career, the
		 * flagship excluded; the checkbox mirror unlocks buying */
		fleet: [],
		fleetSeq: 0,
		fleetSpent: 0,
		fleetUnlocked: true,
		/* the live fleet ship during a stepFleet swap; null on the flagship */
		fleetShip: null,
		fleetTasks: fleetTasks,
		/* the single-use reconnaissance satellite in flight (0.8.21 §7): a
		 * record with its own sim, consumed on any flight end; live, never saved */
		satellite: null,
		/* the one reusable save slot for the flagship's swapped-out context */
		contextBase: { inside: new Uint8Array(GravitySim.MAX_BODIES) }
	};
}

	/* pad sunlight: orbit light above a floor so no world is dead, star brightness a mild modifier */
	function fillLight(career, world) {
		const lumNorm = OrbitWorld.clamp01(Math.sqrt(world.lum) / 1.5);
		const star = 0.5 + 0.5 * lumNorm;
		const mask = career.planetMask;
		for (let i = 0; i < OrbitWorld.PLANETS; i++) {
			if (mask && mask[i] === 0) {
				career.light[i] = 0;
				continue;
			}
			career.light[i] = (CAREER.lightFloor + (1 - CAREER.lightFloor) * world.planetLight[i]) * star;
		}
	}

	/* ── map statistics ── careerStats, mapStats, thinning, sampling */

	/* the career's money, where it came from and where it went:
	 * income − running = profit; property and science are where profit went.
	 * purse = starter purse + gift + profit − property − science.
	 * fills the caller-owned row without allocating */
	function careerStats(out, career) {
		out.gift = career.giftCredit;
		out.income = career.visitIncome + career.earned + career.bribeIncome + career.taxEarned;
		out.running = career.feesPaid + career.fuelSpent + career.maintenanceSpent +
			career.evacuationSpent + career.stakeSpent;
		out.profit = out.income - out.running;
		/* bought fleet ships are company property: the price left the purse */
		out.property = career.buildSpent + career.fleetSpent;
		out.science = career.sciSpent;
		out.flown = career.flownPx;
	}

	/* map-wide numbers: rot is the corruption visits clear, standing the
	 * visit value lying unharvested on the in-play planets this step */
	function mapStats(out, market, step) {
		var rot = 0;
		var standing = 0;
		for (var p = 0; p < OrbitWorld.PLANETS; p++) {
			if (market.planetMask && market.planetMask[p] !== 1) continue;
			if (market.empty[p]) continue;
			if (!market.star[p]) rot += market.corruption[p];
			var pay = planetProfit(market, p, step);
			if (pay > 0) standing += pay;
		}
		out.rot = rot;
		out.standing = standing;
	}

	/* thin a stats block in place when it fills: keep every second sample,
	 * halve the count and double the interval, so the whole run stays on
	 * the plot at one sample per STATS_SEC … 16 s */
	function thinStats(stats) {
		var n = stats.series.length;
		for (var s = 0; s < n; s++) {
			var arr = stats.series[s];
			var w = 0;
			for (var r = 0; r < stats.count; r += 2) arr[w++] = arr[r];
		}
		stats.count = stats.count / 2;
		stats.every *= 2;
	}

	/* sampler scratch: the getters fill a caller-owned row, so one sample
	 * step costs no allocation even with the full 17-company roster */
	const sampleMapOut = { rot: 0, standing: 0 };
	const sampleCareerOut = { gift: 0, income: 0, running: 0, profit: 0, property: 0, science: 0, flown: 0 };

	/* write one stats sample at `step`: rot/standing for the map and
	 * profit/property/science/flown for every company in the galaxy.
	 * returns at once on any step that is not a sample step */
	function sampleStats(galaxy, market, step) {
		if (!galaxy) return;
		var stats = galaxy.stats;
		if (!stats) return;
		if (step < stats.nextStep) return;
		if (stats.count >= STATS_SAMPLES) thinStats(stats);
		var count = stats.count;
		mapStats(sampleMapOut, market, step);
		stats.series[0][count] = sampleMapOut.rot;
		stats.series[1][count] = sampleMapOut.standing;
		for (var i = 0; i < galaxy.actors.length; i++) {
			careerStats(sampleCareerOut, galaxy.actors[i]);
			var base = 2 + i * 4;
			stats.series[base][count] = sampleCareerOut.profit;
			stats.series[base + 1][count] = sampleCareerOut.property;
			stats.series[base + 2][count] = sampleCareerOut.science;
			stats.series[base + 3][count] = sampleCareerOut.flown;
		}
		stats.count = count + 1;
		stats.nextStep = step + stats.every;
	}

	/* ── reset & endgame cheat ── resetCareer, fitEndgame */

	function resetCareer(career, seed, trade, cheat, homePlanet, sim) {
		const grant = OrbitTech.starterGrant();
		career.seed = seed >>> 0;
		career.cheat = cheat || null;
		resetLedger(career.ledger, cheat === CHEAT_ENDGAME ? CAREER.endgamePurse : grant.purse);
		career.ledger.fee = 0;
		for (let i = 0; i < career.pads.length; i++) {
			const pad = career.pads[i];
			pad.catapult = null;
			pad.panel = null;
			pad.battery = null;
			pad.chargeKwh = 0;
			pad.reservedKwh = 0;
		}
		career.padCount = 0;
		if (!career.planetMask && trade && trade.world) {
			career.planetCount = trade.world.planetCount || OrbitWorld.CLASSIC_PLANETS;
		}
		for (let i = 0; i < OrbitWorld.PLANETS; i++) career.launchPads[i] = COMMERCIAL_PAD;
		fillLight(career, trade.world);
		career.hq = homePlanet === undefined
			? (freeFlyOn()
				? practiceHome(trade.world, career.market, career.planetMask, career.planetCount, career.seed)
				: pickHq(career.seed, trade.world, hqMask(career),
					career.planetMask, career.planetCount, trade, sim))
			: homePlanet;
		career.at = career.hq;
		returnLandingVisits.delete(career);
		career.flying = false;
		career.stranded = false;
		career.fragileLost = false;
		career.revealed.fill(0);
		/* a restart is a new company: no radar, and no stale reveal memo */
		career.radar = false;
		career.radarStamp.steps = -1;
		career.radarStamp.t0 = -1;
		career.commercialPlanet = -1;
		career.commercialPads = null;
		career.capitalPlanet = specialPlanetsOn() ? trade.world.capitalPlanet : -1;
		career.arfPlanet = specialPlanetsOn() ? trade.world.arfPlanet : -1;
		resetLaunchBook(career.launchBook);
		career.ship.hold = grant.ship.hold;
		career.ship.engine = grant.ship.engine;
		career.ship.tank = grant.ship.tank;
		career.ship.obs = grant.ship.obs;
		/* the practice hull needs no research (0.8.22 §5): the parts menu is the
		 * replacement for the science ladder (`partRefusal` already reads the
		 * profile), so a practice fits from the top rung at no cost */
		if (freeFlyOn()) practiceShip(career);
		career.ship.cargoTons = 0;
		career.ship.colonyKit = false;
		career.ship.repairDrone = null;
		career.ship.fuelKg = (career.cheat === CHEAT_ENDGAME || freeFlyOn())
			? career.ship.tank.fuelCap : 0;
		career.ship.condition = 1;
		career.speedWear = false;
		career.speedWearHold = false;
		career.wearScale = 1;
		career.repairs = 0;
		career.maintenanceSpent = 0;
		career.owned = {};
		career.prototypes = newPrototypes();
		seedScience(career);
		career.research = 0;
		career.lastResearch = 0;
		career.hullScience = 0;
		/* the starter fit is owned from the start, so every refit is reversible */
		ownPart(career, career.ship.hold);
		ownPart(career, career.ship.tank);
		ownPart(career, OrbitTech.OBS[0]);
		ownPart(career, career.ship.obs);
		ownPart(career, career.ship.engine);
		if (career.hq >= 0) {
			fitPad(career, career.hq, grant.pad.catapult, grant.pad.panel, grant.pad.battery);
		}
		if (career.cheat === CHEAT_ENDGAME) fitEndgame(career);
		refitShip(career);
		for (let i = 0; i < BOARD_SIZE; i++) clearTask(career.tasks[i]);
		career.contract = -1;
		/* Optional planner state in full saves (absent means no cooldown/intent). */
		career.acceptAfterStep = 0;
		career.plannedLanding = -1;
		career.serial = 0;
		career.flights = 0;
		career.burns = 0;
		career.evacuations = 0;
		career.evacuationSpent = 0;
		career.delivered = 0;
		career.competitions = 0;
		career.stakeSpent = 0;
		career.flightStartStep = 0;
		career.sportShot = false;
		career.sport = createSportRecord();
		career.earned = 0;
		career.taxPaid = 0;
		career.taxEarned = 0;
		career.lastEnergy = 0;
		career.lastFee = 0;
		career.lastReward = 0;
		career.lastFuel = 0;
		career.fuelBoughtKg = 0;
		career.fuelProducedKg = 0;
		career.fuelSpent = 0;
		career.forceScale = 1;
		career.ended = CAREER_OPEN;
		career.recoverySteps = -1;
		career.arrested = false;
		career.arrestUntilStep = 0;
		career.evacuating = false;
		career.evacUntilStep = 0;
		career.evacStartStep = 0;
		career.evacFromX = career.evacFromY = 0;
		career.evacToX = career.evacToY = 0;
		career.evacDurationSteps = 0;
		career.evacLastPaid = 0;
		career.evacLastSteps = 0;
		career.evacFrom = -1;
		career.arrests = 0;
		career.bribes = 0;
		career.bribeIncome = 0;
		career.patientsDelivered = 0;
		career.medicTrips = 0;
		career.padsBuilt = 0;
		career.sportEntries = 0;
		career.sportAttempts = 0;
		career.sportEarned = 0;
		career.visitIncome = 0;
		career.flownPx = 0;
		career.feesPaid = 0;
		career.buildSpent = 0;
		career.sciSpent = 0;
	career.giftCredit = 0;
	career.giftCash = 0;
	career.giftDrawn = [];
	/* a restart is a new company, not a new ship for the old fleet */
	career.fleet.length = 0;
	career.fleetSeq = 0;
	career.fleetSpent = 0;
	career.fleetUnlocked = true;
	career.fleetShip = null;
	career.satellite = null;
	career.burnBody = -1;
	refreshBoard(career, trade, 0);
}

	function topTier(table) {
		return table[table.length - 1];
	}

	/* ── free-fly practice (0.8.22 §3, §5) ──────────────────────────────── */

	/* The practice hull (0.8.22 §5): the stock career ship. The parts menu is
	 * free in a practice, so the outfitting is not the subject — the flight is.
	 * The opening flight refits the tank and fills it to the practice ration
	 * (half an FT-2, see `openPracticeFlight`). */
	function practiceShip(career) {
		career.ship.hold = OrbitTech.HOLDS[0];
		career.ship.engine = OrbitTech.ENGINES[1];
		career.ship.tank = OrbitTech.TANKS[1];
		career.ship.obs = OrbitTech.OBS[0];
		/* the panel's IMP/FT scalars ride every fresh practice hull */
		career.ship.practiceImp = 1;
		career.ship.practiceTank = 1;
	}

	/* The practice home (0.8.22 §3): a plain seeded pick among the in-play,
	 * buildable worlds. No fair-start analysis and no seat search — the field
	 * is the field the seed made, and the home is only where the hull starts. */
	function practiceHome(world, market, mask, count, seed) {
		const limit = world && world.planetCount ? world.planetCount : OrbitWorld.PLANETS;
		let total = 0;
		for (let i = 0; i < limit; i++) {
			if (mask && mask[i] === 0) continue;
			if (market && market.empty[i] === 1) continue;
			if (market && market.star[i] === 1) continue;
			total += 1;
		}
		if (total === 0) return 0;
		let pick = OrbitWorld.hashBits(seed, 0, SALT_HQ) % total;
		for (let i = 0; i < limit; i++) {
			if (mask && mask[i] === 0) continue;
			if (market && market.empty[i] === 1) continue;
			if (market && market.star[i] === 1) continue;
			if (pick === 0) return i;
			pick -= 1;
		}
		return 0;
	}

	/* endgame cheat: every pad at top tier, every ship part owned and the ship fully fitted */
	function fitEndgame(career) {
		for (let i = 0; i < career.pads.length; i++) {
			if (career.planetMask && career.planetMask[i] === 0) continue;
			if (emptyWorld(career, i) || starWorld(career, i)) continue;
			if (i === career.capitalPlanet) continue;
			if (rebelRail(career, i)) continue;
			fitPad(career, i, topTier(OrbitTech.CATAPULTS), topTier(OrbitTech.PANELS),
				topTier(OrbitTech.BATTERIES));
		}
		for (let k = 0; k < OrbitTech.PART_KINDS.length; k++) {
			const table = OrbitTech.TABLES[OrbitTech.PART_KINDS[k]];
			for (let i = 0; i < table.length; i++) ownPart(career, table[i]);
		}
		career.ship.hold = topTier(OrbitTech.HOLDS);
		career.ship.engine = topTier(OrbitTech.ENGINES);
		career.ship.tank = topTier(OrbitTech.TANKS);
	}

	/* cheat panel test mode: the endgame fit applied to a live career, plus the
	 * housekeeping a shop build does — rail network, medic slot, the commercial
	 * marker a new own rail replaces, and stranding under the fresh fit */
	function installStockUpgrades(career) {
		fitEndgame(career);
		refitShip(career);
		if (career.commercialPlanet >= 0 && career.pads[career.commercialPlanet].catapult !== null) {
			setCommercial(career, -1);
		}
		if (!career.flying && career.at >= 0) {
			const pad = career.pads[career.at];
			career.stranded = pad.catapult === null && career.at !== career.capitalPlanet ||
				!(OrbitTech.speedLimit(pad.battery.capacity, career.ship.mass, pad.catapult,
					career.forceScale) + 1e-9 >= GravitySim.SPEED_MIN);
		}
		syncCareerNetwork(career);
		refreshCareerMedic(career);
	}

	/* ── placement & starts ── evacuation clear, placeShip, space spawns, startCareer */

	function clearEvacuation(career, sim) {
		career.evacuating = false;
		career.evacUntilStep = 0;
		career.evacDurationSteps = 0;
		career.evacStartStep = 0;
		career.evacFromX = career.evacFromY = career.evacToX = career.evacToY = 0;
		career.evacProgress = 0;
		career.evacFrom = -1;
		if (sim && sim.evacuationTrip === career) sim.evacuationTrip = null;
	}

	/* places the idle vessel on a planet and syncs the sim's landed base */
	function placeShip(career, sim, planet) {
		clearEvacuation(career, sim);
		returnLandingVisits.delete(career);
		career.at = planet;
		career.plannedLanding = -1;
		career.flying = false;
		setCommercial(career, -1);
		if (planet < 0) {
			career.stranded = true;
			sim.relocate(GravitySim.NO_BODY);
			return;
		}
		career.stranded = career.pads[planet].catapult === null &&
			planet !== career.capitalPlanet;
		sim.relocate(planet);
	}

	/* Deterministic spawn near the world centre for a space start: all companies
	 * share one central cluster with a small per-company offset, pushed clear of
	 * any active planet disc so no ship collides on frame zero. */
	function spaceSpawnClear(world, mask, x, y, padPx) {
		if (!world || !world.planetX) return true;
		const limit = world.planetCount || OrbitWorld.PLANETS;
		for (let p = 0; p < limit; p++) {
			if (mask && mask[p] === 0) continue;
			let dx = x - world.planetX[p];
			let dy = y - world.planetY[p];
			if (world.periodic) {
				dx = GravitySim.minImage(dx, world.width);
				dy = GravitySim.minImage(dy, world.height);
			}
			const r = (world.planetR[p] || 10) + padPx;
			if (dx * dx + dy * dy < r * r) return false;
		}
		return true;
	}

	function spaceSpawnAt(world, mask, seed, index) {
		const W = world && world.width ? world.width : OrbitWorld.WORLD_W;
		const H = world && world.height ? world.height : OrbitWorld.WORLD_H;
		let cx = W * 0.5;
		let cy = H * 0.5;
		const baseTurn = (OrbitWorld.hashBits(seed >>> 0, 0, SALT_HQ) & 0xffff) / 65536 * Math.PI * 2;
		for (let k = 0; k < 24 && !spaceSpawnClear(world, mask, cx, cy, 42); k++) {
			const ang = baseTurn + (k + 1) * 2.399963229728653;
			const rad = 28 + k * 14;
			cx = W * 0.5 + Math.cos(ang) * rad;
			cy = H * 0.5 + Math.sin(ang) * rad;
		}
		const idx = Math.max(0, Math.floor(index || 0));
		const ang = baseTurn + idx * 2.399963229728653;
		const rad = SPACE_START_OFFSET_PX + (idx % 3) * 6;
		let x = cx + Math.cos(ang) * rad;
		let y = cy + Math.sin(ang) * rad;
		for (let k = 0; k < 16 && !spaceSpawnClear(world, mask, x, y, 22); k++) {
			const nudge = rad + (k + 1) * 12;
			x = cx + Math.cos(ang + k * 0.35) * nudge;
			y = cy + Math.sin(ang + k * 0.35) * nudge;
		}
		if (world && world.periodic) {
			x = GravitySim.wrap(x, W);
			y = GravitySim.wrap(y, H);
		}
		return { x: x, y: y };
	}

	function openSpaceStartFlight(career, sim, pos) {
		clearEvacuation(career, sim);
		returnLandingVisits.delete(career);
		setCommercial(career, -1);
		career.at = -1;
		career.plannedLanding = -1;
		career.flying = true;
		career.stranded = false;
		sim.relocate(GravitySim.NO_BODY);
		sim.cargo.x = pos.x;
		sim.cargo.y = pos.y;
		sim.cargo.vx = 0;
		sim.cargo.vy = 0;
		sim.status = GravitySim.STATUS_FLYING;
		sim.origin = GravitySim.NO_BODY;
		sim.angle = 0;
		sim.speed = 0;
		sim.flightTime = 0;
		sim.flightLength = 0;
		sim.flightFieldT = sim.fieldT;
		sim.liveSteps = 0;
		sim.acc = 0;
		/* a career flight has no time cap (the preview horizon is a render
		 * budget, not a flight limit) */
		sim.stepLimit = Infinity;
		sim.limitReason = GravitySim.END_TIME;
		sim.endReason = GravitySim.END_OPEN;
		sim.endBody = GravitySim.NO_BODY;
		sim.visited.fill(0);
		sim.visitedCount = 0;
		sim.visitStep = 0;
		sim.trailCount = 0;
		sim.trailStride = 2;
		sim.addVisits(sim.markSystemsAt(pos.x, pos.y, sim.visited));
		sim.recordTrail();
		openFlight(career.ledger, sim, 0);
	}

	/* a career begins with the vessel on HQ and the sim gating on the network;
	 * every career in one run joins the same galaxy, so pads are shared ground */
	/* `isBot` picks the company's start-gift budget (bot or human) */
	function startCareer(career, sim, seed, trade, cheat, galaxy, homePlanet, startMode, isBot) {
		const mode = startMode === START_SPACE || startMode === START_CAPITAL ||
			startMode === START_AUCTION ? startMode : START_PLANET;
		career.galaxy = galaxy || null;
		career.market = galaxy && galaxy.market ? galaxy.market : null;
		let plannedHome = mode === START_PLANET ? homePlanet : -1;
		if (plannedHome === undefined && galaxy && galaxy.mapSeats &&
			galaxy.actors.length < galaxy.mapSeats.length) {
			plannedHome = galaxy.mapSeats[galaxy.actors.length];
		}
		resetCareer(career, seed, trade, cheat, plannedHome, sim);
		if (mode === START_AUCTION && career.cheat !== CHEAT_ENDGAME) {
			career.ledger.purse = price(career, AUCTION_START_PURSE);
		}
		if (career.cheat !== CHEAT_ENDGAME && !freeFlyOn()) {
			grantStartGifts(career, giftBudget(isBot === true));
		}
		career.forceScale = sim.forceScale;
		if (galaxy) joinGalaxy(career, galaxy);
		else syncCareerNetwork(career);
		sim.attachCareer(career);
		/* the reveal predicts each company through its own sim (never saved) */
		career.sim = sim;
		if (mode === START_SPACE) {
			if (career.cheat !== CHEAT_ENDGAME) {
				career.ledger.purse += SPACE_START_BONUS;
				career.ship.engine = OrbitTech.ENGINES[0];
				career.ship.tank = OrbitTech.TANKS[1];
				ownPart(career, career.ship.engine);
				ownPart(career, career.ship.tank);
				career.ship.fuelKg = SPACE_START_FUEL_KG;
				refitShip(career);
			}
			const spawnSeed = galaxy && Number.isFinite(galaxy.seed) ? galaxy.seed : seed;
			const spawnIndex = galaxy ? career.index : 0;
			openSpaceStartFlight(career, sim,
				spaceSpawnAt(trade.world, career.planetMask, spawnSeed, spawnIndex));
			return;
		}
		if (mode === START_CAPITAL || mode === START_AUCTION) {
			if (mode === START_CAPITAL && career.cheat !== CHEAT_ENDGAME) {
				career.ledger.purse += CAPITAL_START_BONUS;
			}
			const cap = career.capitalPlanet >= 0 ? career.capitalPlanet
				: (trade.world && trade.world.capitalPlanet >= 0 ? trade.world.capitalPlanet : 0);
			placeShip(career, sim, cap);
			refreshBoard(career, trade, 0);
			return;
		}
		placeShip(career, sim, career.hq);
	}

	/* The practice run (0.8.22 §3): one company on the field the seed made —
	 * no rivals, no opening search, no special planets and no end state; the
	 * career law everywhere else. The caller owns the world and the galaxy
	 * (the market is bound to the galaxy already); this opens the profile
	 * switch and starts the company on them.
	 *
	 * A practice opens in SPACE (0.8.23): a coasting, fuelled hull on a clear
	 * point of the field, FC-1 fitted, nothing yet fallen into. The gas is the
	 * subject, so the first thing the player does is dive into a sky — not
	 * launch out of one. The home world stays `career.hq` (the field's seeded
	 * people world), so the panel's "new field" and a crash return
	 * (`practiceReturn`) land where they always did. */
	function startFreeFly(career, sim, seed, trade, galaxy, engineTier) {
		setFreeFly(true);
		setSpecialPlanets(false);
		startCareer(career, sim, seed, trade, null, galaxy, undefined, START_PLANET, false);
		openPracticeFlight(career, sim, trade.world, seed, engineTier);
		return career;
	}

	/* the sim the run actually flies: `startCareer` attaches the career to the
	 * sim a caller passes, but every later field rebuild (the panel's geometry
	 * knobs) goes to the page's live sim, which can be another object. The
	 * space opening lands on that one, so the coast a player sees is the coast
	 * the career's ship record describes. */
	function practiceFlightSim(career, fallback) {
		return career && career.sim && career.sim.planetX ? career.sim : fallback;
	}

	/* the smallest room the opening coast needs beyond a core; a wider pocket
	 * is better but not at the price of flying a corner of the map */
	const PRACTICE_OPEN_MIN_PX = 80;

	/* FC-1 fitted by a start rather than by the shop: the practice carries
	 * the collector from frame one. The toggle's own refusal is ground-only
	 * (the shop fits parts on a world) and a practice opens in space, so this
	 * books the part and the refit directly — and charges nothing, because a
	 * practice profile pays for nothing (`freeFlyOn` does the same for the
	 * shop's toggle). */
	function fitCollectorOnStart(career) {
		if (!career || !career.ship || career.ship.fuelCollector) return false;
		ownPart(career, OrbitTech.FUEL_COLLECTOR);
		career.ship.fuelCollector = true;
		refitShip(career);
		refreshCareerMedic(career);
		return true;
	}

	/* how far a point sits outside the nearest in-play core, in px: the
	 * practice's one test for "is there room here" (a spawn, a coast, a test) */
	function practiceClearance(world, mask, x, y) {
		if (!world || !world.planetX) return Infinity;
		const W = world.width || OrbitWorld.WORLD_W;
		const H = world.height || OrbitWorld.WORLD_H;
		const limit = world.planetCount || OrbitWorld.PLANETS;
		let worst = Infinity;
		for (let p = 0; p < limit; p++) {
			if (mask && mask[p] === 0) continue;
			const core = world.planetR ? world.planetR[p] : 0;
			if (!(core > 0)) continue;
			let dx = x - world.planetX[p];
			let dy = y - world.planetY[p];
			if (world.periodic) {
				dx = GravitySim.minImage(dx, W);
				dy = GravitySim.minImage(dy, H);
			}
			const gap = Math.sqrt(dx * dx + dy * dy) - core;
			if (gap < worst) worst = gap;
		}
		return worst;
	}

	/* the widest pocket the field leaves: the point farthest outside every
	 * world's core, so a practice opens where nothing is about to swallow it.
	 * The space start's own spawn only guarantees "not inside a world" — on a
	 * crowded field the world centre is inside some sky, and a hull at rest
	 * falls in within a second or two. A deterministic golden-angle spiral
	 * over the map is scored against each in-play core (a lone star included:
	 * its gravity is the strongest thing on the field), and the best point
	 * wins. `pad` is the clearance a point wants beyond a core: enough room
	 * to see a disc, aim and burn before the well takes over. */
	const PRACTICE_SPAWN_PAD_PX = 150;
	/* a pocket this wide beyond a core is safe enough to open in; the pull
	 * then trades surplus clearance for a view of the field */
	const PRACTICE_SPAWN_SAFE_PX = 240;
	const PRACTICE_SPAWN_CENTRE_PULL = 0.35;
	/* the opening coast (px/s): slow enough to read the field, fast enough
	 * that the nearest well is a shape to steer by, not a fall */
	const PRACTICE_OPEN_SPEED = 18;
	const ENDLESS_CRUISE_SPEED = 36;
	/* how far ahead the opening coast looks for a world, and the room it
	 * wants there before the seeded heading is kept */
	const PRACTICE_OPEN_LOOK_SEC = 45;
	const PRACTICE_OPEN_LOOK_PAD_PX = 90;
	/* the practice fit's tank (2026-12-11): IMP-2 with a half-full FT-2, so a
	 * dive has a reason — the scoop is the first thing the practice teaches,
	 * and a full tank would fly the whole first lesson without it. Every
	 * practice flight starts on the same ration, a resumed one included. */
	const PRACTICE_FUEL_FRAC = 0.5;

	/* the practice ration on a tank: what a fresh flight opens with and what a
	 * resumed one gets back (never a full tank, never nothing) */
	function practiceFuelKg(tank) {
		return tank ? Math.round(tank.fuelCap * PRACTICE_FUEL_FRAC) : 0;
	}

	function practiceSpawnAt(world, mask, seed) {
		if (!world || !world.planetX) return { x: 0, y: 0 };
		const W = world.width || OrbitWorld.WORLD_W;
		const H = world.height || OrbitWorld.WORLD_H;
		const limit = world.planetCount || OrbitWorld.PLANETS;
		const periodic = Boolean(world.periodic);
		const gapAt = (x, y, pad) => {
			let worst = Infinity;
			for (let p = 0; p < limit; p++) {
				if (mask && mask[p] === 0) continue;
				const core = world.planetR ? world.planetR[p] : 0;
				if (!(core > 0)) continue;
				let dx = x - world.planetX[p];
				let dy = y - world.planetY[p];
				if (periodic) {
					dx = GravitySim.minImage(dx, W);
					dy = GravitySim.minImage(dy, H);
				}
				const gap = Math.sqrt(dx * dx + dy * dy) - core - pad;
				if (gap < worst) worst = gap;
			}
			return worst;
		};
		const clearance = (x, y) => gapAt(x, y, PRACTICE_SPAWN_PAD_PX);
		/* a coarse grid, offset by the seed's own turn so no two seeds probe the
		 * same points: the field is a handful of wells, so the best cell is
		 * always the best pocket within a few tens of px. Cheap enough for a
		 * start (about a thousand distance sums) and deterministic. */
		const turn = (OrbitWorld.hashBits(seed >>> 0, 0, SALT_HQ) & 0xffff) / 65536;
		const cols = 40;
		const rows = 26;
		/* clearance beyond a core is what keeps the opening safe, but past
		 * `PRACTICE_SPAWN_SAFE_PX` more of it buys nothing and only pushes the
		 * spawn to a far corner; the second term pulls it back toward the
		 * field's middle, where the worlds (and so the sky to dive into) are */
		const scoreAt = (x, y) => Math.min(clearance(x, y), PRACTICE_SPAWN_SAFE_PX) -
			PRACTICE_SPAWN_CENTRE_PULL *
				Math.sqrt((x - W * 0.5) * (x - W * 0.5) + (y - H * 0.5) * (y - H * 0.5));
		let bestX = W * 0.5;
		let bestY = H * 0.5;
		let bestScore = scoreAt(bestX, bestY);
		/* the roomiest cell too: a coarse grid can miss a pocket between two
		 * cells, so the best cell is refined by a short seeded walk before it
		 * is trusted (the practice never opens inside a sky) */
		let cellX = bestX;
		let cellY = bestY;
		for (let row = 0; row < rows; row++) {
			const y = H * (row + 0.5) / rows;
			for (let col = 0; col < cols; col++) {
				const x = W * (col + 0.5) / cols;
				/* a seeded per-cell nudge, so the pocket is not read off the
				 * grid lines and two seeds do not share a spawn point */
				const nudgeX = ((col * 7 + row * 3) % 5 - 2) * turn * 3;
				const nudgeY = ((col * 3 + row * 5) % 5 - 2) * (1 - turn) * 3;
				const px = Math.max(8, Math.min(W - 8, x + nudgeX));
				const py = Math.max(8, Math.min(H - 8, y + nudgeY));
				const score = scoreAt(px, py);
				if (score > bestScore) {
					bestScore = score;
					cellX = px;
					cellY = py;
				}
			}
		}
		/* refine: a seeded ring around the winning cell, kept only when it is
		 * both roomier and still in the middle of the field */
		bestX = cellX;
		bestY = cellY;
		for (let k = 0; k < 24; k++) {
			const ang = turn * Math.PI * 2 + k * 2.399963229728653;
			const rad = 4 + k * 2.5;
			const px = Math.max(8, Math.min(W - 8, cellX + Math.cos(ang) * rad));
			const py = Math.max(8, Math.min(H - 8, cellY + Math.sin(ang) * rad));
			const score = scoreAt(px, py);
			if (score > bestScore) {
				bestScore = score;
				bestX = px;
				bestY = py;
			}
		}
		return { x: bestX, y: bestY };
	}

	/* the heading of the opening coast: the seeded direction when the first
	 * stretch of it stays clear of every core, else the direction whose
	 * stretch stays clear by the widest margin. The stretch is
	 * `PRACTICE_OPEN_LOOK_SEC` of travel — long enough to read the field, and
	 * short enough that the ship is the player's before the coast runs out.
	 * `want` is the room that direction asks for beyond a core; a field can be
	 * tighter than that, so the seeded heading survives when it already meets
	 * the smaller of `want` and what the field can offer at all. */
	function practiceOpenHeading(world, mask, spawn, seeded, want) {
		if (!world || !world.planetX) return seeded;
		const W = world.width || OrbitWorld.WORLD_W;
		const H = world.height || OrbitWorld.WORLD_H;
		const limit = world.planetCount || OrbitWorld.PLANETS;
		const periodic = Boolean(world.periodic);
		const reach = PRACTICE_OPEN_SPEED * PRACTICE_OPEN_LOOK_SEC;
		const clearAhead = (heading) => {
			const cos = Math.cos(heading);
			const sin = Math.sin(heading);
			let worst = Infinity;
			for (let step = 0; step <= 12; step++) {
				let x = spawn.x + cos * reach * step / 12;
				let y = spawn.y + sin * reach * step / 12;
				if (periodic) { x = GravitySim.wrap(x, W); y = GravitySim.wrap(y, H); }
				for (let p = 0; p < limit; p++) {
					if (mask && mask[p] === 0) continue;
					const core = world.planetR ? world.planetR[p] : 0;
					if (!(core > 0)) continue;
					let dx = x - world.planetX[p];
					let dy = y - world.planetY[p];
					if (periodic) {
						dx = GravitySim.minImage(dx, W);
						dy = GravitySim.minImage(dy, H);
					}
					const gap = Math.sqrt(dx * dx + dy * dy) - core;
					if (gap < worst) worst = gap;
				}
			}
			return worst;
		};
		const safe = Math.max(24, Math.min(PRACTICE_OPEN_LOOK_PAD_PX,
			want === undefined ? PRACTICE_OPEN_LOOK_PAD_PX : want));
		let best = seeded;
		let bestGap = clearAhead(seeded);
		if (bestGap >= safe) return seeded;
		for (let k = 1; k < 16; k++) {
			const heading = seeded + k * (Math.PI * 2 / 16);
			const gap = clearAhead(heading);
			if (gap > bestGap) { bestGap = gap; best = heading; }
			if (gap >= safe) return heading;
		}
		/* nothing meets the ask: keep the roomiest, which is still the best
		 * heading on this field */
		return best;
	}

	/* the practice's opening flight: the space-start pose, and a slow coast
	 * (a ship at rest would just fall — the field is the subject, not a
	 * wait). The hull is the ordinary practice one plus the collector; the
	 * space-start gifts are not paid, since a practice is not a career. */
	function openPracticeFlight(career, sim, world, seed, engineTier) {
		if (!career || !sim || !world) return false;
		/* the career's own sim when it has one: the panel rebuilds the field on
		 * the live sim, and the opening must live on the same one */
		sim = practiceFlightSim(career, sim);
		let spawn = practiceSpawnAt(world, career.planetMask, seed >>> 0);
		openSpaceStartFlight(career, sim, spawn);
		/* A matched eastbound start for both endless fits. Bounded practice
		 * still chooses a seeded heading with room for a slow coast. */
		const seeded = ((OrbitWorld.hashBits(seed >>> 0, 1, SALT_HQ) & 0xffff) / 65536) * Math.PI * 2;
		const heading = sim.endless ? 0 : practiceOpenHeading(world, career.planetMask, spawn, seeded,
			PRACTICE_OPEN_MIN_PX);
		sim.speed = sim.endless ? ENDLESS_CRUISE_SPEED : PRACTICE_OPEN_SPEED;
		sim.cargo.vx = Math.cos(heading) * sim.speed;
		sim.cargo.vy = Math.sin(heading) * sim.speed;
		/* the collector is the point of the practice (§5): fitted on the ground
		 * by `applyPracticePanel`, and re-fitted here for a caller that starts
		 * the practice without the page's panel (a headless run, a test) */
		if (career.ship && !career.ship.fuelCollector) {
			fitCollectorOnStart(career);
		}
		/* the practice fit: an FT-2, half full, so the first dive is a dive for
		 * fuel and not a sightseeing lap on a full tank. The endless field
		 * flies its own engine ladder (0.8.27 IMP-e2/IMP-e3): both rungs are
		 * owned so the parts menu can switch between them, and the fitted one
		 * follows the rung the preset asked for. An endless run opens on a
		 * FULL FT-2 instead — the field's wells price an escape at tens of kg,
		 * so the ration has to fund multiple correction burns up front (FT-1's
		 * 40 kg would be stranded halfway). */
		if (career.cheat !== CHEAT_ENDGAME) {
			if (sim.endless && (engineTier === 2 || engineTier === 3)) {
				career.ship.engine = OrbitTech.ENDLESS_ENGINES[engineTier === 3 ? 1 : 0];
				for (const endlessEngine of OrbitTech.ENDLESS_ENGINES) ownPart(career, endlessEngine);
			}
			career.ship.tank = sim.endless ? OrbitTech.ENDLESS_TANKS[1] : OrbitTech.TANKS[2];
			ownPart(career, career.ship.tank);
			if (sim.endless) {
				for (const endlessTank of OrbitTech.ENDLESS_TANKS) ownPart(career, endlessTank);
			}
			career.ship.fuelKg = sim.endless ? career.ship.tank.fuelCap
				: practiceFuelKg(career.ship.tank);
			if (sim.endless) {
				career.ship.repairDrone = OrbitTech.REPAIR_DRONES[2];
				ownPart(career, career.ship.repairDrone);
			}
			refitShip(career);
		}
		return true;
	}

	/* A practice flight that ended without a landing (0.8.22 §3.2): the spec is
	 * that the hull always comes home, so a lost dive does not end the run. The
	 * hull is put back on its home planet, sound and on the practice ration —
	 * the one place a practice restarts from, exactly like a fresh one, so the
	 * player launches again instead of being stranded in space. */
	function practiceHomeReturn(career, field) {
		if (!career || !field) return false;
		placeShip(career, field, career.hq >= 0 ? career.hq : 0);
		return true;
	}

	/* The practice's two live part scalars (0.8.22 §5): `imp` scales the fitted
	 * engine's thrust and exhaust speed, `ft` the fitted tank's capacity and its
	 * own empty mass, so the panel tunes IMP-x power and FT-x capacity without
	 * buying a rung. The stock part is kept beside the tuned copy (`part.base`),
	 * so a changed slider re-tunes from the ladder value and never compounds. */
	function practiceScaledEngine(engine, imp) {
		const base = engine.base || engine;
		const k = Number.isFinite(imp) ? imp : 1;
		return {
			id: base.id, tier: base.tier, thrust: base.thrust * k,
			isp: base.isp * k, mass: base.mass, buildCost: base.buildCost, base: base
		};
	}

	function practiceScaledTank(tank, ft) {
		const base = tank.base || tank;
		const k = Number.isFinite(ft) ? ft : 1;
		return {
			id: base.id, tier: base.tier, fuelCap: base.fuelCap * k,
			emptyMass: base.emptyMass * k, buildCost: base.buildCost,
			hullStrength: base.hullStrength, base: base
		};
	}

	/* Apply the panel scalars to the practice hull's fitted parts and clamp the
	 * fuel onto the new capacity. The whole owned ladder keeps the stock records,
	 * so a refit in a practice re-tunes the newly fitted part with this call. */
	function applyPracticeFit(career) {
		if (!career || !career.ship || !freeFlyOn()) return false;
		const ship = career.ship;
		if (ship.engine) ship.engine = practiceScaledEngine(ship.engine, ship.practiceImp);
		if (ship.tank) ship.tank = practiceScaledTank(ship.tank, ship.practiceTank);
		if (ship.tank) ship.fuelKg = Math.min(ship.fuelKg, ship.tank.fuelCap);
		refitShip(career);
		return true;
	}

	/* ── end ── covered planets, checkEnded, liquidateCareer */

	/* the Capital's fixed imperial rail counts as covered, so "a catapult on
	 * every active planet" stays winnable even though nobody can build there */
	function capitalCovered(career) {
		return career.capitalPlanet >= 0 && planetInPlay(career, career.capitalPlanet) ? 1 : 0;
	}

	/* a seized planet is covered by the rebel rail for good, and lone stars
	 * never accept pads: the completion count asks only for buildable worlds */
	function coveredPlanets(career) {
		let covered = capitalCovered(career);
		const market = career.market;
		if (!market) return covered;
		for (let p = 0; p < OrbitWorld.PLANETS; p++) {
			if (!planetInPlay(career, p)) continue;
			if (p === career.capitalPlanet) continue;
			if (market.seized[p] || market.star[p]) covered += 1;
		}
		return covered;
	}

	const ENDGAME_WARNING_STEPS = Math.round(120 / GravitySim.DT);

	function checkEnded(career) {
		if (freeFlyOn() && career.ended === CAREER_OPEN) {
			career.recoverySteps = -1;
			return CAREER_OPEN;
		}
		if (career.ended !== CAREER_OPEN) return career.ended;
		/* a swapped fleet context never judges the company: a fleet loss is
		 * a notice, and no fleet call may tick or clear the recovery (0.7.45) */
		if (career.fleetShip) return career.ended;
		if (career.evacuating || career.flying) {
			career.recoverySteps = -1;
			return CAREER_OPEN;
		}
		const purse = career.ledger.purse;
		if (!negativeBalanceLaunchOn() &&
			(purse < -1e-9 || (!careerShipUsable(career) && purse + 1e-9 < repairCost(career)))) {
			if (career.recoverySteps < 0) {
				career.recoverySteps = 0;
				career.recoveryEpisode++;
			}
			return CAREER_OPEN;
		}
		career.recoverySteps = -1;
		if (career.cheat === null && career.padCount >= career.planetCount - coveredPlanets(career)) {
			career.ended = CAREER_COMPLETE;
			career.satellite = null;
		}
		return career.ended;
	}

	function liquidateCareer(career) {
		career.ended = CAREER_BROKE;
		career.satellite = null;
		const pads = career.galaxy ? career.galaxy.commercialPads :
			(career.commercialPads = Array(OrbitWorld.PLANETS).fill(null));
		for (let p = 0; p < career.pads.length; p++) {
			const pad = career.pads[p];
			if (!pad.catapult) continue;
			const rail = pads[p];
			if (!rail || pad.catapult.tier > rail.catapult.tier ||
				(pad.catapult.tier === rail.catapult.tier && pad.battery.capacity > rail.battery.capacity)) {
				pads[p] = { catapult: pad.catapult, panel: pad.panel, battery: pad.battery,
					chargeKwh: pad.battery.capacity, reservedKwh: 0, commercial: true };
			}
			clearPad(career, p);
		}
		syncCareerNetwork(career);
	}

	Object.assign(GravityGame, {
		coveredPlanets, careerStats, mapStats, sampleStats, START_PLANET, START_SPACE, START_CAPITAL, START_AUCTION,
		SPACE_START_FUEL_KG, SPACE_START_BONUS, CAPITAL_START_BONUS, AUCTION_START_PURSE,
		CAREER_BROKE, CAREER_COMPLETE, createCareer, resetCareer, startCareer, startFreeFly, checkEnded, placeShip,
		ENDGAME_WARNING_STEPS, capitalCovered, joinGalaxy, installStockUpgrades, fillLight,
		FLEET_COST, FLEET_RESERVE, FLEET_GAP, createFlightBlock, saveCareerContext,
		loadCareerContext, storeCareerContext, restoreCareerContext, fleetBuyRefusal, buyFleetShip,
		restoreFleetShip, careerEndedTag, careerShipSim, satelliteRefusal,
		launchSatellite, stepSatellites, spaceSpawnAt, openPracticeFlight,
		practiceSpawnAt, practiceClearance, practiceHomeReturn, practiceFuelKg, applyPracticeFit, ENDLESS_CRUISE_SPEED
	});
	Object.assign(inner, {
		placeShip, checkEnded, liquidateCareer, careerShipSim, satelliteRefusal,
		launchSatellite, stepSatellites, fitCollectorOnStart, openPracticeFlight,
		practiceSpawnAt, practiceClearance, practiceHomeReturn, practiceFuelKg, applyPracticeFit
	});
});
