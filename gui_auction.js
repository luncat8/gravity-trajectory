/*
 * Planet rights auction UI & sliced candidate-scan driver (`0.8.21` §2 & §3):
 *   - Runs `ExplorerScan` in bounded frame slices (`<= 4 ms` per frame)
 *   - Renders the live auction board inside `#careerAuction` during the paused opening and the running career
 *   - Handles human Bid (+0.10 / floor), Buy Now, Pass / Settle Lot, Preview
 *     best launch trajectory, and Skip / Finish Opening, recording deterministic
 *     `CareerActions` entries so action replays and full saves match bit-for-bit
 *
 * Part of the gui family: flat global script, no IIFE, no build, file:// friendly.
 */

'use strict';

let explorerScanState = null;
const AUCTION_SCAN_BUDGET_MS = 3.5;
const careerAuctionEl = $('careerAuction');

function auctionEnabledForRun() {
	if (!careerRule()) return false;
	if (careerAdvRule()) return game.auction !== false;
	return Boolean(game.auction && game.startMode === GravityGame.START_CAPITAL);
}

function careerAuctionActive() {
	return Boolean(careerRule() && game.galaxy && game.galaxy.auction &&
		game.galaxy.auction.active && game.galaxy.auction.opening);
}

function auctionMasks() {
	let botMask = 0;
	let humanMask = 0;
	const n = game.galaxy ? game.galaxy.actors.length : 0;
	for (let s = 0; s < n; s++) {
		if (slotIsBot(s)) botMask |= 1 << s;
		else humanMask |= 1 << s;
	}
	return { botMask, humanMask };
}

function ensureExplorerScan(fresh) {
	if (!careerRule() || !tradeSim || !tradeSim.world) return null;
	if (!fresh && explorerScanState) return explorerScanState;
	explorerScanState = ExplorerScan.create({
		trade: tradeSim,
		world: tradeSim.world,
		market: game.market,
		mask: planetMask,
		sim: cargoSim,
		strengths: mode === MODE_PORTS ? portPlanetStrength : planetStrength,
		fresh: Boolean(fresh)
	});
	return explorerScanState;
}

function focusAuctionPanel() {
	if (!careerAuctionActive()) return;
	if (careerHudEl && careerHudEl.classList.contains('folded')) {
		setPanelFold(careerFoldBtn, careerHudEl, false);
	}
	if (leftHudEl) leftHudEl.scrollTop = 0;
}

function initCareerAuction() {
	explorerScanState = null;
	if (!careerAdvRule() && !game.explorerRoster && !auctionEnabledForRun()) return;
	const scan = ensureExplorerScan(true);
	/* Run one fast synchronous slice so top low-G lots already carry reach
	 * metrics on frame 0 without stalling the main thread */
	if (scan) scan.step(3.5);
	if (!auctionEnabledForRun()) return;
	const masks = auctionMasks();
	const strengths = mode === MODE_PORTS ? portPlanetStrength : planetStrength;
	GravityGame.startAuction(game.galaxy, tradeSim, planetMask, strengths, scan, masks.humanMask);
	focusAuctionPanel();
}

function syncAuctionFreezeAfterClose() {
	careerPaused = otherPlayerPaused(-1);
	if (careerPaused) careerPauseNow = performance.now();
	if (scene.setFrozen) scene.setFrozen(careerPaused);
	refreshCareerClockUi();
	commsInvalidate();
}

function tickExplorerAuction(dtSec) {
	if (!careerRule()) return;
	let newlyScannedOpenLot = false;
	if (explorerScanState && !explorerScanState.done) {
		const auction = game.galaxy && game.galaxy.auction;
		let unScannedBefore = 0;
		if (auction && auction.active) {
			for (let i = 0; i < auction.lots.length; i++) {
				const e = explorerScanState.entryFor(auction.lots[i].planet);
				if (e && !e.scanned) unScannedBefore += 1;
			}
		}
		explorerScanState.step(AUCTION_SCAN_BUDGET_MS);
		if (unScannedBefore > 0 && auction && auction.active) {
			let unScannedAfter = 0;
			for (let i = 0; i < auction.lots.length; i++) {
				const e = explorerScanState.entryFor(auction.lots[i].planet);
				if (e && !e.scanned) unScannedAfter += 1;
			}
			newlyScannedOpenLot = unScannedAfter < unScannedBefore;
		}
	}
	if (!game.galaxy || !game.galaxy.auction || !game.galaxy.auction.active ||
		replay.on || careerActionReplay.active || (!careerAuctionActive() && careerPaused)) return;
	const masks = auctionMasks();
	const strengths = mode === MODE_PORTS ? portPlanetStrength : planetStrength;
	const wasActive = careerAuctionActive();
	const changed = GravityGame.stepAuction(game.galaxy, dtSec, {
		scan: explorerScanState,
		strengths,
		botMask: masks.botMask,
		humanMask: masks.humanMask
	});
	if (wasActive && !careerAuctionActive()) {
		syncAuctionFreezeAfterClose();
	}
	if (dtSec > 0) recordCareerAction('auctionStep', { dt: dtSec });
	if (changed || newlyScannedOpenLot || wasActive !== careerAuctionActive()) {
		commsInvalidate();
		refreshGameUi();
		careerRecordingCapture(true);
	} else {
		/* Keep countdown timer text fresh on HUD throttle */
		syncAuctionTimersDom();
	}
}

function syncAuctionTimersDom() {
	if (!careerAuctionEl || careerAuctionEl.hidden || !game.galaxy || !game.galaxy.auction || !game.galaxy.auction.active) return;
	const waiting = $('auctionNextTimer');
	if (waiting) waiting.textContent = Math.ceil(Math.max(0, game.galaxy.auction.nextLotSec)) + 's';
	const lots = game.galaxy.auction.lots;
	for (let i = 0; i < lots.length; i++) {
		const el = $('auctionTimer' + lots[i].planet);
		if (el) el.textContent = Math.ceil(Math.max(0, lots[i].timerSec)) + 's';
	}
}

function auctionSeatTag(index) {
	if (index < 0) return 'no bids';
	return index === 0 ? 'YOU' : 'R' + index;
}

function auctionBlockHtml(career) {
	const galaxy = game.galaxy;
	const auction = galaxy && galaxy.auction;
	if (!auction || (!auction.active && (!auction.history || auction.history.length === 0))) return '';
	const scan = explorerScanState;

	if (!auction.active) {
		const wins = auction.history.filter(h => h.winner >= 0);
		if (wins.length === 0) return '';
		const summary = wins.map(h =>
			planetName(h.planet) + '→' + auctionSeatTag(h.winner) + ' (' + h.price.toFixed(2) + ')'
		).join(' · ');
		return '<div class="careerHead">auction settled · ' + wins.length + ' claimed</div>' +
			'<div class="careerLine dim">' + summary + '</div>';
	}

	const avail = GravityGame.auctionAvailablePurse(career);
	const committed = GravityGame.auctionCommitted(galaxy, career.index);
	const scanPct = scan && !scan.done ? ' · scan ' + Math.round(scan.progress() * 100) + '%' : '';
	let html = '<div class="careerHead">planet rights auction · ' +
		(auction.opening ? 'clock paused' : 'career live') + scanPct + '</div>';
	if (!auction.opening && auction.lots.length === 0) {
		html += '<div class="careerLine dim">next planet in <span id="auctionNextTimer">' +
			Math.ceil(auction.nextLotSec) + 's</span></div>';
	}
	html += '<div class="careerLine dim">purse ' + career.ledger.purse.toFixed(2) + ' cr' +
		(committed > 0 ? ' · committed ' + committed.toFixed(2) + ' · free ' + avail.toFixed(2) : '') +
		' · HQ ' + (career.hq >= 0 ? planetName(career.hq) : 'unassigned') + '</div>';

	const isBotSeat = slotIsBot(career.index);
	const canPass = !isBotSeat && !(auction.withdrawn && auction.withdrawn[career.index]) &&
		!auction.lots.some(lot => lot.highBidder === career.index);
	for (let i = 0; i < auction.lots.length; i++) {
		const lot = auction.lots[i];
		const entry = scan ? scan.entryFor(lot.planet) : null;
		const minBid = GravityGame.auctionMinNextBid(lot);
		const canBid = !isBotSeat && GravityGame.auctionBidRefusal(career, lot.planet, minBid) === '';
		const canBuy = !isBotSeat &&
			GravityGame.auctionBidRefusal(career, lot.planet, lot.buyNowPrice) === '';
		const leader = lot.highBidder >= 0
			? auctionSeatTag(lot.highBidder) + ' @ ' + lot.highBid.toFixed(2)
			: 'floor ' + lot.floorPrice.toFixed(2);
		const scanInfo = entry && entry.scanned
			? 'cap ' + Math.round(entry.speedCap) + ' px/s · lands ' + entry.reachableCount +
				(entry.flybyCount > 0 ? ' · flyby +' + entry.flybyCount : '') +
				(entry.nearestLight >= 0 ? ' · near ' + planetName(entry.nearestLight) : '')
			: 'scanning starter EMC-1 trajectories…';

		html += '<div class="careerRow auctionLot">' +
			'<div class="careerLine"><b>' + planetName(lot.planet) + '</b> · g ' +
			(lot.grav > 0 ? '+' : '') + lot.grav.toFixed(2) + ' · ' + leader +
			' · <span id="auctionTimer' + lot.planet + '">' +
			Math.ceil(Math.max(0, lot.timerSec)) + 's</span></div>' +
			'<div class="careerLine dim">' + scanInfo + '</div>' +
			'<div class="actions">' +
			'<button class="miniBtn" data-act="auctionBid" data-planet="' + lot.planet + '"' +
			(canBid ? '' : ' disabled') + '>bid ' + minBid.toFixed(2) + '</button>' +
			'<button class="miniBtn" data-act="auctionBuy" data-planet="' + lot.planet + '"' +
			(canBuy ? '' : ' disabled') + '>buy ' + lot.buyNowPrice.toFixed(2) + '</button>' +
			'<button class="miniBtn" data-act="auctionPreview" data-planet="' + lot.planet +
				'" title="preview best starter EMC-1 shot from ' + planetName(lot.planet) + '">preview</button>' +
			'</div></div>';
	}

	if (auction.opening) html += '<div class="actions">' +
		'<button class="miniBtn" data-act="auctionSettle" title="pass on current lot(s) and resolve bot bids immediately"' +
		(isBotSeat ? ' disabled' : '') + '>pass / settle lot</button>' +
		'<button class="miniBtn" data-act="auctionPass" title="withdraw from remaining lots; settle your leading bids first"' +
		(canPass ? '' : ' disabled') + '>pass remaining auction</button>' +
		'<button class="miniBtn" data-act="auctionClose" title="award current high bids and start career clock">' +
		'finish auction</button></div>';

	if (auction.history.length > 0) {
		const recent = auction.history.slice(-4).map(h =>
			planetName(h.planet) + (h.winner >= 0
				? '→' + auctionSeatTag(h.winner) + ' ' + h.price.toFixed(2)
				: ' unsold')
		).join(' · ');
		html += '<div class="careerLine dim">settled: ' + recent + '</div>';
	}
	return html;
}

function previewAuctionPlanet(planet) {
	const scan = ensureExplorerScan(false);
	if (!scan) return false;
	const entry = typeof scan.ensurePlanet === 'function'
		? scan.ensurePlanet(planet) : scan.entryFor(planet);
	if (!entry || !entry.bestShot) {
		careerNotice('no landed starter shot found from ' + planetName(planet));
		return false;
	}
	const shot = entry.bestShot;
	selected = planet;
	const sim = activeSim();
	if (sim && typeof sim.predictFull === 'function') {
		sim.predictFull(planet, GravityGame.angleOf(shot.angleU), GravityGame.speedOf(shot.speedU),
			Math.min(GravityGame.CAP_SECONDS, shot.steps * GravitySim.DT + 0.2));
	}
	careerNotice(planetName(planet) + ' starter EMC-1 best: → ' + planetName(shot.body) +
		' · ' + Math.round(GravityGame.speedOf(shot.speedU)) + ' px/s · ' +
		shot.flybys + ' visits');
	hudAt = -Infinity;
	return true;
}

function handleAuctionAct(career, data) {
	const act = data.act;
	const masks = auctionMasks();
	const strengths = mode === MODE_PORTS ? portPlanetStrength : planetStrength;
	if (act === 'auctionPreview') {
		return previewAuctionPlanet(Number(data.planet));
	}
	if (act === 'auctionBid' || act === 'auctionBuy') {
		const planet = Number(data.planet);
		const lot = game.galaxy.auction && game.galaxy.auction.lots.find(l => l.planet === planet);
		if (!lot) return false;
		const amount = Number.isFinite(data.amount)
			? Number(data.amount)
			: (act === 'auctionBuy' ? lot.buyNowPrice : GravityGame.auctionMinNextBid(lot));
		const refusal = GravityGame.auctionBidRefusal(career, planet, amount);
		if (refusal) {
			careerNotice(refusal);
			return false;
		}
		if (!GravityGame.placeAuctionBid(career, planet, amount, strengths, masks.humanMask)) {
			return false;
		}
		if (!careerAuctionActive()) syncAuctionFreezeAfterClose();
		recordCareerAction('act', { act, planet, amount });
		careerNotice((act === 'auctionBuy' ? 'bought ' : 'bid on ') + planetName(planet) +
			' · ' + amount.toFixed(2) + ' cr');
		careerChanged();
		return true;
	}
	if (act === 'auctionPass') {
		if (!GravityGame.passAuctionPlayer(career, {
			scan: explorerScanState, strengths, botMask: masks.botMask, humanMask: masks.humanMask
		})) {
			careerNotice('settle your leading bids before passing the remaining auction');
			return false;
		}
		if (!careerAuctionActive()) syncAuctionFreezeAfterClose();
		recordCareerAction('act', { act: 'auctionPass' });
		careerNotice(careerAuctionActive() ? 'passed remaining auction' : 'auction complete · clock ready');
		careerChanged();
		return true;
	}
	if (act === 'auctionSettle') {
		if (!GravityGame.settleCurrentAuctionBoard(game.galaxy, {
			scan: explorerScanState,
			strengths,
			botMask: masks.botMask,
			humanMask: masks.humanMask
		})) return false;
		if (!careerAuctionActive()) syncAuctionFreezeAfterClose();
		recordCareerAction('act', { act: 'auctionSettle' });
		careerNotice(careerAuctionActive() ? 'settled open lot(s)' : 'auction complete · clock ready');
		careerChanged();
		return true;
	}
	if (act === 'auctionClose') {
		if (!GravityGame.closeAuction(game.galaxy, strengths, masks.humanMask)) return false;
		syncAuctionFreezeAfterClose();
		recordCareerAction('act', { act: 'auctionClose' });
		careerNotice('opening complete · next planet in 60s');
		careerChanged();
		return true;
	}
	return false;
}
