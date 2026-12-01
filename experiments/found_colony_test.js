/* Focused founding, kit capacity, empty-world sim/snapshot, GUI and bot invariants (0.7.44). */
'use strict';
const assert = require('assert');
const vm = require('vm');
const World = require('../orbit_world.js');
const Tech = require('../orbit_tech.js');
const Sim = require('../orbit_sim.js');
const PlanetGravity = require('../planet_gravity.js');
const SavedMap = require('../saved_map.js');
const Game = require('../gravity_game.js');
const GravitySim = require('../gravity_sim.js');
const { loadPage, mapSearch } = require('./dom_stub.js');

/* 1. Kit capacity, hold lock, no-rail pad, and seedColony rollback */
{
	const market = Game.createMarket();
	const career = Game.createCareer(Game.createLedger(100));
	career.market = market;
	career.hq = career.at = 0;
	career.ship.hold = Tech.HOLDS[2];
	const target = 15;
	market.empty[target] = market.heavy[target] = 1;
	career.ship.cargoTons = 13;
	assert.ok(Game.kitRefusal(career));
	career.ship.cargoTons = 0;
	career.contract = 0;
	assert.ok(Game.kitRefusal(career));
	career.contract = -1;
	const dryMass = Tech.shipMass(career.ship, 0);
	assert.ok(Game.buyColonyKit(career));
	assert.strictEqual(career.ship.mass, dryMass + Tech.COLONY_KIT.mass);
	assert.ok(Game.partRefusal(career, Tech.KIND_HOLD, Tech.HOLDS[1]));
	assert.strictEqual(Game.foundColony(career, { seedColony() { return {}; } }), false);
	assert.strictEqual(career.ship.colonyKit, true);
	career.at = target;
	Game.setCommercial(career, target);
	assert.strictEqual(Game.padOwner(career, target), Game.OWNER_EMPTY);
	assert.strictEqual(Game.claimOwner(career, target), Game.OWNER_EMPTY);
	assert.strictEqual(Game.padAt(career, target).catapult, null);
	assert.strictEqual(Game.planetProfit(market, target, 100), 0);
	assert.strictEqual(Game.foundColony(career, { seedColony() { return null; } }), false);
	assert.strictEqual(career.ship.colonyKit, true);
	market.permanentCorruption = true;
	assert.ok(Game.foundColony(career, { seedColony(p) { assert.strictEqual(p, target); return {}; } }, 250));
	assert.strictEqual(career.ship.colonyKit, false);
	assert.strictEqual(career.ship.mass, dryMass);
	assert.strictEqual(market.empty[target], 0);
	assert.strictEqual(market.heavy[target], 1);
	assert.strictEqual(market.lastVisitStep[target], 250);
	assert.strictEqual(market.reportStep[target], 250);
	assert.strictEqual(market.reportPrev[target], 250);
	assert.ok(market.corruptionFloor[target] > 0, 'permanent corruption seeds tradition floor on founding');
	assert.strictEqual(Game.padOwner(career, target), Game.OWNER_COMMERCIAL);
	assert.ok(Game.padAt(career, target).catapult);
	assert.strictEqual(Game.foundColony(career, { seedColony() { return {}; } }, 260), false);
}

/* 2. Empty-world counts across 8..48, specials skip, and designed-field bypass */
{
	for (const [n, want] of [[8, 1], [16, 3], [26, 4], [48, 8]]) {
		const mask = new Uint8Array(World.PLANETS);
		mask.fill(1, 0, n);
		const opening = Game.createMarket();
		const world = new Sim(7).world;
		assert.strictEqual(Game.deriveEmptyWorlds(opening, mask, n, world), want);
		assert.strictEqual(opening.empty.reduce((a, b) => a + b, 0), want);
		assert.strictEqual(opening.empty[world.capitalPlanet], 0);
		assert.strictEqual(opening.empty[world.arfPlanet], 0);
		assert.strictEqual(opening.politicsSeed, 7);
	}
	const mask48 = new Uint8Array(World.PLANETS);
	mask48.fill(1, 0, World.CLASSIC_PLANETS);
	const m48 = Game.createMarket();
	Game.deriveEmptyWorlds(m48, mask48, 48, new Sim(3).world);
	assert.ok(m48.empty.subarray(26, 48).reduce((a, b) => a + b, 0) > 0,
		'48-world universe derives empty heavy worlds beyond index 25');

	PlanetGravity.arm([1, 1, 1, 1, 1, 1, 1, 1], 99);
	try {
		const mask8 = new Uint8Array(World.PLANETS);
		mask8.fill(1, 0, 8);
		const designed = Game.createMarket();
		assert.strictEqual(Game.deriveEmptyWorlds(designed, mask8, 8, { seed: 99, capitalPlanet: 1, arfPlanet: 2 }), 0);
		assert.strictEqual(designed.heavy.reduce((a, b) => a + b, 0), 0);
	} finally {
		PlanetGravity.disarm();
	}
}

/* The colony band preserves medium-to-heavy variety over many seeds. */
{
	const bins = [0, 0, 0];
	const heavyPerMap = [0, 0, 0, 0];
	for (let seed = 1; seed <= 1000; seed++) {
		let heavy = 0;
		for (let p = 13; p < 16; p++) {
			const g = PlanetGravity.emptyGravity(seed, p);
			assert.ok(g >= 1.5 && g <= 5);
			assert.strictEqual(g, PlanetGravity.emptyGravity(seed, p));
			assert.ok(Math.abs(g * 20 - Math.round(g * 20)) < 1e-9);
			bins[g < 2 ? 0 : g < 3.5 ? 1 : 2]++;
			if (g >= 2) heavy++;
		}
		heavyPerMap[heavy]++;
	}
	assert.ok(bins[0] > 300 && bins[0] < 550, 'moderate worlds remain a minority');
	assert.ok(bins[1] > 1100 && bins[1] < 1500, 'mid-heavy wells are common');
	assert.ok(bins[2] > 1100 && bins[2] < 1500, 'deep wells are common');
	assert.ok(heavyPerMap[2] + heavyPerMap[3] > 900, 'most maps have at least two heavy targets');
}

/* Founding changes settlement, not gravity, in opening probes and their caches. */
{
	const trade = new Sim(5);
	const mask = new Uint8Array(World.PLANETS);
	mask.fill(1, 0, 16);
	const market = Game.createMarket();
	Game.deriveEmptyWorlds(market, mask, 16, trade.world);
	trade.setPlanetMask(mask);
	trade.setEmptyMask(market.empty, market.heavy);
	const target = market.empty.findIndex(v => v === 1);
	assert.notStrictEqual(PlanetGravity.gravity(5, target), PlanetGravity.emptyGravity(5, target));
	market.empty[target] = 0;
	const expected = PlanetGravity.emptyGravity(5, target);
	const originalSetField = GravitySim.prototype.setField;
	let fields = [];
	GravitySim.prototype.setField = function (count, radii, strengths, ...rest) {
		fields.push(Array.from(strengths));
		return originalSetField.call(this, count, radii, strengths, ...rest);
	};
	try {
		const normal = new Uint8Array(market.empty);
		Game.startComposition(trade.world, mask, 16, 3, null, 'planet', market.empty, normal);
		fields = [];
		Game.startComposition(trade.world, mask, 16, 3, null, 'planet', market.empty, market.heavy);
		assert.ok(fields.length && fields[0][target] === expected, 'composition cache uses founded gravity');

		trade.colonyGravityMask = normal;
		Game.openingPrepare(trade.world, trade, mask, 16, null, null);
		const before = Game.openingTracks(trade.world, mask, null, 0, 1, 1, false);
		trade.colonyGravityMask = market.heavy;
		Game.openingPrepare(trade.world, trade, mask, 16, null, null);
		fields = [];
		const after = Game.openingTracks(trade.world, mask, null, 0, 1, 1, false);
		assert.notStrictEqual(after, before, 'trace cache distinguishes the gravity mask');
		assert.ok(fields.some(field => field[target] === expected), 'opening probes use founded gravity');
	} finally {
		GravitySim.prototype.setField = originalSetField;
	}
}

/* 3. Live OrbitSim emptyMask + seedColony + SavedMap round-trip */
{
	const mask = new Uint8Array(World.PLANETS);
	mask.fill(1, 0, 16);
	const sim = new Sim(11);
	const market = Game.createMarket();
	Game.deriveEmptyWorlds(market, mask, 16, sim.world);
	sim.setPlanetMask(mask);
	sim.setEmptyMask(market.empty, market.heavy);
	sim.step(420);
	for (let p = 0; p < 16; p++) {
		if (market.empty[p]) {
			assert.strictEqual(sim.planetInPlay(p), false);
			assert.strictEqual(sim.planetPort[p], 255);
			assert.ok(!sim.colonies.some(c => c.planet === p));
		}
	}
	const emptyPlanet = market.empty.findIndex(v => v === 1);
	const col = sim.seedColony(emptyPlanet);
	assert.ok(col && col.planet === emptyPlanet, 'seedColony creates live colony on empty planet');
	market.empty[emptyPlanet] = 0;
	sim.setEmptyMask(market.empty, market.heavy);
	sim.step(60);
	assert.strictEqual(sim.planetInPlay(emptyPlanet), true);
	assert.notStrictEqual(sim.planetPort[emptyPlanet], 255, 'seeded colony joins port roster');
}

/* 4. Page boot gravity, GUI buyColonyKit + foundColony, and bot colonization */
{
	const page = loadPage({ search: mapSearch(1) });
	const { GravityScene: scene, GravityGame: G, OrbitTech: T } = page.context;
	const career = scene.career;
	const market = scene.game.market;
	const emptyPlanet = market.empty.findIndex((v, idx) => v === 1 && scene.sim.planetActive(idx));
	assert.ok(emptyPlanet >= 0, '16-world career map boots with uninhabited worlds');
	assert.strictEqual(
		scene.sim.strength[emptyPlanet],
		PlanetGravity.emptyGravity(scene.game.seed, emptyPlanet),
		'first page boot assigns emptyGravity to uninhabited heavy worlds'
	);

	/* Human GUI action flow: fit HOLD-24, buy kit at HQ, relocate to empty world, found colony */
	career.ledger.purse = 200;
	assert.ok(page.context.careerAct({ act: 'part', kind: 'hold', tier: 2 }));
	assert.ok(page.context.careerAct({ act: 'buyColonyKit' }));
	assert.strictEqual(career.ship.colonyKit, true);
	assert.match(page.context.predProfitText({}, { destEmpty: true, foundExits: true, net: 0 }),
		/can found colony/, 'preview does not imply that founding is automatic');
	assert.match(page.context.predProfitText({}, { destEmpty: true, foundExits: false }),
		/after founding · exit blocked/);
	G.placeShip(career, scene.sim, emptyPlanet);
	scene.game.clockSteps = 1234;
	G.setShipCondition(career, 0.5);
	page.context.setLaunchState(true, false);
	assert.strictEqual(page.elements.get('launch').disabled, false);
	assert.strictEqual(page.elements.get('launch').value, 'foundColony');
	assert.match(page.elements.get('launch').textContent, /found colony/);
	assert.strictEqual(page.elements.get('launchCommercial').hidden, true);
	/* a stranded landing with a kit offers the founding, and the empty world
	 * is not yet part of the colony stream (0.7.44 §1) */
	assert.strictEqual(G.colonyInPlay(career, { planet: emptyPlanet }), false,
		'an empty world is not in the colony stream');
	assert.strictEqual(page.context.careerOverText(), 'stranded · found the colony',
		'the stranded landing with a kit offers the founding');
	/* no delivery or sport draw may name an empty world (0.7.44 §6.1) */
	const trade = vm.runInContext('tradeSim', page.context);
	const emptyWorlds = [];
	for (let p = 0; p < market.empty.length; p++) {
		if (market.empty[p] === 1 && scene.sim.planetActive(p)) emptyWorlds.push(p);
	}
	assert.ok(emptyWorlds.length > 0, 'the map still has empty worlds to exclude');
	const preStep = scene.game.clockSteps;
	for (let i = 0; i < 60; i++) {
		G.refreshBoard(career, trade, preStep + (i + 1) * Math.ceil(300 / GravitySim.DT));
		for (const task of career.tasks) {
			for (const p of emptyWorlds) {
				assert.ok(task.from !== p && task.to !== p && task.planet !== p,
					'task board must not name empty world P' + p);
			}
		}
	}
	const repairs = career.repairs;
	page.click('launch');
	assert.strictEqual(career.repairs, repairs, 'founding takes priority over repair');
	assert.strictEqual(career.ship.colonyKit, false);
	assert.strictEqual(market.empty[emptyPlanet], 0);
	assert.strictEqual(market.heavy[emptyPlanet], 1);
	assert.strictEqual(market.lastVisitStep[emptyPlanet], 1234);
	assert.strictEqual(
		scene.sim.strength[emptyPlanet],
		PlanetGravity.emptyGravity(scene.game.seed, emptyPlanet),
		'founded colony retains its heavy gravity draw'
	);
	/* the founding flips the stream: the world is in play, the dry ship lifts
	 * on the new commercial rail, and redraws of the delivery board name it */
	assert.strictEqual(G.colonyInPlay(career, { planet: emptyPlanet }), true,
		'the founded world joins the colony stream');
	assert.strictEqual(page.context.careerOverText(), '',
		'the commercial rail on the founded colony lifts the ship');
	const foundedStep = scene.game.clockSteps;
	let drewFounded = false;
	for (let i = 0; i < 300 && !drewFounded; i++) {
		G.refreshBoard(career, trade, foundedStep + (i + 1) * Math.ceil(300 / GravitySim.DT));
		for (const task of career.tasks) {
			if (task.from === emptyPlanet || task.to === emptyPlanet || task.planet === emptyPlanet) {
				drewFounded = true;
			}
		}
	}
	assert.ok(drewFounded, 'delivery redraws name the founded world');

	/* Snapshot round-trip preserves remaining emptyMask in tradeSim */
	const save = SavedMap.runRecord(page.context.mapRunInfo());
	const page2 = loadPage({ search: mapSearch(1) });
	SavedMap.arm(save);
	assert.ok(page2.context.applyRunRecord(save));
	assert.strictEqual(page2.context.GravityScene.game.market.empty[emptyPlanet], 0);
	assert.strictEqual(page2.context.GravityScene.game.market.heavy[emptyPlanet], 1);
	assert.strictEqual(page2.context.mapRunInfo().trade.colonyGravityMask, page2.context.GravityScene.game.market.heavy);
	assert.strictEqual(page2.context.GravityScene.sim.strength[emptyPlanet], PlanetGravity.emptyGravity(scene.game.seed, emptyPlanet));
	assert.strictEqual(page2.context.mapRunInfo().trade.planetInPlay(emptyPlanet), true);

	/* Bot endgame colonization: buys kit at HQ when settled worlds are built, founds on arrival */
	const nextEmpty = market.empty.findIndex((v, idx) => v === 1 && scene.sim.planetActive(idx));
	assert.ok(nextEmpty >= 0);
	for (let p = 0; p < World.PLANETS; p++) {
		if (!scene.sim.planetActive(p) || market.empty[p] || !G.planetBuildable(career, p)) continue;
		career.pads[p].catapult = T.CATAPULTS[2];
		career.pads[p].battery = T.BATTERIES[2];
		career.pads[p].panel = T.PANELS[2];
		career.pads[p].chargeKwh = career.pads[p].battery.capacity;
	}
	G.refreshNetwork(career.galaxy);
	G.placeShip(career, scene.sim, career.hq);
	career.ship.fuelTons = career.ship.tank.capacity;
	career.ledger.purse = 500;
	scene.bot.careerBetweenFlights(career, scene.sim, 2000);
	assert.strictEqual(career.ship.colonyKit, true, 'endgame bot buys colonization kit at HQ');
	G.placeShip(career, scene.sim, nextEmpty);
	scene.bot.careerBetweenFlights(career, scene.sim, 2100);
	assert.strictEqual(career.ship.colonyKit, false, 'bot founds colony on uninhabited world');
	assert.strictEqual(market.empty[nextEmpty], 0);
}

/* Generated buttons must reach the action dispatcher, not just look enabled. */
for (const block of ['padBlockHtml', 'shopBlockHtml']) {
	const page = loadPage({ search: mapSearch(1) });
	const { GravityScene: scene, GravityGame: G } = page.context;
	const career = scene.career;
	career.ledger.purse = 200;
	assert.ok(page.context.careerAct({ act: 'part', kind: 'hold', tier: 2 }));
	assert.ok(page.context.careerAct({ act: 'part', kind: 'engine', tier: 1 }));
	assert.ok(page.context.careerAct({ act: 'part', kind: 'tank', tier: 1 }));
	assert.ok(page.context.careerAct({ act: 'buyColonyKit' }));
	const target = scene.game.market.empty.findIndex(v => v === 1);
	G.placeShip(career, scene.sim, target);
	career.ship.fuelKg = 0;
	page.context.setLaunchState(true, false);
	assert.strictEqual(page.elements.get('launchCommercial').hidden, true);
	assert.strictEqual(page.elements.get('launchCommercial').disabled, true);
	const selected = career.commercialPlanet;
	assert.strictEqual(page.context.toggleCommercialRail(false), false);
	assert.strictEqual(career.commercialPlanet, selected);
	page.context.updateFlightFuel(career, career.ship);
	assert.strictEqual(page.elements.get('flightRefuel').disabled, true);
	assert.match(page.elements.get('flightRefuel').title, /uninhabited/);
	assert.strictEqual(page.context.flightRefuelPlan(career), 0);
	assert.strictEqual(page.context.flightRefuel(), false);
	const purse = career.ledger.purse;
	assert.strictEqual(G.buyFuel(career, 10), 0, 'empty worlds cannot sell fuel');
	assert.strictEqual(G.produceFuel(career, target, 10), 0);
	assert.strictEqual(career.ship.fuelKg, 0);
	assert.strictEqual(career.ledger.purse, purse);
	assert.doesNotMatch(page.context.fuelBlockHtml(career), /data-act="(?:buyFuel|produceFuel)"/);

	career.ship.colonyKit = false;
	/* a worn ship's main action is the repair (evac then sits in the menu);
	 * this check is about the kit, so start from a new hull */
	const condition = career.ship.condition;
	G.setShipCondition(career, 1);
	page.context.setLaunchState(true, false);
	assert.strictEqual(page.elements.get('launch').value, 'evac', 'no kit: evacuation remains available');
	G.setShipCondition(career, condition);
	assert.notStrictEqual(G.foundRefusal(career), '');
	career.ship.colonyKit = true;

	const html = page.context[block](career);
	const button = html.match(/<button\b[^>]*data-act="foundColony"[^>]*>/);
	assert.ok(button, block + ' emits the supported founding action');
	assert.doesNotMatch(button[0], / disabled/);
	const act = /data-act="([^"]+)"/.exec(button[0])[1];
	for (const listener of page.elements.get('careerBox').listeners.click) {
		listener({ target: { dataset: { act } } });
	}
	assert.strictEqual(career.ship.colonyKit, false, block + ' click consumes kit');
	assert.strictEqual(scene.game.market.empty[target], 0);
	assert.strictEqual(G.padOwner(career, target), G.OWNER_COMMERCIAL);
	page.context.setLaunchState(true, false);
	assert.strictEqual(page.elements.get('launchCommercial').hidden, false);
	page.context.updateFlightFuel(career, career.ship);
	assert.strictEqual(page.elements.get('flightRefuel').disabled, false);
	assert.ok(page.context.flightRefuelPlan(career) > 0, 'founded colony offers fuel');
	assert.ok(G.buyFuel(career, 10) > 0);
	assert.strictEqual(career.ship.fuelKg, 10);
	assert.ok(career.ship.tank.fuelCap >= 10);
}

console.log('found_colony_test: kit, sim, snapshot, GUI and bot founding invariants passed');
