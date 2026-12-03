/*
 * Planet universe and world attach: universe size and per-planet strengths, protected planets and pads, attaching the sim to the trade world, the mode/bot/score radios, seed url, play mode and player count.
 *
 * Part of the gui family (0.5 plan): a flat global script, no IIFE, no build,
 * file:// friendly. Loaded by index.html; nothing here is exported per file.
 */

'use strict';

function planetUniverseCap() {
	if (maxDistMode) return MAXDIST_PLANETS;
	return periodicMode ? PLANETS : PLANET_UNIVERSE_MAX;
}

function planetUniverseDefault(rule) {
	if (maxDistMode) return MAXDIST_PLANETS;
	if (periodicMode) {
		return rule === RULE_CAREER
			? OrbitWorld.PERIODIC_CAREER_PLANETS
			: OrbitWorld.PERIODIC_DEFAULT_PLANETS;
	}
	return rule === RULE_CAREER ? PLANET_CAREER_DEFAULT : PLANET_DEFAULT;
}

/* the max-distance start planet (0.8.1 §3): the left-edge band, one planet for
 * every entrant, chosen deterministically from the seed */
const MAXDIST_START_MARGIN = 110;
function pickMaxDistStart(seed) {
	const world = tradeSim.world;
	const limit = MAXDIST_START_MARGIN + 200;
	let count = 0;
	for (let i = 0; i < planetCount; i++) if (world.planetX[i] < limit) count += 1;
	if (count === 0) return 0;
	const pick = Math.floor(OrbitWorld.hash01(seed >>> 0, 0, 0x5eed) * count);
	let seen = 0;
	for (let i = 0; i < planetCount; i++) {
		if (world.planetX[i] >= limit) continue;
		if (seen === pick) return i;
		seen += 1;
	}
	return 0;
}

/* a uniform draw over the run's in-play planets */
function randomActivePlanet() {
	const cap = planetUniverseCap();
	let pick = Math.floor(Math.random() * planetCount);
	for (let i = 0; i < cap; i++) {
		if (!planetMask[i]) continue;
		if (pick === 0) return i;
		pick -= 1;
	}
	return -1;
}

function activePlanetExtent() {
	let count = planetUniverseCap();
	while (count > 0 && !planetMask[count - 1]) count--;
	return count;
}

function initPlanetUniverse(n) {
	const cap = planetUniverseCap();
	const count = Math.max(PLANET_UNIVERSE_MIN, Math.min(n, cap));
	planetMask.fill(0);
	for (let i = 0; i < count; i++) planetMask[i] = 1;
	planetCount = count;
}

/* inactive planets carry no gravity: the field and every bot sim skip them */
function syncPlanetStrengths() {
	const cap = planetUniverseCap();
	for (let i = 0; i < PLANETS; i++) {
		planetStrength[i] = i < cap && planetMask[i] ? planetBaseStrength[i] : 0;
	}
	bot.strength.set(planetStrength);
	cargoSim.invalidateField();
	helperProbe.invalidateField();
	bot.invalidateField();
}

function syncPeriodicSims() {
	const topologyChanged = tradeSim.periodic !== periodicMode;
	/* the max-distance trial rides the same topology sims on a 4800 × 1000
	 * strip; `setPeriodic` just reset the trade world to its ordinary
	 * dimensions, so re-apply the long one (or the ordinary one) here */
	const w = maxDistMode ? MAXDIST_W
		: (periodicMode ? OrbitWorld.PERIODIC_WORLD_W : OrbitWorld.WORLD_W);
	const h = maxDistMode ? MAXDIST_H
		: (periodicMode ? OrbitWorld.PERIODIC_WORLD_H : OrbitWorld.WORLD_H);
	const sizeChanged = tradeSim.worldW !== w || tradeSim.worldH !== h;
	game.periodic = periodicMode;
	tradeSim.setPeriodic(periodicMode);
	tradeSim.setWorldSize(w, h, maxDistMode ? MAXDIST_PLANETS : undefined);
	cargoSim.setWorldSize(w, h);
	cargoSim.setPeriodic(periodicMode);
	helperProbe.setWorldSize(w, h);
	helperProbe.setPeriodic(periodicMode, cargoSim);
	bot.setWorldSize(w, h);
	bot.setPeriodic(periodicMode, cargoSim);
	const career = game.career;
	if (career && career.fleet) {
		for (let i = 0; i < career.fleet.length; i++) {
			if (career.fleet[i] && career.fleet[i].sim) {
				career.fleet[i].sim.setWorldSize(w, h);
				career.fleet[i].sim.setPeriodic(periodicMode, cargoSim);
			}
		}
	}
	/* the camera frames the live world size, so a dimension change (the long
	 * strip ↔ the ordinary world) reframes even when the topology did not */
	if ((topologyChanged || sizeChanged) && scene.syncTopology) scene.syncTopology();
	if (topologyChanged || sizeChanged) resizeOverlay();
	if (fieldRenderer) fieldRenderer.invalidate();
	refreshViewUi();
}

/* the max-distance long map (0.8.1 §2): the same topology sims, sized to the
 * 4800 × 1000 strip (or torus) and carrying the 78-body roster. `periodicMode`
 * picks wrap (FFT) or the open strip; setPeriodic first so its topology
 * defaults do not overwrite the long dimensions */
function syncMaxDistSims() {
	maxDistMode = true;
	syncPeriodicSims();
}

/* back to the ordinary world: the topology's own default dimensions and the
 * ordinary roster, so a later lab/tour run is not stuck on the long strip */
function resetWorldSize() {
	maxDistMode = false;
	syncPeriodicSims();
}

function setPeriodicMode(next, rebuild = true) {
	const want = Boolean(next);
	if (want && routeRule()) {
		if (expPeriodicEl) expPeriodicEl.checked = false;
		linkNote = 'route length unavailable with periodic FFT';
		refreshGameUi();
		return false;
	}
	if (want === periodicMode) {
		refreshExperimentUi();
		refreshViewUi();
		return true;
	}
	cancelHelperForChange('periodic torus');
	cancelCareerPlanning();
	clearMapField();
	periodicMode = want;
	syncPeriodicSims();
	if (!rebuild) {
		refreshExperimentUi();
		return true;
	}
	game.planetUniverse = 0;
	if (game.on) {
		startGame(game.seed, game.fixedRate, game.rule, game.bot, game.player, game.cheat);
		refreshPresetUi();
		return true;
	}
	tradeSim.setEmptyMask(null);
	initPlanetUniverse(planetUniverseDefault(PLAY_LAB));
	scene.reset(tradeSim.seed, true);
	scene.settle();
	clearCargo();
	applyPlanetUniverse();
	attachWorld();
	refreshExperimentUi();
	refreshGameUi();
	syncSeedUrl();
	refreshPresetUi();
	dirty = true;
	hudAt = -Infinity;
	return true;
}

/*
 * Background trade row (0.8.9 §1): `off` hides the traffic (lines law),
 * `lines` is the straight law, `curves` flies port-to-port gravity arcs solved
 * at each departure (the ports move, so nothing is reused), `planets` flies
 * planet-to-planet arcs between the static field bodies, solved once per link
 * and cached, with straight shuttles between the port and the planet ring.
 * Both arc laws read the live game field (`cargoSim.fieldAt`). Switching
 * between laws rebuilds the world like the topology checkbox does; off ↔
 * lines is a view change. Moving ports never give a static field, so both
 * arc laws are dark (and run as lines) there.
 */
const TRADE_VIEWS = ['off', 'lines', 'curves', 'planets'];
const TRADE_VIEW_IDS = { off: 'tradeViewOff', lines: 'tradeViewLines', curves: 'tradeViewCurves', planets: 'tradeViewPlanets' };
let tradeView = readSetting('tradeView');

function tradeViewLaw(view) {
	if (view === 'curves') return OrbitSim.LAW_CURVES;
	if (view === 'planets') return OrbitSim.LAW_PLANETS;
	return OrbitSim.LAW_LINES;
}

function tradeCurvesAvailable() {
	return mode !== MODE_PORTS;
}

function syncTradeViewRadios() {
	const available = tradeCurvesAvailable();
	for (const view of TRADE_VIEWS) {
		const el = $(TRADE_VIEW_IDS[view]);
		if (el) el.checked = view === tradeView;
	}
	for (const view of ['curves', 'planets']) {
		const el = $(TRADE_VIEW_IDS[view]);
		const label = $(TRADE_VIEW_IDS[view] + 'Label');
		if (el) el.disabled = !available && tradeView !== view;
		if (label) {
			label.classList.toggle('unavailable', !available);
			if (!available) label.title = 'Arcs need a static field: unavailable while gravity positions is ports';
			else label.title = '';
		}
	}
	refreshTradeArcStats();
}

/* the readout under the row: how many departures curve and what the
 * shooter costs (diagnostics; the simulation never reads it) */
function refreshTradeArcStats() {
	const el = $('tradeArcStats');
	if (!el) return;
	const law = tradeSim.tradeLaw;
	if (law === OrbitSim.LAW_LINES) {
		el.hidden = true;
		return;
	}
	el.hidden = false;
	if (!tradeSim.curvesLive()) {
		el.textContent = 'arcs paused: the field is not static (moving ports)';
		return;
	}
	const s = tradeSim.arcStats;
	const flights = s.curved + s.straight;
	const pct = flights > 0 ? Math.round(100 * s.curved / flights) : 0;
	const avg = s.solves > 0 ? s.ms / s.solves : 0;
	let text = 'pull ×' + +tradeSim.arcPull.toFixed(2) + ' · spare ×' + +tradeSim.arcSpeed.toFixed(2) + ' · ' +
		flights + ' departures · ' + pct + ' % curved · solve ' +
		avg.toFixed(1) + ' ms avg, ' + s.msMax.toFixed(1) + ' max · ' + s.ms.toFixed(0) + ' ms total';
	if (law === OrbitSim.LAW_PLANETS) {
		text += ' · cache ' + s.cacheLinks + ' arcs, ' + s.cacheHits + ' hits';
	}
	el.textContent = text;
}

/* the arc sliders, both log2 steps (×0.25 … ×4) centred on ×1: pull of the
 * field, and the economy launch's spare speed over the hill; both apply to
 * new departures at once (no rebuild) */
let tradeArcPullLog = readSetting('tradeArcPull');
let tradeArcSpeedLog = readSetting('tradeArcSpeed');

function arcFactorLabel(v) {
	return '×' + (v < 1 ? v.toFixed(2).replace(/0$/, '') : v.toFixed(v % 1 ? 2 : 0).replace(/(\.\d)0$/, '$1'));
}

function applyArcTuning() {
	tradeSim.setArcTuning(Math.pow(2, tradeArcPullLog), Math.pow(2, tradeArcSpeedLog));
	const pullEl = $('tradeArcPull');
	const speedEl = $('tradeArcSpeed');
	if (pullEl) pullEl.value = String(tradeArcPullLog);
	if (speedEl) speedEl.value = String(tradeArcSpeedLog);
	const pullLabel = $('tradeArcPullLabel');
	const speedLabel = $('tradeArcSpeedLabel');
	if (pullLabel) pullLabel.textContent = arcFactorLabel(Math.pow(2, tradeArcPullLog));
	if (speedLabel) speedLabel.textContent = arcFactorLabel(Math.pow(2, tradeArcSpeedLog));
	const tuning = $('tradeArcTuning');
	if (tuning) tuning.hidden = tradeViewLaw(tradeView) === OrbitSim.LAW_LINES;
}

function onArcTuningInput() {
	const pullEl = $('tradeArcPull');
	const speedEl = $('tradeArcSpeed');
	if (pullEl) tradeArcPullLog = Math.max(-2, Math.min(2, Number(pullEl.value) || 0));
	if (speedEl) tradeArcSpeedLog = Math.max(-2, Math.min(2, Number(speedEl.value) || 0));
	saveSetting('tradeArcPull', tradeArcPullLog);
	saveSetting('tradeArcSpeed', tradeArcSpeedLog);
	applyArcTuning();
	refreshTradeArcStats();
}

/* the law and the drawing switch; attachWorld calls this once the field of
 * the new world is built */
function applyTradeLaw() {
	tradeSim.setTradeLaw(tradeViewLaw(tradeView));
	tradeSim.setArcSampler(cargoSim);
	applyArcTuning();
	if (scene.setTraffic) scene.setTraffic(tradeView !== 'off');
	syncTradeViewRadios();
}

/*
 * Run by the trade view just before a new world's pre-history: with an arc
 * law, build the static planet field of the world now (the half of
 * attachWorld that fills `cargoSim`), so ships flying at t+07:00 already
 * ride arcs. attachWorld rebuilds the same field right after.
 */
function prepareTradeField() {
	if (tradeViewLaw(tradeView) === OrbitSim.LAW_LINES || !tradeCurvesAvailable()) return;
	const capacity = tradeSim.planetCount || PLANETS;
	cargoSim.setPlanets(
		capacity,
		tradeSim.planetX, tradeSim.planetY, tradeSim.planetR,
		tradeSim.orbitRX, tradeSim.orbitRY,
		tradeSim.orbitTiltCos, tradeSim.orbitTiltSin, tradeSim.reportScale2
	);
	for (let p = 0; p < PLANETS; p++) {
		if (p >= capacity) {
			planetBaseStrength[p] = 0;
			portPlanetStrength[p] = 0;
			continue;
		}
		planetBaseStrength[p] = careerRule() && game.market.heavy[p] === 1
			? PlanetGravity.emptyGravity(tradeSim.seed, p)
			: GravityGame.planetGravity(tradeSim.seed, p);
		portPlanetStrength[p] = planetBaseStrength[p];
	}
	syncPlanetStrengths();
	cargoSim.setField(activePlanetExtent(), tradeSim.planetR, planetStrength, fillPlanets, true);
	tradeSim.setTradeLaw(tradeViewLaw(tradeView));
	tradeSim.setArcSampler(cargoSim);
	applyArcTuning();
}

/* the trade view a url boot runs: a link names its arc law (`bt=curves` /
 * `bt=planets`) or it runs lines, so links and saved-map urls written
 * before the arc laws reproduce; off/lines stay the local view choice.
 * null for a malformed `bt`. */
function urlTradeViewOf(params) {
	const bt = params.get('bt');
	if (bt !== null && bt !== 'curves' && bt !== 'planets' && bt !== 'lines') return null;
	if (bt === 'curves' || bt === 'planets') return bt;
	return tradeViewLaw(tradeView) !== OrbitSim.LAW_LINES ? 'lines' : tradeView;
}

/* sets the choice without a rebuild (url loads, before their own rebuild) */
function setTradeViewQuiet(next) {
	if (TRADE_VIEWS.includes(next)) tradeView = next;
	syncTradeViewRadios();
}

function setTradeView(next) {
	if (!TRADE_VIEWS.includes(next) || next === tradeView ||
		careerInputLocked() || replay.on ||
		(tradeViewLaw(next) !== OrbitSim.LAW_LINES && !tradeCurvesAvailable())) {
		syncTradeViewRadios();
		return;
	}
	const lawChanged = tradeViewLaw(next) !== tradeViewLaw(tradeView);
	tradeView = next;
	saveSetting('tradeView', next);
	if (!lawChanged) {
		applyTradeLaw();
		return;
	}
	cancelHelperForChange('trade law');
	cancelCareerPlanning();
	if (game.on) {
		startGame(game.seed, game.fixedRate, game.rule, game.bot, game.player, game.cheat);
		refreshPresetUi();
		return;
	}
	scene.reset(tradeSim.seed, true);
	scene.settle();
	clearCargo();
	applyPlanetUniverse();
	attachWorld();
	refreshGameUi();
	syncSeedUrl();
	refreshPresetUi();
	dirty = true;
	hudAt = -Infinity;
}

function onPeriodicChange() {
	if (careerInputLocked() || replay.on) {
		if (expPeriodicEl) expPeriodicEl.checked = periodicMode;
		return;
	}
	const want = Boolean(expPeriodicEl && expPeriodicEl.checked);
	if (want === periodicMode) return;
	if (setPeriodicMode(want, true)) {
		saveSetting('periodic', want);
		saveSetting('universe', 0);
	}
}

	/* push the current subset into the career, market, field, scene and bot */
	function applyPlanetUniverse() {
		/* the trade world follows the run's subset: a 13-planet career does not
		 * keep colonies alive on the 13 worlds the player cannot see */
		tradeSim.setPlanetMask(planetMask);
		tradeSim.setPlanetLimit(activePlanetExtent());
		GravityGame.setCareerUniverse(game.career, planetMask, planetCount);
		GravityGame.applyMarketUniverse(game.market, planetMask, planetCount);
		/* specials are a career economy rule; tour/money/route keep the plain market */
		GravityGame.applyMarketSpecials(game.market, careerRule() ? tradeSim.world : null);
		/* the political arrays only act on a bound run: careers in one galaxy */
		GravityGame.bindRun(game.market, careerRule() ? game.galaxy : null, tradeSim.world);
	cargoSim.setPlanetMask(planetMask);
	helperProbe.setPlanetMask(planetMask);
	if (scene.setPlanetMask) scene.setPlanetMask(planetMask);
	if (bot.setPlanetMask) bot.setPlanetMask(planetMask, planetCount);
	syncPlanetStrengths();
	applyMode();
	refreshPlanetUniverseUi();
}

/* every planet a player calls home, or the ship currently sits on, is kept */
function isProtectedPlanet(planet) {
	if (game.career.hq === planet || game.career.at === planet) return true;
	if (cargoSim.landedBody === planet) return true;
	if (planet === game.career.capitalPlanet || planet === game.career.arfPlanet) return true;
	const galaxy = game.galaxy;
	if (!galaxy) return false;
	for (let i = 0; i < galaxy.actors.length; i++) {
		const actor = galaxy.actors[i];
		if (actor.hq === planet || actor.at === planet) return true;
	}
	return false;
}

/* a removed planet loses its pads (no refund) so re-adding it starts fresh */
function clearPlanetPads(planet) {
	const actors = game.galaxy ? game.galaxy.actors : [game.career];
	for (let i = 0; i < actors.length; i++) {
		const career = actors[i];
		const pad = career.pads[planet];
		if (!pad) continue;
		if (pad.catapult !== null) {
			career.padCount = career.padCount > 0 ? career.padCount - 1 : 0;
		}
		pad.catapult = null;
		pad.panel = null;
		pad.battery = null;
		pad.chargeKwh = 0;
		pad.reservedKwh = 0;
	}
	if (game.career.commercialPlanet === planet) game.career.commercialPlanet = -1;
	if (game.galaxy) GravityGame.refreshNetwork(game.galaxy);
}

/* Grow or shrink the active subset by the requested amount, refusing to touch
 * a protected planet. Career rival expansion may nominate its planned HQ as
 * the first added world; ordinary size edits keep their random selection. */
function setPlanetUniverseSize(next, preferredPlanet) {
	if (replay.on || careerInputLocked()) return false;
	careerRecordingMark();
	const cap = planetUniverseCap();
	const count = Math.max(PLANET_UNIVERSE_MIN, Math.min(next, cap));
	if (count === planetCount) return false;
	if (count > planetCount) {
		const need = count - planetCount;
		const armed = PlanetGravity.armed();
		const seed = game.on ? game.seed : tradeSim.seed;
		const explicitCap = armed && armed.seed === (seed >>> 0)
			? Math.min(cap, armed.values.length) : cap;
		const free = [];
		for (let i = 0; i < explicitCap; i++) {
			if (!planetMask[i]) free.push(i);
		}
		if (free.length < need) {
			if (explicitCap < cap) {
				mapNotice('designed field only supplies ' + armed.values.length + ' wells');
			}
			return false;
		}
		let fixed = 0;
		const preferred = free.indexOf(preferredPlanet);
		if (preferred >= 0 && need > 0) {
			const swap = free[0];
			free[0] = free[preferred];
			free[preferred] = swap;
			fixed = 1;
		}
		for (let k = 0; k < need; k++) {
			if (k >= fixed) {
				const j = k + Math.floor(Math.random() * (free.length - k));
				const swap = free[k];
				free[k] = free[j];
				free[j] = swap;
			}
			planetMask[free[k]] = 1;
		}
	} else {
		const need = planetCount - count;
		const removable = [];
		for (let i = 0; i < cap; i++) {
			if (!planetMask[i]) continue;
			if (isProtectedPlanet(i)) continue;
			removable.push(i);
		}
		if (removable.length < need) return false;
		for (let k = 0; k < need; k++) {
			const j = k + Math.floor(Math.random() * (removable.length - k));
			const swap = removable[k];
			removable[k] = removable[j];
			removable[j] = swap;
			const pick = removable[k];
			planetMask[pick] = 0;
			clearPlanetPads(pick);
		}
	}
	planetCount = count;
	game.planetUniverse = count;
	if (preferredPlanet === undefined) saveSetting('universe', count);
	else refreshPresetUi();
	cancelHelperForChange('planet count');
	applyPlanetUniverse();
	commsInvalidate();
	return true;
}

/* planets in play that no actor calls home — a new player needs one */
function freePlanetCount() {
	const galaxy = game.galaxy;
	const cap = planetUniverseCap();
	let free = 0;
	for (let i = 0; i < cap; i++) {
		if (!planetMask[i]) continue;
		let used = false;
		if (galaxy) {
			for (let a = 0; a < galaxy.actors.length; a++) {
				if (galaxy.actors[a].hq === i) { used = true; break; }
			}
		}
		if (!used) free += 1;
	}
	return free;
}
/* Rebuild strengths from the world seed without consuming the trade random stream. */
function attachWorld() {
	syncPeriodicSims();
	const capacity = tradeSim.planetCount || PLANETS;
	cargoSim.setPlanets(
		capacity,
		tradeSim.planetX, tradeSim.planetY, tradeSim.planetR,
		tradeSim.orbitRX, tradeSim.orbitRY,
		tradeSim.orbitTiltCos, tradeSim.orbitTiltSin, tradeSim.reportScale2
	);
	bot.attachWorld(tradeSim);
	for (let p = 0; p < PLANETS; p++) {
		if (p >= capacity) {
			planetBaseStrength[p] = 0;
			portPlanetStrength[p] = 0;
			continue;
		}
		/* empty heavy worlds draw from the band's own salt; founded colonies
		 * keep the well they were colonized under (career runs only — other
		 * rules carry no empty flags and read the plain law) */
		planetBaseStrength[p] = careerRule() && game.market.heavy[p] === 1
			? PlanetGravity.emptyGravity(tradeSim.seed, p)
			: GravityGame.planetGravity(tradeSim.seed, p);
		portPlanetStrength[p] = planetBaseStrength[p];
	}
	syncPlanetStrengths();
	cancelAim();
	hoverBody = -1;
	hoverPlanet = -1;
	refreshHoverLabel();
	setSelected(-1);
	applyMode();
	if (routeRule()) bot.useField(cargoSim, mode);
	helperAttachWorld();
	helperUpdateUi();
	applyExperiment();
	applyTradeLaw();
}

function syncModeRadios() {
	const current = game.on ? game.rule : PLAY_LAB;
	for (let i = 0; i < modeEls.length; i++) {
		const el = modeEls[i][1];
		if (el) el.checked = modeEls[i][0] === current;
	}
	syncStartRadios();
}

function syncBotRadios() {
	if (botOffEl) botOffEl.checked = game.bot === BOT_OFF;
	if (botEasyEl) botEasyEl.checked = game.bot === BOT_EASY;
	if (botNormalEl) botNormalEl.checked = game.bot === BOT_NORMAL;
	if (botHardEl) botHardEl.checked = game.bot === BOT_HARD;
}

/* 0.7.47 WS5: the start-mode row is career-only and mirrors `game.startMode`.
 * A change mid-run restarts the career, because the spawn, grants and HQ
 * seating are all defined by the mode. */
function syncStartRadios() {
	const career = careerRule();
	if (startRowEl) startRowEl.hidden = !career;
	for (let i = 0; i < startEls.length; i++) {
		const el = startEls[i][1];
		if (el) el.checked = startEls[i][0] === game.startMode;
	}
}

function setStartMode(mode) {
	if (!GravityGame.START_MODES[mode] || game.startMode === mode) return;
	cancelCareerPlanning();
	game.startMode = mode;
	saveSetting('startMode', game.startMode);
	syncStartRadios();
	if (game.on && careerRule()) {
		startGame(game.seed, game.fixedRate, game.rule, game.bot, game.player, game.cheat);
	} else {
		syncSeedUrl();
	}
	refreshPresetUi();
}

/* every row is a player: the bot box always flips that player between the
 * keyboard and the bot, a click always selects it for the page to watch, and
 * the hatch marks each human whose pause still holds the shared clock */
function syncScoreControls() {
	const active = activeSlotIndex();
	const watchingCareer = replay.on && replay.career;
	const pausable = pauseAllowed() || watchingCareer;
	for (let s = 0; s < scoreRowEls.length; s++) {
		const row = scoreRowEls[s];
		const box = scoreBotEls[s];
		const isBot = slotTypes[s] === PLAYER_BOT;
		const isUser = !isBot;
		const isActive = active === s;
		const isPaused = pausable && isUser && slotPaused[s];
		if (box) {
			box.checked = isBot;
			box.disabled = replay.on || careerActionReplay.active;
		}
		if (!row) continue;
		if (s > 0) row.hidden = s - 1 >= bot.count;
		row.classList.toggle('locked', replay.on && !watchingCareer);
		row.classList.toggle('isUser', isUser);
		row.classList.toggle('isActive', isActive);
		row.classList.toggle('isPaused', isPaused);
		/* a row stays in the tab order whenever a click on it would select */
		row.tabIndex = replay.on && !watchingCareer ? -1 : 0;
		row.title = watchingCareer ? 'View ' + slotName(s) + ' in the career replay' : (isBot
			? slotName(s) + ' · bot controlled (uncheck bot to play it by hand)'
			: isActive
			? slotName(s) + ' · you fly this player'
			: 'Click to view and fly ' + slotName(s)) +
			(isPaused ? ' · paused, holds the clock' : '');
	}
}

function randomSeed() {
	return 1 + Math.floor(Math.random() * SEED_RANGE);
}

/* A fresh page gets a new world unless the address pins one. Replay hashes
 * keep their recorded seed, a saved map brings its own, and an ordinary query
 * seed wins over a stale mode. */
function startupSeed() {
	if (GravityGame.isGameLink(location.hash)) {
		const link = GravityGame.decodeLink(location.hash);
		if (link) return link.seed;
	}
	const params = new URLSearchParams(location.search);
	const record = savedMapParam(params.get('map'));
	if (record) return record.seed;
	const value = params.get('seed');
	if (value !== null) {
		const seed = Number(value);
		if (Number.isInteger(seed) && seed >= 1 && seed <= 0xffffffff) return seed;
	}
	return liteMode ? liteBootSeed(params) : randomSeed();
}

/* the universe a url should carry: the run's live subset, or the scoreboard
 * number a run that is about to start will keep */
function universeParam() {
	if (game.on) return planetCount;
	return game.planetUniverse > 0 ? game.planetUniverse : planetUniverseDefault(PLAY_LAB);
}

/* Keep the address shareable without navigating or overwriting a replay hash.
 * Built by gui_settings.js buildShareUrl so the live bar and ⧉ copy match. */
function syncSeedUrl(keepReplay = false) {
	if (loadingUrl || careerPlanning) return;
	replaceBrowserUrl(buildShareUrl(keepReplay, false));
}
