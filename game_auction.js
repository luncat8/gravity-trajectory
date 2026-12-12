/*
 * Pre-start planet rights auction (`0.8.21` §3): settled-only planet pool
 * ordered low-G first, `N`-at-a-time lots until every company owns a planet
 * then `1` lot at a time, `1.0 × EMC-1` floor, `+0.10` cr step, `5–20×`
 * gravity Buy-Now curve, `300 s / 10 s / 5 s` inactivity timers, rotating
 * turn priority, deterministic bot valuation over `ExplorerScan`, and
 * `EMC-1 + SP-1 + BAT-1` installation on every won planet. After the opening
 * the remaining pool opens one lot at a time, `60 s` after the previous one.
 *
 * Time runs on an integer auction clock, so any slicing of the same span
 * gives the same auction and a replay needs no frame times: one tick is one
 * career step at the ×4 pace the economy is priced at (`DT / 4` real s). The
 * opening, with the career clock held at 0, turns real seconds into ticks;
 * the running career adds one tick per step.
 *
 * Part of GravityGame (load order: PARTS in gravity_game.js).
 */
(typeof module !== 'undefined' && module.exports
	? attach => { module.exports = attach; }
	: attach => globalThis.GravityGame.part('game_auction.js', attach)
)(function (GravityGame, inner) {
	'use strict';
	const {
		OrbitWorld, OrbitTech, CHEAT_COMMUNISM, round2, fitPad,
		syncCareerNetwork, starWorld, emptyWorld, freeFlyOn, negativeBalanceLaunchOn
	} = inner;

	const AUCTION_BID_STEP = 0.10;
	const AUCTION_TICKS_PER_SEC = 480;
	const AUCTION_TIMER_OPEN_SEC = 300;
	const AUCTION_TIMER_TWO_SEC = 10;
	const AUCTION_TIMER_FAST_SEC = 5;
	const AUCTION_NEXT_LOT_SEC = 60;
	const OPEN_TICKS = AUCTION_TIMER_OPEN_SEC * AUCTION_TICKS_PER_SEC;
	const TWO_TICKS = AUCTION_TIMER_TWO_SEC * AUCTION_TICKS_PER_SEC;
	const FAST_TICKS = AUCTION_TIMER_FAST_SEC * AUCTION_TICKS_PER_SEC;
	const NEXT_LOT_TICKS = AUCTION_NEXT_LOT_SEC * AUCTION_TICKS_PER_SEC;
	/* a bot bidding round every 0.8 s */
	const BOT_TICKS = 384;
	const AUCTION_SALT = 0x455320;

	/* Base starter rail cost `K = EMC-1.buildCost` (3.04 cr at padScale 1),
	 * scaled by `padScaleOf()` (never zeroed by communism so auction quotes stay
	 * finite; communism-mode careers pay 0 on award if enabled). */
	function auctionBaseCost() {
		return round2(OrbitTech.CATAPULTS[0].buildCost * GravityGame.padScaleOf());
	}

	/* Piecewise-smooth Buy-Now multiplier in [5 × K, 20 × K] (`0.8.21` §3):
	 *   g <= 0.6  -> 20 × K
	 *   g = 1.0   -> 12 × K
	 *   g >= 2.5  ->  5 × K */
	function auctionBuyNowFactor(g) {
		if (!Number.isFinite(g) || g <= 0.6) return 20;
		if (g <= 1.0) return 20 - ((g - 0.6) / 0.4) * 8;
		if (g < 2.5) return 12 - ((g - 1.0) / 1.5) * 7;
		return 5;
	}

	function auctionBuyNowPrice(g, baseCost) {
		const K = baseCost === undefined ? auctionBaseCost() : baseCost;
		return round2(K * auctionBuyNowFactor(g));
	}

	/* a lot's inactivity close window in ticks, by its bid count */
	function auctionWindowTicks(bidCount, allHumansPassed) {
		if (allHumansPassed || bidCount >= 3) return FAST_TICKS;
		return bidCount === 2 ? TWO_TICKS : OPEN_TICKS;
	}

	/* what the auction did, for the page's observed history: `kind`, the
	 * company index (-1 for the board itself) and the lot */
	function auctionEvent(kind, actor, lot) {
		if (GravityGame.onAuctionEvent) GravityGame.onAuctionEvent(kind, actor, lot);
	}

	function createAuctionRecord() {
		return {
			active: false,
			done: false,
			opening: true,
			clockTicks: 0,
			nextLotTicks: 0,
			roundSerial: 0,
			botClockTicks: 0,
			queue: [],
			cursor: 0,
			lots: [],
			history: [],
			passed: [],
			withdrawn: []
		};
	}

	function companyWonCount(auction, actorIndex) {
		let count = 0;
		for (let i = 0; i < auction.history.length; i++) {
			if (auction.history[i].winner === actorIndex) count++;
		}
		return count;
	}

	function everyCompanyHasPlanet(galaxy, auction) {
		const n = galaxy.actors.length;
		if (n === 0) return true;
		for (let i = 0; i < n; i++) {
			if (galaxy.actors[i].hq < 0 && companyWonCount(auction, i) === 0) return false;
		}
		return true;
	}

	function createLot(planet, g, baseCost) {
		const floor = round2(baseCost);
		const buyNow = Math.max(floor, auctionBuyNowPrice(g, baseCost));
		return {
			planet,
			grav: round2(g),
			floorPrice: floor,
			buyNowPrice: buyNow,
			highBid: 0,
			highBidder: -1,
			bidCount: 0,
			timerTicks: OPEN_TICKS,
			windowTicks: OPEN_TICKS
		};
	}

	function allHumansPassed(auction, humanMask) {
		if (!humanMask) return true;
		for (let i = 0; i < auction.passed.length; i++) {
			if ((humanMask & (1 << i)) && !auction.passed[i]) return false;
		}
		return true;
	}

	function refillLots(galaxy, auction, strengths, humanMask) {
		if (!auction.active) return;
		if (!auction.opening && auction.nextLotTicks > 0) return;
		const n = Math.max(1, galaxy.actors.length);
		const phaseSingle = everyCompanyHasPlanet(galaxy, auction);
		if (phaseSingle && auction.lots.length > 0) return;
		const targetOpen = !auction.opening || phaseSingle ? 1 : n;
		const K = auctionBaseCost();
		while (auction.lots.length < targetOpen && auction.cursor < auction.queue.length) {
			const p = auction.queue[auction.cursor++];
			if (GravityGame.claimOwner(galaxy, p) >= 0) continue;
			const g = strengths ? strengths[p] : GravityGame.planetGravity(galaxy.seed, p);
			const lot = createLot(p, g, K);
			lot.windowTicks = auctionWindowTicks(0, allHumansPassed(auction, humanMask));
			lot.timerTicks = lot.windowTicks;
			auction.lots.push(lot);
			auctionEvent('lot', -1, lot);
		}
		if (auction.lots.length === 0 && auction.cursor >= auction.queue.length) {
			auction.active = false;
			auction.done = true;
		}
	}

	/*Eligible settled planets ordered low-G first, then Capital distance, then
	 * seeded tie-break (`0.8.21` §3). */
	function buildAuctionQueue(galaxy, trade, mask, strengths, scan) {
		if (scan && Array.isArray(scan.candidates) && scan.candidates.length > 0) {
			return scan.candidates
				.filter(c => GravityGame.claimOwner(galaxy, c.planet) < 0)
				.map(c => c.planet);
		}
		const market = galaxy.market;
		const world = trade && trade.world;
		const seed = world ? (world.seed >>> 0) : (galaxy.seed >>> 0);
		const capPlanet = market && market.capitalPlanet >= 0
			? market.capitalPlanet : (world ? world.capitalPlanet : -1);
		const arfPlanet = market && market.arfPlanet >= 0
			? market.arfPlanet : (world ? world.arfPlanet : -1);
		const list = [];
		const limit = world ? world.planetCount : OrbitWorld.PLANETS;
		for (let p = 0; p < limit; p++) {
			if (mask && !mask[p]) continue;
			if (p === capPlanet || p === arfPlanet) continue;
			if (market && (market.star[p] || market.empty[p])) continue;
			if (GravityGame.claimOwner(galaxy, p) >= 0) continue;
			const g = strengths ? strengths[p] : GravityGame.planetGravity(seed, p);
			let dist = 0;
			if (trade && capPlanet >= 0) {
				let dx = trade.planetX[p] - trade.planetX[capPlanet];
				let dy = trade.planetY[p] - trade.planetY[capPlanet];
				if (world && world.periodic) {
					dx = GravityGame.GravitySim
						? GravityGame.GravitySim.minImage(dx, world.width) : dx;
					dy = GravityGame.GravitySim
						? GravityGame.GravitySim.minImage(dy, world.height) : dy;
				}
				dist = Math.hypot(dx, dy);
			}
			list.push({ p, g, dist });
		}
		list.sort((a, b) => {
			if (Math.abs(a.g - b.g) > 1e-6) return a.g - b.g;
			if (Math.abs(a.dist - b.dist) > 1e-3) return a.dist - b.dist;
			return OrbitWorld.hashBits(seed, a.p, 0x455310) -
				OrbitWorld.hashBits(seed, b.p, 0x455310) || (a.p - b.p);
		});
		return list.map(x => x.p);
	}

	function startAuction(galaxy, trade, mask, strengths, scan, humanMask) {
		/* a practice run has no rights to buy (0.8.22 §3.2) */
		if (freeFlyOn()) return null;
		const auction = galaxy.auction || (galaxy.auction = createAuctionRecord());
		auction.active = true;
		auction.done = false;
		auction.opening = true;
		auction.clockTicks = 0;
		auction.nextLotTicks = 0;
		auction.roundSerial = 0;
		auction.botClockTicks = 0;
		auction.queue = buildAuctionQueue(galaxy, trade, mask, strengths, scan);
		auction.cursor = 0;
		auction.lots = [];
		auction.history = [];
		auction.passed = new Array(galaxy.actors.length).fill(false);
		auction.withdrawn = new Array(galaxy.actors.length).fill(false);
		refillLots(galaxy, auction, strengths, humanMask === undefined ? 1 : humanMask);
		return auction;
	}

	/* Ticks until the board next changes on its own: the earliest lot close,
	 * or the next listing while the pool waits. The page's `wait · auction`
	 * fast-forwards exactly this span, so an idle human never sits through a
	 * `300 s` inactivity window; bot rounds alone are not a board event. */
	function auctionNextEventTicks(auction) {
		if (!auction || !auction.active) return 0;
		let next = Infinity;
		for (let i = 0; i < auction.lots.length; i++) {
			const timer = Math.max(0, auction.lots[i].timerTicks);
			if (timer < next) next = timer;
		}
		if (!auction.opening && auction.lots.length === 0 &&
			auction.cursor < auction.queue.length) {
			next = Math.min(next, Math.max(0, auction.nextLotTicks));
		}
		return next === Infinity ? 0 : Math.floor(next);
	}

	/* Total already committed on open lots where `actorIndex` is the high bidder */
	function auctionCommitted(galaxy, actorIndex, excludePlanet) {
		const auction = galaxy && galaxy.auction;
		if (!auction || !auction.active) return 0;
		let sum = 0;
		for (let i = 0; i < auction.lots.length; i++) {
			const lot = auction.lots[i];
			if (lot.planet === excludePlanet) continue;
			if (lot.highBidder === actorIndex && lot.highBid > 0) sum += lot.highBid;
		}
		return round2(sum);
	}

	function auctionAvailablePurse(career, excludePlanet) {
		if (!career) return 0;
		if (career.cheat === CHEAT_COMMUNISM || negativeBalanceLaunchOn()) return 1e9;
		return round2(Math.max(0, career.ledger.purse -
			auctionCommitted(career.galaxy, career.index, excludePlanet)));
	}

	function auctionMinNextBid(lot) {
		if (!lot) return Infinity;
		return lot.bidCount === 0
			? lot.floorPrice
			: round2(Math.min(lot.buyNowPrice, lot.highBid + AUCTION_BID_STEP));
	}

	function hasWinner(galaxy, lot) {
		return lot.highBidder >= 0 && lot.highBidder < galaxy.actors.length;
	}

	/* The leader pays its bid and gets `EMC-1 + SP-1 + BAT-1` on the planet
	 * (`0.8.21` §3 & §10); its first won planet becomes its `hq`, natural
	 * gravity kept. */
	function awardLot(galaxy, auction, lot) {
		const index = lot.highBidder;
		const winner = galaxy.actors[index];
		const paid = winner.cheat === CHEAT_COMMUNISM ? 0 : lot.highBid;
		winner.ledger.purse = negativeBalanceLaunchOn()
			? round2(winner.ledger.purse - paid)
			: round2(Math.max(0, winner.ledger.purse - paid));
		winner.buildSpent = round2((winner.buildSpent || 0) + paid);
		fitPad(winner, lot.planet, OrbitTech.CATAPULTS[0],
			OrbitTech.PANELS[0], OrbitTech.BATTERIES[0]);
		if (winner.hq < 0) {
			winner.hq = lot.planet;
			if (Array.isArray(galaxy.mapSeats) && index < galaxy.mapSeats.length) {
				galaxy.mapSeats[index] = lot.planet;
			}
		}
		syncCareerNetwork(winner);
		inner.checkEnded(winner);
		auction.history.push({
			planet: lot.planet, grav: lot.grav, winner: index, price: lot.highBid, bids: lot.bidCount
		});
		auctionEvent('won', index, lot);
	}

	/* Close lot `lotIndex`: the leader wins it, an unbid lot leaves unsold. */
	function settleLot(galaxy, lotIndex, strengths, humanMask, deferRefill) {
		const auction = galaxy.auction;
		const lot = auction.lots[lotIndex];
		auction.lots.splice(lotIndex, 1);
		if (hasWinner(galaxy, lot)) awardLot(galaxy, auction, lot);
		else {
			auction.history.push({ planet: lot.planet, grav: lot.grav, winner: -1, price: 0, bids: 0 });
			auctionEvent('unsold', -1, lot);
		}
		/* Reset pass flags when new single-lot rounds open after board transition */
		if (auction.lots.length === 0) {
			for (let i = 0; i < auction.passed.length; i++) {
				auction.passed[i] = Boolean(auction.withdrawn && auction.withdrawn[i]);
			}
		}
		if (!auction.opening && auction.lots.length === 0 && auction.cursor < auction.queue.length) {
			auction.nextLotTicks = NEXT_LOT_TICKS;
		}
		if (!deferRefill) refillLots(galaxy, auction, strengths, humanMask);
	}

	function auctionBidRefusal(career, planet, amount) {
		if (freeFlyOn()) return 'no auction in a practice';
		const galaxy = career && career.galaxy;
		const auction = galaxy && galaxy.auction;
		if (!auction || !auction.active) return 'auction closed';
		if (auction.withdrawn && auction.withdrawn[career.index]) return 'already passed the auction';
		if (starWorld(career, planet) || emptyWorld(career, planet)) return 'not an auctionable planet';
		const lot = auction.lots.find(l => l.planet === planet);
		if (!lot) return 'planet is not on the block';
		const minBid = auctionMinNextBid(lot);
		const bid = amount === undefined ? minBid : round2(amount);
		if (lot.highBidder === career.index && bid < lot.buyNowPrice - 1e-9) {
			return 'already leading this lot';
		}
		if (bid + 1e-9 < minBid) return 'minimum bid is ' + minBid.toFixed(2);
		const capped = Math.min(bid, lot.buyNowPrice);
		if (auctionAvailablePurse(career, planet) + 1e-9 < capped) return 'purse too small';
		return '';
	}

	function placeAuctionBid(career, planet, amount, strengths, humanMask) {
		const refusal = auctionBidRefusal(career, planet, amount);
		if (refusal) return false;
		const galaxy = career.galaxy;
		const auction = galaxy.auction;
		const idx = auction.lots.findIndex(l => l.planet === planet);
		if (idx < 0) return false;
		const lot = auction.lots[idx];
		const minBid = auctionMinNextBid(lot);
		const rawBid = amount === undefined ? minBid : round2(amount);
		const bid = Math.min(lot.buyNowPrice, Math.max(minBid, rawBid));
		lot.highBid = bid;
		lot.highBidder = career.index;
		lot.bidCount += 1;
		auction.passed[career.index] = false;
		auctionEvent('bid', career.index, lot);
		if (bid >= lot.buyNowPrice - 1e-9) {
			settleLot(galaxy, idx, strengths, humanMask);
			return true;
		}
		lot.windowTicks = auctionWindowTicks(lot.bidCount, allHumansPassed(auction, humanMask));
		lot.timerTicks = lot.windowTicks;
		return true;
	}

	function passAuction(career, strengths, humanMask) {
		const galaxy = career && career.galaxy;
		const auction = galaxy && galaxy.auction;
		if (!auction || !auction.active) return false;
		auction.passed[career.index] = true;
		if (allHumansPassed(auction, humanMask)) {
			for (let i = 0; i < auction.lots.length; i++) {
				const lot = auction.lots[i];
				if (lot.timerTicks > FAST_TICKS) {
					lot.timerTicks = FAST_TICKS;
					lot.windowTicks = FAST_TICKS;
				}
			}
		}
		return true;
	}

	/* End the opening: leaders win their lots, unbid lots go back to the
	 * queue, and the rest of the pool follows one lot at a time. */
	function closeAuction(galaxy, strengths, humanMask) {
		const auction = galaxy && galaxy.auction;
		if (!auction || !auction.active) return false;
		while (auction.lots.length > 0) {
			const lot = auction.lots.shift();
			if (hasWinner(galaxy, lot)) awardLot(galaxy, auction, lot);
			else {
				auction.queue.push(lot.planet);
				auctionEvent('requeued', -1, lot);
			}
		}
		auction.opening = false;
		auction.nextLotTicks = NEXT_LOT_TICKS;
		auction.passed.fill(false);
		auction.withdrawn.fill(false);
		if (auction.cursor >= auction.queue.length) {
			auction.active = false;
			auction.done = true;
		}
		auctionEvent('close', -1, null);
		return true;
	}

	/* Deterministic bot valuation for `lot` using `ExplorerScan` + persona/seed
	 * jitter (`0.8.21` §3). Ensures `lot.planet`'s scan passes are complete on
	 * demand so bot bids never depend on wall-clock background scan progress. */
	function botLotMaxBid(career, lot, scan) {
		const K = lot.floorPrice;
		const g = lot.grav;
		const entry = scan
			? (typeof scan.ensurePlanet === 'function'
				? scan.ensurePlanet(lot.planet) : scan.entryFor(lot.planet))
			: null;
		const reachBonus = entry
			? Math.min(1.6, entry.settledReachCount * 0.22 + entry.flybyCount * 0.05 +
				(entry.escapeBearings > 0 ? 0.25 : -0.8))
			: 0.35;
		const distPenalty = entry && Number.isFinite(entry.distCapital)
			? Math.min(0.45, entry.distCapital / 4200) : 0.15;
		const gravQuality = Math.max(0, 2.3 - g) / 1.8; // ~1.0 at g=0.5, ~0.72 at g=1.0, 0 at g>=2.3
		const jitter = (OrbitWorld.hash01(career.seed >>> 0, lot.planet, AUCTION_SALT) - 0.5) * 0.28;
		const personaBoost = career.character === 'builder' ? 0.22
			: career.character === 'racer' ? -0.08 : 0;

		/* How many planets does this bot already own or lead on the board? */
		const galaxy = career.galaxy;
		const auction = galaxy.auction;
		let ownedOrLeading = career.padCount;
		for (let i = 0; i < auction.lots.length; i++) {
			if (auction.lots[i].planet !== lot.planet &&
				auction.lots[i].highBidder === career.index) {
				ownedOrLeading += 1;
			}
		}

		const mult = 0.85 + gravQuality * 1.15 + reachBonus * 0.45 - distPenalty + personaBoost + jitter;
		let willing = round2(K * mult);
		if (ownedOrLeading === 0) {
			/* Needs a first HQ: willing to bid up to ~2.1×K (leaving >= ~2.5 cr) on
			 * good worlds, and at least floor on any escapable world <= 1.8g */
			if (g <= 1.85 && (!entry || entry.escapeBearings > 0)) {
				willing = Math.max(willing, K);
			}
			const reserve = 1.80;
			const maxAfford = round2(Math.max(0, auctionAvailablePurse(career, lot.planet) - reserve));
			return Math.min(lot.buyNowPrice, willing, maxAfford);
		}
		/* Secondary planets: stricter value bar & healthy operating reserve */
		if (g > 1.35 || ownedOrLeading >= 2) willing = round2(willing * 0.72);
		const reserve = 2.60;
		const maxAfford = round2(Math.max(0, auctionAvailablePurse(career, lot.planet) - reserve));
		if (willing < K) return 0;
		return Math.min(lot.buyNowPrice, willing, maxAfford);
	}

	function stepBotsOnce(galaxy, scan, strengths, botMask, humanMask) {
		const auction = galaxy.auction;
		if (!auction || !auction.active || auction.lots.length === 0) return false;
		const n = galaxy.actors.length;
		if (n === 0) return false;
		const startSeat = auction.roundSerial % n;
		auction.roundSerial += 1;
		for (let off = 0; off < n; off++) {
			const seat = (startSeat + off) % n;
			if (!(botMask & (1 << seat))) continue;
			const actor = galaxy.actors[seat];
			if (!actor) continue;
			/* Evaluate open lots and bid on the highest-surplus lot */
			let bestLot = null;
			let bestBid = 0;
			let bestSurplus = 1e-9;
			for (let j = 0; j < auction.lots.length; j++) {
				const lot = auction.lots[j];
				if (lot.highBidder === seat) continue;
				const nextBid = auctionMinNextBid(lot);
				const maxBid = botLotMaxBid(actor, lot, scan);
				if (maxBid + 1e-9 < nextBid) continue;
				const surplus = maxBid - nextBid;
				if (surplus > bestSurplus) {
					bestSurplus = surplus;
					bestLot = lot;
					bestBid = nextBid;
				}
			}
			if (bestLot) {
				placeAuctionBid(actor, bestLot.planet, bestBid, strengths, humanMask);
				return true;
			}
		}
		return false;
	}

	function anyHumanActionableOnBoard(galaxy, auction, humanMask) {
		for (let s = 0; s < galaxy.actors.length; s++) {
			if (!(humanMask & (1 << s))) continue;
			if (auction.passed[s]) continue;
			const actor = galaxy.actors[s];
			for (let j = 0; j < auction.lots.length; j++) {
				const lot = auction.lots[j];
				if (lot.highBidder === s) return true;
				if (auctionAvailablePurse(actor, lot.planet) + 1e-9 >= auctionMinNextBid(lot)) {
					return true;
				}
			}
		}
		return false;
	}

	function fastSettleWhenHumansIdle(galaxy, auction, scan, strengths, botMask, humanMask) {
		if (!auction.active || !auction.opening || auction.lots.length === 0) return false;
		if (anyHumanActionableOnBoard(galaxy, auction, humanMask)) return false;
		let guard = 0;
		while (guard++ < 64 && stepBotsOnce(galaxy, scan, strengths, botMask, humanMask)) {}
		return closeAuction(galaxy, strengths, humanMask);
	}

	/* Withdraw one player without forfeiting an outstanding bid. */
	function passAuctionPlayer(career, opts) {
		const galaxy = career && career.galaxy;
		const auction = galaxy && galaxy.auction;
		if (!auction || !auction.active || (auction.withdrawn && auction.withdrawn[career.index])) return false;
		if (auction.lots.some(lot => lot.highBidder === career.index)) return false;
		if (!auction.withdrawn) auction.withdrawn = new Array(galaxy.actors.length).fill(false);
		auction.withdrawn[career.index] = true;
		const humanMask = opts && opts.humanMask !== undefined ? opts.humanMask : 1;
		const botMask = opts && opts.botMask !== undefined ? opts.botMask : ~1;
		const strengths = opts && opts.strengths || null;
		passAuction(career, strengths, humanMask);
		fastSettleWhenHumansIdle(galaxy, auction, opts && opts.scan || null, strengths, botMask, humanMask);
		return true;
	}

	/* Advance the auction by `ticks` whole ticks in exact event order (next
	 * bot round, earliest lot expiry, next lot), so any slicing of the same
	 * span gives the same auction. A call never runs past the end of the
	 * opening: the running career advances it from there. */
	function stepAuction(galaxy, ticks, opts) {
		const auction = galaxy && galaxy.auction;
		if (!auction || !auction.active || !(ticks >= 1)) return false;
		const scan = opts && opts.scan ? opts.scan : null;
		const strengths = opts && opts.strengths ? opts.strengths : null;
		const botMask = opts && opts.botMask !== undefined ? opts.botMask : ~1;
		const humanMask = opts && opts.humanMask !== undefined ? opts.humanMask : 1;
		const opening = auction.opening;
		let rem = Math.floor(ticks);
		let changed = false;
		while (auction.active && auction.opening === opening && rem > 0) {
			const nextBot = botMask ? BOT_TICKS - auction.botClockTicks : Infinity;
			let nextExp = Infinity;
			for (let i = 0; i < auction.lots.length; i++) {
				if (auction.lots[i].timerTicks < nextExp) nextExp = auction.lots[i].timerTicks;
			}
			const nextLot = !auction.opening && auction.lots.length === 0 ? auction.nextLotTicks : Infinity;
			const slice = Math.max(0, Math.min(rem, nextBot, nextExp, nextLot));
			rem -= slice;
			auction.clockTicks += slice;
			if (botMask) auction.botClockTicks += slice;
			if (nextLot !== Infinity) auction.nextLotTicks -= slice;
			for (let i = 0; i < auction.lots.length; i++) auction.lots[i].timerTicks -= slice;
			if (nextLot !== Infinity && auction.nextLotTicks <= 0) {
				refillLots(galaxy, auction, strengths, humanMask);
				changed = true;
			}
			if (botMask && auction.botClockTicks >= BOT_TICKS) {
				auction.botClockTicks -= BOT_TICKS;
				if (stepBotsOnce(galaxy, scan, strengths, botMask, humanMask)) changed = true;
			}
			if (auction.active && auction.lots.length > 0) {
				let expired = false;
				for (let i = 0; i < auction.lots.length;) {
					if (auction.lots[i].timerTicks > 0) { i++; continue; }
					settleLot(galaxy, i, strengths, humanMask, true);
					expired = true;
					changed = true;
				}
				if (expired) refillLots(galaxy, auction, strengths, humanMask);
			}
			if (fastSettleWhenHumansIdle(galaxy, auction, scan, strengths, botMask, humanMask)) {
				changed = true;
			}
		}
		return changed;
	}

	/* Instantly settle current open lot(s) when human clicks "settle / skip lot" */
	function settleCurrentAuctionBoard(galaxy, opts) {
		const auction = galaxy && galaxy.auction;
		if (!auction || !auction.active || auction.lots.length === 0) return false;
		const scan = opts && opts.scan ? opts.scan : null;
		const strengths = opts && opts.strengths ? opts.strengths : null;
		const botMask = opts && opts.botMask !== undefined ? opts.botMask : ~1;
		const humanMask = opts && opts.humanMask !== undefined ? opts.humanMask : 1;
		for (let s = 0; s < galaxy.actors.length; s++) {
			if (humanMask & (1 << s)) auction.passed[s] = true;
		}
		let guard = 0;
		while (auction.active && guard++ < 96 &&
			stepBotsOnce(galaxy, scan, strengths, botMask, humanMask)) {}
		const snapshotLots = auction.lots.slice();
		for (let k = 0; k < snapshotLots.length; k++) {
			const idx = auction.lots.indexOf(snapshotLots[k]);
			if (idx >= 0) settleLot(galaxy, idx, strengths, humanMask, true);
		}
		refillLots(galaxy, auction, strengths, humanMask);
		return true;
	}

	Object.assign(GravityGame, {
		AUCTION_BID_STEP,
		AUCTION_TICKS_PER_SEC,
		AUCTION_TIMER_OPEN_SEC,
		AUCTION_TIMER_TWO_SEC,
		AUCTION_TIMER_FAST_SEC,
		AUCTION_NEXT_LOT_SEC,
		onAuctionEvent: null,
		auctionBaseCost,
		auctionBuyNowFactor,
		auctionBuyNowPrice,
		auctionWindowTicks,
		createAuctionRecord,
		startAuction,
		auctionNextEventTicks,
		auctionCommitted,
		auctionAvailablePurse,
		auctionMinNextBid,
		auctionBidRefusal,
		placeAuctionBid,
		passAuction,
		passAuctionPlayer,
		settleCurrentAuctionBoard,
		closeAuction,
		botLotMaxBid,
		stepAuction
	});
	Object.assign(inner, {
		createAuctionRecord,
		startAuction
	});
});
