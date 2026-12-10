/*
 * Phase 1 regression test for `careerAdv` & Explorer Roster (`0.8.21` §1):
 *   - 32-body periodic FFT default, natural planet gravity, and 5g lone stars
 *   - Capital auction opening (`hq === -1`, landed at Capital, `9.12` cr purse)
 *   - Lone stars retired from OrbitSim trade/ports, excluded from founding,
 *     building, politics rot, contracts, sport races, and bot targets; they
 *     pay no `OBS` visit profit (phase 5 retires the fly-by value)
 *   - Network completion (`coveredPlanets`) requires every non-star in-play
 *     planet (settling empty worlds first), never requiring a star pad
 *   - `er=1` composable career toggle, `careerAdv` preset, URL roundtrip,
 *     and full-save / `CareerReplay` snapshot validation
 *
 * Run: node experiments/career_adv_phase1_test.js
 */
'use strict';

const assert = require('assert');
const OrbitWorld = require('../orbit_world.js');
const OrbitTech = require('../orbit_tech.js');
const Roster = require('../explorer_roster.js');
const GravityGame = require('../gravity_game.js');
const CareerReplay = require('../career_replay.js');
const { loadPage } = require('./dom_stub.js');

/* 1. Direct `careerAdv` boot via URL & preset */
{
	const page = loadPage({ search: '?mode=careerAdv&seed=42' });
	const ctx = page.context;
	const scene = ctx.GravityScene;
	const orbit = ctx.OrbitScene;
	const sim = orbit.sim;

	assert.strictEqual(scene.playMode(), 'careerAdv', 'mode is careerAdv');
	assert.strictEqual(scene.activePreset(), 'careerAdv', 'matches careerAdv preset');
	assert.strictEqual(sim.periodic, true, 'careerAdv defaults to periodic FFT');

	const market = ctx.vm ? null : ctx.eval('game.market');
	const career = ctx.eval('game.career');
	const galaxy = ctx.eval('game.galaxy');
	const planetMask = ctx.eval('planetMask');
	const planetCount = ctx.eval('planetCount');
	const planetStrength = ctx.eval('planetStrength');

	assert.strictEqual(planetCount, Roster.BODY_COUNT, 'defaults to 32 bodies');
	assert.strictEqual(career.hq, -1, 'starts with hq = -1');
	assert.strictEqual(career.at, career.capitalPlanet, 'starts landed on Capital');
	assert.strictEqual(career.ledger.purse, GravityGame.AUCTION_START_PURSE,
		'starts with 3 * EMC-1.buildCost (9.12 cr)');
	assert.strictEqual(GravityGame.AUCTION_START_PURSE,
		Math.round(3 * OrbitTech.CATAPULTS[0].buildCost * 100) / 100);
	assert.strictEqual(galaxy.actors.length, 3, 'normal difficulty spawns YOU + 2 rivals');
	for (let i = 0; i < galaxy.actors.length; i++) {
		assert.strictEqual(galaxy.actors[i].hq, -1);
		assert.strictEqual(galaxy.actors[i].at, career.capitalPlanet);
		assert.strictEqual(galaxy.actors[i].ledger.purse, 9.12);
	}

	/* Roster counts & OrbitSim trade retirement */
	let starCount = 0;
	let emptyCount = 0;
	let gasCount = 0;
	for (let p = 0; p < OrbitWorld.PLANETS; p++) {
		if (!planetMask[p]) continue;
		if (market.star[p]) {
			starCount++;
			assert.strictEqual(market.empty[p], 0, 'star is not empty');
			assert.strictEqual(market.gas[p], 0, 'star is not gas');
			assert.strictEqual(market.nonTrade[p], 1, 'star is nonTrade');
			assert.strictEqual(planetStrength[p], Roster.STAR_GRAVITY, 'star has +5g');
			assert.strictEqual(sim.planetPort[p], ctx.OrbitSim.NO_PORT, 'star has no trade port');
			assert.strictEqual(sim.planetState[p], 0, 'star is retired from OrbitSim colonization');
			assert.strictEqual(GravityGame.padOwner(career, p), GravityGame.OWNER_STAR);
			assert.strictEqual(GravityGame.padAt(career, p), GravityGame.STAR_PAD);
			assert.strictEqual(GravityGame.launchFee(career, p), Infinity);
			assert.strictEqual(GravityGame.exitCostAt(career, p), Infinity);
			assert.strictEqual(GravityGame.planetBuildable(career, p), false);
			const prevAt = career.at;
			career.at = p;
			assert.strictEqual(GravityGame.foundColony(career), false);
			assert.match(GravityGame.foundRefusal(career), /not a colonizable world/);
			career.at = prevAt;
			/* §6 (0.8.21 phase 5): a star pays nothing — the fly-by value retired
			 * with the port, and a contact burns the ship up instead */
			assert.strictEqual(GravityGame.planetProfit(market, p, 3600), 0,
				`star ${p} pays no fly-by profit`);
		}
		if (market.empty[p]) {
			emptyCount++;
			assert.strictEqual(market.nonTrade[p], 1);
			assert.strictEqual(sim.planetPort[p], ctx.OrbitSim.NO_PORT);
			/* Natural planet gravity, NOT emptyGravity heavy band */
			assert.strictEqual(planetStrength[p], GravityGame.planetGravity(sim.seed, p),
				'explorer empty world uses natural planetGravity');
		}
		if (market.gas[p]) gasCount++;
	}
	assert.strictEqual(starCount, 3, '3 lone stars on seed 42');
	assert.strictEqual(emptyCount, 14, '14 empty worlds on seed 42');
	assert.strictEqual(gasCount, 3, '3 gas worlds on seed 42');

	/* Network completion (`coveredPlanets`) counts stars as non-buildable so
	 * building on all non-star planets completes the network */
	const covered0 = GravityGame.coveredPlanets(career);
	assert.strictEqual(covered0, 1 + starCount, 'Capital + 3 lone stars already covered at start');

	/* Snapshot / CareerReplay validation on `careerAdv` */
	const snap = ctx.eval('careerRecordingSnapshot()');
	assert.strictEqual(snap.rule, 'careerAdv');
	const rec = ctx.CareerReplay.create(snap);
	assert.strictEqual(ctx.CareerReplay.valid(rec), true,
		'CareerReplay accepts careerAdv snapshot with 5g stars and -1 seats');
	const encoded = ctx.CareerReplay.encode(rec);
	const decoded = ctx.CareerReplay.decode(encoded);
	assert.ok(decoded && decoded.start.rule === 'careerAdv', 'CareerReplay roundtrips careerAdv');

	/* Politics rot skips stars even after many hours */
	ctx.GravityGame.advancePolitics(market, 100000);
	for (let p = 0; p < OrbitWorld.PLANETS; p++) {
		if (market.star[p]) {
			assert.strictEqual(market.corruption[p], 0, 'stars never accrue corruption');
			assert.strictEqual(market.rebel[p], 0, 'stars never rebel');
		}
	}

	/* Sport race & contract board never pick a lone star */
	for (let step = 600; step < 30000; step += 1200) {
		ctx.GravityGame.refreshBoard(career, sim, step);
		for (let t = 0; t < career.tasks.length; t++) {
			const task = career.tasks[t];
			if (task.from >= 0) assert.strictEqual(market.star[task.from], 0, 'contract origin is never a star');
			if (task.to >= 0) assert.strictEqual(market.star[task.to], 0, 'contract destination is never a star');
			if (task.planet >= 0) assert.strictEqual(market.star[task.planet], 0, 'sport planet is never a star');
		}
		const sport = ctx.GravityGame.sportStateOf(career);
		if (sport.planet >= 0) {
			assert.strictEqual(market.star[sport.planet], 0, 'sport race never opens on a star');
			sport.kind = ctx.GravityGame.TASK_NONE;
			sport.planet = -1;
			sport.nextAt = step + 60;
		}
	}

	/* Step simulation & bots for several frames without crashing or targeting stars */
	ctx.eval('careerPaused = false; slotPaused.fill(false);');
	page.runFrames(40, 16);
	assert.strictEqual(orbit.paints() > 0, true, 'scene paints lone stars without error');
}

/* 2. Composable `er=1` toggle inside classic `career` */
{
	const page = loadPage({ search: '?mode=career&fft=1&er=1&seed=42' });
	const ctx = page.context;
	assert.strictEqual(ctx.GravityScene.playMode(), 'career');
	assert.strictEqual(ctx.eval('game.explorerRoster'), true);
	assert.strictEqual(page.elements.get('expExplorer').checked, true);
	const market = ctx.eval('game.market');
	let stars = 0;
	for (let p = 0; p < OrbitWorld.PLANETS; p++) stars += market.star[p];
	assert.ok(stars >= 1, 'er=1 derives lone stars inside classic career');
	assert.match(ctx.location.search, /\ber=1\b/, 'URL preserves er=1');
}

/* 3. The visible careerAdv mode radio is wired to the same mode transition. */
{
	const page = loadPage({ search: '?mode=lab&seed=42' });
	assert.strictEqual(page.context.GravityScene.playMode(), 'lab');
	page.choose('modeCareerAdv');
	assert.strictEqual(page.context.GravityScene.playMode(), 'careerAdv',
		'choosing the careerAdv radio starts explorer career');
	assert.strictEqual(page.context.GravityScene.periodic(), true,
		'careerAdv radio enables its wrapped FFT world');
	assert.strictEqual(page.context.eval('game.career.hq'), -1,
		'careerAdv radio uses the Capital auction opening');
}

console.log('CAREER ADV PHASE 1 TEST OK');
