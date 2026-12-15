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

function measure(label, mode, early) {
	const w = fixture();
	const { context, bot, sim, career } = w;
	bot.careerEarlySearch = early;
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
	const candidate = mode === 'race' ? plan.qualifies : plan && plan.origin >= 0;
	const feasible = mode === 'race'
		? !!plan.qualifies && Number.isFinite(plan.exitCost)
		: !!plan && sim.canFire(plan.origin, plan.speed);
	const score = candidate ? plan.score : null;
	return {
		label, candidates: stats.candidates, traces, scored: stats.scored || stats.qualified || 0,
		exactExit: stats.exactExit, book: stats.book || 0,
		elapsedMs: Number(elapsedMs.toFixed(3)), score: Number.isFinite(score) ? Number(score.toFixed(6)) : null,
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
	measure('race/control', 'race', false)
];
console.log('resource-aware aim baseline · seed ' + SEED);
for (const row of rows) console.log(JSON.stringify(row));
