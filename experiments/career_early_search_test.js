'use strict';
const assert = require('assert');
const { loadPage, mapSearch } = require('./dom_stub.js');
const { context } = loadPage({ search: mapSearch(93293) + '&rate=0.5' });
const { bot, sim, career } = context.GravityScene;
const good = bot.constructor.careerEarlyEnough;
const ship = { engine: {}, tank: { fuelCap: 40 }, fuelKg: 20, colonyKit: false };
const company = { ship, contract: -1 };
const best = { origin: 1, body: 2, score: 100, cashNet: 100, exitCost: 0 };
assert.ok(good(company, best, false, false, false));
for (const flags of [[true, false, false], [false, true, false], [false, false, true]])
	assert.ok(!good(company, best, ...flags));
company.contract = 0;
assert.ok(!good(company, best, false, false, false));
company.contract = -1;
ship.fuelKg = 19;
assert.ok(!good(company, best, false, false, false));
ship.fuelKg = 20;
best.exitCost = 100;
assert.ok(!good(company, best, false, false, false));

// Exercise the actual fan without assuming a particular generated landing.
const original = bot.careerFanShot;
const originalSave = bot.careerSaveBest;
let calls = 0;
bot.careerFanShot = function (c, s, m, step, a, v) {
	calls++;
	Object.assign(this.careerBest, { origin: c.at, body: c.at + 1, score: 100,
		cashNet: 100, exitCost: 0, angleU: a, speedU: v });
	return 100;
};
bot.careerSaveBest = () => {};
career.contract = -1;
career.ship.colonyKit = false;
career.ship.engine = {};
career.ship.tank = { fuelCap: 40 };
career.ship.fuelKg = 40;
career.flights = 1;
bot.careerEarlySearch = true;
const plan = bot.careerPlan(career, sim, career.market, 0, false);
assert.ok(plan && calls === 1, 'early policy stops after a finite candidate');
calls = 0;
bot.careerEarlySearch = false;
bot.careerPlan(career, sim, career.market, 1, false);
assert.ok(calls > 1, 'control scans the fan');
bot.careerFanShot = original;
bot.careerSaveBest = originalSave;

// Sport early-stop gate: only repeatable correction-capable length races stop
// early (after exact exit verification); single-attempt and return races stay full.
const raceGood = bot.constructor.careerRaceEarlyEnough;
const raceShip = { engine: {}, tank: { fuelCap: 40 }, fuelKg: 20 };
const raceCompany = { ship: raceShip };
const lenIntent = { singleAttempt: false, allowCorrection: true, landingPolicy: 'acceptable' };
const retIntent = { singleAttempt: true, allowCorrection: false, landingPolicy: 'required' };
const farIntent = { singleAttempt: true, allowCorrection: true, landingPolicy: 'acceptable' };
assert.ok(raceGood(raceCompany, lenIntent, 1), 'repeatable IMP-capable length race may stop early');
assert.ok(!raceGood(raceCompany, lenIntent, 0), 'non-positive race score keeps searching');
assert.ok(!raceGood(raceCompany, retIntent, 10), 'emc-return keeps full search');
assert.ok(!raceGood(raceCompany, farIntent, 10), 'imp-landfar single attempt keeps full search');
raceShip.fuelKg = 19;
assert.ok(!raceGood(raceCompany, lenIntent, 10), 'low fuel keeps full search');
raceShip.fuelKg = 40;
{
	const origAttempt = bot.careerRaceAttempt;
	const origProve = bot.proveCareerRaceExit;
	const origEngine = career.ship.engine;
	const origTank = career.ship.tank;
	const origFuel = career.ship.fuelKg;
	let attemptCalls = 0;
	let proveCalls = 0;
	let proveOk = false;
	career.ship.engine = {};
	career.ship.tank = { fuelCap: 40 };
	career.ship.fuelKg = 40;
	bot.careerRaceAttempt = function () {
		attemptCalls++;
		this.probe.predBody = career.at === 0 ? 1 : 0;
		this.probe.predLength = 2000;
		this.probe.predSteps = 100;
		this.probe.predFarthest = 500;
		this.careerRace.cash = 5;
		this.careerRace.credit = 0;
		this.careerRace.fee = 1;
		return 10;
	};
	bot.proveCareerRaceExit = function (c, s, o, step, score) {
		proveCalls++;
		this.careerRace.score = score;
		this.careerRace.exitCost = proveOk ? 1 : Infinity;
		this.careerRace.qualifies = proveOk;
		return proveOk;
	};
	const lengthSport = {
		discipline: context.GravityGame.SPORT_LENGTH, variant: '',
		planet: career.at, enteredMask: 0, pool: 10, minLength: 1000, minFarthest: 0
	};
	const returnSport = {
		discipline: context.GravityGame.SPORT_MAXDIST, variant: 'emc-return',
		planet: career.at, enteredMask: 0, pool: 10, minLength: 0, minFarthest: 400
	};
	const farSport = {
		discipline: context.GravityGame.SPORT_MAXDIST, variant: 'imp-landfar',
		planet: career.at, enteredMask: 0, pool: 10, minLength: 0, minFarthest: 400
	};
	bot.careerEarlySearch = true;
	proveOk = true;
	attemptCalls = 0;
	proveCalls = 0;
	bot.careerRaceFan(career, sim, career.market, 0, lengthSport, 16);
	assert.strictEqual(attemptCalls, 1, 'length race stops after first exit-verified qualifying shot');
	assert.strictEqual(proveCalls, 1);
	assert.strictEqual(bot.careerRace.qualifies, true);

	// First candidate fails exit proof: keeps scanning until one verifies.
	let seq = 0;
	bot.proveCareerRaceExit = function (c, s, o, step, score) {
		proveCalls++;
		seq++;
		const ok = seq >= 3;
		this.careerRace.score = score;
		this.careerRace.exitCost = ok ? 1 : Infinity;
		this.careerRace.qualifies = ok;
		return ok;
	};
	attemptCalls = 0;
	proveCalls = 0;
	bot.careerRaceFan(career, sim, career.market, 0, lengthSport, 16);
	assert.strictEqual(attemptCalls, 3, 'failed exit proof continues scanning');
	assert.strictEqual(proveCalls, 3);
	assert.strictEqual(bot.careerRace.qualifies, true);

	bot.proveCareerRaceExit = origProve;
	proveOk = true;
	bot.proveCareerRaceExit = function (c, s, o, step, score) {
		proveCalls++;
		this.careerRace.score = score;
		this.careerRace.exitCost = 1;
		this.careerRace.qualifies = true;
		return true;
	};
	attemptCalls = 0;
	proveCalls = 0;
	bot.careerRaceFan(career, sim, career.market, 0, returnSport, 16);
	assert.strictEqual(attemptCalls, 80, 'emc-return runs the full fan even with careerEarlySearch on');
	assert.strictEqual(proveCalls, 1);

	attemptCalls = 0;
	proveCalls = 0;
	bot.careerRaceFan(career, sim, career.market, 0, farSport, 16);
	assert.strictEqual(attemptCalls, 80, 'imp-landfar runs the full fan even with careerEarlySearch on');
	assert.strictEqual(proveCalls, 1);

	attemptCalls = 0;
	proveCalls = 0;
	bot.careerEarlySearch = false;
	bot.careerRaceFan(career, sim, career.market, 0, lengthSport, 16);
	assert.strictEqual(attemptCalls, 80, 'control runs the full length-race fan');
	assert.strictEqual(proveCalls, 1);

	bot.careerRaceAttempt = origAttempt;
	bot.proveCareerRaceExit = origProve;
	career.ship.engine = origEngine;
	career.ship.tank = origTank;
	career.ship.fuelKg = origFuel;
	bot.careerEarlySearch = true;
}
console.log('career early search: ok');
