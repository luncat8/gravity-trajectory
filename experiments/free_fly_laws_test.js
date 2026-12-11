/* Headless foundations of the unfinished free-fly profile. */
'use strict';
const assert = require('assert');
const Game = require('../gravity_game.js');
const World = require('../orbit_world.js');
const Trade = require('../orbit_sim.js');
const Sim = require('../gravity_sim.js');
const Tech = require('../orbit_tech.js');

function setup(seed) {
	const trade = new Trade(seed);
	trade.advanceTo(420);
	const mask = new Uint8Array(World.PLANETS);
	mask.fill(1, 0, 13);
	const strength = new Float64Array(World.PLANETS);
	for (let p = 0; p < 13; p++) strength[p] = Game.planetGravity(seed, p);
	const sim = new Sim(World.WORLD_W, World.WORLD_H);
	sim.setPlanets(World.PLANETS, trade.planetX, trade.planetY, trade.planetR,
		trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
	sim.setPlanetMask(mask);
	sim.setField(World.PLANETS, trade.planetR, strength, (t, x, y, count) => {
		for (let i = 0; i < count; i++) { x[i] = trade.planetX[i]; y[i] = trade.planetY[i]; }
	}, true);
	sim.setScales(1, 1);
	const market = Game.createMarket();
	Game.resetMarket(market);
	Game.applyMarketUniverse(market, mask, 13);
	Game.applyMarketSpecials(market, trade.world);
	const galaxy = Game.createGalaxy();
	Game.resetGalaxy(galaxy, seed);
	Game.bindRun(market, galaxy, trade.world);
	const career = Game.createCareer(Game.createLedger());
	Game.setCareerUniverse(career, mask, 13);
	Game.startCareer(career, sim, seed, trade, null, galaxy);
	return { career, sim, market, galaxy, trade };
}

assert.strictEqual(Game.freeFlyOn(), false);
const normal = setup(43);
assert(normal.career.tasks.some(t => t.kind !== Game.TASK_NONE), 'ordinary board has offers');
assert(Game.launchWear(normal.career, 60) > 0);
assert(Game.spaceWear(normal.career, 600) > 0);
assert.strictEqual(Game.researchPoint(normal.career, 'hull', [1]), true, 'ordinary research works');
normal.career.ledger.purse = -5;
Game.checkEnded(normal.career);
assert.strictEqual(normal.career.recoverySteps, 0, 'ordinary career starts recovery');

try {
	Game.setFreeFly(true);
	const { career, sim, market, galaxy, trade } = setup(43);
	assert(career.tasks.every(t => t.kind === Game.TASK_NONE), 'practice board starts empty');
	Game.refreshBoard(career, trade, 100000);
	assert(career.tasks.every(t => t.kind === Game.TASK_NONE));
	assert.strictEqual(galaxy.sport.kind, Game.TASK_NONE, 'no sport is announced');
	assert.strictEqual(Game.canAccept(career, 0), false);
	assert.strictEqual(Game.politicsOn(), false);
	assert.strictEqual(Game.negativeBalanceLaunchOn(), false, 'profile does not enable credit');
	assert.strictEqual(Game.randomCommercialOn(), false, 'profile does not roll rails');
	const politicsStep = market.politicsStep;
	const corruption = Array.from(market.corruption);
	Game.advancePolitics(market, trade, 100000);
	assert.strictEqual(market.politicsStep, politicsStep);
	assert.deepStrictEqual(Array.from(market.corruption), corruption);
	assert.strictEqual(Game.acceptBribe(career, market, sim, career.at, 0).ok, false);
	assert.strictEqual(Game.goQuiet(career, market, career.at), false);
	assert.strictEqual(Game.arrestCareer(career, market, sim, 0), false);
	assert.strictEqual(Game.seizePlanet(market, galaxy, career.at, 0), null);
	Game.refreshMedicSlot(career, market, 100000);
	assert(career.tasks.every(t => t.kind === Game.TASK_NONE));
	assert.strictEqual(Game.canEvacuate(career), false);
	assert.strictEqual(Game.evacuate(career, sim), false);
	const purse = career.ledger.purse;
	assert.strictEqual(Game.researchPoint(career, 'hull', [10]), false);
	assert.strictEqual(career.ledger.purse, purse);
	for (const wear of [Game.launchWear(career, 200), Game.spaceWear(career, 10000),
		Game.impulseWear(career, 100), Game.landingWear(career), Game.debrisWear(career, 1000, 1)]) {
		assert.strictEqual(wear, 0);
	}
	Game.setShipCondition(career, 0);
	assert.strictEqual(career.ship.condition, 1);
	assert.strictEqual(Game.forecastCondition(career, 1, 10000, 200, 100, true), 1);
	career.padCount = career.planetCount;
	assert.strictEqual(Game.checkEnded(career), Game.CAREER_OPEN, 'all pads do not end practice');
	career.ledger.purse = -100;
	career.knownGear[Tech.CATAPULTS[1].id] = true;
	assert.strictEqual(Game.buildGear(career, career.hq, Tech.KIND_CATAPULT, Tech.CATAPULTS[1]), false,
		'practice does not make rails free');
	assert.strictEqual(career.ledger.purse, -100);
	career.recoverySteps = 12;
	assert.strictEqual(Game.checkEnded(career), Game.CAREER_OPEN);
	assert.strictEqual(career.recoverySteps, -1);
	const pad = career.pads[career.hq];
	pad.chargeKwh = 0;
	career.flying = true;
	Game.careerAdvance(career, Game.ENDGAME_LIMIT_STEPS + 1, true);
	assert.strictEqual(career.ended, Game.CAREER_OPEN, 'no recovery liquidation');
	assert.strictEqual(career.ship.condition, 1, 'flight cannot wear the ship');
	assert(pad.chargeKwh > 0, 'solar charging still works');
} finally {
	Game.setFreeFly(false);
}
assert.strictEqual(Game.freeFlyOn(), false);
assert.strictEqual(Game.politicsOn(), true);
assert(Game.launchWear(normal.career, 60) > 0, 'normal law restored');
console.log('free-fly career law foundations pass');
