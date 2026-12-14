/*
 * Building: pad fit, known gear, buildGear and bulk upgrades, parts, and
 * the HQ radar.
 * not here: research and prototypes → game_science.js
 *
 * Part of GravityGame (load order: PARTS in gravity_game.js).
 */
(typeof module !== 'undefined' && module.exports
	? attach => { module.exports = attach; }
	: attach => globalThis.GravityGame.part('game_build.js', attach)
)(function (GravityGame, inner) {
	'use strict';
	const {
		GravitySim, OrbitEcon, OrbitTech, CHEAT_COMMUNISM, CAREER_OPEN, OWNER_COMMERCIAL,
		price, canPay, refitShip, rebelRail, claimOwner, syncCareerNetwork, refreshCareerMedic,
		uninstallRefusal, emptyWorld, starWorld, syncNonTradeMask, emptyInPlay, freeFlyOn
	} = inner;

	function fitPad(career, planet, catapult, panel, battery) {
		const pad = career.pads[planet];
		if (pad.catapult === null) career.padCount += 1;
		pad.catapult = catapult;
		pad.panel = panel;
		pad.battery = battery;
		pad.chargeKwh = battery.capacity;
	}

	/* --- radar (0.7.49): the HQ facility that reveals every ship's landing --
	 * The HQ sees the whole map and broadcasts to the ship, so one build
	 * covers every company flight: a ghost on each ship's predicted
	 * trajectory with the time to its next landing. It is a boolean company
	 * flag plus the spend — no pad, no ship slot. The reveal is each ship's
	 * own `predictFlight`, so a ghost matches what that ship will actually
	 * do. Cost sits between EMC-1 (3.04) and EMC-2 (7.83), so a company
	 * builds EMC-1 before radar. */
	const RADAR_COST = 6;
	/* per-ship prediction cap, the aim-trace class, so the reveal never
	 * stalls a frame: a fixed CPU budget in real milliseconds (the same
	 * class as the aim trace), and a memo so parked skies and other ships'
	 * frames cost nothing. A trace the budget truncates (a long coast) shows
	 * its partial path with no landing ghost, exactly like the live flight
	 * prediction the page already draws at its own budget. */
	const RADAR_BUDGET_MS = 6;
	/* the landing-time race the reveal makes visible: a destination another
	 * ship is heading to is taken, so a radar company concedes this fraction
	 * of the landing's value — unless its own shot lands there first, in which
	 * case it beats the rival and gains the same fraction */
	const RADAR_AVOID = 0.25;
	const RADAR_BEAT = RADAR_AVOID;

	/* pure build gate: at the HQ, career open, the purse covers it */
	function canBuildRadar(career) {
		return career.ended === CAREER_OPEN && career.hq >= 0 &&
			career.at === career.hq && canPay(career, RADAR_COST);
	}

	/* the facility itself: money into property, the flag is the whole machine */
	function buildRadar(career) {
		if (career.radar || !canBuildRadar(career)) return false;
		career.ledger.purse -= price(career, RADAR_COST);
		career.buildSpent += price(career, RADAR_COST);
		career.radar = true;
		return true;
	}

	/* predict one ship for the reveal, memoised on the career; false when it
	 * is parked (or on the tow). The trace reads only flight state —
	 * flightFieldT is a function of liveSteps, the cargo carries the rest —
	 * so a static sky never re-predicts, and the one flight-state change a
	 * step does not carry (an impulse burn) invalidates the memo through
	 * its velocity alone. `keep` is a sim whose buffers someone else
	 * maintains this frame (the page's active aim or flight trace): read
	 * them, never re-predict over them. */
	function radarPredict(career, keep) {
		const sim = career.sim;
		if (!sim) return false;
		const stamp = career.radarStamp;
		if (sim.status !== GravitySim.STATUS_FLYING || career.evacuating) {
			stamp.steps = -1;
			return false;
		}
		if (keep === sim) return true;
		if (stamp.steps !== sim.liveSteps || stamp.t0 !== sim.flightFieldT ||
			stamp.vx !== sim.cargo.vx || stamp.vy !== sim.cargo.vy) {
			sim.predictFlight(RADAR_BUDGET_MS);
			stamp.steps = sim.liveSteps;
			stamp.t0 = sim.flightFieldT;
			stamp.vx = sim.cargo.vx;
			stamp.vy = sim.cargo.vy;
		}
		return true;
	}

	/* one pooled record per ship; the pool grows only when a company joins */
	const radarRecordPool = [];

	function radarFill(out, count, career, world, keep) {
		const sim = career.sim;
		if (!sim) return count;
		if (radarRecordPool.length <= count) {
			radarRecordPool.push({ career: null, sim: null, x: 0, y: 0,
				predX: null, predY: null, predCount: 0, landStep: -1, tLand: 0, body: -1 });
		}
		const record = radarRecordPool[count];
		out[count] = record;
		if (!radarPredict(career, keep)) {
			const parked = career.at >= 0 && !career.evacuating;
			record.career = career;
			record.sim = sim;
			record.x = parked ? world.planetX[career.at] : sim.cargo.x;
			record.y = parked ? world.planetY[career.at] : sim.cargo.y;
			record.predX = null;
			record.predY = null;
			record.predCount = 0;
			record.landStep = -1;
			record.tLand = 0;
			record.body = -1;
			return count + 1;
		}
		const landed = sim.predReason === GravitySim.END_IMPACT && sim.predBody >= 0;
		record.career = career;
		record.sim = sim;
		record.x = sim.cargo.x;
		record.y = sim.cargo.y;
		/* the sim's own buffers, reused — never copied per frame */
		record.predX = sim.predX;
		record.predY = sim.predY;
		record.predCount = sim.predCount;
		record.landStep = landed ? sim.liveSteps + sim.predSteps : -1;
		record.tLand = landed ? sim.predSteps * GravitySim.DT : 0;
		record.body = landed ? sim.predBody : -1;
		return count + 1;
	}

	/* the reveal: one record per ship the company's HQ sees — its own ship
	 * first, then the galaxy's — into the caller-owned array; the count.
	 * Global by design (no range limit), landing trajectories only. */
	function radarShips(out, humanCareer, world, keep) {
		if (!humanCareer || !humanCareer.radar) return 0;
		let count = radarFill(out, 0, humanCareer, world, keep);
		const actors = humanCareer.galaxy ? humanCareer.galaxy.actors : null;
		for (let i = 0; actors && i < actors.length; i++) {
			if (actors[i] !== humanCareer) {
				count = radarFill(out, count, actors[i], world, keep);
			}
		}
		return count;
	}

	function ownPart(career, item) {
		if (item !== null) career.owned[item.id] = true;
	}

	/* --- colonization kit (0.7.44) --------------------------------------- */

	/*
	 * The kit is the one door into an uninhabited world: bought at a settled
	 * berth (the HQ, the Capital or an own pad — places with a company
	 * presence), carried as dead mass, and consumed by landing on an empty
	 * world. It prices more than a HOLD-8 can carry, so the hold gate doubles
	 * as the tech gate, and it costs endgame money. Every gate also names
	 * itself in the shop, so the player reads the same refusal twice.
	 */
	function kitRefusal(career) {
		if (!career || career.ended !== CAREER_OPEN) return 'career closed';
		/* no colonies in a practice (0.8.22 §3.2): the empty worlds of its
		 * plain field are scenery, not targets, and no kit is carried */
		if (freeFlyOn()) return 'no colony kit in a practice';
		if (career.ship.colonyKit) return 'kit already aboard';
		if (career.contract >= 0) return 'finish or drop the contract first';
		if (career.at < 0) return 'land to buy the kit';
		if (career.at !== career.hq && career.at !== career.capitalPlanet &&
			career.pads[career.at].catapult === null) {
			return 'buy the kit at your HQ, the Capital or an own pad';
		}
		if (emptyWorld(career, career.at)) return 'buy the kit at a settled port';
		if (career.ship.hold.capacity - career.ship.cargoTons < OrbitTech.COLONY_KIT.mass) {
			return 'not enough free hold capacity for the 12 t kit';
		}
		if (emptyInPlay(career) === 0) return 'no uninhabited world left';
		if (!canPay(career, OrbitTech.COLONY_KIT.cost)) return 'purse too small';
		return '';
	}

	function buyColonyKit(career) {
		if (kitRefusal(career) !== '') return false;
		career.ledger.purse -= price(career, OrbitTech.COLONY_KIT.cost);
		career.buildSpent += price(career, OrbitTech.COLONY_KIT.cost);
		career.ship.colonyKit = true;
		refitShip(career);
		refreshCareerMedic(career);
		inner.checkEnded(career);
		return true;
	}

	/* FC-1 fuel collector (0.8.21 §5): heavy endgame ship equipment, fitted or
	 * stowed wherever the ship is landed, like any refit. A tank is the one
	 * gate — without one there is nothing to fill. A fitted collector stays
	 * owned, so stowing it is free and fitting it back costs nothing. */
	function collectorRefusal(career) {
		if (!career || career.ended !== CAREER_OPEN) return 'career closed';
		if (career.ship.fuelCollector) return '';
		if (career.at < 0) return 'land to fit the collector';
		if (!career.ship.tank || career.ship.tank.fuelCap <= 0) return 'fit a fuel tank first';
		if (!career.owned[OrbitTech.FUEL_COLLECTOR.id] && !freeFlyOn() &&
			!canPay(career, OrbitTech.FUEL_COLLECTOR.cost)) return 'purse too small';
		return '';
	}

	function toggleFuelCollector(career) {
		if (collectorRefusal(career) !== '') return false;
		if (career.ship.fuelCollector) {
			career.ship.fuelCollector = false;
		} else {
			if (!career.owned[OrbitTech.FUEL_COLLECTOR.id]) {
				if (!freeFlyOn()) {
					career.ledger.purse -= price(career, OrbitTech.FUEL_COLLECTOR.cost);
					career.buildSpent += price(career, OrbitTech.FUEL_COLLECTOR.cost);
				}
				ownPart(career, OrbitTech.FUEL_COLLECTOR);
			}
			career.ship.fuelCollector = true;
		}
		refitShip(career);
		refreshCareerMedic(career);
		inner.checkEnded(career);
		return true;
	}

	function repairDroneRefusal(career, drone) {
		if (!career || career.ended !== CAREER_OPEN) return 'career closed';
		if (career.at < 0 || career.flying) return 'land to fit a repair drone';
		if (!drone || !OrbitTech.REPAIR_DRONES.includes(drone)) return 'unknown repair drone';
		if (career.ship.repairDrone === drone || career.owned[drone.id] || freeFlyOn()) return '';
		return canPay(career, drone.cost) ? '' : 'purse too small';
	}

	function fitRepairDrone(career, drone) {
		if (repairDroneRefusal(career, drone)) return false;
		if (!career.owned[drone.id]) {
			if (!freeFlyOn()) {
				career.ledger.purse -= price(career, drone.cost);
				career.buildSpent += price(career, drone.cost);
			}
			ownPart(career, drone);
		}
		career.ship.repairDrone = drone;
		refitShip(career);
		inner.checkEnded(career);
		return true;
	}

	function stowRepairDrone(career) {
		if (!career || !career.ship.repairDrone || career.at < 0 || career.flying) return false;
		career.ship.repairDrone = null;
		refitShip(career);
		inner.checkEnded(career);
		return true;
	}

	/* founding: land on an uninhabited world with the kit aboard and consume
	 * it into a colony. The world joins the trade sim (a port with partners),
	 * its visit clock starts paying, and the commercial EMC-1 every inhabited
	 * planet carries becomes its only rail until someone builds there. The
	 * commercial rail may still be too weak for the well; building, impulse
	 * or evacuation can provide an exit. */
	function foundColony(career, trade, step) {
		if (foundRefusal(career) !== '' || !trade || !trade.seedColony) return false;
		const at = career.at;
		const market = career.market;
		const runStep = Number.isFinite(step) ? step : Math.max(0, market.politicsStep);
		market.empty[at] = 0;
		syncNonTradeMask(market);
		if (!trade.seedColony(at)) {
			market.empty[at] = 1;
			syncNonTradeMask(market);
			return false;
		}
		career.ship.colonyKit = false;
		refitShip(career);
		market.lastVisitStep[at] = runStep;
		market.reportStep[at] = runStep;
		market.reportPrev[at] = runStep;
		market.corruption[at] = OrbitEcon.CORRUPTION_TRADITION;
		market.corruptionFloor[at] = OrbitEcon.CORRUPTION_TRADITION;
		market.stamp += 1;
		syncCareerNetwork(career);
		refreshCareerMedic(career);
		inner.checkEnded(career);
		return true;
	}

	/* the founding button names its gates exactly like the shop does */
	function foundRefusal(career) {
		if (!career || career.ended !== CAREER_OPEN) return 'career closed';
		if (career.at < 0) return 'land on the world first';
		if (starWorld(career, career.at)) return 'not a colonizable world';
		if (!emptyWorld(career, career.at) || career.at === career.capitalPlanet ||
			career.at === career.arfPlanet) return 'not an uninhabited world';
		if (!career.ship.colonyKit) return 'no colonization kit aboard';
		return '';
	}

	/* --- building ------------------------------------------------------ */

	/* stock (table) gear is only buildable when it is known: EMC tiers 1-2
	 * start known, panels/batteries/engines/tanks all do, but higher EMCs
	 * (3/4/5) must be unlocked via science — a researched prototype at or
	 * above their rung proves the rung and the stock tier joins the shop;
	 * the invention itself carries its own build cost either way. The
	 * communism cheat unlocks every tier. */
	function gearKnown(career, item) {
		if (!item) return false;
		if (career.cheat === CHEAT_COMMUNISM) return true;
		if (career.owned[item.id]) return true;
		if (career.knownGear && career.knownGear[item.id]) return true;
		return false;
	}

	/* planet ownership: a planet can hold at most one player-owned EMC (plus
	 * the neutral commercial EMC-1 and the evacuate option). Building your
	 * own EMC on a planet that already carries another player's rail is
	 * forbidden — claim the planet by landing on an unclaimed one first. */
	/* a rebel planet: seized ground that never becomes buildable again */
	function planetSeized(career, planet) {
		const market = career.market;
		return market !== null && market.seized[planet] === 1;
	}

	function planetBuildable(career, planet) {
		if (planet === career.capitalPlanet) return false;
		/* lone stars and uninhabited worlds carry no buildable ground */
		if (starWorld(career, planet) || emptyWorld(career, planet)) return false;
		/* a seized planet is the rebels' ground, quelled or not */
		if (rebelRail(career, planet)) return false;
		if (!career.galaxy) return true;
		const owner = claimOwner(career.galaxy, planet);
		return owner === OWNER_COMMERCIAL || owner === career.index;
	}

	/* a battery is storage, not energy: a bought one keeps the charge already in
	 * the pad, clamped to its new capacity. Only a fresh pad (fitPad) starts
	 * charged, because there is no earlier charge to keep. */
	function chargeAfterBattery(pad, battery) {
		pad.chargeKwh = Math.min(pad.chargeKwh, battery.capacity);
	}

	/* a first catapult brings a starter panel and battery (charged) with it;
	 * a panel or battery needs a pad to sit on */
	function buildGear(career, planet, kind, item) {
		if (career.ended !== CAREER_OPEN) return false;
		if (planet === career.capitalPlanet) return false;
		if (rebelRail(career, planet)) return false;
		const pad = career.pads[planet];
		const fresh = kind === OrbitTech.KIND_CATAPULT && pad.catapult === null;
		if (fresh && !planetBuildable(career, planet)) return false;
		if (!fresh && !OrbitTech.upgrades(pad, kind, item)) return false;
		if (!gearKnown(career, item)) return false;
		if (!canPay(career, item.buildCost)) return false;
		career.ledger.purse -= price(career, item.buildCost);
		career.buildSpent += price(career, item.buildCost);
		if (fresh) {
			fitPad(career, planet, item, OrbitTech.PANELS[0], OrbitTech.BATTERIES[0]);
			/* per-company activity (0.8.2 §4): a fresh own site, HQ and start
			 * gifts excluded (they fit pads without buildGear) */
			career.padsBuilt += 1;
		} else {
			pad[kind] = item;
			if (kind === OrbitTech.KIND_BATTERY) chargeAfterBattery(pad, item);
		}
		if (planet === career.at) {
			/* a fresh rail rescues stranding only when it can actually lift
			 * the ship; a pad too weak for the current load leaves the
			 * vessel stranded until an upgrade or evacuation */
			career.stranded = !(OrbitTech.speedLimit(pad.battery.capacity, career.ship.mass,
				pad.catapult, career.forceScale) + 1e-9 >= GravitySim.SPEED_MIN);
		}
		/* a fresh own rail replaces a commercial choice made for the same planet */
		if (fresh && career.commercialPlanet === planet) career.commercialPlanet = -1;
		syncCareerNetwork(career);
		inner.checkEnded(career);
		refreshCareerMedic(career);
		return true;
	}

	function bulkUpgradeCost(career, kind, item) {
		return price(career, OrbitTech.bulkUpgradeCost(career.pads, kind, item));
	}

	/* applies `item` to every already-built facility of `kind` at once */
	function bulkUpgrade(career, kind, item) {
		if (!gearKnown(career, item)) return false;
		const cost = bulkUpgradeCost(career, kind, item);
		if (!canPay(career, cost)) return false;
		for (let i = 0; i < career.pads.length; i++) {
			const pad = career.pads[i];
			if (!OrbitTech.upgrades(pad, kind, item)) continue;
			pad[kind] = item;
			if (kind === OrbitTech.KIND_BATTERY) chargeAfterBattery(pad, item);
		}
		career.ledger.purse -= cost;
		career.buildSpent += cost;
		syncCareerNetwork(career);
		refreshCareerMedic(career);
		return true;
	}

	/*
	 * A ship part is refitted wherever the vessel stands: any planet is a yard,
	 * so the player never has to find HQ to fit an engine. A bought part stays
	 * owned, so swapping back to a lighter owned tier is free; only the engine
	 * has a `null` = none step. The reason the shop prints comes from
	 * partRefusal, never from a second copy of these gates.
	 */
	/* a fit that takes strength may not leave less than OrbitTech.HULL_MIN;
	 * a fit that adds strength is always allowed, so a weak ship can recover */
	const HULL_WEAK = 'hull too weak for this fit';

	function partRefusal(career, kind, item) {
		if (!career || career.at < 0) return 'land on a planet to refit';
		/* the practice's IMP/FT scalars fit a tuned copy of the part, so the
		 * fitted check compares the id, not the record */
		const fitted = career.ship[kind];
		if (fitted === item || (fitted && item && fitted.id === item.id)) return 'already fitted';
		if (item === null) {
			return kind === OrbitTech.KIND_ENGINE ? '' : 'a ' + kind + ' slot cannot be empty';
		}
		if (kind === OrbitTech.KIND_HOLD && item.capacity < career.ship.cargoTons +
			(career.ship.colonyKit ? OrbitTech.COLONY_KIT.mass : 0)) {
			return 'hold too small for cargo and kit';
		}
		if (kind === OrbitTech.KIND_OBS && !item.fitted && career.market && career.market.galaxy) {
			const refusal = uninstallRefusal(career, career.market, career.at);
			if (refusal !== '') return refusal;
		}
		if (OrbitTech.refitStrength(career.ship, career.hullScience, kind, item) < OrbitTech.HULL_MIN &&
			OrbitTech.partStrength(kind, item) < OrbitTech.partStrength(kind, career.ship[kind])) {
			return HULL_WEAK;
		}
		/* the practice refit is free (0.8.22 §3.2): the parts menu replaces
		 * research, so the outfitting is never the subject of a practice */
		if (!freeFlyOn() && !career.owned[item.id] && !canPay(career, item.buildCost)) {
			return 'purse too small';
		}
		return '';
	}

	function installPart(career, kind, item) {
		if (partRefusal(career, kind, item) !== '') return false;
		if (item !== null && !career.owned[item.id]) {
			if (!freeFlyOn()) {
				career.ledger.purse -= price(career, item.buildCost);
				career.buildSpent += price(career, item.buildCost);
			}
			ownPart(career, item);
		}
		/* the refit keeps the hull level, clamped to the new strength pool */
		const level = career.ship.condition * GravityGame.shipStrength(career);
		career.ship[kind] = item;
		career.ship.fuelKg = Math.min(career.ship.fuelKg, career.ship.tank.fuelCap);
		career.ship.condition = level / GravityGame.shipStrength(career);
		refitShip(career);
		refreshCareerMedic(career);
		return true;
	}

	Object.assign(GravityGame, {
		RADAR_COST, RADAR_BUDGET_MS, RADAR_AVOID, RADAR_BEAT, canBuildRadar, buildRadar,
		radarPredict, radarShips, gearKnown, planetBuildable, planetSeized, buildGear,
		bulkUpgradeCost, bulkUpgrade, installPart, partRefusal, HULL_WEAK,
		kitRefusal, buyColonyKit, foundColony, foundRefusal,
		collectorRefusal, toggleFuelCollector, repairDroneRefusal, fitRepairDrone, stowRepairDrone
	});
	Object.assign(inner, {
		fitPad, RADAR_COST, ownPart, gearKnown, planetBuildable,
		buyColonyKit, foundColony
	});
});
