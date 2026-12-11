/*
 * 0.7.47 WS5 — space start and capital start (headless).
 *
 * A career may open with no HQ: every company spawns in flight near the world
 * centre (space) or landed on the Capital (capital). This test pins the
 * spawn state, the grants and purses, the Capital's free rail, the universal
 * no-HQ evacuation rule, the weakened composition gate, and the bot's
 * full-parity space opening (it lands from rest and the run continues).
 * The universe is the 16-world career default whose tail is derived into
 * empty worlds before the settle: the Capital, a seat-search HQ and the
 * bot's landing must all avoid them (0.7.44).
 *
 * Run: node experiments/career_space_start_test.js (SEEDS=1,8)
 */
'use strict';

const assert = require('assert');
const OrbitWorld = require('../orbit_world.js');
const OrbitSim = require('../orbit_sim.js');
const GravitySim = require('../gravity_sim.js');
const GravityGame = require('../gravity_game.js');
const GravityBot = require('../gravity_bot.js');

const P = OrbitWorld.PLANETS;
const START_COUNT = 16;
const SEEDS = String(process.env.SEEDS || '1,8').split(',').map(Number);

/* one armed trade world + market, shared by the modes of a seed; the empty
 * worlds are derived before the settle, as the page does, so every start in
 * this fixture sees the real 16-world universe (0.7.44) */
function makeWorld(seed) {
	const mask = new Uint8Array(P);
	mask.fill(1, 0, START_COUNT);
	const trade = new OrbitSim(seed);
	const market = GravityGame.createMarket();
	GravityGame.applyMarketUniverse(market, mask, START_COUNT);
	GravityGame.applyMarketSpecials(market, trade.world);
	GravityGame.deriveEmptyWorlds(market, mask, START_COUNT, trade.world);
	trade.setEmptyMask(market.empty, market.heavy);
	trade.advanceTo(420);
	const sim = new GravitySim(OrbitWorld.WORLD_W, OrbitWorld.WORLD_H);
	sim.setPlanets(P, trade.planetX, trade.planetY, trade.planetR,
		trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
	sim.setScales(1, 1);
	const strength = new Float64Array(GravitySim.MAX_BODIES).fill(1);
	sim.setField(OrbitWorld.CLASSIC_PLANETS, trade.planetR, strength, (t, outX, outY, n) => {
		for (let i = 0; i < n; i++) { outX[i] = trade.planetX[i]; outY[i] = trade.planetY[i]; }
	}, true);
	sim.fieldT = trade.t;
	sim.fieldRate = 1;
	sim.setPlanetMask(mask);
	const galaxy = GravityGame.createGalaxy();
	GravityGame.resetGalaxy(galaxy, seed);
	GravityGame.bindRun(market, galaxy, trade.world);
	return { seed, mask, trade, sim, galaxy, market };
}

/* start one company in the given mode and return it with its sim */
function startOne(world, mode, index = 0) {
	const career = GravityGame.createCareer(GravityGame.createLedger());
	GravityGame.setCareerUniverse(career, world.mask, START_COUNT);
	world.sim.attachCareer(career);
	GravityGame.startCareer(career, world.sim, world.seed, world.trade, null,
		world.galaxy, undefined, mode);
	return career;
}

for (const seed of SEEDS) {
	const world = makeWorld(seed);

	/* --- spawn state, grants and purses ----------------------------------- */
	const space = startOne(world, GravityGame.START_SPACE);
	assert.strictEqual(space.hq, -1, 'seed ' + seed + ': space start has no HQ');
	assert.strictEqual(space.at, -1, 'seed ' + seed + ': space start is in flight');
	assert.strictEqual(space.flying, true, 'seed ' + seed + ': space start is flying');
	assert.ok(space.ship.engine, 'seed ' + seed + ': space start grants an engine');
	assert.strictEqual(space.ship.engine.id, 'IMP-1',
		'seed ' + seed + ': space start grants the IMP-1 engine');
	assert.strictEqual(space.ship.tank.fuelCap, GravityGame.SPACE_START_FUEL_KG,
		'seed ' + seed + ': space start grants the full tank');
	assert.strictEqual(space.ship.fuelKg, GravityGame.SPACE_START_FUEL_KG,
		'seed ' + seed + ': space start fuels the tank');
	assert.ok(Math.abs(space.ledger.purse - (6 + GravityGame.SPACE_START_BONUS)) < 1e-9,
		'seed ' + seed + ': space start purse is grant + 15');

	const capital = startOne(world, GravityGame.START_CAPITAL);
	assert.strictEqual(capital.hq, -1, 'seed ' + seed + ': capital start has no HQ');
	assert.strictEqual(capital.at, capital.capitalPlanet,
		'seed ' + seed + ': capital start is landed on the Capital');
	assert.strictEqual(capital.flying, false, 'seed ' + seed + ': capital start is landed');
	assert.strictEqual(capital.ship.engine, null,
		'seed ' + seed + ': capital start grants no engine');
	assert.ok(Math.abs(capital.ledger.purse - (6 + GravityGame.CAPITAL_START_BONUS)) < 1e-9,
		'seed ' + seed + ': capital start purse is grant + 10');

	const planet = startOne(world, GravityGame.START_PLANET);
	assert.ok(planet.hq >= 0, 'seed ' + seed + ': planet start has an HQ');
	assert.strictEqual(planet.at, planet.hq, 'seed ' + seed + ': planet start is on its HQ');
	assert.strictEqual(planet.ship.engine, null,
		'seed ' + seed + ': planet start grants no engine');

	/* --- the empty worlds of the default universe (0.7.44) -------------- */
	assert.strictEqual(GravityGame.emptyCountFor(START_COUNT), 3,
		'seed ' + seed + ': a 16-world career derives three empty worlds');
	const emptyList = [];
	for (let p = 0; p < START_COUNT; p++) if (world.market.empty[p] === 1) emptyList.push(p);
	assert.strictEqual(emptyList.length, 3, 'seed ' + seed + ': three empty worlds in play');
	assert.ok(!emptyList.includes(capital.capitalPlanet),
		'seed ' + seed + ': the Capital is never empty');
	assert.ok(!emptyList.includes(capital.arfPlanet),
		'seed ' + seed + ': A.R.F. is never empty');
	assert.ok(!GravityGame.emptyWorld(capital, capital.at),
		'seed ' + seed + ': the capital start is not on an empty world');
	assert.ok(!GravityGame.emptyWorld(planet, planet.hq),
		'seed ' + seed + ': the seat-search HQ is not on an empty world');

	/* --- the universal no-HQ evacuation rule (decision 6) ----------------- */
	assert.strictEqual(GravityGame.evacTarget(space), space.capitalPlanet,
		'seed ' + seed + ': a space company evacuates to the Capital');
	assert.strictEqual(GravityGame.evacTarget(capital), capital.capitalPlanet,
		'seed ' + seed + ': a capital company evacuates to the Capital');
	assert.strictEqual(GravityGame.evacTarget(planet), planet.hq,
		'seed ' + seed + ': a planet company evacuates to its HQ');
	/* already at the target: no point ordering a tow */
	assert.strictEqual(GravityGame.canEvacuate(capital), false,
		'seed ' + seed + ': a company on the Capital cannot evacuate to it');

	/* --- space spawn is deterministic per seed + index -------------------- */
	const a = GravityGame.spaceSpawnAt(world.trade.world, world.mask, seed, 0);
	const b = GravityGame.spaceSpawnAt(world.trade.world, world.mask, seed, 0);
	const c = GravityGame.spaceSpawnAt(world.trade.world, world.mask, seed, 1);
	assert.deepStrictEqual(a, b, 'seed ' + seed + ': space spawn is deterministic');
	assert.notDeepStrictEqual(a, c, 'seed ' + seed + ': space spawn differs per company');

	/* --- the Capital's free imperial rail is a launch option ------------- */
	/* the Capital's pad is the free imperial rail, so a capital start can
	 * launch from where it stands without building a catapult */
	const capPad = GravityGame.padAt(capital, capital.capitalPlanet);
	assert.ok(capPad, 'seed ' + seed + ': the Capital has a pad');
	assert.notStrictEqual(capPad, GravityGame.COMMERCIAL_PAD,
		'seed ' + seed + ': the Capital pad is not the commercial rail');

	/* --- weakened composition gate (WS2) ---------------------------------- */
	/* a no-HQ start seats nothing, so the minimal-planet rule is weakened:
	 * the composition only needs the light sites and the heavy EMC planets */
	const compSpace = GravityGame.startComposition(world.trade.world, world.mask,
		START_COUNT, 3, world.sim, GravityGame.START_SPACE,
		world.market.empty, world.market.heavy);
	const compPlanet = GravityGame.startComposition(world.trade.world, world.mask,
		START_COUNT, 3, world.sim, GravityGame.START_PLANET,
		world.market.empty, world.market.heavy);
	assert.strictEqual(compSpace.empty, 3,
		'seed ' + seed + ': the composition counts the empty worlds');
	assert.strictEqual(compSpace.settled, START_COUNT - 3,
		'seed ' + seed + ': the rest of the universe is settled');
	assert.ok(compSpace.minimal <= compPlanet.minimal,
		'seed ' + seed + ': a no-HQ start needs fewer planets than a planet start');
	assert.ok(compSpace.light >= 3, 'seed ' + seed + ': the space composition counts light sites');
	/* The heavy classes still gate the weakened start. Under the 0.7.47
	 * review's corrected probes (EMC-3 positive = margin, full-power-only
	 * exits never class) seeds 1 and 8 carry an EMC-2-margin world but no
	 * EMC-3-margin world, so each fails the gate on 'emc3'. */
	assert.ok(compSpace.heavyEmc2 >= 1,
		'seed ' + seed + ': the space composition counts the EMC-2 heavy class');
	assert.ok(compSpace.missing.includes('emc3'),
		'seed ' + seed + ': the EMC-3 heavy class still gates the space start');

	/* --- the bot's full-parity space opening ------------------------------ */
	/* the space flight opens like any career flight; the bot fans the granted
	 * kit from the spawn state, picks the best landing, and the run continues */
	const bot = new GravityBot(OrbitWorld.WORLD_W, OrbitWorld.WORLD_H);
	bot.reset(seed, GravityGame.RULE_CAREER, GravityGame.BOT_NORMAL,
		GravityGame.PLAYER_BOT, [GravityGame.PLAYER_BOT], 1);
	bot.attachWorld(world.trade);
	bot.setScales(1, 1);
	bot.setPlanetMask(world.mask, START_COUNT);
	const botCareer = startOne(world, GravityGame.START_SPACE);
	world.sim.attachCareer(botCareer);
	bot.attachCareerPlayer(botCareer, world.sim);
	assert.strictEqual(botCareer.flying, true, 'seed ' + seed + ': bot space start is flying');

	let landed = false;
	let steps = 0;
	for (let i = 0; i < 20000; i++) {
		bot.tickCareerPlayerFlight(0, world.market);
		const wasFlying = world.sim.status === GravitySim.STATUS_FLYING;
		const flying = world.sim.status === GravitySim.STATUS_FLYING;
		const moves = flying && world.sim.liveSteps < world.sim.stepLimit;
		GravityGame.careerAdvance(botCareer, 1, moves);
		if (wasFlying) world.sim.stepOne();
		if (!flying && botCareer.flying) {
			GravityGame.careerEndFlight(botCareer, world.sim, world.trade, 0);
		}
		steps += 1;
		if (!botCareer.flying) break;
	}
	assert.strictEqual(botCareer.flying, false,
		'seed ' + seed + ': the bot space flight ends within the cap');
	assert.ok(botCareer.at >= 0, 'seed ' + seed + ': the bot lands from the space start');
	assert.ok(!GravityGame.emptyWorld(botCareer, botCareer.at),
		'seed ' + seed + ': the bot lands on a settled world, not an empty one');
	assert.strictEqual(world.sim.endReason, GravitySim.END_IMPACT,
		'seed ' + seed + ': the bot space landing is an impact, not a loss');
	assert.ok(steps <= world.sim.stepLimit, 'seed ' + seed + ': the space flight respects the cap');
	/* after landing the normal career logic runs: the bot can build its first pad */
	assert.strictEqual(botCareer.ended, GravityGame.CAREER_OPEN,
		'seed ' + seed + ': the bot career is still open after the space landing');
}

/* --- the practice's space opening (0.8.23) ------------------------------
 * The free-fly practice opens in space too, but at rest-turned-coast and with
 * out the space start's gifts: its own spawn keeps clear of every world, and
 * its return is another coast rather than a landing. The space start itself
 * must be untouched by that, which the checks above already pin. */
for (const seed of SEEDS) {
	const world = makeWorld(seed);
	GravityGame.setFreeFly(true);
	GravityGame.setSpecialPlanets(false);
	const career = GravityGame.createCareer(GravityGame.createLedger());
	GravityGame.startFreeFly(career, world.sim, seed, world.trade, world.galaxy);
	assert.strictEqual(career.at, -1, 'seed ' + seed + ': the practice opened in space');
	assert.strictEqual(career.flying, true, 'seed ' + seed + ': coasting');
	assert.strictEqual(world.sim.status, GravitySim.STATUS_FLYING);
	assert.strictEqual(career.ship.fuelCollector, true, 'seed ' + seed + ': FC-1 fitted');
	/* clear of every in-play core, by a wide margin (the run's mask, not the
	 * trade world's own 48-wide count: the practice only ever flies 16) */
	const clear = GravityGame.practiceClearance(world.trade.world, world.mask,
		world.sim.cargo.x, world.sim.cargo.y);
	/* the field sets the ceiling — a crowded seed has no huge pocket — so the
	 * ask is a real margin around the cores (every core is < 12 px), and the
	 * coast below is the proof that the margin is enough */
	assert.ok(clear > 60, 'seed ' + seed + ': opened clear (' + Math.round(clear) + ' px)');
	/* the page opens a practice paused, so the opening is read before it is
	 * flown: the flight only has to survive the first seconds of a coast — the
	 * player aims from there, and a lost flight is another coast anyway */
	let steps = 0;
	while (world.sim.status === GravitySim.STATUS_FLYING && steps < 3 / GravitySim.DT) {
		world.sim.stepOne();
		steps += 1;
	}
	assert.strictEqual(world.sim.status, GravitySim.STATUS_FLYING,
		'seed ' + seed + ': the opening coast holds the first 3 s');
	assert.strictEqual(career.sim, world.sim, 'seed ' + seed + ': the coast is on the run’s own sim');
	/* the space start's gifts stay off: no SPACE_START_BONUS, and the stock
	 * IMP-2 stays fitted (the space start swaps in IMP-1 and pays the bonus) */
	assert.ok(career.ledger.purse >= 0 && career.ledger.purse < GravityGame.SPACE_START_BONUS,
		'seed ' + seed + ': no space-start bonus in a practice');
	assert.strictEqual(career.ship.engine.id, 'IMP-2', 'seed ' + seed + ': the stock engine');
	GravityGame.setFreeFly(false);
	GravityGame.setSpecialPlanets(true);
}

console.log('CAREER SPACE START OK · ' + (SEEDS.length * 48) + ' checks');
