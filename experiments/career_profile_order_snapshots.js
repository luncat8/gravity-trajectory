/*
 * Control/profile-order parity from deterministic, legally purchased career
 * networks with native battery charge/wait behavior.
 * Run: node experiments/career_profile_order_snapshots.js
 */
'use strict';

const assert = require('assert');
const { loadPage, mapSearch } = require('./dom_stub.js');
const SEEDS = [1, 2, 3, 9, 42, 93293];
const SNAPSHOTS = [
	{ name: 'early-two-rails', rails: 2, upgrades: 0, waitSeconds: 0 },
	{ name: 'invested-five-rails', rails: 5, upgrades: 2, waitSeconds: 0 },
	{ name: 'recharged-five-rails', rails: 5, upgrades: 2, waitSeconds: 900 }
];

function installInvestments(context, sim, career, bot, snapshot) {
	const game = context.GravityGame;
	const tech = context.OrbitTech;
	const investmentCost = snapshot.rails * tech.CATAPULTS[0].buildCost +
		snapshot.upgrades * (tech.CATAPULTS[1].buildCost + tech.BATTERIES[1].buildCost);
	const openingPurse = career.ledger.purse;
	career.ledger.purse += investmentCost;
	const sites = [];
	for (let i = 0; i < snapshot.rails; i++) {
		const planet = bot.careerNextPad(career, career.ledger.purse, sim);
		assert.ok(planet >= 0, snapshot.name + ': no legal investment site at index ' + i);
		assert.ok(game.planetBuildable(career, planet), snapshot.name + ': chosen site is not buildable');
		assert.ok(game.buildGear(career, planet, tech.KIND_CATAPULT, tech.CATAPULTS[0]),
			snapshot.name + ': legal starter rail purchase failed');
		sites.push(planet);
	}
	for (let i = 0; i < snapshot.upgrades; i++) {
		const planet = sites[i];
		assert.ok(game.buildGear(career, planet, tech.KIND_CATAPULT, tech.CATAPULTS[1]),
			snapshot.name + ': EMC-2 upgrade failed');
		assert.ok(game.buildGear(career, planet, tech.KIND_BATTERY, tech.BATTERIES[1]),
			snapshot.name + ': BAT-2 upgrade failed');
	}
	assert.ok(Math.abs(career.ledger.purse - openingPurse) < 1e-8,
		snapshot.name + ': investments did not debit the ledger by their actual price');
	if (snapshot.waitSeconds) {
		game.careerAdvance(career, context.GravitySim.stepsForGameSeconds(snapshot.waitSeconds));
		assert.ok(sites.slice(0, snapshot.upgrades).some(planet =>
			career.pads[planet].chargeKwh > tech.BATTERIES[0].capacity),
			snapshot.name + ': native solar charging did not raise an upgraded battery');
	}
	career.flights = 3;
	return sites;
}

function destinationBandMix(context, bot, sim, career) {
	const mix = { clear: 0, captured: 0, boundary: 0, noOwnedRail: 0 };
	for (let planet = 0; planet < context.OrbitWorld.PLANETS; planet++) {
		if (!sim.planetActive(planet) || planet === career.at) continue;
		const pad = career.pads[planet];
		if (!pad || !pad.catapult || !pad.battery) {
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
	return mix;
}

function measure(seed, snapshot, profileOrdering) {
	const { context } = loadPage({ search: mapSearch(seed) + '&rate=0.5' });
	const scene = context.GravityScene;
	const { bot, sim, career } = scene;
	bot.playerLevel = context.GravityGame.BOT_HARD;
	const sites = installInvestments(context, sim, career, bot, snapshot);
	bot.careerEarlySearch = false;
	bot.careerProfileOrdering = profileOrdering;
	let traces = 0;
	const predictFast = bot.probe.predictFast;
	bot.probe.predictFast = function (...args) {
		traces++;
		return predictFast.apply(this, args);
	};
	const bandMix = destinationBandMix(context, bot, sim, career);
	const plan = bot.careerPlan(career, sim, career.market, 0, false);
	const stats = bot.careerSearchStats;
	assert.strictEqual(stats.traces, traces, 'trace counter drift for seed ' + seed);
	const refine = bot.careerRefineTop;
	const refineRows = [];
	for (let i = 0; i < refine.count; i++) {
		refineRows.push({
			score: Number(refine.score[i].toFixed(9)),
			angleU: refine.angleU[i],
			speedU: refine.speedU[i]
		});
	}
	return {
		profileOrdered: stats.profileOrdered,
		traces,
		scored: stats.scored,
		exactExit: stats.exactExit,
		score: plan && Number.isFinite(plan.score) ? Number(plan.score.toFixed(9)) : null,
		body: plan ? plan.body : -1,
		angleU: plan ? plan.angleU : -1,
		speedU: plan ? plan.speedU : -1,
		feasible: !!plan && sim.canFire(plan.origin, plan.speed),
		bandMix,
		railCount: career.padCount,
		sites,
		charges: sites.map(planet => Number(career.pads[planet].chargeKwh.toFixed(6))),
		refineRows,
		elapsedMs: null
	};
}

function run(seed, snapshot, profileOrdering) {
	const started = performance.now();
	const result = measure(seed, snapshot, profileOrdering);
	result.elapsedMs = Number((performance.now() - started).toFixed(3));
	return result;
}

let totalTraces = 0;
let totalExactExit = 0;
console.log('scheduled ordinary exploration · post-investment profile-order snapshots');
for (const snapshot of SNAPSHOTS) {
	for (const seed of SEEDS) {
		const control = run(seed, snapshot, false);
		const profile = run(seed, snapshot, true);
		assert.strictEqual(control.profileOrdered, 0, 'control unexpectedly ordered for ' + snapshot.name + ' seed ' + seed);
		assert.strictEqual(profile.profileOrdered, 1, 'profile ordering did not activate for ' + snapshot.name + ' seed ' + seed);
		for (const key of ['traces', 'scored', 'exactExit', 'score', 'body', 'angleU', 'speedU', 'feasible',
			'bandMix', 'railCount', 'sites', 'charges']) {
			assert.deepStrictEqual(profile[key], control[key], key + ' changed for ' + snapshot.name + ' seed ' + seed);
		}
		assert.strictEqual(control.refineRows.length, 3,
			'hard-level coarse refinement seeds missing for ' + snapshot.name + ' seed ' + seed);
		const controlRanks = control.refineRows.map(row => row.score).sort((a, b) => b - a);
		const profileRanks = profile.refineRows.map(row => row.score).sort((a, b) => b - a);
		assert.deepStrictEqual(profileRanks, controlRanks,
			'coarse refinement scores changed for ' + snapshot.name + ' seed ' + seed);
		totalTraces += profile.traces;
		totalExactExit += profile.exactExit;
		console.log(JSON.stringify({ snapshot: snapshot.name, seed, control, profile }));
	}
}
console.log(JSON.stringify({ totalTraces, totalExactExit, comparisons: SNAPSHOTS.length * SEEDS.length }));
