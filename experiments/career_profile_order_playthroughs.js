/*
 * Normal-play career snapshots: fly real hard-bot career legs, then compare
 * scheduled ordinary-exploration fans. A 35-flight research-enabled campaign
 * naturally buys EMC-2 pads; earned funds support post-play BAT-3/SP-3
 * upgrades for a boundary band, while a grant-assisted fixture unlocks EMC-3.
 * Run: node experiments/career_profile_order_playthroughs.js
 */
'use strict';

const assert = require('assert');
const { loadPage, mapSearch } = require('./dom_stub.js');
const SNAPSHOTS = [
	{ name: 'normal', seed: 2, flights: 3 },
	{ name: 'normal', seed: 9, flights: 3 },
	{ name: 'normal', seed: 42, flights: 3 },
	{ name: 'normal', seed: 93293, flights: 3 },
	{ name: 'normal', seed: 2, flights: 7 },
	{ name: 'normal', seed: 42, flights: 7 },
	{ name: 'normal', seed: 93293, flights: 7 },
	// No finite fan scores in the natural EMC-2 snapshot; compare empty rank lists.
	{ name: 'natural-emc2-campaign', seed: 1, flights: 35, research: true, allowEmptyRefine: true },
	{ name: 'native-funded-postplay-emc2-boundary', seed: 520383, flights: 47, research: true, nativeBatteryUpgrade: true },
	{ name: 'grant-assisted-late-equipment', seed: 93293, flights: 7, lateEquipment: true }
];
const MAX_SHOT_ATTEMPTS = 160;
const MAX_FLIGHT_STEPS = 200000;
const LATE_WAIT_SECONDS = 900;
const NATIVE_BAND_WAIT_SECONDS = 900;
const NATIVE_BAND_RESERVE = 2;
const LATE_FUEL_KG = 30;
const LATE_RESERVE = 15;

function advanceWorld(context, bot, career, sim, stepRef, targetStep) {
	const game = context.GravityGame;
	const simCore = context.GravitySim;
	const trade = bot.tradeSim;
	const count = targetStep - stepRef.value;
	if (count <= 0) return;
	game.careerAdvance(career, count);
	stepRef.value = targetStep;
	trade.advanceTo(trade.t + simCore.tradeMinutes(
		simCore.gameSeconds(count), bot.probe.fieldRate));
	game.refreshBoard(career, trade, stepRef.value);
	game.checkEnded(career);
	sim.fieldT = trade.t;
	sim.predCount = 0;
}

function flyPlan(context, bot, career, sim, stepRef, plan) {
	const game = context.GravityGame;
	const simCore = context.GravitySim;
	const trade = bot.tradeSim;
	assert.strictEqual(plan.origin, career.at, 'normal-play plan origin is not under the ship');
	assert.ok(sim.canFire(plan.origin, plan.speed), 'normal-play plan is not launchable');
	sim.fieldT = trade.t;
	sim.fieldRate = bot.probe.fieldRate;
	sim.stepLimit = game.CAP_STEPS;
	sim.limitReason = simCore.END_TIME;
	sim.launch(plan.origin, plan.angle, plan.speed);
	game.careerBeginFlight(career, sim, stepRef.value);
	let flightSteps = 0;
	while (sim.status === simCore.STATUS_FLYING && flightSteps < MAX_FLIGHT_STEPS) {
		stepRef.value++;
		flightSteps++;
		bot.tickCareerPlayerFlight(stepRef.value, career.market);
		sim.stepOne();
		game.stepHarvest(career.ledger, career.market, sim, stepRef.value);
		game.careerAdvance(career, 1);
	}
	assert.notStrictEqual(sim.status, simCore.STATUS_FLYING, 'flight exceeded the step guard');
	trade.advanceTo(sim.flightFieldT);
	sim.fieldT = trade.t;
	game.careerEndFlight(career, sim, trade, stepRef.value);
	bot.tickCareerPlayer(stepRef.value, career.market, trade, true);
}

function estimatedBand(context, bot, sim, planet, mass, rail, charge) {
	const tech = context.OrbitTech;
	const cap = tech.speedLimit(charge, mass, rail, sim.forceScale);
	context.GravityBot.careerLaunchProfile(bot.careerProfileEstimate, sim, planet,
		mass, rail, charge, sim.forceScale, cap);
	return bot.careerProfileEstimate.exitBand;
}

function selectLateSites(context, bot, sim, career, engine, rail3, battery3, rail2, battery2) {
	const game = context.GravityGame;
	const tech = context.OrbitTech;
	const world = context.OrbitWorld;
	const targetCharge = battery3.capacity * 0.5;
	const projectedMass = tech.refitMass(career.ship, tech.KIND_ENGINE, engine,
		career.ship.cargoTons);
	let clearFull = -1;
	for (let planet = 0; planet < world.PLANETS; planet++) {
		if (!sim.planetActive(planet) || planet === career.at ||
			career.light[planet] <= 0.05 || career.pads[planet].catapult ||
			!game.planetBuildable(career, planet)) continue;
		if (estimatedBand(context, bot, sim, planet, projectedMass, rail3, battery3.capacity) === 'clear') {
			clearFull = planet;
			break;
		}
	}
	let boundaryPartial = -1;
	let boundaryFull = -1;
	for (let planet = 0; planet < world.PLANETS; planet++) {
		if (!sim.planetActive(planet) || planet === career.at || planet === clearFull ||
			career.light[planet] <= 0.05 || career.pads[planet].catapult ||
			!game.planetBuildable(career, planet)) continue;
		const partial = estimatedBand(context, bot, sim, planet, projectedMass, rail3, targetCharge);
		const full = estimatedBand(context, bot, sim, planet, projectedMass, rail2, battery2.capacity);
		if (boundaryPartial < 0 && partial === 'boundary') boundaryPartial = planet;
		if (boundaryFull < 0 && full === 'boundary' && planet !== boundaryPartial) boundaryFull = planet;
	}
	assert.ok(clearFull >= 0, 'late fixture needs a full-charge EMC-3 clear site');
	assert.ok(boundaryPartial >= 0, 'late fixture needs a half-charge EMC-3 boundary site');
	assert.ok(boundaryFull >= 0, 'late fixture needs a full-charge EMC-2 boundary site');
	return { clearFull, boundaryPartial, boundaryFull, targetCharge, projectedMass };
}

function stageLateEquipment(context, bot, career, sim, stepRef) {
	const game = context.GravityGame;
	const simCore = context.GravitySim;
	const tech = context.OrbitTech;
	assert.strictEqual(career.ended, game.CAREER_OPEN, 'late fixture campaign ended before staging');
	assert.strictEqual(career.contract, -1, 'late fixture must measure ordinary exploration');
	assert.strictEqual(career.ship.colonyKit, false, 'late fixture must not use the excluded colony-kit path');
	assert.ok(career.research >= 1, 'research-enabled hard-bot playthrough should research a ship part');
	assert.ok(career.ship.tank && career.ship.tank.fuelCap >= LATE_FUEL_KG,
		'research-enabled campaign must carry a usable tank');
	assert.strictEqual(career.ship.engine, null,
		'the fixed late fixture starts staging from the naturally researched tank fit');
	assert.strictEqual(career.cheat, null,
		'late equipment fixture expects native, non-communist prices');

	const railSpec = [tech.CATAPULTS[2].maxForce, tech.CATAPULTS[2].efficiency];
	const rail3 = tech.CATAPULTS[2];
	const battery3 = tech.BATTERIES[2];
	const panel4 = tech.PANELS[3];
	const engine = tech.ENGINES[0];
	const rail2 = tech.CATAPULTS[1];
	const battery2 = tech.BATTERIES[1];
	const sites = selectLateSites(context, bot, sim, career, engine,
		rail3, battery3, rail2, battery2);
	const researchCost = game.researchCost(career, tech.KIND_CATAPULT, railSpec);
	const engineCost = career.owned[engine.id] ? 0 : engine.buildCost;
	const fuelKg = Math.min(LATE_FUEL_KG,
		career.ship.tank.fuelCap - career.ship.fuelKg);
	assert.ok(fuelKg > 0, 'late fixture needs room for native fuel purchase');
	const fuelCost = game.fuelPrice(career) * fuelKg;
	const siteCosts =
		2 * (rail3.buildCost + battery3.buildCost) +
		rail2.buildCost + battery2.buildCost + panel4.buildCost;
	const grant = researchCost + engineCost + fuelCost + siteCosts + LATE_RESERVE;
	const openingPurse = career.ledger.purse;
	const openingBuildSpent = career.buildSpent;
	const openingSciSpent = career.sciSpent;
	const openingFuelSpent = career.fuelSpent;
	career.ledger.purse += grant;

	const label = game.researchLabel(career);
	assert.ok(game.researchPoint(career, tech.KIND_CATAPULT, railSpec, label),
		'EMC-3 science unlock failed');
	assert.ok(career.knownGear[rail3.id], 'research must unlock the EMC-3 stock rung');
	assert.ok(game.installPart(career, tech.KIND_ENGINE, engine), 'native IMP-1 refit failed');
	assert.strictEqual(game.buyFuel(career, fuelKg), fuelKg, 'native fuel transaction failed');
	assert.ok(Math.abs(career.ship.mass - sites.projectedMass) < 1e-9,
		'projected mass used for profile selection must match the fitted ship');

	function buyPad(planet, rail, battery, fastPanel) {
		assert.ok(game.buildGear(career, planet, tech.KIND_CATAPULT, rail),
			'legal research-unlocked rail purchase failed at P' + planet);
		assert.ok(game.buildGear(career, planet, tech.KIND_BATTERY, battery),
			'legal battery upgrade failed at P' + planet);
		if (fastPanel) {
			assert.ok(game.buildGear(career, planet, tech.KIND_PANEL, panel4),
				'native high-output panel upgrade failed at P' + planet);
		}
	}
	buyPad(sites.clearFull, rail3, battery3, true);
	buyPad(sites.boundaryPartial, rail3, battery3, false);
	buyPad(sites.boundaryFull, rail2, battery2, false);

	assert.ok(Math.abs((career.ledger.purse - openingPurse) - LATE_RESERVE) < 1e-8,
		'late fixture must debit the exact native price of researched gear, ship fit and fuel');
	assert.ok(Math.abs((career.buildSpent - openingBuildSpent) - (engineCost + siteCosts)) < 1e-8,
		'late fixture build ledger does not match native purchases');
	assert.ok(Math.abs((career.sciSpent - openingSciSpent) - researchCost) < 1e-8,
		'late fixture science ledger does not match the EMC-3 unlock');
	assert.ok(Math.abs((career.fuelSpent - openingFuelSpent) - fuelCost) < 1e-8,
		'late fixture fuel ledger does not match native purchase');

	advanceWorld(context, bot, career, sim, stepRef,
		stepRef.value + simCore.stepsForGameSeconds(LATE_WAIT_SECONDS));
	assert.strictEqual(career.ended, game.CAREER_OPEN, 'native charging wait ended the late career');
	assert.ok(career.pads[sites.clearFull].chargeKwh > battery3.capacity - 1e-9,
		'fast-panel site should reach full battery by native solar charging');
	assert.ok(career.pads[sites.boundaryPartial].chargeKwh > sites.targetCharge &&
		career.pads[sites.boundaryPartial].chargeKwh < battery3.capacity,
		'starter-panel site should retain a distinct partial native charge');
	assert.ok(career.pads[sites.boundaryFull].chargeKwh > battery2.capacity - 1e-9,
		'EMC-2 boundary site should reach full battery by native solar charging');

	return {
		researchLabel: label,
		researchCost: Number(researchCost.toFixed(9)),
		grant: Number(grant.toFixed(9)),
		reserve: LATE_RESERVE,
		fuelKg,
		waitSeconds: LATE_WAIT_SECONDS,
		sites: {
			clearFull: sites.clearFull,
			boundaryPartial: sites.boundaryPartial,
			boundaryFull: sites.boundaryFull
		}
	};
}

function stageNativeBatteryBand(context, bot, career, sim, stepRef) {
	const game = context.GravityGame;
	const simCore = context.GravitySim;
	const tech = context.OrbitTech;
	assert.strictEqual(career.ended, game.CAREER_OPEN, 'native-funded fixture campaign ended before staging');
	assert.strictEqual(career.contract, -1, 'native-funded fixture must measure ordinary exploration');
	assert.strictEqual(career.ship.cargoTons, 0, 'native-funded fixture must not carry contract cargo');
	assert.strictEqual(career.cheat, null, 'native-funded fixture must use ordinary campaign prices');
	assert.ok(career.research >= 1, 'late campaign must retain its naturally researched tank');
	assert.ok(game.gearKnown(career, tech.BATTERIES[2]), 'native BAT-3 stock must be available');
	assert.ok(game.gearKnown(career, tech.PANELS[2]), 'native SP-3 stock must be available');

	const battery = tech.BATTERIES[2];
	const panel = tech.PANELS[2];
	const openingPurse = career.ledger.purse;
	const openingBuildSpent = career.buildSpent;
	const openingSciSpent = career.sciSpent;
	let selected = null;
	for (let planet = 0; planet < career.pads.length; planet++) {
		const pad = career.pads[planet];
		if (!sim.planetActive(planet) || planet === career.at ||
			planet === career.capitalPlanet || !pad.catapult || !pad.battery ||
			pad.catapult.id !== tech.CATAPULTS[1].id ||
			!tech.upgrades(pad, tech.KIND_BATTERY, battery)) continue;
		const mass = bot.careerArrivalMass(career, planet);
		if (estimatedBand(context, bot, sim, planet, mass, pad.catapult, battery.capacity) !== 'boundary') continue;
		const panelUpgrade = tech.upgrades(pad, tech.KIND_PANEL, panel);
		const cost = battery.buildCost + (panelUpgrade ? panel.buildCost : 0);
		if (openingPurse - cost < NATIVE_BAND_RESERVE) continue;
		if (!selected || career.light[planet] > selected.light) {
			selected = { planet, light: career.light[planet], oldBattery: pad.battery.id,
				oldPanel: pad.panel.id, openingCharge: pad.chargeKwh, panelUpgrade, cost };
		}
	}
	assert.ok(selected, 'earned campaign funds must cover a legal EMC-2 boundary-site upgrade');
	assert.ok(game.buildGear(career, selected.planet, tech.KIND_BATTERY, battery),
		'native BAT-3 upgrade failed');
	if (selected.panelUpgrade) {
		assert.ok(game.buildGear(career, selected.planet, tech.KIND_PANEL, panel),
			'native SP-3 upgrade failed');
	}
	assert.ok(Math.abs((openingPurse - career.ledger.purse) - selected.cost) < 1e-8,
		'native upgrade purse debit must match ordinary gear prices');
	assert.ok(Math.abs((career.buildSpent - openingBuildSpent) - selected.cost) < 1e-8,
		'native upgrade build ledger must match ordinary gear prices');
	assert.strictEqual(career.sciSpent, openingSciSpent,
		'native battery-band fixture must not stage research');
	assert.ok(career.ledger.purse >= NATIVE_BAND_RESERVE,
		'native battery-band fixture must retain its measured purse reserve');

	advanceWorld(context, bot, career, sim, stepRef,
		stepRef.value + simCore.stepsForGameSeconds(NATIVE_BAND_WAIT_SECONDS));
	assert.strictEqual(career.ended, game.CAREER_OPEN, 'native charging wait ended the campaign');
	assert.strictEqual(career.contract, -1, 'native charging wait must remain outside contract play');
	assert.strictEqual(career.ship.cargoTons, 0, 'native charging wait must not acquire cargo');
	const pad = career.pads[selected.planet];
	assert.strictEqual(pad.battery, battery, 'native battery purchase did not reach the selected pad');
	assert.ok(pad.chargeKwh > battery.capacity - 1e-9,
		'native solar charging must fill the upgraded battery');
	const mass = bot.careerArrivalMass(career, selected.planet);
	const capacityBand = estimatedBand(context, bot, sim, selected.planet,
		mass, pad.catapult, battery.capacity);
	const chargedBand = estimatedBand(context, bot, sim, selected.planet,
		mass, pad.catapult, pad.chargeKwh);
	assert.strictEqual(capacityBand, 'boundary', 'native EMC-2 site must land in the boundary band');
	assert.strictEqual(chargedBand, 'boundary', 'native stored charge must retain the boundary band');
	assert.strictEqual(career.cheat, null, 'native-funded fixture must not enable a price override');

	return {
		purseBefore: Number(openingPurse.toFixed(9)),
		purseAfter: Number(career.ledger.purse.toFixed(9)),
		buildCost: Number(selected.cost.toFixed(9)),
		reserve: NATIVE_BAND_RESERVE,
		sciSpent: Number(career.sciSpent.toFixed(9)),
		waitSeconds: NATIVE_BAND_WAIT_SECONDS,
		site: selected.planet,
		oldBattery: selected.oldBattery,
		oldPanel: selected.oldPanel,
		battery: pad.battery.id,
		panel: pad.panel.id,
		openingCharge: Number(selected.openingCharge.toFixed(9)),
		chargeKwh: Number(pad.chargeKwh.toFixed(9)),
		capacityBand,
		chargedBand
	};
}

function destinationBandMix(context, bot, sim, career) {
	const mix = {
		capacity: { clear: 0, captured: 0, boundary: 0, noOwnedRail: 0 },
		charged: { clear: 0, captured: 0, boundary: 0, noOwnedRail: 0 }
	};
	for (let planet = 0; planet < context.OrbitWorld.PLANETS; planet++) {
		if (!sim.planetActive(planet) || planet === career.at) continue;
		const pad = career.pads[planet];
		if (!pad.catapult || !pad.battery) {
			mix.capacity.noOwnedRail++;
			mix.charged.noOwnedRail++;
			continue;
		}
		const mass = bot.careerArrivalMass(career, planet);
		let band = estimatedBand(context, bot, sim, planet, mass, pad.catapult, pad.battery.capacity);
		mix.capacity[band]++;
		band = estimatedBand(context, bot, sim, planet, mass, pad.catapult, pad.chargeKwh);
		mix.charged[band]++;
	}
	return mix;
}

function playToSnapshot(seed, targetFlights, profileOrdering, lateEquipment, researchEnabled, nativeBatteryUpgrade) {
	const { context } = loadPage({ search: mapSearch(seed) + '&rate=0.5' });
	const scene = context.GravityScene;
	const { bot, sim, career } = scene;
	const game = context.GravityGame;
	const simCore = context.GravitySim;
	bot.playerLevel = game.BOT_HARD;
	bot.careerEarlySearch = false;
	bot.careerProfileOrdering = false;
	bot.careerUseResearch = !!(lateEquipment || researchEnabled);
	bot.attachCareerPlayer(career, sim);
	const stepRef = { value: 0 };
	bot.tickCareerPlayer(stepRef.value, career.market, bot.tradeSim, true);

	let attempts = 0;
	while (career.flights < targetFlights && career.ended === game.CAREER_OPEN &&
		attempts++ < MAX_SHOT_ATTEMPTS) {
		const player = bot.careerPlayer;
		if (stepRef.value < player.readyStep) {
			advanceWorld(context, bot, career, sim, stepRef, player.readyStep);
		}
		const fired = bot.tickCareerPlayer(stepRef.value, career.market, bot.tradeSim, false);
		if (fired) {
			flyPlan(context, bot, career, sim, stepRef, player.plan);
			continue;
		}
		if (player.readyStep <= stepRef.value) {
			player.readyStep = stepRef.value + simCore.stepsForGameSeconds(30);
		}
	}
	assert.strictEqual(career.flights, targetFlights,
		'seed ' + seed + ' did not reach the scheduled ' + targetFlights + '-flight snapshot');
	assert.strictEqual(career.ended, game.CAREER_OPEN, 'seed ' + seed + ' career ended early');
	assert.strictEqual(career.contract, -1,
		'seed ' + seed + ' has an active contract; ordinary exploration is not the snapshot workload');
	assert.strictEqual(career.ship.cargoTons, 0,
		'scheduled ordinary exploration must not carry contract cargo');
	assert.ok(career.padsBuilt >= 1, 'seed ' + seed + ' acquired no rail through normal play');
	assert.ok(career.buildSpent > 0, 'seed ' + seed + ' recorded no actual investment spending');
	if (researchEnabled && !lateEquipment) {
		assert.strictEqual(career.cheat, null, 'natural late campaign must not use a grant or price override');
		assert.ok(career.research >= 1 && career.sciSpent > 0,
			'natural late campaign should retain its native tank research');
		assert.ok(career.pads.some(pad => pad.catapult && pad.catapult.id === 'EMC-2'),
			'natural late campaign should purchase an EMC-2 rail with campaign funds');
	}

	let lateSetup = null;
	if (lateEquipment) lateSetup = stageLateEquipment(context, bot, career, sim, stepRef);
	else if (nativeBatteryUpgrade) lateSetup = stageNativeBatteryBand(context, bot, career, sim, stepRef);
	bot.careerProfileOrdering = profileOrdering;
	let traces = 0;
	const predictFast = bot.probe.predictFast;
	bot.probe.predictFast = function (...args) {
		traces++;
		return predictFast.apply(this, args);
	};
	const mix = destinationBandMix(context, bot, sim, career);
	const plan = bot.careerPlan(career, sim, career.market, stepRef.value, false);
	const stats = bot.careerSearchStats;
	assert.strictEqual(stats.traces, traces, 'seed ' + seed + ' trace counter drift');
	const refineRows = [];
	const ownedPads = [];
	for (let planet = 0; planet < career.pads.length; planet++) {
		const pad = career.pads[planet];
		if (!pad.catapult) continue;
		ownedPads.push({
			planet,
			catapult: pad.catapult.id,
			panel: pad.panel.id,
			battery: pad.battery.id,
			chargeKwh: Number(pad.chargeKwh.toFixed(9))
		});
	}
	for (let i = 0; i < bot.careerRefineTop.count; i++) {
		refineRows.push({
			score: Number(bot.careerRefineTop.score[i].toFixed(9)),
			angleU: bot.careerRefineTop.angleU[i],
			speedU: bot.careerRefineTop.speedU[i]
		});
	}
	return {
		profileOrdered: stats.profileOrdered,
		traces,
		scored: stats.scored,
		book: stats.book,
		exactExit: stats.exactExit,
		winner: plan ? {
			score: Number(plan.score.toFixed(9)),
			body: plan.body,
			angleU: plan.angleU,
			speedU: plan.speedU,
			feasible: sim.canFire(plan.origin, plan.speed)
		} : null,
		bandMix: mix,
		lateSetup,
		refineRows,
		snapshot: {
			step: stepRef.value,
			at: career.at,
			flights: career.flights,
			purse: Number(career.ledger.purse.toFixed(9)),
			sciSpent: Number(career.sciSpent.toFixed(9)),
			research: career.research,
			lastShotGain: Number(career.ledger.shotGain.toFixed(9)),
			lastShotVisits: career.ledger.shotVisits,
			feesPaid: Number(career.feesPaid.toFixed(9)),
			buildSpent: Number(career.buildSpent.toFixed(9)),
			padsBuilt: career.padsBuilt,
			padCount: career.padCount,
			cargoTons: career.ship.cargoTons,
			hold: career.ship.hold.id,
			shipMass: Number(career.ship.mass.toFixed(9)),
			engine: career.ship.engine ? career.ship.engine.id : null,
			tank: career.ship.tank ? career.ship.tank.id : null,
			fuelKg: Number(career.ship.fuelKg.toFixed(9)),
			fuelBoughtKg: Number(career.fuelBoughtKg.toFixed(9)),
			condition: Number(career.ship.condition.toFixed(9)),
			ownedPads
		}
	};
}

console.log(
	'scheduled ordinary exploration · natural EMC-2, native-funded post-play battery-band and grant-assisted EMC-3 snapshots');
let totalTraces = 0;
let totalScored = 0;
let totalBook = 0;
let totalExactExit = 0;
for (const scenario of SNAPSHOTS) {
	const { seed, flights, lateEquipment, research, nativeBatteryUpgrade } = scenario;
	const control = playToSnapshot(seed, flights, false, lateEquipment, research, nativeBatteryUpgrade);
	const profile = playToSnapshot(seed, flights, true, lateEquipment, research, nativeBatteryUpgrade);
	assert.strictEqual(control.profileOrdered, 0,
		'control unexpectedly ordered for seed ' + seed + ' at flight ' + flights);
	assert.strictEqual(profile.profileOrdered, 1,
		'ordering did not activate for seed ' + seed + ' at flight ' + flights);
	assert.deepStrictEqual(profile.snapshot, control.snapshot,
		'control and profile playthroughs diverged before the measured snapshot for seed ' + seed);
	for (const key of ['traces', 'scored', 'book', 'exactExit', 'winner', 'bandMix', 'lateSetup']) {
		assert.deepStrictEqual(profile[key], control[key],
			key + ' changed for seed ' + seed + ' at flight ' + flights);
	}
	if (!scenario.allowEmptyRefine) {
		assert.ok(control.refineRows.length > 0,
			'hard-level coarse refinement seeds missing for seed ' + seed + ' at flight ' + flights);
	}
	assert.strictEqual(profile.refineRows.length, control.refineRows.length,
		'refinement candidate count changed for seed ' + seed + ' at flight ' + flights);
	const controlRanks = control.refineRows.map(row => row.score).sort((a, b) => b - a);
	const profileRanks = profile.refineRows.map(row => row.score).sort((a, b) => b - a);
	assert.deepStrictEqual(profileRanks, controlRanks,
		'coarse refinement-score ranks changed for seed ' + seed + ' at flight ' + flights);
	if (research && !lateEquipment && !nativeBatteryUpgrade) {
		assert.strictEqual(control.lateSetup, null,
			'natural late campaign must not stage any post-play purchases');
		assert.ok(control.snapshot.research >= 1 && control.snapshot.sciSpent > 0,
			'natural late snapshot must retain its researched campaign state');
		assert.ok(control.snapshot.ownedPads.some(pad => pad.catapult === 'EMC-2'),
			'natural late snapshot must retain a purchased EMC-2 pad');
	}
	if (lateEquipment) {
		assert.ok(control.snapshot.engine && control.snapshot.tank,
			'late fixture must carry an engine and tank');
		assert.ok(control.snapshot.fuelKg > 0,
			'late fixture must contain natively purchased fuel');
		assert.ok(control.snapshot.condition > 0 && control.snapshot.condition < 1,
			'late fixture must retain a worn, launchable ship');
		assert.ok(control.bandMix.capacity.clear > 0 && control.bandMix.capacity.boundary > 0,
			'late capacity profile must exercise clear and boundary bands');
		assert.ok(control.bandMix.charged.clear > 0 && control.bandMix.charged.boundary > 0,
			'late stored-charge profile must exercise clear and boundary bands');
	}
	if (nativeBatteryUpgrade) {
		const setup = control.lateSetup;
		assert.ok(setup && setup.purseBefore > setup.purseAfter,
			'native band fixture must spend earned campaign funds');
		assert.ok(Math.abs((setup.purseBefore - setup.purseAfter) - setup.buildCost) < 1e-8,
			'native band fixture must debit only the quoted ordinary gear price');
		assert.strictEqual(setup.capacityBand, 'boundary');
		assert.strictEqual(setup.chargedBand, 'boundary');
		assert.ok(control.bandMix.capacity.boundary > 0 && control.bandMix.charged.boundary > 0,
			'native capacity and stored charge must exercise the boundary band');
		assert.ok(control.snapshot.ownedPads.some(pad => pad.planet === setup.site &&
			pad.catapult === 'EMC-2' && pad.battery === 'BAT-3' && pad.panel === 'SP-3'),
			'native boundary site must keep its EMC-2 rail and legal BAT-3/SP-3 purchases');
		assert.ok(control.snapshot.purse >= setup.reserve,
			'native battery-band snapshot must retain its purse reserve');
	}
	totalTraces += control.traces;
	totalScored += control.scored;
	totalBook += control.book;
	totalExactExit += control.exactExit;
	console.log(JSON.stringify({ scenario: scenario.name, seed, flights, control, profile }));
}
console.log(JSON.stringify({ comparisons: SNAPSHOTS.length, totalTraces, totalScored, totalBook, totalExactExit }));
