/*
 * Multi-seed control comparison for scheduled exploration with a synthetic
 * five-rail network, so destination bands and hard-level refinement are active.
 * Run: node experiments/career_profile_order_matrix.js
 */
'use strict';

const assert = require('assert');
const { loadPage, mapSearch } = require('./dom_stub.js');
const SEEDS = [1, 2, 3, 9, 42, 93293];

function installNetworkFixture(context, sim, career) {
	const tech = context.OrbitTech;
	let installed = 0;
	for (let planet = 0; planet < context.OrbitWorld.PLANETS && installed < 5; planet++) {
		if (planet === career.at || planet === career.capitalPlanet ||
			!sim.planetActive(planet) || context.GravityGame.emptyWorld(career, planet)) continue;
		const tier = installed % tech.CATAPULTS.length;
		const battery = tech.BATTERIES[tier];
		career.pads[planet] = {
			catapult: tech.CATAPULTS[tier],
			panel: tech.PANELS[tier % tech.PANELS.length],
			battery,
			chargeKwh: battery.capacity * (0.35 + installed * 0.12),
			reservedKwh: 0
		};
		installed++;
	}
	assert.strictEqual(installed, 5, 'network fixture needs five non-empty destinations');
	context.GravityGame.syncCareerNetwork(career);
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

function measure(seed, profileOrdering) {
	const { context } = loadPage({ search: mapSearch(seed) + '&rate=0.5' });
	const scene = context.GravityScene;
	const { bot, sim, career } = scene;
	career.flights = 3;
	bot.playerLevel = context.GravityGame.BOT_HARD;
	installNetworkFixture(context, sim, career);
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
		refineRows,
		elapsedMs: null
	};
}

function run(seed, profileOrdering) {
	const started = performance.now();
	const result = measure(seed, profileOrdering);
	result.elapsedMs = Number((performance.now() - started).toFixed(3));
	return result;
}

console.log('scheduled ordinary exploration · profile-order matrix');
for (const seed of SEEDS) {
	const control = run(seed, false);
	const profile = run(seed, true);
	assert.strictEqual(control.profileOrdered, 0, 'control unexpectedly ordered for seed ' + seed);
	assert.strictEqual(profile.profileOrdered, 1, 'profile ordering did not activate for seed ' + seed);
	for (const key of ['traces', 'scored', 'exactExit', 'score', 'body', 'angleU', 'speedU', 'feasible', 'bandMix']) {
		assert.deepStrictEqual(profile[key], control[key], key + ' changed for seed ' + seed);
	}
	assert.strictEqual(control.refineRows.length, 3, 'hard-level coarse refinement seeds missing for seed ' + seed);
	const controlRanks = control.refineRows.map(row => row.score).sort((a, b) => b - a);
	const profileRanks = profile.refineRows.map(row => row.score).sort((a, b) => b - a);
	assert.deepStrictEqual(profileRanks, controlRanks,
		'coarse refinement scores changed for seed ' + seed);
	console.log(JSON.stringify({ seed, control, profile }));
}
