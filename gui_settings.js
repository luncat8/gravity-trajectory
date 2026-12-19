/*
 * Universal settings storage, shareable URL subset, and built-in presets:
 * one flat registry for localStorage persistence across all gameplay and
 * viewer settings, mode + settings presets with a top-of-list factory reset,
 * and current-link clipboard copy.
 *
 * Part of the gui family (0.5 plan): a flat global script, no IIFE, no build,
 * file:// friendly. Loaded by index.html right after gui_tables.js.
 */

'use strict';

const presetPickEl = $('presetPick');
const settingsCopyBtn = $('settingsCopyBtn');
const presetLinkEl = $('presetLink');
const permanentCorruptionEl = $('permanentCorruption');
const soundSettingsEl = $('soundSettings');
const backgroundSettingsEl = $('backgroundSettings');
const largeTextEl = $('largeText');
const texturedHudEl = $('texturedHud');
const photoAutoSwitchEl = $('photoAutoSwitch');

const PRESET_RESET = 'reset';
const PRESET_CUSTOM = 'custom';
let applyingSettings = false;
let presetMenuKey = '';

function boolField(storageKey, def) {
	return {
		storageKey,
		def,
		parse: raw => (raw === '1' || raw === 'true' ? true : raw === '0' || raw === 'false' ? false : def),
		serialize: val => (val ? '1' : '0')
	};
}

function boolStringField(storageKey, def) {
	return {
		storageKey,
		def,
		parse: raw => (raw === 'true' || raw === '1' ? true : raw === 'false' || raw === '0' ? false : def),
		serialize: val => (val ? 'true' : 'false')
	};
}

function enumField(storageKey, def, choices) {
	return {
		storageKey,
		def,
		parse: raw => (choices.includes(raw) ? raw : def),
		serialize: val => String(val)
	};
}

function numField(storageKey, def, min, max, step = 0) {
	return {
		storageKey,
		def,
		parse(raw) {
			if (raw === null || raw === '') return def;
			const n = Number(raw);
			if (!Number.isFinite(n) || n < min || n > max) return def;
			return step > 0 ? Math.round(n / step) * step : Math.round(n * 100) / 100;
		},
		serialize: val => String(val)
	};
}

function intField(storageKey, def, min, max) {
	return {
		storageKey,
		def,
		parse(raw) {
			if (raw === null || raw === '') return def;
			const n = Number(raw);
			return Number.isInteger(n) && n >= min && n <= max ? n : def;
		},
		serialize: val => String(val)
	};
}

const EXP_BOUNDS = GravityGame.EXPERIMENT;
const GIFT_MAX = GravityGame.GIFT.budgetMax;
const SETTINGS_MAX_PLAYERS = GravityBot.MAX_RIVALS + 1;

const SETTINGS_DEFS = {
	/* gameplay & world settings (saved to localStorage; essential subset synced to URL) */
	/* `freefly` is a stored mode of its own (the practice radio writes it): the
	 * run it starts is the career rule with the profile on, but the remembered
	 * `mode` has to name the practice or a plain-open reload falls back to the
	 * plain career (or the lab) with the panel closed */
	mode: enumField('gravity.lastMode', PLAY_LAB, [PLAY_LAB, MODE_FREEFLY, RULE_CAREER, RULE_CAREER_ADV, RULE_TOUR, RULE_ROUTE, RULE_MONEY, RULE_MAXDIST_EMC, RULE_MAXDIST_IMP]),
	periodic: boolField('gravity.periodic', false),
	endless: boolField('gravity.endless', false),
	precalc: boolField('gravity.precalc', false),
	gpu: boolField('gravity.gpu', false),
	source: {
		storageKey: 'gravity.source',
		def: MODE_PLANETS,
		parse: raw => (raw === 'ports' || raw === '1' ? MODE_PORTS : MODE_PLANETS),
		serialize: val => (val === MODE_PORTS ? 'ports' : 'planets')
	},
	universe: intField('gravity.universe', 0, 0, PLANETS),
	players: intField('gravity.players', 0, 0, SETTINGS_MAX_PLAYERS),
	startMode: enumField('gravity.startMode', GravityGame.START_PLANET, Object.keys(GravityGame.START_MODES)),
	bot: enumField('gravity.bot', BOT_NORMAL, Object.keys(GravityGame.BOTS)),
	player: enumField('gravity.player', PLAYER_USER, Object.keys(GravityGame.PLAYER_TYPES)),
	permanentCorruption: boolField('gravity.permanentCorruption', false),
	cheat: enumField('gravity.cheat', '', ['', GravityGame.CHEAT_COMMUNISM, GravityGame.CHEAT_ENDGAME]),
	gravityScale: numField('gravity.gs', 1, EXP_BOUNDS.gravityMin, EXP_BOUNDS.gravityMax),
	forceScale: numField('gravity.fs', 1, EXP_BOUNDS.forceMin, EXP_BOUNDS.forceMax),
	spaceWearScale: numField('gravity.ws', 1, EXP_BOUNDS.spaceWearMin, EXP_BOUNDS.spaceWearMax),
	padScale: numField('gravity.ps', 1, EXP_BOUNDS.padMin, EXP_BOUNDS.padMax),
	rotScale: numField('gravity.rs', 1, EXP_BOUNDS.rotMin, EXP_BOUNDS.rotMax),
	payScale: numField('gravity.ys', 1, EXP_BOUNDS.payMin, EXP_BOUNDS.payMax),
	harvestTick: boolField('gravity.ht', false),
	negativeBalance: boolField('gravity.negativeBalance', false),
	randomCommercial: boolField('gravity.randomCommercial', false),
	freeFly: boolField('gravity.freeFly', false),
	/* the practice panel (0.8.22 §6): geometry and gas knobs that only a
	 * practice reads, remembered like any other setting */
	ffAtmosR: numField('gravity.ffAtmosR', 1, 0, 2),
	ffAtmosD: numField('gravity.ffAtmosD', 1, 0, 2),
	ffEngine: intField('gravity.ffEngine', 2, 2, 3),
	ffGasWorlds: intField('gravity.ffGasWorlds', 2, 0, 6),
	/* every in-play world's air, not only the fuel gas worlds: the practice's
	 * one live box (0.8.23) — on in the profile, kept once it is turned off */
	ffAllAtmos: boolField('gravity.ffAllAtmos', true),
	ffImpPower: numField('gravity.ffImpPower', 1, 0.2, 2),
	ffTankCap: numField('gravity.ffTankCap', 1, 0.2, 4),
	ffSpeedWear: boolField('gravity.ffSpeedWear', false),
	ffUncappedSpeed: boolField('gravity.ffUncappedSpeed', false),
	ffPrecalc: boolField('gravity.ffPrecalc', false),
	ffStars: boolField('gravity.ffStars', true),
	/* the fog row (0.8.22 fog modes): the practice's own reveal law */
	ffFog: enumField('gravity.ffFog', 'off', ['off', 'object', 'mask']),
	ffFogR: numField('gravity.ffFogR', 260, 60, 600, 10),
	ffFogBrush: boolField('gravity.ffFogBrush', true),
	ffFogShow: boolField('gravity.ffFogShow', false),
	ffFogSat: boolField('gravity.ffFogSat', false),
	/* prototype re-fog (0.8.22 follow-up): old cleared zones refill gradually */
	ffFogRefog: boolField('gravity.ffFogRefog', false),
	/* the A/B preview switch (0.8.22 §5 item 5): a viewer preference like the
	 * trail checkboxes — local only, never a gameplay key or a link code */
	ffPreview: enumField('gravity.ffPreview', 'fogged', ['fogged', 'true']),
	fleet: boolField('gravity.fleet', true),
	explorerRoster: boolField('gravity.explorerRoster', false),
	auction: boolField('gravity.auction', false),
	auctionAdv: boolField('gravity.auctionAdv', true),
	fog: boolField('gravity.fog', false),
	fogAdv: boolField('gravity.fogAdv', true),
	atmos: boolField('gravity.atmos', false),
	atmosAdv: boolField('gravity.atmosAdv', true),
	atmosDrag: numField('gravity.atmosDrag', 1, 0, 4),
	obsDt: boolField('gravity.obsDt', false),
	obsDtAdv: boolField('gravity.obsDtAdv', true),
	giftAll: intField('gravity.ga', 0, 0, GIFT_MAX),
	giftBot: intField('gravity.gb', 0, 0, GIFT_MAX),
	giftHuman: intField('gravity.gh', 0, 0, GIFT_MAX),
	tradeSpeed: numField('gravity.speed', 0.125, 0.125, 12),

	/* local-only view, comfort, audio & panel settings (localStorage only, out of URL) */
	largeText: boolField('gravity.largeText', true),
	texturedHud: boolField('gravity.texturedHud', true),
	dockedLayout: boolField('gravity.dockedLayout', true),
	view: enumField('gravity.view', VIEW_SPACE, VIEW_MODES),
	viewToneParam: numField('gravity.viewToneParam', 2, 1, 2, 0.01),
	viewToneSpanMag: numField('gravity.viewToneSpanMag', 100, 2, 1000, 1),
	viewToneSpanZone: numField('gravity.viewToneSpanZone', 20, 2, 1000, 1),
	viewMagAnchor: numField('gravity.viewMagAnchor', 111.111, 1, 10000, 0.01),
	viewZoneAnchor: numField('gravity.viewZoneAnchor', 2, 0.25, 8, 0.05),
	farBorder: boolField('gravity.farBorder', true),
	viewFull: boolField('gravity.viewFull', false),
	cameraFollow: boolField('gravity.cameraFollow', true),
	cameraZoom: numField('gravity.cameraZoom', 1, 0.5, 4),
	trails: boolField('gravity.trails', true),
	cleanRender: boolField('gravity.cleanRender', true),
	weatherView: enumField('gravity.weatherView', WEATHER_OFF, WEATHER_VIEWS),
	predicted: boolField('gravity.predicted', false),
	lite: boolField('gravity.lite', false),
	horizon: intField('gravity.horizon', 60, 5, 60),
	pauseOnLanding: boolField('gravity.pauseOnLanding', true),
	autoRepair: boolField('gravity.autoRepair', true),
	giftPeek: boolField('gravity.giftPeek', false),
	showOrbits: boolField('gravity.showOrbits', true),
	showMoons: boolField('gravity.showMoons', true),
	showLinks: boolField('gravity.showLinks', true),
	showRoutes: boolField('gravity.showRoutes', true),
	tradeView: enumField('gravity.tradeView', 'lines', ['off', 'lines', 'bent', 'flock']),
	soundEnabled: boolStringField('gravity-sound-enabled', true),
	soundEngine: enumField('gravity-sound-engine', 'voronoi', ['voronoi', 'trajectory', 'samples', 'fallback']),
	soundAim: enumField('gravity-sound-aim', 'outcome', ['outcome', 'flythrough']),
	soundFlight: enumField('gravity-sound-flight', 'pentatonic', ['pentatonic', 'instrument']),
	soundVoronoiPreset: enumField('gravity-sound-voronoi-preset', 'point', ['point', 'distance']),
	soundDistance: numField('gravity-sound-distance-scale', root.GravityVoronoiSound.DEFAULT_DISTANCE_SCALE, 0.25, 2),
	soundVolume: numField('gravity-sound-volume', 45, 0, 100, 1),
	statsOpen: boolField('gravity.statsOpen', false),
	soundOpen: boolField('gravity.soundOpen', false),
	bgOpen: boolField('gravity.bgOpen', false),
	/* the trade panel's photo tab flips itself to a fresh postcard by default */
	photoAutoSwitch: boolField('gravity.photoAutoSwitch', true),
	'fold.cargoHud': boolField('gravity.fold.cargoHud', false),
	'fold.scoreHud': boolField('gravity.fold.scoreHud', false),
	'fold.careerHud': boolField('gravity.fold.careerHud', false),
	'fold.gameHud': boolField('gravity.fold.gameHud', false),
	'fold.tradeHud': boolField('gravity.fold.tradeHud', false),
	'fold.flightHud': boolField('gravity.fold.flightHud', false),
	'fold.freeflyPanel': boolField('gravity.fold.freeflyPanel', false)
};

const GAMEPLAY_KEYS = [
	'mode', 'periodic', 'endless', 'precalc', 'gpu', 'source', 'universe', 'players', 'startMode',
	'bot', 'player', 'permanentCorruption', 'cheat',
	'gravityScale', 'forceScale', 'spaceWearScale', 'padScale', 'rotScale', 'payScale',
	'harvestTick', 'negativeBalance', 'randomCommercial', 'freeFly',
	'ffAtmosR', 'ffAtmosD', 'ffEngine', 'ffGasWorlds', 'ffAllAtmos', 'ffImpPower', 'ffTankCap', 'ffSpeedWear', 'ffUncappedSpeed', 'ffPrecalc',
	'ffStars', 'ffFog', 'ffFogR', 'ffFogBrush', 'ffFogShow', 'ffFogSat', 'ffFogRefog', 'fleet', 'explorerRoster',
	'auction', 'auctionAdv', 'fog', 'fogAdv',
	'atmos', 'atmosAdv', 'atmosDrag', 'obsDt', 'obsDtAdv',
	'giftAll', 'giftBot', 'giftHuman', 'tradeSpeed'
];

const URL_GAME_HINT_KEYS = [
	'map', 'mode', 'game', 'rule', 'seed', 'rate', 'speed', 'bot',
	'src', 'source', 'player', 'you', 'shots', 'universe', 'players', 'start',
	'cheat', 'gs', 'fs', 'ws', 'ps', 'rs', 'ys', 'ht', 'pc', 'nb', 'rc', 'ff', 'af', 'er', 'au', 'fg', 'at', 'od',
	'fengine', 'fdrag', 'far', 'fad', 'fgw', 'faa', 'fim', 'ftc', 'fwear', 'fcap', 'fpc', 'fst',
	'ffog', 'ffr', 'ffbs', 'ffhs', 'ffsat',
	'fft', 'endless', 'bt',
	'ga', 'gb', 'gh', 'pg', 'gpu', 'chars'
];

/* Built-in presets: mode + gameplay settings (omitted keys revert to factory gameplay defaults). */
const ENDLESS_EXPLORER = {
	mode: RULE_CAREER, freeFly: true, endless: true, negativeBalance: true, randomCommercial: true,
	bot: BOT_OFF, player: PLAYER_BOT, gravityScale: 1, atmos: true, atmosDrag: 1,
	ffEngine: 3, ffAtmosR: 2, ffAtmosD: 0.8, ffGasWorlds: 6, ffAllAtmos: false, ffSpeedWear: true
};
const PRESETS = [
	{ id: 'career', label: 'career · standard', values: { mode: RULE_CAREER } },
	{ id: 'careerAdv', label: 'careerAdv · explorer', values: { mode: RULE_CAREER_ADV, periodic: true, auctionAdv: true } },
	{ id: 'career-fft', label: 'career · periodic FFT', values: { mode: RULE_CAREER, periodic: true } },
	{ id: 'career-space', label: 'career · space start', values: { mode: RULE_CAREER, startMode: GravityGame.START_SPACE } },
	{ id: 'career-capital', label: 'career · capital start', values: { mode: RULE_CAREER, startMode: GravityGame.START_CAPITAL } },
	{ id: 'career-gifts', label: 'career · starter gifts', values: { mode: RULE_CAREER, giftAll: 10 } },
	{ id: 'career-freefly', label: 'career · free-fly practice', values: { mode: RULE_CAREER, freeFly: true, negativeBalance: true, randomCommercial: true, bot: BOT_OFF, players: 1, atmos: true, atmosDrag: 1, ffAtmosR: 1, ffAtmosD: 1, ffGasWorlds: 2, ffAllAtmos: true, ffStars: true } },
	{ id: 'endless-explorer', label: 'free fly · endless explorer · IMP-e3', values: ENDLESS_EXPLORER },
	{ id: 'endless-hard', label: 'free fly · endless explorer · IMP-e2 hard', values: { ...ENDLESS_EXPLORER, ffEngine: 2 } },
	{ id: 'career-hard', label: 'career · hard · entrenched', values: { mode: RULE_CAREER, bot: BOT_HARD, permanentCorruption: true, spaceWearScale: 1.5 } },
	{ id: 'career-casual', label: 'career · relaxed', values: { mode: RULE_CAREER, bot: BOT_EASY, spaceWearScale: 0.5, padScale: 1.5, payScale: 1.5, giftHuman: 8 } },
	{ id: 'career-crowded', label: 'career · 6 companies', values: { mode: RULE_CAREER, universe: 24, players: 6 } },
	{ id: 'lab', label: 'lab · free gravity', values: { mode: PLAY_LAB } },
	{ id: 'lab-fft', label: 'lab · periodic FFT', values: { mode: PLAY_LAB, periodic: true } },
	{ id: 'lab-endless', label: 'lab · endless map', values: { mode: PLAY_LAB, endless: true } },
	{ id: 'lab-ports', label: 'lab · moving ports', values: { mode: PLAY_LAB, source: MODE_PORTS, tradeSpeed: 2 } },
	{ id: 'tour', label: 'visit all tour', values: { mode: RULE_TOUR } },
	{ id: 'tour-fft', label: 'tour · periodic FFT', values: { mode: RULE_TOUR, periodic: true } },
	{ id: 'route', label: 'route length', values: { mode: RULE_ROUTE } },
	{ id: 'money', label: 'money for visit', values: { mode: RULE_MONEY } },
	{ id: 'money-heavy', label: 'money · heavy g ×2', values: { mode: RULE_MONEY, gravityScale: 2, bot: BOT_HARD } },
	{ id: 'maxdist-emc', label: 'max distance · EMC', values: { mode: RULE_MAXDIST_EMC, periodic: true } },
	{ id: 'maxdist-imp', label: 'max distance · IMP', values: { mode: RULE_MAXDIST_IMP, periodic: true } }
];

function storageRaw(key) {
	try { return root.localStorage ? root.localStorage.getItem(key) : null; }
	catch (e) { return null; }
}

function storageWrite(key, value) {
	try { if (root.localStorage) root.localStorage.setItem(key, String(value)); }
	catch (e) { /* private mode or file:// */ }
}

function storageRemove(key) {
	try { if (root.localStorage) root.localStorage.removeItem(key); }
	catch (e) { /* private mode or file:// */ }
}

function settingDefault(id) {
	return SETTINGS_DEFS[id].def;
}

function hasStoredSetting(id) {
	return storageRaw(SETTINGS_DEFS[id].storageKey) !== null;
}

function readSetting(id) {
	const def = SETTINGS_DEFS[id];
	return def.parse(storageRaw(def.storageKey));
}

function saveSetting(id, value, force = false) {
	if (!force && (loadingUrl || applyingSettings)) return;
	const def = SETTINGS_DEFS[id];
	if (!def) return;
	storageWrite(def.storageKey, def.serialize(value));
	if (!applyingSettings && GAMEPLAY_KEYS.includes(id)) refreshPresetUi();
}

function setLargeText(enabled) {
	largeTextEl.checked = enabled;
	document.body.classList.toggle('compactText', !enabled);
}

function setDockedLayout(enabled, persist = true) {
	const docked = Boolean(enabled);
	const checkbox = $('dockedLayout');
	if (checkbox) checkbox.checked = docked;
	if (document.body && document.body.classList) {
		document.body.classList.toggle('dockedLayout', docked);
	}
	if (scene.setStageLayout) scene.setStageLayout(docked);
	if (root.GravityScene && root.GravityScene.resizeLayout) root.GravityScene.resizeLayout();
	if (persist) saveSetting('dockedLayout', docked);
}

function setTexturedHud(enabled, persist = true) {
	const textured = Boolean(enabled);
	if (texturedHudEl) texturedHudEl.checked = textured;
	if (document.body && document.body.classList) {
		document.body.classList.toggle('classicHud', !textured);
	}
	if (persist) saveSetting('texturedHud', textured);
}

/* Details toggle events are queued, so programmatic restore/reset may fire after
 * applyingSettings has been cleared. Only persist a real change from storage. */
function saveDetailsSetting(id, open) {
	if (open !== readSetting(id)) saveSetting(id, open);
}

function gameplayDefaultsObj() {
	const out = {};
	for (let i = 0; i < GAMEPLAY_KEYS.length; i++) {
		const key = GAMEPLAY_KEYS[i];
		out[key] = SETTINGS_DEFS[key].def;
	}
	return out;
}

function readStoredGameplayObj() {
	const out = {};
	for (let i = 0; i < GAMEPLAY_KEYS.length; i++) {
		const key = GAMEPLAY_KEYS[i];
		out[key] = readSetting(key);
	}
	/* A seed link remembers the mode but not its session overrides. */
	if (out.endless && (out.mode === MODE_FREEFLY || (out.mode === RULE_CAREER && out.freeFly))) {
		for (const key in ENDLESS_EXPLORER) {
			if (!hasStoredSetting(key)) out[key] = ENDLESS_EXPLORER[key];
		}
	}
	return out;
}

function hasAnyStoredGameplay() {
	for (let i = 0; i < GAMEPLAY_KEYS.length; i++) {
		if (hasStoredSetting(GAMEPLAY_KEYS[i])) return true;
	}
	return false;
}

function saveGameplaySettings(values) {
	for (let i = 0; i < GAMEPLAY_KEYS.length; i++) {
		const key = GAMEPLAY_KEYS[i];
		if (values[key] !== undefined) saveSetting(key, values[key], true);
	}
}

function clearStoredSettings() {
	for (const id in SETTINGS_DEFS) {
		storageRemove(SETTINGS_DEFS[id].storageKey);
	}
}

function hasUrlGameHint(search = location.search) {
	if (!search || search === '?') return false;
	const params = new URLSearchParams(search);
	for (let i = 0; i < URL_GAME_HINT_KEYS.length; i++) {
		if (params.has(URL_GAME_HINT_KEYS[i])) return true;
	}
	return false;
}

function defaultSeatsFor(rule, botLevel) {
	if (rule === PLAY_LAB) return 0;
	if (RULES[rule] && RULES[rule].solo) return 1;
	if (botLevel === BOT_OFF) return 1;
	const spec = GravityBot.LEVELS[botLevel] || GravityBot.LEVELS[BOT_NORMAL];
	return 1 + (GravityGame.ruleIsCareer(rule) ? spec.careerCount : spec.count);
}

function presetMatchesLive(preset) {
	if (activeFieldMapName()) return false;
	const currentMode = game.on ? game.rule : PLAY_LAB;
	const want = Object.assign(gameplayDefaultsObj(), preset.values);
	if (currentMode !== want.mode || periodicMode !== want.periodic || endlessMode !== want.endless ||
		Boolean(precalcMode) !== Boolean(want.precalc) || Boolean(gpuEngineMode) !== Boolean(want.gpu) || mode !== want.source) return false;
	const rawUniverse = game.on
		? planetCount
		: (game.planetUniverse > 0 ? game.planetUniverse : planetUniverseDefault(PLAY_LAB));
	const normUniverse = rawUniverse === planetUniverseDefault(currentMode) ? 0 : rawUniverse;
	if (!endlessMode && normUniverse !== want.universe) return false;
	if (Math.abs(gravityScale - want.gravityScale) > 1e-6 ||
		Math.abs(forceScale - want.forceScale) > 1e-6) return false;
	const checkSpeed = mode === MODE_PORTS || preset.values.tradeSpeed !== undefined ||
		(!game.fixedRate && Math.abs(scene.trade.speed - scene.trade.speedDefault) > 1e-6);
	if (checkSpeed && Math.abs(scene.trade.speed - want.tradeSpeed) > 1e-6) return false;
	if (currentMode !== PLAY_LAB) {
		if ((game.player || PLAYER_USER) !== want.player) return false;
		if (!(RULES[want.mode] && RULES[want.mode].solo)) {
			if (game.bot !== want.bot) return false;
			const seats = game.on ? 1 + bot.count : game.playerCount;
			const normPlayers = seats <= 0 || seats === defaultSeatsFor(currentMode, game.bot) ? 0 : seats;
			if (normPlayers !== want.players) return false;
		}
	}
	if (!GravityGame.ruleIsCareer(want.mode)) return true;
	const corruptOn = Boolean(permanentCorruptionEl ? permanentCorruptionEl.checked : game.market.permanentCorruption);
	const fleetOn = Boolean(!expFleetEl || expFleetEl.checked);
	const rosterOn = Boolean(want.mode === RULE_CAREER_ADV || (expExplorerEl && expExplorerEl.checked));
	const wantRoster = want.mode === RULE_CAREER_ADV ? true : want.explorerRoster;
	const auctionOn = want.mode === RULE_CAREER_ADV ? game.auction !== false : Boolean(game.auction);
	const wantAuction = want.mode === RULE_CAREER_ADV
		? (preset.values.auctionAdv !== undefined ? preset.values.auctionAdv !== false
			: (preset.values.auction !== undefined ? preset.values.auction !== false : want.auctionAdv !== false))
		: Boolean(want.auction);
	const fogOn = want.mode === RULE_CAREER_ADV ? game.fog !== false : Boolean(game.fog);
	const wantFog = want.mode === RULE_CAREER_ADV
		? (preset.values.fogAdv !== undefined ? preset.values.fogAdv !== false
			: (preset.values.fog !== undefined ? preset.values.fog !== false : want.fogAdv !== false))
		: Boolean(want.fog);
	const atmosOn = want.mode === RULE_CAREER_ADV ? game.atmos !== false : Boolean(game.atmos);
	const wantAtmos = want.mode === RULE_CAREER_ADV
		? (preset.values.atmosAdv !== undefined ? preset.values.atmosAdv !== false
			: (preset.values.atmos !== undefined ? preset.values.atmos !== false : want.atmosAdv !== false))
		: Boolean(want.atmos);
	const obsDtOn = want.mode === RULE_CAREER_ADV ? game.obsDt !== false : Boolean(game.obsDt);
	const wantObsDt = want.mode === RULE_CAREER_ADV
		? (preset.values.obsDtAdv !== undefined ? preset.values.obsDtAdv !== false
			: (preset.values.obsDt !== undefined ? preset.values.obsDt !== false : want.obsDtAdv !== false))
		: Boolean(want.obsDt);
	const startMatch = want.mode === RULE_CAREER_ADV || game.startMode === want.startMode;
	return startMatch &&
		corruptOn === want.permanentCorruption &&
		(game.cheat || '') === want.cheat &&
		Math.abs(spaceWearScale - want.spaceWearScale) <= 1e-6 &&
		Math.abs(padScale - want.padScale) <= 1e-6 &&
		Math.abs(rotScale - want.rotScale) <= 1e-6 &&
		Math.abs(payScale - want.payScale) <= 1e-6 &&
		Boolean(harvestTick) === want.harvestTick &&
		GravityGame.negativeBalanceLaunchOn() === want.negativeBalance &&
		GravityGame.randomCommercialOn() === want.randomCommercial &&
		Boolean(game.freeFly) === want.freeFly &&
		(practiceAtmosRadius === want.ffAtmosR && practiceAtmosDensity === want.ffAtmosD &&
			practiceGasWorlds === want.ffGasWorlds &&
			(!endlessMode || (practiceEngine === want.ffEngine && atmosDrag === want.atmosDrag)) &&
			practiceImpPower === want.ffImpPower && practiceTankCap === want.ffTankCap &&
			Boolean(practiceSpeedWear) === Boolean(want.ffSpeedWear) &&
			Boolean(practiceUncappedSpeed) === Boolean(want.ffUncappedSpeed) &&
			Boolean(practicePrecalc) === Boolean(want.ffPrecalc) &&
			Boolean(practiceAllAtmos) === (want.ffAllAtmos !== false) &&
			Boolean(practiceStars) === (want.ffStars !== false) &&
			practiceFogMode === want.ffFog && practiceFogRadius === want.ffFogR &&
			Boolean(practiceFogBrush) === Boolean(want.ffFogBrush)) &&
		fleetOn === want.fleet &&
		rosterOn === wantRoster &&
		auctionOn === wantAuction &&
		fogOn === wantFog &&
		atmosOn === wantAtmos &&
		obsDtOn === wantObsDt &&
		giftAll === want.giftAll && giftBot === want.giftBot && giftHuman === want.giftHuman;
}

function activePresetId() {
	for (let i = 0; i < PRESETS.length; i++) {
		if (presetMatchesLive(PRESETS[i])) return PRESETS[i].id;
	}
	return PRESET_CUSTOM;
}

function refreshPresetUi() {
	if (!presetPickEl) return;
	const id = activePresetId();
	const currentMode = game.on ? game.rule : PLAY_LAB;
	const menuKey = id === PRESET_CUSTOM ? 'custom:' + currentMode : 'std';
	if (presetMenuKey !== menuKey) {
		presetMenuKey = menuKey;
		let html = '<option value="' + PRESET_RESET + '">↺ reset default · clear saved</option>';
		for (let i = 0; i < PRESETS.length; i++) {
			html += '<option value="' + PRESETS[i].id + '">' + PRESETS[i].label + '</option>';
		}
		if (id === PRESET_CUSTOM) {
			html += '<option value="' + PRESET_CUSTOM + '">custom · ' + currentMode + '</option>';
		}
		presetPickEl.innerHTML = html;
	}
	presetPickEl.value = id;
}

function replaceBrowserUrl(url) {
	try { root.history.replaceState(null, '', url); }
	catch (e) { /* Some file:// viewers do not permit history updates. */ }
}

function buildShareUrl(keepReplay = false, cleanParams = false) {
	const params = cleanParams ? new URLSearchParams() : new URLSearchParams(location.search);
	params.set('seed', String(game.on ? game.seed : tradeSim.seed));
	/* a running free fly practice writes its own mode: `mode=career` under an
	 * `ff=1` profile reads as the plain career to anyone editing the address */
	params.set('mode', !game.on ? PLAY_LAB
		: (game.freeFly && game.rule === RULE_CAREER ? MODE_FREEFLY : game.rule));
	if (endlessMode) params.delete('universe');
	else params.set('universe', String(universeParam()));
	params.delete('game');
	params.delete('rule');
	params.delete('source');
	if (mode === MODE_PORTS) params.set('src', 'ports');
	else params.delete('src');
	params.delete('player');
	const fieldMap = activeFieldMapName();
	if (fieldMap) params.set('map', fieldMap);
	else params.delete('map');
	if (game.on && game.player === PLAYER_BOT) params.set('you', PLAYER_BOT);
	else if (endlessMode && practiceRun()) params.set('you', PLAYER_USER);
	else params.delete('you');
	if (endlessMode && practiceRun()) {
		params.set('fengine', String(practiceEngine));
		params.set('fdrag', String(atmosDrag));
	} else {
		params.delete('fengine');
		params.delete('fdrag');
	}
	if (game.on && game.bot !== BOT_NORMAL) params.set('bot', game.bot);
	else params.delete('bot');
	if (game.on && game.cheat) params.set('cheat', game.cheat);
	else params.delete('cheat');
	/* rival characters (0.8.2): the canonical override rides the share URL */
	if (game.on && game.chars) params.set('chars', game.chars);
	else params.delete('chars');
	if (!cleanParams && liteParam !== null) params.set('lite', liteParam);
	else params.delete('lite');
	if (cleanParams) {
		params.delete('view');
		params.delete('viewToneBase');
		params.delete('viewToneLaw');
		params.delete('viewToneParam');
		params.delete('viewToneSpanMag');
		params.delete('viewToneSpanZone');
		params.delete('viewMagAnchor');
		params.delete('viewZoneAnchor');
		params.delete('zoneScale');
		params.delete('farBorder');
	}
	const soloRule = Boolean(game.on && RULES[game.rule] && RULES[game.rule].solo);
	if (game.on && !soloRule && game.playerCount > 0) params.set('players', String(game.playerCount));
	else params.delete('players');
	if (game.on && game.rule === RULE_CAREER) params.set('start', game.startMode);
	else params.delete('start');
	if (gravityScale !== 1 || (endlessMode && practiceRun())) params.set('gs', String(gravityScale));
	else params.delete('gs');
	if (forceScale !== 1) params.set('fs', String(forceScale));
	else params.delete('fs');
	if (periodicMode) params.set('fft', '1');
	else params.delete('fft');
	if (endlessMode) params.set('endless', '1');
	else params.delete('endless');
	if (precalcMode && !periodicMode && !endlessMode && !maxDistMode) params.set('pg', '1');
	else params.delete('pg');
	/* &gpu=1 rides either field law: the classic grid (&pg=1) or the periodic
	 * FFT solve (&fft=1); endless and max-distance runs never request it */
	if (gpuEngineMode && !endlessMode && !maxDistMode && !maxDistRule() &&
		(precalcMode || periodicMode)) params.set('gpu', '1');
	else params.delete('gpu');
	params.delete('bt');
	if (game.on && careerRule() && spaceWearScale !== 1) params.set('ws', String(spaceWearScale));
	else params.delete('ws');
	if (game.on && careerRule() && padScale !== 1) params.set('ps', String(padScale));
	else params.delete('ps');
	if (game.on && careerRule() && rotScale !== 1) params.set('rs', String(rotScale));
	else params.delete('rs');
	if (game.on && careerRule() && payScale !== 1) params.set('ys', String(payScale));
	else params.delete('ys');
	if (game.on && careerRule() && harvestTick) params.set('ht', '1');
	else params.delete('ht');
	const corruptOn = Boolean(permanentCorruptionEl && permanentCorruptionEl.checked);
	if (game.on && careerRule() && corruptOn) params.set('pc', '1');
	else params.delete('pc');
	const fleetOn = Boolean(!expFleetEl || expFleetEl.checked);
	if (game.on && careerRule() && !fleetOn) params.set('af', '0');
	else params.delete('af');
	/* both economy settings default off: only the on state rides the link */
	if (game.on && careerRule() && GravityGame.negativeBalanceLaunchOn()) params.set('nb', '1');
	else params.delete('nb');
	if (game.on && careerRule() && GravityGame.randomCommercialOn()) params.set('rc', '1');
	else params.delete('rc');
	/* the practice profile rides the link too: `ff=1`, and with it the panel
	 * of §6 — every knob that changes the field a fork would have to match */
	if (game.on && careerRule() && game.freeFly) {
		params.set('ff', '1');
		if (endlessMode || practiceAtmosRadius !== 1) params.set('far', String(practiceAtmosRadius));
		else params.delete('far');
		if (endlessMode || practiceAtmosDensity !== 1) params.set('fad', String(practiceAtmosDensity));
		else params.delete('fad');
		if (endlessMode || practiceGasWorlds !== 2) params.set('fgw', String(practiceGasWorlds));
		else params.delete('fgw');
		if (endlessMode || !practiceAllAtmos) params.set('faa', practiceAllAtmos ? '1' : '0');
		else params.delete('faa');
		if (practiceImpPower !== 1) params.set('fim', String(practiceImpPower));
		else params.delete('fim');
		if (practiceTankCap !== 1) params.set('ftc', String(practiceTankCap));
		else params.delete('ftc');
		if (practiceSpeedWear !== Boolean(endlessMode)) params.set('fwear', practiceSpeedWear ? '1' : '0');
		else params.delete('fwear');
		if (practiceUncappedSpeed) params.set('fcap', '1');
		else params.delete('fcap');
		if (practicePrecalc) params.set('fpc', '1');
		else params.delete('fpc');
		if (!practiceStars) params.set('fst', '0');
		else params.delete('fst');
		/* the fog row rides the address too (0.8.22 fog modes) */
		if (practiceFogMode !== 'off') params.set('ffog', practiceFogMode);
		else params.delete('ffog');
		if (practiceFogRadius !== 260) params.set('ffr', String(practiceFogRadius));
		else params.delete('ffr');
		if (!practiceFogBrush) params.set('ffbs', '0');
		else params.delete('ffbs');
		if (practiceFogShow) params.set('ffhs', '1');
		else params.delete('ffhs');
		if (practiceFogSat) params.set('ffsat', '1');
		else params.delete('ffsat');
		if (fogRefogOn) params.set('ffrf', '1');
		else params.delete('ffrf');
	} else {
		params.delete('ff');
		params.delete('far');
		params.delete('fad');
		params.delete('fgw');
		params.delete('faa');
		params.delete('fim');
		params.delete('ftc');
		params.delete('fwear');
		params.delete('fcap');
		params.delete('fpc');
		params.delete('fst');
		params.delete('ffog');
		params.delete('ffr');
		params.delete('ffbs');
		params.delete('ffhs');
		params.delete('ffsat');
	}
	const rosterCustom = Boolean(expExplorerEl && expExplorerEl.checked);
	if (game.on && game.rule === RULE_CAREER && rosterCustom) params.set('er', '1');
	else params.delete('er');
	if (game.on && game.rule === RULE_CAREER_ADV && game.auction === false) params.set('au', '0');
	else if (game.on && game.rule === RULE_CAREER && game.auction === true) params.set('au', '1');
	else params.delete('au');
	/* fog default: on in careerAdv, off in career; only the other value is written */
	if (game.on && game.rule === RULE_CAREER_ADV && game.fog === false) params.set('fg', '0');
	else if (game.on && game.rule === RULE_CAREER && game.fog === true) params.set('fg', '1');
	else params.delete('fg');
	/* atmospheres (0.8.21 §5) follow the same rule-keyed default as fog */
	if (game.on && game.rule === RULE_CAREER_ADV && game.atmos === false) params.set('at', '0');
	else if (game.on && game.rule === RULE_CAREER && game.atmos === true) params.set('at', '1');
	else params.delete('at');
	/* OBS-dt continuous observation (0.8.21 §7): same rule-keyed default */
	if (game.on && game.rule === RULE_CAREER_ADV && game.obsDt === false) params.set('od', '0');
	else if (game.on && game.rule === RULE_CAREER && game.obsDt === true) params.set('od', '1');
	else params.delete('od');
	const giftParams = [['ga', giftAll], ['gb', giftBot], ['gh', giftHuman]];
	for (const [key, value] of giftParams) {
		if (game.on && careerRule() && value > 0) params.set(key, String(value));
		else params.delete(key);
	}
	if (game.on && game.fixedRate) {
		params.set('rate', String(scene.trade.speed));
		params.delete('speed');
	} else {
		params.delete('rate');
		const speed = scene.trade.speed;
		if (speed === scene.trade.speedDefault) params.delete('speed');
		else params.set('speed', String(speed));
	}
	if (!keepReplay) {
		params.delete('shots');
		params.delete('end');
		params.delete('len');
	}
	const hash = cleanParams ? ''
		: (keepReplay || !GravityGame.isGameLink(location.hash) ? location.hash : '');
	const base = location.href.split('#')[0].split('?')[0];
	return base + '?' + params.toString() + hash;
}

function copyCurrentSettingsUrl() {
	if (presetLinkEl) {
		presetLinkEl.hidden = true;
		presetLinkEl.value = '';
	}
	hideCopyText();
	syncSeedUrl(replay.on);
	const url = buildShareUrl(replay.on, false);
	const fallback = () => {
		if (!presetLinkEl) return;
		presetLinkEl.value = url;
		presetLinkEl.hidden = false;
		presetLinkEl.focus();
		presetLinkEl.select();
	};
	const clipboard = navigator.clipboard;
	if (!clipboard) { fallback(); return; }
	clipboard.writeText(url).then(() => {
		if (!settingsCopyBtn) return;
		settingsCopyBtn.textContent = 'copied ✓';
		setTimeout(() => { settingsCopyBtn.textContent = '⧉ copy'; }, 1600);
	}, fallback);
}

/* Single-pass gameplay state transition used by presets, factory reset and plain-open restore. */
function applyGameplaySettings(values, options = {}) {
	const target = Object.assign(gameplayDefaultsObj(), values);
	/* a stored `freefly` mode is the practice profile: the run underneath is
	 * the career rule, the profile is what the radio and the panel show */
	const practiceMode = target.mode === MODE_FREEFLY;
	if (practiceMode) {
		target.mode = RULE_CAREER;
		target.freeFly = true;
	}
	if (target.endless && target.periodic) target.periodic = false;
	if (target.mode === RULE_ROUTE && (target.periodic || target.endless)) {
		target.periodic = false;
		target.endless = false;
	}
	if ((RULES[target.mode] && RULES[target.mode].maxDist) && target.endless) target.endless = false;
	if (GravityGame.ruleIsCareer(target.mode) && target.endless && !target.freeFly) target.endless = false;
	const prevApplying = applyingSettings;
	applyingSettings = true;
	try {
		cancelHelperForChange('preset');
		cancelCareerPlanning();
		stopReplay();
		if (typeof careerActionReplay !== 'undefined' && careerActionReplay.active) {
			stopCareerActionsReplay();
		}
		clearMapField();
		if (game.on && target.mode === PLAY_LAB) stopGame();
		else if ((routeRule() && (target.periodic || target.endless)) ||
			(maxDistRule() && target.endless)) game.rule = target.mode;
		game.freeFly = GravityGame.ruleIsCareer(target.mode) && Boolean(target.freeFly);
		GravityGame.setFreeFly(game.freeFly);
		const wantTopology = target.endless ? 'endless'
			: ((target.periodic || target.mode === RULE_CAREER_ADV) ? 'fft' : 'normal');
		setTopologyMode(wantTopology, false);
		const wantPrecalc = Boolean(target.precalc) && wantTopology === 'normal' &&
			!(RULES[target.mode] && RULES[target.mode].maxDist);
		setPrecalcMode(wantPrecalc, false);
		setGpuEngineMode(Boolean(target.gpu), false);
		setExperimentScales(
			target.gravityScale, target.forceScale,
			GravityGame.ruleIsCareer(target.mode) && Boolean(target.harvestTick),
			target.spaceWearScale, target.padScale, target.rotScale, target.payScale
		);
		setGiftBudgets(target.giftAll, target.giftBot, target.giftHuman);
		GravityGame.setNegativeBalanceLaunch(Boolean(target.negativeBalance));
		if (expNegativeEl) expNegativeEl.checked = GravityGame.negativeBalanceLaunchOn();
		GravityGame.setRandomCommercial(Boolean(target.randomCommercial));
		if (expRandomCommercialEl) expRandomCommercialEl.checked = GravityGame.randomCommercialOn();
		/* its panel knobs ride the preset too (0.8.22 §6) */
		practiceEngine = target.ffEngine;
		setAtmosDrag(target.atmosDrag, false);
		setPracticePanel(target.ffAtmosR, target.ffAtmosD, target.ffGasWorlds,
			target.ffStars !== false, false, target.ffAllAtmos !== false,
			target.ffImpPower, target.ffTankCap, Boolean(target.ffPrecalc), Boolean(target.ffSpeedWear),
			Boolean(target.ffUncappedSpeed));
		setPracticeFog(target.ffFog, target.ffFogR, target.ffFogBrush, target.ffFogShow,
			Boolean(target.ffFogSat), false);
		fogRefogOn = Boolean(target.ffFogRefog);
		if (ffFogRefogEl) ffFogRefogEl.checked = fogRefogOn;
		if (expFleetEl) expFleetEl.checked = target.fleet !== false;
		if (expExplorerEl) expExplorerEl.checked = Boolean(target.explorerRoster);
		game.explorerRoster = Boolean(target.explorerRoster);
		/* a careerAdv run reads its own toggle first: `auctionAdv`/`fogAdv`. The
		 * generic `auction`/`fog` override applies only when the caller carries no
		 * rule-specific key — a stored gameplay object always has both, and the
		 * classic-career toggle must never leak into a careerAdv start */
		const wantAuction = target.mode === RULE_CAREER_ADV
			? (values.auctionAdv !== undefined ? values.auctionAdv !== false
				: (values.auction !== undefined ? values.auction !== false : target.auctionAdv !== false))
			: Boolean(target.auction);
		if (target.mode === RULE_CAREER_ADV) target.auctionAdv = wantAuction;
		else target.auction = wantAuction;
		game.auction = wantAuction;
		if (expAuctionEl) expAuctionEl.checked = wantAuction;
		const wantFog = target.mode === RULE_CAREER_ADV
			? (values.fogAdv !== undefined ? values.fogAdv !== false
				: (values.fog !== undefined ? values.fog !== false : target.fogAdv !== false))
			: Boolean(target.fog);
		if (target.mode === RULE_CAREER_ADV) target.fogAdv = wantFog;
		else target.fog = wantFog;
		game.fog = wantFog;
		if (expFogEl) expFogEl.checked = wantFog;
		/* gas atmospheres (0.8.21 §5): same rule-keyed precedence as fog */
		const wantAtmos = target.mode === RULE_CAREER_ADV
			? (values.atmosAdv !== undefined ? values.atmosAdv !== false
				: (values.atmos !== undefined ? values.atmos !== false : target.atmosAdv !== false))
			: Boolean(target.atmos);
		if (target.mode === RULE_CAREER_ADV) target.atmosAdv = wantAtmos;
		else target.atmos = wantAtmos;
		game.atmos = wantAtmos;
		GravityGame.setAtmosphereRule(wantAtmos);
		if (expAtmosEl) expAtmosEl.checked = wantAtmos;
		/* OBS-dt continuous observation (0.8.21 §7): same rule-keyed precedence */
		const wantObsDt = target.mode === RULE_CAREER_ADV
			? (values.obsDtAdv !== undefined ? values.obsDtAdv !== false
				: (values.obsDt !== undefined ? values.obsDt !== false : target.obsDtAdv !== false))
			: Boolean(target.obsDt);
		if (target.mode === RULE_CAREER_ADV) target.obsDtAdv = wantObsDt;
		else target.obsDt = wantObsDt;
		game.obsDt = wantObsDt;
		GravityGame.setObsDtRule(wantObsDt);
		if (expObsDtEl) expObsDtEl.checked = wantObsDt;
		if (permanentCorruptionEl) permanentCorruptionEl.checked = Boolean(target.permanentCorruption);
		cheatPanelSet(target.cheat);
		game.startMode = GravityGame.START_MODES[target.startMode] ? target.startMode : GravityGame.START_PLANET;
		syncStartRadios();
		game.bot = target.bot in GravityGame.BOTS ? target.bot : BOT_NORMAL;
		syncBotRadios();
		/* rival characters (0.8.2): presets and remembered gameplay configure a
		 * fresh run and clear the session cast override — a URL load re-pins
		 * its own before startGame, a saved run or recording re-pins theirs */
		game.chars = typeof target.chars === 'string' ? target.chars : null;
		const pType = target.player === PLAYER_BOT ? PLAYER_BOT : PLAYER_USER;
		slotTypes[0] = pType;
		game.player = pType;
		game.playerCount = target.players > 0
			? Math.max(1, Math.min(SETTINGS_MAX_PLAYERS, target.players)) : 0;
		const cap = planetUniverseCap();
		const uCount = target.universe > 0
			? Math.max(PLANET_UNIVERSE_MIN, Math.min(cap, target.universe)) : 0;
		game.planetUniverse = uCount;
		scene.setSpeed(target.tradeSpeed);
		const seed = options.seed || (game.on ? game.seed : tradeSim.seed);
		if (target.mode === PLAY_LAB) {
			if (game.on) stopGame();
			tradeSim.setEmptyMask(null);
			initPlanetUniverse(uCount > 0 ? uCount : planetUniverseDefault(PLAY_LAB));
			if (!options.keepResetWorld) scene.reset(seed, true);
			if (!options.deferLabSettle) scene.settle();
			clearCargo();
			applyPlanetUniverse();
			attachWorld();
			setSource(target.source === MODE_PORTS ? MODE_PORTS : MODE_PLANETS, false);
			scene.setSpeed(target.tradeSpeed);
			updateRuleHelp(PLAY_LAB);
			syncModeRadios();
			refreshMapsUi();
			refreshGameUi();
		} else {
			updateRuleHelp(target.mode);
			startGame(seed, Boolean(options.fixedRate), target.mode, game.bot, game.player,
				target.cheat || null);
			setSource(target.source === MODE_PORTS ? MODE_PORTS : MODE_PLANETS, true);
			refreshMapsUi();
		}
	} finally {
		applyingSettings = prevApplying;
	}
	if (options.persist) {
		saveGameplaySettings(target);
		/* the remembered mode names the practice, not the career rule under it:
		 * `saveGameplaySettings` writes the rule it started, so a preset that
		 * carries the profile has to put the practice back on top */
		if (practiceMode) saveSetting('mode', MODE_FREEFLY, true);
	}
	if (!options.skipUrl) syncSeedUrl();
	refreshPresetUi();
}

/* Pre-seed topology and scales before startupSeed() on a plain open so liteBootSeed
 * and the initial OrbitSim reset match the remembered world in one pass. */
function primeStoredGameplay() {
	if (!hasAnyStoredGameplay()) return;
	const stored = readStoredGameplayObj();
	if (stored.mode === MODE_FREEFLY) stored.mode = RULE_CAREER;
	if (stored.endless && stored.periodic) stored.periodic = false;
	if (stored.endless && GravityGame.ruleIsCareer(stored.mode) && !stored.freeFly) stored.endless = false;
	if (stored.mode === RULE_ROUTE && (stored.periodic || stored.endless)) {
		stored.mode = PLAY_LAB;
		stored.periodic = false;
		stored.endless = false;
	}
	if (stored.periodic || stored.endless || (RULES[stored.mode] && RULES[stored.mode].maxDist)) {
		stored.precalc = false;
	}
	const prevApplying = applyingSettings;
	applyingSettings = true;
	try {
		if (stored.periodic !== periodicMode || stored.endless !== endlessMode ||
			Boolean(stored.precalc) !== precalcMode || Boolean(stored.gpu) !== gpuEngineMode) {
			periodicMode = Boolean(stored.periodic);
			endlessMode = Boolean(stored.endless);
			precalcMode = Boolean(stored.precalc);
			gpuEngineMode = Boolean(stored.gpu);
			syncPeriodicSims();
			syncPrecalcSims();
		}
		gravityScale = stored.gravityScale;
		forceScale = stored.forceScale;
		spaceWearScale = stored.spaceWearScale;
		padScale = stored.padScale;
		rotScale = stored.rotScale;
		payScale = stored.payScale;
		atmosDrag = stored.atmosDrag;
		if (expAtmosDragEl) expAtmosDragEl.value = String(atmosDrag);
		if (expAtmosDragLabelEl) expAtmosDragLabelEl.textContent = atmosDragLabel(atmosDrag);
		game.bot = stored.bot;
		/* both economy settings are module flags: set them before any world
		 * (and its commercial rails) is seeded */
		GravityGame.setNegativeBalanceLaunch(stored.negativeBalance);
		if (expNegativeEl) expNegativeEl.checked = GravityGame.negativeBalanceLaunchOn();
		GravityGame.setRandomCommercial(stored.randomCommercial);
		if (expRandomCommercialEl) expRandomCommercialEl.checked = GravityGame.randomCommercialOn();
		game.playerCount = stored.players;
		game.planetUniverse = stored.universe;
		game.explorerRoster = Boolean(stored.explorerRoster);
		if (expExplorerEl) expExplorerEl.checked = game.explorerRoster;
		game.auction = stored.mode === RULE_CAREER_ADV
			? Boolean(stored.auctionAdv)
			: Boolean(stored.auction);
		if (expAuctionEl) expAuctionEl.checked = game.auction;
		game.fog = stored.mode === RULE_CAREER_ADV
			? Boolean(stored.fogAdv)
			: Boolean(stored.fog);
		if (expFogEl) expFogEl.checked = game.fog;
		game.atmos = stored.mode === RULE_CAREER_ADV
			? Boolean(stored.atmosAdv)
			: Boolean(stored.atmos);
		GravityGame.setAtmosphereRule(game.atmos);
		if (expAtmosEl) expAtmosEl.checked = game.atmos;
		game.obsDt = stored.mode === RULE_CAREER_ADV
			? Boolean(stored.obsDtAdv)
			: Boolean(stored.obsDt);
		GravityGame.setObsDtRule(game.obsDt);
		if (expObsDtEl) expObsDtEl.checked = game.obsDt;
		/* the practice panel (0.8.22 §6) is remembered with the rest */
		setPracticePanel(stored.ffAtmosR, stored.ffAtmosD, stored.ffGasWorlds,
			stored.ffStars, false, stored.ffAllAtmos !== false,
			stored.ffImpPower, stored.ffTankCap, Boolean(stored.ffPrecalc), Boolean(stored.ffSpeedWear),
			Boolean(stored.ffUncappedSpeed));
		setPracticeFog(stored.ffFog, stored.ffFogR, stored.ffFogBrush, stored.ffFogShow,
			Boolean(stored.ffFogSat), false);
		fogRefogOn = Boolean(stored.ffFogRefog);
		if (ffFogRefogEl) ffFogRefogEl.checked = fogRefogOn;
	} finally {
		applyingSettings = prevApplying;
	}
}

function applyStoredGameplay() {
	if (!hasAnyStoredGameplay()) {
		refreshGameUi();
		refreshPresetUi();
		return;
	}
	const stored = readStoredGameplayObj();
	if (stored.mode === RULE_ROUTE && stored.periodic) {
		/* Keep remembered torus over route when both were left stored separately. */
		stored.mode = PLAY_LAB;
		linkNote = 'route length unavailable with periodic FFT';
	}
	applyGameplaySettings(stored, {
		seed: tradeSim.seed,
		keepResetWorld: stored.mode === PLAY_LAB,
		deferLabSettle: stored.mode === PLAY_LAB,
		persist: false,
		skipUrl: true
	});
}

function applyStoredLocalSettings() {
	const prevApplying = applyingSettings;
	applyingSettings = true;
	try {
		setLargeText(readSetting('largeText'));
		setTexturedHud(readSetting('texturedHud'), false);
		setDockedLayout(readSetting('dockedLayout'), false);
		const targetView = readSetting('view');
		if (targetView !== VIEW_SPACE) setViewMode(targetView);
		setViewTonePrefs(readSetting('viewToneParam'), readSetting('viewToneSpanMag'), readSetting('viewToneSpanZone'),
			readSetting('viewMagAnchor'), readSetting('viewZoneAnchor'), readSetting('farBorder'), false);
		cameraFollowOn = readSetting('cameraFollow');
		cameraZoom = readSetting('cameraZoom');
		if (scene.setCameraFollow) scene.setCameraFollow(cameraFollowOn);
		if (scene.setCameraZoom) scene.setCameraZoom(cameraZoom);
		cleanCareerView = readSetting('cleanRender');
		if (careerCleanEl) careerCleanEl.checked = cleanCareerView;
		trailRivalsOn = readSetting('trails');
		if (trailViewEl) trailViewEl.checked = trailRivalsOn;
		predRivalsOn = readSetting('predicted');
		if (predViewEl) predViewEl.checked = predRivalsOn;
		setPracticePreview(readSetting('ffPreview'), false);
		setWeatherView(readSetting('weatherView'));
		pauseOnLanding = readSetting('pauseOnLanding');
		autoRepair = readSetting('autoRepair');
		refreshCareerClockUi();
		if (giftPeekEl) giftPeekEl.checked = readSetting('giftPeek');
		const h = readSetting('horizon');
		cargoSim.horizon = h;
		if (horizonSlider) horizonSlider.value = String(h);
		if (horizonLabel) horizonLabel.textContent = h + ' s';
		if (horizonTagEl) horizonTagEl.textContent = h + ' s';
		if (scene.setLayers) {
			scene.setLayers({
				orbits: readSetting('showOrbits'),
				moons: readSetting('showMoons'),
				links: readSetting('showLinks'),
				routes: readSetting('showRoutes')
			});
		}
		statsOpen = readSetting('statsOpen');
		if (statsStripEl) statsStripEl.open = statsOpen;
		if (soundSettingsEl) soundSettingsEl.open = readSetting('soundOpen');
		if (backgroundSettingsEl) backgroundSettingsEl.open = readSetting('bgOpen');
		if (photoAutoSwitchEl) photoAutoSwitchEl.checked = readSetting('photoAutoSwitch');
		applyStoredPanelFolds();
	} finally {
		applyingSettings = prevApplying;
	}
}

function resetAllSettings() {
	if (careerInputLocked()) {
		refreshPresetUi();
		return false;
	}
	clearStoredSettings();
	const prevApplying = applyingSettings;
	applyingSettings = true;
	try {
		resetLiteToDefault();
		setLargeText(settingDefault('largeText'));
		setTexturedHud(settingDefault('texturedHud'), false);
		setDockedLayout(settingDefault('dockedLayout'), false);
		cameraFollowOn = settingDefault('cameraFollow');
		cameraZoom = settingDefault('cameraZoom');
		if (scene.setCameraFollow) scene.setCameraFollow(cameraFollowOn);
		if (scene.setCameraZoom) scene.setCameraZoom(cameraZoom);
		if (cameraZoomReadoutEl) cameraZoomReadoutEl.textContent = '1×';
		cleanCareerView = settingDefault('cleanRender');
		if (careerCleanEl) careerCleanEl.checked = cleanCareerView;
		trailRivalsOn = settingDefault('trails');
		if (trailViewEl) trailViewEl.checked = trailRivalsOn;
		predRivalsOn = settingDefault('predicted');
		if (predViewEl) predViewEl.checked = predRivalsOn;
		setPracticePreview(settingDefault('ffPreview'), false);
		setViewMode(settingDefault('view'));
		setViewTonePrefs(settingDefault('viewToneParam'), settingDefault('viewToneSpanMag'), settingDefault('viewToneSpanZone'),
			settingDefault('viewMagAnchor'), settingDefault('viewZoneAnchor'), settingDefault('farBorder'), false);
		setWeatherView(settingDefault('weatherView'));
		setViewFrame(FRAME_MAIN);
		pauseOnLanding = settingDefault('pauseOnLanding');
		autoRepair = settingDefault('autoRepair');
		refreshCareerClockUi();
		if (giftPeekEl) giftPeekEl.checked = settingDefault('giftPeek');
		const h = settingDefault('horizon');
		cargoSim.horizon = h;
		if (horizonSlider) horizonSlider.value = String(h);
		if (horizonLabel) horizonLabel.textContent = h + ' s';
		if (horizonTagEl) horizonTagEl.textContent = h + ' s';
		if (scene.setLayers) {
			scene.setLayers({ orbits: true, moons: true, links: true, routes: true });
		}
		soundEnabled = settingDefault('soundEnabled');
		soundVolumePct = settingDefault('soundVolume');
		soundDistanceScale = settingDefault('soundDistance');
		sound.setEnabled(soundEnabled && !liteMode);
		sound.setEngine(settingDefault('soundEngine'));
		sound.setAimMode(settingDefault('soundAim'));
		sound.setFlightMode(settingDefault('soundFlight'));
		sound.setVoronoiPreset(settingDefault('soundVoronoiPreset'));
		sound.setDistanceScale(soundDistanceScale);
		sound.setVolume(soundVolumePct / 100);
		refreshSoundToggle();
		refreshSoundSettings();
		statsOpen = false;
		if (statsStripEl) statsStripEl.open = false;
		refreshStatsStrip();
		if (soundSettingsEl) soundSettingsEl.open = false;
		if (backgroundSettingsEl) backgroundSettingsEl.open = false;
		if (photoAutoSwitchEl) photoAutoSwitchEl.checked = settingDefault('photoAutoSwitch');
		resetAllPanelFolds();
	} finally {
		applyingSettings = prevApplying;
	}
	applyGameplaySettings({}, { seed: randomSeed(), persist: false, skipUrl: true });
	replaceBrowserUrl(buildShareUrl(false, true));
	refreshPresetUi();
	return true;
}

function applyPreset(id) {
	if (id === PRESET_RESET) return resetAllSettings();
	const preset = PRESETS.find(entry => entry.id === id);
	if (!preset || careerInputLocked()) {
		refreshPresetUi();
		return false;
	}
	applyGameplaySettings(preset.values, { persist: true });
	return true;
}

if (presetPickEl) {
	presetPickEl.addEventListener('change', () => {
		applyPreset(presetPickEl.value);
	});
}
if (settingsCopyBtn) {
	settingsCopyBtn.addEventListener('click', copyCurrentSettingsUrl);
}
largeTextEl.addEventListener('change', () => {
	setLargeText(largeTextEl.checked);
	saveSetting('largeText', largeTextEl.checked);
	reserveGameFooter();
	measureHudRects();
});

if (texturedHudEl) {
	texturedHudEl.addEventListener('change', () => setTexturedHud(texturedHudEl.checked));
}
const dockedLayoutEl = $('dockedLayout');
if (dockedLayoutEl) {
	dockedLayoutEl.addEventListener('change', () => setDockedLayout(dockedLayoutEl.checked));
}
