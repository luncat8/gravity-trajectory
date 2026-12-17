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
 *   - the integer auction clock: exact slicing, real seconds in the opening,
 *     one tick per career step after it, only stamped human acts recorded,
 *     observed listings/bids/wins, mid-opening and running-career replays
 *
 * Run: node experiments/explorer_auction_test.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const OrbitWorld = require('../orbit_world.js');
const OrbitSim = require('../orbit_sim.js');
const OrbitTech = require('../orbit_tech.js');
const GravitySim = require('../gravity_sim.js');
const GravityGame = require('../gravity_game.js');
const ExplorerScan = require('../explorer_scan.js');
const vm = require('vm');
const { loadPage } = require('./dom_stub.js');

const TPS = GravityGame.AUCTION_TICKS_PER_SEC;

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
	scanSliced.step(0);
	assert.ok(scanSliced.capital.rayCursor > 0 && scanSliced.capital.rayCursor < ExplorerScan.ANGLES * ExplorerScan.SPEEDS,
		'zero budget yields partway through a planet, not after a whole fan');
	assert.strictEqual(scanSliced.capital.rayCursor, 1, 'the deadline is checked after every ray');
	const target = scanSliced.candidates[0].planet;
	assert.deepStrictEqual(scanSliced.ensurePlanet(target).bestShot, scanDrain.entryFor(target).bestShot,
		'on-demand completion is independent of background scan progress');
	let slices = 0;
	while (!scanSliced.done) {
		scanSliced.step(0.2);
		slices++;
		assert.ok(slices < 5000, 'sliced scan terminates');
	}
	assert.deepStrictEqual(
		scanSliced.candidates.map(c => ({
			p: c.planet, g: c.g, cap: c.speedCap,
			reach: c.reachable, fly: c.flybyOnly, esc: c.escapeBearings, best: c.bestShot
		})),
		scanDrain.candidates.map(c => ({
			p: c.planet, g: c.g, cap: c.speedCap,
			reach: c.reachable, fly: c.flybyOnly, esc: c.escapeBearings, best: c.bestShot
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

	/* One planet ahead of the queue (an open lot), sliced ray by ray */
	const pick = e => ({ reach: e.reachable, fly: e.flybyOnly, esc: e.escapeBearings, best: e.bestShot });
	const ahead = ExplorerScan.create({ trade: w1.trade, world: w1.trade.world, market: w1.market,
		mask: w1.mask, sim: w1.sim, strengths: w1.strengths, fresh: true });
	const lotPlanet = ahead.candidates[0].planet;
	let raySlices = 1;
	while (!ahead.stepPlanet(lotPlanet, 0)) raySlices++;
	assert.strictEqual(raySlices, 2 * ExplorerScan.ANGLES * ExplorerScan.SPEEDS, 'a light planet takes two passes, one ray per zero-budget slice');
	assert.strictEqual(ahead.complete(lotPlanet), true);
	assert.strictEqual(ahead.complete(ahead.candidates[1].planet), false, 'only the asked planet ran ahead of the queue');
	assert.deepStrictEqual(pick(ahead.entryFor(lotPlanet)), pick(scanDrain.entryFor(lotPlanet)),
		'a planet sliced ahead of the queue matches the drained scan');
	ahead.drain();
	assert.deepStrictEqual(ahead.candidates.map(pick), scanDrain.candidates.map(pick),
		'running one planet ahead leaves the rest of the scan unchanged');

	const frozen = ExplorerScan.create({ trade: w1.trade, world: w1.trade.world, market: w1.market,
		mask: w1.mask, sim: w1.sim, strengths: w1.strengths, fresh: true });
	const frozenPlanet = frozen.candidates[0].planet;
	const expected = scanDrain.entryFor(frozenPlanet).bestShot;
	const otherSim = new GravitySim(w1.sim.worldW + 100, w1.sim.worldH);
	otherSim.setPeriodic(true);
	const otherScan = ExplorerScan.create({ trade: w1.trade, world: w1.trade.world, market: w1.market,
		mask: w1.mask, sim: otherSim, strengths: w1.strengths });
	assert.notStrictEqual(otherScan, frozen, 'different field dimensions do not share a cache entry');
	otherScan.step(0);
	w1.trade.step(10);
	w1.market.star[frozenPlanet] = 1;
	assert.deepStrictEqual(frozen.ensurePlanet(frozenPlanet).bestShot, expected,
		'a fan keeps its initial positions and world roles when the live world changes');
	const afterChange = ExplorerScan.create({ trade: w1.trade, world: w1.trade.world, market: w1.market,
		mask: w1.mask, sim: w1.sim, strengths: w1.strengths });
	assert.notStrictEqual(afterChange, frozen, 'time and role changes invalidate the cached scan');

	/* Atmosphere config participates in cache key and survives probe handoffs */
	const atmosR = new Float64Array(OrbitWorld.PLANETS);
	const gasR = new Float64Array(OrbitWorld.PLANETS);
	atmosR[w1.trade.world.capitalPlanet] = 120;
	gasR[w1.trade.world.capitalPlanet] = 100;
	const atmosSim = new GravitySim(w1.sim.worldW, w1.sim.worldH);
	atmosSim.setPeriodic(true);
	atmosSim.setAtmosphere(atmosR);
	atmosSim.setGas(gasR);
	atmosSim.setCollector(true, 2.5, GravitySim.ATMOS_PROFILE_SQUARED, 1.4);
	const noAtmosScan = ExplorerScan.create({ trade: w1.trade, world: w1.trade.world, market: w1.market,
		mask: w1.mask, sim: w1.sim, strengths: w1.strengths, fresh: true });
	const atmosScan = ExplorerScan.create({ trade: w1.trade, world: w1.trade.world, market: w1.market,
		mask: w1.mask, sim: atmosSim, strengths: w1.strengths });
	assert.notStrictEqual(atmosScan, noAtmosScan, 'atmosphere radii/settings invalidate the scan cache');
	assert.strictEqual(atmosScan.sim.collector, false, 'starter EMC-1 scan never flies with a fuel collector');
	assert.strictEqual(atmosScan.sim.atmosDrag, 2.5);
	assert.strictEqual(atmosScan.sim.atmosDensity, 1.4);
	assert.strictEqual(atmosScan.sim.atmosProfile, GravitySim.ATMOS_PROFILE_SQUARED);
	assert.strictEqual(atmosScan.sim.atmosR[w1.trade.world.capitalPlanet], 120);
	assert.strictEqual(atmosScan.sim.gasR[w1.trade.world.capitalPlanet], 100);
	/* Hand probe ownership to the no-atmosphere scan, then back */
	noAtmosScan.step(0);
	assert.strictEqual(noAtmosScan.sim.atmosR, null);
	atmosScan.step(0);
	assert.strictEqual(atmosScan.sim.atmosR[w1.trade.world.capitalPlanet], 120,
		'probe handoff preserves atmosphere radii on the owning scan');
	assert.strictEqual(atmosScan.sim.gasR[w1.trade.world.capitalPlanet], 100,
		'probe handoff preserves gas radii on the owning scan');
	assert.strictEqual(atmosScan.sim.atmosDrag, 2.5);
	assert.strictEqual(atmosScan.sim.atmosDensity, 1.4);
	assert.strictEqual(atmosScan.sim.atmosProfile, GravitySim.ATMOS_PROFILE_SQUARED);
	assert.strictEqual(atmosScan.sim.collector, false);
	/* Changing drag alone also produces a distinct cache key */
	const atmosDragSim = new GravitySim(w1.sim.worldW, w1.sim.worldH);
	atmosDragSim.setPeriodic(true);
	atmosDragSim.setAtmosphere(atmosR);
	atmosDragSim.setGas(gasR);
	atmosDragSim.setCollector(false, 1.0, GravitySim.ATMOS_PROFILE_SQUARED, 1.4);
	const atmosDragScan = ExplorerScan.create({ trade: w1.trade, world: w1.trade.world, market: w1.market,
		mask: w1.mask, sim: atmosDragSim, strengths: w1.strengths });
	assert.notStrictEqual(atmosDragScan, atmosScan, 'atmosphere drag change invalidates the scan cache');
	/* Verify cached hit when identical atmosphere settings are supplied */
	const atmosScanSame = ExplorerScan.create({ trade: w1.trade, world: w1.trade.world, market: w1.market,
		mask: w1.mask, sim: atmosSim, strengths: w1.strengths });
	assert.strictEqual(atmosScanSame, atmosScan, 'identical atmosphere settings reuse the cached scan');
	/* Also test a fog-swapped ensureExplorerScan call stays on the true world */
	{
		const fogPage = loadPage({ search: '?mode=careerAdv&seed=42&fg=1' });
		const fCtx = fogPage.context;
		assert.strictEqual(vm.runInContext('fogPreviewActive()', fCtx), true, 'parked careerAdv under fog swaps cargoSim');
		const trueAtmosCount = vm.runInContext('worldAtmosphereRadii().filter(v => v > 0).length', fCtx);
		const scanOnFog = vm.runInContext('ensureExplorerScan(true)', fCtx);
		const scanAtmosCount = Array.from(scanOnFog.sim.atmosR || []).filter(v => v > 0).length;
		assert.strictEqual(scanAtmosCount, trueAtmosCount,
			'ensureExplorerScan ignores fog swap and retains true world atmospheres');
		assert.strictEqual(vm.runInContext('fogPreviewActive()', fCtx), true,
			'ensureExplorerScan restores the fog preview swap afterwards');
		assert.strictEqual(vm.runInContext('scanOnMaskCount = ensureExplorerScan(false).sim.planetMask.filter(Boolean).length', fCtx),
			vm.runInContext('planetMask.filter(Boolean).length', fCtx),
			'ensureExplorerScan uses the full active planetMask, not the fog mask');
	}
	/* Prefetch prioritizes auction.queue[auction.cursor] after open lots */
	{
		const pfPage = loadPage({ search: '?mode=careerAdv&seed=42&fg=0' });
		const pCtx = pfPage.context;
		vm.runInContext('careerAct({ act: "auctionClose" })', pCtx);
		const nextLot = vm.runInContext('game.galaxy.auction.queue[game.galaxy.auction.cursor]', pCtx);
		assert.ok(nextLot >= 0);
		vm.runInContext('explorerScanState = ExplorerScan.create({ trade: tradeSim, world: tradeSim.world, market: game.market, mask: planetMask, sim: cargoSim, strengths: mode === MODE_PORTS ? portPlanetStrength : planetStrength, fresh: true })', pCtx);
		/* Move nextLot behind cursor=0 in the scan queue by bumping queue cursor to an unscanned candidate */
		const lastCand = vm.runInContext('explorerScanState.candidates[explorerScanState.candidates.length - 1].planet', pCtx);
		vm.runInContext('game.galaxy.auction.lots.length = 0; game.galaxy.auction.queue = [' + lastCand + ']; game.galaxy.auction.cursor = 0;', pCtx);
		assert.strictEqual(vm.runInContext('explorerScanState.entryFor(' + lastCand + ').rayCursor', pCtx), 0);
		vm.runInContext('stepExplorerScan()', pCtx);
		const progressed = vm.runInContext('explorerScanState.complete(' + lastCand + ') || explorerScanState.entryFor(' + lastCand + ').rayCursor > 0', pCtx);
		assert.strictEqual(progressed, true, 'stepExplorerScan prefetches the next queued lot before unrelated candidates');
	}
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
	assert.strictEqual(auction.lots[0].timerTicks, 300 * TPS, 'initial inactivity timer is 300 s');

	const p0 = auction.lots[0].planet;
	const p1 = auction.lots[1].planet;
	const p2 = auction.lots[2].planet;

	/* Lot opened with 0 bids: 300 s; 1st bid placed: 300 s; 2nd bid: 10 s; 3rd+ bid: 5 s */
	assert.strictEqual(GravityGame.placeAuctionBid(actors[0], p0, 3.04, w.strengths, humanMask), true);
	assert.strictEqual(auction.lots[0].timerTicks, 300 * TPS, '1st bid resets inactivity timer to 300 s');
	assert.strictEqual(GravityGame.placeAuctionBid(actors[1], p0, 3.14, w.strengths, humanMask), true);
	assert.strictEqual(auction.lots[0].timerTicks, 10 * TPS, '2nd bid drops inactivity timer to 10 s');

	/* Leading bidder cannot overbid themselves below Buy-Now */
	assert.ok(GravityGame.auctionBidRefusal(actors[1], p0, 3.24).includes('already leading'));

	/* 3rd bid drops inactivity timer to 5 s; committed purse guard prevents > 9.12 */
	assert.strictEqual(GravityGame.placeAuctionBid(actors[0], p0, 3.24, w.strengths, humanMask), true);
	assert.strictEqual(auction.lots[0].timerTicks, 5 * TPS, '3rd+ bid drops inactivity timer to 5 s');
	assert.strictEqual(GravityGame.placeAuctionBid(actors[0], p1, 3.04, w.strengths, humanMask), true);
	assert.strictEqual(GravityGame.auctionBidRefusal(actors[0], p2, 3.04), 'purse too small',
		'3.24 + 3.04 = 6.28 committed leaves 2.84 < 3.04');

	/* Give each company 1 planet so board transitions from N-at-a-time to 1-at-a-time */
	assert.strictEqual(GravityGame.placeAuctionBid(actors[2], p2, 3.04, w.strengths, humanMask), true);
	assert.strictEqual(GravityGame.placeAuctionBid(actors[1], p1, 3.14, w.strengths, humanMask), true);
	/* Advance 301s so p0 (5s), p1 (10s), and p2 (300s) all settle */
	GravityGame.stepAuction(galaxy, 301 * TPS, { scan, strengths: w.strengths, botMask: 0, humanMask });

	assert.strictEqual(actors[0].hq, p0, 'actor 0 HQ set to first won planet');
	assert.strictEqual(actors[1].hq, p1, 'actor 1 HQ set to first won planet');
	assert.strictEqual(actors[2].hq, p2, 'actor 2 HQ set to first won planet');
	assert.ok(auction.lots.length <= 3, 'existing lots remain open during transition');
	GravityGame.stepAuction(galaxy, 301 * TPS, { scan, strengths: w.strengths, botMask: 0, humanMask });
	assert.strictEqual(auction.lots.length, 1, 'opens one at a time after existing lots settle');
	/* Natural planet gravity preserved on won HQ (even if > HQ_GRAVITY_MAX elsewhere) */
	assert.strictEqual(w.strengths[p0], GravityGame.planetGravity(42, p0));

	/* Multi-planet claim: actor 0 wins a second planet and gets EMC-1 + SP-1 + BAT-1 on BOTH */
	const pNext = auction.lots[0].planet;
	assert.strictEqual(GravityGame.placeAuctionBid(actors[0], pNext, 3.04, w.strengths, humanMask), true);
	GravityGame.stepAuction(galaxy, 301 * TPS, { scan, strengths: w.strengths, botMask: 0, humanMask });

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
		if (!auction.lots.length) GravityGame.stepAuction(galaxy, 60 * TPS, { scan, strengths: w.strengths, botMask, humanMask });
		else GravityGame.settleCurrentAuctionBoard(galaxy, {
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

	/* Capture a long auction slice for action replay as well as normal frame slices. */
	ctx.eval('tickExplorerAuction(2)');

	/* Human bids on top lot via careerAct, saves mid-auction, then closes auction to claim lead */
	const firstLotPlanet = ctx.eval('game.galaxy.auction.lots[0].planet');
	const bidOk = ctx.eval(`careerAct({ act: 'auctionBid', planet: ${firstLotPlanet} })`);
	assert.strictEqual(bidOk, true, 'human auctionBid succeeds');

	/* Save & restore mid-auction via SavedMap */
	const midSave = ctx.eval('saveRunState()');
	assert.ok(midSave, 'saveRunState supports an unseated auction');
	assert.ok(midSave.state.auction && midSave.state.auction.active, 'SavedMap captures live auction');
	assert.strictEqual(ctx.eval("careerAct({ act: 'auctionPass' })"), false,
		'passing the auction cannot forfeit a leading bid');

	assert.strictEqual(ctx.eval(`careerAct({ act: 'auctionClose' })`), true);
	assert.strictEqual(ctx.eval('careerAuctionActive()'), false, 'auction closed');
	assert.strictEqual(ctx.eval('game.galaxy.auction.active'), true, 'auction continues after opening');
	assert.strictEqual(ctx.eval('game.galaxy.auction.lots.length'), 0);
	assert.strictEqual(ctx.eval('game.career.hq'), firstLotPlanet, 'player won HQ in auction');
	assert.strictEqual(ctx.eval('game.career.pads[game.career.hq].catapult.id'), 'EMC-1');

	/* Capture CareerActions log & CareerReplay movie after auction resolution */
	const payload = ctx.eval('careerActionsPayload()');
	payload.gravity = Array.from(ctx.eval('planetBaseStrength.slice(0, 32)'));
	assert.strictEqual(Math.max(...payload.gravity), 5, 'recorded field includes five-g stars');
	const actionsText = ctx.CareerActions.encode(payload);
	const snap = ctx.eval('careerRecordingSnapshot()');
	const movie = ctx.CareerReplay.create(snap);
	assert.strictEqual(ctx.CareerReplay.valid(movie), true, 'post-auction CareerReplay valid');

	/* Replay the recorded CareerActions from scratch and verify identical HQ & purse */
	const expectedHq = ctx.eval('game.career.hq');
	const expectedPurse = ctx.eval('game.career.ledger.purse');
	const expectedHistory = JSON.stringify(ctx.eval('game.galaxy.auction.history'));
	const replayPage = loadPage({ search: '?mode=careerAdv&seed=42' });
	const rCtx = replayPage.context;
	const decodedActions = rCtx.CareerActions.decode(actionsText);
	assert.ok(decodedActions, 'CareerActions decodes careerAdv auction log');
	assert.strictEqual(rCtx.eval('startCareerActionsReplay')(decodedActions), true,
		'startCareerActionsReplay boots careerAdv auction log');
	assert.strictEqual(rCtx.eval('careerPaused'), true, 'replay holds the auction clock');
	replayPage.runFrames(10, 16);
	assert.strictEqual(rCtx.eval('careerAuctionActive()'), false);
	assert.strictEqual(rCtx.eval('careerActionReplay.skipped'), 0, 'all auction inputs replayed');
	assert.match(replayPage.elements.get('careerMsg').textContent, /every company history matches/,
		'listings, bot bids and awards replay on every row');
	assert.strictEqual(JSON.stringify(rCtx.eval('game.galaxy.auction.history')), expectedHistory,
		'long auction slices replay identical bot and human awards');
	assert.strictEqual(rCtx.eval('game.career.hq'), expectedHq, 'CareerActions replay reproduces won HQ');
	assert.strictEqual(rCtx.eval('game.career.ledger.purse'), expectedPurse,
		'CareerActions replay reproduces post-auction purse');

	/* Restore mid-auction SavedMap record */
	assert.strictEqual(rCtx.eval('startMapRecord')(midSave), true, 'restores mid-auction SavedMap');
	assert.strictEqual(rCtx.eval('careerAuctionActive()'), true, 'restored run is back in active auction');
	assert.strictEqual(rCtx.eval('slotPaused[0]'), midSave.state.slotPaused[0],
		'restored auction preserves the player pause beneath the auction freeze');

	/* the 60 s cadence after the opening, in auction ticks */
	ctx.eval('GravityGame.stepAuction(game.galaxy, 59 * GravityGame.AUCTION_TICKS_PER_SEC, { botMask: 0, humanMask: 1 })');
	assert.strictEqual(ctx.eval('game.galaxy.auction.lots.length'), 0, 'delay before next lot');
	ctx.eval('GravityGame.stepAuction(game.galaxy, GravityGame.AUCTION_TICKS_PER_SEC, { botMask: 0, humanMask: 1 })');
	assert.strictEqual(ctx.eval('game.galaxy.auction.lots.length'), 1, 'one lot opens after 60 seconds');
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

	const capital = loadPage({ search: '?mode=career&seed=42&start=capital' });
	const unseatedSave = capital.context.eval('saveRunState()');
	assert.strictEqual(unseatedSave.seats.length, capital.context.eval('slotCount()'));
	assert.strictEqual(capital.context.eval('startMapRecord')(unseatedSave), true,
		'an ordinary unseated Capital run can be saved and restored');
}

/* Start UX, explicit withdrawal and slice-independent bidding. */
{
	const markup = fs.readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
	assert.ok(markup.indexOf('id="careerAuction"') < markup.indexOf('class="careerTabs"'),
		'auction panel appears above the career tabs');
	const page = loadPage({ search: '?mode=careerAdv&seed=42', storage: {} });
	const ctx = page.context;
	ctx.eval("applyPreset('career'); setPanelFold(careerFoldBtn, careerHudEl, true); setPlayMode('careerAdv')");
	page.runFrames(2, 16);
	assert.strictEqual(ctx.eval('careerAuctionActive()'), true, 'classic preset does not disable explorer auction');
	assert.strictEqual(ctx.eval("$('careerHud').classList.contains('folded')"), false);
	assert.strictEqual(ctx.eval("$('careerAuction').hidden"), false);
	assert.strictEqual(ctx.eval("$('helperScan').disabled && $('helperProfit').disabled"), true);
	ctx.eval('helperStartBroad(); helperStartProfit(false)');
	assert.strictEqual(ctx.eval('armed'), false, 'helpers cannot arm a shot during the auction');
	assert.strictEqual(ctx.eval("careerAct({act: 'fleetEnabled', enabled: true})"), false,
		'career operations remain locked');
	const first = ctx.eval('game.galaxy.auction.lots[0].planet');
	assert.strictEqual(ctx.eval("careerAct({act: 'auctionPreview', planet: " + first + "})"), true);
	assert.ok(ctx.eval('activeSim().predCount') >= 2, 'preview produces a trajectory');
	page.runFrames(2, 16);
	assert.ok(ctx.eval('activeSim().predCount') >= 2, 'auction preview survives the frame loop');
	assert.match(ctx.eval("$('launch').textContent"), /auction/i);
	page.fireWindow('keydown', { code: 'Space', target: { tagName: 'BODY' }, preventDefault() {} });
	assert.strictEqual(ctx.eval('careerPaused'), true, 'keyboard cannot release the auction freeze');
	assert.strictEqual(ctx.eval('commsState.callKey'), 'auction-open');
	assert.strictEqual(ctx.eval('CommsCopy.validateCopy().length'), 0);
	page.click('commsButton');
	assert.match(page.elements.get('commsAnswer').textContent, /HQ/);
	assert.match(page.elements.get('commsAnswer').textContent, /Capital/);
	const initialPurse = ctx.eval('game.career.ledger.purse');
	const capital = ctx.eval('game.career.at');
	assert.strictEqual(ctx.eval("commsRunAction('auction-pass')"), true);
	assert.strictEqual(ctx.eval('careerAuctionActive()'), false, 'pass lets bots finish remaining lots');
	assert.strictEqual(ctx.eval('game.career.at'), capital);
	assert.strictEqual(ctx.eval('game.career.hq'), -1);
	assert.strictEqual(ctx.eval('game.career.ledger.purse'), initialPurse);
	const payload = ctx.eval('careerActionsPayload()');
	const other = loadPage({ search: '?mode=careerAdv&seed=42' });
	assert.strictEqual(other.context.eval('startCareerActionsReplay')(payload), true);
	other.runFrames(2, 16);
	assert.strictEqual(other.context.eval('careerActionReplay.skipped'), 0, 'withdrawal replays');
	assert.strictEqual(JSON.stringify(other.context.eval('game.galaxy.auction.history')),
		JSON.stringify(ctx.eval('game.galaxy.auction.history')));
}

/* The live opening holds its clock until its open lots are scanned, and the
 * frame's scan budget goes to the open lots first. */
{
	const page = loadPage({ search: '?mode=careerAdv&seed=42' });
	const ctx = page.context;
	/* a fresh scan, and a clock that moves 0.25 ms per read so frame budgets slice */
	ctx.eval('ExplorerScan.clearCache(); ensureExplorerScan(true); { let fake = 0; performance.now = () => (fake += 0.25); }');
	const scanned = () => ctx.eval('openLotsScanned()');
	assert.strictEqual(scanned(), false, 'the fresh scan has not reached the open lots');
	const planet = ctx.eval('game.galaxy.auction.lots[0].planet');
	const cursor = ctx.eval(`explorerScanState.entryFor(${planet}).rayCursor`);
	assert.match(ctx.eval('auctionBlockHtml(game.career)'), /data-act="auctionPreview"[^>]* disabled>/,
		'preview is disabled while its lot is scanning');
	assert.strictEqual(ctx.eval(`previewAuctionPlanet(${planet})`), false);
	assert.strictEqual(ctx.eval(`explorerScanState.entryFor(${planet}).rayCursor`), cursor,
		'preview does not synchronously complete the scan');
	let frames = 0;
	for (; frames < 3000 && !scanned(); frames++) {
		page.runFrames(1, 50);
		if (!scanned()) {
			assert.strictEqual(ctx.eval('game.galaxy.auction.clockTicks'), 0, 'the opening holds while a lot is unscanned');
		}
	}
	assert.ok(scanned() && frames > 1, 'the open lots complete over several frames: ' + frames);
	assert.doesNotMatch(ctx.eval('auctionBlockHtml(game.career)'), /data-act="auctionPreview"[^>]* disabled>/,
		'preview becomes available when the open lots finish scanning');
	assert.ok(ctx.eval('explorerScanState.candidates.some(c => !explorerScanState.complete(c.planet))'),
		'the open lots ran ahead of the rest of the scan');
	page.runFrames(1, 50);
	assert.ok(ctx.eval('game.galaxy.auction.clockTicks') > 0, 'the opening runs once its lots are scanned');
}

/* Integer ticks: one slice, even slices and uneven slices give one auction. */
{
	function result(sizes) {
		const page = loadPage({ search: '?mode=careerAdv&seed=42' });
		const ctx = page.context;
		ctx.eval('const total = 20 * GravityGame.AUCTION_TICKS_PER_SEC; const sizes = ' + JSON.stringify(sizes) + ';' +
			'for (let t = 0, i = 0; t < total; i++) { const n = Math.min(sizes[i % sizes.length], total - t);' +
			' GravityGame.stepAuction(game.galaxy, n, auctionOptions()); t += n; }');
		return JSON.parse(ctx.eval('JSON.stringify({ clock: game.galaxy.auction.clockTicks, ' +
			'bot: game.galaxy.auction.botClockTicks, lots: game.galaxy.auction.lots.map(l => ' +
			'[l.planet, l.highBid, l.highBidder, l.bidCount, l.timerTicks]), ' +
			'history: game.galaxy.auction.history, purses: game.galaxy.actors.map(a => a.ledger.purse) })'));
	}
	const whole = result([20 * TPS]);
	assert.strictEqual(whole.clock, 20 * TPS);
	assert.deepStrictEqual(result([48]), whole, 'one large slice and many small slices yield the same auction');
	assert.deepStrictEqual(result([1, 7, 383, 13, 1000]), whole, 'uneven slices yield the same auction');
}

/* The auction clock: the opening runs on real seconds, the running career
 * adds one tick per step, and a replay needs only the stamped human acts. */
{
	const page = loadPage({ search: '?mode=careerAdv&seed=42' });
	const ctx = page.context;
	const ended = env => {
		for (let i = 0; i < 4000 && env.context.eval('careerActionReplay.active'); i++) {
			env.context.eval('playAcc = 0; stepGame(performance.now(), (240 + 0.25) * DT / playScale())');
		}
		return !env.context.eval('careerActionReplay.active');
	};
	const auctionJson = env => env.context.eval('JSON.stringify(game.galaxy.auction)');
	page.runFrames(20, 50);
	assert.strictEqual(ctx.eval('game.galaxy.auction.clockTicks'), TPS, 'a real second of opening is an auction second');
	const planet = ctx.eval('game.galaxy.auction.lots[0].planet');
	assert.strictEqual(ctx.eval('careerAct({ act: \'auctionBid\', planet: ' + planet + ' })'), true);
	page.runFrames(7, 50);
	const mid = ctx.eval('careerActionsPayload()');
	assert.strictEqual(mid.at, ctx.eval('game.galaxy.auction.clockTicks'), 'a copy in the opening carries its tick');
	assert.ok(mid.actions.length === 1 && mid.actions[0].act === 'auctionBid' && mid.actions[0].at === TPS,
		'the stamped human bid is the only input: ' + JSON.stringify(mid.actions));
	assert.ok(mid.events.some(e => e[1] === -1 && e[2] === 'lot'), 'listings are observed on the world row');
	assert.ok(mid.events.some(e => e[1] === 0 && e[2] === 'bid'), 'the human bid is observed');
	const midReplay = loadPage({ search: '?mode=careerAdv&seed=42' });
	assert.strictEqual(midReplay.context.eval('startCareerActionsReplay')(mid), true);
	midReplay.runFrames(1, 16);
	assert.strictEqual(midReplay.context.eval('careerActionReplay.active'), false);
	assert.match(midReplay.elements.get('careerMsg').textContent, /step 0 · every company history matches/);
	assert.strictEqual(auctionJson(midReplay), auctionJson(page), 'the replayed opening stops on the copied tick');

	assert.strictEqual(ctx.eval('careerAct({ act: \'auctionClose\' })'), true);
	const closeTick = ctx.eval('game.galaxy.auction.clockTicks');
	assert.strictEqual(ctx.eval('careerPaused'), true, 'the landed human holds the career after the opening');
	page.runFrames(40, 50);
	assert.strictEqual(ctx.eval('game.galaxy.auction.clockTicks'), closeTick, 'a paused career holds the auction clock');
	ctx.eval('setCareerPaused(false)');
	for (let i = 0; i < 4000 && ctx.eval('game.galaxy.auction.lots.length') === 0; i++) page.runFrames(1, 50);
	const listed = ctx.eval('careerHistory.filter(e => Array.isArray(e) && e[1] === CAREER_WORLD_SLOT && e[2] === \'lot\').at(-1)');
	assert.strictEqual(listed[0], GravityGame.AUCTION_NEXT_LOT_SEC * TPS,
		'the next lot opens 60 s at x4 after the close: on career step 28800');
	assert.strictEqual(ctx.eval('game.galaxy.auction.clockTicks'), closeTick + ctx.eval('game.clockSteps'),
		'one auction tick per career step');
	const next = ctx.eval('game.galaxy.auction.lots[0].planet');
	assert.strictEqual(ctx.eval('careerAct({ act: \'auctionBid\', planet: ' + next + ' })'), true,
		'the board takes bids while the career runs');
	page.runFrames(60, 50);
	const full = ctx.eval('careerActionsPayload()');
	assert.strictEqual(full.at, undefined, 'a copy after step 0 needs no auction tick');
	assert.ok(full.actions.some(a => a.act === 'auctionBid' && a.step > 0 && a.at === undefined));
	assert.ok(full.actions.every(a => a.type === 'act'), 'no per-frame auction records: ' +
		JSON.stringify(full.actions.map(a => a.type)));
	const fullReplay = loadPage({ search: '?mode=lab&seed=7' });
	fullReplay.elements.get('replayInput').value = ctx.CareerActions.encode(full);
	fullReplay.click('replayLoad');
	assert.strictEqual(fullReplay.elements.get('replayLoadNote').textContent, 'replay opened');
	assert.ok(ended(fullReplay), 'the replay reaches the copied step');
	assert.strictEqual(fullReplay.context.eval('careerActionReplay.skipped'), 0);
	assert.match(fullReplay.elements.get('careerMsg').textContent, /every company history matches/);
	assert.strictEqual(auctionJson(fullReplay), auctionJson(page), 'the running-career auction replays exactly');
	assert.strictEqual(fullReplay.context.eval('JSON.stringify(careerRecordingSnapshot().state.careers)'),
		ctx.eval('JSON.stringify(careerRecordingSnapshot().state.careers)'), 'company states match');
}

/* Waiting out the board: `wait · auction` fast-forwards the auction clock to
 * the next lot event (a `300 s` inactivity window is five real minutes of
 * held career clock otherwise), the career clock never moves, the finished
 * fast-forward is no recorded input, and a finished opening auto-pauses the
 * human seats when `pause at landing` is on. */
{
	const page = loadPage({ search: '?mode=careerAdv&seed=42' });
	const ctx = page.context;
	const get = code => vm.runInContext(code, ctx);
	page.runFrames(10, 50);
	const goal = get('auctionNextEventGoal()');
	const clock = get('game.galaxy.auction.clockTicks');
	assert.strictEqual(goal.kind, 'next', 'an open lot gives a timed target');
	assert.strictEqual(goal.until - clock, get('Math.min(...game.galaxy.auction.lots.map(l => l.timerTicks))'),
		'the target is the earliest lot close');
	assert.strictEqual(get("$('careerWait').disabled"), false, 'wait is enabled while the opening holds');
	assert.strictEqual(get("$('careerWait').textContent"), 'wait · auction');
	assert.strictEqual(get("careerAct({act: 'wait'})"), true, 'wait starts the auction fast-forward');
	assert.strictEqual(get('careerWaitAnim.kind'), 'auction');
	page.runFrames(2, 50);
	assert.match(page.elements.get('careerWait').textContent, /^auction · \d+ %$/);
	assert.match(page.elements.get('careerWaitInfo').textContent, /auction fast-forward/);
	page.runFrames(300, 50);
	assert.strictEqual(get('careerWaitBusy()'), false, 'the fast-forward finishes');
	assert.strictEqual(get('game.clockSteps'), 0, 'the career clock never moved');
	assert.ok(get('game.galaxy.auction.clockTicks') >= goal.until, 'the auction clock reached the event');
	assert.strictEqual(ctx.eval('careerActionsPayload()').actions.filter(a => a.act === 'wait').length, 0,
		'fast-forwarded auction time records no input');
	assert.strictEqual(get("careerAct({act: 'auctionClose'})"), true);
	assert.strictEqual(get('careerAuctionActive()'), false);
	assert.strictEqual(get('careerPaused'), true, 'finishing auto-pauses the human (pause at landing on)');
	assert.strictEqual(get('slotPaused[0]'), true);

	const off = loadPage({ search: '?mode=careerAdv&seed=42', storage: { 'gravity.pauseOnLanding': '0' } });
	const offCtx = off.context;
	assert.strictEqual(vm.runInContext('pauseOnLanding', offCtx), false);
	vm.runInContext("careerAct({act: 'auctionClose'})", offCtx);
	assert.strictEqual(vm.runInContext('careerPaused', offCtx), false, 'the setting off starts the clock');
	off.runFrames(5, 50);
	assert.ok(vm.runInContext('game.clockSteps', offCtx) > 0, 'the career clock runs');
}

/* A recording that ended inside the opening replays to its verdict and then
 * freezes: the idle lot countdown must not keep ticking in real seconds. */
{
	const page = loadPage({ search: '?mode=careerAdv&seed=42' });
	const ctx = page.context;
	page.runFrames(10, 50);
	const mid = vm.runInContext('careerActionsPayload()', ctx);
	assert.strictEqual(mid.steps, 0);
	assert.ok(mid.at > 0, 'the copy in the opening carries its tick');
	const replayPage = loadPage({ search: '?mode=lab&seed=7' });
	const rCtx = replayPage.context;
	assert.strictEqual(vm.runInContext('startCareerActionsReplay', rCtx)(mid), true);
	replayPage.runFrames(4, 16);
	assert.strictEqual(vm.runInContext('careerActionReplay.active', rCtx), false);
	assert.match(replayPage.elements.get('careerMsg').textContent, /history matches/);
	assert.strictEqual(vm.runInContext('careerAuctionActive()', rCtx), true, 'the recording ended inside the opening');
	const frozen = vm.runInContext('game.galaxy.auction.clockTicks', rCtx);
	replayPage.runFrames(60, 50);
	assert.strictEqual(vm.runInContext('game.galaxy.auction.clockTicks', rCtx), frozen,
		'no real-second auction tick after the verdict');
	assert.strictEqual(vm.runInContext('careerPaused', rCtx), true, 'the verdict stands on a frozen world');
}

/* Non-blocking pass/settle: waits for unscanned open lots at 30 ms/frame,
 * holds the opening auction clock while pending, and executes immediately once
 * open lots are scanned or during replay. */
{
	const settlePage = loadPage({ search: '?mode=careerAdv&seed=42' });
	const sCtx = settlePage.context;
	const get = code => vm.runInContext(code, sCtx);
	get('ensureExplorerScan(true)');
	assert.strictEqual(get('AUCTION_SETTLE_BUDGET_MS'), 30, 'non-blocking settle uses 30 ms/frame budget');
	assert.strictEqual(get('openLotsScanned()'), false, 'fresh opening has unscanned open lots');
	const beforeTick = get('game.galaxy.auction.clockTicks');
	const beforeLots = get('game.galaxy.auction.lots.map(l => l.planet).join(",")');
	assert.strictEqual(get("careerAct({ act: 'auctionSettle' })"), true, 'auctionSettle queues while open lots are unscanned');
	assert.strictEqual(get('pendingAuctionSettle && pendingAuctionSettle.act'), 'auctionSettle');
	assert.strictEqual(get('game.galaxy.auction.lots.map(l => l.planet).join(",")'), beforeLots,
		'unscanned settle does not resolve synchronously');
	assert.strictEqual(get('game.galaxy.auction.clockTicks'), beforeTick, 'clock held while settling');
	assert.match(settlePage.elements.get('careerAuction').innerHTML, /settling…/);
	assert.match(settlePage.elements.get('careerAuction').innerHTML, /data-act="auctionSettle"[^>]*disabled/);
	for (let i = 0; i < 60 && get('pendingAuctionSettle !== null'); i++) settlePage.runFrames(1, 50);
	assert.strictEqual(get('pendingAuctionSettle'), null, 'pending settle finishes once open lots are scanned');
	assert.strictEqual(get('careerActionsPayload().actions.filter(a => a.act === "auctionSettle").length'), 1,
		'deferred settle records exactly one auctionSettle action');
	/* Already-scanned open lots settle synchronously */
	assert.strictEqual(get('openLotsScanned()'), true);
	if (get('careerAuctionActive()')) {
		assert.strictEqual(get("careerAct({ act: 'auctionPass' })"), true);
		assert.strictEqual(get('pendingAuctionSettle'), null, 'scanned auctionPass executes synchronously');
	}
	/* Leading-bid refusal on auctionPass still refuses immediately while unscanned */
	const passPage = loadPage({ search: '?mode=careerAdv&seed=42' });
	const pCtx = passPage.context;
	const pGet = code => vm.runInContext(code, pCtx);
	pGet('ensureExplorerScan(true)');
	const firstLot = pGet('game.galaxy.auction.lots[0].planet');
	assert.strictEqual(pGet('careerAct({ act: "auctionBid", planet: ' + firstLot + ' })'), true);
	assert.strictEqual(pGet('openLotsScanned()'), false);
	assert.strictEqual(pGet("careerAct({ act: 'auctionPass' })"), false, 'leading lot still blocks auctionPass immediately');
	assert.strictEqual(pGet('pendingAuctionSettle'), null);
}

console.log('EXPLORER AUCTION TEST OK');
