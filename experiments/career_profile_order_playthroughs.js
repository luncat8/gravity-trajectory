/*
 * Normal-play career snapshots: fly real hard-bot career legs, then compare
 * the scheduled ordinary-exploration fan at flights three and seven.
 * Run: node experiments/career_profile_order_playthroughs.js
 */
'use strict';

const assert = require('assert');
const { loadPage, mapSearch } = require('./dom_stub.js');
const SNAPSHOTS = [
	{ seed: 2, flights: 3 },
	{ seed: 9, flights: 3 },
	{ seed: 42, flights: 3 },
	{ seed: 93293, flights: 3 },
	{ seed: 2, flights: 7 },
	{ seed: 42, flights: 7 },
	{ seed: 93293, flights: 7 }
];
const MAX_SHOT_ATTEMPTS = 160;
const MAX_FLIGHT_STEPS = 200000;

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

function playToSnapshot(seed, targetFlights, profileOrdering) {
	const { context } = loadPage({ search: mapSearch(seed) + '&rate=0.5' });
	const scene = context.GravityScene;
	const { bot, sim, career } = scene;
	const game = context.GravityGame;
	const simCore = context.GravitySim;
	bot.playerLevel = game.BOT_HARD;
	bot.careerEarlySearch = false;
	/* Keep the campaign history identical; turn the selector on only for the
	 * measured post-investment exploration fan. */
	bot.careerProfileOrdering = false;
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
	assert.ok(career.padsBuilt >= 1, 'seed ' + seed + ' acquired no rail through normal play');
	assert.ok(career.buildSpent > 0, 'seed ' + seed + ' recorded no actual investment spending');

	bot.careerProfileOrdering = profileOrdering;
	let traces = 0;
	const predictFast = bot.probe.predictFast;
	bot.probe.predictFast = function (...args) {
		traces++;
		return predictFast.apply(this, args);
	};
	const mix = { clear: 0, captured: 0, boundary: 0, noOwnedRail: 0 };
	for (let planet = 0; planet < context.OrbitWorld.PLANETS; planet++) {
		if (!sim.planetActive(planet) || planet === career.at) continue;
		const pad = career.pads[planet];
		if (!pad.catapult || !pad.battery) {
			mix.noOwnedRail++;
			continue;
		}
		const mass = bot.careerArrivalMass(career, planet);
		const cap = context.OrbitTech.speedLimit(pad.battery.capacity, mass,
			pad.catapult, sim.forceScale);
		context.GravityBot.careerLaunchProfile(bot.careerProfileEstimate, sim, planet,
			mass, pad.catapult, pad.battery.capacity, sim.forceScale, cap);
		mix[bot.careerProfileEstimate.exitBand]++;
	}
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
		exactExit: stats.exactExit,
		winner: plan ? {
			score: Number(plan.score.toFixed(9)),
			body: plan.body,
			angleU: plan.angleU,
			speedU: plan.speedU,
			feasible: sim.canFire(plan.origin, plan.speed)
		} : null,
		mix,
		refineRows,
		snapshot: {
			step: stepRef.value,
			at: career.at,
			flights: career.flights,
			purse: Number(career.ledger.purse.toFixed(9)),
			lastShotGain: Number(career.ledger.shotGain.toFixed(9)),
			lastShotVisits: career.ledger.shotVisits,
			feesPaid: Number(career.feesPaid.toFixed(9)),
			buildSpent: Number(career.buildSpent.toFixed(9)),
			padsBuilt: career.padsBuilt,
			padCount: career.padCount,
			cargoTons: career.ship.cargoTons,
			fuelKg: Number(career.ship.fuelKg.toFixed(9)),
			condition: Number(career.ship.condition.toFixed(9)),
			ownedPads
		}
	};
}

console.log('scheduled ordinary exploration · normal-play career snapshots');
let totalTraces = 0;
let totalExactExit = 0;
for (const scenario of SNAPSHOTS) {
	const { seed, flights } = scenario;
	const control = playToSnapshot(seed, flights, false);
	const profile = playToSnapshot(seed, flights, true);
	assert.strictEqual(control.profileOrdered, 0,
		'control unexpectedly ordered for seed ' + seed + ' at flight ' + flights);
	assert.strictEqual(profile.profileOrdered, 1,
		'ordering did not activate for seed ' + seed + ' at flight ' + flights);
	assert.deepStrictEqual(profile.snapshot, control.snapshot,
		'control and profile playthroughs diverged before the measured snapshot for seed ' + seed);
	for (const key of ['traces', 'scored', 'exactExit', 'winner', 'mix']) {
		assert.deepStrictEqual(profile[key], control[key],
			key + ' changed for seed ' + seed + ' at flight ' + flights);
	}
	assert.ok(control.refineRows.length > 0,
		'hard-level coarse refinement seeds missing for seed ' + seed + ' at flight ' + flights);
	assert.strictEqual(profile.refineRows.length, control.refineRows.length,
		'refinement candidate count changed for seed ' + seed + ' at flight ' + flights);
	const controlRanks = control.refineRows.map(row => row.score).sort((a, b) => b - a);
	const profileRanks = profile.refineRows.map(row => row.score).sort((a, b) => b - a);
	assert.deepStrictEqual(profileRanks, controlRanks,
		'coarse refinement-score ranks changed for seed ' + seed + ' at flight ' + flights);
	totalTraces += control.traces;
	totalExactExit += control.exactExit;
	console.log(JSON.stringify({ seed, flights, control, profile }));
}
console.log(JSON.stringify({ comparisons: SNAPSHOTS.length, totalTraces, totalExactExit }));
