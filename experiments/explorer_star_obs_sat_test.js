/*
 * Lone-star contact, `OBS-dt-1` continuous observation and the `SAT-1` scout
 * (`0.8.21` §6–§7, phase 5):
 *   - a flagship that touches a star burns up: `CAREER_STAR_BURN`, condition 0,
 *     no landing, no pad claim, no salvage; a fleet ship is written off and the
 *     company flies on; a closed company keeps no scout aloft
 *   - `OBS-dt` pays `OBS_DT_SHARE · strength · V` per game second inside a
 *     world's report ellipse, drains the stamp, and stays off (entry pay) with
 *     the rule off: the seeded anchors are 8.11 cr per 100 s on a neglected
 *     world (2 × EMC-1 + one wear-cycle repair), 1.18 cr on a clean one and
 *     0.63 cr for a 3 s fly-by
 *   - the trace (`estimateProfit`) prices the same dwell steps the live loop
 *     pays, step for step
 *   - `SAT-1` is bought and launched in one act from a rail under the ship,
 *     spends that rail's charge and a mass-priced fee, reveals fog along its
 *     path and loses itself on any flight end without ever claiming a pad
 *
 * Run: node experiments/explorer_star_obs_sat_test.js
 */
'use strict';

const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..');
const OrbitWorld = require(path.join(root, 'orbit_world.js'));
const OrbitTech = require(path.join(root, 'orbit_tech.js'));
const Sim = require(path.join(root, 'orbit_sim.js'));
const GravitySim = require(path.join(root, 'gravity_sim.js'));
const GravityGame = require(path.join(root, 'gravity_game.js'));
const GravityBot = require(path.join(root, 'gravity_bot.js'));

const PLANETS = OrbitWorld.PLANETS;
const DT = GravitySim.DT;
const RATE = 1;
const near = (actual, expected, tol, note) => assert.ok(Math.abs(actual - expected) <= tol,
	`${note}: ${actual} != ${expected} ±${tol}`);
const count = (flags) => {
	let n = 0;
	for (let p = 0; p < PLANETS; p++) n += flags[p] ? 1 : 0;
	return n;
};

/* the headless world the career benches use: one periodic trade sim and its
 * gravity twin, the shared market, the galaxy and a bot with no rivals */
function makeWorld(seed) {
	const trade = new Sim(seed);
	trade.advanceTo(420);
	const sim = new GravitySim(OrbitWorld.WORLD_W, OrbitWorld.WORLD_H);
	sim.setPlanets(PLANETS, trade.planetX, trade.planetY, trade.planetR,
		trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
	const strength = new Float64Array(GravitySim.MAX_BODIES).fill(1);
	sim.setField(PLANETS, trade.planetR, strength, function (t, outX, outY, planetCount) {
		for (let i = 0; i < planetCount; i++) { outX[i] = trade.planetX[i]; outY[i] = trade.planetY[i]; }
	}, true);
	sim.fieldT = trade.t;
	sim.fieldRate = RATE;
	sim.stepLimit = GravityGame.CAP_STEPS;
	const ledger = GravityGame.createLedger();
	const career = GravityGame.createCareer(ledger);
	const market = GravityGame.createMarket();
	const galaxy = GravityGame.createGalaxy();
	GravityGame.resetGalaxy(galaxy, seed);
	GravityGame.startCareer(career, sim, seed, trade, null, galaxy);
	GravityGame.resetMarket(market);
	career.market = market;
	const bot = new GravityBot(OrbitWorld.WORLD_W, OrbitWorld.WORLD_H);
	bot.attachWorld(trade);
	bot.reset(seed, GravityGame.RULE_CAREER, GravityGame.BOT_OFF);
	return { seed, trade, sim, career, ledger, market, galaxy, bot };
}

/* a lone star on the map, off the company's own ground: the market flags the
 * hazard, the ship burned there and the star has no rail to launch from */
function makeStar(w, planet) {
	w.market.star[planet] = 1;
	w.market.empty[planet] = 0;
	w.market.nonTrade[planet] = 1;
	w.career.pads[planet].catapult = null;
	return planet;
}

function fogField(w) {
	return {
		count: PLANETS, planetX: w.trade.planetX, planetY: w.trade.planetY,
		mask: new Uint8Array(PLANETS).fill(1), periodic: true,
		width: OrbitWorld.WORLD_W, height: OrbitWorld.WORLD_H
	};
}

/* ── 1. a star contact burns the flagship up ─────────────────────────── */

{
	const w = makeWorld(42);
	const career = w.career;
	const star = makeStar(w, (career.hq + 3) % PLANETS);
	const purse = career.ledger.purse;
	const padsBefore = career.pads.map(pad => pad.catapult && pad.catapult.id).join();
	assert.strictEqual(GravityGame.starWorld(career, star), true, 'the market flags a lone star');
	career.satellite = { sim: w.sim };   /* a scout aloft must not outlive the crew */
	assert.strictEqual(GravityGame.careerEndedTag(career), '', 'an open company has no verdict');
	w.sim.status = GravitySim.STATUS_ENDED;
	w.sim.endReason = GravitySim.END_IMPACT;
	w.sim.endBody = star;
	assert.strictEqual(GravityGame.careerEndFlight(career, w.sim, w.trade, 100),
		GravityGame.CAREER_STAR_BURN, 'the flight ends the career');
	assert.strictEqual(career.ended, GravityGame.CAREER_STAR_BURN);
	assert.strictEqual(GravityGame.careerEndedTag(career), 'burned up', 'HUD and replay verdict');
	assert.strictEqual(career.burnBody, star, 'the HUD names the star that took the ship');
	assert.strictEqual(career.at, -1, 'there is no landing to place the ship on');
	assert.strictEqual(career.flying, false);
	assert.strictEqual(career.stranded, true, 'a burned-up ship can never launch again');
	assert.strictEqual(career.ship.condition, 0, 'nothing survived');
	assert.strictEqual(career.satellite, null, 'a closed company keeps no scout aloft');
	assert.strictEqual(career.ledger.purse, purse, 'no entry, no fee, no salvage');
	assert.strictEqual(GravityGame.claimOwner(w.galaxy, star), GravityGame.OWNER_STAR,
		'a star is no owner\'s ground: it claims nothing and takes everything');
	assert.strictEqual(GravityGame.padOwner(career, star), GravityGame.OWNER_STAR);
	assert.strictEqual(GravityGame.launchFee(career, star), Infinity, 'no rail, no fee');
	assert.strictEqual(career.pads.map(pad => pad.catapult && pad.catapult.id).join(), padsBefore,
		'no pad changed hands');
	/* the copy is single-sourced: the other endings keep their words */
	const other = makeWorld(42);
	assert.strictEqual(GravityGame.careerEndedTag(other.career), '');
	other.career.ended = GravityGame.CAREER_BROKE;
	assert.strictEqual(GravityGame.careerEndedTag(other.career), 'broke');
	other.career.ended = GravityGame.CAREER_COMPLETE;
	assert.strictEqual(GravityGame.careerEndedTag(other.career), 'complete');
}

/* ── 2. a fleet ship is written off, the company flies on ────────────── */

{
	const w = makeWorld(42);
	const career = w.career;
	const star = makeStar(w, (career.hq + 5) % PLANETS);
	career.ledger.purse = 60;
	const f = GravityGame.buyFleetShip(career, w.trade, w.sim, 40);
	assert.ok(f, 'a fleet ship is bought');
	w.bot.attachFleet(career, w.trade);
	const atBefore = career.at;
	const fleetBefore = career.fleet.length;
	f.sim.status = GravitySim.STATUS_ENDED;
	f.sim.endReason = GravitySim.END_IMPACT;
	f.sim.endBody = star;
	const saved = GravityGame.saveCareerContext(career, career.contextBase);
	GravityGame.loadCareerContext(career, f);
	w.bot.careerFleetLand(f, w.trade, 50);
	GravityGame.storeCareerContext(career, f);
	GravityGame.restoreCareerContext(career, saved);
	assert.strictEqual(fleetBefore, 1);
	assert.strictEqual(career.fleet.length, 0, 'the record leaves the fleet');
	assert.strictEqual(career.ended, GravityGame.CAREER_OPEN, 'a lost ship is not a lost company');
	assert.strictEqual(career.at, atBefore, 'the flagship keeps its own planet');
	assert.strictEqual(career.flying, false);
	assert.ok(f.log.some(line => /burned up in a star/.test(line)), 'the loss is traced');
}

/* ── 3. OBS-dt continuous observation ───────────────────────────────── */

/* an inhabited, reporting, non-quiet world to loiter on */
function dwellPlanet(w) {
	const market = w.market;
	w.ledger.reports = w.career.ship.obs.fitted && w.career.ship.condition > 0;
	for (let p = 0; p < PLANETS; p++) {
		if (market.capitalPlanet === p || market.arfPlanet === p) continue;
		if (market.empty[p] || market.star[p] || market.quiet[p]) continue;
		if (GravityGame.visitReports(w.ledger, market, p)) return p;
	}
	throw new Error('no reporting world on seed ' + w.seed);
}

/* park the ship on the world's centre (inside its report ellipse) and run the
 * live harvest law for `steps`; `age` is how many game seconds the world's
 * stamp is behind the clock, i.e. how neglected it is */
function loiter(w, planet, steps, age) {
	const start = 1000;
	const market = w.market;
	const sim = w.sim;
	market.lastVisitStep[planet] = start - Math.round((age || 0) / DT);
	sim.setLaunchNetwork(w.career.pads, w.career.ship);
	w.ledger.inside.fill(0);
	w.ledger.fresh.fill(0);
	let paid = 0;
	for (let i = 0; i < steps; i++) {
		sim.cargo.x = sim.planetX[planet];
		sim.cargo.y = sim.planetY[planet];
		paid += GravityGame.stepHarvest(w.ledger, market, sim, start + i);
	}
	return paid;
}

{
	const w = makeWorld(42);
	const planet = dwellPlanet(w);
	assert.strictEqual(GravityGame.obsDtRule(), false, 'OBS-dt is off unless the rule is on');

	/* the rule off keeps the entry law: a step inside pays the lump sum once */
	w.market.lastVisitStep[planet] = 1000 - Math.round(300 / DT);
	const entryPay = GravityGame.planetProfit(w.market, planet, 1000);
	assert.ok(entryPay > 0, 'a neglected world carries a visit fee');
	near(loiter(w, planet, 2, 300), entryPay, 1e-9, 'the entry law pays once, on entry');

	GravityGame.setObsDtRule(true);
	assert.strictEqual(loiter(w, planet, 1, 0), 0, 'an entry pays nothing under OBS-dt');
	/* the seeded anchors (drafts/observation-device-OBS-dt-1-careerAdv.md) */
	near(loiter(w, planet, Math.round(100 / DT), 0), 1.18, 0.05,
		'a clean world pays 1.18 cr per 100 s of loiter');
	near(loiter(w, planet, Math.round(100 / DT), 2400), 8.11, 0.1,
		'a neglected world pays 8.11 cr per 100 s = 2 × EMC-1 + one wear repair');
	near(loiter(w, planet, Math.round(3 / DT), 2400), 0.63, 0.03,
		'a 3 s fly-by pays 0.63 cr');
	/* the device's printed rate is what the pill shows and the law pays */
	w.market.lastVisitStep[planet] = 1000 - Math.round(2400 / DT);
	near(GravityGame.dwellRate(w.market, planet, 1000, w.career.ship), 0.22, 0.01,
		'a saturated world reports 0.22 cr/s on OBS-1');
	assert.strictEqual(GravityGame.dwellRate(w.market, planet, 1000,
		{ obs: OrbitTech.OBS[0], condition: 1 }), 0, 'no fitted device, no rate');
	assert.strictEqual(GravityGame.dwellRate(w.market, planet, 1000,
		{ obs: OrbitTech.OBS[1], condition: 0 }), 0, 'a dead ship reports nothing');
	/* the drain walks the stamp: watching a world lowers what the next visit pays */
	const stamp = w.market.lastVisitStep[planet];
	loiter(w, planet, Math.round(10 / DT), 2400);
	assert.ok(w.market.lastVisitStep[planet] > stamp,
		'the income is drained from the world\'s accrued value');
	/* a quiet world never reports, paid or printed */
	w.market.quiet[planet] = 1;
	assert.strictEqual(loiter(w, planet, 10, 2400), 0, 'a quiet world pays nothing');
	assert.strictEqual(GravityGame.dwellRate(w.market, planet, 1000, w.career.ship), 0);
	w.market.quiet[planet] = 0;
	/* a dead device reports nothing (the entry law would, the dwell law cannot) */
	w.ledger.reports = false;
	assert.strictEqual(loiter(w, planet, 10, 2400), 0, 'a worn-out device earns nothing');
	w.ledger.reports = true;
	GravityGame.setObsDtRule(false);
}

/* ── 4. the trace prices the live dwell steps exactly ───────────────── */

{
	const w = makeWorld(42);
	GravityGame.setObsDtRule(true);
	const planet = dwellPlanet(w);
	const base = 4000;             /* the step the flight launched on */
	const entry = 5;               /* the row's own flight step: inside from here */
	const dwell = 90;              /* 0.75 game s inside */
	w.market.lastVisitStep[planet] = base + entry - Math.round(200 / DT);
	w.sim.setLaunchNetwork(w.career.pads, w.career.ship);

	/* the trace first: one entry row with a dwell trail, priced off the stamps */
	w.sim.predLogPlanet = Int32Array.from([planet]);
	w.sim.predLogStep = Int32Array.from([entry]);
	w.sim.predLogDwell = Int32Array.from([dwell]);
	w.sim.predLogCount = 1;
	const est = GravityGame.estimateProfit(w.market, base, w.sim, w.ledger, undefined, undefined);

	/* then the live law: the entry step pays nothing, the stay pays the rest */
	w.ledger.inside.fill(0);
	w.ledger.fresh.fill(0);
	w.sim.cargo.x = w.sim.planetX[planet];
	w.sim.cargo.y = w.sim.planetY[planet];
	let live = 0;
	let first = 0;
	for (let s = 0; s <= dwell; s++) {
		const pay = GravityGame.stepHarvest(w.ledger, w.market, w.sim, base + entry + s);
		if (s === 0) first = pay;
		else live += pay;
	}
	assert.strictEqual(first, 0, 'entering the ellipse pays nothing under OBS-dt');
	assert.ok(live > 0, 'the stay pays');
	near(est, live, 1e-9, 'the trace pays exactly the steps the live loop pays');
	GravityGame.setObsDtRule(false);
}

/* ── 5. the SAT-1 scout ─────────────────────────────────────────────── */

{
	const w = makeWorld(42);
	const career = w.career;
	const planet = career.at;
	const field = fogField(w);
	assert.ok(GravityGame.padAt(career, planet).catapult, 'the company starts on its own rail');
	assert.strictEqual(GravityGame.satelliteRefusal(career), '', 'a landed ship on a rail may launch');

	const angle = 0.4;
	const speed = 60;
	const fee = GravityGame.launchFee(career, planet, speed, OrbitTech.SATELLITE.mass);
	const charge = GravityGame.padAt(career, planet).chargeKwh;
	const purse = career.ledger.purse;
	const owner = GravityGame.claimOwner(w.galaxy, planet);
	const mass = career.ship.mass;
	const condition = career.ship.condition;
	const record = GravityGame.launchSatellite(career, w.trade, w.sim, angle, speed, 100);
	assert.ok(record, 'the scout launches');
	near(career.ledger.purse, purse - OrbitTech.SATELLITE.cost - fee, 1e-9,
		'the price is the scout plus a fee priced for its own mass');
	assert.strictEqual(career.at, planet, 'the flagship stays where it was');
	assert.strictEqual(career.flying, false, 'a scout is no flagship flight');
	assert.strictEqual(career.ship.mass, mass, 'the company ship is unchanged');
	assert.strictEqual(career.ship.condition, condition);
	assert.strictEqual(career.satellite, record, 'one scout is remembered');
	assert.ok(GravityGame.padAt(career, planet).chargeKwh < charge + 1e-9, 'the rail spent charge');
	assert.strictEqual(GravityGame.claimOwner(w.galaxy, planet), owner, 'the scout claims no pad');
	assert.strictEqual(GravityGame.satelliteRefusal(career),
		'the scout from the last launch is still flying');
	assert.strictEqual(GravityGame.launchSatellite(career, w.trade, w.sim, angle, speed, 101), null,
		'one scout at a time');

	/* it flies on the world clock and clears the fog along its whole path */
	const revealedBefore = count(career.revealed);
	const ended = [];
	let step = 101;
	while (career.satellite && step < 4000) {
		GravityGame.stepSatellites(w.galaxy, step, field, ended);
		step++;
	}
	assert.strictEqual(career.satellite, null, 'any flight end consumes the scout');
	assert.strictEqual(ended.length, 1, 'the end is reported once');
	assert.ok(ended[0].sim.status !== GravitySim.STATUS_FLYING);
	assert.strictEqual(ended[0].from, planet, 'the record remembers its rail');
	assert.strictEqual(career.at, planet, 'the scout never lands the company');
	assert.strictEqual(career.flying, false);
	assert.strictEqual(career.ended, GravityGame.CAREER_OPEN, 'the company is untouched');
	assert.ok(count(career.revealed) > revealedBefore, 'the scout opens the map it flew over');

	/* a star consumes it silently: no landing, no company end, no pad claim */
	const star = makeStar(w, (career.hq + 7) % PLANETS);
	assert.strictEqual(GravityGame.satelliteRefusal(career), '', 'the next scout may launch');
	const second = GravityGame.launchSatellite(career, w.trade, w.sim, angle, -speed, 200);
	assert.ok(second, 'a second scout launches');
	second.sim.status = GravitySim.STATUS_ENDED;
	second.sim.endReason = GravitySim.END_IMPACT;
	second.sim.endBody = star;
	ended.length = 0;
	GravityGame.stepSatellites(w.galaxy, 300, field, ended);
	assert.strictEqual(career.revealed[star], 1, 'its impact zone opens the hazard it died on');
	assert.strictEqual(career.satellite, null, 'the star consumed the scout');
	assert.strictEqual(ended.length, 1);
	assert.strictEqual(ended[0].endBody, star);
	assert.strictEqual(career.ended, GravityGame.CAREER_OPEN, 'the company survives a lost scout');
	assert.strictEqual(career.burnBody, -1, 'only the crewed ship ends a career');
}

/* ── 6. page: a vessel born while parked flies the true world ─────────── */

/* a parked human ship predicts on the fog field (cargoSim is swapped into the
 * revealed mask); a scout or a bought fleet ship copies the sim it is born
 * from, so the page must hand it the true world — a scout that cannot feel a
 * hidden star finds nothing and dies in nothing */
{
	const { loadPage } = require('./dom_stub.js');
	const page = loadPage({ search: '?mode=careerAdv&seed=42&au=0' });
	const ctx = page.context;
	const career = ctx.GravityScene.game.career;
	const trueCount = ctx.eval('planetCount');
	assert.strictEqual(ctx.eval('fogPredSim === cargoSim'), true, 'the parked ship carries the fog preview');
	assert.ok(ctx.eval('cargoSim.planetCount') < trueCount, 'the preview hides undiscovered bodies');
	const trueMask = ctx.eval('planetMask');
	const trueStrength = ctx.eval('cargoSim._fogSaved.strength');
	ctx.eval('game.career.ledger.purse = 100; game.career.fleetUnlocked = true');
	const G = ctx.GravityGame;
	assert.strictEqual(ctx.GravityScene.careerAct({ act: 'launchSat',
		angle: G.angleUnits(0.4), speed: G.speedUnits(60) }), true, 'the page launches a scout');
	const scout = career.satellite;
	assert.ok(scout, 'a scout is aloft');
	assert.strictEqual(scout.sim.planetMask, trueMask, 'the scout flies the true play mask');
	assert.strictEqual(scout.sim.strength, trueStrength, 'the scout feels every body, revealed or not');
	assert.strictEqual(scout.sim.planetCount, trueCount);
	assert.strictEqual(ctx.eval('fogPredSim === cargoSim'), true, 'the parked ship keeps its preview');
	assert.ok(ctx.eval('cargoSim.planetCount') < trueCount, 'the preview still hides the rest');
	assert.strictEqual(ctx.GravityScene.careerAct({ act: 'buyShip' }), true, 'the page buys a fleet ship');
	assert.strictEqual(career.fleet.length, 1);
	assert.strictEqual(career.fleet[0].sim.planetMask, trueMask, 'a fleet ship flies the true play mask');
	assert.strictEqual(career.fleet[0].sim.strength, trueStrength);
	assert.strictEqual(ctx.eval('fogPredSim === cargoSim'), true);

	/* the HUD verdict of a burned-up flagship names the star, not a rescue:
	 * a company with no ship left is never 'lost in space · evacuate' */
	const star = Array.from(ctx.eval('game.market.star')).findIndex((v, p) => v === 1 && ctx.eval('planetMask')[p]);
	assert.ok(star >= 0, 'the roster put a star on seed 42');
	career.at = -1;
	career.flying = false;
	career.stranded = true;
	career.burnBody = star;
	career.ended = G.CAREER_STAR_BURN;
	assert.match(ctx.eval('careerOverText()'), /^burned up in .+ · career over$/, 'the HUD verdict');
	assert.strictEqual(G.canEvacuate(career), false, 'nothing is left to evacuate');
}

console.log('EXPLORER STAR / OBS-DT / SCOUT TEST OK');
