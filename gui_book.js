/*
 * Career drawer copy: task rows and blocks, the spec line and career events.
 *
 * Part of the gui family (0.5 plan): a flat global script, no IIFE, no build,
 * file:// friendly. Loaded by index.html; nothing here is exported per file.
 */

'use strict';

/* §11 share a tech record's balance line; without a clipboard the line is
 * shown in the drawer notice so it stays selectable on file:// pages */
function careerCopySpec(data) {
	if (!data.item && Math.round(Number(data.tier)) === NO_TIER) return;
	const item = shopRecord(data);
	if (!item) return;
	const text = OrbitTech.copySpec(data.kind, item);
	const clipboard = navigator.clipboard;
	if (!clipboard) {
		careerNotice(text);
		return;
	}
	clipboard.writeText(text).then(
		() => careerNotice('copied spec · ' + item.id),
		() => careerNotice(text));
}

/* fragile load (0.6.3): the one launch limit, as every row and note prints it */
function fragileLimitText() {
	return 'launch ≤ ' + Math.floor(GravityGame.FRAGILE_SPEED) + ' px/s';
}

function taskRowHtml(career, index) {
	const task = career.tasks[index];
	const sport = index === GravityGame.COMPETE_SLOT;
	const medic = index === GravityGame.MEDIC_SLOT;
	const kind = sport ? 'sport' : medic ? 'medical' : task.tourist ? 'tourists'
		: task.deep ? 'deep' : task.fragile ? 'fragile' : 'delivery';
	if (task.kind === GravityGame.TASK_NONE) {
		return '<div class="careerRow dim"><span class="careerKind">' + kind +
			'</span><span class="careerNow">no offer</span></div>';
	}
	const left = Math.max(0, Math.round((task.deadline - game.clockSteps) * DT));
	const atCapital = career.capitalPlanet >= 0 && career.at === career.capitalPlanet;
	const refundNote = atCapital
		? ' · refunds +' + GravityGame.CAPITAL_REFUND.toFixed(2) + ' Capital entry fee (deducted if failed or dropped)'
		: '';
	if (task.kind === GravityGame.TASK_MEDIC) return medicRowHtml(career, task, index, left, refundNote);
	if (task.kind === GravityGame.TASK_COMPETE) {
		const toGun = Math.ceil(Math.max(0, task.startsAt - game.clockSteps) * DT);
		const live = toGun <= 0;
		const when = live
			? 'live ' + Math.max(0, Math.round((task.deadline - game.clockSteps) * DT)) + ' s left'
			: 'starts in ' + toGun + ' s';
		let sportHtml = '<div class="careerRow"><span class="careerKind">sport</span>' +
			'<span class="careerNow">' + planetName(task.planet) + ' · ' + when +
			' · ' + GravityGame.sportGoalText(task) + '</span><span class="careerBtns">pool +' +
			task.reward.toFixed(2);
		if (task.state === GravityGame.TASK_OFFERED) {
			const ok = GravityGame.canAccept(career, index);
			const refuseWhy = career.at < 0 ? 'land on a planet to enter'
				: career.arrested ? 'cannot enter under arrest'
				: left <= 0 ? 'race closed'
				: 'needs ' + GravityGame.COMPETE_ENTRY.toFixed(2) + ' stake in the purse';
			sportHtml += '<button class="miniBtn" data-act="accept" data-slot="' + index + '"' +
				(ok ? '' : ' disabled') +
				' title="' + (ok ? 'enter this race · pays the ' +
					GravityGame.COMPETE_ENTRY.toFixed(2) + ' stake into the pool (kept by the winner)' + refundNote
					: refuseWhy) +
				'">accept −' + GravityGame.COMPETE_ENTRY.toFixed(2) + '</button>';
		} else {
			sportHtml += ' · ' + (live ? 'entered' : 'entered · gun in ' + toGun + ' s') +
				'<button class="miniBtn" data-act="drop" data-slot="' + index + '"' +
				(career.flying ? ' disabled' : '') +
				' title="withdraw · the stake stays in the pool' +
				(task.capitalRefund > 0 ? ' · deducts −' + task.capitalRefund.toFixed(2) + ' Capital refund' : '') +
				'">drop</button>';
		}
		return sportHtml + '</span></div>';
	}
	const good = OrbitEcon.GOODS_TABLE[task.good].id;
	const state = task.state === GravityGame.TASK_LOADED
		? 'loaded → ' + planetName(task.to)
		: task.state === GravityGame.TASK_ACCEPTED
		? 'load at ' + planetName(task.from)
		: planetName(task.from) + ' → ' + planetName(task.to);
	let html = '<div class="careerRow"><span class="careerKind">' + kind + '</span>' +
		'<span class="careerNow">' + state + ' · ' + good + ' ' + task.tons + ' t' +
		(task.fragile ? ' · ' + fragileLimitText() : '') +
		(task.deep ? ' · ' + GravityGame.deepText(task) + ' · pays +' +
			Math.round(GravityGame.DEEP_BONUS * 100) + '%' : '') + '</span>' +
		'<span class="careerBtns">+' + task.reward.toFixed(2) + ' · ' + left + ' s';
	if (task.state === GravityGame.TASK_OFFERED) {
		const hold = career.ship.hold.capacity;
		const ok = GravityGame.canAccept(career, index);
		html += '<button class="miniBtn" data-act="accept" data-slot="' + index + '"' +
			(ok ? '' : ' disabled') +
			' title="' + (ok ? 'take this delivery' + refundNote + (task.fragile
				? ' · fragile: once loaded, a harder launch breaks it and voids the contract' : '')
				+ (task.deep ? ' · deep origin: a load this heavy out of a deep well wants an EMC-3+ rail · pays +' +
					Math.round(GravityGame.DEEP_BONUS * 100) + '%' : '')
				: hold < task.tons
				? 'needs a ' + task.tons + ' t hold (have ' + hold + ' t)'
				: 'one contract at a time') + '">accept</button>';
	} else {
		html += '<button class="miniBtn" data-act="drop" title="drop the contract and its cargo' +
			(task.capitalRefund > 0 ? ' · deducts −' + task.capitalRefund.toFixed(2) + ' Capital refund' : '') +
			'">drop</button>';
	}
	return html + '</span></div>';
}

/* the medical mission row: patients at the rebellion, medics from the Capital */
function medicRowHtml(career, task, index, left, refundNote) {
	const state = task.state === GravityGame.TASK_LOADED || task.state === GravityGame.TASK_ACCEPTED
		? (task.aboard > 0
			? task.aboard + ' patients → ' + planetName(career.capitalPlanet)
			: task.medics + ' medics → ' + planetName(task.to))
		: planetName(task.from) + ' → ' + planetName(task.to);
	let html = '<div class="careerRow"><span class="careerKind">medical</span>' +
		'<span class="careerNow">' + state + ' · patients ' + task.patients + '</span>' +
		'<span class="careerBtns">+' + task.reward.toFixed(2) + ' · ' + left + ' s';
	if (task.state === GravityGame.TASK_OFFERED) {
		const ok = GravityGame.canAccept(career, index);
		html += '<button class="miniBtn" data-act="accept" data-slot="' + index + '"' +
			(ok ? '' : ' disabled') +
			' title="' + (ok ? 'ferry medics out and patients home' + (refundNote || '')
				: 'accept at the Capital ' + planetName(career.capitalPlanet) + ' with a free contract') +
			'">accept</button>';
	} else {
		html += '<button class="miniBtn" data-act="drop" title="drop the mission and its cargo' +
			(task.capitalRefund > 0 ? ' · deducts −' + task.capitalRefund.toFixed(2) + ' Capital refund' : '') +
			'">drop</button>';
	}
	return html + '</span></div>';
}

function taskBlockHtml(career) {
	let html = '<div class="careerHead">task board</div>';
	for (let i = 0; i < career.tasks.length; i++) html += taskRowHtml(career, i);
	return html;
}

/* --- launch list: saved trajectories -------------------------------- */

/* ── launch book & money trace ── book tags, net and trace of money, ranked launch list and rail lines */
/* the field the page traces in: stored paths only hold inside this world */
function pageBookTag() {
	const sim = activeCareerSim();
	return GravityGame.launchBookTag(sim.fieldStatic, sim.gravityScale,
		sim.forceScale, sim.strength, sim.bodyCount,
		sim.periodic, sim.worldW, sim.worldH);
}

/* the OBS reach page traces fly with: saved rows hold only at this reach */
function pageBookReach() {
	const sim = activeCareerSim();
	sim.syncObsReach();
	return sim.obsReach;
}

/* one scratch result: callers read it before the next pricing call */
const shotMoney = {
	cash: 0, credit: 0, leg: GravityGame.LEG_NONE, visit: 0,
	fee: 0, exit: Infinity, net: -Infinity,
	builds: false, launchable: false, source: '',
	twoLegStop: false, leg2Feasible: true, hasSecond: false,
	twoLegTotal: -Infinity, leg1StepNet: -Infinity, legPlan: null
};
const shotLegPlan = GravityGame.createLegPlan();
const shotLegInput = {
	origin: -1, body: -1, speed: 0, flownLen: 0, length: 0, steps: 0,
	visitPay: 0, bribe: 0, condition: 1, burnDv: 0, fee: 0,
	logPlanet: null, logStep: null, logDwell: null, logCount: 0
};
const shotLegOpts = { slot: -1, seekClaim: false, exitSpeedFn: null };

/* A fresh trace and a stored visit log differ only in the harvest they
 * price, so both feed this table: the rule's landing factors (cash for the
 * purse, credit for the contract leg it advances), the launch fee, the wear
 * the shot adds and the cost of leaving the landing planet. The repair the
 * launch button pays first is the caller's separate choice, not the route's
 * cost, so `net` never carries it; it still gates `launchable` and the
 * budget handed to the exit. */
/* meanRho: the debris field's mean density along this exact path (0.8.8) —
 * live traces pass it from the field, saved traces price the base wear only */
function moneyFacts(origin, speed, body, steps, length, visitPay, logPlanet, logStep, logDwell, logCount, farthest, meanRho) {
	const career = activeCareer();
	const sim = activeCareerSim();
	GravityGame.careerLandingFacts(shotMoney, career, origin, body, 0, length, steps,
		game.clockSteps, visitPay, speed, farthest);
	const fee = GravityGame.launchFee(career, origin, speed);
	const condition = previewStartCondition(career, sim, origin, speed);
	const repair = condition > career.ship.condition ? GravityGame.repairCost(career) : 0;
	const arrival = GravityGame.forecastCondition(career, condition, steps, speed, 0, true);
	const wear = GravityGame.forecastWearCost(career, condition, steps, speed, 0, true) +
		GravityGame.debrisWearCost(career, steps, meanRho || 0);
	const mandatoryRepair = GravityGame.forecastRepairReserve(career, arrival);
	const available = career.ledger.purse + shotMoney.cash - fee - repair - mandatoryRepair;
	const foundsColony = body >= 0 && GravityGame.emptyWorld(career, body) && career.ship.colonyKit;
	const mass = bot.careerArrivalMass(career, body) -
		(foundsColony ? OrbitTech.COLONY_KIT.mass : 0);
	const departure = bot.careerDeparture(career, body, available, mass, sim,
		arrival === 0 ? 1 : arrival, false, true, GravitySim.gameSeconds(steps), foundsColony);
	const padless = career.pads[body].catapult === null;
	shotMoney.visit = visitPay;
	shotMoney.fee = fee;
	shotMoney.exit = departure.ok ? departure.cost : Infinity;
	shotMoney.net = departure.ok ? shotMoney.cash - fee - departure.cost - wear : -Infinity;
	shotMoney.leg1StepNet = shotMoney.cash - fee - wear;
	shotMoney.builds = padless && (departure.builds || departure.canBuildStarter);
	/* the fee rents on credit under `negative balance may launch` */
	const wallet = GravityGame.negativeBalanceLaunchOn() ? 0 : career.ledger.purse;
	shotMoney.launchable = wallet + 1e-9 >= fee + repair && available >= -1e-9 && departure.ok;
	shotMoney.source = departure.source;
	shotMoney.twoLegStop = false;
	shotMoney.leg2Feasible = shotMoney.launchable;
	shotMoney.hasSecond = false;
	shotMoney.twoLegTotal = shotMoney.launchable ? shotMoney.net + shotMoney.credit : -Infinity;
	shotMoney.legPlan = null;

	if (career.contract >= 0 && body >= 0) {
		const task = career.tasks[career.contract];
		if ((task.kind === GravityGame.TASK_DELIVERY &&
			task.state === GravityGame.TASK_ACCEPTED && body === task.from) ||
			(task.kind === GravityGame.TASK_MEDIC && task.aboard === 0 && body === task.to)) {
			shotMoney.twoLegStop = true;
			shotLegInput.origin = origin;
			shotLegInput.body = body;
			shotLegInput.speed = speed;
			shotLegInput.flownLen = 0;
			shotLegInput.length = length;
			shotLegInput.farthest = farthest;
			shotLegInput.steps = steps;
			shotLegInput.visitPay = visitPay;
			shotLegInput.bribe = 0;
			shotLegInput.condition = condition;
			shotLegInput.burnDv = 0;
			shotLegInput.fee = fee;
			shotLegInput.logPlanet = logPlanet || null;
			shotLegInput.logStep = logStep || null;
			shotLegInput.logDwell = logDwell || null;
			shotLegInput.logCount = logCount || 0;
			shotLegOpts.slot = -1;
			shotLegOpts.seekClaim = false;
			shotLegOpts.exitSpeedFn = bot.careerExitFn;
			GravityGame.careerLegPlan(shotLegPlan, career, game.market, sim,
				shotLegInput, game.clockSteps, shotLegOpts);
			shotLegInput.logPlanet = null;
			shotLegInput.logStep = null;
			shotLegInput.logDwell = null;
			shotLegInput.logCount = 0;
			shotMoney.legPlan = shotLegPlan;
			shotMoney.leg2Feasible = shotLegPlan.feasible;
			shotMoney.hasSecond = shotLegPlan.hasSecond;
			shotMoney.twoLegTotal = shotLegPlan.total;
			if (!shotLegPlan.feasible) {
				shotMoney.credit = 0;
				shotMoney.leg = GravityGame.LEG_NONE;
			} else if (shotLegPlan.hasSecond) {
				shotMoney.credit = shotLegPlan.credit;
			}
		}
	}
	return shotMoney;
}

function traceMoney(probe, origin, speed) {
	const career = activeCareer();
	const condition = previewStartCondition(career, activeCareerSim(), origin, speed);
	const reportUntil = GravityGame.forecastReportUntil(career, condition, speed, 0);
	/* the live field's mean density along this path — the debris share the
	 * ship will actually be charged (0.8.8) */
	const meanRho = GravityGame.debrisPathDensity(career, probe);
	return moneyFacts(origin, speed, probe.predBody, probe.predSteps, probe.predLength,
		GravityGame.estimateProfit(game.market, game.clockSteps, probe, career.ledger, reportUntil),
		probe.predLogPlanet, probe.predLogStep, probe.predLogDwell, probe.predLogCount,
		probe.predFarthest, meanRho);
}

/* a saved trace priced at the live market: not one trace is spent */
function storedMoney(entry) {
	const career = activeCareer();
	const speed = GravityGame.speedOf(entry.speedU);
	const condition = previewStartCondition(career, activeCareerSim(), entry.origin, speed);
	const reportUntil = GravityGame.forecastReportUntil(career, condition, speed, 0);
	return moneyFacts(entry.origin, speed, entry.body, entry.steps, entry.length,
		GravityGame.estimateProfitLog(game.market, game.clockSteps,
			entry.logPlanet, entry.logStep, entry.logCount, career.ledger, reportUntil,
			undefined, entry.logDwell),
		entry.logPlanet, entry.logStep, entry.logDwell, entry.logCount, entry.farthest);
}

/* the two live gates the launch button applies: the fee is covered and the
 * landing can be left again */
function moneyFlyable(money) {
	if (!money.launchable) return false;
	if (GravityGame.negativeBalanceLaunchOn()) return true;
	return activeCareer().ledger.purse + 1e-9 >= money.fee;
}

function escapeHtml(text) {
	return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function saveBookTraceData(trace) {
	if (!careerRule() || careerActionReplay.active || !activeCareerSim().fieldStatic) return null;
	const book = activeCareer().launchBook;
	const version = book.version;
	const tag = pageBookTag();
	trace.reach = pageBookReach();
	const entry = GravityGame.recordLaunch(book, tag, trace);
	/* A bot can reuse a trace found by a human before the handover. Keep
	 * only changes to the book, not the aim, scan or failed candidates. */
	if (book.version === version || !book.entries.includes(entry)) return entry;
	recordCareerAction('bookTrace', { trace: [tag, trace.origin, trace.angleU, trace.speedU,
		entry.body, entry.steps, entry.time, entry.length,
		Number.isFinite(entry.score) ? entry.score : null, entry.money,
		Array.from(entry.logPlanet.subarray(0, entry.logCount)),
		Array.from(entry.logStep.subarray(0, entry.logCount)),
		Array.from(entry.logDwell.subarray(0, entry.logCount)), entry.farthest, entry.reach] });
	return entry;
}

/* one finished page trace joins the career's book */
function saveTrace(probe, origin, angleU, speedU, precomputedMoney) {
	if (!careerRule() || careerActionReplay.active || !activeCareerSim().fieldStatic) return;
	if (probe.predReason !== END_IMPACT || probe.predBody < 0) return;
	const money = precomputedMoney || traceMoney(probe, origin, GravityGame.speedOf(speedU));
	saveBookTraceData({
		origin: origin, angleU: angleU, speedU: speedU, body: probe.predBody,
		steps: probe.predSteps, time: probe.predTime, length: probe.predLength, farthest: probe.predFarthest,
		score: money.net, money: money.cash, logPlanet: probe.predLogPlanet,
		logStep: probe.predLogStep, logDwell: probe.predLogDwell, logCount: probe.predLogCount
	});
}

/* The trace tuple carries dwell and geometric farthest for sport pricing. */
function applyCareerBookTrace(trace) {
	if (!Array.isArray(trace) || (trace.length < 12 || trace.length > 15) ||
		!trace.slice(0, 8).every(Number.isFinite) ||
		(trace[8] !== null && !Number.isFinite(trace[8])) || !Number.isFinite(trace[9])) return false;
	const [tag, origin, angleU, speedU, body, steps, time, length, score, money, logPlanet, logStep,
		logDwell, farthest = 0, reach = 1] = trace;
	if (!Number.isFinite(farthest) || farthest < 0 || !(reach > 0)) return false;
	if (!Array.isArray(logPlanet) || !Array.isArray(logStep) || logPlanet.length !== logStep.length ||
		logStep.length > GravityGame.BOOK_LOG_MAX ||
		(logDwell !== undefined && logDwell.length !== logStep.length) ||
		!logPlanet.every(p => Number.isInteger(p) && p >= 0 && p < PLANETS) || !logStep.every(Number.isInteger) ||
		(logDwell !== undefined && !logDwell.every(Number.isInteger))) return false;
	GravityGame.recordLaunch(activeCareer().launchBook, tag, {
		origin, angleU, speedU, body, steps, time, length, farthest, score: score ?? -Infinity, money,
		logPlanet, logStep, logDwell, logCount: logStep.length, reach
	});
	return true;
}

/* A reset book needs the aim again; an explicit clear suppresses the old aim. */
const lastAimTrace = { origin: -1, angleU: 0, speedU: 0, body: -1,
	book: null, version: -1, tag: 0, cleared: false };
function recordArmedTrace() {
	const sim = activeSim();
	const origin = aimBody;
	if (origin < 0 || sim.predReason !== END_IMPACT || sim.predBody < 0) return;
	const angleU = GravityGame.angleUnits(aimAngle);
	const speedU = GravityGame.speedUnits(aimSpeed);
	const book = activeCareer().launchBook;
	const tag = pageBookTag();
	const sameControls = lastAimTrace.book === book && lastAimTrace.origin === origin &&
		lastAimTrace.angleU === angleU && lastAimTrace.speedU === speedU;
	if (sameControls && lastAimTrace.cleared && lastAimTrace.tag === tag) return;
	const sameAim = sameControls && lastAimTrace.body === sim.predBody;
	const stale = book.entries.length > 0 && !GravityGame.bookReady(book, tag);
	if (sameAim && lastAimTrace.version === book.version && (lastAimTrace.tag === tag || stale)) return;
	saveTrace(sim, origin, angleU, speedU);
	lastAimTrace.origin = origin;
	lastAimTrace.angleU = angleU;
	lastAimTrace.speedU = speedU;
	lastAimTrace.body = sim.predBody;
	lastAimTrace.book = book;
	lastAimTrace.version = book.version;
	lastAimTrace.tag = tag;
	lastAimTrace.cleared = false;
}

const bookOrder = new Int32Array(GravityGame.BOOK_MAX);
const bookNet = new Float64Array(GravityGame.BOOK_MAX);
const bookFire = new Uint8Array(GravityGame.BOOK_MAX);

/* what stops a saved shot now: a moving field voids the path itself, the
 * rest is the live rail gate the bot log prints */
function launchBlock(career, entry, speed) {
	if (!activeCareerSim().fieldStatic) return 'moving field';
	if (playerIsBot()) return 'bot controls the ship';
	const sim = activeCareerSim();
	let block = GravityGame.railBlock(career, sim, entry.origin, speed);
	if (block === GravityGame.WORN_OUT_BLOCK && career.ended === GravityGame.CAREER_OPEN) {
		block = GravityGame.repairLaunchBlock(career, sim, entry.origin, speed);
	}
	return block || (turret.pending ? 'a shot is already queued'
		: careerWaitBusy() ? 'the clock is settling a wait' : '');
}

/* the rows of this ship's OBS reach, fireable rows first, best live money
 * first (insertion sort over at most BOOK_MAX rows: a drawer refresh, not a frame) */
function rankLaunchList(career) {
	const book = career.launchBook;
	const reach = pageBookReach();
	let count = 0;
	for (let i = 0; i < book.entries.length && count < bookOrder.length; i++) {
		const entry = book.entries[i];
		if (entry.reach !== reach) continue;
		const net = storedMoney(entry).net;
		const fire = launchBlock(career, entry, GravityGame.speedOf(entry.speedU)) === '' ? 1 : 0;
		let j = count - 1;
		while (j >= 0 && (bookFire[j] < fire || (bookFire[j] === fire && bookNet[j] < net))) {
			bookOrder[j + 1] = bookOrder[j];
			bookNet[j + 1] = bookNet[j];
			bookFire[j + 1] = bookFire[j];
			j -= 1;
		}
		bookOrder[j + 1] = i;
		bookNet[j + 1] = net;
		bookFire[j + 1] = fire;
		count += 1;
	}
	return count;
}

function launchRowHtml(career, index, net) {
	const entry = career.launchBook.entries[index];
	const speed = GravityGame.speedOf(entry.speedU);
	const kind = entry.body === entry.origin ? 'loop'
		: career.pads[entry.body].catapult === null ? 'EMC' : 'pad';
	const load = entry.body === entry.origin ? 'returns to ' + planetName(entry.origin)
		: career.pads[entry.body].catapult === null
			? 'lands where no own EMC stands · another owner\'s rail or a build'
			: 'lands on your own EMC';
	const block = launchBlock(career, entry, speed);
	const title = (block === '' ? 'arm this saved shot'
			: 'cannot fire · ' + block + ' · use stays off until it clears') +
		' · P' + entry.origin + ' → ' + planetName(entry.body) +
		' · ' + Math.round(entry.length) + ' px · ' + entry.logCount + ' systems · ' + load;
	return '<div class="careerRow' + (block === '' ? '' : ' dim') + '">' +
		'<span class="careerKind">' + kind + '</span>' +
		'<span class="careerNow">' + planetName(entry.body) + ' · ' +
		entry.time.toFixed(1) + ' s · ' + signedMoney(net) + '</span>' +
		'<span class="careerBtns"><button class="miniBtn" data-act="book" data-entry="' +
		index + '"' + (block === '' ? '' : ' disabled') + ' title="' +
		escapeHtml(title) + '">use</button></span>' +
		(block === '' ? '' : '<span class="careerWhy">' + escapeHtml(block) + '</span>') +
		'</div>';
}

/* the shared rail line is longer than the drawer: break it before the fee */
function railLinesHtml(rail) {
	const cut = rail.indexOf(' · fee ');
	if (cut < 0) return '<div class="careerLine dim">' + escapeHtml(rail) + '</div>';
	return '<div class="careerLine dim" title="' + escapeHtml(rail) + '">' +
		escapeHtml(rail.slice(0, cut)) + '</div>' +
		'<div class="careerLine dim">' + escapeHtml(rail.slice(cut + 3)) + '</div>';
}

/* the shots tab: the live rail line, then every saved shot with its gate */
function launchListHtml(career) {
	const head = '<div class="careerHead">launch list</div>';
	const book = career.launchBook;
	const html = head + railLinesHtml(GravityGame.railText(career, activeCareerSim(), career.at));
	if (book.entries.length === 0) {
		return html + '<div class="careerLine dim">empty · aim or scan to save a shot</div>';
	}
	if (!activeCareerSim().fieldStatic) {
		return html + '<div class="careerLine warn">paused · gravity bodies move · ' +
			'paths only hold in a static field</div>' + launchRowsHtml(career);
	}
	if (!GravityGame.bookReady(book, pageBookTag())) {
		return html + '<div class="careerLine warn">stale · ' + book.entries.length +
			' saved in another field · these paths no longer hold</div>' +
			'<div class="careerLine dim"><button class="miniBtn" data-act="bookDrop">clear</button>' +
			' · a gravity edit makes every saved aim stale</div>';
	}
	return html + launchRowsHtml(career);
}

function launchRowsHtml(career) {
	const count = rankLaunchList(career);
	let fire = 0;
	for (let i = 0; i < count; i++) fire += bookFire[i];
	let html = '<div class="careerLine dim">' + count + ' saved · ' +
		fire + ' fireable here · best money first</div>';
	for (let i = 0; i < count; i++) html += launchRowHtml(career, bookOrder[i], bookNet[i]);
	return html;
}

/* the list re-renders when the book, the ship, the field, the rail or the
 * purse changed, and every so often so the money follows the market. The book
 * object is part of the key: two companies can share every number in it (both
 * books empty, both landed, both purses equal), so the numbers alone would keep
 * the previous player's rows on screen after a switch. */
let launchListKey = '';
let launchListCareer = null;
function refreshLaunchList(force) {
	if (!careerLaunchListEl) return;
	if (!careerRule()) {
		if (launchListCareer !== null) {
			careerLaunchListEl.innerHTML = '';
			launchListKey = '';
			launchListCareer = null;
		}
		return;
	}
	/* 0.7.47 WS4: a career still choosing its opening seat has no record yet,
	 * so hold the previous list until the run starts */
	if (typeof GravityScene !== 'undefined' && GravityScene.careerPlanning()) return;
	const career = activeCareer();
	if (!career) {
		if (launchListCareer !== null) {
			careerLaunchListEl.innerHTML = '';
			launchListKey = '';
			launchListCareer = null;
		}
		return;
	}
	const sim = activeCareerSim();
	const pad = career.at >= 0 ? GravityGame.padAt(career, career.at) : null;
	/* the collection rule prices every row, so flipping it re-ranks the list */
	const key = career.launchBook.version + '|' + pageBookTag() + '|' + pageBookReach() + '|' + career.at + '|' +
		(sim.fieldStatic ? 1 : 0) + '|' + sim.status + '|' +
		(turret.pending ? 1 : 0) + '|' + (careerWaitBusy() ? 1 : 0) + '|' +
		(pad ? Math.round(pad.chargeKwh * 100) : -1) + '|' +
		Math.round(career.ledger.purse * 100) + '|' + Math.round(game.clockSteps / 240) + '|' +
		(harvestTick ? 1 : 0);
	if (!force && career === launchListCareer && key === launchListKey) return;
	launchListCareer = career;
	launchListKey = key;
	careerLaunchListEl.innerHTML = launchListHtml(career);
}

/* a stale book cannot be flown: drop it by hand instead of losing it
 * silently on the next save */
function dropStaleBook() {
	const book = activeCareer().launchBook;
	if (book.entries.length === 0) return;
	const count = book.entries.length;
	recordCareerAction('act', { act: 'bookDrop' });
	GravityGame.resetLaunchBook(book);
	lastAimTrace.origin = aimBody;
	lastAimTrace.angleU = GravityGame.angleUnits(aimAngle);
	lastAimTrace.speedU = GravityGame.speedUnits(aimSpeed);
	lastAimTrace.book = book;
	lastAimTrace.version = book.version;
	lastAimTrace.tag = pageBookTag();
	lastAimTrace.cleared = true;
	careerNotice('cleared ' + count + ' stale saved shots');
	refreshLaunchList(true);
	return true;
}

/* arm a saved shot: the list's one click, then the launch button fires it.
 * The tag and the rail gate are refused with the words the row shows. */
function useBookEntry(index) {
	if (!careerRule() || careerWaitBusy() || turret.pending) return;
	const career = activeCareer();
	const entry = career.launchBook.entries[index];
	if (!entry) return;
	if (!GravityGame.bookReady(career.launchBook, pageBookTag())) {
		careerNotice('saved shot is stale · the gravity field changed · clear the list or scan again');
		return;
	}
	const speed = GravityGame.speedOf(entry.speedU);
	const block = launchBlock(career, entry, speed);
	if (block !== '') {
		careerNotice('saved shot is not firable · ' + block);
		return;
	}
	aimBody = entry.origin;
	aimAngle = GravityGame.angleOf(entry.angleU);
	aimSpeed = speed;
	aiming = false;
	armed = true;
	pressing = false;
	savedArmed = false;
	blockedPlanet = -1;
	placeGripFromSpeed();
	dirty = true;
	launchState = -1;
	hudAt = -Infinity;
	careerNotice('armed from list · ' + planetName(entry.origin) + ' → ' + planetName(entry.body));
	refreshGameUi();
}

function fillCareerPlanets(career) {
	if (!careerPlanetEl) return;
	const picked = careerPickPlanet();
	let html = '';
	for (let i = 0; i < PLANETS; i++) {
		/* 0.8.21 §4: an unrevealed body is not an option in the shop/launch
		 * planet picker — the dropdown would name and locate it */
		if (!planetMask[i] || fogHidden(i)) continue;
		const pad = career.pads[i];
		/* the cap comes before the gear id so a narrow picker clips the tier,
		 * not the answer to "can the ship leave this planet?" */
		const cap = GravityGame.padLift(career, i);
		const note = cap + 1e-9 < GravitySim.SPEED_MIN ? 'cannot lift'
			: Math.round(cap) + ' px/s';
		const gear = i === career.capitalPlanet ? 'imperial EMC-3'
			: pad.catapult
			? pad.catapult.id + ' · ' + claimTag(GravityGame.claimOwner(game.galaxy, i))
			: 'commercial';
		const tag = i === career.capitalPlanet ? ' CAPITAL'
			: i === career.arfPlanet ? ' A.R.F.' : '';
		html += '<option value="' + i + '">' + planetName(i) + (i === career.hq ? ' ★' : '') +
			tag + ' · ' + note + ' · ' + gear + '</option>';
	}
	careerPlanetEl.innerHTML = html;
	careerPlanetEl.value = String(picked);
}
