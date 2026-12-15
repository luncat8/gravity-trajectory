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
console.log('career early search: ok');
