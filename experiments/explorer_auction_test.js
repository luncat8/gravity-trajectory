/*
 * Phase 2 regression test for Shared Candidate Scan (`explorer_scan.js`) &
 * Planet Rights Auction (`game_auction.js` + `gui_auction.js`) (`0.8.21` §2 & §3):
 *   - Budgeted `ExplorerScan`: deterministic low-G ordering, starter `EMC-1 + BAT-1`
 *     + Capital `EMC-3` reachability, fly-by vs landing reach, LRU cache, and
 *     bit-identical `step(1)` vs `drain()` results
 *   - Settled-only auction pool (Capital, A.R.F., `empty`, and `star` excluded)
 *   - `N`-at-a-time open lots while any company lacks a planet, then `1`-at-a-time
 *   - Pricing & Buy-Now curve (`floor = 1.0 * K = 3.04`, `+0.10` step,
 *     `buyNowFactor(g)` in `[5, 20]`, committed-purse guard across open lots)
 *   - Multi-planet `EMC-1 + SP-1 + BAT-1` installation on every won planet,
 *     first won planet sets `career.hq` without clamping natural `g`
 *   - `300s / 10s / 5s` inactivity timers, rotating `roundSerial` priority,
 *     all-bot fast resolution, and human `pass / settle` + `finish auction`
 *   - `clockSteps = 0` hold while active, `?au=0` / `?au=1` URL composition,
 *     and `SavedMap` + `CareerActions` + `CareerReplay` roundtrips
 *
 * Run: node experiments/explorer_auction_test.js
 */
'use strict';

const assert = require('assert');
const OrbitWorld = require('../orbit_world.js');
const OrbitSim = require('../orbit_sim.js');
const OrbitTech = require('../orbit_tech.js');
const GravitySim = require('../gravity_sim.js');
const GravityGame = require('../gravity_game.js');
const ExplorerScan = require('../explorer_scan.js');
const { loadPage } = require('./dom_stub.js');

function buildExplorerWorld(seed, universe = 32) {
	const trade = new OrbitSim(seed, { periodic: true });
	const mask = new Uint8Array(OrbitWorld.PLANETS);
	mask.fill(1, 0, universe);
	const market = GravityGame.createMarket();
	GravityGame.deriveExplorerWorlds(market, mask, trade.world);
	trade.setPlanetMask(mask);
	trade.setEmptyMask(market.nonTrade, market.nonTrade);
	trade.step(420);
	trade.setPlanetLimit(universe);

	const strengths = new Float64Array(OrbitWorld.PLANETS);
	for (let p = 0; p < universe; p++) {
		strengths[p] = market.star[p]
			? GravityGame.STAR_GRAVITY
			: GravityGame.planetGravity(seed, p);
	}
	const sim = new GravitySim(trade.worldW, trade.worldH);
	sim.setPeriodic(true);
	sim.setPlanets(trade.planetX, trade.planetY, trade.planetR, strengths, mask);
	return { trade, mask, market, strengths, sim };
}

/* 1. ExplorerScan determinism, ordering, Capital EMC-3 & LRU cache */
{
	ExplorerScan.clearCache();
	const w1 = buildExplorerWorld(42, 32);
	const scanDrain = ExplorerScan.create({
		trade: w1.trade,
		world: w1.trade.world,
		market: w1.market,
		mask: w1.mask,
		sim: w1.sim,
		strengths: w1.strengths,
		fresh: true
	});
	scanDrain.drain();
	assert.strictEqual(scanDrain.done, true);
	assert.strictEqual(scanDrain.candidates.length, 13, 'seed 42 has 13 settled auctionable worlds');

	/* Ordered by ascending gravity (tie-broken by Capital distance, seeded hash, ID) */
	for (let i = 1; i < scanDrain.candidates.length; i++) {
		const prev = scanDrain.candidates[i - 1];
		const cur = scanDrain.candidates[i];
		assert.ok(prev.g <= cur.g + 1e-9,
			`candidates sorted low-G first: [${i - 1}] g=${prev.g} <= [${i}] g=${cur.g}`);
		assert.strictEqual(w1.market.star[cur.planet], 0, 'no star in candidate scan');
		assert.strictEqual(w1.market.empty[cur.planet], 0, 'no empty world in candidate scan');
		assert.notStrictEqual(cur.planet, w1.trade.world.capitalPlanet, 'Capital not in candidate list');
		assert.notStrictEqual(cur.planet, w1.trade.world.arfPlanet, 'A.R.F. not in candidate list');
	}

	/* Capital entry uses Imperial EMC-3 */
	assert.ok(scanDrain.capital && scanDrain.capital.scanned, 'Capital EMC-3 scan completed');
	assert.strictEqual(scanDrain.capital.catapultTier, 3);
	assert.ok(scanDrain.capital.speedCap > scanDrain.candidates[0].speedCap,
		'Capital EMC-3 speed ceiling (253 px/s) exceeds starter EMC-1 (84 px/s)');

	/* Sliced step(0.2ms) produces identical candidate metrics to drain() */
	ExplorerScan.clearCache();
	const scanSliced = ExplorerScan.create({
		trade: w1.trade,
		world: w1.trade.world,
		market: w1.market,
		mask: w1.mask,
		sim: w1.sim,
		strengths: w1.strengths,
		fresh: true
	});
	let slices = 0;
	while (!scanSliced.done) {
		scanSliced.step(0.2);
		slices++;
		assert.ok(slices < 5000, 'sliced scan terminates');
	}
	assert.deepStrictEqual(
		scanSliced.candidates.map(c => ({
			p: c.planet, g: c.g, cap: c.speedCap,
			reach: c.reachable, fly: c.flybyOnly, esc: c.escapeBearings
		})),
		scanDrain.candidates.map(c => ({
			p: c.planet, g: c.g, cap: c.speedCap,
			reach: c.reachable, fly: c.flybyOnly, esc: c.escapeBearings
		})),
		'sliced scan matches drain() bit-for-bit'
	);

	/* Cache hit returns already-completed scan */
	const cached = ExplorerScan.create({
		trade: w1.trade,
		world: w1.trade.world,
		market: w1.market,
		mask: w1.mask,
		sim: w1.sim,
		strengths: w1.strengths
	});
	assert.strictEqual(cached, scanSliced, 'ExplorerScan reuses cached scan');
}

/* 2. Buy-Now curve & Auction core mechanics (`N`-then-`1`, multi-planet EMC-1, timers) */
{
	const K = GravityGame.auctionBaseCost();
	assert.strictEqual(K, 3.04, 'K = EMC-1.buildCost = 3.04 cr');
	assert.strictEqual(GravityGame.auctionBuyNowFactor(-0.5), 20);
	assert.strictEqual(GravityGame.auctionBuyNowFactor(0.6), 20);
	assert.strictEqual(GravityGame.auctionBuyNowFactor(1.0), 12);
	assert.strictEqual(GravityGame.auctionBuyNowFactor(2.5), 5);
	assert.strictEqual(GravityGame.auctionBuyNowFactor(3.0), 5);
	assert.strictEqual(GravityGame.auctionBuyNowPrice(0.4, K), 60.8);
	assert.strictEqual(GravityGame.auctionBuyNowPrice(2.5, K), 15.2);

	const w = buildExplorerWorld(42, 32);
	const galaxy = GravityGame.createGalaxy();
	GravityGame.resetGalaxy(galaxy, 42);
	galaxy.market = w.market;
	galaxy.mapSeats = [-1, -1, -1];

	const actors = [0, 1, 2].map(() => GravityGame.createCareer(GravityGame.createLedger()));
	for (let i = 0; i < 3; i++) {
		const actorSim = new GravitySim(w.trade.worldW, w.trade.worldH);
		actorSim.setPeriodic(true);
		actorSim.setPlanets(w.trade.planetCount, w.trade.planetX, w.trade.planetY, w.trade.planetR,
			w.trade.orbitRX, w.trade.orbitRY, w.trade.orbitTiltCos, w.trade.orbitTiltSin);
		actorSim.setPlanetMask(w.mask);
		GravityGame.startCareer(actors[i], actorSim, 42, w.trade, null, galaxy,
			undefined, GravityGame.START_AUCTION, i > 0);
	}
	const scan = ExplorerScan.create({
		trade: w.trade, world: w.trade.world, market: w.market,
		mask: w.mask, sim: w.sim, strengths: w.strengths
	});
	scan.drain();

	const humanMask = 1; // slot 0 human, slots 1 & 2 bots
	const botMask = 0b110;
	const auction = GravityGame.startAuction(galaxy, w.trade, w.mask, w.strengths, scan, humanMask);
	assert.strictEqual(auction.active, true);
	assert.strictEqual(auction.lots.length, 3, 'opens N=3 lots while companies lack HQs');
	assert.strictEqual(auction.lots[0].timerSec, 300, 'initial inactivity timer is 300 s');

	const p0 = auction.lots[0].planet;
	const p1 = auction.lots[1].planet;
	const p2 = auction.lots[2].planet;

	/* Lot opened with 0 bids: 300 s; 1st bid placed: 300 s; 2nd bid: 10 s; 3rd+ bid: 5 s */
	assert.strictEqual(GravityGame.placeAuctionBid(actors[0], p0, 3.04, w.strengths, humanMask), true);
	assert.strictEqual(auction.lots[0].timerSec, 300, '1st bid resets inactivity timer to 300 s');
	assert.strictEqual(GravityGame.placeAuctionBid(actors[1], p0, 3.14, w.strengths, humanMask), true);
	assert.strictEqual(auction.lots[0].timerSec, 10, '2nd bid drops inactivity timer to 10 s');

	/* Leading bidder cannot overbid themselves below Buy-Now */
	assert.ok(GravityGame.auctionBidRefusal(actors[1], p0, 3.24).includes('already leading'));

	/* 3rd bid drops inactivity timer to 5 s; committed purse guard prevents > 9.12 */
	assert.strictEqual(GravityGame.placeAuctionBid(actors[0], p0, 3.24, w.strengths, humanMask), true);
	assert.strictEqual(auction.lots[0].timerSec, 5, '3rd+ bid drops inactivity timer to 5 s');
	assert.strictEqual(GravityGame.placeAuctionBid(actors[0], p1, 3.04, w.strengths, humanMask), true);
	assert.strictEqual(GravityGame.auctionBidRefusal(actors[0], p2, 3.04), 'purse too small',
		'3.24 + 3.04 = 6.28 committed leaves 2.84 < 3.04');

	/* Give each company 1 planet so board transitions from N-at-a-time to 1-at-a-time */
	assert.strictEqual(GravityGame.placeAuctionBid(actors[2], p2, 3.04, w.strengths, humanMask), true);
	assert.strictEqual(GravityGame.placeAuctionBid(actors[1], p1, 3.14, w.strengths, humanMask), true);
	/* Advance 301s so p0 (5s), p1 (10s), and p2 (300s) all settle */
	GravityGame.stepAuction(galaxy, 301, { scan, strengths: w.strengths, botMask: 0, humanMask });

	assert.strictEqual(actors[0].hq, p0, 'actor 0 HQ set to first won planet');
	assert.strictEqual(actors[1].hq, p1, 'actor 1 HQ set to first won planet');
	assert.strictEqual(actors[2].hq, p2, 'actor 2 HQ set to first won planet');
	assert.strictEqual(auction.lots.length, 1, 'transitions to 1-at-a-time once every company has >= 1 planet');
	/* Natural planet gravity preserved on won HQ (even if > HQ_GRAVITY_MAX elsewhere) */
	assert.strictEqual(w.strengths[p0], GravityGame.planetGravity(42, p0));

	/* Multi-planet claim: actor 0 wins a second planet and gets EMC-1 + SP-1 + BAT-1 on BOTH */
	const pNext = auction.lots[0].planet;
	assert.strictEqual(GravityGame.placeAuctionBid(actors[0], pNext, 3.04, w.strengths, humanMask), true);
	GravityGame.stepAuction(galaxy, 301, { scan, strengths: w.strengths, botMask: 0, humanMask });

	assert.strictEqual(actors[0].hq, p0, 'HQ stays first won planet');
	for (const wonPlanet of [p0, pNext]) {
		const pad = actors[0].pads[wonPlanet];
		assert.strictEqual(pad.catapult.id, 'EMC-1', 'EMC-1 installed on won planet ' + wonPlanet);
		assert.strictEqual(pad.panel.id, 'SP-1', 'SP-1 installed on won planet ' + wonPlanet);
		assert.strictEqual(pad.battery.id, 'BAT-1', 'BAT-1 installed on won planet ' + wonPlanet);
		assert.strictEqual(GravityGame.claimOwner(galaxy, wonPlanet), 0, 'claimOwner is actor 0');
	}
	assert.strictEqual(actors[0].ledger.purse, +(9.12 - 3.24 - 3.04).toFixed(2));

	/* Settle remainder with bots active until auction finishes cleanly */
	let guard = 0;
	while (auction.active && guard++ < 50) {
		GravityGame.settleCurrentAuctionBoard(galaxy, {
			scan, strengths: w.strengths, botMask, humanMask
		});
	}
	assert.strictEqual(auction.active, false, 'auction finishes cleanly');
	assert.strictEqual(auction.done, true);
}

/* 3. GUI flow: clock paused at 0 during auction, UI actions, URL `au=0`/`au=1`, Save & Replay */
{
	const page = loadPage({ search: '?mode=careerAdv&seed=42' });
	const ctx = page.context;

	assert.strictEqual(ctx.eval('careerAuctionActive()'), true, 'auction starts active in careerAdv');
	assert.strictEqual(ctx.eval('game.clockSteps'), 0);

	/* Running frames advances auction timers & bot bids, NOT `game.clockSteps` */
	page.runFrames(20, 50);
	assert.strictEqual(ctx.eval('game.clockSteps'), 0, 'career clock held at 0 while auction is active');
	assert.ok(ctx.document.getElementById('careerAuction').innerHTML.includes('planet rights auction'),
		'auction UI block rendered in career drawer');

	/* Human bids on top lot via careerAct, saves mid-auction, then closes auction to claim lead */
	const firstLotPlanet = ctx.eval('game.galaxy.auction.lots[0].planet');
	const bidOk = ctx.eval(`careerAct({ act: 'auctionBid', planet: ${firstLotPlanet} })`);
	assert.strictEqual(bidOk, true, 'human auctionBid succeeds');

	/* Save & restore mid-auction via SavedMap */
	const midSave = ctx.eval('GravityMaps.runRecord(mapRunInfo())');
	assert.ok(midSave.state.auction && midSave.state.auction.active, 'SavedMap captures live auction');

	assert.strictEqual(ctx.eval(`careerAct({ act: 'auctionClose' })`), true);
	assert.strictEqual(ctx.eval('careerAuctionActive()'), false, 'auction closed');
	assert.strictEqual(ctx.eval('game.career.hq'), firstLotPlanet, 'player won HQ in auction');
	assert.strictEqual(ctx.eval('game.career.pads[game.career.hq].catapult.id'), 'EMC-1');

	/* Capture CareerActions log & CareerReplay movie after auction resolution */
	const actionsText = ctx.eval('CareerActions.encode(careerActionsPayload())');
	const snap = ctx.eval('careerRecordingSnapshot()');
	const movie = ctx.CareerReplay.create(snap);
	assert.strictEqual(ctx.CareerReplay.valid(movie), true, 'post-auction CareerReplay valid');

	/* Replay the recorded CareerActions from scratch and verify identical HQ & purse */
	const expectedHq = ctx.eval('game.career.hq');
	const expectedPurse = ctx.eval('game.career.ledger.purse');
	const replayPage = loadPage({ search: '?mode=careerAdv&seed=42' });
	const rCtx = replayPage.context;
	const decodedActions = rCtx.CareerActions.decode(actionsText);
	assert.ok(decodedActions, 'CareerActions decodes careerAdv auction log');
	assert.strictEqual(rCtx.eval('startCareerActionsReplay')(decodedActions), true,
		'startCareerActionsReplay boots careerAdv auction log');
	replayPage.runFrames(10, 16);
	assert.strictEqual(rCtx.eval('careerAuctionActive()'), false);
	assert.strictEqual(rCtx.eval('careerActionReplay.skipped'), 0, 'all auction inputs replayed');
	assert.strictEqual(rCtx.eval('game.career.hq'), expectedHq, 'CareerActions replay reproduces won HQ');
	assert.strictEqual(rCtx.eval('game.career.ledger.purse'), expectedPurse,
		'CareerActions replay reproduces post-auction purse');

	/* Restore mid-auction SavedMap record */
	assert.strictEqual(rCtx.eval('startMapRecord')(midSave), true, 'restores mid-auction SavedMap');
	assert.strictEqual(rCtx.eval('careerAuctionActive()'), true, 'restored run is back in active auction');
}

/* 4. `?mode=careerAdv&au=0` skips auction; `?mode=career&start=capital&au=1` enables it */
{
	const pageNoAu = loadPage({ search: '?mode=careerAdv&seed=42&au=0' });
	assert.strictEqual(pageNoAu.context.eval('careerAuctionActive()'), false,
		'au=0 skips pre-start auction in careerAdv');
	assert.strictEqual(pageNoAu.context.eval('game.career.hq'), -1);
	assert.ok(pageNoAu.context.GravityScene.shareUrl().includes('au=0'), 'shareUrl carries au=0');

	const pageClassicAu = loadPage({ search: '?mode=career&seed=42&start=capital&au=1' });
	assert.strictEqual(pageClassicAu.context.eval('careerAuctionActive()'), true,
		'classic career + start=capital + au=1 opens planet rights auction');
	assert.ok(pageClassicAu.context.GravityScene.shareUrl().includes('au=1'), 'shareUrl carries au=1');
}

console.log('EXPLORER AUCTION TEST OK');
