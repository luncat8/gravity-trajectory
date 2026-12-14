/*
 * Career shop numbers: cost, cap, pad, gear and part text, purse checks, the tier ladder and the shop buttons.
 *
 * Part of the gui family (0.5 plan): a flat global script, no IIFE, no build,
 * file:// friendly. Loaded by index.html; nothing here is exported per file.
 */

'use strict';

/* ── text & cost helpers ── rule text, costs, caps, tiers, picks, shop buttons and records */

function careerRuleText() {
	const career = activeCareer();
	const pads = career.padCount + ' / ' + planetCount + ' pads';
	const tag = GravityGame.careerEndedTag(career);
	/* the practice names itself (0.8.22 §1) */
	const name = GravityGame.freeFlyOn() ? 'practice' : 'career';
	if (tag === 'broke') return name + ' · broke · ' + pads;
	if (tag) return name + ' · ' + tag;
	return name + ' · ' + pads + (career.cheat ? ' · ' + career.cheat : '');
}

/* the scoreboard tag drops the pad count — that lives on the pads/planets
 * row so the rule name stays on one line */
function careerScoreTag() {
	const career = activeCareer();
	const tag = GravityGame.careerEndedTag(career);
	const name = GravityGame.freeFlyOn() ? 'practice' : 'career';
	if (tag) return name + ' · ' + tag;
	return name + (career.cheat ? ' · ' + career.cheat : '');
}

/* --- career drawer: pad readout, shop, task board ------------------- */

/* the planet selector follows the ship until the player picks one */
let careerFollow = true;

/* the running fast-forward: its clock starts at the click and clears on finish */
let careerWaitAnim = null;

function careerCost(career, value) {
	return career.cheat === GravityGame.CHEAT_COMMUNISM ? 0 : value;
}

function costText(value) {
	return value === 0 ? 'free' : value.toFixed(2);
}

/* full-battery cap of one pad for a given ship mass, so the shop can answer
 * "can this pad lift this cargo?" and "what does this part cost in rail
 * speed?" from the same rail model; 0 = no pad */
function padCapMass(catapult, battery, mass) {
	if (catapult === null || battery === null) return 0;
	const cap = OrbitTech.speedLimit(battery.capacity, mass, catapult, activeCareerSim().forceScale);
	return cap > SPEED_MAX ? SPEED_MAX : cap;
}

function padCap(career, catapult, battery) {
	return padCapMass(catapult, battery, career.ship.mass);
}

/* kWh one wait of sunlight buys on that pad's panel */
function panelWaitKwh(career, planet, panel) {
	return panel
		? OrbitTech.solarCharge(panel, career.light[planet], GravityGame.careerWaitPadSeconds())
		: 0;
}

/* kWh one wait adds to that pad's battery (solar over the wait, before the leak) */
function waitGain(career, planet, panel) {
	const item = panel === undefined ? career.pads[planet].panel : panel;
	return panelWaitKwh(career, planet, item).toFixed(2);
}

/* game seconds of sunlight for `panel` on `planet` to cover one full-cap shot */
function panelReadySec(career, planet, pad, panel) {
	const gain = panelWaitKwh(career, planet, panel);
	if (gain <= 0) return 0;
	const cat = pad.catapult || OrbitTech.CATAPULTS[0];
	const bat = pad.battery || OrbitTech.BATTERIES[0];
	const cap = padCap(career, cat, bat);
	const shotKwh = cap > 0 ? OrbitTech.launchEnergy(career.ship.mass, cat, cap) : bat.capacity;
	return Math.max(1, Math.round(shotKwh / gain * GravitySim.WAIT_SEC));
}

/* `91 → 132 px/s`: the cap a row's next tier would buy */
function capArrowText(now, after) {
	if (after <= 0) return '';
	const to = Math.round(after);
	if (now <= 0) return to + ' px/s';
	const from = Math.round(now);
	return from === to ? to + ' px/s' : from + ' → ' + to + ' px/s';
}

/* the cap a row shows is the pad (or fitted part) as it is plus the change the
 * on-offer build/refit makes, so a hover / eye-press reveals the before → after
 * without the row reflowing. `stat` is the row's own read (a part's kg/kN/t, a
 * pad's px/s cap, a panel's kWh/ready); `cap` is the secondary pad-cap column a
 * part refit also moves. Each may carry a `Delta` (signed, diff-coloured).
 * Returns { stat, statDelta, cap, capDelta }. */
function gearCapText(career, planet, pad, kind, next) {
	if (kind === OrbitTech.KIND_PANEL) {
		const item = next || pad.panel;
		if (!item) return { stat: '', statDelta: '', cap: '', capDelta: '' };
		const stat = '+' + waitGain(career, planet, item) + ' kWh · ready in ' +
			panelReadySec(career, planet, pad, item) + ' s';
		return { stat, statDelta: '', cap: '', capDelta: '' };
	}
	const now = padCap(career, pad.catapult, pad.battery);
	if (next === null) return { stat: now > 0 ? Math.round(now) + ' px/s' : '',
		statDelta: '', cap: '', capDelta: '' };
	/* a first catapult arrives with the starter panel and battery */
	const after = kind === OrbitTech.KIND_CATAPULT
		? padCap(career, next, pad.catapult === null ? OrbitTech.BATTERIES[0] : pad.battery)
		: padCap(career, pad.catapult, next);
	const stat = now > 0 ? Math.round(now) + ' px/s' : '';
	const statDelta = Math.round(after) !== Math.round(now)
		? capDeltaToken(Math.round(now), Math.round(after), 'px/s') : '';
	return { stat, statDelta, cap: '', capDelta: '' };
}

/* signed change token: (40, 90, 'kg') -> ' +50 kg'; (89, 88, 'px/s') -> ' −1 px/s' */
function capDeltaToken(from, to, unit) {
	const d = to - from;
	if (d === 0) return '';
	return (d > 0 ? ' +' : ' −') + Number(Math.abs(d).toFixed(2)) + ' ' + unit;
}

/* the always-on read with the refit/build delta interleaved per metric, e.g.
 * `40 kg<span class="capDelta"> +50 kg</span> · 89 px/s<span class="capDelta"> −1 px/s</span>`
 * — a hover (fine pointer) or the row's eye press (touch) reveals the deltas,
 * which sit in hidden spans that reserve their width so the row never shifts.
 * `text` may also be a plain string (legacy paths). */
function capHtml(text) {
	if (text === '' || text == null) return '';
	if (typeof text === 'string') return '<span class="careerCap">' + text + '</span>';
	let s = text.stat || '';
	if (text.statDelta) s += '<span class="capDelta">' + text.statDelta + '</span>';
	if (text.cap) {
		s += (s ? ' · ' : '') + text.cap;
		if (text.capDelta) s += '<span class="capDelta">' + text.capDelta + '</span>';
	}
	if (text.hullDelta) s += '<span class="capDelta">' + text.hullDelta + '</span>';
	return '<span class="careerCap">' + s + '</span>';
}

/* the next record above the installed one that is buildable right now
 * (a pad starts from nothing). Unknown stock tiers (e.g. EMC-3/4/5 before
 * science) are skipped — they have to be researched first. */
function nextTier(career, table, current) {
	const tier = current ? current.tier : 0;
	for (let i = 0; i < table.length; i++) {
		if (table[i].tier <= tier) continue;
		if (GravityGame.gearKnown(career, table[i])) return table[i];
	}
	return null;
}

/* shop buttons carry the table index, not the tier: tables differ per kind.
 * The practice's IMP/FT scalars fit a tuned copy of a ladder part, so the
 * lookup matches on the id as well as the record. */
function tierIndex(table, item) {
	if (!item) return -1;
	for (let i = 0; i < table.length; i++) {
		if (table[i] === item || table[i].id === item.id) return i;
	}
	return -1;
}

function careerPickPlanet() {
	const career = activeCareer();
	if (careerFollow) return careerPickFallback(career);
	const raw = careerPlanetEl ? careerPlanetEl.value : '';
	const picked = raw === '' ? -1 : Math.round(Number(raw));
	if (picked >= 0 && picked < PLANETS) return picked;
	return careerPickFallback(career);
}

/* the planet the shop and pad blocks address: the ship's planet, else its HQ,
 * else the Capital (a no-HQ space/capital start has neither a home nor a
 * landed planet while it is in flight) */
function careerPickFallback(career) {
	if (career.at >= 0) return career.at;
	if (career.hq >= 0) return career.hq;
	return career.capitalPlanet >= 0 ? career.capitalPlanet : 0;
}

function careerNotice(text) {
	if (!careerMsgEl) return;
	careerMsgEl.textContent = text;
	careerMsgEl.hidden = text === '';
	commsInvalidate();
}

function shopButton(label, act, kind, tier, disabled, title, costly) {
	return shopButtonRef(label, act, kind, 'data-tier="' + tier + '"', disabled, title, costly);
}

/* `ref` names the record: a table tier, or the id of a research prototype;
 * `costly` marks the purse itself as the blocker, so the price stays red
 * instead of fading like a state gate (in flight, cargo, no catapult) */
function shopButtonRef(label, act, kind, ref, disabled, title, costly) {
	return '<button class="miniBtn' + (disabled && costly ? ' costly' : '') +
		'" data-act="' + act + '" data-kind="' + kind + '" ' + ref +
		(disabled ? ' disabled' : '') + ' title="' + title + '">' + label + '</button>';
}

/* a price the purse cannot cover: the shop shows exactly what the click would
 * get, so it asks the one money gate and owns no purse logic of its own */
function purseTooSmall(career, price) {
	return !GravityGame.canPay(career, price);
}

function recordRef(table, item) {
	const index = tierIndex(table, item);
	return index >= 0 ? 'data-tier="' + index + '"' : 'data-item="' + item.id + '"';
}

/* a button's record: its table tier, or its prototype id (null when unknown) */
function shopRecord(data) {
	if (data.item) return GravityGame.prototypeById(activeCareer(), data.kind, data.item);
	const table = TECH_TABLES[data.kind];
	if (!table) return null;
	return table[Math.round(Number(data.tier))] || null;
}

/* §11 balance tooling: the spec a row shares is the tier on offer, else
 * the one fitted; copy stays enabled with an empty purse or a closed career */
function copyButtonHtml(row, item) {
	if (!item) return '';
	return shopButtonRef('⧉', 'copy', row.kind, recordRef(row.table, item), false,
		'copy the balance spec of ' + item.id);
}

/* the eye that reveals a row's before → after delta where there is no cursor:
 * a tap toggles it; on cursor devices the same read shows on hover. Only rows
 * whose offer changes something get one. */
function peekButtonHtml(info) {
	if (!info || (!info.statDelta && !info.capDelta && !info.hullDelta)) return '';
	return '<button class="miniBtn peekBtn" data-act="peek" ' +
		'title="preview the before → after stats · hover on desktop, tap here on touch">👁</button>';
}

function careerTagText() {
	const career = activeCareer();
	const at = career.at;
	const where = at < 0 ? 'lost in space'
		: at === career.hq ? 'HQ ' + planetName(at)
		: 'at ' + planetName(at) + ' · HQ ' + planetName(career.hq);
	const tag = GravityGame.careerEndedTag(career);
	const state = tag ? ' · ' + tag : '';
	return where + state;
}

/* ── fuel, repair & bribe blocks ── impulse note, fuel gauge and HUD, bribe UI, repair and fuel blocks */

function shipImpulseNote(ship) {
	if (!ship.engine || ship.tank.fuelCap <= 0) return '';
	const remDv = OrbitTech.impulseDeltaV(ship.fuelKg, ship.engine, ship.mass, ship.fuelKg);
	const burnCap = OrbitTech.burnLimit(ship.fuelKg, ship.engine, ship.mass);
	if (remDv <= 0.05) return ' · tank empty';
	return ' · Δv ' + remDv.toFixed(1) + ' px/s' +
		(burnCap < remDv - 0.05 ? ' (burn ' + burnCap.toFixed(1) + ')' : '');
}

function fuelGaugeText(ship) {
	const cap = ship.tank ? ship.tank.fuelCap : 0;
	return ship.fuelKg.toFixed(1) + ' / ' + cap + ' kg';
}

function refreshFuelHud() {
	const career = activeCareer();
	const ship = career.ship;
	const gauge = $('careerFuel');
	if (gauge) gauge.textContent = fuelGaugeText(ship);
	const bar = $('careerFuelBar');
	if (bar) bar.style.width = (ship.tank && ship.tank.fuelCap > 0
		? Math.round(ship.fuelKg / ship.tank.fuelCap * 100) : 0) + '%';
	syncPadChargeUi(career);
	syncBribeUi(career);
}

/* The bribe is law-priced from the live visit value, which grows while the
 * clock runs, but the pad block is rebuilt only on career events — so a sitting
 * ship used to show the price it had at touchdown (0.5.x: 3.60 on the button,
 * 3.75 owed five flight seconds later). Reprice the one node in place; the
 * refusal reason is a state the event path already owns. */
function syncBribeUi(career) {
	const btn = $('careerBribe');
	if (!btn) return;
	const at = career.at;
	if (at < 0) return;
	const market = career.market || game.market;
	/* any refusal is a state the event path rebuilds on; only the price drifts */
	if (GravityGame.bribeRefusal(career, market, at) !== '') return;
	const amount = GravityGame.bribeAmount(market, at, game.clockSteps);
	const text = 'bribe rulers · +' + amount.toFixed(2);
	if (text !== btn.textContent) btn.textContent = text;
	btn.disabled = !(amount > 0);
}

/* ship condition and its full repair: a service on any planet the ship stands on */
function repairBlockHtml(career) {
	const cost = GravityGame.repairCost(career);
	const worn = career.ship.condition < 1;
	const poor = purseTooSmall(career, cost);
	/* repair is a service on the planet under the ship — never in flight */
	const landed = career.ended === GravityGame.CAREER_OPEN && career.at >= 0 && !career.flying;
	const why = !worn ? 'the ship is as new'
		: !landed ? 'no repair in space · land first'
		: poor ? 'purse cannot cover the repair'
		: 'full repair · wear costs visits and launches at 0 %';
	return '<div class="careerRow"><span>condition ' + conditionText(career) +
		(worn ? ' · repair ' + costText(cost) : '') + ' · ' + hullText(career) +
		'</span><span class="careerBtns">' +
		shopButtonRef('repair', 'repair', 'ship', '', !worn || !landed || poor,
			why, worn && poor) +
		'</span></div>';
}

/* Fuel is a transaction on the planet under the ship, not a property of the
 * selected shop planet. Conversion reads only the owner's unreserved charge. */
function fuelBlockHtml(career) {
	if (GravityGame.emptyWorld(career, career.at)) {
		return repairBlockHtml(career) + '<div class="careerLine dim">uninhabited · no refuelling until a colony is founded</div>';
	}
	const ship = career.ship;
	const cap = ship.tank ? ship.tank.fuelCap : 0;
	const ready = career.ended === GravityGame.CAREER_OPEN && ship.engine !== null && cap > 0;
	const room = Math.max(0, cap - ship.fuelKg);
	const pad = career.pads[career.at];
	const free = pad.catapult !== null ? Math.max(0, pad.chargeKwh - pad.reservedKwh) : 0;
	const step = GravityGame.FUEL_BUY_STEP;
	const rate = GravityGame.FUEL_KG_PER_KWH;
	const price = GravityGame.fuelPrice(career);
	const produceKg = Math.min(Math.floor(room), Math.floor(free * rate + 1e-9));
	const buyKg = price > 0 && !GravityGame.negativeBalanceLaunchOn()
		? Math.min(room, Math.max(0, career.ledger.purse) / price) : room;
	const pct = cap > 0 ? Math.round(ship.fuelKg / cap * 100) : 0;
	let html = repairBlockHtml(career) +
		'<div class="careerLine">fuel <span id="careerFuel">' + fuelGaugeText(ship) +
		'</span>' + (ready ? '' : ' · fit engine + tank') + '</div>' +
		'<div class="careerBar"><i id="careerFuelBar" style="width:' + pct + '%"></i></div>' +
		'<div class="careerLine dim">' + step + ' kg = ' + (step / rate).toFixed(2) +
		' kWh own charge or ' + costText(step * price) + '</div><div class="careerRow"><span class="careerBtns">';
	const why = !ready ? 'needs an engine and a fuel tank' : room <= 0 ? 'tank is full'
		: produceKg <= 0 ? 'no unreserved charge on your own pad' : 'convert own battery charge';
	html += shopButtonRef('charge → fuel +' + Math.min(step, produceKg) + ' · ' +
		(Math.min(step, produceKg) / rate).toFixed(2) + ' kWh', 'produceFuel', 'fuel', 'data-kg="' + step + '"',
		!ready || produceKg <= 0, why);
	const buyWhy = !ready ? 'needs an engine and a fuel tank' : room <= 0 ? 'tank is full'
		: buyKg <= 0 ? 'purse cannot buy fuel' : 'buy fuel on a settled planet';
	const buyPoor = ready && room > 0 && buyKg <= 0;
	html += shopButtonRef('buy fuel +' + Math.min(step, buyKg).toFixed(buyKg < step ? 1 : 0) + ' · ' +
		costText(Math.min(step, buyKg) * price), 'buyFuel', 'fuel', 'data-kg="' + step + '"',
		!ready || buyKg <= 0, buyWhy, buyPoor);
	return html + '</span></div>';
}

/* ── pads, claims & parts ── EMC claim rings, pad blocks, gear/part/prototype rows */
/* who owns which planet's EMC claim, counted per player */
function claimCounts() {
	const counts = new Array(bot.count + 1).fill(0);
	for (let i = 0; i < PLANETS; i++) {
		const owner = GravityGame.claimOwner(game.galaxy, i);
		if (owner >= 0 && owner < counts.length) counts[owner] += 1;
	}
	return counts;
}

function claimTag(owner) {
	if (owner === GravityGame.OWNER_CAPITAL) return 'imperial';
	if (owner === GravityGame.OWNER_REBEL) return 'rebels';
	if (owner === GravityGame.OWNER_EMPTY) return 'uninhabited';
	if (owner === GravityGame.OWNER_STAR) return 'lone star';
	if (owner < 0) return 'commercial';
	return owner === 0 ? 'YOU' : RIVAL_TAGS[owner - 1];
}

/* how fast a rebellion's fly-by payout is ramping, as the pill shows it */
function rebelMultiple(planet) {
	const market = game.market;
	const age = GravityGame.politicsSeconds(market, game.clockSteps) -
		GravityGame.politicsSeconds(market, market.rebelSinceStep[planet]);
	return OrbitEcon.flybyMultiplier(age);
}

/* (0.5.12) the politics of the planet under the ship: rot, the bribe the
 * rulers offer, an arrest transport, the rebellion and its medical quest.
 * Rebuilt only when the drawer refreshes, so strings are fine here. */
function politicsBlockHtml(career) {
	const at = career.at;
	if (at < 0) return '';
	const market = game.market;
	let html = '';
	if (career.arrested) {
		const left = Math.max(0, Math.round((career.arrestUntilStep - game.clockSteps) * DT));
		html += '<div class="careerLine warn">under arrest · Capital transport ' + left +
			' s · no planning until it lands</div>';
	}
	const task = career.contract >= 0 ? career.tasks[career.contract] : null;
	if (task && task.kind === GravityGame.TASK_MEDIC) {
		html += '<div class="careerLine">medical · ' + (task.aboard > 0
			? task.aboard + ' patients → ' + planetName(career.capitalPlanet)
			: task.medics + ' medics → ' + planetName(task.to)) + '</div>';
	}
	if (at === career.capitalPlanet || at === career.arfPlanet) return html;
	if (market.rebel[at]) {
		html += '<div class="careerLine warn">rebellion · patients ' + market.patients[at] +
			' · visits pay ×' + rebelMultiple(at).toFixed(2) + ' · no building here</div>';
	} else if (market.seized[at]) {
		html += '<div class="careerLine warn">seized rail · commercial fee · no building here</div>';
	}
	/* The bribe is a state, not a price: the button stands on the pad block
	 * from the landing until this visit has carried one, and the next landing
	 * (here or anywhere else) opens it again. The once-per-visit test is the
	 * law's own `bribeWindowOpen`, never a second copy of the stamp
	 * state, so a hidden button and an owed bribe cannot disagree. */
	const bribed = !GravityGame.bribeWindowOpen(market, at);
	const rot = Math.round(market.corruption[at]);
	html += '<div class="careerLine dim">corruption ' + rot + '%' +
		(bribed ? ' · bribed this visit' : '') +
		(market.quiet[at] ? ' · quiet · no reports until quelled' : '') + '</div>';
	html += quietRowHtml(career, market, at);
	if (bribed || career.ended !== GravityGame.CAREER_OPEN) return html;
	const amount = GravityGame.bribeAmount(market, at, game.clockSteps);
	const reason = GravityGame.bribeRefusal(career, market, at);
	const offered = amount > 0;
	/* the button shows the rule, not just the price, and it is priced even
	 * when the lord owes nothing, so a player never wonders where the bribe
	 * went; only a bot walks away from a small one — that is advice here */
	const title = reason !== '' ? reason
		: offered ? 'the rulers pay for this visit\u2019s silence: its value \u00d7 ' +
			OrbitEcon.BRIBE_VALUE_COEF.toFixed(0) + ' · corruption +' +
			OrbitEcon.bribeCorruption(amount).toFixed(2) +
			' · the report is taken back, so the world rots on as if never visited' +
			(amount > OrbitEcon.BRIBE_MIN ? '' : ' · a bot leaves anything under ' +
				OrbitEcon.BRIBE_MIN.toFixed(2) + ' alone') + ' · high rot can end in arrest'
		: 'nothing to take: the visit value is 0.00 · wait for visit value to grow';
	html += '<div class="careerRow" data-help="politics"><span class="careerBtns">' +
		'<button class="miniBtn" data-act="bribe" id="careerBribe"' +
		(reason !== '' || !offered ? ' disabled' : '') +
		' title="' + title + '">bribe rulers · +' + amount.toFixed(2) + '</button></span></div>';
	if (reason === '' && !offered) {
		html += '<div class="careerLine dim">nothing to take yet · wait for visit value to grow</div>';
	}
	return html;
}

/* go quiet (0.6.1): offered only while the law allows it — a rotten planet
 * under a ship that still carries its device — so the row is the news */
function quietRowHtml(career, market, at) {
	if (GravityGame.quietRefusal(career, market, at) !== '') return '';
	const device = career.ship.obs;
	return '<div class="careerRow" data-help="politics"><span class="careerBtns">' +
		'<button class="miniBtn" data-act="quiet" title="take ' + device.id + ' off here: ' +
		planetName(at) + ' stops reporting for every company until medics quell it · visits pay ' +
		'nothing there, the unreported value keeps growing and only a bribe cashes it · the device ' +
		'goes to the shelf (ship \u2212' + device.mass.toFixed(1) + ' t, no reports anywhere) until ' +
		'you refit it under ship refit">go quiet · ' + planetName(at) + '</button></span></div>';
}

/* fragile load aboard (0.6.3): whether the rail under the ship can break it */
function fragileLineHtml(career, at) {
	const task = career.contract >= 0 ? career.tasks[career.contract] : null;
	if (!task || !task.fragile || task.state !== GravityGame.TASK_LOADED) return '';
	const lift = GravityGame.padLift(career, at);
	const safe = lift <= GravityGame.FRAGILE_SPEED;
	return '<div class="careerLine' + (safe ? '' : ' warn') + '">fragile load aboard · ' +
		fragileLimitText() + ' · this rail reaches ' + Math.round(lift) + ' px/s' +
		(safe ? ' · safe at any aim' : ' · aim softer or it breaks') + '</div>';
}

/* the guest tax a foreign rail on the picked planet would charge before a
 * shot is fired, beside the EMC rows: the bot's rail order
 * (own → rival → commercial) made legible */
function rivalTaxLineHtml(career, planet) {
	const owner = GravityGame.padOwner(career, planet);
	if (owner === career.index || owner === GravityGame.OWNER_COMMERCIAL ||
		owner === GravityGame.OWNER_CAPITAL) return '';
	const fee = GravityGame.launchFee(career, planet, GravitySim.SPEED_MIN);
	const tag = owner === GravityGame.OWNER_REBEL ? 'rebel' : claimTag(owner);
	return '<div class="careerLine dim">' + tag + ' rail · guest tax ' +
		costText(careerCost(career, fee)) + ' at min speed</div>';
}

function claimLineHtml() {
	const counts = claimCounts();
	let text = 'EMC claims · YOU ' + counts[0];
	for (let i = 1; i <= bot.count && i < counts.length; i++) {
		text += ' · ' + RIVAL_TAGS[i - 1] + ' ' + counts[i];
	}
	return '<div class="careerLine dim">' + text + '</div>';
}

/* the two numbers a guest weighs: what this rail charges at the slowest
 * shot, and the free own-rail launch it stands against */
function guestFeeClause(career, planet) {
	const fee = GravityGame.launchFee(career, planet, GravitySim.SPEED_MIN);
	return 'fee ' + costText(careerCost(career, fee)) + ' · own 0.00';
}

/* the HQ facility row (0.7.49): radar builds at the HQ only, and once */
function radarRowHtml(career, at) {
	if (at !== career.hq || career.hq < 0) return '';
	if (career.radar) {
		return '<div class="careerLine dim">radar at HQ · every ship\u2019s predicted landing is on the radar (the predicted box in the view bar)</div>';
	}
	if (career.ended !== GravityGame.CAREER_OPEN) return '';
	const cost = careerCost(career, GravityGame.RADAR_COST);
	const poor = purseTooSmall(career, cost);
	return '<div class="careerRow"><span class="careerBtns">' +
		'<button class="miniBtn' + (poor ? ' costly' : '') + '" data-act="radar"' +
		(poor ? ' disabled' : '') +
		' title="build the radar at this HQ: a ghost on every ship\u2019s predicted trajectory with the time to its landing, own and rivals alike \u00b7 building it also ticks the predicted checkbox in the view bar \u00b7 hovering or pressing a rival ship reveals its path even with the box off \u00b7 best on long flights and simultaneous starts: see a rival\u2019s move, then out-aim or dodge">build radar \u00b7 ' +
		costText(cost) + '</button></span></div>';
}

function padBlockHtml(career) {
	const at = career.at;
	if (at < 0) return '<div class="careerLine warn">lost in space · evacuate to HQ</div>';
	const pad = career.pads[at];
	const ship = career.ship;
	const cargo = ship.cargoTons > 0 ? ' · cargo ' + ship.cargoTons + ' t' : '';
	const claim = GravityGame.claimOwner(game.galaxy, at);
	const emptyHere = GravityGame.emptyWorld(career, at);
	const special = at === career.capitalPlanet ? ' · CAPITAL'
		: at === career.arfPlanet ? ' · A.R.F.' : '';
	let html = '<div class="careerLine"><b>' + planetName(at) + (at === career.hq ? ' · HQ' : '') +
		special + '</b> · ' + ship.mass.toFixed(1) + ' t' + cargo + ' · ' +
		(emptyHere ? 'no EMC' : claimTag(claim) + ' EMC') + '</div>';
	html += '<div class="careerLine dim">ship ' + ship.hold.id + ' · ' +
		(ship.engine ? ship.engine.id : 'no engine') + ' · ' + ship.tank.id +
		shipImpulseNote(ship) + '</div>';
	html += radarRowHtml(career, at);
	html += politicsBlockHtml(career) + fragileLineHtml(career, at);
	if (at === career.capitalPlanet) {
		const lift = GravityGame.padLift(career, at);
		html += '<div class="careerLine">free imperial EMC-3 · lifts to ' + Math.round(lift) +
			' px/s · always charged</div>' +
			'<div class="careerLine dim">the Empire owns this resort · no building, claims or upgrades · ' +
			'entry ' + CAPITAL_PROFIT_TEXT + ' · taking work refunds +' +
			GravityGame.CAPITAL_REFUND.toFixed(2) + '</div>';
		return html;
	}
	if (emptyHere) {
		html += '<div class="careerLine warn">uninhabited world · no EMC rail</div>';
		if (ship.colonyKit) {
			html += '<div class="careerRow"><span class="careerBtns">' +
				shopButton('found colony · ' + planetName(at), 'foundColony', '', 0,
					GravityGame.foundRefusal(career) !== '',
					'consume the colonization kit to found a colony on ' + planetName(at) +
					' · activates trade port and commercial EMC-1') + '</span></div>';
		} else {
			html += '<div class="careerLine dim">no colonization kit aboard · evacuate ' +
				costText(GravityGame.evacuationCost(career)) + ' · ' +
				Math.round(GravityGame.evacuationSeconds(career)) + ' s</div>';
		}
		html += claimLineHtml();
		return html + fuelBlockHtml(career);
	}
	if (career.commercialPlanet === at) {
		const lift = GravityGame.padLift(career, at);
		html += '<div class="careerLine">' + GravityGame.railOwnerText(career, at) + ' selected · ' +
			guestFeeClause(career, at) +
			' · lifts to ' + Math.round(lift) + ' px/s</div>';
	}
	if (pad.catapult === null) {
		const first = OrbitTech.CATAPULTS[0];
		const cost = careerCost(career, first.buildCost);
		const poor = purseTooSmall(career, cost);
		const occupied = !GravityGame.planetBuildable(career, at);
		const fresh = padCap(career, first, OrbitTech.BATTERIES[0]);
		const lift = GravityGame.padLift(career, at);
		const heavy = lift + 1e-9 < GravitySim.SPEED_MIN;
		const claimOwnerIdx = GravityGame.claimOwner(game.galaxy, at);
		html += '<div class="careerLine warn">no EMC here · ' +
			(occupied ? claimTag(claimOwnerIdx) + ' rail' : GravityGame.railOwnerText(career, at)) +
			' · ' + guestFeeClause(career, at) + '</div>' +
			'<div class="careerLine dim">lifts ' + ship.mass.toFixed(1) + ' t to ' +
			Math.round(lift) + ' px/s' + (heavy
				? ' · too heavy · evacuate ' + costText(GravityGame.evacuationCost(career)) +
					' · ' + Math.round(GravityGame.evacuationSeconds(career)) + ' s'
				: ' · charged for you') + '</div>';
		if (occupied) {
			html += '<div class="careerLine dim">' + claimTag(claimOwnerIdx) +
				' already owns this planet · use their rail or the commercial one</div>';
		} else {
			html += '<div class="careerRow"><span class="careerBtns">' +
				shopButton('build ' + first.id + ' here · ' + costText(cost), 'build', 'catapult', 0,
					poor,
					'build your own EMC-1 on ' + planetName(at) + ' · full battery lifts ' +
						ship.mass.toFixed(1) + ' t to ' + Math.round(fresh) + ' px/s · claims the planet', poor) +
				capHtml(capArrowText(0, fresh)) + '</span></div>';
		}
		html += claimLineHtml();
		return html + fuelBlockHtml(career);
	}
	const limit = activeCareerSim().speedLimit(at);
	const full = padCap(career, pad.catapult, pad.battery);
	const shot = OrbitTech.launchEnergy(ship.mass, pad.catapult, limit);
	const frac = pad.battery.capacity > 0 ? pad.chargeKwh / pad.battery.capacity : 0;
	html += '<div class="careerLine">' + pad.catapult.id + ' · ' + pad.panel.id + ' · ' +
		pad.battery.id + ' · <span id="careerPadCharge">' + pad.chargeKwh.toFixed(2) + ' / ' +
		pad.battery.capacity.toFixed(2) + ' kWh</span></div>';
	html += '<div class="careerBar"><i id="careerPadBar" style="width:' + Math.round(frac * 100) + '%"></i></div>';
	/* a pad on a full battery is rail-limited: say "full" only when the charge bites */
	const fullNote = Math.round(full) === Math.round(limit) ? ''
		: ' · full ' + Math.round(full) + ' px/s';
	html += '<div class="careerLine dim">max ' + Math.round(limit) + ' px/s' + fullNote +
		' · shot ' + shot.toFixed(2) + ' kWh</div>';
	if (limit < SPEED_MIN && full >= SPEED_MIN) {
		const need = OrbitTech.launchEnergy(ship.mass, pad.catapult, SPEED_MIN) - pad.chargeKwh;
		const gain = panelWaitKwh(career, at, pad.panel);
		if (need > 0 && gain > 0) {
			const sec = Math.max(1, Math.ceil(need / gain * GravitySim.WAIT_SEC));
			html += '<div class="careerLine dim">solar +' + gain.toFixed(2) +
				' kWh/wait · ready in ' + sec + ' s</div>';
		}
	}
	if (full < GravitySim.SPEED_MIN) {
		html += '<div class="careerLine warn">cannot lift ' + ship.mass.toFixed(1) +
			' t · buy a bigger rail below</div>';
	}
	html += claimLineHtml();
	return html + fuelBlockHtml(career);
}

/* the record a gear row offers to build: the next known stock tier above the
 * installed one, else the lowest researched prototype that still upgrades
 * this pad — so `max` only prints when nothing at all is buildable. Unknown
 * stock tiers (e.g. EMC-3/4/5 before science) are skipped — they have to be
 * researched first, so the row's `max` names them instead. */
function gearNext(career, row, pad) {
	const stock = nextTier(career, row.table, pad[row.kind]);
	if (stock) return stock;
	const list = GravityGame.prototypesOf(career, row.kind) || [];
	let best = null;
	for (let i = 0; i < list.length; i++) {
		const item = list[i];
		if (!gearFits(pad, row.kind, item)) continue;
		if (best === null || item.tier < best.tier ||
			(item.tier === best.tier && item.buildCost < best.buildCost)) best = item;
	}
	return best;
}

/* first stock tier above the installed one that science has not unlocked */
function lockedTier(career, row, cur) {
	const tier = cur ? cur.tier : 0;
	for (let i = 0; i < row.table.length; i++) {
		if (row.table[i].tier > tier && !GravityGame.gearKnown(career, row.table[i]))
			return row.table[i];
	}
	return null;
}

function gearRowHtml(career, row, planet, next) {
	const pad = career.pads[planet];
	const cur = pad[row.kind];
	const cap = gearCapText(career, planet, pad, row.kind, next);
	let html = '<div class="careerRow"><span class="careerKind">' + row.label + '</span>' +
		'<span class="careerNow">' + (cur ? cur.id : 'none') + '</span>' +
		capHtml(cap) + '<span class="careerBtns">';
	if (next === null) {
		/* nothing buildable here now: say so, and name the next stock tier
		 * when it is only waiting for science */
		const locked = lockedTier(career, row, cur);
		return html + '<i>max</i>' + (locked ? capHtml(locked.id + ' · needs science') : '') +
			' ' + copyButtonHtml(row, cur) + '</span></div>';
	}
	if (cur === null && row.kind !== OrbitTech.KIND_CATAPULT) {
		return html + '<i>needs a catapult</i></span></div>';
	}
	const buildCost = careerCost(career, next.buildCost);
	const poor = purseTooSmall(career, buildCost);
	const btnTitle = row.kind === OrbitTech.KIND_PANEL && cur
		? 'build ' + next.id + ' on ' + planetName(planet) + ' · +' +
			waitGain(career, planet, cur) + ' → +' + waitGain(career, planet, next) +
			' kWh · ready in ' + panelReadySec(career, planet, pad, cur) + ' → ' +
			panelReadySec(career, planet, pad, next) + ' s'
		: 'build ' + next.id + ' on ' + planetName(planet) +
			(tierIndex(row.table, next) < 0 ? ' · ' + protoGearNoteText(row.kind, next) : '');
	html += shopButtonRef(next.id + ' · ' + costText(buildCost), 'build', row.kind,
		recordRef(row.table, next), poor, btnTitle, poor);
	html += bulkButtonHtml(career, row, next, recordRef(row.table, next));
	html += peekButtonHtml(cap);
	html += copyButtonHtml(row, next);
	return html + '</span></div>';
}

/* `all N`: one upgrade applied to every already-built facility that is below
 * it — a table tier and a researched prototype share the rule and the total */
function bulkButtonHtml(career, row, item, ref) {
	let count = 0;
	for (let i = 0; i < career.pads.length; i++) {
		if (OrbitTech.upgrades(career.pads[i], row.kind, item)) count += 1;
	}
	if (count === 0) return '';
	const cost = GravityGame.bulkUpgradeCost(career, row.kind, item);
	const poor = purseTooSmall(career, cost);
	return shopButtonRef('all ' + count + ' · ' + costText(cost), 'bulk', row.kind, ref,
		poor,
		'fit ' + item.id + ' to ' + count + ' built ' + row.label + (count === 1 ? '' : 's'),
		poor);
}

/* what a part row leads with: hold tons, tank fuel kg, engine thrust kN,
 * and the observation device's report range (none: visits do not report) */
function partStatText(kind, item) {
	if (item === null) return kind === OrbitTech.KIND_ENGINE ? '0 kN' : 'none';
	if (kind === OrbitTech.KIND_HOLD) return item.capacity + ' t';
	if (kind === OrbitTech.KIND_TANK) return item.fuelCap + ' kg';
	if (kind === OrbitTech.KIND_OBS) return item.fitted ? 'range ×' + item.strength : 'no reports';
	return item.thrust + ' kN';
}

/* heaviest owned tier below the fitted one: the free way back to a lighter
 * ship; null when nothing lighter is owned (a hold/tank always has a tier 0).
 * When a prototype is fitted, an owned ladder item on that same integer rung
 * is also offered so the player can always swap back to the standard part. */
function lighterTier(career, table, cur) {
	if (cur === null) return null;
	const proto = tierIndex(table, cur) < 0;
	for (let i = table.length - 1; i >= 0; i--) {
		const ok = proto ? table[i].tier <= cur.tier : table[i].tier < cur.tier;
		if (ok && career.owned[table[i].id]) return table[i];
	}
	return null;
}

/* full-battery cap of the pad under the ship with `item` in `kind` and the
 * ship as loaded now: the refit is made anywhere, so the cap that matters is
 * the rail the ship stands on, and HQ only when it is still in flight */
function partCap(career, row, item) {
	const pad = career.pads[career.at >= 0 ? career.at : career.hq];
	return padCapMass(pad.catapult, pad.battery,
		OrbitTech.refitMass(career.ship, row.kind, item, career.ship.cargoTons));
}

/* the fitted part as it is (`stat` kg/kN/t · `cap` px/s) and, when a refit is
 * on offer, the change it makes (`statDelta` · `capDelta`) — revealed on hover
 * (cursor) or eye-press (touch) so a heavy fit reads as a launch limit before
 * it is fitted without reflowing the row. `change` undefined prints the fit as
 * it is, null means the empty engine slot. Returns { stat, statDelta, cap, capDelta }. */
function partCapText(career, row, cur, change) {
	const now = partCap(career, row, cur);
	const after = change === undefined ? now : partCap(career, row, change);
	const stat = partStatText(row.kind, cur);
	const statDelta = change === undefined ? '' : partStatDelta(row.kind, cur, change);
	const cap = now > 0 ? Math.round(now) + ' px/s' : '';
	const capDelta = (change !== undefined && Math.round(after) !== Math.round(now))
		? capDeltaToken(Math.round(now), Math.round(after), 'px/s') : '';
	return { stat, statDelta, cap, capDelta, hullDelta: hullDeltaText(career, row.kind, change) };
}

/* the strength pool a refit leaves (0.7.3): ` · hull 100 → 60`, '' when unchanged */
function hullDeltaText(career, kind, change) {
	if (change === undefined) return '';
	const now = Math.round(GravityGame.shipStrength(career));
	const after = Math.round(OrbitTech.refitStrength(career.ship, career.hullScience, kind, change));
	return after === now ? '' : ' · hull ' + now + ' → ' + after;
}

/* the signed change a refit makes to the part's own stat (hold t, tank kg,
 * engine kN, report range ×) */
function partStatDelta(kind, cur, change) {
	const from = statValue(kind, cur);
	const to = statValue(kind, change);
	if (to === from) return '';
	return capDeltaToken(from, to, statUnit(kind));
}

function statValue(kind, item) {
	if (item === null) return 0;
	if (kind === OrbitTech.KIND_HOLD) return item.capacity;
	if (kind === OrbitTech.KIND_TANK) return item.fuelCap;
	if (kind === OrbitTech.KIND_OBS) return item.strength;
	return item.thrust;
}

function statUnit(kind) {
	if (kind === OrbitTech.KIND_HOLD) return 't';
	if (kind === OrbitTech.KIND_TANK) return 'kg';
	if (kind === OrbitTech.KIND_OBS) return '×';
	return 'kN';
}

/* what greys a refit button out beyond flight, cargo and purse: the obs
 * uninstall gate on the way back, the hull floor on any fit */
function hullOrUninstallRefusal(career, kind, item, back) {
	const why = GravityGame.partRefusal(career, kind, item);
	return back || why === GravityGame.HULL_WEAK ? why : '';
}

/* one refit button: forward buys/installs the next tier, `back` returns to
 * an owned lighter one (item null = strip the engine). Any landed ship can be
 * refitted; only a ship still in flight is gated — plus the observation
 * uninstall, which waits for the go-quiet corruption line (plus the rebel-planet exception) (0.7.50). */
function partButtonHtml(career, row, item, back) {
	const landed = career.at >= 0;
	const at = landed ? career.at : career.hq;
	const owned = item === null || Boolean(career.owned[item.id]);
	/* the practice refit is free (0.8.22 §3.2): the parts menu replaces
	 * research, so the outfitting is never the subject of a practice */
	const free = owned || GravityGame.freeFlyOn();
	const price = free ? 0 : careerCost(career, item.buildCost);
	const fits = row.kind !== OrbitTech.KIND_HOLD || item.capacity >= career.ship.cargoTons;
	const name = item === null ? 'no engine' : item.id;
	const mass = OrbitTech.refitMass(career.ship, row.kind, item, career.ship.cargoTons);
	const dv = OrbitTech.refitDeltaV(career.ship, row.kind, item, career.ship.cargoTons);
	const burnCap = OrbitTech.refitBurnLimit(career.ship, row.kind, item, career.ship.cargoTons);
	const dvNote = dv > 0
		? ' · Δv ' + dv.toFixed(1) + ' px/s' +
			(burnCap < dv - 0.05 ? ' (burn ' + burnCap.toFixed(1) + ')' : '')
		: '';
	/* the obs uninstall is the plain `back OBS-0`: partRefusal enforces it */
	const refusal = landed && (back ? row.kind === OrbitTech.KIND_OBS : true)
		? hullOrUninstallRefusal(career, row.kind, item, back) : '';
	const title = 'refit ' + name + (landed ? '' : ' · land on a planet first') + ' · ' +
		partStatText(row.kind, item) + ' · ship ' + mass.toFixed(1) + ' t · hull ' +
		Math.round(OrbitTech.refitStrength(career.ship, career.hullScience, row.kind, item)) + ' · ' +
		planetName(at) + ' cap ' + Math.round(partCap(career, row, item)) + ' px/s' + dvNote +
		(fits ? '' : ' · drops ' + career.ship.cargoTons + ' t cargo first') +
		(refusal ? ' · ' + refusal : '');
	const label = back ? 'back ' + name
		: (free ? 'fit ' : 'buy ') + name + ' · ' + costText(price);
	const poor = purseTooSmall(career, price);
	return shopButton(label, 'part', row.kind,
		item === null ? NO_TIER : tierIndex(row.table, item),
		!landed || !fits || poor || Boolean(refusal), title, poor && landed && fits);
}

function partRowHtml(career, row) {
	const cur = career.ship[row.kind];
	const next = nextTier(career, row.table, cur);
	const engine = row.kind === OrbitTech.KIND_ENGINE;
	const back = lighterTier(career, row.table, cur);
	const canBack = cur !== null && (engine || back !== null);
	/* the arrow describes the action on offer: the upgrade, else the step down */
	const change = next !== null ? next : canBack ? back : undefined;
	const cap = partCapText(career, row, cur, change);
	let html = '<div class="careerRow"><span class="careerKind">' + row.label + '</span>' +
		'<span class="careerNow">' + (cur ? cur.id : 'none') + '</span>' +
		capHtml(cap) + '<span class="careerBtns">';
	if (next !== null) html += partButtonHtml(career, row, next, false);
	if (canBack) html += partButtonHtml(career, row, back, true);
	html += peekButtonHtml(cap);
	html += copyButtonHtml(row, next !== null ? next : cur);
	return html + '</span></div>';
}

/* a researched ship part is owned like a bought part: refit free on any
 * planet, and the fitted one is marked instead of offered. A researched
 * observer is only the design: its first refit pays the build price. */
function protoPartRowHtml(career, row, proto) {
	const fitted = career.ship[row.kind] && career.ship[row.kind].id === proto.id;
	const cap = partCapText(career, row, proto, undefined);
	if (!fitted) cap.hullDelta = hullDeltaText(career, row.kind, proto);
	let html = '<div class="careerRow"><span class="careerKind">↳ ' + row.label + '</span>' +
		'<span class="careerNow">' + proto.id + '</span>' +
		capHtml(cap) + '<span class="careerBtns">';
	if (fitted) html += '<i>fitted</i>';
	else {
		const mass = OrbitTech.refitMass(career.ship, row.kind, proto, career.ship.cargoTons);
		const dv = OrbitTech.refitDeltaV(career.ship, row.kind, proto, career.ship.cargoTons);
		const note = row.kind === OrbitTech.KIND_ENGINE ? ' · isp ' + proto.isp
			: row.kind === OrbitTech.KIND_TANK ? ' · empty ' + proto.emptyMass + ' t' : '';
		const dvNote = dv > 0 ? ' · Δv ' + dv.toFixed(1) + ' px/s' : '';
		const owned = Boolean(career.owned[proto.id]);
		const price = owned ? 0 : careerCost(career, proto.buildCost);
		const poor = purseTooSmall(career, price);
		const weak = career.at >= 0 ? hullOrUninstallRefusal(career, row.kind, proto, false) : '';
		const hull = Math.round(OrbitTech.refitStrength(career.ship, career.hullScience, row.kind, proto));
		html += shopButtonRef((owned ? 'fit ' : 'buy ') + proto.id + (owned ? '' : ' · ' + costText(price)),
			'part', row.kind, 'data-item="' + proto.id + '"', career.at < 0 || poor || weak !== '',
			'refit ' + proto.id + ' · ' + partStatText(row.kind, proto) + note +
			' · ship ' + mass.toFixed(1) + ' t · hull ' + hull + dvNote + (weak ? ' · ' + weak : ''),
			poor && career.at >= 0);
	}
	html += peekButtonHtml(cap);
	return html + copyButtonHtml(row, proto) + '</span></div>';
}

/* a researched pad upgrade is built under the tech tables' upgrade rule: a
 * free catapult slot, or a higher rung than what the pad already has (a
 * panel/battery needs a catapult first, like every other pad gear) */
function gearFits(pad, kind, item) {
	if (kind === OrbitTech.KIND_CATAPULT) {
		return pad.catapult === null || OrbitTech.upgrades(pad, kind, item);
	}
	return pad.catapult !== null && OrbitTech.upgrades(pad, kind, item);
}

function protoGearStatText(kind, proto) {
	if (kind === OrbitTech.KIND_CATAPULT) return proto.maxForce + ' kN';
	if (kind === OrbitTech.KIND_BATTERY) return proto.capacity + ' kWh';
	return proto.power + ' kW';
}

function protoGearNoteText(kind, proto) {
	if (kind === OrbitTech.KIND_CATAPULT) return proto.maxForce + ' kN · eff ' + proto.efficiency;
	if (kind === OrbitTech.KIND_BATTERY) return proto.capacity + ' kWh · leak ' +
		(100 * (1 - Math.exp(-proto.leak * GravitySim.WAIT_PAD_MIN))).toFixed(1) + ' %/wait';
	return proto.power + ' kW';
}

function protoGearRowHtml(career, row, planet, proto) {
	const pad = career.pads[planet];
	const fits = gearFits(pad, row.kind, proto);
	const cost = careerCost(career, proto.buildCost);
	const cap = gearCapText(career, planet, pad, row.kind, proto);
	const gearStat = protoGearStatText(row.kind, proto);
	/* a proto gear row leads with the gear's own rating, then the pad cap its
	 * build moves; a panel has no cap column, so its gain is the lead read */
	const info = row.kind === OrbitTech.KIND_PANEL
		? { stat: cap.stat, statDelta: '', cap: '', capDelta: '' }
		: { stat: gearStat, statDelta: '', cap: cap.stat, capDelta: cap.statDelta };
	let html = '<div class="careerRow"><span class="careerKind">↳ ' + row.label + '</span>' +
		'<span class="careerNow">' + proto.id + '</span>' +
		capHtml(info) + '<span class="careerBtns">';
	if (pad[row.kind] === proto) html += '<i>built</i>';
	else {
		const poor = purseTooSmall(career, cost);
		const why = row.kind !== OrbitTech.KIND_CATAPULT && pad.catapult === null
			? planetName(planet) + ' has no catapult yet'
			: proto.id + ' is not above the ' + row.label + ' on ' + planetName(planet);
		html += shopButtonRef('build ' + proto.id + ' · ' + costText(cost), 'build', row.kind,
			'data-item="' + proto.id + '"', !fits || poor,
			fits ? 'build ' + proto.id + ' on ' + planetName(planet) + ' · ' +
				protoGearNoteText(row.kind, proto) : why, poor && fits);
	}
	html += bulkButtonHtml(career, row, proto, 'data-item="' + proto.id + '"');
	html += peekButtonHtml(info);
	return html + copyButtonHtml(row, proto) + '</span></div>';
}

/* ── pad charge & shop block ── charge readout and its live sync, shopBlockHtml */

/* battery charge of the rail the career fires from on `planet`, for the shop
 * info block. The commercial EMC-1 is always charged, so it reads nothing. */
function padChargeHtml(career, planet) {
	const owner = GravityGame.padOwner(career, planet);
	/* commercial and imperial rails never run dry, so they get no charge readout */
	if (owner === GravityGame.OWNER_COMMERCIAL || owner === GravityGame.OWNER_CAPITAL) return '';
	const pad = GravityGame.padAt(career, planet);
	if (pad.catapult === null) return '';
	const frac = pad.battery.capacity > 0 ? pad.chargeKwh / pad.battery.capacity : 0;
	const tag = owner === career.index ? 'own' : claimTag(owner);
	return '<div class="careerLine">' + tag + ' ' + pad.catapult.id +
		' rail · <span id="careerShopCharge">' + pad.chargeKwh.toFixed(2) + ' / ' +
		pad.battery.capacity.toFixed(2) + ' kWh</span></div>' +
		'<div class="careerBar"><i id="careerShopBar" style="width:' + Math.round(frac * 100) + '%"></i></div>';
}

/* keep the drawer's charge readouts live while the clock runs: the landed
 * pad block and the selected-planet shop block each name their own pad */
function setPadChargeUi(el, bar, pad) {
	if (!el || !pad || !pad.battery) return;
	const text = pad.chargeKwh.toFixed(2) + ' / ' + pad.battery.capacity.toFixed(2) + ' kWh';
	if (el.textContent !== text) el.textContent = text;
	if (bar && bar.style) {
		const width = (pad.battery.capacity > 0
			? Math.round(pad.chargeKwh / pad.battery.capacity * 100) : 0) + '%';
		if (bar.style.width !== width) bar.style.width = width;
	}
}

/* The two spans are built by the panel render, and the node a span belongs to
 * can outlive its meaning: the shop block is rebuilt on career events, not on
 * every planet the roster moves, and an endless seam remaps the planets under
 * a panel that is still on screen (the pinned picker, a sky knob). So the span
 * is the render's own claim that a battery-backed pad is shown there: ask the
 * live pad again and, when the panel does not back it any more (an uninhabited
 * world, a star, the imperial rail, a commercial rail), let the next career
 * event rebuild the block instead of writing into a readout that no longer
 * describes a pad. */
function padChargeShown(career, planet, pad) {
	if (!pad || !pad.catapult || !pad.battery) return false;
	const owner = GravityGame.padOwner(career, planet);
	return owner !== GravityGame.OWNER_COMMERCIAL && owner !== GravityGame.OWNER_CAPITAL;
}

function syncPadChargeUi(career) {
	const padEl = $('careerPadCharge');
	if (padEl && career.at >= 0) {
		const landed = career.pads[career.at];
		if (landed.catapult !== null && landed.battery) setPadChargeUi(padEl, $('careerPadBar'), landed);
	}
	const shopEl = $('careerShopCharge');
	if (shopEl) {
		const planet = careerPickPlanet();
		const pad = GravityGame.padAt(career, planet);
		if (padChargeShown(career, planet, pad)) setPadChargeUi(shopEl, $('careerShopBar'), pad);
	}
}

function shopBlockHtml(career) {
	const planet = careerPickPlanet();
	const pad = career.pads[planet];
	let html = '<div class="careerHead">pad on ' + planetName(planet) + '</div>';
	/* the pad block above already shows the landed own pad's charge; every
	 * other planet (or a guest rail under the ship) reads it here instead */
	if (planet !== career.at || pad.catapult === null) html += padChargeHtml(career, planet);
	const owned = pad.catapult !== null;
	if (!owned && !GravityGame.planetBuildable(career, planet)) {
		html += '<div class="careerLine dim">' + claimTag(GravityGame.claimOwner(game.galaxy, planet)) +
			' owns this base · pad upgrades unavailable</div>';
	}
	for (let i = 0; i < GEAR_ROWS.length; i++) {
		const row = GEAR_ROWS[i];
		if (!owned && (row.kind !== OrbitTech.KIND_CATAPULT ||
			!GravityGame.planetBuildable(career, planet))) continue;
		const next = gearNext(career, row, pad);
		html += gearRowHtml(career, row, planet, next);
		const list = GravityGame.prototypesOf(career, row.kind) || [];
		/* a prototype promoted to the row's own build button is not listed
		 * twice; the rest stay as grouped option rows */
		for (let j = 0; j < list.length; j++) {
			if (list[j] !== next) html += protoGearRowHtml(career, row, planet, list[j]);
		}
	}
	html += rivalTaxLineHtml(career, planet);
	/* gifted parts are owned, not fitted: the line names what a free refit can pick */
	const gift = GravityGame.giftText(career);
	if (gift) html += '<div class="careerLine dim giftLine">' + gift + '</div>';
	/* the ship is refitted wherever it stands, so the block follows the ship's
	 * planet, not the planet picked for the pad rows above */
	html += '<div class="careerHead">ship refit · ' +
		(career.at >= 0 ? planetName(career.at) : 'land on a planet') + '</div>';
	if (career.at < 0) {
		return html + '<div class="careerLine dim">any planet is a shipyard · land to refit</div>';
	}
	const kitReason = GravityGame.kitRefusal(career);
	const foundReason = GravityGame.foundRefusal(career);
	if (GravityGame.emptyWorld(career, career.at)) {
		html += '<div class="careerLine">uninhabited · no EMC ' +
			'<button class="miniBtn" data-act="foundColony" title="' + foundReason + '"' +
			(foundReason ? ' disabled' : '') + '>found colony · ' + planetName(career.at) + '</button></div>';
	} else {
		html += '<div class="careerLine">Colonization Kit · 12 t · ' +
			careerCost(career, OrbitTech.COLONY_KIT.cost).toFixed(2) + ' cr ' +
			'<button class="miniBtn" data-act="buyColonyKit" title="' + kitReason + '"' +
			(kitReason ? ' disabled' : '') + '>buy kit</button>' +
			(kitReason ? ' · ' + kitReason : '') + '</div>';
	}
	const collectorReason = GravityGame.collectorRefusal(career);
	const collectorFree = GravityGame.freeFlyOn() || career.owned[OrbitTech.FUEL_COLLECTOR.id];
	html += '<div class="careerLine">FC-1 Fuel Collector · ' +
		OrbitTech.FUEL_COLLECTOR.mass + ' t · ' +
		(career.owned[OrbitTech.FUEL_COLLECTOR.id]
			? 'owned' : collectorFree ? 'free' : careerCost(career, OrbitTech.FUEL_COLLECTOR.cost).toFixed(2) + ' cr') + ' ' +
		'<button class="miniBtn" data-act="toggleCollector" title="' +
		(collectorReason || (career.ship.fuelCollector ? 'stow the collector' : 'scoop tank fuel inside a gas atmosphere')) + '"' +
		(collectorReason ? ' disabled' : '') + '>' +
		(career.ship.fuelCollector ? 'stow collector' : 'fit collector') + '</button>' +
		(collectorReason ? ' · ' + collectorReason : '') + '</div>';
	for (let i = 0; i < OrbitTech.REPAIR_DRONES.length; i++) {
		const drone = OrbitTech.REPAIR_DRONES[i];
		const fitted = career.ship.repairDrone === drone;
		const owned = Boolean(career.owned[drone.id]);
		const reason = GravityGame.repairDroneRefusal(career, drone);
		const priceText = owned ? 'owned' : GravityGame.freeFlyOn()
			? 'free' : careerCost(career, drone.cost).toFixed(2) + ' cr';
		html += '<div class="careerLine">' + drone.id + ' Repair Drone · ' +
			drone.mass.toFixed(1) + ' t · ' + drone.repairRate + ' hull/s · ' + priceText + ' ' +
			'<button class="miniBtn" data-act="fitRepairDrone" data-tier="' + i + '" title="' +
			(reason || (fitted ? 'already fitted' : 'repairs hull in flight using tank fuel')) + '"' +
			(reason || fitted ? ' disabled' : '') + '>' + (fitted ? 'fitted' : 'fit') + '</button></div>';
	}
	if (career.ship.repairDrone) html += '<div class="careerLine">' +
		'<button class="miniBtn" data-act="stowRepairDrone" title="stow the fitted repair drone">stow repair drone</button></div>';
	/* 0.8.21 §7: the scout is a single-use observation satellite launched from
	 * the rail this ship is sitting on, flying the aim already laid down */
	const satReason = GravityGame.satelliteRefusal(career);
	html += '<div class="careerLine">' + OrbitTech.SATELLITE.id + ' Scout · ' +
		OrbitTech.SATELLITE.mass.toFixed(1) + ' t · ' +
		careerCost(career, OrbitTech.SATELLITE.cost).toFixed(2) + ' cr ' +
		'<button class="miniBtn" data-act="launchSat" title="' +
		(satReason || 'fly the current aim · reveals the map along its path, one landing only') + '"' +
		(satReason ? ' disabled' : '') + '>launch scout</button>' +
		(satReason ? ' · ' + satReason : '') + '</div>';
	for (let i = 0; i < PART_ROWS.length; i++) {
		const row = PART_ROWS[i];
		html += partRowHtml(career, row);
		const list = GravityGame.prototypesOf(career, row.kind) || [];
		for (let j = 0; j < list.length; j++) html += protoPartRowHtml(career, row, list[j]);
	}
	return html;
}

/* --- §10 science: hull-distance research on custom parameter vectors --- */
