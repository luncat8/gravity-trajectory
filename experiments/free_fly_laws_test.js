/*
 * The free-fly practice profile (0.8.22 §3): the systems the profile turns
 * off are inert, the systems it keeps are not, the run has no end state, the
 * hull always comes home, and the startup makes one company on a random
 * field.
 *
 * Run: node experiments/free_fly_laws_test.js
 */
'use strict';
const assert = require('assert');
const Game = require('../gravity_game.js');
const World = require('../orbit_world.js');
const Trade = require('../orbit_sim.js');
const Sim = require('../gravity_sim.js');
const Tech = require('../orbit_tech.js');

const PLANETS = 13;

function setup(seed) {
	const trade = new Trade(seed);
	trade.advanceTo(420);
	const mask = new Uint8Array(World.PLANETS);
	mask.fill(1, 0, PLANETS);
	const strength = new Float64Array(World.PLANETS);
	for (let p = 0; p < PLANETS; p++) strength[p] = Game.planetGravity(seed, p);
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
	Game.applyMarketUniverse(market, mask, PLANETS);
	Game.applyMarketSpecials(market, trade.world);
	const galaxy = Game.createGalaxy();
	Game.resetGalaxy(galaxy, seed);
	Game.bindRun(market, galaxy, trade.world);
	const career = Game.createCareer(Game.createLedger());
	Game.setCareerUniverse(career, mask, PLANETS);
	return { career, sim, market, galaxy, trade, mask };
}

/* a flight that ended without landing: the sim only reads these fields */
function endedFlight(reason, body, x, y) {
	return {
		endReason: reason,
		endBody: body === undefined ? -1 : body,
		flightLength: 12,
		cargo: { x: x || 0, y: y || 0, vx: 0, vy: 0 },
		origin: 0,
		relocate() {}
	};
}

/* --- the ordinary career: every law is live ----------------------------- */

assert.strictEqual(Game.freeFlyOn(), false);
const normal = setup(43);
Game.startCareer(normal.career, normal.sim, 43, normal.trade, null, normal.galaxy);
assert(normal.career.tasks.some(t => t.kind !== Game.TASK_NONE), 'ordinary board has offers');
assert(Game.launchWear(normal.career, 60) > 0);
assert(Game.spaceWear(normal.career, 600) > 0);
assert.strictEqual(Game.researchPoint(normal.career, 'hull', [1]), true, 'ordinary research works');
normal.career.ledger.purse = -5;
Game.checkEnded(normal.career);
assert.strictEqual(normal.career.recoverySteps, 0, 'ordinary career starts recovery');
assert.strictEqual(Game.politicsOn(), true);
assert.strictEqual(Game.partRefusal(normal.career, Tech.KIND_ENGINE, Tech.ENGINES[2]),
	'purse too small', 'an ordinary refit is priced');

/* --- the practice ------------------------------------------------------- */

try {
	Game.setFreeFly(true);
	const run = setup(43);
	Game.startFreeFly(run.career, run.sim, 43, run.trade, run.galaxy);
	const { career, sim, market, galaxy, trade } = run;

	/* §3.1 the systems the practice keeps */
	const KEPT = [
		/* a practice opens in space (0.8.23), so the rail is proved the way a
		 * player reaches it: land on the home, then read the network there */
		['the home planet has the starter rail', () => {
			Game.placeShip(career, sim, career.hq);
			const ok = sim.canLaunchFrom(career.hq);
			const spawn = Game.practiceSpawnAt(trade.world, career.planetMask, 43);
			Game.openPracticeFlight(career, sim, trade.world, 43, spawn);
			return ok;
		}],
		['the rail ladder still costs', () => Game.buildGear(career, career.hq,
			Tech.KIND_CATAPULT, Tech.CATAPULTS[1]) === false],
		['the pads still charge on the sun clock', () => {
			const pad = career.pads[career.hq];
			pad.chargeKwh = 0;
			career.flying = true;
			Game.careerAdvance(career, Game.ENDGAME_LIMIT_STEPS + 1, true);
			return pad.chargeKwh > 0;
		}],
		['the visit profit still pays', () => Game.planetProfit(market, career.hq, 0) > 0],
		['the launch book still records', () => career.launchBook !== null]
	];
	for (const [name, fn] of KEPT) {
		assert.strictEqual(fn(), true, name);
	}

	/* no flight time cap: a practice (and a career) hull flies until it lands,
	 * burns up, leaves the field or is aborted — the 120 s rule horizon is only
	 * the preview budget, never a limit on the flight */
	assert.strictEqual(sim.stepLimit, Infinity, 'a practice flight has no step cap');
	assert.strictEqual(Game.RULES[Game.RULE_CAREER].capSteps, Infinity,
		'the career rule carries no flight cap');
	assert.strictEqual(Game.RULES[Game.RULE_CAREER_ADV].capSteps, Infinity,
		'the explorer career rule carries no flight cap');

	/* §3.2 the systems the practice turns off */
	const INERT = [
		['the board stays empty', () => career.tasks.every(t => t.kind === Game.TASK_NONE)],
		['no task can be accepted', () => Game.canAccept(career, 0) === false],
		['no sport is announced', () => galaxy.sport.kind === Game.TASK_NONE],
		['politics is off', () => Game.politicsOn() === false],
		['a bribe is refused', () => Game.acceptBribe(career, market, sim, career.at, 0).ok === false],
		['going quiet is refused', () => Game.goQuiet(career, market, career.at) === false],
		['an arrest is refused', () => Game.arrestCareer(career, market, sim, 0) === false],
		['a seizure is refused', () => Game.seizePlanet(market, galaxy, career.at, 0) === null],
		['the auction is refused', () => Game.auctionBidRefusal(career, career.hq, 1) === 'no auction in a practice'],
		['research is refused', () => Game.researchPoint(career, 'hull', [10]) === false],
		['evacuation is refused', () => Game.canEvacuate(career) === false],
		['a fleet ship is refused', () => Game.fleetBuyRefusal(career, sim) !== ''],
		['the wear is zero', () => Game.launchWear(career, 200) === 0 &&
			Game.spaceWear(career, 10000) === 0 && Game.impulseWear(career, 100) === 0 &&
			Game.landingWear(career) === 0 && Game.debrisWear(career, 1000, 1) === 0],
		['the condition is pinned', () => {
			Game.setShipCondition(career, 0);
			return career.ship.condition === 1 &&
				Game.forecastCondition(career, 1, 10000, 200, 100, true) === 1;
		}],
		['the run has no end state', () => {
			career.padCount = career.planetCount;
			career.ledger.purse = -100;
			career.recoverySteps = 12;
			const ended = Game.checkEnded(career);
			return ended === Game.CAREER_OPEN && career.recoverySteps === -1;
		}],
		['the profile does not enable the credit rule', () => Game.negativeBalanceLaunchOn() === false],
		['the profile does not roll the rails', () => Game.randomCommercialOn() === false]
	];
	for (const [name, fn] of INERT) {
		assert.strictEqual(fn(), true, name);
	}

	/* the purse is untouched by every refused system */
	const purse = career.ledger.purse;
	Game.buildGear(career, career.hq, Tech.KIND_CATAPULT, Tech.CATAPULTS[1]);
	Game.researchPoint(career, 'hull', [10]);
	assert.strictEqual(career.ledger.purse, purse, 'the practice buys nothing by accident');

	/* the free refit: the parts menu replaces research (0.8.22 §3.2). A refit
	 * is a ground job, and the practice now opens in flight (0.8.23), so the
	 * check lands it on the home first — the same refusal an in-flight refit
	 * gets is asserted below. */
	assert.strictEqual(Game.partRefusal(career, Tech.KIND_ENGINE, Tech.ENGINES[2]),
		'land on a planet to refit', 'a flight refits nothing');
	Game.placeShip(career, sim, career.hq);
	const top = Tech.ENGINES[Tech.ENGINES.length - 1];
	assert.strictEqual(Game.partRefusal(career, Tech.KIND_ENGINE, top), '', 'any part fits');
	assert.strictEqual(Game.installPart(career, Tech.KIND_ENGINE, top), true);
	assert.strictEqual(career.ledger.purse, purse, 'the practice refit is free');
	assert.strictEqual(career.ship.engine, top);
	assert.strictEqual(Game.toggleFuelCollector(career), true, 'the collector fits free');
	assert.strictEqual(career.ledger.purse, purse, 'the collector is free too');

	/* a purse in the red (the tab the preset's credit rule allows) must not
	 * block a price of nothing: that turned every free fit grey (0.8.24) */
	career.ledger.purse = -5;
	assert.strictEqual(Game.partRefusal(career, Tech.KIND_ENGINE, Tech.ENGINES[0]), '',
		'a free refit is still on offer');
	assert.strictEqual(Game.installPart(career, Tech.KIND_ENGINE, Tech.ENGINES[0]), true,
		'and it goes through on a negative purse');
	assert.strictEqual(career.ledger.purse, -5, 'for nothing');
	career.ledger.purse = purse;

	/* the launch gate: a planet with no rail still refuses (0.8.22 step 3).
	 * An uninhabited world carries no rail at all — not even the commercial
	 * one — so it is the practice's proof that the gate still holds. */
	const bare = career.hq === 0 ? 1 : 0;
	market.empty[bare] = 1;
	Game.refreshNetwork(galaxy);
	assert.strictEqual(sim.canLaunchFrom(career.hq), true, 'the home can launch');
	assert.strictEqual(sim.canLaunchFrom(bare), false, 'a planet with no rail cannot');
	career.at = bare;
	sim.relocate(bare);
	const reasons = Game.launchReasons(career, sim, bare, 10, false);
	assert(reasons.some(r => r.id === 'no-rail'), 'the list names the missing rail');
	market.empty[bare] = 0;
	Game.refreshNetwork(galaxy);
	career.at = career.hq;
	sim.relocate(career.hq);

	/* back to the opening coast for the lost-flight block */
	Game.openPracticeFlight(career, sim, trade.world, 43);
	assert.strictEqual(career.at, -1, 'the practice re-opened in space');

	/* a lost flight comes home: the practice never ends, and the spec is that
	 * the hull always comes home (0.8.22 §3.2) — sound, refuelled to the
	 * practice ration and standing on its home planet, so the next launch is
	 * one drag away instead of a hull left coasting in space */
	const home = career.hq;
	career.flying = true;
	career.at = -1;
	/* a flight that ran out of time in the middle of the field */
	const midX = trade.world.planetX[0] + 220;
	const midY = trade.world.planetY[0] + 140;
	Game.careerEndFlight(career, endedFlight(Sim.END_TIME, -1, midX, midY), trade, 10);
	assert.strictEqual(career.ended, Game.CAREER_OPEN, 'a missed landing does not end the practice');
	assert.strictEqual(career.at, home, 'the hull is back on its home planet');
	assert.strictEqual(career.flying, false, 'and landed, not coasting');
	assert.strictEqual(career.stranded, false);
	/* the practice ration (2026-12-11): half a tank, so a dive is for fuel */
	assert.strictEqual(career.ship.fuelKg, Game.practiceFuelKg(career.ship.tank),
		'refuelled to the practice ration');
	assert.strictEqual(career.ship.fuelCollector, true, 'collector still fitted');
	assert.strictEqual(sim.landedBody, home, 'the sim is landed on the home world');

	/* a star contact does not end it either */
	const star = home === 1 ? 2 : 1;
	market.star[star] = 1;
	career.flying = true;
	Game.careerEndFlight(career, endedFlight(Sim.END_IMPACT, star, midX, midY), trade, 20);
	assert.strictEqual(career.ended, Game.CAREER_OPEN, 'a star contact does not end the practice');
	assert.strictEqual(career.at, home, 'the hull came home from the star');
	assert.strictEqual(career.ship.condition, 1, 'the hull is sound');
	assert.strictEqual(career.ship.fuelKg, Game.practiceFuelKg(career.ship.tank),
		'the hull is refuelled to the practice ration');
	market.star[star] = 0;

	/* the startup: one company, a random field, the stock hull */
	const fresh = setup(43);
	Game.startFreeFly(fresh.career, fresh.sim, 43, fresh.trade, fresh.galaxy);
	assert.strictEqual(fresh.galaxy.actors.length, 1, 'the practice has one company');
	assert.strictEqual(fresh.galaxy.mapSeats, null, 'the practice seats nobody');
	assert.strictEqual(fresh.career.hq >= 0, true, 'the practice has a home');
	/* it opens in space (0.8.23): coasting clear of every core, with the
	 * fuel-gas collector of §5 already fitted */
	assert.strictEqual(fresh.career.at, -1, 'opened in space');
	assert.strictEqual(fresh.career.flying, true, 'coasting');
	assert.strictEqual(fresh.sim.status, Sim.STATUS_FLYING);
	assert.strictEqual(fresh.career.ship.fuelCollector, true, 'FC-1 fitted');
	assert.ok(Game.practiceClearance(trade.world, fresh.career.planetMask,
		fresh.sim.cargo.x, fresh.sim.cargo.y) > 100, 'opened clear of every world');
	assert.strictEqual(fresh.career.capitalPlanet, -1, 'no Capital in a practice');
	assert.strictEqual(fresh.career.arfPlanet, -1, 'no A.R.F. in a practice');
	assert.strictEqual(fresh.career.ship.hold, Tech.HOLDS[0]);
	assert.strictEqual(fresh.career.ship.engine, Tech.ENGINES[1]);
	assert.strictEqual(fresh.career.ship.tank, Tech.TANKS[2], 'the practice tank holds a scoop anchor');
	assert.strictEqual(fresh.career.ship.obs, Tech.OBS[0]);
	assert.strictEqual(fresh.career.ship.fuelKg, Game.practiceFuelKg(fresh.career.ship.tank),
		'half a tank: the scoop is the first lesson');
	assert.ok(fresh.career.ship.fuelKg < fresh.career.ship.tank.fuelCap, 'never a full one');
	assert.strictEqual(fresh.career.ship.condition, 1);
	assert.strictEqual(fresh.career.tasks.every(t => t.kind === Game.TASK_NONE), true);
	assert.strictEqual(Game.checkEnded(fresh.career), Game.CAREER_OPEN, 'the practice never ends');
	/* the home is a plain seeded pick, not a fair-start seat */
	const other = setup(43);
	Game.startFreeFly(other.career, other.sim, 43, other.trade, other.galaxy);
	assert.strictEqual(other.career.hq, fresh.career.hq, 'the home is seeded, not searched');
} finally {
	Game.setFreeFly(false);
	Game.setSpecialPlanets(true);
}
assert.strictEqual(Game.freeFlyOn(), false);
assert.strictEqual(Game.politicsOn(), true);
assert(Game.launchWear(normal.career, 60) > 0, 'normal law restored');
console.log('free-fly career law foundations pass');
