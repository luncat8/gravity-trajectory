/*
 * Career tech tree: planet gear (EM catapult / solar panel / battery), ship
 * parts (cargo hold / impulse engine / fuel tank / auto-helpers), ship mass,
 * the catapult launch model and the per-item "copy spec" balance line. Pure
 * functions of static tables — no DOM, no simulation state, node-safe.
 *
 * Build cost is not a price list: every gear and part with a research family
 * costs a fixed share of the research it took to invent its spec from the
 * initial point (OrbitScience.buildCostOf), so a stock record and a prototype
 * are priced by the same rule. `tier` survives only as the ordinal that sorts
 * the shop and gates upgrades.
 *
 * Planet gear is built once per planet and shared by every visitor; it never
 * adds to ship mass. Only ship parts and cargo do. Every API takes table
 * records (not ids), so the hot path never searches a table; `find` turns an
 * id from a link or a cheat into its record.
 *
 * Units: mass t, force kN, energy kWh, panel power kW, speed px/s of the
 * gravity sim, time s. Launch model:
 *   energy  = KWH_PER_T_V2 · m · v² / efficiency   (drawn from the pad battery)
 *   v_max   = sqrt(2 · maxForce / m · RAIL_M)        (force cap of the rail)
 * so EMC-1 + BAT-1 lifts a 10 t ship to ~92 px/s (the weak end of the
 * 80–120 px/s landing band) and stalls a 38 t load below 50 px/s, while EMC-5
 * reaches the sim's top speed with a dry ship. The optional `forceScale`
 * argument multiplies only the rail force cap; launch energy is unchanged.
 */
(function (root) {
	'use strict';

	const Science = typeof module !== 'undefined' && module.exports
		? require('./orbit_science.js') : root.OrbitScience;

	/* the observation device (0.6.1): the ship part that makes a visit a report
	 * to the Capital. Unfitted, the ship is lighter and its visits pay nothing. */
	/* observation devices: `strength` multiplies the report range in every
	 * weather (OBS-2 reports from twice as far). Every fitted device weighs
	 * the same, so a refit never changes how the ship flies. OBS-2 is sold on
	 * the research curve (1.5 × its fee); OBS-1 keeps the starter's token price. */
	const OBS_MASS = 0.4;
	const OBS = [
		{ id: 'OBS-0', tier: 0, strength: 0, mass: 0, fitted: false, buildCost: 0 },
		{ id: 'OBS-1', tier: 1, strength: 1, mass: OBS_MASS, fitted: true, buildCost: 0.05 },
		{ id: 'OBS-2', tier: 2, strength: 2, mass: OBS_MASS, fitted: true, buildCost: Science.buildCostOf('obs', [2]) }
	];
	const HULL_MASS = 9.6;
	/* the starter ship, dry: the bare hull plus the device every career starts with */
	const SHIP_DRY_MASS = HULL_MASS + OBS[1].mass;
	const KWH_PER_T_V2 = 7.5e-6;
	const RAIL_M = 2800;
	const BURN_SEC = 12;
	const G0 = 9.81;

	/* --- planet gear --------------------------------------------------- */

	/* an EMC claims the planet it stands on: the rail is the money maker, so it is
	 * priced as a long-term infrastructure investment. Tiers 1-2 ship with starter
	 * tech; tiers 3+ require science to unlock. EMC-2 must stay above the starter
	 * purse plus a first arrival's profit (6.00 + ~1.75): a planet the starter rail
	 * cannot leave must not be rescued by pocket change, or the seeded
	 * starter-blocked calibration loses its teeth. buildCost comes from the spec. */
	const CATAPULTS = [
		{ id: 'EMC-1', tier: 1, maxForce: 15, efficiency: 0.62 },
		{ id: 'EMC-2', tier: 2, maxForce: 90, efficiency: 0.71 },
		{ id: 'EMC-3', tier: 3, maxForce: 135, efficiency: 0.80 },
		{ id: 'EMC-4', tier: 4, maxForce: 165, efficiency: 0.85 },
		{ id: 'EMC-5', tier: 5, maxForce: 180, efficiency: 0.88 }
	];

	/* kW. The base SP-1 is unchanged; every upgrade gain is doubled, because a
	 * panel only ever showed up as a slow wait: SP-2 1.0 → 3.8, SP-3 → 8.0,
	 * SP-4 → 14.0 kW. Charging BAT-1 to full takes 90 min of world sunlight on
	 * SP-1 and 24 min on SP-2. A stronger spec also costs more to build — the
	 * price is the research work from the origin (0.40 / 2.15 / 5.64 / 11.74) —
	 * so gains, not kW, are the balance lever: see balance_lab.html. */
	const PANELS = [
		{ id: 'SP-1', tier: 1, power: 1.0 },
		{ id: 'SP-2', tier: 2, power: 3.8 },
		{ id: 'SP-3', tier: 3, power: 8.0 },
		{ id: 'SP-4', tier: 4, power: 14.0 }
	];

	/* capacity kWh, leak fraction per pad minute (`batteryLeak`) — a pad minute
	 * is SUN_SEC_PER_GAME_SEC · 60 game seconds */
	const BATTERIES = [
		{ id: 'BAT-1', tier: 1, capacity: 1.5, leak: 0.001 },
		{ id: 'BAT-2', tier: 2, capacity: 3.0, leak: 0.0008 },
		{ id: 'BAT-3', tier: 3, capacity: 6.0, leak: 0.0006 },
		{ id: 'BAT-4', tier: 4, capacity: 10.0, leak: 0.0004 },
		{ id: 'BAT-5', tier: 5, capacity: 16.0, leak: 0.0003 }
	];

	/* --- ship parts (add mass, refitted on any planet) ------------------ */

	const HOLDS = [
		{ id: 'HOLD-0', tier: 0, capacity: 0, emptyMass: 0.0 },
		{ id: 'HOLD-8', tier: 1, capacity: 8, emptyMass: 1.5 },
		{ id: 'HOLD-24', tier: 2, capacity: 24, emptyMass: 4.0 }
	];

	/* the ladder is the escape ladder (0.8.24 gas): IMP-1 stays the space
	 * engine — the aiming nudge of a shot in open field, and the `maxdist-imp`
	 * sport's single burn — while IMP-2 and IMP-3 are the gas engines. A gas
	 * giant's disc sits deep in its own well (a seeded practice giant wants
	 * 20-90 px/s to leave from its inner half), so the upper rungs buy exhaust
	 * speed in the same order as the rails' launch speeds: one full tank is a
	 * climb out of the air, and IMP-1's drop in the ocean is the point of the
	 * rung. `thrust` also sets the per-burn cap (see burnLimit); `isp` sets how
	 * far a tank's kg go */
	const ENGINES = [
		{ id: 'IMP-1', tier: 1, thrust: 12, isp: 260, mass: 1.0 },
		{ id: 'IMP-2', tier: 2, thrust: 32, isp: 1200, mass: 1.6 },
		{ id: 'IMP-3', tier: 3, thrust: 48, isp: 2000, mass: 2.5 }
	];

	/* The endless explorer's own engines (0.8.27): at career gravity (×1) a
	 * near-core well costs 50–116 px/s to leave and the stock ladder prices
	 * that above a whole practice ration, so the mode's dive-fill-escape loop
	 * never closes on IMP-2/IMP-3. IMP-e* buy the same escape for a third of
	 * the kg (isp) and burn it in one kick (thrust), which is what makes a
	 * 45 kg start fund multiple corrections. A separate table keeps them out
	 * of ENGINES: the ladder, the endgame fit, the science gifts and the
	 * career shop all read that one. Never sold — the practice refit is free. */
	const ENDLESS_ENGINES = [
		{ id: 'IMP-e2', tier: 2, thrust: 108, isp: 18000, mass: 2.2, buildCost: 0 },
		{ id: 'IMP-e3', tier: 3, thrust: 180, isp: 36000, mass: 3.0, buildCost: 0 }
	];

	const TANKS = [
		{ id: 'FT-0', tier: 0, fuelCap: 0, emptyMass: 0.0 },
		{ id: 'FT-1', tier: 1, fuelCap: 40, emptyMass: 0.5 },
		{ id: 'FT-2', tier: 2, fuelCap: 90, emptyMass: 0.9 },
		{ id: 'FT-3', tier: 3, fuelCap: 160, emptyMass: 1.4 }
	];

	/* Endless-only practice tanks (0.8.28): the e-series keeps the familiar
	 * tank masses/capacities but carries a reinforced 400-point hull shell. */
	const ENDLESS_TANKS = [
		{ id: 'FT-e2', tier: 2, fuelCap: 90, emptyMass: 0.9, hullStrength: 400, buildCost: 0 },
		{ id: 'FT-e3', tier: 3, fuelCap: 160, emptyMass: 1.4, hullStrength: 400, buildCost: 0 }
	];

	/* Repair drones are bolt-on equipment, not stock ladder parts. Repair points
	 * are hull-strength points per second; efficiency is points per kg of fuel. */
	const REPAIR_DRONES = [
		{ id: 'RD-1', tier: 1, mass: 0.2, repairRate: 2, fuelEfficiency: 50, cost: 10 },
		{ id: 'RD-2', tier: 2, mass: 0.3, repairRate: 4, fuelEfficiency: 50, cost: 20 },
		{ id: 'RD-3', tier: 3, mass: 0.4, repairRate: 4, fuelEfficiency: 100, cost: 30 }
	];

	const HELPERS = [
		{ id: 'HELP-0', tier: 0, candidates: 0, horizon: 0, buildCost: 0 },
		{ id: 'HELP-1', tier: 1, candidates: 28, horizon: 60, buildCost: 0.5 },
		{ id: 'HELP-2', tier: 2, candidates: 144, horizon: 240, buildCost: 2 }
	];

	/* Single-use colonization kit (0.7.44): bought at a settled port, carried
	 * as dead mass, and consumed by founding a colony on an uninhabited world.
	 * It is cargo equipment, not a slot part: `ship.colonyKit` carries it and
	 * `refitMass`/`shipMass` price its tons. Heavier than a HOLD-8 tier-1 hold
	 * (8 t), so only HOLD-24 can fly it; `cost` is endgame money. */
	const COLONY_KIT = { id: 'COLONY-KIT', mass: 12, cost: 28 };

	/* FC-1 fuel collector (0.8.21 §5): heavy endgame ship equipment — the mass
	 * of the dry starter ship, a price above EMC-3 (drafts/fuel-collector.md) —
	 * that scoops tank fuel inside a gas atmosphere. Like the kit it is
	 * equipment, not a slot part: `ship.fuelCollector` carries it and
	 * `refitMass`/`shipMass` price its tons. Needs a tank to serve. */
	const FUEL_COLLECTOR = { id: 'FC-1', mass: 10, cost: 24 };

	/* SAT-1 reconnaissance satellite (0.8.21 §7): a single-use, uncrewed scout
	 * — 0.1 × the dry starter ship's mass, so an EMC-1 throws it far, a 0.2 ×
	 * hull that wears five times as fast, and a half-power `OBS-0.5` whose
	 * 0.5 × port-orbit reach is the reveal circle it flies. It claims no pad,
	 * earns nothing and is consumed on any flight end (game_career.js). */
	const SATELLITE = { id: 'SAT-1', mass: 1.0, cost: 2.0, hull: 0.2, obsStrength: 0.5 };
	const SAT_OBS = {
		id: 'OBS-0.5', tier: 1, strength: SATELLITE.obsStrength,
		mass: 0, fitted: true, buildCost: 0
	};

	/* the flying scout: no hold, no engine, no tank — nothing to burn or scoop,
	 * one ton of hull and the half-power device */
	function satelliteShip() {
		return {
			hold: HOLDS[0], engine: null, tank: TANKS[0], obs: SAT_OBS,
			cargoTons: 0, fuelKg: 0, mass: SATELLITE.mass,
			condition: 1, satellite: true
		};
	}

	/* stock records with a research family: cost = share of the research from the
	 * initial point, keyed by the family's spec fields in MERIT order; tier 0 is
	 * the bare "none" record and stays free */
	function priceStock(table, family, keys) {
		for (let i = 0; i < table.length; i++) {
			const item = table[i];
			item.buildCost = item.tier === 0 ? 0 : Science.buildCostOf(family, keys.map(k => item[k]));
		}
	}
	priceStock(CATAPULTS, 'catapult', ['maxForce', 'efficiency']);
	priceStock(PANELS, 'panel', ['power']);
	priceStock(BATTERIES, 'battery', ['capacity', 'leak']);
	priceStock(HOLDS, 'hold', ['capacity']);
	priceStock(ENGINES, 'engine', ['thrust', 'mass']);
	priceStock(TANKS, 'tank', ['fuelCap', 'emptyMass']);

	const KIND_CATAPULT = 'catapult';
	const KIND_PANEL = 'panel';
	const KIND_BATTERY = 'battery';
	const KIND_HOLD = 'hold';
	const KIND_ENGINE = 'engine';
	const KIND_TANK = 'tank';
	const KIND_HELPER = 'helper';
	const KIND_OBS = 'obs';
	const TABLES = {
		catapult: CATAPULTS, panel: PANELS, battery: BATTERIES,
		hold: HOLDS, engine: ENGINES, tank: TANKS, helper: HELPERS, obs: OBS
	};
	const GEAR_KINDS = [KIND_CATAPULT, KIND_PANEL, KIND_BATTERY];
	const PART_KINDS = [KIND_HOLD, KIND_ENGINE, KIND_TANK, KIND_OBS];

	function find(table, id) {
		for (let i = 0; i < table.length; i++) {
			if (table[i].id === id) return table[i];
		}
		return null;
	}

	function findKind(kind, id) {
		return TABLES[kind] ? find(TABLES[kind], id) : null;
	}

	/* --- ship ---------------------------------------------------------- */

	/* mass one part record adds to the hull: holds/tanks carry `emptyMass`,
	 * engines and the device `mass`; the engine slot alone can hold `null` = no engine */
	function partMass(item) {
		if (item === null) return 0;
		return item.emptyMass === undefined ? item.mass : item.emptyMass;
	}

	/* ship with `item` fitted in `kind`, cargo and every other slot as they are;
	 * `kind` null leaves the whole fit as it is (the plain ship mass). The device
	 * is summed first so the starter ship is exactly SHIP_DRY_MASS. A carried
	 * colonization kit rides with the cargo. */
	function refitMass(ship, kind, item, cargoTons) {
		let m = HULL_MASS + partMass(kind === KIND_OBS ? item : ship.obs) + cargoTons;
		m += partMass(kind === KIND_HOLD ? item : ship.hold);
		m += partMass(kind === KIND_ENGINE ? item : ship.engine);
		m += partMass(kind === KIND_TANK ? item : ship.tank);
		if (ship.colonyKit) m += COLONY_KIT.mass;
		if (ship.fuelCollector) m += FUEL_COLLECTOR.mass;
		if (ship.repairDrone) m += ship.repairDrone.mass;
		return m;
	}

	/* --- hull strength (0.7.3) ----------------------------------------
	 * One pool per ship: the hull base, raised by the company's hull science
	 * (a share of the hull alone), plus what each fitted part adds or takes;
	 * the starter parts sum to 0. A full repair always costs the same, so a
	 * stronger ship wears a smaller share per flight. Each kind has its own
	 * storyline rule, so a researched prototype follows its stock rungs; the
	 * numbers await the balance plan. */
	const HULL_BASE = 100;
	const HULL_MIN = 20;
	const HULL_SCIENCE_MAX = 1;
	function partStrength(kind, item) {
		if (item === null) return 0;
		if (kind === KIND_OBS) return item.fitted ? -10 * (Math.pow(4, item.strength - 1) - 1) : 0;
		if (kind === KIND_TANK) return item.hullStrength === undefined ? item.fuelCap / 5 : item.hullStrength;
		if (kind === KIND_ENGINE) return -item.thrust / 2;
		if (kind === KIND_HOLD) return -item.capacity / 2;
		return 0;
	}

	/* the max strength with `item` fitted in `kind` (null kind: as fitted) */
	function refitStrength(ship, science, kind, item) {
		let s = HULL_BASE * (1 + science);
		for (let i = 0; i < PART_KINDS.length; i++) {
			const k = PART_KINDS[i];
			s += partStrength(k, k === kind ? item : ship[k]);
		}
		return s;
	}

	function shipStrength(ship, science) {
		/* an uncrewed scout has no crew pool and no slot parts: its pool is the
		 * hull share the draft fixes (0.2 × the base hull), so it wears 5× */
		if (ship.satellite) return HULL_BASE * SATELLITE.hull;
		return refitStrength(ship, science, null, null);
	}

	/* ship = { hold, engine, tank, obs } records (engine may be null) */
	function shipMass(ship, cargoTons) {
		return refitMass(ship, null, null, cargoTons);
	}

	function launchEnergy(mass, catapult, speed) {
		return KWH_PER_T_V2 * mass * speed * speed / catapult.efficiency;
	}

	/* speed the rail reaches before its force cap, px/s; `forceScale` is the
	 * experimental settings multiplier (absent = the table value) */
	function maxSpeed(mass, catapult, forceScale) {
		const force = forceScale === undefined ? catapult.maxForce : catapult.maxForce * forceScale;
		return Math.sqrt(2 * force * RAIL_M / mass);
	}

	/* mean acceleration (m/s²) a launch at `speed` puts on the ship along the rail */
	function launchAccel(speed) {
		return speed * speed / (2 * RAIL_M);
	}

	/* fastest launch the pad affords right now: min of the energy and force caps */
	function speedLimit(chargeKwh, mass, catapult, forceScale) {
		if (!catapult || chargeKwh <= 0) return 0;
		const byEnergy = Math.sqrt(chargeKwh * catapult.efficiency / (KWH_PER_T_V2 * mass));
		const byForce = maxSpeed(mass, catapult, forceScale);
		return byEnergy < byForce ? byEnergy : byForce;
	}

	function canLaunch(chargeKwh, mass, catapult, speed, forceScale) {
		return speed <= speedLimit(chargeKwh, mass, catapult, forceScale) + 1e-9;
	}

	/* kWh gained over `padSec` pad seconds at relative light (0..1); a pad second
	 * is SUN_SEC_PER_GAME_SEC game seconds, and one press of `wait` is
	 * GravitySim.WAIT_PAD_SEC of them */
	function solarCharge(panel, light, padSec) {
		return panel.power * light * padSec / 3600;
	}

	/* charge left after `padMin` pad minutes of self-discharge: `leak` is a
	 * fraction per pad minute, the same clock the panel charges on */
	function batteryLeak(battery, chargeKwh, padMin) {
		return chargeKwh * Math.exp(-battery.leak * padMin);
	}

	/* impulse delta-v (px/s, 1:1 with m/s) from burning `fuelKg` out of
	 * `tankFuelKg` (defaults to `fuelKg`, i.e. burning the tank dry) */
	function impulseDeltaV(fuelKg, engine, shipMassT, tankFuelKg) {
		if (!engine || fuelKg <= 0 || shipMassT <= 0) return 0;
		const onBoard = tankFuelKg === undefined || tankFuelKg < fuelKg ? fuelKg : tankFuelKg;
		const afterT = shipMassT + (onBoard - fuelKg) / 1000;
		return G0 * engine.isp * Math.log((shipMassT + onBoard / 1000) / afterT);
	}

	/* kg of tank fuel spent to deliver `dv` (px/s) from `tankFuelKg` on board */
	function impulseFuel(dv, engine, shipMassT, tankFuelKg) {
		if (!engine || dv <= 0 || shipMassT <= 0 || tankFuelKg <= 0) return 0;
		const wetT = shipMassT + tankFuelKg / 1000;
		const needKg = wetT * (1 - Math.exp(-dv / (G0 * engine.isp))) * 1000;
		return needKg < tankFuelKg ? needKg : tankFuelKg;
	}

	/* thrust cap (px/s) of a single impulse burn over BURN_SEC */
	function burnMaxDeltaV(engine, shipMassT, tankFuelKg) {
		if (!engine || shipMassT <= 0) return 0;
		const wetT = shipMassT + (tankFuelKg > 0 ? tankFuelKg / 1000 : 0);
		return engine.thrust * BURN_SEC / wetT;
	}

	/* largest single burn (px/s) the ship affords right now */
	function burnLimit(fuelKg, engine, shipMassT) {
		if (!engine || fuelKg <= 0 || shipMassT <= 0) return 0;
		const byFuel = impulseDeltaV(fuelKg, engine, shipMassT, fuelKg);
		const byThrust = burnMaxDeltaV(engine, shipMassT, fuelKg);
		return byFuel < byThrust ? byFuel : byThrust;
	}

	/* Refits keep the fuel on board, clamped to the new tank. Pass fuelKg to
	 * preview a different load; the default is the ship's actual stored fuel. */
	function refitDeltaV(ship, kind, item, cargoTons, fuelKg) {
		const engine = kind === KIND_ENGINE ? item : ship.engine;
		const tank = kind === KIND_TANK ? item : ship.tank;
		if (engine === null || tank === null) return 0;
		const fuel = Math.min(tank.fuelCap, fuelKg === undefined ? (ship.fuelKg || 0) : fuelKg);
		return impulseDeltaV(fuel, engine, refitMass(ship, kind, item, cargoTons), fuel);
	}

	function refitBurnLimit(ship, kind, item, cargoTons, fuelKg) {
		const engine = kind === KIND_ENGINE ? item : ship.engine;
		const tank = kind === KIND_TANK ? item : ship.tank;
		if (engine === null || tank === null) return 0;
		const fuel = Math.min(tank.fuelCap, fuelKg === undefined ? (ship.fuelKg || 0) : fuelKg);
		return burnLimit(fuel, engine, refitMass(ship, kind, item, cargoTons));
	}

	function shipDeltaV(ship, cargoTons) {
		return refitDeltaV(ship, null, null, cargoTons);
	}

	/* --- planet-gear economics ----------------------------------------- */

	/* total to apply `item` to every pad whose `kind` slot is built and differs */
	/* planet gear only ever goes up a tier */
	function upgrades(pad, kind, item) {
		const cur = pad[kind];
		return cur !== null && cur.tier < item.tier;
	}

	function bulkUpgradeCost(pads, kind, item) {
		let total = 0;
		for (let i = 0; i < pads.length; i++) {
			if (upgrades(pads[i], kind, item)) total += item.buildCost;
		}
		return total;
	}

	/* linear value of `field` at `value` of `key` along a ladder sorted by `key`;
	 * the end segments extrapolate, so a point past the last rung keeps climbing */
	function interpolate(table, key, value, field) {
		const last = table.length - 1;
		let i = 0;
		while (i < last - 1 && value > table[i + 1][key]) i++;
		const a = table[i];
		const b = table[i + 1];
		return a[field] + (value - a[key]) * (b[field] - a[field]) / (b[key] - a[key]);
	}

	/* a custom record sits on the ladder it was invented next to: its rung follows
	 * the primary stat, and isp / build cost come from that same rung. Neither the
	 * rung nor the build cost drops below a floor, so weak prototypes stay valid. */
	/* the tier is the shop ordinal: it sorts rows and gates upgrades, but no
	 * longer sets a price */
	const RUNG_MIN = 0.5;

	function round2(x) {
		return Math.round(x * 100) / 100;
	}

	function rungOf(table, key, value) {
		return round2(Math.max(RUNG_MIN, interpolate(table, key, value, 'tier')));
	}

	function engineRecord(id, thrust, mass) {
		const tier = rungOf(ENGINES, 'thrust', thrust);
		return {
			id: id, tier: tier, thrust: thrust,
			isp: round2(Math.max(100, interpolate(ENGINES, 'tier', tier, 'isp'))),
			mass: mass,
			buildCost: Science.buildCostOf('engine', [thrust, mass])
		};
	}

	function catapultRecord(id, maxForce, efficiency) {
		const tier = rungOf(CATAPULTS, 'maxForce', maxForce);
		return {
			id: id, tier: tier, maxForce: maxForce, efficiency: efficiency,
			buildCost: Science.buildCostOf('catapult', [maxForce, efficiency])
		};
	}

	function tankRecord(id, fuelCap, emptyMass) {
		const tier = rungOf(TANKS, 'fuelCap', fuelCap);
		return {
			id: id, tier: tier, fuelCap: fuelCap, emptyMass: emptyMass,
			buildCost: Science.buildCostOf('tank', [fuelCap, emptyMass])
		};
	}

	function batteryRecord(id, capacity, leak) {
		const tier = rungOf(BATTERIES, 'capacity', capacity);
		return {
			id: id, tier: tier, capacity: capacity, leak: leak,
			buildCost: Science.buildCostOf('battery', [capacity, leak])
		};
	}

	/* a researched device sits on the OBS ladder by its strength */
	function obsRecord(id, strength) {
		return {
			id: id, tier: rungOf(OBS, 'strength', strength), strength: strength,
			mass: OBS_MASS, fitted: true, buildCost: Science.buildCostOf('obs', [strength])
		};
	}

	/* how far the ship's visit and report areas reach, in port orbits: the
	 * fitted device's strength; a ship without one visits like OBS-1 (its
	 * visits just do not report) */
	function obsReach(ship) {
		return ship && ship.obs && ship.obs.fitted ? ship.obs.strength : 1;
	}

	function starterGrant() {
		return {
			purse: 6.00,
			ship: { hold: HOLDS[0], engine: null, tank: TANKS[0], obs: OBS[1] },
			pad: { catapult: CATAPULTS[0], panel: PANELS[0], battery: BATTERIES[0] }
		};
	}

	/* balance feedback line: `tech: CATAPULT EMC-2 { tier: 2, maxForce: 90, … }` */
	function copySpec(kind, item) {
		if (!TABLES[kind] || !item) return '';
		const fields = [];
		for (const key in item) {
			if (key !== 'id') fields.push(key + ': ' + item[key]);
		}
		return 'tech: ' + kind.toUpperCase() + ' ' + item.id + ' { ' + fields.join(', ') + ' }';
	}

	const OrbitTech = {
		SHIP_DRY_MASS, KWH_PER_T_V2, RAIL_M, BURN_SEC,
		CATAPULTS, PANELS, BATTERIES, HOLDS, ENGINES, ENDLESS_ENGINES, TANKS, HELPERS, TABLES,
		COLONY_KIT, FUEL_COLLECTOR, ENDLESS_TANKS, REPAIR_DRONES, SATELLITE, SAT_OBS, satelliteShip,
		KIND_CATAPULT, KIND_PANEL, KIND_BATTERY, KIND_HOLD, KIND_ENGINE, KIND_TANK, KIND_HELPER, KIND_OBS,
		GEAR_KINDS, PART_KINDS, OBS, HULL_MASS, HULL_BASE, HULL_MIN, HULL_SCIENCE_MAX,
		partStrength, refitStrength, shipStrength,
		find, findKind,
		shipMass, partMass, refitMass, shipDeltaV, refitDeltaV, refitBurnLimit,
		launchEnergy, maxSpeed, speedLimit, canLaunch,
		solarCharge, batteryLeak, impulseDeltaV, impulseFuel, burnMaxDeltaV, burnLimit,
		upgrades, bulkUpgradeCost, interpolate,
		engineRecord, catapultRecord, tankRecord, batteryRecord, obsRecord, obsReach, starterGrant, copySpec, launchAccel
	};

	if (typeof module !== 'undefined' && module.exports) module.exports = OrbitTech;
	else root.OrbitTech = OrbitTech;
})(typeof globalThis !== 'undefined' ? globalThis : this);
