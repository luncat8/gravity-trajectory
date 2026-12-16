/*
 * Ship condition and upkeep: the wear law and its forecasts, repair, fuel
 * production and purchase, the evacuation fare, and the four balance knobs.
 * not here: wear on landing settlement → game_flight.js; evacuation ride → game_flight.js
 *
 * Part of GravityGame (load order: PARTS in gravity_game.js).
 */
(typeof module !== 'undefined' && module.exports
	? attach => { module.exports = attach; }
	: attach => globalThis.GravityGame.part('game_ship.js', attach)
)(function (GravityGame, inner) {
	'use strict';
	const { GravitySim, OrbitTech, EXPERIMENT, CAREER, CAREER_OPEN, price, canPay, freeFlyOn } = inner;

	/* ship wear (0.7.2): condition 1 = new, 0 = worn out. Space wear is priced
	 * per game second of flight, never per orbit minute or playback pace. */
	const WEAR_SPACE = 0.01;
	const WEAR_LANDING = 0.1;
	/* EMC wear at WEAR_EMC_REF m/s² of rail acceleration, capped per launch */
	const WEAR_EMC = 0.1;
	const WEAR_EMC_REF = 2.0;
	const WEAR_EMC_MAX = 0.5;
	/* impulse wear per WEAR_IMP_DV px/s of delivered Δv */
	const WEAR_IMP = 0.1;
	const WEAR_IMP_DV = 200;
	/* a bought (non-flagship) ship wears this much faster */
	const WEAR_FLEET = 2;
	/* the wear laws are strength drained from a ship of this much hull (the
	 * starter); condition is the share of the ship's own pool (0.7.3) */
	const WEAR_HULL_REF = 100;
	/* cr for a full 1.0 of condition, whatever the hull holds */
	const WEAR_REPAIR_COST = 2;
	/* The debris field's share of the wear (0.8.8): the multiplier at a point
	 * is 1 + GAIN · density, the density capped so a saturated clump cannot
	 * run away — the chosen harsh scale, ×(1+2ρ), ~×5 in a full clump. */
	const WEAR_DEBRIS_GAIN = 2;
	const WEAR_DEBRIS_RHO_CAP = 2;
	/* Repeated fixed-step subtraction must exhaust at the mathematical boundary. */
	const WEAR_EPS = 1e-10;
	let spaceWearScale = 1;
	let padScale = 1;
	let rotScale = 1;
	let payScale = 1;
	const FUEL_KG_PER_KWH = 20;
	const FUEL_PRICE = 0.08;

	function careerShipUsable(career) {
		return career.ship.condition > 0;
	}

	/* the one writer of condition, so the report flag is never stale: a ship
	 * that wears out between two harvests stops paying at the next visit */
	function setShipCondition(career, value) {
		career.ship.condition = freeFlyOn() && !career.speedWear && !career.speedWearHold
			? 1 : value <= WEAR_EPS ? 0 : value > 1 ? 1 : value;
		career.ledger.reports = career.ship.obs.fitted && career.ship.condition > 0;
	}

	function refitShip(career) {
		career.ship.mass = OrbitTech.shipMass(career.ship, career.ship.cargoTons);
		setShipCondition(career, career.ship.condition);
	}

	/* the ship's strength pool: hull base + hull science + fitted parts */
	function shipStrength(career) {
		return OrbitTech.shipStrength(career.ship, career.hullScience);
	}

	/* wear drains fixed strength, so it costs a stronger pool a smaller share */
	function wearFactor(career) {
		return freeFlyOn() && !career.speedWear
			? 0 : career.wearScale * WEAR_HULL_REF / shipStrength(career);
	}

	function speedWearMultiplier(speed) {
		const ratio = Math.max(0, Number.isFinite(speed) ? speed : 0) / 50;
		return 1 + ratio * ratio * ratio * ratio;
	}

	function setPracticeSpeedWear(career, enabled) {
		if (!career) return false;
		const wasEnabled = career.speedWear;
		career.speedWear = freeFlyOn() && Boolean(enabled);
		career.speedWearHold = career.speedWear ? false
			: wasEnabled && career.ship.condition < 1;
		return career.speedWear;
	}

	/* The experimental knob changes space ageing, not launch, landing or burns. */
	function setSpaceWearScale(value) {
		if (!Number.isFinite(value)) return spaceWearScale;
		spaceWearScale = Math.max(EXPERIMENT.spaceWearMin, Math.min(EXPERIMENT.spaceWearMax, value));
		return spaceWearScale;
	}

	function spaceWearScaleOf() {
		return spaceWearScale;
	}

	function setPadScale(value) {
		if (!Number.isFinite(value)) return padScale;
		padScale = Math.max(EXPERIMENT.padMin, Math.min(EXPERIMENT.padMax, value));
		return padScale;
	}

	function padScaleOf() {
		return padScale;
	}

	function setRotScale(value) {
		if (!Number.isFinite(value)) return rotScale;
		rotScale = Math.max(EXPERIMENT.rotMin, Math.min(EXPERIMENT.rotMax, value));
		return rotScale;
	}

	function rotScaleOf() {
		return rotScale;
	}

	function setPayScale(value) {
		if (!Number.isFinite(value)) return payScale;
		payScale = Math.max(EXPERIMENT.payMin, Math.min(EXPERIMENT.payMax, value));
		return payScale;
	}

	function payScaleOf() {
		return payScale;
	}

	function careerPadSeconds(gameSec) {
		return GravitySim.padSeconds(gameSec) * padScale;
	}

	function careerPadMinutes(gameSec) {
		return GravitySim.padMinutes(gameSec) * padScale;
	}

	function careerWaitPadSeconds() {
		return GravitySim.WAIT_PAD_SEC * padScale;
	}

	function launchWear(career, speed) {
		return Math.min(WEAR_EMC_MAX, WEAR_EMC * OrbitTech.launchAccel(speed) /
			WEAR_EMC_REF * wearFactor(career));
	}

	function spaceWear(career, steps, speed) {
		const speedScale = freeFlyOn() && career.speedWear ? speedWearMultiplier(speed || 0) : 1;
		return WEAR_SPACE * spaceWearScale * GravitySim.gameSeconds(steps) * wearFactor(career) * speedScale;
	}

	/* The fitted drone repairs hull-strength points while flying. Fuel is charged
	 * only for applied repair, so a full hull never wastes a tank. */
	function repairDroneAdvance(career, steps) {
		const drone = career.ship.repairDrone;
		if (!drone || !career.flying || career.ship.condition >= 1 || career.ship.fuelKg <= 0) return 0;
		const strength = shipStrength(career);
		const missing = (1 - career.ship.condition) * strength;
		const amount = Math.min(missing, drone.repairRate * GravitySim.gameSeconds(steps),
			career.ship.fuelKg * drone.fuelEfficiency);
		if (!(amount > 0)) return 0;
		career.ship.fuelKg -= amount / drone.fuelEfficiency;
		setShipCondition(career, career.ship.condition + amount / strength);
		return amount;
	}

	function impulseWear(career, dv) {
		return WEAR_IMP * (dv / WEAR_IMP_DV) * wearFactor(career);
	}

	function landingWear(career) {
		return WEAR_LANDING * wearFactor(career);
	}

	/* The forecast starts at the current condition (or a planned full repair).
	 * Landing wear follows the final visit, so it does not shorten reporting. */
	function forecastCondition(career, condition, steps, speed, dv, landed, spaceSpeed) {
		const flightSpeed = spaceSpeed === undefined ? (speed || 0) : spaceSpeed;
		const wear = launchWear(career, speed || 0) + impulseWear(career, dv || 0) +
			spaceWear(career, steps, flightSpeed) + (landed ? landingWear(career) : 0);
		const remaining = condition - wear;
		return remaining <= WEAR_EPS ? 0 : remaining;
	}

	function forecastReportUntil(career, condition, speed, dv) {
		if (!career.ship.obs.fitted) return 0;
		const remaining = condition - launchWear(career, speed || 0) - impulseWear(career, dv || 0);
		if (remaining <= WEAR_EPS) return 0;
		const perStep = spaceWear(career, 1, speed || 0);
		return perStep > 0 ? (remaining - WEAR_EPS) / perStep : Infinity;
	}

	/* A fully worn ship must be repaired before it can take any exit. */
	function forecastRepairReserve(career, arrivalCondition) {
		return arrivalCondition === 0 ? price(career, WEAR_REPAIR_COST) : 0;
	}

	/* Incremental eventual service cost, not the cost of pre-existing wear. */
	function forecastWearCost(career, condition, steps, speed, dv, landed, spaceSpeed) {
		const end = forecastCondition(career, condition, steps, speed, dv, landed, spaceSpeed);
		return price(career, (condition - end) * WEAR_REPAIR_COST);
	}

	/* The debris share of a forecast, priced over the same predicted path at
	 * its mean density (game_debris supplies the mean from the live field):
	 * extra condition = GAIN · min(meanρ, cap) · space wear, in repair steps.
	 * The field is frozen over the path — an estimate, not a guarantee. */
	function debrisWear(career, steps, meanRho, speed) {
		if (!(meanRho > 0)) return 0;
		const rho = meanRho > WEAR_DEBRIS_RHO_CAP ? WEAR_DEBRIS_RHO_CAP : meanRho;
		return WEAR_DEBRIS_GAIN * rho * spaceWear(career, steps, speed);
	}
	function debrisWearCost(career, steps, meanRho, speed) {
		return debrisWear(career, steps, meanRho, speed) * WEAR_REPAIR_COST;
	}

	/* space-weather hook: the wear multiplier at a world point — the constant
	 * base plus the debris field's density (game_debris.js). No field, the
	 * base. */
	function careerWearAt(career, x, y) {
		return inner.debrisWearAt(career, x, y);
	}

	/* careerAdvance has no position, so it charges the base space wear; the
	 * flight loop calls this after stepOne for the weather's share of that step */
	function careerWeatherWear(career, sim) {
		const extra = careerWearAt(career, sim.cargo.x, sim.cargo.y) - 1;
		if (extra === 0 || !career.flying) return;
		const speed = Math.sqrt(sim.cargo.vx * sim.cargo.vx + sim.cargo.vy * sim.cargo.vy);
		setShipCondition(career, career.ship.condition - spaceWear(career, 1, speed) * extra);
	}

	/* what the purse pays for a full repair, to the cent */
	function repairCost(career) {
		return price(career,
			Math.round(WEAR_REPAIR_COST * (1 - career.ship.condition) * 100) / 100);
	}

	/* full repair only, wherever the ship is landed: a service, not a claim */
	function repairCareer(career) {
		if (career.ended !== CAREER_OPEN || career.flying || career.at < 0) return false;
		if (career.ship.condition >= 1) return false;
		const cost = repairCost(career);
		if (!canPay(career, cost)) return false;
		career.ledger.purse -= cost;
		career.maintenanceSpent += cost;
		career.repairs += 1;
		setShipCondition(career, 1);
		inner.checkEnded(career);
		inner.refreshCareerMedic(career);
		return true;
	}

	function fuelPrice(career) {
		return price(career, FUEL_PRICE);
	}

	/* Both transactions need a landed, usable drive; a tank alone is not enough. */
	function fuelRequest(career, kg) {
		const ship = career.ship;
		if (career.ended !== CAREER_OPEN || career.at < 0 || !ship.engine || !ship.tank ||
			!Number.isFinite(kg) || kg <= 0 || inner.emptyWorld(career, career.at)) return 0;
		return Math.max(0, Math.min(kg, ship.tank.fuelCap - ship.fuelKg));
	}

	/* Only the career's own pad feeds the converter, never a guest/commercial rail. */
	function produceFuel(career, planet, kg) {
		let amount = fuelRequest(career, kg);
		if (amount <= 0 || planet !== career.at) return 0;
		const pad = career.pads[planet];
		if (!pad || pad.catapult === null) return 0;
		const freeKwh = Math.max(0, pad.chargeKwh - pad.reservedKwh);
		amount = Math.min(Math.floor(amount), Math.floor(freeKwh * FUEL_KG_PER_KWH + 1e-9));
		if (amount <= 0) return 0;
		pad.chargeKwh -= amount / FUEL_KG_PER_KWH;
		career.ship.fuelKg += amount;
		career.fuelProducedKg += amount;
		return amount;
	}

	function buyFuel(career, kg) {
		let amount = fuelRequest(career, kg);
		if (amount <= 0) return 0;
		const unitPrice = fuelPrice(career);
		if (unitPrice > 0 && !inner.negativeBalanceLaunchOn()) {
			amount = Math.min(amount, Math.max(0, career.ledger.purse) / unitPrice);
		}
		if (amount <= 0) return 0;
		const cost = amount * unitPrice;
		career.ledger.purse = inner.negativeBalanceLaunchOn()
			? career.ledger.purse - cost : Math.max(0, career.ledger.purse - cost);
		career.ship.fuelKg += amount;
		career.fuelBoughtKg += amount;
		career.fuelSpent += cost;
		inner.checkEnded(career);
		inner.refreshCareerMedic(career);
		return amount;
	}

	function evacTarget(career) {
		if (!career) return -1;
		return career.hq >= 0 ? career.hq : career.capitalPlanet;
	}

	function canEvacuate(career) {
		if (freeFlyOn()) return false;
		const target = evacTarget(career);
		return target >= 0 && career.ended === CAREER_OPEN && !career.flying &&
			!career.arrested && !career.evacuating && career.at !== target;
	}

	function evacuationCost(career) {
		const fee = price(career, CAREER.evacFee);
		if (fee <= 0 || inner.negativeBalanceLaunchOn()) return fee;
		return Math.min(fee, Math.max(0, career.ledger.purse));
	}

	function evacuationSecondsForPaid(career, paid) {
		const fee = price(career, CAREER.evacFee);
		if (fee <= 0) return CAREER.evacFreeSeconds;
		const fractionPaid = Math.min(1, Math.max(0, paid / fee));
		/* the endpoints are the law, exactly: interpolating through the
		 * subtraction loses 9.6's trailing bits to float noise */
		if (fractionPaid >= 1) return CAREER.evacFullSeconds;
		if (fractionPaid <= 0) return CAREER.evacFreeSeconds;
		return CAREER.evacFreeSeconds -
			(CAREER.evacFreeSeconds - CAREER.evacFullSeconds) * fractionPaid;
	}

	function evacuationSeconds(career) {
		return evacuationSecondsForPaid(career, evacuationCost(career));
	}

	Object.assign(GravityGame, {
		FUEL_KG_PER_KWH, FUEL_PRICE, fuelPrice, produceFuel, buyFuel, WEAR_SPACE, WEAR_LANDING,
		WEAR_EMC, WEAR_EMC_REF, WEAR_EMC_MAX, WEAR_IMP, WEAR_IMP_DV, WEAR_FLEET, WEAR_HULL_REF,
		WEAR_REPAIR_COST, shipStrength, WEAR_DEBRIS_GAIN, WEAR_DEBRIS_RHO_CAP,
		wearFactor, speedWearMultiplier, setPracticeSpeedWear, repairDroneAdvance, setSpaceWearScale, spaceWearScaleOf,
		setPadScale, padScaleOf, setRotScale, rotScaleOf, setPayScale, payScaleOf, careerPadSeconds,
		careerPadMinutes, careerWaitPadSeconds, launchWear, spaceWear, impulseWear, landingWear,
		forecastCondition, forecastReportUntil, forecastRepairReserve, forecastWearCost,
		debrisWear, debrisWearCost,
		careerShipUsable, setShipCondition, careerWearAt, careerWeatherWear, repairCost,
		repairCareer, evacTarget, canEvacuate, evacuationCost, evacuationSeconds
	});
	Object.assign(inner, {
		careerShipUsable, setShipCondition, refitShip, padScaleOf, rotScaleOf, payScaleOf,
		careerPadSeconds, careerPadMinutes, launchWear, spaceWear, impulseWear, landingWear,
		setPracticeSpeedWear, repairDroneAdvance,
		forecastCondition, forecastReportUntil, forecastRepairReserve, forecastWearCost,
		careerWearAt, repairCost, evacTarget, canEvacuate, evacuationCost, evacuationSecondsForPaid,
		evacuationSeconds, WEAR_DEBRIS_GAIN, WEAR_DEBRIS_RHO_CAP, debrisWear, debrisWearCost
	});
});
