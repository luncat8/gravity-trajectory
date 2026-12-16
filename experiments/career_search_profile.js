/*
 * Reproducible search-cost baseline for the resource-aware aim plan.
 * Run: node experiments/career_search_profile.js
 */
'use strict';

const assert = require('assert');
const { loadPage, mapSearch } = require('./dom_stub.js');
const SEED = 93293;
const SEARCH = mapSearch(SEED) + '&rate=0.5';

function fixture() {
	const { context } = loadPage({ search: SEARCH });
	const scene = context.GravityScene;
	return { context, scene, bot: scene.bot, sim: scene.sim, career: scene.career };
}

function measure(label, mode, early, profileOrdering = true) {
	const w = fixture();
	const { context, bot, sim, career } = w;
	bot.careerEarlySearch = early;
	bot.careerProfileOrdering = profileOrdering;
	if (mode === 'explore') career.flights = 3;
	if (mode === 'contract') {
		const task = career.tasks[0];
		task.from = (career.at + 1) % context.GravityGame.PLANETS;
		task.to = (career.at + 2) % context.GravityGame.PLANETS;
		task.tons = 0;
		task.fragile = false;
		task.state = context.GravityGame.TASK_OFFERED;
		career.contract = 0;
	} else if (mode === 'eligible') {
		career.ship.engine = {};
		career.ship.tank = { fuelCap: 40 };
		career.ship.fuelKg = 40;
		career.ledger.purse = 100;
	} else if (mode === 'race') {
		const sport = context.GravityGame.sportStateOf(career);
		sport.kind = context.GravityGame.TASK_COMPETE;
		sport.discipline = context.GravityGame.SPORT_LENGTH;
		sport.planet = career.at;
		sport.minLength = 0;
		sport.minFarthest = 0;
		sport.variant = '';
		sport.startsAt = 0;
		sport.deadline = context.GravityGame.CAP_STEPS;
		sport.pool = 10;
		sport.enteredMask = 0;
	}
	let traces = 0;
	let exitTraces = 0;
	const fanShot = bot.careerFanShot;
	if (mode === 'eligible') {
		bot.careerFanShot = function (...args) {
			const score = fanShot.apply(this, args);
			if (Number.isFinite(score)) {
				Object.assign(this.careerBest, { score: 100, cashNet: 100, exitCost: 0 });
			}
			return score;
		};
	}
	const predictFast = bot.probe.predictFast;
	bot.probe.predictFast = function (...args) {
		traces++;
		return predictFast.apply(this, args);
	};
	let firstExactBand = null;
	const departure = bot.careerDeparture;
	bot.careerDeparture = function (c, planet, cash, mass, source, ...rest) {
		if (firstExactBand === null) {
			const pad = c.pads[planet];
			if (pad && pad.catapult && pad.battery) {
				const cap = context.OrbitTech.speedLimit(pad.battery.capacity, mass,
					pad.catapult, source.forceScale);
				context.GravityBot.careerLaunchProfile(this.careerProfileEstimate, source, planet,
					mass, pad.catapult, pad.battery.capacity, source.forceScale, cap);
				firstExactBand = this.careerProfileEstimate.exitBand;
			} else firstExactBand = 'boundary';
		}
		return departure.call(this, c, planet, cash, mass, source, ...rest);
	};
	bot.prepareCareerExitProbe(sim);
	const exitPredictFast = bot.exitProbe.predictFast;
	bot.exitProbe.predictFast = function (...args) {
		exitTraces++;
		return exitPredictFast.apply(this, args);
	};
	const started = performance.now();
	let plan;
	if (mode === 'race') {
		const sport = context.GravityGame.sportStateOf(career);
		bot.careerRaceFan(career, sim, career.market, 0, sport, 32);
		plan = bot.careerRace;
	} else {
		plan = bot.careerPlan(career, sim, career.market, 0, mode === 'fallback');
	}
	const elapsedMs = performance.now() - started;
	const stats = mode === 'race' ? bot.careerRaceSearchStats : bot.careerSearchStats;
	assert.strictEqual(stats.traces, traces, label + ' trace counter drift');
	assert.strictEqual(stats.exitTraces + stats.reachTraces, exitTraces, label + ' exit probe trace counter drift');
	const candidate = mode === 'race' ? plan.qualifies : plan && plan.origin >= 0;
	const feasible = mode === 'race'
		? !!plan.qualifies && Number.isFinite(plan.exitCost)
		: !!plan && sim.canFire(plan.origin, plan.speed);
	const score = candidate ? plan.score : null;
	return {
		label, candidates: stats.candidates, traces, scored: stats.scored || stats.qualified || 0,
		exactExit: stats.exactExit,
		exitCacheHits: stats.exitCacheHits, exitCacheMisses: stats.exitCacheMisses,
		exitBarrierPrunes: stats.exitBarrierPrunes, exitTraces: stats.exitTraces,
		exitSteps: stats.exitSteps, reachTraces: stats.reachTraces,
		book: stats.book || 0, profileOrdered: stats.profileOrdered || 0,
		elapsedMs: Number(elapsedMs.toFixed(3)), score: Number.isFinite(score) ? Number(score.toFixed(6)) : null,
		firstExactBand,
		feasible
	};
}

const rows = [
	measure('normal/control', 'normal', false),
	measure('normal/early', 'normal', true),
	measure('synthetic eligible/control', 'eligible', false),
	measure('synthetic eligible/early', 'eligible', true),
	measure('fallback/control', 'fallback', false),
	measure('contract/control', 'contract', false),
	measure('race/control', 'race', false),
	measure('explore/32x5-control', 'explore', false, false),
	measure('explore/profile-order', 'explore', false, true)
];
const exploreControl = rows[7];
const exploreProfile = rows[8];
assert.strictEqual(exploreProfile.profileOrdered, 1, 'scheduled exploration must use profile ordering');
assert.strictEqual(exploreProfile.traces, exploreControl.traces,
	'profile ranking must preserve the full 32 × 5 trace budget before stop calibration');
assert.strictEqual(exploreProfile.exactExit, exploreControl.exactExit,
	'profile ranking must preserve exact departure checks on this fixture');
assert.strictEqual(exploreProfile.firstExactBand, 'boundary',
	'the first exact departure in the staged fixture must be boundary-classified');
assert.strictEqual(exploreProfile.score, exploreControl.score,
	'profile ranking changed the fully searched fixture score');
console.log('resource-aware aim baseline · seed ' + SEED);
for (const row of rows) console.log(JSON.stringify(row));
