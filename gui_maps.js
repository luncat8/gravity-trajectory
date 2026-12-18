/*
 * Saved maps on the page: save the current career's opening or its exact state
 * (append to the registry and download `saved_maps.js`), load a saved map at
 * boot or from the run panel, and report what happened in the career notice.
 *
 * Part of the gui family (0.5 plan): a flat global script, no IIFE, no build,
 * file:// friendly. Loaded by index.html; nothing here is exported per file.
 */

'use strict';

const mapSaveBtn = $('mapSave');
const mapSaveRunBtn = $('mapSaveRun');
const mapLoadBtn = $('mapLoad');
const mapLoadRunBtn = $('mapLoadRun');
const mapNoteEl = $('mapNote');
const mapPickEl = $('mapPick');

/* the registries are `saved_maps.js` and `map_fields.js`, data scripts the page
 * loads first; a save appends to `SAVED_MAPS` and downloads the regenerated file */
function savedMapList() {
	if (typeof SAVED_MAPS !== 'undefined' && Array.isArray(SAVED_MAPS)) return SAVED_MAPS;
	return (globalThis.SAVED_MAPS = []);
}

function savedFieldList() {
	if (typeof MAP_FIELDS !== 'undefined' && Array.isArray(MAP_FIELDS)) return MAP_FIELDS;
	return (globalThis.MAP_FIELDS = []);
}

let activeFieldMap = '';

function clearMapField() {
	activeFieldMap = '';
	PlanetGravity.disarm();
}

function activeFieldMapName() {
	const field = PlanetGravity.armed();
	const seed = game.on ? game.seed : tradeSim.seed;
	if (!field || field.seed !== (seed >>> 0)) return '';
	return activeFieldMap;
}

function sameRecordField(a, b) {
	const tagA = a && Array.isArray(a.gravity) ? PlanetGravity.fieldTag(a.gravity) : 0;
	const tagB = b && Array.isArray(b.gravity) ? PlanetGravity.fieldTag(b.gravity) : 0;
	return tagA === tagB;
}

function fieldParamKey(record) {
	if (!record || !Array.isArray(record.gravity) || !record.gravity.length) return '';
	const seed = record.seed >>> 0;
	const tag = PlanetGravity.fieldTag(record.gravity);
	if (record.name) {
		const named = savedMapParam(String(record.name));
		if (named && (named.seed >>> 0) === seed && Array.isArray(named.gravity) &&
			PlanetGravity.fieldTag(named.gravity) === tag) {
			return String(record.name);
		}
	}
	const maps = savedMapList();
	for (let i = 0; i < maps.length; i++) {
		if ((maps[i].seed >>> 0) === seed && Array.isArray(maps[i].gravity) &&
			PlanetGravity.fieldTag(maps[i].gravity) === tag) {
			const name = maps[i].name ? String(maps[i].name) : '';
			return name && savedMapParam(name) === maps[i] ? name : String(i);
		}
	}
	const fields = savedFieldList();
	for (let i = 0; i < fields.length; i++) {
		if ((fields[i].seed >>> 0) === seed && Array.isArray(fields[i].gravity) &&
			PlanetGravity.fieldTag(fields[i].gravity) === tag) {
			const name = fields[i].name ? String(fields[i].name) : '';
			return name && savedMapParam(name) === fields[i] ? name : 'field:' + i;
		}
	}
	return '';
}

function recordOptionKey(record) {
	const mapIdx = savedMapList().indexOf(record);
	if (mapIdx >= 0) return String(mapIdx);
	const fieldIdx = savedFieldList().indexOf(record);
	if (fieldIdx >= 0) return 'field:' + fieldIdx;
	return '';
}

function recordByOptionKey(value) {
	if (value === '' || value === null || value === undefined) return null;
	const text = String(value);
	if (text.startsWith('field:')) {
		const idx = Number(text.slice(6));
		return Number.isInteger(idx) ? savedFieldList()[idx] || null : null;
	}
	const idx = Number(text);
	return Number.isInteger(idx) ? savedMapList()[idx] || null : null;
}

function recordMatchesTopology(record) {
	if (!record) return false;
	const recEndless = Boolean(record.endless);
	const recFft = Boolean(record.fft);
	const recPg = Boolean(record.pg);
	const recGpu = Boolean(record.gpu);
	/* a record carrying a builder identity matches only the same request —
	 * on either law (the classic grid or the periodic FFT) */
	return recEndless === endlessMode && recFft === periodicMode && recPg === effectivePrecalc() &&
		(!(recPg || recFft) || recGpu === gpuEngineMode);
}

function endlessRunRecord(record) {
	return Boolean(record && record.kind === 'endless-run');
}

function matchesLoadKind(record, kind) {
	if (!record || !recordMatchesTopology(record)) return false;
	if (!kind) return true;
	if (kind === 'start') return record.kind === 'start' || record.kind === 'field';
	if (kind === 'run') return record.kind === 'run' || endlessRunRecord(record);
	return record.kind === kind;
}

function mapNotice(text) {
	if (mapNoteEl) mapNoteEl.textContent = text;
	careerNotice(text);
	refreshMapsUi();
}

/* The picker lists `saved_maps.js` in its own order followed by any designed
 * fields in `map_fields.js`: `random` (the empty value) keeps the buttons' old
 * behaviour, and a picked record is what a load button uses. */
function mapPickOption(record, value, prefix) {
	const suffix = endlessRunRecord(record) ? ' · endless run'
		: record.kind === 'run' ? ' · run'
		: record.kind === 'field' ? ' · field' : '';
	const option = document.createElement('option');
	option.value = value;
	option.textContent = prefix + ' · ' + record.name + suffix;
	return option;
}

let mapPickSignature = '';

function refreshMapPick() {
	if (!mapPickEl) return;
	const records = savedMapList();
	const fields = savedFieldList();
	let total = 0;
	for (let i = 0; i < records.length; i++) {
		if (recordMatchesTopology(records[i])) total += 1;
	}
	for (let i = 0; i < fields.length; i++) {
		if (recordMatchesTopology(fields[i])) total += 1;
	}
	const keep = mapPickEl.value;
	/* every notice refreshes this panel: rebuild the list only when the registry
	 * or topology changed, so an open dropdown is not closed under the pointer */
	const signature = (endlessMode ? 'endless|' : (periodicMode ? (gpuEngineMode ? 'fft-gpu|' : 'fft|') : (effectivePrecalc() ? (gpuEngineMode ? 'gpu|' : 'pg|') : 'std|'))) + records.length + '|' +
		records.map(record => record.name + ':' + record.kind + ':' + (record.fft ? 1 : 0) + ':' + (record.endless ? 1 : 0) + ':' + (record.pg ? 1 : 0) + ':' + (record.gpu ? 1 : 0)).join('|') + '||' +
		fields.length + '|' +
		fields.map(record => record.name + ':' + record.kind + ':' + (record.fft ? 1 : 0) + ':' + (record.endless ? 1 : 0) + ':' + (record.pg ? 1 : 0) + ':' + (record.gpu ? 1 : 0)).join('|');
	if (signature !== mapPickSignature) {
		mapPickSignature = signature;
		while (mapPickEl.firstChild) mapPickEl.removeChild(mapPickEl.firstChild);
		const random = document.createElement('option');
		random.value = '';
		random.textContent = 'random';
		mapPickEl.appendChild(random);
		for (let i = 0; i < records.length; i++) {
			if (!recordMatchesTopology(records[i])) continue;
			mapPickEl.appendChild(mapPickOption(records[i], String(i), String(i)));
		}
		for (let i = 0; i < fields.length; i++) {
			if (!recordMatchesTopology(fields[i])) continue;
			mapPickEl.appendChild(mapPickOption(fields[i], 'field:' + i, 'f' + i));
		}
	}
	const kept = recordByOptionKey(keep);
	mapPickEl.value = kept && recordMatchesTopology(kept) ? keep : '';
	mapPickEl.disabled = total === 0;
	mapPickEl.title = total
		? 'load the picked saved map, or a random one'
		: 'saved_maps.js has no map for this topology';
}

/* the record the picker names, of `kind` when one is given */
function mapPickedRecord(kind) {
	if (!mapPickEl || mapPickEl.value === '') return null;
	const record = recordByOptionKey(mapPickEl.value);
	if (!matchesLoadKind(record, kind)) return null;
	return record;
}

function refreshMapsUi() {
	const records = savedMapList().filter(recordMatchesTopology);
	const fields = savedFieldList().filter(recordMatchesTopology);
	const starts = GravityMaps.hasKind(records, 'start') ||
		GravityMaps.hasKind(records, 'field') ||
		GravityMaps.hasKind(fields, 'field');
	const runs = GravityMaps.hasKind(records, 'run') ||
		records.some(endlessRunRecord);
	if (mapLoadBtn) mapLoadBtn.disabled = !starts;
	if (mapLoadRunBtn) mapLoadRunBtn.disabled = !runs;
	if (mapSaveBtn) mapSaveBtn.title = 'append this career opening to saved_maps.js and download it';
	if (mapSaveRunBtn) {
		mapSaveRunBtn.title = endlessMode
			? 'append a compact endless run (seed, ship and planet deltas) to saved_maps.js and download it'
			: 'append an exact snapshot of this run to saved_maps.js and download it';
	}
	refreshMapPick();
}

/* the run's start fields plus the live objects a snapshot needs */
function mapRunInfo() {
	const sims = [cargoSim];
	const rivals = [];
	for (let i = 0; i < bot.count; i++) {
		rivals.push(bot.rivals[i]);
		sims.push(bot.rivals[i].sim);
	}
	return {
		seed: game.seed,
		universe: planetCount,
		mask: planetMask,
		galaxy: game.galaxy,
		rule: game.rule,
		bot: game.bot,
		player: game.player,
		cheat: game.cheat,
		chars: game.chars || null,
		fft: periodicMode,
		endless: endlessMode,
		er: Boolean(game.explorerRoster),
		au: Boolean(game.auction),
		fg: Boolean(game.fog),
		at: Boolean(game.atmos),
		od: Boolean(game.obsDt),
		pg: cargoSim.precalc,
		gpu: cargoSim.precalcBuilder === 'gpu',
		startMode: game.startMode,
		rate: scene.trade.speed,
		gs: gravityScale,
		fs: forceScale,
		ws: spaceWearScale,
		ps: padScale,
		rs: rotScale,
		ys: payScale,
		ht: harvestTick,
		gift: [game.giftAll, game.giftBot, game.giftHuman],
		game: game,
		market: game.market,
		trade: tradeSim,
		cargo: cargoSim,
		sims: sims,
		rivals: rivals,
		planner: bot.careerPlayer,
		slots: slotTypes,
		clockSteps: game.clockSteps,
		paused: careerPaused,
		/* page scalars that decide the next frame, not the world: the leftover
		 * step accumulator and whether the bot still owes a between-flight
		 * refresh. A continuation must not replay either from scratch. */
		page: { playAcc: playAcc, sync: playerBotSyncNeeded }
	};
}

function mapsReady(what, allowUnseated = false) {
	if (!game.on || !careerRule()) {
		mapNotice('a career run is needed to ' + what);
		return false;
	}
	/* a practice's record would reopen as a plain career: its field lives in
	 * the panel, not in the map file. A practice shares a flight as a replay */
	if (game.freeFly) {
		mapNotice('a practice has no planned opening to ' + what + ' · copy its replay instead');
		return false;
	}
	if (!allowUnseated && (!game.galaxy.mapSeats || game.galaxy.mapSeats.length === 0)) {
		mapNotice('this run has no planned opening to ' + what);
		return false;
	}
	return true;
}

/* two records of the same world and seats are the same start map */
function mapSameStart(a, b) {
	if (a.seed !== b.seed || a.universe !== b.universe ||
		Boolean(a.fft) !== Boolean(b.fft) || Boolean(a.pg) !== Boolean(b.pg) ||
		Boolean(a.gpu) !== Boolean(b.gpu)) return false;
	if (!sameRecordField(a, b)) return false;
	if (a.seats.length !== b.seats.length) return false;
	for (let i = 0; i < a.seats.length; i++) {
		if (a.seats[i] !== b.seats[i]) return false;
	}
	return a.gs === b.gs && a.fs === b.fs &&
		(a.ps ?? 1) === (b.ps ?? 1) && (a.ys ?? 1) === (b.ys ?? 1);
}

function mapAppend(record) {
	const records = savedMapList();
	for (let i = 0; i < records.length; i++) {
		if (records[i].kind !== record.kind) continue;
		if ((record.kind === 'start' || record.kind === 'field') && mapSameStart(records[i], record)) return i;
		if ((record.kind === 'run' || endlessRunRecord(record)) &&
			records[i].kind === record.kind && records[i].name === record.name &&
			sameRecordField(records[i], record)) return i;
	}
	records.push(record);
	return records.length - 1;
}

function mapSaved(record, index) {
	const file = GravityMaps.download(savedMapList(), 'saved_maps.js');
	mapNotice((file ? 'downloaded' : 'recorded') + ' map ' + index + ' · ' + record.name);
	return record;
}

function saveStartMap() {
	if (!mapsReady('save its map')) return null;
	const record = GravityMaps.startRecord(mapRunInfo());
	const index = mapAppend(record);
	if (record.kind === 'field' && !activeFieldMap) {
		activeFieldMap = fieldParamKey(savedMapList()[index]);
		syncSeedUrl();
	}
	return mapSaved(record, index);
}

/* an exact state is captured at rest: a flying ship or a queued barrel is a
 * moment the page cannot rebuild from numbers alone */
function careerAtRest() {
	if (replay.on) return 'finish the replay first';
	if (cargoSim.status === GravitySim.STATUS_FLYING) return 'land the ship first';
	for (let i = 0; i < bot.count; i++) {
		if (bot.rivals[i].sim.status === GravitySim.STATUS_FLYING) return 'wait for the rivals to land';
	}
	for (let s = 0; s < slotCount(); s++) {
		if (slotTurrets[s].pending) return 'a queued launch is waiting';
	}
	return '';
}

/* An endless practice has no bounded opening to prove, so it saves the compact
 * seed + ship + deltas record instead of a snapshot of the loaded world. */
function saveEndlessRunState() {
	if (!game.on || !endlessMode || !game.freeFly) {
		mapNotice('an endless practice run is needed to save its state');
		return null;
	}
	const record = endlessRunRecord();
	if (!record) {
		mapNotice('cannot capture this endless run');
		return null;
	}
	const index = mapAppend(record);
	return mapSaved(record, index);
}

function saveRunState() {
	if (endlessMode) return saveEndlessRunState();
	if (!mapsReady('save its state', true)) return null;
	const why = careerAtRest();
	if (why) {
		mapNotice('cannot save: ' + why);
		return null;
	}
	const record = GravityMaps.runRecord(mapRunInfo());
	if (record.seats.length === 0) record.seats = record.state.careers.map(career => career.hq);
	record.state.slotPaused = slotPaused.slice(0, slotCount());
	const index = mapAppend(record);
	return mapSaved(record, index);
}

/* the universe a saved run was played on: a mid-run rival can add a planet, so
 * the record carries the mask, not just its size */
function pendingUniverse() {
	const record = GravityMaps.armed();
	if (!record || !record.state || typeof record.state.mask !== 'string') return false;
	const mask = record.state.mask;
	planetMask.fill(0);
	let count = 0;
	for (let i = 0; i < PLANETS && i < mask.length; i++) {
		if (mask[i] !== '1') continue;
		planetMask[i] = 1;
		count += 1;
	}
	planetCount = count;
	refreshPlanetUniverseUi();
	return true;
}

/* a record starts with the gift budgets it was saved with (absent = none) */
function applyRecordGifts(record) {
	const gift = validGift(record.gift) ? record.gift : [0, 0, 0];
	setGiftBudgets(gift[0], gift[1], gift[2]);
}

function validGift(gift) {
	return Array.isArray(gift) && gift.length === 3 &&
		gift.every(v => Number.isInteger(v) && v >= 0 && v <= GravityGame.GIFT.budgetMax);
}

function applyRunRecord(record) {
	const info = mapRunInfo();
	if (!GravityMaps.applyState(info, record)) return false;
	setExperimentScales(
		record.gs === undefined ? 1 : record.gs,
		record.fs === undefined ? 1 : record.fs,
		record.ht === true,
		record.ws === undefined ? 1 : record.ws,
		record.ps === undefined ? 1 : record.ps,
		record.rs === undefined ? 1 : record.rs,
		record.ys === undefined ? 1 : record.ys
	);
	careerPaused = record.state.clock.paused === true;
	if (record.state.page) {
		playAcc = record.state.page.playAcc || 0;
		playerBotSyncNeeded = record.state.page.sync === true;
	}
	for (let s = 0; s < slotCount(); s++) {
		slotPaused[s] = Boolean(record.state.slotPaused && record.state.slotPaused[s]);
	}
	/* a held clock no human seat owns was held from a bot row (or an auction,
	 * whose own freeze re-establishes itself) */
	worldHold = careerPaused && !otherPlayerPaused(-1) &&
		!careerAuctionActive() && !careerActionReplay.halted;
	if (careerPaused) careerPauseNow = performance.now();
	if (scene.setFrozen) scene.setFrozen(careerPaused);
	/* the restored pads and HQs decide the field, not the fresh run's defaults */
	attachWorld();
	pinCareerStrengths();
	cargoSim.refreshField();
	syncPlanetGravity();
	cargoSim.fieldT = tradeSim.t;
	cargoSim.fieldRate = scene.trade.speed;
	if (activeCareer() && activeCareer().radar) predRivalsOn = true;
	/* a restored fleet must keep steering itself: re-alias the rebuilt records
	 * into the controller and backfill the per-ship trace index / burn state a
	 * fresh buy normally sets (0.7.45) */
	if (game.career) {
		bot.attachFleet(game.career, tradeSim);
		if (expFleetEl) expFleetEl.checked = game.career.fleetUnlocked;
	}
	if (careerAdvRule() || game.explorerRoster || careerAuctionActive()) {
		/* The saved field can differ from the fresh run that was started to load it. */
		pendingAuctionSettle = null;
		explorerScanState = null;
		ensureExplorerScan(false);
		focusAuctionPanel();
	}
	if (careerAuctionActive()) {
		careerPaused = true;
		careerPauseNow = performance.now();
		if (scene.setFrozen) scene.setFrozen(true);
	}
	dirty = true;
	commsInvalidate();
	refreshCareerClockUi();
	refreshGameUi();
	refreshSelected();
	return true;
}

const FIELD_FAIR_MIN_RATIO = 0.55;

function planFieldOpening(record, wantedSeats, gs, fs, ps, ys) {
	const periodic = record.fft === true;
	const endless = record.endless === true;
	if (endless) return null;
	const cap = periodic ? PLANETS : PLANET_UNIVERSE_MAX;
	if (!Number.isInteger(record.universe) ||
		record.universe < PLANET_UNIVERSE_MIN || record.universe > cap ||
		!Array.isArray(record.gravity) || record.gravity.length < record.universe) {
		return null;
	}
	const mask = new Uint8Array(PLANETS);
	mask.fill(1, 0, record.universe);
	const sim = new OrbitSim(record.seed, periodic ? { periodic: true } : undefined);
	const market = GravityGame.createMarket();
	GravityGame.deriveEmptyWorlds(market, mask, record.universe, sim.world);
	sim.setPlanetMask(mask);
	sim.setEmptyMask(market.empty, market.heavy);
	sim.step(420);
	sim.setPlanetLimit(record.universe);
	const galaxy = GravityGame.createGalaxy();
	GravityGame.resetGalaxy(galaxy, record.seed);
	const probe = new GravitySim(sim.worldW, sim.worldH);
	probe.setPeriodic(periodic);
	probe.setPrecalc(record.pg === true && !periodic, null, record.gpu === true ? 'gpu' : 'cpu');
	probe.setScales(gs, fs);
	const prevPs = GravityGame.padScaleOf();
	const prevYs = GravityGame.payScaleOf();
	GravityGame.setPadScale(ps === undefined ? 1 : ps);
	GravityGame.setPayScale(ys === undefined ? 1 : ys);
	let homes = null;
	let stats = null;
	try {
		homes = GravityGame.prepareCareerStarts(
			galaxy, sim.world, sim, mask, record.universe, wantedSeats, probe);
		if (!homes) return null;
		const forced = new Uint8Array(PLANETS);
		for (let i = 0; i < homes.length; i++) forced[homes[i]] = 1;
		stats = GravityGame.openingGroupStats(
			sim.world, sim, mask, record.universe, forced, homes, probe);
	} finally {
		GravityGame.setPadScale(prevPs);
		GravityGame.setPayScale(prevYs);
	}
	const ratio = stats.maxPay > 0 ? stats.minPay / stats.maxPay : 0;
	if (stats.missing !== 0 || !stats.distinct || !stats.exitOk || ratio < FIELD_FAIR_MIN_RATIO) {
		return null;
	}
	return homes;
}

/* WS4 fair-save dropdown: seated career records whose recorded opening
 * still clears the fair band. The record's own seats are re-scored through
 * openingGroupStats the first time the card opens (memoised per record), so
 * the picker can never offer a save the current law would refuse. */
const fairSaveMemo = new Map();

function validateFairSave(record) {
	const periodic = record.fft === true;
	const endless = record.endless === true;
	if (endless) return false;
	const mask = new Uint8Array(PLANETS);
	if (record.state && typeof record.state.mask === 'string') {
		for (let i = 0; i < PLANETS && i < record.state.mask.length; i++) {
			if (record.state.mask[i] === '1') mask[i] = 1;
		}
	} else {
		mask.fill(1, 0, record.universe);
	}
	const sim = new OrbitSim(record.seed, periodic ? { periodic: true } : undefined);
	const market = GravityGame.createMarket();
	GravityGame.deriveEmptyWorlds(market, mask, record.universe, sim.world);
	sim.setPlanetMask(mask);
	sim.setEmptyMask(market.empty, market.heavy);
	sim.step(420);
	sim.setPlanetLimit(record.universe);
	const probe = new GravitySim(sim.worldW, sim.worldH);
	probe.setPeriodic(periodic);
	probe.setPrecalc(record.pg === true && !periodic, null, record.gpu === true ? 'gpu' : 'cpu');
	const gs = record.gs === undefined ? 1 : record.gs;
	const fs = record.fs === undefined ? 1 : record.fs;
	probe.setScales(gs, fs);
	const forced = new Uint8Array(PLANETS);
	for (let i = 0; i < record.seats.length; i++) forced[record.seats[i]] = 1;
	const stats = GravityGame.openingGroupStats(
		sim.world, sim, mask, record.universe, forced, record.seats, probe);
	const ratio = stats.maxPay > 0 ? stats.minPay / stats.maxPay : 0;
	return stats.missing === 0 && stats.distinct && stats.exitOk &&
		ratio >= FIELD_FAIR_MIN_RATIO ? ratio : null;
}

function fairSaveOptions() {
	const out = [];
	const list = savedMapList();
	for (let i = 0; i < list.length; i++) {
		const record = list[i];
		if (!recordMatchesTopology(record)) continue;
		if (record.rule !== 'career' || !Array.isArray(record.seats) || !record.seats.length) continue;
		let verdict = fairSaveMemo.get(record);
		if (verdict === undefined) {
			try {
				verdict = validateFairSave(record);
			} catch (err) {
				verdict = null;
			}
			fairSaveMemo.set(record, verdict);
		}
		if (verdict === null) continue;
		out.push({
			id: i,
			name: record.name || ('seed ' + record.seed + ' · ' + record.universe),
			record: record
		});
	}
	return out;
}

/* WS4 decision: load the chosen fair save and leave planning behind */
function loadFairSaveRecord(id) {
	const opts = fairSaveOptions();
	let hit = null;
	for (let i = 0; i < opts.length; i++) {
		if (String(opts[i].id) === String(id)) hit = opts[i];
	}
	if (!hit) return false;
	cancelCareerPlanning();
	return startMapRecord(hit.record);
}

function startMapRecord(record) {
	if (endlessRunRecord(record)) return startEndlessRunRecord(record);
	const rule = record && (record.rule || (record.kind === 'field' ? RULE_CAREER : ''));
	if (!record || !RULES[rule]) {
		mapNotice('no saved map to load');
		return false;
	}
	if ((record.pg !== undefined && typeof record.pg !== 'boolean') ||
		(record.gpu !== undefined && typeof record.gpu !== 'boolean') ||
		(record.gpu === true && record.pg !== true && record.fft !== true) ||
		(record.gpu === true && (record.endless === true ||
			(RULES[rule] && RULES[rule].maxDist)))) {
		mapNotice('invalid saved map field-builder flag');
		return false;
	}
	const recordPeriodic = record.fft === true;
	const recordEndless = record.endless === true;
	const recordPrecalc = record.pg === true;
	const recordGpu = record.gpu === true;
	if (recordPrecalc && (recordPeriodic || recordEndless || (RULES[rule] && RULES[rule].maxDist))) {
		mapNotice('precalc field is only available on classic open maps');
		return false;
	}
	if (recordPeriodic && rule === RULE_ROUTE) {
		mapNotice('route length unavailable with periodic FFT');
		return false;
	}
	if (recordEndless && rule === RULE_ROUTE) {
		mapNotice('route length unavailable with endless map');
		return false;
	}
	if (recordEndless && RULES[rule] && RULES[rule].maxDist) {
		mapNotice('endless map unavailable in max-distance trials');
		return false;
	}
	const cap = (recordPeriodic || recordEndless) ? PLANETS : PLANET_UNIVERSE_MAX;
	if (!Number.isInteger(record.universe) || record.universe < PLANET_UNIVERSE_MIN || record.universe > cap) {
		mapNotice('saved map universe out of range');
		return false;
	}
	/* A designed field must specify a gravity value for every active world in its
	 * roster so high-index worlds never silently fall back to hash01. */
	if (Array.isArray(record.gravity)) {
		let needed = record.universe;
		if (record.state && typeof record.state.mask === 'string') {
			for (let i = 0; i < record.state.mask.length; i++) {
				if (record.state.mask[i] === '1' && i + 1 > needed) needed = i + 1;
			}
		}
		if (record.gravity.length < needed) {
			mapNotice('designed field supplies only ' + record.gravity.length + ' of ' + needed + ' wells');
			return false;
		}
	}
	const botLevel = record.bot && record.bot in GravityGame.BOTS ? record.bot : (game.bot || BOT_NORMAL);
	const player = record.player && GravityGame.PLAYER_TYPES[record.player] ? record.player : PLAYER_USER;
	const cheat = record.cheat || null;
	const gs = record.gs === undefined ? 1 : record.gs;
	const fs = record.fs === undefined ? 1 : record.fs;
	const ws = record.ws === undefined ? 1 : record.ws;
	const ps = record.ps === undefined ? 1 : record.ps;
	const rs = record.rs === undefined ? 1 : record.rs;
	const ys = record.ys === undefined ? 1 : record.ys;
	const ht = record.ht === true;
	const hasSeats = Array.isArray(record.seats) && record.seats.length > 0;
	let plannedCount = hasSeats ? record.seats.length : 0;
	let plannedLive = false;
	if (!hasSeats) {
		if (record.kind !== 'field') {
			mapNotice('saved map has no seats');
			return false;
		}
		const prevField = PlanetGravity.armed();
		const prevMap = activeFieldMap;
		GravityMaps.applyField(record);
		const defaultPlayers = botLevel === BOT_OFF ? 1 : botLevel === BOT_EASY ? 2 : 3;
		const isCareerRecord = GravityGame.ruleIsCareer(rule);
		const wanted = isCareerRecord
			? (Number.isInteger(record.players) && record.players >= 1 && record.players <= MAX_PLAYERS
				? record.players : defaultPlayers)
			: 1;
		/* careerAdv skips the fair-start gate (0.8.21): the auction picks homes. */
		if (isCareerRecord && rule !== RULE_CAREER_ADV) {
			const homes = planFieldOpening(record, wanted, gs, fs, ps, ys);
			if (!homes) {
				if (prevField) PlanetGravity.arm(prevField.values, prevField.seed);
				else PlanetGravity.disarm();
				activeFieldMap = prevMap;
				mapNotice('no fair opening in this field');
				return false;
			}
			plannedCount = homes.length;
			plannedLive = true;
		} else {
			plannedCount = wanted;
			plannedLive = false;
		}
	} else {
		GravityMaps.applyField(record);
		GravityMaps.arm(record);
	}
	setTopologyMode(recordEndless ? 'endless' : (recordPeriodic ? 'fft' : 'normal'), false);
	setGpuEngineMode(recordGpu, false);
	setPrecalcMode(recordPrecalc, false);
	activeFieldMap = fieldParamKey(record);
	if (record.rate) scene.setSpeed(record.rate);
	setExperimentScales(gs, fs, ht, ws, ps, rs, ys);
	applyRecordGifts(record);
	game.playerCount = plannedCount;
	game.planetUniverse = record.universe;
	game.explorerRoster = rule === RULE_CAREER && record.er === true;
	if (expExplorerEl) expExplorerEl.checked = game.explorerRoster;
	game.auction = rule === RULE_CAREER_ADV ? record.au !== false : record.au === true;
	if (expAuctionEl) expAuctionEl.checked = game.auction;
	game.fog = rule === RULE_CAREER_ADV ? record.fg !== false : record.fg === true;
	if (expFogEl) expFogEl.checked = Boolean(game.fog);
	game.atmos = rule === RULE_CAREER_ADV ? record.at !== false : record.at === true;
	GravityGame.setAtmosphereRule(game.atmos);
	if (expAtmosEl) expAtmosEl.checked = game.atmos;
	game.obsDt = rule === RULE_CAREER_ADV ? record.od !== false : record.od === true;
	GravityGame.setObsDtRule(game.obsDt);
	if (expObsDtEl) expObsDtEl.checked = game.obsDt;
	/* a start/field record owns its seats, so it forces a planet start; a saved
	 * `run` record preserves its own `startMode` (e.g. `careerAdv` auction) */
	game.startMode = record.kind === 'run' && record.startMode
		? record.startMode
		: (rule === RULE_CAREER_ADV ? GravityGame.START_AUCTION : GravityGame.START_PLANET);
	/* a record owns its cast (0.8.2): its override replaces the page URL's */
	game.chars = GravityGame.ruleIsCareer(rule) && typeof record.chars === 'string' &&
		GravityBot.parseCharacterCast(record.chars) ? record.chars : null;
	startGame(record.seed, true, rule, botLevel, player, cheat);
	if (record.kind !== 'run') {
		refreshMapsUi();
		syncSeedUrl(true);
		refreshPresetUi();
		mapNotice('loaded ' + record.name + (plannedLive ? ' · saved map planned its opening' : ''));
		return true;
	}
	if (!applyRunRecord(record)) {
		mapNotice('saved run could not be restored · fresh start');
		refreshPresetUi();
		return false;
	}
	refreshMapsUi();
	syncSeedUrl(true);
	refreshPresetUi();
	mapNotice('loaded ' + record.name);
	careerRecordingReset(true);
	return true;
}

/* the picked record when it is what the button loads, otherwise a random one */
function loadSavedMap(kind) {
	const picked = mapPickedRecord(kind);
	const pool = savedMapList().concat(savedFieldList()).filter(r => matchesLoadKind(r, kind));
	const record = picked || (pool.length ? pool[Math.floor(Math.random() * pool.length)] : null);
	if (!record) {
		mapNotice('saved_maps.js has no ' + (periodicMode ? 'periodic ' : effectivePrecalc() ? 'precalc ' : '') + kind + ' map');
		return false;
	}
	const loaded = startMapRecord(record);
	if (loaded && mapPickEl) mapPickEl.value = recordOptionKey(record);
	return loaded;
}

/* the record `?map=<index>`, `?map=field:<index>`, or `?map=<name>` names */
function savedMapParam(text) {
	if (text === null) return null;
	if (String(text).startsWith('field:')) {
		const fIdx = Number(String(text).slice(6));
		const fields = savedFieldList();
		if (Number.isInteger(fIdx) && fIdx >= 0 && fIdx < fields.length) return fields[fIdx];
	}
	const records = savedMapList();
	const index = Number(text);
	if (Number.isInteger(index) && index >= 0 && index < records.length) return records[index];
	let record = null;
	for (let i = 0; i < records.length; i++) {
		if (records[i].name === text) record = records[i];
	}
	const fields = savedFieldList();
	for (let i = 0; i < fields.length; i++) {
		if (fields[i].name === text) record = fields[i];
	}
	return record;
}

/* `?map=`: the boot path page tests and players use.
 *
 * The record proves the seats, not the run: what the url names wins over the
 * record the way it wins over a seed link's level. `syncSeedUrl` writes every
 * one of these from the live state, so `?map=3` becomes `?seed=4&mode=career
 * …&universe=26` a moment after it boots, and a reload of that address is the
 * run the record seated (no map, no search — the plan is cached per key).
 * Only `rule` cannot move: the plan was proven on the career's opening rule. */
function loadSavedMapParam(params) {
	const record = savedMapParam(params.get('map'));
	if (!record) return false;
	if (params.has('fft')) {
		const fftStr = params.get('fft');
		if (fftStr !== '1' && fftStr !== '0' && fftStr !== 'true' && fftStr !== 'false') return false;
		const wantFft = fftStr === '1' || fftStr === 'true';
		if (wantFft !== Boolean(record.fft)) {
			mapNotice((record.kind === 'field' ? 'designed field' : 'saved map') +
				' topology does not match periodic FFT');
			return false;
		}
	}
	if (params.has('endless')) {
		const endStr = params.get('endless');
		if (endStr !== '1' && endStr !== '0' && endStr !== 'true' && endStr !== 'false') return false;
		const wantEndless = endStr === '1' || endStr === 'true';
		if (wantEndless !== Boolean(record.endless)) {
			mapNotice((record.kind === 'field' ? 'designed field' : 'saved map') +
				' topology does not match endless map');
			return false;
		}
	}
	const options = {};
	/* who flies YOU and how fast the orbit clock runs, as on a seed link */
	const player = params.get('you') || params.get('player');
	if (player && GravityGame.PLAYER_TYPES[player]) options.player = player;
	const rate = Number(params.get('rate'));
	if (rate >= GravityGame.RATE_MIN && rate <= GravityGame.RATE_MAX) options.rate = rate;
	const bot = params.get('bot');
	if (bot && bot in GravityGame.BOTS) options.bot = bot;
	const cheat = params.get('cheat');
	if (cheat && GravityGame.CHEATS[cheat]) options.cheat = cheat;
	const exp = GravityGame.EXPERIMENT;
	if (!Array.isArray(record.seats) || !record.seats.length) {
		if (params.has('gs')) {
			const gs = Number(params.get('gs'));
			if (Number.isFinite(gs) && gs >= exp.gravityMin && gs <= exp.gravityMax) {
				options.gs = Math.round(gs * 100) / 100;
			}
		}
		if (params.has('fs')) {
			const fs = Number(params.get('fs'));
			if (Number.isFinite(fs) && fs >= exp.forceMin && fs <= exp.forceMax) {
				options.fs = Math.round(fs * 100) / 100;
			}
		}
	}
	if (params.has('ws')) {
		const ws = Number(params.get('ws'));
		if (Number.isFinite(ws) && ws >= exp.spaceWearMin && ws <= exp.spaceWearMax) {
			options.ws = Math.round(ws * 100) / 100;
		}
	}
	if (params.has('ps')) {
		const ps = Number(params.get('ps'));
		if (Number.isFinite(ps) && ps >= exp.padMin && ps <= exp.padMax) {
			options.ps = Math.round(ps * 100) / 100;
		}
	}
	if (params.has('rs')) {
		const rs = Number(params.get('rs'));
		if (Number.isFinite(rs) && rs >= exp.rotMin && rs <= exp.rotMax) {
			options.rs = Math.round(rs * 100) / 100;
		}
	}
	if (params.has('ys')) {
		const ys = Number(params.get('ys'));
		if (Number.isFinite(ys) && ys >= exp.payMin && ys <= exp.payMax) {
			options.ys = Math.round(ys * 100) / 100;
		}
	}
	if (params.has('ht')) {
		const ht = params.get('ht');
		if (ht === '1' || ht === 'true') options.ht = true;
		else if (ht === '0' || ht === 'false') options.ht = false;
	}
	/* a roster or a universe in the url is the record's, not the address's: the
	 * seats were proven on that world for that many companies. `syncSeedUrl`
	 * writes the two back into the address at boot, so the url says what the run
	 * is instead of keeping a number nothing read. */
	loadingUrl = true;
	const ok = startMapRecord(Object.assign({}, record, options));
	loadingUrl = false;
	if (ok) syncSeedUrl(true);
	return ok;
}

if (mapSaveBtn) mapSaveBtn.addEventListener('click', saveStartMap);
if (mapSaveRunBtn) mapSaveRunBtn.addEventListener('click', saveRunState);
if (mapLoadBtn) mapLoadBtn.addEventListener('click', () => loadSavedMap('start'));
if (mapLoadRunBtn) mapLoadRunBtn.addEventListener('click', () => loadSavedMap('run'));
refreshMapsUi();
