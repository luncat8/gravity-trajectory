/* Compact input replay and the optional sampled world save. */
'use strict';

const CAREER_RECORD_STEPS = Math.round(0.5 / DT);
const CAREER_RECORD_HOLD = 0.35;
const CAREER_RECORD_INTERVAL_MS = 100;
const CAREER_LINK_LIMIT = 200000;
const careerRecording = {
	record: null, previous: null, step: 0, time: 0, revision: 0, wall: 0, restored: false,
	dirty: false, loading: false, movie: null, current: null, next: null, index: 0, elapsed: 0,
	finished: false, follow: -1
};
const careerHistory = [];
const careerActionReplay = {
	active: false, applying: false, pending: [], index: 0, skipped: 0,
	endStep: 0, endAt: undefined, watch: 0, all: false, halted: false, expected: []
};
/* the observed-history row of the world itself (auction listings), beside
 * one row per company */
const CAREER_WORLD_SLOT = -1;

function careerInputLocked() {
	return careerActionReplay.active && !careerActionReplay.applying;
}

function recordsCareerHistory() {
	return careerRecording.record && careerRule() && !replay.on && !careerRecording.loading;
}

/* The auction opening holds the career clock at 0 and runs on the auction
 * clock alone, so an input there also carries the auction tick it happened at. */
function careerAuctionStamp() {
	const auction = game.galaxy && game.galaxy.auction;
	return auction && game.clockSteps === 0 ? auction.clockTicks : undefined;
}

function recordCareerAction(type, data, slot = activeSlotIndex()) {
	if (!recordsCareerHistory() || careerActionReplay.active) return;
	const entry = { step: game.clockSteps, slot: slot, type: type, ...data };
	const at = careerAuctionStamp();
	if (at !== undefined) entry.at = at;
	careerHistory.push(entry);
}

function recordCareerEvent(slot, decision, detail) {
	if (recordsCareerHistory()) careerHistory.push([game.clockSteps, slot, decision, detail]);
}

/* The HUD still uses its recent bot trace. Keep the sparse events separately
 * for export so neither the HUD limit nor a controller switch drops history. */
function recordCareerTrace(index, decision, detail, step, move) {
	if (!recordsCareerHistory()) return;
	const slot = index === GravityBot.PLAYER_INDEX ? 0 : index + 1;
	const event = [step, slot, decision, detail];
	if (move) event.push(...move);
	careerHistory.push(event);
}

function careerActionReplayReset() {
	careerActionReplay.active = false;
	careerActionReplay.applying = false;
	careerActionReplay.halted = false;
	careerActionReplay.pending = [];
	careerActionReplay.expected = [];
	careerActionReplay.index = 0;
	careerActionReplay.skipped = 0;
}

function careerRecordingSnapshot() {
	/* recordings skip the debris pool (0.8.8): it would dwarf the link budget
	 * and the replay steps no clock, so the field has nothing to resume into */
	const snapshot = GravityMaps.runRecord(mapRunInfo(), { debris: false });
	/* Live roster changes do not rewrite the opening's original mapSeats. */
	snapshot.seats = snapshot.state.careers.map(career => career.hq);
	snapshot.source = mode;
	snapshot.rate = scene.trade.speed;
	snapshot.state.slotPaused = slotPaused.slice(0, slotCount());
	snapshot.state.field = {
		planets: Array.from(planetBaseStrength), ports: Array.from(portPlanetStrength)
	};
	return snapshot;
}

function careerRecordingClear() {
	if (careerRecording.loading) return;
	careerRecording.record = null;
	careerRecording.previous = null;
	careerRecording.dirty = false;
	careerHistory.length = 0;
	careerActionReplayReset();
}

function careerRecordingReset(restored = false) {
	if (careerRecording.loading || !careerRule() || !game.galaxy.mapSeats) return;
	careerHistory.length = 0;
	careerRecording.restored = restored;
	const start = careerRecordingSnapshot();
	careerRecording.record = CareerReplay.create(start);
	careerRecording.previous = start;
	careerRecording.step = game.clockSteps;
	careerRecording.time = 0;
	careerRecording.revision = bot.traceRevision;
	careerRecording.wall = performance.now();
	careerRecording.dirty = false;
	logAuctionBoard();
}

function careerRecordingMark() {
	if (careerRecording.record && !replay.on && !careerRecording.loading) careerRecording.dirty = true;
}

function careerRecordingCapture(force) {
	/* an endless run saves through its own compact record, not the bounded
	 * per-frame world snapshot (the roster slides and is regenerated) */
	if (endlessMode || !careerRecording.record || !careerRule() || replay.on ||
		careerRecording.loading) return;
	const elapsed = game.clockSteps - careerRecording.step;
	const wall = performance.now();
	if (!force && !careerRecording.dirty && careerRecording.revision === bot.traceRevision &&
		(elapsed < CAREER_RECORD_STEPS || wall - careerRecording.wall < CAREER_RECORD_INTERVAL_MS)) return;
	const snapshot = careerRecordingSnapshot();
	const delta = CareerReplay.difference(careerRecording.previous, snapshot);
	careerRecording.dirty = false;
	careerRecording.revision = bot.traceRevision;
	careerRecording.wall = wall;
	if (!delta) return;
	careerRecording.time += elapsed > 0 ? elapsed * DT : CAREER_RECORD_HOLD;
	careerRecording.record.frames.push({ t: careerRecording.time, d: delta });
	careerRecording.previous = snapshot;
	careerRecording.step = game.clockSteps;
}

/* The endless full save: a short link when it fits, otherwise the same
 * paste-into-open-replay text the large bounded recordings use. */
function copyEndlessSave() {
	const record = endlessRunRecord();
	if (!record) {
		careerNotice('cannot copy this endless run');
		return;
	}
	const encoded = EndlessSave.encode(record);
	if (!encoded) {
		careerNotice('cannot encode this endless run');
		return;
	}
	const url = location.href.split('#')[0] + '#game=1&seed=' + record.seed +
		'&endless=1&esave=' + encoded;
	const text = url.length <= CAREER_LINK_LIMIT ? url : EndlessSave.PREFIX + encoded;
	if (text !== url) {
		careerNotice('long endless save copied as text · paste it into open replay');
	}
	copyUrlText(text, careerSaveCopyBtn, 'copy full save');
}

function copyCareerReplay() {
	if (endlessMode) {
		copyEndlessSave();
		return;
	}
	const record = replay.on && replay.career ? careerRecording.movie : careerRecording.record;
	if (!record) return;
	if (!replay.on) careerRecordingCapture(true);
	const shared = replay.on ? record : { ...record, watch: activeSlotIndex() };
	const encoded = CareerReplay.encode(shared);
	const head = GravityGame.encodeLink({
		seed: game.seed, rate: scene.trade.speed, rule: game.rule, bot: game.bot,
		player: game.player, cheat: game.cheat,
		periodic: Boolean(shared.start && shared.start.fft),
		precalc: Boolean(shared.start && shared.start.pg),
		gpu: Boolean(shared.start && shared.start.gpu),
		endless: Boolean(shared.start && shared.start.endless),
		gravityScale: game.gravityScale,
		forceScale: game.forceScale, spaceWearScale: game.spaceWearScale,
		padScale: game.padScale, rotScale: game.rotScale, payScale: game.payScale,
		harvestTick: game.harvestTick,
		giftAll: game.giftAll, giftBot: game.giftBot, giftHuman: game.giftHuman,
		auction: game.auction,
		fog: game.fog,
		atmos: game.atmos,
		obsDt: game.obsDt,
		shots: []
	});
	const url = location.href.split('#')[0] + '#' + head + '&replay=' + encoded;
	const text = url.length <= CAREER_LINK_LIMIT ? url : CareerReplay.PREFIX + encoded;
	if (text !== url) {
		careerNotice('long replay copied as text · paste it into open replay');
	}
	copyUrlText(text, careerSaveCopyBtn, 'copy full save');
}

function careerOpening(start) {
	return {
		seed: start.seed, rate: start.rate, bot: start.bot,
		rule: start.rule, startMode: start.startMode,
		...(start.er === true ? { er: true } : {}),
		...(start.au !== undefined ? { au: start.au } : {}),
		...(start.fg !== undefined ? { fg: start.fg } : {}),
		/* the atmosphere flag is `atm`, never `at`: `at` is the auction tick an
		 * opening input carries while the career clock is held at 0 */
		...(start.at !== undefined ? { atm: start.at } : {}),
		...(start.od !== undefined ? { od: start.od } : {}),
		/* the practice profile (0.8.24): a practice recording re-flies the
		 * practice, on the field the panel carries when it is copied */
		...(practiceRecordOpening() || {}),
		...(start.fft ? { fft: true } : {}),
		...(start.pg ? { pg: true } : {}),
		...(start.gpu ? { gpu: true } : {}),
		...(start.endless ? { endless: true } : {}),
		players: start.state.run.slots.slice(0, start.seats.length),
		mask: start.state.mask, seats: start.seats, targetPay: start.targetPay,
		g: start.gs, f: start.fs, w: start.ws,
		p: start.ps ?? 1, r: start.rs ?? 1, y: start.ys ?? 1, h: start.ht,
		...(start.gift ? { gift: start.gift } : {}),
		source: start.source, corruption: start.state.market.permanentCorruption,
		...(Array.isArray(start.gravity) ? { gravity: start.gravity } : {}),
		...(start.cheat ? { cheat: start.cheat } : {}),
		/* rival characters (0.8.2): the override plus the opening assigned cast */
		...(start.chars ? { chars: start.chars } : {}),
		cast: start.state.careers.map(career => career.character)
	};
}

/* The practice profile a recording re-flies (0.8.24): a practice carries its
 * own field (the panel's radius, density, gas roster and wide sky), so a copy
 * of it has to name them. The payload takes the panel as it stands, so a
 * recording copied after a knob moved re-flies the field it was copied on. */
function practiceRecordOpening() {
	if (!practiceRun()) return null;
	return {
		ff: true,
		far: practiceAtmosRadius,
		fad: practiceAtmosDensity,
		fgw: practiceGasWorlds,
		faa: practiceAllAtmos,
		fim: practiceImpPower,
		ftc: practiceTankCap,
		fwear: practiceSpeedWear,
		fcap: practiceUncappedSpeed,
		fpc: practicePrecalc
	};
}

/* the practice keys are refused on a record that is not a practice, like the
 * same keys on a career link: a fork never half-opens a profile */
function validPracticeOpening(data) {
	const knobs = data.far !== undefined || data.fad !== undefined ||
		data.fgw !== undefined || data.faa !== undefined ||
		data.fim !== undefined || data.ftc !== undefined || data.fwear !== undefined ||
		data.fcap !== undefined || data.fpc !== undefined;
	if (data.ff === undefined) return !knobs;
	if (data.ff !== true || data.rule !== RULE_CAREER) return false;
	if (data.far !== undefined && (!Number.isFinite(data.far) || data.far < 0 || data.far > 2)) return false;
	if (data.fad !== undefined && (!Number.isFinite(data.fad) || data.fad < 0 || data.fad > 2)) return false;
	if (data.fgw !== undefined && (!Number.isInteger(data.fgw) || data.fgw < 0 || data.fgw > 6)) return false;
	if (data.fim !== undefined && (!Number.isFinite(data.fim) || data.fim < 0.2 || data.fim > 2)) return false;
	if (data.ftc !== undefined && (!Number.isFinite(data.ftc) || data.ftc < 0.2 || data.ftc > 4)) return false;
	if (data.faa !== undefined && typeof data.faa !== 'boolean') return false;
	if (data.fwear !== undefined && typeof data.fwear !== 'boolean') return false;
	if (data.fcap !== undefined && typeof data.fcap !== 'boolean') return false;
	if (data.fpc !== undefined && typeof data.fpc !== 'boolean') return false;
	return true;
}

function careerEventsFor(slot) {
	return careerHistory.filter(entry => Array.isArray(entry) && entry[1] === slot)
		.sort((a, b) => a[0] - b[0]);
}

/* the observed rows: the world, every company now, and any row the
 * recording observed (a company removed mid-run still has its history) */
function careerEventRows(events) {
	const rows = new Set([CAREER_WORLD_SLOT]);
	for (let slot = 0; slot < slotCount(); slot++) rows.add(slot);
	for (const event of events) rows.add(event[1]);
	return [...rows].sort((a, b) => a - b);
}

function careerActionsPayload() {
	const at = careerAuctionStamp();
	return {
		v: CareerActions.FORMAT, ...careerOpening(careerRecording.record.start),
		steps: game.clockSteps, watch: activeSlotIndex(),
		...(at !== undefined ? { at: at } : {}),
		actions: careerHistory.filter(entry => !Array.isArray(entry)),
		events: careerHistory.filter(entry => Array.isArray(entry)).sort((a, b) => a[0] - b[0])
	};
}

function copyCareerActions() {
	if (!recordsCareerHistory() || careerActionReplay.active) return;
	/* a compact input replay re-flies a fixed bounded roster; an endless run
	 * slides its chunks, so it saves through the compact full save instead */
	if (endlessMode) {
		careerNotice('an endless run uses copy full save · its chunk roster is not a fixed opening');
		return;
	}
	if (careerWaitBusy()) { careerNotice('wait for the current fast-forward to finish before copying'); return; }
	if (careerRecording.restored) {
		careerNotice('the opening history is unavailable for a restored run · use full save');
		return;
	}
	copyUrlText(CareerActions.encode(careerActionsPayload()), gameCopyBtn, 'copy career replay');
}

const CAREER_MOVES = new Set(['fire', 'burn', 'land']);

/* The cast a recording owns (0.8.2): the override must parse, the assigned
 * cast must be one known ID per seat — a replay never inherits the page URL's.
 * A legacy FORMAT 3 payload owns no cast at all: it stays valid and its seats
 * draw the seeded personas on load (documented compat break — a pre-0.8.2
 * recording never had characters, so its rivals now fly their drawn ones). */
function validCastPayload(data) {
	if (data.chars === undefined && data.cast === undefined) return true;
	if (data.chars !== undefined) {
		if (typeof data.chars !== 'string' ||
			!GravityBot.parseCharacterCast(data.chars)) return false;
	}
	if (!Array.isArray(data.cast) || data.cast.length !== data.players.length ||
		!data.cast.every(id => Object.hasOwn(GravityBot.CAREER_CHARACTERS, id))) return false;
	return true;
}

function validActionSeats(data) {
	const allowNoHq = data.rule === RULE_CAREER_ADV ||
		data.startMode === GravityGame.START_SPACE ||
		data.startMode === GravityGame.START_CAPITAL ||
		data.startMode === GravityGame.START_AUCTION;
	const seen = new Set();
	for (let i = 0; i < data.seats.length; i++) {
		const p = data.seats[i];
		if (allowNoHq && p === -1) continue;
		if (!Number.isInteger(p) || p < 0 || p >= PLANETS || data.mask[p] !== '1' || seen.has(p)) {
			return false;
		}
		seen.add(p);
	}
	return true;
}

function validCareerActions(data) {
	if (!data || data.endless === true || !CareerActions.DECODE_FORMATS.includes(data.v) ||
		!Number.isInteger(data.seed) || data.seed < 1 || data.seed > 0xffffffff ||
		!Number.isSafeInteger(data.steps) || data.steps < 0 ||
		!Number.isFinite(data.rate) || data.rate < 0.125 || data.rate > 12 ||
		!Number.isFinite(data.g) || data.g < 0 || data.g > 9 ||
		!Number.isFinite(data.f) || data.f < 0.25 || data.f > 3 ||
		!Number.isFinite(data.w) || data.w < 0 || data.w > 3 ||
		(data.p !== undefined && (!Number.isFinite(data.p) || data.p < 0.25 || data.p > 4)) ||
		(data.r !== undefined && (!Number.isFinite(data.r) || data.r < 0 || data.r > 3)) ||
		(data.y !== undefined && (!Number.isFinite(data.y) || data.y < 0.25 || data.y > 3)) ||
		typeof data.h !== 'boolean' ||
		(data.gift !== undefined && !validGift(data.gift)) ||
		!Object.hasOwn(GravityGame.BOTS, data.bot) ||
		(data.cheat !== undefined && !Object.hasOwn(GravityGame.CHEATS, data.cheat)) ||
		(data.source !== MODE_PLANETS && data.source !== MODE_PORTS) || typeof data.corruption !== 'boolean' ||
		typeof data.mask !== 'string' || !/^[01]+$/.test(data.mask) || data.mask.length !== PLANETS ||
		!Array.isArray(data.players) || data.players.length < 1 || data.players.length > MAX_PLAYERS ||
		!data.players.every(p => Object.hasOwn(GravityGame.PLAYER_TYPES, p)) ||
		!Array.isArray(data.seats) || data.seats.length !== data.players.length ||
		!validActionSeats(data) ||
		!Number.isFinite(data.targetPay) || !Number.isInteger(data.watch) || data.watch < 0 || data.watch >= MAX_PLAYERS ||
		(data.at !== undefined && (!Number.isSafeInteger(data.at) || data.at < 0)) ||
		(data.od !== undefined && typeof data.od !== 'boolean') ||
		(data.atm !== undefined && typeof data.atm !== 'boolean') ||
		!validPracticeOpening(data) ||
		!validCastPayload(data) ||
		!Array.isArray(data.actions) || !Array.isArray(data.events)) return false;
	const replayPeriodic = data.fft === true;
	if ((data.fft !== undefined && typeof data.fft !== 'boolean') ||
		(data.pg !== undefined && typeof data.pg !== 'boolean') ||
		(data.gpu !== undefined && typeof data.gpu !== 'boolean') ||
		(data.gpu && data.pg !== true && data.fft !== true) || (data.fft && data.pg)) return false;
	const cap = replayPeriodic ? PLANETS : PLANET_UNIVERSE_MAX;
	if (!data.seats.every(p => p < cap)) return false;
	let maxActive = -1;
	for (let i = 0; i < PLANETS; i++) {
		if (data.mask[i] === '1') maxActive = i;
	}
	if (!replayPeriodic && maxActive >= cap) return false;
	const universe = data.mask.split('1').length - 1;
	if (universe < PLANET_UNIVERSE_MIN || universe > cap) return false;
	if (data.gravity !== undefined) {
		const needed = Math.max(universe, maxActive + 1);
		if (!Array.isArray(data.gravity) || data.gravity.length < needed ||
			data.gravity.length > cap) return false;
		const maxG = Math.max(PlanetGravity.MAX,
			typeof ExplorerRoster !== 'undefined' ? ExplorerRoster.STAR_GRAVITY : 5);
		for (let i = 0; i < data.gravity.length; i++) {
			const g = data.gravity[i];
			if (!Number.isFinite(g) || g < PlanetGravity.MIN || g > maxG) return false;
		}
	}
	let last = 0;
	let lastAt = 0;
	for (const entry of data.actions) {
		if (!entry || !Number.isInteger(entry.step) || entry.step < last || entry.step > data.steps ||
			!Number.isInteger(entry.slot) || entry.slot < 0 || entry.slot >= MAX_PLAYERS ||
			typeof entry.type !== 'string') return false;
		/* an opening tick comes with the held clock and never runs backwards */
		if (entry.at !== undefined && (entry.step !== 0 || !Number.isSafeInteger(entry.at) ||
			entry.at < lastAt || (data.at !== undefined && entry.at > data.at))) return false;
		if (entry.at !== undefined) lastAt = entry.at;
		last = entry.step;
	}
	const all = CareerActions.observesAll(data);
	last = 0;
	for (const event of data.events) {
		const row = event && event[1];
		if (!Array.isArray(event) || !Number.isInteger(event[0]) || event[0] < last || event[0] > data.steps ||
			(all ? !Number.isInteger(row) || row < CAREER_WORLD_SLOT || row >= MAX_PLAYERS
				: row !== data.watch) ||
			typeof event[2] !== 'string' || typeof event[3] !== 'string' ||
			event.length !== (CAREER_MOVES.has(event[2]) ? 7 : 4) ||
			!event.slice(4).every(Number.isFinite)) return false;
		last = event[0];
	}
	return true;
}

function startCareerActionsReplay(data) {
	if (!validCareerActions(data) || (data.endless && data.pg)) return false;
	const universe = data.mask.split('1').length - 1;
	const replayPeriodic = data.fft === true;
	const replayPrecalc = data.pg === true && !replayPeriodic;
	careerActionReplayReset();
	setPeriodicMode(replayPeriodic, false);
	setGpuEngineMode(data.gpu === true, false);
	setPrecalcMode(replayPrecalc, false);
	GravityMaps.applyField(data);
	activeFieldMap = fieldParamKey(data);
	const pScale = data.p === undefined ? 1 : data.p;
	const rScale = data.r === undefined ? 1 : data.r;
	const yScale = data.y === undefined ? 1 : data.y;
	GravityMaps.arm({ seed: data.seed, seats: data.seats, universe: universe,
		...(replayPeriodic ? { fft: true } : {}),
		...(replayPrecalc ? { pg: true } : {}),
		...(data.gpu === true ? { gpu: true } : {}),
		gs: data.g, fs: data.f, ps: pScale, ys: yScale, targetPay: data.targetPay,
		...(Array.isArray(data.gravity) ? { gravity: data.gravity } : {}),
		state: { mask: data.mask } });
	game.planetUniverse = universe;
	game.playerCount = data.players.length;
	for (let i = 0; i < MAX_PLAYERS; i++) slotTypes[i] = data.players[i] || PLAYER_BOT;
	$('permanentCorruption').checked = data.corruption;
	setExperimentScales(data.g, data.f, data.h, data.w, pScale, rScale, yScale);
	applyRecordGifts(data);
	scene.setSpeed(data.rate);
	setSource(data.source, false);
	/* the recording owns its cast (0.8.2): its override replaces the page URL's
	 * before startGame, the opening assigned cast is re-pinned after it */
	game.chars = data.chars || null;
	game.startMode = data.startMode || GravityGame.START_PLANET;
	game.explorerRoster = data.er === true;
	game.auction = data.rule === RULE_CAREER_ADV ? data.au !== false : data.au === true;
	game.fog = data.rule === RULE_CAREER_ADV ? data.fg !== false : data.fg === true;
	game.atmos = data.rule === RULE_CAREER_ADV ? data.atm !== false : data.atm === true;
	GravityGame.setAtmosphereRule(game.atmos);
	if (expAtmosEl) expAtmosEl.checked = game.atmos;
	/* OBS-dt continuous observation (0.8.21 §7) rides the replay opening */
	game.obsDt = data.rule === RULE_CAREER_ADV ? data.od !== false : data.od === true;
	GravityGame.setObsDtRule(game.obsDt);
	if (expObsDtEl) expObsDtEl.checked = game.obsDt;
	/* the practice profile before the start: its field is what the recorded
	 * flight flew, and `startGame` rebuilds the discs from these knobs */
	if (data.ff === true) {
		game.freeFly = true;
		setPracticePanel(data.far, data.fad, data.fgw, practiceStars, false, data.faa,
			data.fim, data.ftc, data.fpc, data.fwear, Boolean(data.fcap));
	}
	startGame(data.seed, true, data.rule === RULE_CAREER_ADV ? RULE_CAREER_ADV : RULE_CAREER, data.bot, data.players[0], data.cheat);
	for (let i = 0; data.cast && i < data.cast.length; i++) {
		const career = i === 0 ? bot.careerPlayer.career : bot.rivals[i - 1].career;
		if (career) {
			bot.careerApplyCharacter(career, data.cast[i],
				i === 0 ? GravityBot.PLAYER_INDEX : i - 1);
		}
	}
	refreshMapsUi();
	syncSeedUrl(true);
	careerActionReplay.active = true;
	careerActionReplay.pending = data.actions;
	careerActionReplay.endStep = data.steps;
	careerActionReplay.endAt = data.at;
	careerActionReplay.watch = data.watch;
	careerActionReplay.all = CareerActions.observesAll(data);
	careerActionReplay.expected = data.events;
	if (data.watch < slotCount()) selectSlot(data.watch);
	slotPaused.fill(false);
	syncCareerPause();
	refreshGameUi();
	careerNotice('replaying career from seed ' + data.seed + ' to step ' + data.steps);
	return true;
}

/* Inputs are attempted at their recorded steps; a launch or burn that no
 * longer matches the world is skipped rather than forced. */

function applyCareerLaunch(entry) {
	const slot = entry.slot;
	if (slotIsBot(slot) || turret.pending || careerWaitBusy()) return false;
	const career = playerCareer();
	if (!career || career.ended !== GravityGame.CAREER_OPEN || career.at !== entry.origin ||
		!Number.isFinite(entry.angle) || !Number.isFinite(entry.speed)) return false;
	if (!GravityGame.careerCanFire(career, activeCareerSim(), entry.origin, entry.speed)) return false;
	aimBody = entry.origin;
	aimAngle = entry.angle;
	aimSpeed = entry.speed;
	armed = true;
	queueTurretShot();
	return true;
}

function applyCareerBurn(entry) {
	const slot = entry.slot;
	const sim = activeSim();
	const career = playerCareer();
	if (slotIsBot(slot) || sim.status !== STATUS_FLYING || sim.liveSteps !== entry.live ||
		!Number.isInteger(entry.angleU) || !Number.isInteger(entry.dvU)) return false;
	const angle = GravityGame.angleOf(entry.angleU);
	const dv = GravityGame.speedOf(entry.dvU);
	if (!(dv > 0)) return false;
	if (!GravityGame.careerBurn(career, sim, angle, dv)) return false;
	bot.traceCareerBurn(career, sim, angle, dv, game.clockSteps);
	const shots = slotShots(slot);
	if (shots.length > 0) shots[shots.length - 1].burns.push(GravityGame.createBurn(entry.live, entry.angleU, entry.dvU));
	return true;
}

function applyCareerAct(data) {
	if (data.act === 'sciAccept') {
		/* drive the real research button through the recorded family/params:
		 * the notice, turret cancel and careerChanged all stay honest */
		const career = playerCareer();
		if (!career || career.ended !== GravityGame.CAREER_OPEN) return false;
		if (!Object.hasOwn(SCIENCE_AXES, data.family) || !Array.isArray(data.params) ||
			data.params.length !== SCIENCE_AXES[data.family].length || !data.params.every(Number.isFinite)) return false;
		scienceFamily = data.family;
		for (let i = 0; i < data.params.length; i++) {
			scienceValues[data.family][SCIENCE_AXES[data.family][i].key] = data.params[i];
		}
		return careerResearch();
	}
	if (data.act === 'evac' && (!Number.isSafeInteger(data.steps) || data.steps < 1)) return false;
	return careerAct({ ...data, slot: data.targetSlot });
}

function applyCareerCommercial(entry) {
	const career = playerCareer();
	if (!career || career.ended !== GravityGame.CAREER_OPEN || career.at < 0) return false;
	const want = Boolean(entry.on);
	if ((career.commercialPlanet === career.at) === want) return true;
	/* never go through the armed-launch branch of the toggle: a recorded rail
	 * switch is not a launch */
	GravityGame.setCommercial(career, want ? career.at : -1);
	careerChanged();
	return true;
}

/* a recorded cheat-panel edit re-applies the state change through the panel's
 * own path, boxes included, so the replayed page looks like the recorded one */
function applyCareerCheat(entry) {
	if (typeof entry.communism !== 'boolean' || typeof entry.test !== 'boolean') return false;
	cheatCommunismEl.checked = entry.communism;
	cheatTestEl.checked = entry.test;
	cheatPanelApply();
	careerChanged();
	return true;
}

function applyCareerCredit(entry) {
	if (entry.cr !== CHEAT_CR) return false;
	game.money.purse += entry.cr;
	return true;
}

function applyCareerAction(entry) {
	if (entry.slot >= slotCount()) return false;
	if (entry.type !== 'controller' && entry.type !== 'cancelLaunch' && entry.slot !== activeSlotIndex()) selectSlot(entry.slot);
	if (entry.type === 'launch') return applyCareerLaunch(entry);
	if (entry.type === 'fireQueued') return tickTurret();
	if (entry.type === 'burn') return applyCareerBurn(entry);
	if (entry.type === 'refuel') return flightRefuel();
	if (entry.type === 'cancelLaunch') { cancelTurret(slotTurrets[entry.slot]); return true; }
	if (entry.type === 'act') return applyCareerAct(entry);
	if (entry.type === 'bookTrace') return applyCareerBookTrace(entry.trace);
	if (entry.type === 'commercial') return applyCareerCommercial(entry);
	if (entry.type === 'cheat') return applyCareerCheat(entry);
	if (entry.type === 'credit') return applyCareerCredit(entry);
	if (entry.type === 'controller') {
		if (!Object.hasOwn(GravityGame.PLAYER_TYPES, entry.player)) return false;
		setSlotType(entry.slot, entry.player);
		return true;
	}
	if (entry.type === 'gravity') {
		if (!Number.isInteger(entry.body) || !Number.isFinite(entry.value)) return false;
		return setBodyStrength(entry.body, entry.value);
	}
	if (entry.type === 'universe') {
		if (typeof entry.mask !== 'string' || entry.mask.length !== PLANETS || !/^[01]+$/.test(entry.mask)) return false;
		let count = 0;
		for (let i = 0; i < PLANETS; i++) {
			if (planetMask[i] && entry.mask[i] === '0') clearPlanetPads(i);
			planetMask[i] = entry.mask[i] === '1' ? 1 : 0;
			count += planetMask[i];
		}
		planetCount = game.planetUniverse = count;
		applyPlanetUniverse();
		return true;
	}
	if (entry.type === 'difficulty') {
		if (!Object.hasOwn(GravityGame.BOTS, entry.bot) || entry.bot === BOT_OFF) return false;
		setBot(entry.bot); return true;
	}
	if (entry.type === 'scales') {
		setExperimentScales(entry.g, entry.f, entry.h, entry.w, entry.p, entry.r, entry.y);
		if (careerRule()) {
			refreshCareerPanel();
			refreshLaunchList(true);
		}
		return true;
	}
	if (entry.type === 'source') {
		if (entry.mode !== MODE_PLANETS && entry.mode !== MODE_PORTS) return false;
		setSource(entry.mode);
		return true;
	}
	if (entry.type === 'playerCount') {
		if (entry.delta === -1) return setPlayerCount(-1);
		if (entry.delta === 1 && Number.isInteger(entry.planet)) return setPlayerCount(1, entry.planet);
	}
	return false;
}

/* the longest opening span one replay call runs while waiting for a close */
const REPLAY_OPENING_TICKS = 600 * GravityGame.AUCTION_TICKS_PER_SEC;

/* The opening holds the career clock at 0, so a replay runs its auction
 * clock to each input's recorded tick, or, with no tick, until it closes. */
function replayOpening(at) {
	if (!careerAuctionActive()) return;
	const auction = game.galaxy.auction;
	if (at !== undefined) GravityGame.stepAuction(game.galaxy, at - auction.clockTicks, auctionOptions());
	/* the pool is finite, so an opening left alone always ends */
	for (let i = 0; at === undefined && i < 64 && careerAuctionActive(); i++) {
		GravityGame.stepAuction(game.galaxy, REPLAY_OPENING_TICKS, auctionOptions());
	}
	if (!careerAuctionActive()) syncAuctionFreezeAfterClose();
	auctionDirty = true;
}

/* A step is settled (including landings) before any external inputs at it. */
function applyCareerActionsDue() {
	const playback = careerActionReplay;
	if (!playback.active || playback.applying) return;
	const selected = activeSlotIndex();
	let applied = false;
	while (playback.index < playback.pending.length) {
		const entry = playback.pending[playback.index];
		if (entry.step > game.clockSteps) break;
		replayOpening(entry.at);
		playback.index += 1;
		applied = true;
		careerHistory.push(entry);
		playback.applying = true;
		try {
			if (entry.step !== game.clockSteps || !applyCareerAction(entry)) playback.skipped += 1;
		} catch (error) {
			playback.skipped += 1;
		} finally {
			playback.applying = false;
		}
	}
	if (applied && selected !== activeSlotIndex() && selected < slotCount()) selectSlot(selected);
	/* after its last input the opening runs to the recording's end tick, or to
	 * its close when the recording goes on past step 0 */
	if (game.clockSteps === 0) replayOpening(playback.endStep === 0 ? playback.endAt : undefined);
	if (game.clockSteps >= playback.endStep && !careerWaitBusy()) finishCareerActionsReplay();
}

function careerEventRowName(slot) {
	return slot === CAREER_WORLD_SLOT ? 'world' : slotName(slot);
}

function careerEventSummary(event) {
	return event ? event[2] + ' · ' + event[3] : 'nothing';
}

/* The first divergence of one row: the index of its first mismatching event,
 * or -1 when the row matches. */
function careerRowDivergence(actual, expected) {
	let i = 0;
	while (i < actual.length && i < expected.length && JSON.stringify(actual[i]) === JSON.stringify(expected[i])) i++;
	return i === actual.length && i === expected.length ? -1 : i;
}

/* Compare the observed rows and name the earliest divergence: every row for
 * a FORMAT 5 recording, the watched row for an older one. */
function careerReplayVerdict(playback) {
	const rows = playback.all ? careerEventRows(playback.expected) : [playback.watch];
	let first = null;
	let events = 0;
	for (const row of rows) {
		const actual = careerEventsFor(row);
		const expected = playback.expected.filter(event => event[1] === row).sort((a, b) => a[0] - b[0]);
		events += expected.length;
		const i = careerRowDivergence(actual, expected);
		if (i < 0) continue;
		const step = Math.min(actual[i]?.[0] ?? Infinity, expected[i]?.[0] ?? Infinity);
		if (!first || step < first.step) first = { row, step, actual: actual[i], expected: expected[i] };
	}
	const who = playback.all ? 'every company' : slotName(playback.watch);
	if (!first) return { same: true, text: who + ' history matches (' + events + ' events)' };
	return { same: false, text: careerEventRowName(first.row) + ' history differs at step ' + first.step +
		(playback.all ? ' · expected ' + careerEventSummary(first.expected) +
			' · replayed ' + careerEventSummary(first.actual) : '') };
}

function finishCareerActionsReplay() {
	const playback = careerActionReplay;
	const verdict = careerReplayVerdict(playback);
	playback.active = false;
	playback.halted = true;
	playback.pending = [];
	playback.expected = [];
	if (playback.watch < slotCount()) selectSlot(playback.watch);
	/* the recorded pause state was released so the replay could run; a
	 * finished replay never re-enters that sharing, so its verdict stands */
	const auction = game.galaxy && game.galaxy.auction;
	if (auction && auction.active && auction.opening) {
		slotPaused[playback.watch < slotCount() ? playback.watch : 0] = true;
	}
	syncCareerPause();
	refreshGameUi();
	const reached = game.clockSteps === playback.endStep;
	const result = !reached ? 'world stopped before step ' + playback.endStep
		: !verdict.same || !playback.skipped ? verdict.text : 'could not reproduce all inputs';
	careerNotice('career replay · step ' + game.clockSteps + ' · ' + result +
		(playback.skipped ? ' · ' + playback.skipped + ' inputs skipped' : ''));
}

function careerReplayRoster(snapshot) {
	const state = snapshot.state;
	const mask = state.mask;
	let changed = false;
	let count = 0;
	for (let i = 0; i < PLANETS; i++) {
		const next = mask[i] === '1' ? 1 : 0;
		if (planetMask[i] !== next) changed = true;
		planetMask[i] = next;
		count += next;
	}
	if (changed) {
		planetCount = count;
		game.planetUniverse = count;
		applyPlanetUniverse();
	}
	const wanted = state.careers.length - 1;
	if (activeSlot > wanted) selectSlot(0);
	while (bot.count > wanted) bot.removeCareerRival();
	while (bot.count < wanted) {
		const saved = state.careers[bot.count + 1];
		bot.addCareerRival(game.galaxy, tradeSim, saved.hq, state.clock.clockSteps);
	}
	game.playerCount = wanted + 1;
	ensureValidActiveSlot(-1);
}

function restoreCareerReplayField(field) {
	let changed = false;
	for (let i = 0; i < PLANETS; i++) {
		if (planetBaseStrength[i] !== field.planets[i] || portPlanetStrength[i] !== field.ports[i]) {
			changed = true;
			break;
		}
	}
	if (!changed) return;
	planetBaseStrength.set(field.planets);
	portPlanetStrength.set(field.ports);
	syncPlanetStrengths();
	applyMode();
}

function applyCareerReplaySnapshot(snapshot) {
	careerReplayRoster(snapshot);
	if (snapshot.source !== mode) setSource(snapshot.source);
	const snapPs = snapshot.ps === undefined ? 1 : snapshot.ps;
	const snapRs = snapshot.rs === undefined ? 1 : snapshot.rs;
	const snapYs = snapshot.ys === undefined ? 1 : snapshot.ys;
	if (snapshot.gs !== gravityScale || snapshot.fs !== forceScale ||
		snapshot.ws !== spaceWearScale || snapPs !== padScale ||
		snapRs !== rotScale || snapYs !== payScale || snapshot.ht !== harvestTick) {
		setExperimentScales(snapshot.gs, snapshot.fs, snapshot.ht, snapshot.ws,
			snapPs, snapRs, snapYs);
	}
	if (!GravityMaps.applyState(mapRunInfo(), snapshot)) throw new Error('invalid career state');
	if (scene.setStarMask) scene.setStarMask(game.market.star);
	restoreCareerReplayField(snapshot.state.field);
	game.bot = snapshot.bot;
	game.player = slotTypes[0];
	bot.level = snapshot.bot;
	bot.setPlayerType(slotTypes[0]);
	for (let i = 0; i < bot.count; i++) bot.rivalTypes[i] = slotTypes[i + 1];
	careerPaused = snapshot.state.clock.paused === true;
	for (let i = 0; i < slotCount(); i++) {
		slotPaused[i] = Boolean(snapshot.state.slotPaused && snapshot.state.slotPaused[i]);
	}
	worldHold = careerPaused && !otherPlayerPaused(-1) &&
		!careerAuctionActive() && !careerActionReplay.halted;
	if (scene.setFrozen) scene.setFrozen(careerPaused);
	refreshPlanetUniverseUi();
	if (careerRecording.follow >= 0 && careerRecording.follow < slotCount()) {
		const slot = careerRecording.follow;
		careerRecording.follow = -1;
		selectSlot(slot);
	}
	refreshGameUi();
	hudAt = -Infinity;
}

function stopCareerReplay() {
	careerRecording.movie = null;
	careerRecording.current = null;
	careerRecording.next = null;
	careerRecording.index = 0;
	careerRecording.elapsed = 0;
	careerRecording.finished = false;
	careerRecording.follow = -1;
}

function startCareerReplay(record, verified = false) {
	if (!record || (!verified && !CareerReplay.valid(record))) return false;
	careerRecording.loading = true;
	let started = false;
	try {
		const initial = CareerReplay.copy(record.start);
		if (!startMapRecord(initial)) return false;
		careerRecording.movie = record;
		careerRecording.current = initial;
		careerRecording.index = 0;
		careerRecording.elapsed = 0;
		careerRecording.finished = record.frames.length === 0;
		replay.on = true;
		replay.career = true;
		replay.route = false;
		replay.speed = REPLAY_DEFAULT;
		replay.verdict = '';
		for (const aim of slotAim) aim.armed = false;
		armed = false;
		selectSlot(0);
		careerRecording.follow = record.watch === undefined ? 0 : record.watch;
		applyCareerReplaySnapshot(initial);
		prepareNextCareerFrame();
		refreshMapsUi();
		syncSeedUrl(true);
		started = true;
		return true;
	} catch (error) {
		stopCareerReplay();
		replay.on = false;
		replay.career = false;
		return false;
	} finally {
		careerRecording.loading = false;
		if (!started) careerRecordingClear();
	}
}

function prepareNextCareerFrame() {
	const movie = careerRecording.movie;
	if (!movie || careerRecording.index >= movie.frames.length) {
		careerRecording.next = null;
		return;
	}
	careerRecording.next = CareerReplay.apply(CareerReplay.copy(careerRecording.current),
		movie.frames[careerRecording.index].d);
}

/* Between samples interpolate only the same continuous flight, never across
 * a landing or a new launch. The authoritative state remains the recorded one. */
function interpolateCareerShips() {
	const movie = careerRecording.movie;
	const next = careerRecording.next;
	if (!movie || !next) return;
	const index = careerRecording.index;
	const fromTime = index > 0 ? movie.frames[index - 1].t : 0;
	const toTime = movie.frames[index].t;
	const ratio = toTime > fromTime
		? Math.max(0, Math.min(1, (careerRecording.elapsed - fromTime) / (toTime - fromTime))) : 1;
	const before = careerRecording.current.state;
	const after = next.state;
	for (let slot = 0; slot < before.ships.length && slot < after.ships.length; slot++) {
		const a = before.ships[slot];
		const b = after.ships[slot];
		const shotsA = slot === 0 ? before.run.shots : before.rivals[slot - 1].shots;
		const shotsB = slot === 0 ? after.run.shots : after.rivals[slot - 1].shots;
		if (a.status !== STATUS_FLYING || b.status !== STATUS_FLYING ||
			!shotsA || !shotsB || shotsA.length !== shotsB.length || b.liveSteps <= a.liveSteps) continue;
		const cargo = slotSim(slot).cargo;
		if (periodicMode) {
			cargo.x = wrapWorldX(a.cargo.x + worldDeltaX(b.cargo.x - a.cargo.x) * ratio);
			cargo.y = wrapWorldY(a.cargo.y + worldDeltaY(b.cargo.y - a.cargo.y) * ratio);
		} else {
			cargo.x = a.cargo.x + (b.cargo.x - a.cargo.x) * ratio;
			cargo.y = a.cargo.y + (b.cargo.y - a.cargo.y) * ratio;
		}
		cargo.vx = a.cargo.vx + (b.cargo.vx - a.cargo.vx) * ratio;
		cargo.vy = a.cargo.vy + (b.cargo.vy - a.cargo.vy) * ratio;
	}
}

function advanceCareerReplay(dt, skip) {
	const movie = careerRecording.movie;
	if (!movie || careerRecording.finished) return;
	careerRecording.elapsed = skip ? Infinity : careerRecording.elapsed +
		dt * Math.min(PLAY_MAX, playScale() * REPLAY_SPEEDS[replay.speed]);
	let changed = false;
	try {
		while (careerRecording.index < movie.frames.length &&
			movie.frames[careerRecording.index].t <= careerRecording.elapsed) {
			const frame = movie.frames[careerRecording.index++];
			careerRecording.current = CareerReplay.apply(careerRecording.current, frame.d);
			changed = true;
		}
		if (changed) {
			applyCareerReplaySnapshot(careerRecording.current);
			prepareNextCareerFrame();
		}
		if (careerRecording.index >= movie.frames.length) {
			careerRecording.finished = true;
			refreshGameUi();
		} else interpolateCareerShips();
	} catch (error) {
		careerRecording.finished = true;
		replay.verdict = 'invalid career replay';
		refreshGameUi();
	}
}

const replayAgainButton = $('replayAgain');
if (replayAgainButton) replayAgainButton.addEventListener('click', () => {
	const movie = careerRecording.movie;
	if (movie) startCareerReplay(movie, true);
});
