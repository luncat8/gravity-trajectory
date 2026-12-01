/*
 * Observation strength (0.8.8 slice F): the OBS ladder and its research
 * curve, the build-after-research rule, and the ship's OBS reach scaling
 * every visit, entry and report area of the sim that flies it; bots buy the
 * stock OBS-2 when it pays back.
 * Run: node experiments/obs_strength_test.js
 */
'use strict';

const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..');
const World = require(path.join(root, 'orbit_world.js'));
const Game = require(path.join(root, 'gravity_game.js'));
const Sim = require(path.join(root, 'orbit_sim.js'));
const GravitySim = require(path.join(root, 'gravity_sim.js'));
const Tech = require(path.join(root, 'orbit_tech.js'));
const Science = require(path.join(root, 'orbit_science.js'));

const PLANETS = World.PLANETS;
const UNIVERSE = 26;

function setup(seed) {
	const trade = new Sim(seed);
	const market = Game.createMarket();
	const mask = new Uint8Array(PLANETS);
	mask.fill(1, 0, UNIVERSE);
	Game.resetMarket(market);
	Game.applyMarketUniverse(market, mask, UNIVERSE);
	Game.applyMarketSpecials(market, trade.world);
	const galaxy = Game.createGalaxy();
	Game.resetGalaxy(galaxy, seed);
	Game.bindRun(market, galaxy, trade.world);
	const sim = new GravitySim(World.WORLD_W, World.WORLD_H);
	sim.setPlanets(PLANETS, trade.planetX, trade.planetY, trade.planetR,
		trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin, null);
	const career = Game.createCareer(Game.createLedger());
	Game.setCareerUniverse(career, mask, UNIVERSE);
	Game.startCareer(career, sim, seed, trade, null, galaxy);
	sim.attachCareer(career);
	return { trade, market, sim, career };
}

let checks = 0;
function check(name, fn) { fn(); checks += 1; console.log('ok - ' + name); }

const near = (a, b) => Math.abs(a - b) < 1e-9;

check('the ladder and the curve: research 4 / 12 / 36, build 6 / 18 / 54', () => {
	const [obs0, obs1, obs2] = Tech.OBS;
	assert.deepStrictEqual([obs0.strength, obs1.strength, obs2.strength], [0, 1, 2]);
	assert.ok(obs1.mass === obs2.mass && obs1.mass === 0.4, 'every fitted device weighs the same');
	assert.strictEqual(obs1.buildCost, 0.05, 'the starter keeps its token price');
	assert.strictEqual(obs2.buildCost, 18, 'OBS-2 is sold on the curve');
	assert.ok(near(Science.curveFee('obs', 1.5), 4) && near(Science.curveFee('obs', 2), 12) &&
		near(Science.curveFee('obs', 2.5), 36), 'research fees');
	assert.deepStrictEqual([1.5, 2, 2.5].map(s => Science.buildCostOf('obs', [s])), [6, 18, 54]);
	assert.strictEqual(Science.curveFee('obs', 1), Infinity, 'OBS-1 is not an invention');
	assert.strictEqual(Science.curveFee('obs', 2.55), Infinity, 'nothing past the cap');
	const r = Tech.obsRecord('R1', 1.5);
	assert.ok(r.fitted && r.mass === 0.4 && r.buildCost === 6 && r.tier === 1.5, 'a researched record');
});

check('research sells the design: the first refit pays the build price, flight is unchanged', () => {
	const w = setup(42);
	const c = w.career;
	c.ledger.purse = 20;
	const mass = c.ship.mass;
	assert.strictEqual(Game.researchCost(c, 'obs', [1.5]), 4);
	assert.ok(Game.researchPoint(c, 'obs', [1.5], 'R1'), 'research');
	assert.ok(near(c.ledger.purse, 16), 'fee 4: ' + c.ledger.purse);
	const proto = Game.prototypeById(c, 'obs', 'R1');
	assert.ok(proto && !c.owned.R1, 'the design is not a part yet');
	assert.ok(Game.installPart(c, 'obs', proto), 'fit');
	assert.ok(near(c.ledger.purse, 10) && c.owned.R1, 'build 6: ' + c.ledger.purse);
	assert.strictEqual(c.ship.mass, mass, 'same mass, same flight');
	assert.ok(Game.installPart(c, 'obs', Tech.OBS[1]) && Game.installPart(c, 'obs', proto) &&
		near(c.ledger.purse, 10), 'owned afterwards: swapping is free');
});

check('OBS-2 is a stock refit: no research, 18', () => {
	const w = setup(42);
	const c = w.career;
	c.ledger.purse = 18;
	assert.strictEqual(Game.partRefusal(c, 'obs', Tech.OBS[2]), '');
	assert.ok(Game.installPart(c, 'obs', Tech.OBS[2]));
	assert.ok(near(c.ledger.purse, 0) && Tech.obsReach(c.ship) === 2);
});

check('hull science (0.7.3): 1 per % above what the company has, up to +100 %', () => {
	const w = setup(42);
	const c = w.career;
	c.ledger.purse = 150;
	const research = c.research;
	const fleetShip = { condition: 0.5, hold: c.ship.hold, engine: null, tank: c.ship.tank, obs: Tech.OBS[2] };
	c.fleet.push({ ship: fleetShip });
	assert.strictEqual(Game.researchCost(c, Game.HULL_FAMILY, [10]), 10);
	assert.ok(Game.researchPoint(c, Game.HULL_FAMILY, [10], 'R1'), 'research +10 %');
	assert.ok(near(c.ledger.purse, 140) && near(c.hullScience, 0.1), 'fee 10: ' + c.ledger.purse);
	assert.strictEqual(c.research, research, 'no knowledge-hull point');
	assert.ok(near(fleetShip.condition * 80, 35), 'a fleet ship keeps its level 35 in the shared pool');
	assert.ok(near(Game.shipStrength(c), 110), 'pool ' + Game.shipStrength(c));
	assert.ok(near(c.ship.condition * 110, 100), 'the level stays 100: the new room is empty');
	assert.strictEqual(Game.researchCost(c, Game.HULL_FAMILY, [10]), Infinity, 'already had');
	assert.strictEqual(Game.researchCost(c, Game.HULL_FAMILY, [25]), 15, 'only the step is paid');
	assert.strictEqual(Game.researchCost(c, Game.HULL_FAMILY, [101]), Infinity, 'cap');
	assert.ok(!Game.researchPoint(c, Game.HULL_FAMILY, [5], 'R2'), 'no step back');
});

/* a point on the planet's major axis at `u` port orbits */
function onAxis(trade, p, u) {
	const major = trade.orbitRX[p] >= trade.orbitRY[p];
	const r = (major ? trade.orbitRX[p] : trade.orbitRY[p]) * u;
	const c = trade.orbitTiltCos[p], s = trade.orbitTiltSin[p];
	return major ? { x: trade.planetX[p] + r * c, y: trade.planetY[p] + r * s }
		: { x: trade.planetX[p] - r * s, y: trade.planetY[p] + r * c };
}

/* does the sim count `p` visited at the point? (markSystemsAt, nothing else) */
function visits(sim, p, at) {
	const mask = new Uint8Array(PLANETS);
	sim.markSystemsAt(at.x, at.y, mask);
	return mask[p] === 1;
}

check('the ship reach scales every system area of its sim, OBS-0 visits like OBS-1', () => {
	const w = setup(42);
	const c = w.career, sim = w.sim, p = 3;
	const far = onAxis(w.trade, p, 1.6);
	c.ship.obs = Tech.OBS[1];
	assert.ok(!visits(sim, p, far) && sim.obsReach === 1, 'OBS-1 stops at the port orbit');
	c.ship.obs = Tech.OBS[2];
	assert.ok(visits(sim, p, far) && sim.obsReach === 2, 'OBS-2 reaches 1.6 orbits');
	assert.ok(!visits(sim, p, onAxis(w.trade, p, 2.1)), 'but not past 2');
	c.ship.obs = Tech.OBS[0];
	assert.ok(!visits(sim, p, far) && sim.obsReach === 1, 'no device: the OBS-1 area');
	assert.ok(visits(sim, p, onAxis(w.trade, p, 0.9)), 'inside the port orbit');
});

check('entries follow the reach (stepInsideAt), and the cut table multiplies it', () => {
	const w = setup(42);
	const c = w.career, sim = w.sim, p = 3;
	const scale2 = new Float64Array(PLANETS).fill(1);
	sim.setPlanets(PLANETS, w.trade.planetX, w.trade.planetY, w.trade.planetR,
		w.trade.orbitRX, w.trade.orbitRY, w.trade.orbitTiltCos, w.trade.orbitTiltSin, scale2);
	const inside = new Uint8Array(PLANETS), entered = new Int32Array(PLANETS);
	const at = onAxis(w.trade, p, 1.2);
	c.ship.obs = Tech.OBS[2];
	let n = sim.stepInsideAt(at.x, at.y, inside, entered);
	assert.ok(inside[p] === 1 && Array.from(entered.subarray(0, n)).includes(p), 'entered at 1.2 orbits');
	scale2[p] = 0.5 * 0.5;
	inside.fill(0);
	n = sim.stepInsideAt(at.x, at.y, inside, entered);
	assert.strictEqual(inside[p], 0, 'a 0.5 cut leaves OBS-2 one port orbit');
	const inner = onAxis(w.trade, p, 0.95);
	sim.stepInsideAt(inner.x, inner.y, inside, entered);
	assert.strictEqual(inside[p], 1, 'still inside one orbit');
});

check('periodic index and bounds widen with the reach', () => {
	const trade = new Sim(42);
	const sim = new GravitySim(World.WORLD_W, World.WORLD_H);
	sim.setPeriodic(true);
	sim.setPlanets(PLANETS, trade.planetX, trade.planetY, trade.planetR,
		trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin, null);
	const p = 5, far = onAxis(trade, p, 1.8);
	assert.ok(!visits(sim, p, far));
	sim.setObsReach(2);
	assert.ok(visits(sim, p, far), 'the rebuilt index finds the wider ellipse');
	const box = sim.planetMaxX - sim.planetMinX;
	sim.setObsReach(1);
	assert.ok(sim.planetMaxX - sim.planetMinX < box, 'bounds shrink back');
});

/* a headless bot company on a static field, like the career benches */
function botWorld(seed) {
	const GravityBot = require(path.join(root, 'gravity_bot.js'));
	const trade = new Sim(seed);
	trade.advanceTo(420);
	const sim = new GravitySim(World.WORLD_W, World.WORLD_H);
	sim.setPlanets(PLANETS, trade.planetX, trade.planetY, trade.planetR,
		trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
	const strength = new Float64Array(GravitySim.MAX_BODIES).fill(1);
	sim.setField(PLANETS, trade.planetR, strength, (t, outX, outY, count) => {
		outX.set(trade.planetX.subarray(0, count));
		outY.set(trade.planetY.subarray(0, count));
	}, true);
	sim.fieldT = trade.t;
	sim.fieldRate = 1;
	const mask = new Uint8Array(PLANETS);
	mask.fill(1, 0, UNIVERSE);
	const market = Game.createMarket();
	Game.resetMarket(market);
	Game.applyMarketUniverse(market, mask, UNIVERSE);
	Game.applyMarketSpecials(market, trade.world);
	const galaxy = Game.createGalaxy();
	Game.resetGalaxy(galaxy, seed);
	Game.bindRun(market, galaxy, trade.world);
	const bot = new GravityBot(World.WORLD_W, World.WORLD_H);
	bot.attachWorld(trade);
	bot.reset(seed, Game.RULE_CAREER, Game.BOT_OFF);
	const career = Game.createCareer(Game.createLedger());
	Game.setCareerUniverse(career, mask, UNIVERSE);
	Game.startCareer(career, sim, seed, trade, null, galaxy);
	return { sim, career, market, bot };
}

check('bots buy the stock OBS-2 when the wider reach pays it back', () => {
	const w = botWorld(42);
	const { bot, career, sim } = w;
	career.ledger.purse = 60;
	assert.ok(bot.careerPlan(career, sim, w.market, 0, false), 'a first plan books a shot');
	const record = bot.careerPadRecord(career);
	assert.ok(record && record.reach === 1, 'the pad record is an OBS-1 trace');
	/* the gain: the same aim flown by the ship's own sim refitted to OBS-2,
	 * against the booked log, both at the live market */
	const speed = Game.speedOf(record.speedU);
	const until = Game.forecastReportUntil(career, career.ship.condition, speed, 0);
	const obs1 = career.ship.obs;
	career.ship.obs = Tech.OBS[2];
	sim.predictFast(record.origin, Game.angleOf(record.angleU), speed, Game.CAP_SECONDS);
	const wide = Game.estimateProfit(w.market, 0, sim, career.ledger, until);
	career.ship.obs = obs1;
	const booked = Game.estimateProfitLog(w.market, 0, record.logPlanet, record.logStep,
		record.logCount, career.ledger, until, undefined, record.logDwell);
	const gain = bot.careerObsGain(career, sim, record, 2, 0);
	assert.ok(near(gain, wide - booked), 'gain ' + gain + ' vs ' + (wide - booked));
	assert.strictEqual(bot.probe.obsReach, 1, 'the probe returns to the fitted reach');
	assert.ok(bot.careerShotCycle(career, career.at, record) > 0, 'a launch cycle');
	/* the rule: gain per cycle over the 2400 s horizon against the price */
	const horizon = 2400;
	bot.careerObsGain = () => 1;
	bot.careerShotCycle = () => horizon / 18 * 1.01;
	assert.strictEqual(bot.careerObsShop(career, sim, 0), false, 'just short of payback: keep OBS-1');
	assert.ok(career.ship.obs.id === 'OBS-1' && career.ledger.purse === 60, 'nothing spent');
	bot.careerShotCycle = () => horizon / 18 * 0.99;
	/* one cent short of price + reserve (the reserve is the cheapest commercial shot) */
	career.ledger.purse = 18 + require(path.join(root, 'gravity_bot.js')).CAREER_PURSE_RESERVE - 0.01;
	assert.strictEqual(bot.careerObsShop(career, sim, 0), false, 'the purse keeps its reserve');
	career.ledger.purse = 60;
	assert.strictEqual(bot.careerObsShop(career, sim, 0), true, 'pays back: buy');
	assert.ok(career.ship.obs.id === 'OBS-2' && near(career.ledger.purse, 42), 'stock price 18');
	assert.strictEqual(bot.careerObsShop(career, sim, 0), false, 'never twice');
	assert.ok(bot.careerPlan(career, sim, w.market, 0, false) && bot.probe.obsReach === 2,
		'the next plan flies the new reach');
	/* the status line counts only the rows this ship can fly */
	const own = career.launchBook.entries.filter(e => e.origin === career.at && e.reach === 2).length;
	assert.ok(own < career.launchBook.entries.filter(e => e.origin === career.at).length, 'both reaches booked');
	bot.actorAt = () => ({ career, sim, waitTries: 0, idleTries: 0, turret: null });
	bot.actorStateShort = () => 'idle';
	assert.ok(bot.actorStatus(1, 0).includes('book ' + own + ' from here'), bot.actorStatus(1, 0));
	/* a ship without a device chose that (a bribe stop); the bot leaves it */
	career.ship.obs = Tech.OBS[0];
	assert.strictEqual(bot.careerObsShop(career, sim, 0), false, 'OBS-0 stays');
});

check('the page: shop row, obs lab curve, build-after research, the drawn area', () => {
	const { loadPage, mapSearch } = require('./dom_stub.js');
	const env = loadPage({ search: mapSearch(42), clipboard: false });
	env.runFrames(2, 16.0);
	const ui = env.elements;
	const vm = require('vm');
	const run = expr => vm.runInContext(expr, env.context);
	const career = env.context.GravityScene.career;
	const act = data => env.fireElement(ui.get('careerBox'), 'click', { target: { dataset: data } });
	career.ledger.purse = 40;
	env.context.refreshCareerPanel();
	assert.ok(ui.get('careerShop').innerHTML.includes('buy OBS-2 · 18.00'), 'the stock OBS-2 is on sale');
	act({ act: 'sciFamily', family: 'obs' });
	const lab = ui.get('careerScience').innerHTML;
	assert.ok(lab.includes('curve · fee') && lab.includes('research · 4.00') &&
		lab.includes('then build 6.00'), 'the obs lab shows the curve: ' + lab.slice(0, 300));
	act({ act: 'sciAccept', kind: 'obs' });
	assert.ok(Math.abs(career.ledger.purse - 36) < 1e-9, 'researched for 4: ' + career.ledger.purse);
	const label = career.prototypes.obs[0].id;
	assert.ok(ui.get('careerShop').innerHTML.includes('buy ' + label + ' · 6.00'), 'the design is bought at a refit');
	assert.ok(ui.get('careerShop').innerHTML.includes(' · hull 100 → 70'), 'OBS-2 previews its strength cost');
	act({ act: 'part', kind: 'obs', tier: '2' });
	assert.strictEqual(career.ship.obs.id, 'OBS-2', 'refit OBS-2');
	assert.ok(ui.get('careerPad').innerHTML.includes('condition 100 % · hull 70 / 70'), 'the repair row shows the pool');
	act({ act: 'sciFamily', family: 'hull' });
	assert.ok(ui.get('careerScience').innerHTML.includes('hull +10 % · ship strength 70 → 80 · fee 10.00'),
		'the hull lab: ' + ui.get('careerScience').innerHTML.slice(0, 600));
	act({ act: 'sciAccept', kind: 'hull' });
	assert.ok(Math.abs(career.hullScience - 0.1) < 1e-9, 'hull science bought');
	assert.ok(ui.get('careerPad').innerHTML.includes(' · repair 0.25 · hull 70 / 80'),
		'the research adds empty room a repair fills: ' + ui.get('careerPad').innerHTML.match(/condition[^<]*/));
	assert.ok(ui.get('careerScience').innerHTML.includes('already researched'), 'the same target is spent');
	/* the interference view draws every area at the flown ship's reach */
	const radii = run('weatherView = WEATHER_INTERFERENCE; globalThis.__r = []; globalThis.__e = ctx.ellipse; ' +
		'ctx.ellipse = function (x, y, rx, ry) { __r.push(rx); }; drawSystemVisits(0); ' +
		'ctx.ellipse = __e; weatherView = WEATHER_OFF; ' +
		'const out = []; for (let i = 0; i < PLANETS; i++) if (planetMask[i]) ' +
		'out.push([tradeSim.orbitRX[i] * Math.sqrt(tradeSim.reportScale2[i]), i]); [__r, out]');
	const want = radii[1].map(v => v[0] * 2);
	assert.ok(want.every(rx => radii[0].some(r => Math.abs(r - rx) < 1e-9)), 'areas drawn at ×2');
	assert.strictEqual(run('activeSim().obsReach'), 2, 'the flown sim follows the refit');
});

console.log('OBS STRENGTH OK · ' + checks + ' checks');
