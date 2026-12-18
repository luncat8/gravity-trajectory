/*
 * Planet rights auction UI & sliced candidate-scan driver (`0.8.21` §2 & §3):
 *   - Runs `ExplorerScan` in bounded frame slices (`<= 4 ms` per frame), open
 *     lots first; the live opening's clock holds until its open lots are
 *     scanned, so a bot never completes a scan inside a frame
 *   - Renders the live auction board inside `#careerAuction` during the paused opening and the running career
 *   - Handles human Bid (+0.10 / floor), Buy Now, Pass / Settle Lot, Preview
 *     best launch trajectory, and Skip / Finish Opening
 *   - Drives the auction clock: real seconds during the opening, one tick per
 *     career step after it. Only the human acts are recorded (stamped with the
 *     opening's tick); listings, bids and wins are observed events
 *
 * Part of the gui family: flat global script, no IIFE, no build, file:// friendly.
 */

'use strict';

let explorerScanState = null;
const AUCTION_SCAN_BUDGET_MS = 3.5;
const AUCTION_SETTLE_BUDGET_MS = 30;
const careerAuctionEl = $('careerAuction');
/* the opening's real time not yet worth a whole auction tick */
let auctionTickCarry = 0;
/* a career step changed the board; the next frame redraws it */
let auctionDirty = false;
/* deferred pass/settle waiting for open-lot scans at 30 ms/frame */
let pendingAuctionSettle = null;
const auctionStepOpts = { scan: null, strengths: null, botMask: 0, humanMask: 0 };

function auctionEnabledForRun() {
	if (!careerRule()) return false;
	if (careerAdvRule()) return game.auction !== false;
	return Boolean(game.auction && game.startMode === GravityGame.START_CAPITAL);
}

function careerAuctionActive() {
	return Boolean(careerRule() && game.galaxy && game.galaxy.auction &&
		game.galaxy.auction.active && game.galaxy.auction.opening);
}

/* the scan, field and seat masks every auction call reads; one shared
 * object, so the per-step call allocates nothing */
function auctionOptions() {
	const opts = auctionStepOpts;
	opts.scan = explorerScanState;
	opts.strengths = mode === MODE_PORTS ? portPlanetStrength : planetStrength;
	opts.botMask = 0;
	opts.humanMask = 0;
	const n = game.galaxy ? game.galaxy.actors.length : 0;
	for (let s = 0; s < n; s++) {
		if (slotIsBot(s)) opts.botMask |= 1 << s;
		else opts.humanMask |= 1 << s;
	}
	return opts;
}

function auctionSeconds(ticks) {
	return Math.ceil(Math.max(0, ticks) / GravityGame.AUCTION_TICKS_PER_SEC);
}

/* what the auction did, as observed events: a company's bids and wins on
 * its own row, listings and the opening's close on the world row */
function recordAuctionEvent(kind, actor, lot) {
	const slot = actor < 0 ? CAREER_WORLD_SLOT : actor;
	if (kind === 'close') {
		const auction = game.galaxy.auction;
		recordCareerEvent(slot, kind, 'opening closed · ' + (auction.queue.length - auction.cursor) + ' planets left');
		return;
	}
	const planet = 'P' + lot.planet;
	let detail = planet;
	if (kind === 'lot') {
		detail += ' · g ' + lot.grav.toFixed(2) + ' · floor ' + lot.floorPrice.toFixed(2) +
			' · buy ' + lot.buyNowPrice.toFixed(2);
	} else if (kind === 'bid') {
		detail += ' · ' + lot.highBid.toFixed(2) + (lot.highBid >= lot.buyNowPrice - 1e-9 ? ' · buy now' : '');
	} else if (kind === 'won') {
		detail += ' · ' + lot.highBid.toFixed(2) + ' · ' + lot.bidCount + (lot.bidCount === 1 ? ' bid' : ' bids') +
			(game.galaxy.actors[actor].hq === lot.planet ? ' · HQ' : '');
	} else if (kind === 'requeued') detail += ' · back in queue';
	recordCareerEvent(slot, kind, detail);
}
GravityGame.onAuctionEvent = recordAuctionEvent;

/* the board as a recording starts: the lots already open */
function logAuctionBoard() {
	const auction = game.galaxy && game.galaxy.auction;
	if (!auction || !auction.active) return;
	for (let i = 0; i < auction.lots.length; i++) recordAuctionEvent('lot', -1, auction.lots[i]);
}

function ensureExplorerScan(fresh) {
	if (!careerRule() || !tradeSim || !tradeSim.world) return null;
	if (!fresh && explorerScanState) return explorerScanState;
	/* Never let a fog-swapped parked cargoSim mask the shared auction scan. */
	explorerScanState = withTrueWorld(cargoSim, () => ExplorerScan.create({
		trade: tradeSim,
		world: tradeSim.world,
		market: game.market,
		mask: planetMask,
		sim: cargoSim,
		strengths: mode === MODE_PORTS ? portPlanetStrength : planetStrength,
		fresh: Boolean(fresh)
	}));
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
	auctionTickCarry = 0;
	pendingAuctionSettle = null;
	if (!careerAdvRule() && !game.explorerRoster && !auctionEnabledForRun()) return;
	const scan = ensureExplorerScan(true);
	/* Run one fast synchronous slice so top low-G lots already carry reach
	 * metrics on frame 0 without stalling the main thread */
	if (scan) scan.step(3.5);
	if (!auctionEnabledForRun()) return;
	const opts = auctionOptions();
	GravityGame.startAuction(game.galaxy, tradeSim, planetMask, opts.strengths, scan, opts.humanMask);
	focusAuctionPanel();
}

/* The opening ended: the career clock starts now, so every human seat auto-
 * pauses the way a landing does, following the `pause at landing` setting
 * (bots never hold the clock). A finished action replay is halted instead:
 * its verdict stands on a frozen world. */
function syncAuctionFreezeAfterClose() {
	if (pauseOnLanding && !careerActionReplay.active) {
		for (let s = 0; s < slotCount(); s++) slotPaused[s] = !slotIsBot(s);
	}
	careerPaused = worldHold || otherPlayerPaused(-1);
	if (careerPaused) careerPauseNow = performance.now();
	if (scene.setFrozen) scene.setFrozen(careerPaused);
	refreshCareerClockUi();
	commsInvalidate();
}

function openLotsScanned() {
	const auction = game.galaxy.auction;
	for (let i = 0; explorerScanState && i < auction.lots.length; i++) {
		if (!explorerScanState.complete(auction.lots[i].planet)) return false;
	}
	return true;
}

/* one budgeted scan slice, open lots then next queued lot; true when an open lot completed */
function stepExplorerScan(budgetMs) {
	const scan = explorerScanState;
	if (!scan || scan.done) return false;
	const budget = budgetMs === undefined ? AUCTION_SCAN_BUDGET_MS : budgetMs;
	const deadline = performance.now() + budget;
	const auction = game.galaxy.auction;
	let completed = false;
	for (let i = 0; auction && auction.active && i < auction.lots.length; i++) {
		const planet = auction.lots[i].planet;
		if (scan.complete(planet)) continue;
		if (scan.stepPlanet(planet, deadline - performance.now())) completed = true;
		if (performance.now() >= deadline) return completed;
	}
	/* Prefetch the next queued lot before general background work so a
	 * requeued or restored running-career lot is ready when its timer opens. */
	if (auction && auction.active && auction.cursor < auction.queue.length) {
		const nextPlanet = auction.queue[auction.cursor];
		if (!scan.complete(nextPlanet)) {
			scan.stepPlanet(nextPlanet, deadline - performance.now());
			if (performance.now() >= deadline) return completed;
		}
	}
	const rest = deadline - performance.now();
	if (rest > 0) scan.step(rest);
	return completed;
}

function executePendingAuctionSettle(pending) {
	const auction = game.galaxy && game.galaxy.auction;
	if (!auction || !auction.active || auction.lots.length === 0) return false;
	const opts = auctionOptions();
	if (pending.act === 'auctionPass') {
		const career = game.galaxy.actors[pending.careerIndex];
		if (!career || !GravityGame.passAuctionPlayer(career, opts)) {
			careerNotice('settle your leading bids before passing the remaining auction');
			return false;
		}
		if (!careerAuctionActive()) syncAuctionFreezeAfterClose();
		recordCareerAction('act', { act: 'auctionPass' });
		careerNotice(careerAuctionActive() ? 'passed remaining auction' : 'auction complete · clock ready');
		careerChanged();
		return true;
	}
	if (!GravityGame.settleCurrentAuctionBoard(game.galaxy, opts)) return false;
	if (!careerAuctionActive()) syncAuctionFreezeAfterClose();
	recordCareerAction('act', { act: 'auctionSettle' });
	careerNotice(careerAuctionActive() ? 'settled open lot(s)' : 'auction complete · clock ready');
	careerChanged();
	return true;
}

/* The frame's share of the auction: the opening runs on real seconds while
 * the career clock holds at 0 (a replay advances it to the recorded ticks
 * instead), tick by tick and only while its open lots are scanned; the
 * running career steps it in advanceCareerWorld. */
function tickExplorerAuction(dtSec) {
	if (!careerRule()) return;
	const budget = pendingAuctionSettle !== null ? AUCTION_SETTLE_BUDGET_MS : AUCTION_SCAN_BUDGET_MS;
	let changed = stepExplorerScan(budget);
	if (pendingAuctionSettle !== null) {
		const auction = game.galaxy && game.galaxy.auction;
		if (!auction || !auction.active || auction.lots.length === 0) {
			pendingAuctionSettle = null;
			changed = true;
		} else if (openLotsScanned()) {
			const pending = pendingAuctionSettle;
			pendingAuctionSettle = null;
			executePendingAuctionSettle(pending);
			changed = true;
		}
	}
	/* A halted action replay freezes its board: the recording ended inside the
	 * opening, and the idle lot countdown would otherwise keep ticking in real
	 * seconds under a finished verdict */
	const haltedReplay = careerActionReplay.active || careerActionReplay.halted;
	if (pendingAuctionSettle === null && careerAuctionActive() && !replay.on && !haltedReplay) {
		auctionTickCarry += dtSec * GravityGame.AUCTION_TICKS_PER_SEC;
		let ticks = Math.floor(auctionTickCarry);
		auctionTickCarry -= ticks;
		const opts = auctionOptions();
		for (; ticks > 0 && careerAuctionActive() && openLotsScanned(); ticks--) {
			if (GravityGame.stepAuction(game.galaxy, 1, opts)) changed = true;
		}
		if (!careerAuctionActive()) {
			syncAuctionFreezeAfterClose();
			changed = true;
		}
	}
	if (!changed && !auctionDirty) {
		syncAuctionTimersDom();
		return;
	}
	auctionDirty = false;
	commsInvalidate();
	refreshGameUi();
	careerRecordingCapture(true);
}

/* after the opening the auction clock is the career clock: one tick a step */
function stepCareerAuction() {
	const auction = game.galaxy.auction;
	if (!auction || !auction.active || auction.opening) return;
	if (GravityGame.stepAuction(game.galaxy, 1, auctionOptions())) auctionDirty = true;
}

function syncAuctionTimersDom() {
	if (!careerAuctionEl || careerAuctionEl.hidden || !game.galaxy || !game.galaxy.auction || !game.galaxy.auction.active) return;
	const waiting = $('auctionNextTimer');
	if (waiting) waiting.textContent = auctionSeconds(game.galaxy.auction.nextLotTicks) + 's';
	const lots = game.galaxy.auction.lots;
	for (let i = 0; i < lots.length; i++) {
		const el = $('auctionTimer' + lots[i].planet);
		if (el) el.textContent = auctionSeconds(lots[i].timerTicks) + 's';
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
	const settling = pendingAuctionSettle !== null;
	const scanPct = scan && !scan.done ? ' · scan ' + Math.round(scan.progress() * 100) + '%' : '';
	let html = '<div class="careerHead">planet rights auction · ' +
		(settling ? 'settling…' : (auction.opening ? 'clock paused' : 'career live')) + scanPct + '</div>';
	if (!auction.opening && auction.lots.length === 0) {
		html += '<div class="careerLine dim">next planet in <span id="auctionNextTimer">' +
			auctionSeconds(auction.nextLotTicks) + 's</span></div>';
	}
	html += '<div class="careerLine dim">purse ' + career.ledger.purse.toFixed(2) + ' cr' +
		(committed > 0 ? ' · committed ' + committed.toFixed(2) + ' · free ' + avail.toFixed(2) : '') +
		' · HQ ' + (career.hq >= 0 ? planetName(career.hq) : 'unassigned') + '</div>';

	const isBotSeat = slotIsBot(career.index);
	const canPass = !settling && !isBotSeat && !(auction.withdrawn && auction.withdrawn[career.index]) &&
		!auction.lots.some(lot => lot.highBidder === career.index);
	for (let i = 0; i < auction.lots.length; i++) {
		const lot = auction.lots[i];
		const entry = scan ? scan.entryFor(lot.planet) : null;
		const minBid = GravityGame.auctionMinNextBid(lot);
		const canBid = !settling && !isBotSeat && GravityGame.auctionBidRefusal(career, lot.planet, minBid) === '';
		const canBuy = !settling && !isBotSeat &&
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
			auctionSeconds(lot.timerTicks) + 's</span></div>' +
			'<div class="careerLine dim">' + scanInfo + '</div>' +
			'<div class="actions">' +
			'<button class="miniBtn" data-act="auctionBid" data-planet="' + lot.planet + '"' +
			(canBid ? '' : ' disabled') + '>bid ' + minBid.toFixed(2) + '</button>' +
			'<button class="miniBtn" data-act="auctionBuy" data-planet="' + lot.planet + '"' +
			(canBuy ? '' : ' disabled') + '>buy ' + lot.buyNowPrice.toFixed(2) + '</button>' +
			'<button class="miniBtn" data-act="auctionPreview" data-planet="' + lot.planet +
				'" title="preview best starter EMC-1 shot from ' + planetName(lot.planet) + '"' +
				(scan && !scan.complete(lot.planet) ? ' disabled' : '') + '>preview</button>' +
			'</div></div>';
	}

	if (auction.opening) html += '<div class="actions">' +
		'<button class="miniBtn" data-act="auctionSettle" title="pass on current lot(s) and resolve bot bids immediately"' +
		(settling || isBotSeat ? ' disabled' : '') + '>' + (settling && pendingAuctionSettle.act === 'auctionSettle' ? 'settling…' : 'pass / settle lot') + '</button>' +
		'<button class="miniBtn" data-act="auctionPass" title="withdraw from remaining lots; settle your leading bids first"' +
		(canPass ? '' : ' disabled') + '>' + (settling && pendingAuctionSettle.act === 'auctionPass' ? 'settling…' : 'pass remaining auction') + '</button>' +
		'<button class="miniBtn" data-act="auctionClose" title="award current high bids and start career clock"' +
		(settling ? ' disabled' : '') + '>finish auction</button></div>';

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
	if (!scan.complete(planet)) {
		careerNotice('scanning starter trajectories for ' + planetName(planet));
		return false;
	}
	const entry = scan.entryFor(planet);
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

/* Waits for the next lot event: `wait · auction` fast-forwards the auction
 * clock to the next board change (an earliest lot close, or the next listing
 * while the pool waits), so an idle human never sits through a `300 s`
 * inactivity window; the career clock stays held at 0. A fallback only exists
 * when no lot timer can be reached (an opening with lots held at 0 ticks):
 * then settling the board is the only way forward. */
function auctionNextEventGoal() {
	const auction = game.galaxy && game.galaxy.auction;
	if (!auction || !auction.active) return null;
	const events = GravityGame.auctionNextEventTicks(auction);
	if (events > 0) return { kind: 'next', until: auction.clockTicks + events };
	if (auction.lots.length > 0) return { kind: 'settle' };
	return null;
}

function requestAuctionSettle(act, career) {
	const auction = game.galaxy && game.galaxy.auction;
	if (!auction || !auction.active || auction.lots.length === 0) return false;
	if (act === 'auctionPass') {
		if (auction.withdrawn && auction.withdrawn[career.index]) return false;
		if (auction.lots.some(lot => lot.highBidder === career.index)) {
			careerNotice('settle your leading bids before passing the remaining auction');
			return false;
		}
	}
	if (careerActionReplay.active || openLotsScanned()) {
		return executePendingAuctionSettle({ act, careerIndex: career.index });
	}
	pendingAuctionSettle = { act, careerIndex: career.index };
	careerNotice('settling auction once open lot scan finishes…');
	refreshGameUi();
	return true;
}

/* the human releases the auction board and the bots finish the lots; the
 * board's own `pass remaining auction` finishes its lots at once, so this
 * fallback (no lot timer left to wait for) always settles them */
function finishAuctionByPass() {
	const career = activeCareer();
	if (!career) return false;
	return requestAuctionSettle('auctionSettle', career);
}

/* The eased auction fast-forward a firing frame runs; `wait · auction` starts
 * it, and it ends on the target tick or the moment the board is no longer a
 * held opening. The career clock is never touched. */
function auctionWaitTick(now) {
	const anim = careerWaitAnim;
	if (anim === null || anim.kind !== 'auction') return;
	/* the career clock is held by the auction itself, not by a player pause,
	 * so this fast-forward runs while `careerPaused` stays true */
	const dt = now - anim.last;
	anim.last = now;
	if (dt > 0) anim.credit += dt < WAIT_FRAME_MS ? dt : WAIT_FRAME_MS;
	anim.credit = Math.min(anim.credit, CAREER_WAIT_MS);
	const p = anim.credit < CAREER_WAIT_MS ? anim.credit / CAREER_WAIT_MS : 1;
	const tick = p < 1
		? Math.min(anim.until - 1, anim.from + Math.round(easeInOut(p) * (anim.until - anim.from)))
		: anim.until;
	const auction = game.galaxy && game.galaxy.auction;
	if (auction && auction.active && auction.clockTicks < tick) {
		if (GravityGame.stepAuction(game.galaxy, tick - auction.clockTicks, auctionOptions())) auctionDirty = true;
	}
	careerWaitProgress(p);
	if (p >= 1 || !careerAuctionActive()) careerWaitFinish();
}

/* one press settles the fallback case: passing lets the bots finish the lots */
function auctionWait() {
	const goal = auctionNextEventGoal();
	if (!goal) return false;
	if (goal.kind === 'settle') return finishAuctionByPass();
	if (careerWaitBusy()) return false;
	careerWaitAnim = {
		slot: activeSlotIndex(),
		kind: 'auction',
		from: game.galaxy.auction.clockTicks,
		until: goal.until,
		span: Math.max(1, goal.until - game.galaxy.auction.clockTicks),
		pct: -1,
		credit: 0,
		last: performance.now()
	};
	careerWaitBtn.disabled = true;
	careerWaitBtn.classList.add('on');
	careerWaitProgress(0);
	hudAt = -Infinity;
	return true;
}

function handleAuctionAct(career, data) {
	const act = data.act;
	const opts = auctionOptions();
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
		if (!GravityGame.placeAuctionBid(career, planet, amount, opts.strengths, opts.humanMask)) {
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
		return requestAuctionSettle('auctionPass', career);
	}
	if (act === 'auctionSettle') {
		return requestAuctionSettle('auctionSettle', career);
	}
	if (act === 'auctionClose') {
		if (!GravityGame.closeAuction(game.galaxy, opts.strengths, opts.humanMask)) return false;
		syncAuctionFreezeAfterClose();
		recordCareerAction('act', { act: 'auctionClose' });
		careerNotice('opening complete · next planet in 60s');
		careerChanged();
		return true;
	}
	return false;
}
