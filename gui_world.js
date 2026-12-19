/*
 * Planet universe and world attach: universe size and per-planet strengths, protected planets and pads, attaching the sim to the trade world, the mode/bot/score radios, seed url, play mode and player count.
 *
 * Part of the gui family (0.5 plan): a flat global script, no IIFE, no build,
 * file:// friendly. Loaded by index.html; nothing here is exported per file.
 */

'use strict';

function planetUniverseCap() {
	if (endlessMode) return PLANETS;
	if (maxDistMode) return MAXDIST_PLANETS;
	return periodicMode ? PLANETS : PLANET_UNIVERSE_MAX;
}

function planetUniverseDefault(rule) {
	if (maxDistMode) return MAXDIST_PLANETS;
	if (periodicMode) {
		if (rule === RULE_CAREER_ADV) return root.ExplorerRoster.BODY_COUNT;
		return rule === RULE_CAREER
			? OrbitWorld.PERIODIC_CAREER_PLANETS
			: OrbitWorld.PERIODIC_DEFAULT_PLANETS;
	}
	return GravityGame.ruleIsCareer(rule) ? PLANET_CAREER_DEFAULT : PLANET_DEFAULT;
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

/* a uniform draw over the run's in-play planets (0.8.21 §4: over the revealed
 * ones while fog is on, so a helper scan never targets a hidden body) */
function randomActivePlanet() {
	const cap = planetUniverseCap();
	let total = 0;
	for (let i = 0; i < cap; i++) {
		if (!planetMask[i] || fogHidden(i)) continue;
		total++;
	}
	if (total <= 0) return -1;
	let pick = Math.floor(Math.random() * total);
	for (let i = 0; i < cap; i++) {
		if (!planetMask[i] || fogHidden(i)) continue;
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
	/* a regenerated universe starts from full fog: the cleared-mask belongs
	 * to the world it was cut for (0.8.22 follow-up) */
	if (typeof fogMaskReset === 'function') fogMaskReset();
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
	game.endless = endlessMode;
	tradeSim.setPeriodic(periodicMode);
	tradeSim.setWorldSize(w, h, maxDistMode ? MAXDIST_PLANETS : undefined);
	cargoSim.setWorldSize(w, h);
	cargoSim.setPeriodic(periodicMode);
	helperProbe.setWorldSize(w, h);
	helperProbe.setPeriodic(periodicMode, cargoSim);
	bot.setWorldSize(w, h);
	bot.setPeriodic(periodicMode, cargoSim);
	cargoSim.setEndless(endlessMode, tradeSim.seed);
	helperProbe.setEndless(endlessMode, tradeSim.seed);
	bot.setEndless(endlessMode, tradeSim.seed);
	const career = game.career;
	if (career && career.fleet) {
		for (let i = 0; i < career.fleet.length; i++) {
			if (career.fleet[i] && career.fleet[i].sim) {
				career.fleet[i].sim.setWorldSize(w, h);
				career.fleet[i].sim.setPeriodic(periodicMode, cargoSim);
				career.fleet[i].sim.setEndless(endlessMode, tradeSim.seed);
			}
		}
	}
	syncPrecalcSims();
	const cameraMode = endlessMode ? 'endless'
		: (periodicMode && !maxDistMode ? 'fft' : 'fixed');
	if (scene.setCameraMode) scene.setCameraMode(cameraMode);
	/* the camera frames the live world size, so a dimension change (the long
	 * strip ↔ the ordinary world) reframes even when the topology did not */
	if ((topologyChanged || sizeChanged) && scene.syncTopology) scene.syncTopology();
	if (topologyChanged || sizeChanged) resizeOverlay();
	if (fieldRenderer) fieldRenderer.invalidate();
	if (topologyChanged || sizeChanged) {
		/* a new topology/world is a run-level change: re-fit the range */
		if (typeof GravityField !== 'undefined' && GravityField.markToneFit) GravityField.markToneFit();
	}
	syncTopologyUi();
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

function topologyMode() {
	return endlessMode ? 'endless' : (periodicMode ? 'fft' : 'normal');
}

function syncTopologyUi() {
	const t = topologyMode();
	if (topologyNormalEl) topologyNormalEl.checked = t === 'normal';
	if (topologyFftEl) topologyFftEl.checked = t === 'fft';
	if (topologyEndlessEl) topologyEndlessEl.checked = t === 'endless';
}

function onTopologyChange() {
	if (careerInputLocked() || replay.on) {
		syncTopologyUi();
		return;
	}
	const want = topologyEndlessEl && topologyEndlessEl.checked ? 'endless'
		: (topologyFftEl && topologyFftEl.checked ? 'fft' : 'normal');
	if (want === topologyMode()) return;
	if (setTopologyMode(want, true)) {
		saveSetting('periodic', periodicMode);
		saveSetting('endless', endlessMode);
		if (want !== 'normal') saveSetting('universe', 0);
	}
}

function setTopologyMode(next, rebuild = true) {
	const want = next === 'endless' ? 'endless' : (next === 'fft' || next === true ? 'fft' : 'normal');
	if (want === 'fft' && routeRule()) {
		syncTopologyUi();
		linkNote = 'route length unavailable with periodic FFT';
		refreshGameUi();
		return false;
	}
	if (want === 'endless' && routeRule()) {
		syncTopologyUi();
		linkNote = 'route length unavailable with endless map (no exit boundary)';
		refreshGameUi();
		return false;
	}
	if (want === 'endless' && maxDistRule()) {
		syncTopologyUi();
		linkNote = 'endless map unavailable in max-distance trials (fixed strip map)';
		refreshGameUi();
		return false;
	}
	if (want === 'endless' && careerRule() && !game.freeFly) {
		syncTopologyUi();
		linkNote = 'endless map is available in free-fly practice only';
		refreshGameUi();
		return false;
	}
	const wantPeriodic = want === 'fft';
	const wantEndless = want === 'endless';
	/* Stock practice gets the balanced opening. A tuned lab keeps its knobs. */
	if (rebuild && wantEndless && !endlessMode && practiceRun() && stockPracticeSky()) {
		return applyPreset('endless-explorer');
	}
	if (rebuild && want === 'normal' && endlessMode && practiceRun()) {
		const preset = activePresetId();
		if (preset === 'endless-explorer' || preset === 'endless-hard') return applyPreset('career-freefly');
	}
	if (wantPeriodic === periodicMode && wantEndless === endlessMode) {
		syncTopologyUi();
		refreshExperimentUi();
		refreshViewUi();
		return true;
	}
	cancelHelperForChange(wantEndless ? 'endless map' : (wantPeriodic ? 'periodic torus' : 'map topology'));
	cancelCareerPlanning();
	clearMapField();
	periodicMode = wantPeriodic;
	endlessMode = wantEndless;
	if (periodicMode || endlessMode) {
		precalcMode = false;
		if (rebuild) saveSetting('precalc', false);
	}
	if (endlessMode && game.freeFly) {
		practicePrecalc = false;
		saveSetting('ffPrecalc', false);
	}
	syncPeriodicSims();
	syncTopologyUi();
	if (!rebuild) {
		refreshExperimentUi();
		return true;
	}
	game.planetUniverse = 0;
	if (game.on) {
		startGame(game.seed, game.fixedRate, game.rule, game.bot,
			practiceRun() ? (wantEndless ? PLAYER_BOT : PLAYER_USER) : game.player, game.cheat);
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

function syncPrecalcUi() {
	const blocked = periodicMode || endlessMode || maxDistMode || maxDistRule();
	if (expPrecalcEl) expPrecalcEl.checked = precalcMode && !blocked;
	if (!expGpuEl) return;
	const gpu = GravityGPU.probe();
	expGpuEl.checked = gpuEngineMode;
	expGpuEl.disabled = !gpu.available;
	if (expGpuLabelEl) {
		expGpuLabelEl.title = gpu.available
			? 'experimental · use the optional WebGL2 engine for classic precalculated grids, periodic FFT solves, field/potential/magnitude view passes and the weather overlay. Grid builds apply to precalc field or periodic FFT (&gpu=1); restarts the run.'
			: 'experimental · GPU grid builder unavailable: ' + gpu.reason + '. GPU runs fall back to CPU.';
	}
	if (gpuEngineMode && (precalcMode || periodicMode) && !gpu.available && game.on) {
		linkNote = 'GPU grid unavailable; this run is building on CPU (' + gpu.reason + ')';
	}
}

function syncPrecalcSims(override) {
	const want = (override === undefined ? effectivePrecalc() : Boolean(override)) &&
		!periodicMode && !endlessMode && !maxDistMode && !maxDistRule();
	/* the builder serves the classic precalc law *and* the periodic FFT solve
	 * (0.8.11 step 4); endless and max-distance runs never request GPU */
	const builder = gpuEngineMode && !endlessMode && !maxDistMode && !maxDistRule() &&
		(precalcMode || periodicMode) ? 'gpu' : 'cpu';
	const changed = cargoSim.precalc !== want || cargoSim.precalcBuilder !== builder;
	cargoSim.setPrecalc(want, null, builder);
	helperProbe.setPrecalc(want, cargoSim, builder);
	bot.setPrecalc(want, cargoSim, builder);
	const career = game.career;
	if (career && career.fleet) {
		for (let i = 0; i < career.fleet.length; i++) {
			if (career.fleet[i] && career.fleet[i].sim) {
				career.fleet[i].sim.setPrecalc(want, cargoSim, builder);
			}
		}
	}
	if (typeof fogViewSim !== 'undefined' && fogViewSim) fogViewSim.setPrecalc(want, null, builder);
	if (fieldRenderer && fieldRenderer.setGpuEngine) fieldRenderer.setGpuEngine(gpuEngineMode);
	syncPrecalcUi();
	if (changed && fieldRenderer) fieldRenderer.invalidate();
	return want;
}

function setPrecalcMode(next, rebuild = true) {
	const want = Boolean(next);
	if (want && (periodicMode || endlessMode || maxDistRule())) {
		syncPrecalcUi();
		linkNote = endlessMode ? 'precalc field unavailable with endless map'
			: maxDistRule() ? 'precalc field unavailable in max-distance trials'
				: 'precalc field unavailable with periodic FFT';
		refreshGameUi();
		return false;
	}
	const changed = want !== precalcMode;
	precalcMode = want;
	if (!changed) {
		syncPrecalcSims();
		return true;
	}
	cancelHelperForChange('precalc field');
	cancelCareerPlanning();
	syncPrecalcSims();
	if (!rebuild) {
		refreshPresetUi();
		return true;
	}
	if (game.on) {
		startGame(game.seed, game.fixedRate, game.rule, game.bot, game.player, game.cheat);
	}
	refreshGameUi();
	syncSeedUrl();
	refreshPresetUi();
	dirty = true;
	hudAt = -Infinity;
	return true;
}

function onPrecalcToggleChange() {
	if (careerInputLocked() || replay.on) {
		syncPrecalcUi();
		return;
	}
	const want = Boolean(expPrecalcEl && expPrecalcEl.checked);
	if (setPrecalcMode(want, true)) saveSetting('precalc', precalcMode);
}

function setGpuEngineMode(next, rebuild = true) {
	const want = Boolean(next);
	const changed = gpuEngineMode !== want;
	gpuEngineMode = want;
	if (!want && linkNote.startsWith('GPU grid unavailable')) linkNote = '';
	syncPrecalcUi();
	if (!changed) return true;
	cancelHelperForChange('GPU grid builder');
	cancelCareerPlanning();
	syncPrecalcSims();
	if (typeof weatherCache !== 'undefined') {
		weatherCache.ready = false;
		weatherCache.startedAt = -Infinity;
	}
	if (typeof refreshViewUi === 'function') refreshViewUi();
	if (typeof refreshExperimentUi === 'function') refreshExperimentUi();
	if (rebuild && game.on) {
		startGame(game.seed, game.fixedRate, game.rule, game.bot, game.player, game.cheat);
	}
	if (rebuild) {
		refreshGameUi();
		refreshMapsUi();
		syncSeedUrl();
		refreshPresetUi();
		dirty = true;
		hudAt = -Infinity;
	}
	return true;
}

function onGpuToggleChange() {
	if (careerInputLocked() || replay.on) {
		syncPrecalcUi();
		return;
	}
	const want = Boolean(expGpuEl && expGpuEl.checked);
	if (setGpuEngineMode(want, true)) saveSetting('gpu', gpuEngineMode);
}

function setPeriodicMode(next, rebuild = true) {
	return setTopologyMode(next ? 'fft' : 'normal', rebuild);
}

/* Background traffic is presentation only; the economy always flies straight
 * port–port rendezvous. bent/flock bend the drawing, never the schedule. */
const TRADE_VIEWS = ['off', 'lines', 'bent', 'flock'];
const TRADE_VIEW_IDS = {
	off: 'tradeViewOff',
	lines: 'tradeViewLines',
	bent: 'tradeViewBent',
	flock: 'tradeViewFlock'
};
let tradeView = readSetting('tradeView');

function syncTradeViewRadios() {
	for (const view of TRADE_VIEWS) {
		const el = $(TRADE_VIEW_IDS[view]);
		if (el) el.checked = view === tradeView;
	}
}

function applyTradeView() {
	scene.setTraffic(tradeView);
	syncTradeViewRadios();
}

function setTradeView(next) {
	if (!TRADE_VIEWS.includes(next) || next === tradeView) return;
	tradeView = next;
	saveSetting('tradeView', next);
	applyTradeView();
}

function onAuctionToggleChange() {
	if (careerInputLocked() || replay.on) {
		if (expAuctionEl) expAuctionEl.checked = Boolean(game.auction);
		return;
	}
	const want = Boolean(expAuctionEl && expAuctionEl.checked);
	if (want === Boolean(game.auction)) return;
	game.auction = want;
	const currentMode = game.on ? game.rule : selectedHelpRule();
	saveSetting(currentMode === RULE_CAREER_ADV ? 'auctionAdv' : 'auction', want);
	if (game.on && careerRule()) {
		cancelCareerPlanning();
		startGame(game.seed, game.fixedRate, game.rule, game.bot, game.player, game.cheat);
	} else {
		syncSeedUrl();
	}
	refreshPresetUi();
}

/* 0.8.21 §5: the gas-atmosphere toggle changes physics, so it restarts the
 * live career run (like the auction toggle) — a mid-flight change would make
 * prediction traces disagree with the flight that produced them. */
function onAtmosToggleChange() {
	if (careerInputLocked() || replay.on) {
		if (expAtmosEl) expAtmosEl.checked = Boolean(game.atmos);
		return;
	}
	const want = Boolean(expAtmosEl && expAtmosEl.checked);
	if (want === Boolean(game.atmos)) return;
	game.atmos = want;
	GravityGame.setAtmosphereRule(want);
	const currentMode = game.on ? game.rule : selectedHelpRule();
	saveSetting(currentMode === RULE_CAREER_ADV ? 'atmosAdv' : 'atmos', want);
	if (game.on && careerRule()) {
		cancelCareerPlanning();
		startGame(game.seed, game.fixedRate, game.rule, game.bot, game.player, game.cheat);
	} else {
		syncSeedUrl();
	}
	refreshPresetUi();
}

/* 0.8.21 §7: the OBS-dt toggle changes the income law, so it restarts the run
 * like the atmosphere toggle — a mid-flight switch would re-price the very
 * flight that produced its income. */
function onObsDtToggleChange() {
	if (careerInputLocked() || replay.on) {
		if (expObsDtEl) expObsDtEl.checked = Boolean(game.obsDt);
		return;
	}
	const want = Boolean(expObsDtEl && expObsDtEl.checked);
	if (want === Boolean(game.obsDt)) return;
	game.obsDt = want;
	GravityGame.setObsDtRule(want);
	const currentMode = game.on ? game.rule : selectedHelpRule();
	saveSetting(currentMode === RULE_CAREER_ADV ? 'obsDtAdv' : 'obsDt', want);
	if (game.on && careerRule()) {
		cancelCareerPlanning();
		startGame(game.seed, game.fixedRate, game.rule, game.bot, game.player, game.cheat);
	} else {
		syncSeedUrl();
	}
	refreshPresetUi();
}

/* 0.8.21 §4: the fog of war toggle is a live view-layer switch — no restart.
 * Turning it on seeds the reveal state from the current position at once;
 * turning it off lifts every mask and restores the true prediction field. */
function onFogToggleChange() {
	if (careerInputLocked() || replay.on) {
		if (expFogEl) expFogEl.checked = Boolean(game.fog);
		return;
	}
	const want = Boolean(expFogEl && expFogEl.checked);
	if (want === Boolean(game.fog)) return;
	game.fog = want;
	const currentMode = game.on ? game.rule : selectedHelpRule();
	saveSetting(currentMode === RULE_CAREER_ADV ? 'fogAdv' : 'fog', want);
	if (game.on && careerRule()) updateExplorerReveals();
	syncFogView(true);
	syncFogPrediction();
	syncSeedUrl();
	refreshPresetUi();
}

function onExplorerRosterChange() {
	if (careerInputLocked() || replay.on) {
		if (expExplorerEl) expExplorerEl.checked = game.explorerRoster;
		return;
	}
	const want = Boolean(expExplorerEl && expExplorerEl.checked);
	if (want === game.explorerRoster) return;
	game.explorerRoster = want;
	saveSetting('explorerRoster', want);
	if (game.on && game.rule === RULE_CAREER) {
		cancelCareerPlanning();
		startGame(game.seed, game.fixedRate, game.rule, game.bot, game.player, game.cheat);
	} else {
		syncSeedUrl();
	}
	refreshPresetUi();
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
	if (scene.setStarMask) scene.setStarMask(careerRule() ? game.market.star : null);
	if (bot.setPlanetMask) bot.setPlanetMask(planetMask, planetCount);
	pushWorldAtmosphere();
	syncPlanetStrengths();
	applyMode();
	refreshPlanetUniverseUi();
}

/* gas atmospheres (0.8.21 §5): hand the derived disc sets to every sim and to
 * the drawn sky. The practice's all-atmospheres box widens `atmosR` to every
 * in-play world and keeps the fuel-gas subset in `gasR` (null = the two agree),
 * so one push keeps the brake, the scoop, the bot probes and the paint in step
 * — after a universe change and after a practice geometry knob (0.8.24). */
function pushWorldAtmosphere() {
	const atmosR = worldAtmosphereRadii();
	const gasR = worldGasRadii();
	cargoSim.setAtmosphere(atmosR);
	cargoSim.setGas(gasR);
	helperProbe.setAtmosphere(atmosR);
	helperProbe.setGas(gasR);
	if (bot.setAtmosphere) bot.setAtmosphere(atmosR, gasR);
	if (scene.setAtmosR) scene.setAtmosR(atmosR);
	if (scene.setGasR) scene.setGasR(gasR);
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
/* Rebuild strengths from the world seed without consuming the trade random stream.
 * `extraChunks` pins additional absolute chunk coords into the window (the
 * sliding residency keeps a home chunk loaded however far the ship roams);
 * they are appended after the window in sorted order, so the roster order —
 * and therefore every planet's index within one build — stays a pure function
 * of (seed, center, radius, extras). Planets come from the cached typed root
 * (fastChunkPlanets) so a seam crossing rebuilds in well under a millisecond. */
function buildEndlessPlanets(seed, centerChunkX, centerChunkY, radius, extraChunks) {
	const EW = (typeof EndlessWorld !== 'undefined') ? EndlessWorld : null;
	if (!EW) return { xs: [], ys: [], rs: [], strengths: [], masses: [], ids: [], count: 0 };
	const xs = [], ys = [], rs = [], strengths = [], masses = [], ids = [];
	const seen = new Set();
	const pushChunk = (chunkX, chunkY) => {
		const key = chunkX + ',' + chunkY;
		if (seen.has(key)) return;
		seen.add(key);
		const planets = EW.fastChunkPlanets
			? EW.fastChunkPlanets(seed, chunkX, chunkY)
			: EW.chunk(seed, chunkX, chunkY).planets;
		/* the chunk's absolute origin places the planet in the world; the
		 * planet's own localX/localY are chunk-local either way */
		const baseX = chunkX * EW.CHUNK_SIZE;
		const baseY = chunkY * EW.CHUNK_SIZE;
		for (let i = 0; i < planets.length; i++) {
			const p = planets[i];
			xs.push(baseX + p.localX);
			ys.push(baseY + p.localY);
			const mass = p.mass;
			rs.push(Math.max(10, Math.min(46, 8 + Math.sqrt(mass) * 2.4)));
			/* the same lift the LOD field uses, so a visible planet's pull
			 * matches the field drawn/queried at its position */
			strengths.push(mass * EW.MASS_TO_STRENGTH * GravitySim.ENDLESS_GRAVITY_SCALE);
			masses.push(mass);
			ids.push(p.id);
		}
	};
	for (let dy = -radius; dy <= radius; dy++) {
		for (let dx = -radius; dx <= radius; dx++) {
			pushChunk(centerChunkX + dx, centerChunkY + dy);
		}
	}
	if (extraChunks && extraChunks.length) {
		const extras = extraChunks.slice().sort((a, b) =>
			(a[0] - b[0]) || (a[1] - b[1]));
		for (let i = 0; i < extras.length; i++) pushChunk(extras[i][0], extras[i][1]);
	}
	return { xs: xs, ys: ys, rs: rs, strengths: strengths, masses: masses,
		ids: ids, count: xs.length };
}

/* 0.8.25 sliding residency: the loaded window follows the live ship across
 * chunk seams. The center is a pure chunk address; the roster ids live beside
 * it so every index-keyed identity can be remapped when the window moves. */
let endlessPlanetIds = [];
const endlessGasKeys = new Uint32Array(PLANETS);

/* the id a seeded per-planet fact hashes with: it must survive a slot move */
function endlessPlanetKey(i) {
	let key = 0;
	const id = endlessPlanetIds[i];
	for (let j = 0; j < id.length; j++) key = Math.imul(key, 31) + id.charCodeAt(j);
	endlessGasKeys[i] = key;
	return key;
}

/* A moving window cannot rank its heaviest N: the same world would change
 * fuel type on a seam. Six slider ticks cover a seeded 0…20% share. */
function deriveEndlessGas() {
	const world = tradeSim.world;
	game.market.gas.fill(0);
	for (let i = 0; i < endlessPlanetIds.length; i++) {
		const gas = OrbitWorld.hash01(tradeSim.seed, endlessPlanetKey(i), ExplorerRoster.GAS_SALT) <
			practiceGasWorlds / 30;
		game.market.gas[i] = gas ? 1 : 0;
		world.planetKind[i] = OrbitWorld.KIND_NORMAL;
		world.planetType[i] = gas ? OrbitWorld.TYPE_GAS : OrbitWorld.TYPE_ROCK;
	}
	game.market.stamp++;
}

let endlessCenterChunkX = 0;
let endlessCenterChunkY = 0;

/* ── the wild-world slice, keyed by the planet and not by its slot ──
 * A career derives its uninhabited worlds once, over a fixed roster, so the
 * market's `empty`/`heavy` arrays are index-keyed facts. An endless window
 * moves those indices under them: the same slot names another planet after a
 * seam, and a flag read by index would wander to a neighbour. So the endless
 * slice is a hash of the stable planet id (like `deriveEndlessGas`), and the
 * arrays are re-derived from it whenever the window moves. */
const ENDLESS_EMPTY_SHARE = 0.2;
const ENDLESS_WILD_SALT = 0x5a17;
/* Keep the full zoomed-out camera view resident, including its trailing
 * dead-zone: two chunks could leave the retrograde edge of the canvas empty. */
const ENDLESS_VIEW_CHUNK_RADIUS = 3;
const ENDLESS_LIGHT_SALT = 0x1e17;

/* the home is the one world that is never wild (a ship always comes back to
 * it), and it is named by stable id because its index is what a crossing moves */
function endlessHomePlanet(i) {
	const hq = game.career.hq;
	return Number.isInteger(hq) && hq >= 0 && i === hq;
}

function deriveEndlessWild() {
	const market = game.market;
	market.empty.fill(0);
	market.heavy.fill(0);
	market.nonTrade.fill(0);
	for (let i = 0; i < endlessPlanetIds.length; i++) {
		const wild = !endlessHomePlanet(i) &&
			OrbitWorld.hash01(tradeSim.seed, endlessPlanetKey(i), ENDLESS_WILD_SALT) < ENDLESS_EMPTY_SHARE;
		if (!wild) continue;
		market.empty[i] = 1;
		market.heavy[i] = 1;
		market.nonTrade[i] = 1;
	}
	market.stamp += 1;
	return market;
}

function resetEndlessResidency() {
	endlessPlanetIds = [];
	endlessCenterChunkX = 0;
	endlessCenterChunkY = 0;
	if (typeof EndlessWorld !== 'undefined') EndlessWorld.clearDeltas();
}

/* The delta store is the one source of truth for mutable per-planet state.
 * A slide captures the index-keyed flags before the roster changes; the new
 * roster re-applies them by stable id, so a planet that left the window and
 * came back keeps its visits, reveals and economy deltas. */
function endlessLiveSims() {
	const sims = [cargoSim, helperProbe];
	if (typeof fogViewSim !== 'undefined') sims.push(fogViewSim);
	if (typeof bot !== 'undefined' && bot.rivals) {
		for (let i = 0; i < bot.count; i++) sims.push(bot.rivals[i].sim);
	}
	return sims;
}

function captureEndlessDeltas(ids) {
	const EW = (typeof EndlessWorld !== 'undefined') ? EndlessWorld : null;
	if (!EW || !EW.setPlanetDelta) return;
	const career = game.career;
	const practice = typeof practiceFogKnown !== 'undefined' ? practiceFogKnown : null;
	const sims = endlessLiveSims();
	for (let i = 0; i < ids.length; i++) {
		const id = ids[i];
		const old = EW.planetDelta(id) || {};
		const patch = {};
		for (const key of Object.keys(old)) {
			if (key !== 'visited' && key !== 'revealed' && key !== 'practiceRevealed') patch[key] = old[key];
		}
		for (let s = 0; s < sims.length; s++) {
			if (sims[s] && sims[s].visited && sims[s].visited[i]) patch.visited = true;
		}
		if (career && career.revealed && career.revealed[i]) patch.revealed = true;
		if (practice && practice[i]) patch.practiceRevealed = true;
		EW.setPlanetDelta(id, patch);
	}
}

function applyEndlessDeltas() {
	const EW = (typeof EndlessWorld !== 'undefined') ? EndlessWorld : null;
	if (!EW || !EW.planetDelta) return;
	const sims = endlessLiveSims();
	const career = game.career;
	const practice = typeof practiceFogKnown !== 'undefined' ? practiceFogKnown : null;
	for (let s = 0; s < sims.length; s++) {
		if (sims[s] && sims[s].visited) {
			sims[s].visited.fill(0);
			sims[s].visitedCount = 0;
		}
	}
	if (career && career.revealed) career.revealed.fill(0);
	if (practice) practice.fill(0);
	for (let i = 0; i < endlessPlanetIds.length; i++) {
		const delta = EW.planetDelta(endlessPlanetIds[i]);
		if (!delta) continue;
		if (delta.visited) {
			for (let s = 0; s < sims.length; s++) {
				const sim = sims[s];
				if (sim && sim.visited && i < sim.visited.length) {
					sim.visited[i] = 1;
					sim.visitedCount++;
				}
			}
		}
		if (delta.revealed && career && career.revealed && i < career.revealed.length) {
			career.revealed[i] = 1;
		}
		if (delta.practiceRevealed && practice && i < practice.length) practice[i] = 1;
	}
}

function applyEndlessWorld(centerChunkX, centerChunkY, homeId) {
	if (!endlessMode) return;
	const seed = (tradeSim.seed >>> 0);
	const EW = (typeof EndlessWorld !== 'undefined') ? EndlessWorld : null;
	let cx = Number.isInteger(centerChunkX) ? centerChunkX : 0;
	let cy = Number.isInteger(centerChunkY) ? centerChunkY : 0;
	/* no explicit center: follow the live ship so an attach/reload keeps the
	 * roster around the player instead of snapping to the origin */
	if (!Number.isInteger(centerChunkX) && EW && typeof cargoSim !== 'undefined'
			&& cargoSim && cargoSim.cargo
			&& Number.isFinite(cargoSim.cargo.x) && Number.isFinite(cargoSim.cargo.y)) {
		cx = Math.floor(cargoSim.cargo.x / EW.CHUNK_SIZE);
		cy = Math.floor(cargoSim.cargo.y / EW.CHUNK_SIZE);
	}
	/* pin the home chunk: career.hq (and the pad fitted on it) must survive
	 * however far the ship flies — practiceHomeReturn lands on it by index.
	 * A restore passes the saved stable id: the fresh run's hq index is not
	 * the saved home yet, and the pinned chunk decides the roster order. */
	const extras = [];
	const career = game.career;
	const pinnedId = typeof homeId === 'string' ? homeId
		: (career && Number.isInteger(career.hq) && career.hq >= 0
			? endlessPlanetIds[career.hq] : null);
	const pinnedChunk = EW && pinnedId ? EW.planetChunk(pinnedId) : null;
	if (pinnedChunk) {
		extras.push(pinnedChunk);
	} else if (endlessPlanetIds.length && EW && career && Number.isInteger(career.hq) && career.hq >= 0 &&
			career.hq < tradeSim.planetCount &&
			career.hq < tradeSim.planetX.length &&
			Number.isFinite(tradeSim.planetX[career.hq])) {
		extras.push([
			Math.floor(tradeSim.planetX[career.hq] / EW.CHUNK_SIZE),
			Math.floor(tradeSim.planetY[career.hq] / EW.CHUNK_SIZE)]);
	}
	let radius = ENDLESS_VIEW_CHUNK_RADIUS;
	let b = buildEndlessPlanets(seed, cx, cy, radius, extras);
	while (b.count > PLANETS && radius > 0) {
		radius--;
		b = buildEndlessPlanets(seed, cx, cy, radius, extras);
	}
	const n = Math.min(b.count, tradeSim.planetX.length, PLANETS);
	endlessPlanetIds = b.ids.slice(0, n);
	endlessCenterChunkX = cx;
	endlessCenterChunkY = cy;
	tradeSim.planetCount = n;
	/* The renderer and trade limit read the world's count, not the sim's. */
	tradeSim.world.planetCount = n;
	/* Give low-mass worlds enough sky for a grazing refill in practice. */
	const orbitFloor = practiceRun() ? 120 : 46;
	for (let i = 0; i < n; i++) {
		tradeSim.planetX[i] = b.xs[i];
		tradeSim.planetY[i] = b.ys[i];
		tradeSim.planetR[i] = b.rs[i];
		const orbitR = orbitFloor + (166 - orbitFloor) * Math.min(1, b.masses[i] / 0.6);
		if (tradeSim.orbitRX) tradeSim.orbitRX[i] = orbitR;
		if (tradeSim.orbitRY) tradeSim.orbitRY[i] = orbitR;
		/* Keep the drawn orbit and simulation plane aligned. */
		if (tradeSim.orbitTilt) tradeSim.orbitTilt[i] = 0;
		if (tradeSim.orbitTiltCos) tradeSim.orbitTiltCos[i] = 1;
		if (tradeSim.orbitTiltSin) tradeSim.orbitTiltSin[i] = 0;
		planetBaseStrength[i] = b.strengths[i];
		portPlanetStrength[i] = b.strengths[i];
	}
	for (let i = n; i < tradeSim.planetX.length; i++) {
		tradeSim.planetX[i] = 0;
		tradeSim.planetY[i] = 0;
		tradeSim.planetR[i] = 0;
		if (tradeSim.orbitRX) tradeSim.orbitRX[i] = 0;
		if (tradeSim.orbitRY) tradeSim.orbitRY[i] = 0;
		if (tradeSim.orbitTilt) tradeSim.orbitTilt[i] = 0;
		if (tradeSim.orbitTiltCos) tradeSim.orbitTiltCos[i] = 1;
		if (tradeSim.orbitTiltSin) tradeSim.orbitTiltSin[i] = 0;
		if (i < planetBaseStrength.length) {
			planetBaseStrength[i] = 0;
			portPlanetStrength[i] = 0;
		}
	}
	planetMask.fill(0);
	for (let i = 0; i < n && i < planetMask.length; i++) planetMask[i] = 1;
	planetCount = n;
	game.planetUniverse = n;
	tradeSim.setPlanetMask(planetMask);
	/* the scene has its own mask reference as well as the trade/sim masks.
	 * Re-push it on every endless roster rebuild, not just on a bounded
	 * universe edit, or a slide can leave the renderer filtering an old run. */
	if (scene.setPlanetMask) scene.setPlanetMask(planetMask);
	if (tradeSim.setPlanetLimit) tradeSim.setPlanetLimit(n);
	GravityGame.setCareerUniverse(game.career, planetMask, n);
	GravityGame.applyMarketUniverse(game.market, planetMask, n);
	for (let i = 0; i < n; i++) {
		const key = endlessPlanetKey(i);
		tradeSim.world.planetLight[i] = 0.2 + 0.8 * OrbitWorld.hash01(seed, key, ENDLESS_LIGHT_SALT);
	}
	tradeSim.world.planetLight.fill(0, n);
	GravityGame.fillLight(game.career, tradeSim.world);
	if (game.galaxy && game.galaxy.actors) {
		for (let a = 0; a < game.galaxy.actors.length; a++) {
			const actor = game.galaxy.actors[a];
			GravityGame.setCareerUniverse(actor, planetMask, n);
			GravityGame.fillLight(actor, tradeSim.world);
		}
	}
	if (practiceRun()) {
		deriveEndlessWild();
		deriveEndlessGas();
		tradeSim.setEmptyMask(game.market.empty, game.market.heavy);
	} else {
		/* Outside practice retain the lab’s visual giant ranking. */
		const order = b.masses.slice(0, n).map((_, i) => i);
		order.sort((a, c) => b.masses[c] - b.masses[a]);
		for (let rank = 0; rank < n; rank++) {
			tradeSim.world.planetKind[order[rank]] = OrbitWorld.KIND_NORMAL;
			tradeSim.world.planetType[order[rank]] = rank < 6 ? OrbitWorld.TYPE_GAS
				: rank < 12 ? OrbitWorld.TYPE_ICE : OrbitWorld.TYPE_ROCK;
		}
	}
	if (game.galaxy) {
		GravityGame.seedEndlessNetwork(game.galaxy, endlessGasKeys, n);
		for (let a = 0; a < game.galaxy.actors.length; a++) {
			GravityGame.syncCareerNetwork(game.galaxy.actors[a]);
			GravityGame.clearReturnLandingVisits(game.galaxy.actors[a]);
		}
	} else {
		if (!game.career.commercialPads) game.career.commercialPads = Array(PLANETS).fill(null);
		for (let i = 0; i < PLANETS; i++) {
			game.career.commercialPads[i] = i < n
				? GravityGame.commercialPadRecordKey(seed, endlessGasKeys[i]) : null;
		}
		GravityGame.syncCareerNetwork(game.career);
	}
	GravityGame.clearReturnLandingVisits(game.career);
	game.market.debris = null;
	game.market.debrisStep = -1;
	cargoSim.setEndless(true, seed);
	cargoSim.setPlanets(n, tradeSim.planetX, tradeSim.planetY, tradeSim.planetR,
		tradeSim.orbitRX, tradeSim.orbitRY, tradeSim.orbitTiltCos, tradeSim.orbitTiltSin,
		tradeSim.reportScale2);
	cargoSim.setPlanetMask(planetMask);
	helperProbe.setEndless(true, seed);
	helperProbe.setPlanets(n, tradeSim.planetX, tradeSim.planetY, tradeSim.planetR,
		tradeSim.orbitRX, tradeSim.orbitRY, tradeSim.orbitTiltCos, tradeSim.orbitTiltSin,
		tradeSim.reportScale2);
	helperProbe.setPlanetMask(planetMask);
	pushWorldAtmosphere();
	syncPlanetStrengths();
	bot.attachWorld(tradeSim);
	bot.setEndless(true, seed);
	bot.setPlanetMask(planetMask, planetCount);
	applyMode();
	/* The roster moved, the world did not: an endless window has no frame to
	 * refit and its canvas keeps the size it had, so cross the seam without
	 * rebuilding the backdrop and the overlay (`syncTopology` and
	 * `resizeOverlay` clear the map canvas, and a seam crossing would blank one
	 * whole frame of every flight — a blink whose cadence follows the motion).
	 * Only the still paint is owed: the planet facts behind it changed. */
	if (scene.markStillDirty) scene.markStillDirty();
	/* Moon geometry follows the new roster. */
	if (scene.initMoons) scene.initMoons();
	if (fieldRenderer) fieldRenderer.invalidate();
}

/* ── 0.8.25 stable index-to-ID remapping ──
 * Every identity the page or a sim holds as a roster index is re-pointed
 * through the stable planet id when the window slides: the id survives any
 * unload/reload, so a landed ship, the selected body, the aim, the home and
 * the visit flags all follow their planet instead of drifting onto whatever
 * now occupies the old slot. An identity whose planet left the window clears
 * to -1 (the safe "none" every reader already handles) — except the home,
 * whose chunk is pinned into the window by applyEndlessWorld. */
function remapEndlessIdentities(oldIds) {
	captureEndlessDeltas(oldIds);
	const newIdx = new Map();
	for (let i = 0; i < endlessPlanetIds.length; i++) {
		newIdx.set(endlessPlanetIds[i], i);
	}
	const to = (index) => {
		if (!Number.isInteger(index) || index < 0) return index;
		if (index >= oldIds.length) return -1;
		const next = newIdx.get(oldIds[index]);
		return next === undefined ? -1 : next;
	};
	const remapSlots = (array, initial) => {
		if (!array || !array.length) return;
		const old = array.slice();
		array.fill(initial);
		for (let i = 0; i < oldIds.length && i < old.length; i++) {
			const j = newIdx.get(oldIds[i]);
			if (j !== undefined && j < array.length) array[j] = old[i];
		}
	};
	const market = game.market;
	const initStep = -GravityGame.initSteps();
	const defaults = [
		['lastVisitStep', initStep], ['reportStep', initStep], ['reportPrev', initStep],
		['visitPay', 0], ['quiet', 0], ['corruption', OrbitEcon.CORRUPTION_TRADITION],
		['corruptionFloor', OrbitEcon.CORRUPTION_TRADITION], ['bribeVisitStep', GravityGame.BRIBE_OPEN],
		['rebel', 0], ['seized', 0], ['rebelSinceStep', 0], ['patients', 0],
		['rebelCooldownStep', 0], ['lastCheckEpoch', -1], ['jammer', 0],
		['jammerEpoch', -1], ['rebelPads', null]
	];
	for (let i = 0; i < defaults.length; i++) remapSlots(market[defaults[i][0]], defaults[i][1]);
	market.stamp++;
	const remapLedger = (ledger) => {
		if (!ledger) return;
		ledger.lastPlanet = to(ledger.lastPlanet);
		remapSlots(ledger.inside, 0);
		remapSlots(ledger.fresh, 0);
		remapSlots(ledger.entered, 0);
	};
	remapSlots(photoSpace, 0);
	remapSlots(photoLanded, 0);
	const remapSim = (sim) => {
		if (!sim) return;
		sim.landedBody = to(sim.landedBody);
		sim.startPlanet = to(sim.startPlanet);
		sim.origin = to(sim.origin);
		sim.endBody = to(sim.endBody);
		/* a trace's buffers are keyed by the old window: drop it and let the
		 * frame loop retrace against the new roster (its start state — the
		 * ship — never moved) */
		if (sim.routeActive) sim.routeActive = false;
		sim.predCount = 0;
		sim.predLogCount = 0;
		sim.predVisit.fill(0);
		sim.predBody = GravitySim.NO_BODY;
		sim.predLogOpen.fill(-1);
		if (sim.predLogPlanet) sim.predLogPlanet.fill(0);
		if (sim.predLogStep) sim.predLogStep.fill(0);
		if (sim.predLogDwell) sim.predLogDwell.fill(0);
		if (sim.endlessFar) sim.endlessFar.valid = false;
		if (sim.visited) sim.visitedCount = 0;
	};
	remapSim(cargoSim);
	remapSim(helperProbe);
	if (typeof fogViewSim !== 'undefined') remapSim(fogViewSim);
	if (typeof bot !== 'undefined' && bot.rivals) {
		for (let i = 0; i < bot.count; i++) remapSim(bot.rivals[i].sim);
	}
	/* page-side selection & aim */
	if (typeof aimBody !== 'undefined') {
		const nextAim = to(aimBody);
		if (nextAim !== aimBody) {
			if (nextAim < 0 && typeof cancelAim === 'function') cancelAim();
			else aimBody = nextAim;
		}
	}
	if (typeof selected !== 'undefined') setSelected(to(selected));
	if (typeof hoverPlanet !== 'undefined') {
		hoverPlanet = to(hoverPlanet);
		hoverBody = to(hoverBody);
		if (typeof refreshHoverLabel === 'function') refreshHoverLabel();
	}
	if (typeof blockedPlanet !== 'undefined') blockedPlanet = to(blockedPlanet);
	/* career anchors: the home chunk is pinned, so hq always maps; `at` is
	 * the landed planet (inside the window while landed) and clears to
	 * in-space when its world is gone. Deduped because game.career is often
	 * the same object as a galaxy actor. */
	const seenCareer = new Set();
	const seenTaskLists = new Set();
	const remapTask = (task) => {
		if (!task) return;
		const active = task.kind !== GravityGame.TASK_NONE;
		let invalid = false;
		if (Number.isInteger(task.from) && task.from >= 0) {
			task.from = to(task.from);
			if (task.from < 0) invalid = true;
		}
		if (Number.isInteger(task.to) && task.to >= 0) {
			task.to = to(task.to);
			if (task.to < 0) invalid = true;
		}
		if (Number.isInteger(task.planet) && task.planet >= 0) {
			task.planet = to(task.planet);
			if (task.planet < 0) invalid = true;
		}
		if (active && invalid) GravityGame.clearTask(task);
	};
	const remapTaskList = (tasks) => {
		if (!tasks || seenTaskLists.has(tasks)) return;
		seenTaskLists.add(tasks);
		for (let i = 0; i < tasks.length; i++) remapTask(tasks[i]);
	};
	const remapCareer = (career) => {
		if (!career || seenCareer.has(career)) return;
		seenCareer.add(career);
		career.hq = to(career.hq);
		career.at = to(career.at);
		career.commercialPlanet = to(career.commercialPlanet);
		career.plannedLanding = to(career.plannedLanding);
		career.capitalPlanet = to(career.capitalPlanet);
		career.arfPlanet = to(career.arfPlanet);
		career.evacFrom = to(career.evacFrom);
		remapLedger(career.ledger);
		remapTaskList(career.tasks);
		remapTaskList(career.fleetTasks);
		if (career.launchBook) GravityGame.resetLaunchBook(career.launchBook);
		if (career.sport) career.sport.planet = to(career.sport.planet);
		if (career.satellite) {
			career.satellite.from = to(career.satellite.from);
			remapSim(career.satellite.sim);
			if (career.satellite.sim && career.satellite.from < 0) career.satellite = null;
		}
		if (career.fleet) {
			for (let f = 0; f < career.fleet.length; f++) {
				const record = career.fleet[f];
				if (!record) continue;
				record.at = to(record.at);
				record.basePlanet = to(record.basePlanet);
				record.plannedLanding = to(record.plannedLanding);
				record.commercialPlanet = to(record.commercialPlanet);
				if (record.flight) {
					record.flight.lastPlanet = to(record.flight.lastPlanet);
					remapSlots(record.flight.inside, 0);
				}
				if (record.sim) remapSim(record.sim);
			}
		}
		/* the pad structures ride their planets: shuffle in place so every
		 * shared reference sees the same objects, reusing the pads of worlds
		 * that left as the defaults worlds that arrived never had */
		const pads = career.pads;
		if (pads && pads.length) {
			const shuffled = new Array(pads.length);
			const orphans = [];
			for (let i = 0; i < oldIds.length && i < pads.length; i++) {
				const j = newIdx.get(oldIds[i]);
				if (j !== undefined && j < shuffled.length) shuffled[j] = pads[i];
				else orphans.push(pads[i]);
			}
			for (let k = 0; k < pads.length; k++) {
				shuffled[k] = shuffled[k] !== undefined ? shuffled[k]
					: (orphans.length ? orphans.pop() : pads[k]);
			}
			for (let k = 0; k < pads.length; k++) pads[k] = shuffled[k];
		}
	};
	remapCareer(game.career);
	const galaxy = game.galaxy;
	if (galaxy) {
		if (galaxy.actors) {
			for (let a = 0; a < galaxy.actors.length; a++) remapCareer(galaxy.actors[a]);
		}
		if (galaxy.mapSeats) {
			for (let s = 0; s < galaxy.mapSeats.length; s++) {
				galaxy.mapSeats[s] = to(galaxy.mapSeats[s]);
			}
		}
		if (galaxy.sport) galaxy.sport.planet = to(galaxy.sport.planet);
	}
	market.capitalPlanet = to(market.capitalPlanet);
	market.arfPlanet = to(market.arfPlanet);
	if (game.market.galaxy && game.market.galaxy !== galaxy) {
		const marketGalaxy = game.market.galaxy;
		if (marketGalaxy.sport) marketGalaxy.sport.planet = to(marketGalaxy.sport.planet);
	}
	const trade = tradeSim;
	const portIds = new Array(trade.portCount);
	for (let p = 0; p < trade.portCount; p++) portIds[p] = oldIds[trade.portPlanet[p]];
	for (let p = trade.portCount - 1; p >= 0; p--) {
		if (newIdx.has(portIds[p])) continue;
		const last = trade.portCount - 1;
		if (p !== last) portIds[p] = portIds[last];
		trade.dropPort(p);
	}
	trade.planetState.fill(0);
	trade.planetPort.fill(255);
	trade.colonyOn.fill(255);
	for (let p = 0; p < trade.portCount; p++) {
		const planet = newIdx.get(portIds[p]);
		trade.portPlanet[p] = planet;
		trade.planetState[planet] = 1;
		trade.planetPort[planet] = p;
		trade.colonyOn[planet] = p;
		if (trade.colonies[p]) trade.colonies[p].planet = planet;
	}
	trade.planetEmpty = Math.max(0, trade.planetCount - trade.portCount - trade.reserved);
	trade.refreshPartners();
	if (trade.reportScale2) trade.reportScale2.fill(1);
	trade.reportSec = -1;
	trade.reportField = null;
	if (galaxy) {
		for (let a = 0; a < galaxy.actors.length; a++) GravityGame.syncCareerNetwork(galaxy.actors[a]);
	}
	if (careerWaitAnim && careerWaitAnim.career) cancelCareerWait();
	for (let s = 0; s < slotTurrets.length; s++) {
		const queued = slotTurrets[s];
		if (!queued.pending) continue;
		queued.body = to(queued.body);
		if (queued.body < 0) cancelTurret(queued);
	}
	if (typeof helperState !== 'undefined') {
		helperState.best = null;
		helperState.bestScore = -Infinity;
	}
	/* recorded launches keep their origin when the world is still loaded;
	 * a far-past launch keeps its slot until replay persistence (0.8.25 §7) */
	if (game.shots) {
		for (let s = 0; s < game.shots.length; s++) {
			const shot = game.shots[s];
			const next = to(shot.origin);
			if (next >= 0) shot.origin = next;
		}
	}
	/* the new roster re-reads the mutable flags by stable planet id, and the
	 * uninhabited slice re-flags the slots the window moved the worlds to */
	applyEndlessDeltas();
	if (practiceRun()) {
		/* both rosters hash the stable id, so they follow their worlds across the
		 * roster move; the trade world reads the arrays by slot, so hand it the
		 * fresh ones before anything samples it this frame */
		deriveEndlessWild();
		deriveEndlessGas();
		tradeSim.setEmptyMask(game.market.empty, game.market.heavy);
	}
	/* the new roster's strengths: a wild world draws the band's own gravity,
	 * so it has to be re-synced on the remapped slots, not only on load */
	syncPlanetStrengths();
	/* derived views rebuild from the remapped state */
	if (typeof cancelHelperForChange === 'function') cancelHelperForChange('endless slide');
	if (typeof syncFogView === 'function') syncFogView(true);
	if (typeof applyTradeView === 'function') applyTradeView();
	if (practiceRun()) refreshPracticePanelUi();
	dirty = true;
}

/* the seam crossing: the live ship left the loaded window's center chunk */
function slideEndlessWorldIfMoved() {
	if (!endlessMode || !cargoSim.endless) return;
	const EW = (typeof EndlessWorld !== 'undefined') ? EndlessWorld : null;
	if (!EW) return;
	const cx = Math.floor(cargoSim.cargo.x / EW.CHUNK_SIZE);
	const cy = Math.floor(cargoSim.cargo.y / EW.CHUNK_SIZE);
	if (cx === endlessCenterChunkX && cy === endlessCenterChunkY) return;
	const oldIds = endlessPlanetIds.slice();
	applyEndlessWorld(cx, cy);
	remapEndlessIdentities(oldIds);
}

/* 0.8.25 compact endless save: the world is regenerated from the seed, so a
 * run record carries only the absolute ship state, the active chunk center,
 * the practice knobs and the mutable per-planet deltas. No planet arrays,
 * market snapshot or chunk list. */
function endlessRunRecord() {
	const EW = (typeof EndlessWorld !== 'undefined') ? EndlessWorld : null;
	const Save = (typeof EndlessSave !== 'undefined') ? EndlessSave : null;
	if (!EW || !Save || !endlessMode || !game.freeFly || !cargoSim.endless) return null;
	/* the saved window is the ship's own chunk, never a stale center */
	slideEndlessWorldIfMoved();
	captureEndlessDeltas(endlessPlanetIds);
	const ship = cargoSim.cargo;
	const career = game.career;
	return Save.create({
		seed: tradeSim.seed >>> 0,
		rule: game.rule,
		rate: scene.trade.speed,
		universe: tradeSim.planetCount,
		center: [endlessCenterChunkX, endlessCenterChunkY],
		home: career && Number.isInteger(career.hq) && career.hq >= 0
			? endlessPlanetIds[career.hq] || null : null,
		landed: Number.isInteger(cargoSim.landedBody) && cargoSim.landedBody >= 0
			? endlessPlanetIds[cargoSim.landedBody] || null : null,
		ship: {
			x: ship.x, y: ship.y, vx: ship.vx, vy: ship.vy,
			status: cargoSim.status, speed: cargoSim.speed,
			condition: career && career.ship ? career.ship.condition : 1,
			flightTime: cargoSim.flightTime, flightLength: cargoSim.flightLength,
			liveSteps: cargoSim.liveSteps,
			flying: Boolean(career && career.flying)
		},
		clock: { steps: game.clockSteps, tradeT: tradeSim.t },
		fuel: career && career.ship ? career.ship.fuelKg : 0,
		knobs: {
			far: practiceAtmosRadius, fad: practiceAtmosDensity,
			fgw: practiceGasWorlds, faa: practiceAllAtmos,
			fim: practiceImpPower, ftc: practiceTankCap, fwear: practiceSpeedWear,
			fcap: practiceUncappedSpeed,
			gs: gravityScale, fdrag: atmosDrag, fengine: practiceEngine, bot: slotIsBot(0)
		},
		deltas: EW.captureDeltas()
	});
}

/* Restore an endless run into a fresh page: restart the practice on the saved
 * seed and topology, regenerate the saved chunk window, then re-point every
 * index identity through its stable planet id. */
function startEndlessRunRecord(record) {
	const EW = (typeof EndlessWorld !== 'undefined') ? EndlessWorld : null;
	const Save = (typeof EndlessSave !== 'undefined') ? EndlessSave : null;
	if (!EW || !Save || !Save.valid(record)) {
		mapNotice('invalid endless run save');
		return false;
	}
	loadingUrl = true;
	let ok = false;
	try {
		clearMapField();
		game.freeFly = true;
		setTopologyMode('endless', false);
		game.planetUniverse = 0;
		game.playerCount = 1;
		game.startMode = GravityGame.START_PLANET;
		game.chars = null;
		scene.setSpeed(record.rate);
		const k = record.knobs;
		practiceEngine = k.fengine ?? 2;
		setExperimentScales(k.gs ?? 1, forceScale, harvestTick);
		setAtmosDrag(k.fdrag ?? 1, false);
		setPracticePanel(k.far, k.fad, k.fgw, practiceStars, false,
			k.faa, k.fim, k.ftc, false, k.fwear, Boolean(k.fcap));
		startGame(record.seed, true, record.rule, 'off', k.bot ? PLAYER_BOT : PLAYER_USER, null);
		if (!endlessMode || !game.freeFly || !cargoSim.endless) return false;
		if (!EW.restoreDeltas(record.deltas)) return false;
		const ship = record.ship;
		cargoSim.cargo.x = ship.x;
		cargoSim.cargo.y = ship.y;
		cargoSim.cargo.vx = ship.vx;
		cargoSim.cargo.vy = ship.vy;
		cargoSim.status = ship.status;
		cargoSim.speed = ship.speed;
		cargoSim.flightTime = ship.flightTime;
		cargoSim.flightLength = ship.flightLength;
		cargoSim.liveSteps = ship.liveSteps;
		/* Restoring an absolute ship state is a seek, not a flown brush segment. */
		if (typeof fogMaskSuspend === 'function') fogMaskSuspend();
		applyEndlessWorld(record.center[0], record.center[1], record.home);
		applyEndlessDeltas();
		const home = record.home ? endlessPlanetIds.indexOf(record.home) : -1;
		const landed = record.landed ? endlessPlanetIds.indexOf(record.landed) : -1;
		if (record.home && home < 0) return false;
		if (record.landed && landed < 0) return false;
		const career = game.career;
		career.hq = home;
		career.at = landed;
		career.flying = ship.flying;
		career.stranded = false;
		career.plannedLanding = -1;
		game.galaxy.mapSeats = home >= 0 ? [home] : [];
		cargoSim.landedBody = landed;
		cargoSim.origin = -1;
		cargoSim.endBody = -1;
		cargoSim.routeActive = false;
		cargoSim.predCount = 0;
		cargoSim.trailCount = 0;
		cargoSim.endlessFar.valid = false;
		career.ship.fuelKg = record.fuel;
		career.speedWearHold = !career.speedWear && ship.condition < 1;
		GravityGame.setShipCondition(career, ship.condition);
		game.clockSteps = record.clock.steps;
		tradeSim.t = record.clock.tradeT;
		cargoSim.fieldT = tradeSim.t;
		cargoSim.fieldRate = record.rate;
		cancelAim();
		hoverBody = -1;
		hoverPlanet = -1;
		refreshHoverLabel();
		setSelected(-1);
		helperAttachWorld();
		helperUpdateUi();
		applyExperiment();
		applyTradeView();
		/* applyEndlessDeltas restores the reveal arrays after the fresh run's
		 * initial fog sync. Rebuild every derived mask now: otherwise the saved
		 * flags and the renderer disagree until an unrelated fog event happens. */
		if (typeof syncFogView === 'function') syncFogView(true);
		if (typeof syncFogPrediction === 'function') syncFogPrediction();
		refreshMapsUi();
		syncSeedUrl(true);
		refreshPresetUi();
		refreshGameUi();
		mapNotice('loaded ' + record.name);
		dirty = true;
		hudAt = -Infinity;
		ok = true;
	} finally {
		loadingUrl = false;
	}
	return ok;
}

function attachWorld() {
	syncPeriodicSims();
	if (endlessMode) {
		const EW = (typeof EndlessWorld !== 'undefined') ? EndlessWorld : null;
		/* A fresh field must not inherit the last expedition’s coordinates. */
		const cx = (endlessPlanetIds.length && EW && Number.isFinite(cargoSim.cargo.x))
			? Math.floor(cargoSim.cargo.x / EW.CHUNK_SIZE) : endlessCenterChunkX;
		const cy = (endlessPlanetIds.length && EW && Number.isFinite(cargoSim.cargo.y))
			? Math.floor(cargoSim.cargo.y / EW.CHUNK_SIZE) : endlessCenterChunkY;
		const oldIds = endlessPlanetIds.slice();
		const moved = oldIds.length > 0 && (cx !== endlessCenterChunkX || cy !== endlessCenterChunkY);
		applyEndlessWorld(cx, cy);
		if (moved) remapEndlessIdentities(oldIds);
		cancelAim();
		hoverBody = -1;
		hoverPlanet = -1;
		refreshHoverLabel();
		setSelected(-1);
		helperAttachWorld();
		helperUpdateUi();
		applyExperiment();
		if (scene.setFieldSource) scene.setFieldSource(
			() => cargoSim.periodicGrid(),
			() => cargoSim.gravityScale
		);
		applyTradeView();
		/* attachWorld can rebuild the endless roster without a seam remap. Keep
		 * the same derived-mask invariant as a slide and a save restore. */
		if (typeof syncFogView === 'function') syncFogView(true);
		if (typeof syncFogPrediction === 'function') syncFogPrediction();
		return;
	}
	const capacity = tradeSim.planetCount || PLANETS;
	cargoSim.setPlanets(
		capacity,
		tradeSim.planetX, tradeSim.planetY, tradeSim.planetR,
		tradeSim.orbitRX, tradeSim.orbitRY,
		tradeSim.orbitTiltCos, tradeSim.orbitTiltSin, tradeSim.reportScale2
	);
	const atmosR = worldAtmosphereRadii();
	const gasR = worldGasRadii();
	cargoSim.setAtmosphere(atmosR);
	cargoSim.setGas(gasR);
	helperProbe.setGas(gasR);
	bot.attachWorld(tradeSim);
	bot.setPrecalc(effectivePrecalc(), cargoSim);
	bot.setAtmosphere(atmosR, gasR);
	if (scene.setAtmosR) scene.setAtmosR(atmosR);
	if (scene.setGasR) scene.setGasR(gasR);
	for (let p = 0; p < PLANETS; p++) {
		if (p >= capacity) {
			planetBaseStrength[p] = 0;
			portPlanetStrength[p] = 0;
			continue;
		}
		/* lone stars pin `STAR_GRAVITY` (5g); empty heavy worlds draw from the
		 * band's own salt; founded colonies keep the well they were colonized
		 * under (career runs only — other rules carry no empty/star flags) */
		planetBaseStrength[p] = careerRule() && game.market.star[p] === 1
			? root.ExplorerRoster.STAR_GRAVITY
			: careerRule() && game.market.heavy[p] === 1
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
	/* the visual trips read the ready FFT grid when periodic planets hold one;
	 * classic and moving-port fields stay on the cheap geometric fallback */
	scene.setFieldSource(
		() => cargoSim.periodicGrid(),
		() => cargoSim.gravityScale
	);
	applyTradeView();
}

function syncModeRadios() {
	const current = game.on ? game.rule : PLAY_LAB;
	/* the practice radio is the career radio with the profile on (0.8.22 §1) */
	const practice = game.on && current === RULE_CAREER && game.freeFly;
	for (let i = 0; i < modeEls.length; i++) {
		const el = modeEls[i][1];
		if (el) el.checked = !practice && modeEls[i][0] === current;
	}
	if (freeFlyEl) freeFlyEl.checked = practice;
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
	/* `careerAdv` fixes its opening to the Capital auction start, so the classic
	 * planet/space/capital start selector is shown only in classic `career` */
	const show = game.on && game.rule === RULE_CAREER;
	if (startRowEl) startRowEl.hidden = !show;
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
