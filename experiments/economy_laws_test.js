/*
 * The two economy settings (`0.8.22` free-fly practice): credit mode allows
 * prices to go on the tab, and every planet rolls its own commercial rail
 * from the seed. Both are game-wide flags, off by default and on by default only in the
 * free-fly practice preset, so every claim below also checks the flag is off
 * again at the end.
 */
'use strict';

const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..');
const World = require(path.join(root, 'orbit_world.js'));
const Tech = require(path.join(root, 'orbit_tech.js'));
const Game = require(path.join(root, 'gravity_game.js'));
const Sim = require(path.join(root, 'orbit_sim.js'));
const GravitySim = require(path.join(root, 'gravity_sim.js'));

const PLANETS = World.PLANETS;
const UNIVERSE = 13;
const mask = new Uint8Array(PLANETS);
mask.fill(1, 0, UNIVERSE);

function setup(seed) {
	const trade = new Sim(seed);
	trade.advanceTo(420);
	const strength = new Float64Array(PLANETS);
	for (let p = 0; p < UNIVERSE; p++) strength[p] = Game.planetGravity(seed, p);
	const sim = new GravitySim(World.WORLD_W, World.WORLD_H);
	sim.setPlanets(PLANETS, trade.planetX, trade.planetY, trade.planetR,
		trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
	sim.setPlanetMask(mask);
	sim.setField(PLANETS, trade.planetR, strength, (t, outX, outY, count) => {
		for (let i = 0; i < count; i++) {
			outX[i] = trade.planetX[i];
			outY[i] = trade.planetY[i];
		}
	}, true);
	sim.setScales(1, 1);
	const market = Game.createMarket();
	Game.resetMarket(market);
	Game.applyMarketUniverse(market, mask, UNIVERSE);
	Game.applyMarketSpecials(market, trade.world);
	const galaxy = Game.createGalaxy();
	Game.resetGalaxy(galaxy, seed);
	Game.bindRun(market, galaxy, trade.world);
	const career = Game.createCareer(Game.createLedger());
	Game.setCareerUniverse(career, mask, UNIVERSE);
	Game.startCareer(career, sim, seed, trade, null, galaxy);
	return { career, sim, galaxy };
}

function withRails(seed, fn) {
	Game.setRandomCommercial(true);
	try {
		return fn(setup(seed));
	} finally {
		Game.setRandomCommercial(false);
	}
}

/* --- 1. credit mode ------------------------------------------------------- */

function ids(reasons) { return reasons.map(reason => reason.id); }

{
	const w = setup(43);
	const { career, sim } = w;
	/* a planet the company does not own: the shot rents the commercial rail */
	let planet = 0;
	while (planet === career.at || planet === career.capitalPlanet ||
		career.pads[planet].catapult !== null) planet++;
	career.at = planet;
	sim.canLaunchFrom = () => true;
	sim.speedLimit = () => 100;
	career.ship.condition = 1;
	career.ledger.purse = -5;

	assert.strictEqual(Game.negativeBalanceLaunchOn(), false, 'the credit rule starts off');
	assert.deepStrictEqual(ids(Game.launchReasons(career, sim, planet, 60, false)), ['fee'],
		'off · a negative purse blocks the launch with the fee');
	const fee = Game.launchFee(career, planet, 60);
	assert.ok(fee > 0, 'the launch has a commercial fee to pay');
	assert.strictEqual(Game.launchBlock(career, sim, planet, 60, false),
		'fee ' + fee.toFixed(2) + ' > purse -5.00', 'off · the block spells the debt');

	Game.setNegativeBalanceLaunch(true);
	assert.strictEqual(Game.negativeBalanceLaunchOn(), true, 'the credit rule is on');
	assert.deepStrictEqual(ids(Game.launchReasons(career, sim, planet, 60, false)), [],
		'on · the same company may launch from debt');
	assert.strictEqual(Game.launchBlock(career, sim, planet, 60, false), '',
		'on · the launch block is empty');
	assert.strictEqual(Game.railBlock(career, sim, planet, 60), '',
		'on · the rail line agrees with the launch list');

	/* the rule is one gate with no special cases: a worn hull's repair is a
	 * purchase like any other, so a red purse that may launch also repairs */
	career.ship.condition = 0;
	assert.deepStrictEqual(ids(Game.launchReasons(career, sim, planet, 60, false)), ['worn'],
		'on · a wrecked hull still needs the repair (a state, not a purchase)');
	career.ship.condition = 0.5;
	assert.deepStrictEqual(ids(Game.launchReasons(career, sim, planet, 60, true)), [],
		'on · repair & launch flies on credit, no repair-price exception');
	career.ledger.purse = -50;
	assert.deepStrictEqual(ids(Game.launchReasons(career, sim, planet, 60, true)), [],
		'on · even deep in the red');
	assert.strictEqual(Game.canPay(career, 1e9), true,
		'on · any purchase can be put on credit');
	assert.strictEqual(Game.evacuationCost(career), Game.CAREER.evacFee,
		'on · debt does not reduce a paid evacuation to a partial fare');
	assert.strictEqual(Game.auctionAvailablePurse(career), 1e9,
		'on · auction bids are not limited to the cash balance');
	career.recoverySteps = -1;
	assert.strictEqual(Game.checkEnded(career), Game.CAREER_OPEN,
		'on · debt alone does not put the company into recovery');
	assert.strictEqual(career.recoverySteps, -1,
		'on · debt does not start an insolvency countdown');

	career.ledger.purse = 4;
	assert.deepStrictEqual(ids(Game.launchReasons(career, sim, planet, 60, true)), [],
		'on · a purse that covers the repair may launch');

	/* the cap gate is a law of the rail, not of the purse: it still refuses */
	career.ledger.purse = -5;
	assert.deepStrictEqual(ids(Game.launchReasons(career, sim, planet, 140, false)), ['cap'],
		'on · a shot above the pad cap is still refused');

	/* the rule is "a negative balance does not block a purchase": with it on a
	 * red purse builds and upgrades, the price going on the tab */
	career.ship.condition = 1;
	career.ledger.purse = -5;
	const pad = career.pads[career.hq];
	const built = Game.buildGear(career, career.hq, Tech.KIND_CATAPULT,
		Tech.CATAPULTS.filter(c => c.tier > (pad.catapult ? pad.catapult.tier : 0))[0]);
	assert.strictEqual(built, true, 'on · a red purse may still build');
	assert.ok(career.ledger.purse < -5, 'and the price goes on the tab');

	Game.setNegativeBalanceLaunch(false);
	assert.strictEqual(Game.negativeBalanceLaunchOn(), false, 'the credit rule starts off again');
	career.ledger.purse = -5;
	const offBuilt = Game.buildGear(career, career.hq, Tech.KIND_CATAPULT,
		Tech.CATAPULTS.filter(c => c.tier > (career.pads[career.hq].catapult
			? career.pads[career.hq].catapult.tier : 0))[0]);
	assert.strictEqual(offBuilt, false, 'off · a red purse blocks the same build');
	career.ledger.purse = 0;
}

/* --- 2. random commercial rails ------------------------------------------ */

{
	/* off: the whole galaxy keeps the one neutral EMC-1 everywhere */
	const w = setup(7);
	assert.strictEqual(Game.randomCommercialOn(), false, 'the rail roll starts off');
	for (let p = 0; p < w.galaxy.commercialPads.length; p++) {
		assert.strictEqual(w.galaxy.commercialPads[p], null,
			'off · P' + p + ' keeps the stock commercial pad');
	}
	assert.strictEqual(Game.padAt(w.career, w.career.capitalPlanet), Game.CAPITAL_PAD,
		'off · the Capital keeps its imperial rail');
	/* the stock minimum is one formula, not a frozen number: the base share of
	 * the EMC-1 build plus the shot energy at the EMC-1 rate */
	assert.ok(Math.abs(Game.commercialMinFee() -
		(Game.COMMERCIAL_BASE + Game.COMMERCIAL_KWH * Tech.launchEnergy(Tech.SHIP_DRY_MASS,
			Game.COMMERCIAL_PAD.catapult, GravitySim.SPEED_MIN))) < 1e-9,
		'off · the stock commercial minimum is unchanged');
}

withRails(7, ({ career, galaxy }) => {
	const pads = galaxy.commercialPads;
	let best = 0;
	const tiers = [0, 0, 0, 0];
	for (let p = 0; p < pads.length; p++) {
		const pad = pads[p];
		assert.ok(pad, 'on · P' + p + ' rolls a commercial rail');
		assert.ok(pad.commTier >= 1 && pad.commTier <= Game.COMMERCIAL_TOP,
			'on · P' + p + ' rolls a stock rung');
		tiers[pad.commTier] += 1;
		assert.strictEqual(pad.catapult, Tech.CATAPULTS[pad.commTier - 1],
			'on · P' + p + ' carries the matching platform');
		assert.strictEqual(pad.panel, Tech.PANELS[pad.commTier - 1],
			'on · P' + p + ' carries the matching panel');
		assert.strictEqual(pad.battery, Tech.BATTERIES[pad.commTier - 1],
			'on · P' + p + ' carries the matching battery');
		assert.strictEqual(pad.chargeKwh, pad.battery.capacity,
			'on · P' + p + ' is kept fully charged');
		/* the rent never reaches the build price of the rail it rents */
		const cap = Game.COMMERCIAL_RENT_CAP * pad.catapult.buildCost;
		assert.ok(Game.commercialPrice(pad.commTier, pad.battery.capacity) <= cap + 1e-9,
			'on · P' + p + ' rents below ' + Game.COMMERCIAL_RENT_CAP + ' of its build price');
		if (pad.commTier > best) best = pad.commTier;
	}
	assert.strictEqual(tiers[0], 0, 'on · every planet rolls at least the starter rung');
	assert.ok(tiers[1] > 0 && tiers[2] > 0, 'on · seed 7 rolls more than one rung');
	assert.ok(best > 1, 'on · seed 7 carries a stronger-than-starter rail');

	/* the rail reaches the fee, the lift and the rail text */
	const planet = pads.findIndex(pad => pad.commTier === 2);
	const pad = pads[planet];
	const fee = Game.commercialFee(career, planet, GravitySim.SPEED_MIN);
	assert.ok(Math.abs(fee - Game.commercialPrice(2, Tech.launchEnergy(career.ship.mass,
		pad.catapult, GravitySim.SPEED_MIN))) < 1e-9,
		'on · the commercial fee reads the rung price');
	assert.ok(fee > Game.commercialMinFee(),
		'on · a stronger rail rents dearer than the starter one');
	assert.ok(Math.abs(Game.padLift(career, planet) - Tech.speedLimit(pad.battery.capacity,
		career.ship.mass, pad.catapult, career.forceScale)) < 1e-9,
		'on · the rail lift follows the rolled battery');
	assert.ok(Game.railOwnerText(career, planet).indexOf('commercial EMC-2') === 0,
		'on · the rail line names the rolled rung: ' + Game.railOwnerText(career, planet));

	/* the exit price never exceeds the fare the commercial rail can charge */
	assert.ok(Game.exitCostAt(career, planet, career.ship.mass) <=
		Game.commercialFee(career, planet, GravitySim.SPEED_MIN) + 1e-9 ||
		Game.exitCostAt(career, planet, career.ship.mass) === 0,
		'on · a rolled rail is still a way off the planet');

	/* the same seed and the same rail settings rebuild the same rails: the
	 * rails are a pure draw of (seed, planet), never stored state */
	const before = pads.map(pad => pad.commTier);
	const records = pads.slice();
	Game.resetGalaxy(galaxy, galaxy.seed);
	for (let p = 0; p < pads.length; p++) {
		assert.notStrictEqual(galaxy.commercialPads[p], records[p],
			'on · P' + p + ' is re-derived, not the same record');
		assert.strictEqual(galaxy.commercialPads[p].commTier, before[p],
			'on · P' + p + ' re-derives the same rung');
	}
});

{
	/* a different seed rolls a different set of rails (both seeded together,
	 * since the rails are drawn from the flag at reset time) */
	Game.setRandomCommercial(true);
	try {
		const a = setup(7);
		const b = setup(11);
		let differ = 0;
		for (let p = 0; p < a.galaxy.commercialPads.length; p++) {
			if (a.galaxy.commercialPads[p].commTier !== b.galaxy.commercialPads[p].commTier) differ += 1;
		}
		assert.ok(differ > 10, 'another seed rolls another rail set · ' + differ + ' planets differ');
	} finally {
		Game.setRandomCommercial(false);
	}
}

/* --- 3. the link carries both settings, career rules only ---------------- */

{
	const base = { seed: 9, rate: 1, rule: 'career', bot: 'off', player: 'user', cheat: null,
		gravityScale: 1, forceScale: 1, spaceWearScale: 1, padScale: 1, rotScale: 1,
		payScale: 1, harvestTick: false, giftAll: 0, giftBot: 0, giftHuman: 0,
		auction: false, fog: false, atmos: false, obsDt: false, shots: [], visited: 0, steps: 0 };
	const off = Game.encodeLink(Object.assign({}, base, { negativeBalance: false, randomCommercial: false }));
	assert.ok(off.indexOf('nb=') < 0 && off.indexOf('rc=') < 0,
		'link · off settings stay out of the link');
	const on = Game.encodeLink(Object.assign({}, base, { negativeBalance: true, randomCommercial: true }));
	assert.ok(on.indexOf('nb=1') >= 0 && on.indexOf('rc=1') >= 0,
		'link · on settings ride the link');

	const decoded = Game.decodeLink('#' + on);
	assert.strictEqual(decoded.negativeBalance, true, 'link · nb decodes');
	assert.strictEqual(decoded.randomCommercial, true, 'link · rc decodes');
	const decodedOff = Game.decodeLink('#' + off);
	assert.strictEqual(decodedOff.negativeBalance, false, 'link · nb defaults off');
	assert.strictEqual(decodedOff.randomCommercial, false, 'link · rc defaults off');

	/* neither is a law of a non-career rule: a lab link cannot claim them */
	const lab = Game.encodeLink(Object.assign({}, base, { rule: 'tour', negativeBalance: true,
		randomCommercial: true }));
	assert.ok(lab.indexOf('nb=') < 0 && lab.indexOf('rc=') < 0,
		'link · a non-career rule never carries the economic laws');
	assert.strictEqual(Game.decodeLink('#game=1&seed=9&rate=1&rule=tour&nb=1'), null,
		'link · a tour link that carries nb is refused');
}

assert.strictEqual(Game.negativeBalanceLaunchOn(), false, 'the credit rule ends off');
assert.strictEqual(Game.randomCommercialOn(), false, 'the rail roll ends off');

console.log('ECONOMY LAWS OK · credit launch, rolled rails, link round-trip');
