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
const modeCompareBtnEl = $('modeCompareBtn');
const modeComparePanelEl = $('modeComparePanel');
const modeCompareTablesEl = $('modeCompareTables');
const modeCompareCloseEl = $('modeCompareClose');
const modeComparePlayEl = $('modeComparePlay');
const modeCompareSaveEl = $('modeCompareSave');
const modeCompareSelectionEl = $('modeCompareSelection');
const soundSettingsEl = $('soundSettings');
const backgroundSettingsEl = $('backgroundSettings');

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
	ffGasWorlds: intField('gravity.ffGasWorlds', 2, 0, 6),
	/* every in-play world's air, not only the fuel gas worlds: the practice's
	 * one live box (0.8.23) — on in the profile, kept once it is turned off */
	ffAllAtmos: boolField('gravity.ffAllAtmos', true),
	ffImpPower: numField('gravity.ffImpPower', 1, 0.2, 2),
	ffTankCap: numField('gravity.ffTankCap', 1, 0.2, 4),
	ffPrecalc: boolField('gravity.ffPrecalc', false),
	ffStars: boolField('gravity.ffStars', true),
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
	view: enumField('gravity.view', VIEW_SPACE, VIEW_MODES),
	viewFull: boolField('gravity.viewFull', false),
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
	'fold.cargoHud': boolField('gravity.fold.cargoHud', false),
	'fold.scoreHud': boolField('gravity.fold.scoreHud', false),
	'fold.careerHud': boolField('gravity.fold.careerHud', false),
	'fold.gameHud': boolField('gravity.fold.gameHud', false),
	'fold.tradeHud': boolField('gravity.fold.tradeHud', false),
	'fold.freeflyPanel': boolField('gravity.fold.freeflyPanel', false)
};

const GAMEPLAY_KEYS = [
	'mode', 'periodic', 'source', 'universe', 'players', 'startMode',
	'bot', 'player', 'permanentCorruption', 'cheat',
	'gravityScale', 'forceScale', 'spaceWearScale', 'padScale', 'rotScale', 'payScale',
	'harvestTick', 'negativeBalance', 'randomCommercial', 'freeFly',
	'ffAtmosR', 'ffAtmosD', 'ffGasWorlds', 'ffAllAtmos', 'ffImpPower', 'ffTankCap', 'ffPrecalc',
	'ffStars', 'fleet', 'explorerRoster',
	'auction', 'auctionAdv', 'fog', 'fogAdv',
	'atmos', 'atmosAdv', 'atmosDrag', 'obsDt', 'obsDtAdv',
	'giftAll', 'giftBot', 'giftHuman', 'tradeSpeed'
];

const URL_GAME_HINT_KEYS = [
	'map', 'mode', 'game', 'rule', 'seed', 'rate', 'speed', 'bot',
	'src', 'source', 'player', 'you', 'shots', 'universe', 'players', 'start',
	'cheat', 'gs', 'fs', 'ws', 'ps', 'rs', 'ys', 'ht', 'pc', 'nb', 'rc', 'ff', 'af', 'er', 'au', 'fg', 'at', 'od',
	'far', 'fad', 'fgw', 'faa', 'fim', 'ftc', 'fpc', 'fst',
	'fft', 'bt',
	'ga', 'gb', 'gh', 'pg', 'chars'
];

/* Built-in presets: mode + gameplay settings (omitted keys revert to factory gameplay defaults). */
const PRESETS = [
	{ id: 'career', label: 'career · standard', values: { mode: RULE_CAREER } },
	{ id: 'careerAdv', label: 'careerAdv · explorer', values: { mode: RULE_CAREER_ADV, periodic: true, auctionAdv: true } },
	{ id: 'career-fft', label: 'career · periodic FFT', values: { mode: RULE_CAREER, periodic: true } },
	{ id: 'career-space', label: 'career · space start', values: { mode: RULE_CAREER, startMode: GravityGame.START_SPACE } },
	{ id: 'career-capital', label: 'career · capital start', values: { mode: RULE_CAREER, startMode: GravityGame.START_CAPITAL } },
	{ id: 'career-gifts', label: 'career · starter gifts', values: { mode: RULE_CAREER, giftAll: 10 } },
	{ id: 'career-freefly', label: 'career · free-fly practice', values: { mode: RULE_CAREER, freeFly: true, negativeBalance: true, randomCommercial: true, bot: BOT_OFF, players: 1, atmos: true, atmosDrag: 1, ffAtmosR: 1, ffAtmosD: 1, ffGasWorlds: 2, ffAllAtmos: true, ffStars: true } },
	{ id: 'career-hard', label: 'career · hard · entrenched', values: { mode: RULE_CAREER, bot: BOT_HARD, permanentCorruption: true, spaceWearScale: 1.5 } },
	{ id: 'career-casual', label: 'career · relaxed', values: { mode: RULE_CAREER, bot: BOT_EASY, spaceWearScale: 0.5, padScale: 1.5, payScale: 1.5, giftHuman: 8 } },
	{ id: 'career-crowded', label: 'career · 6 companies', values: { mode: RULE_CAREER, universe: 24, players: 6 } },
	{ id: 'lab', label: 'lab · free gravity', values: { mode: PLAY_LAB } },
	{ id: 'lab-fft', label: 'lab · periodic FFT', values: { mode: PLAY_LAB, periodic: true } },
	{ id: 'lab-ports', label: 'lab · moving ports', values: { mode: PLAY_LAB, source: MODE_PORTS, tradeSpeed: 2 } },
	{ id: 'tour', label: 'visit all tour', values: { mode: RULE_TOUR } },
	{ id: 'tour-fft', label: 'tour · periodic FFT', values: { mode: RULE_TOUR, periodic: true } },
	{ id: 'route', label: 'route length', values: { mode: RULE_ROUTE } },
	{ id: 'money', label: 'money for visit', values: { mode: RULE_MONEY } },
	{ id: 'money-heavy', label: 'money · heavy g ×2', values: { mode: RULE_MONEY, gravityScale: 2, bot: BOT_HARD } },
	{ id: 'maxdist-emc', label: 'max distance · EMC', values: { mode: RULE_MAXDIST_EMC, periodic: true } },
	{ id: 'maxdist-imp', label: 'max distance · IMP', values: { mode: RULE_MAXDIST_IMP, periodic: true } }
];

const CUSTOM_PRESETS_KEY = 'gravity.customPresets';
const COMPARE_MODES = [
	{ id: PLAY_LAB, label: 'lab', goal: 'Free clock; edit gravity and inspect the field.' },
	{ id: MODE_FREEFLY, label: 'free fly practice', goal: 'No rivals or tasks; practise flight, rails and atmospheres.' },
	{ id: RULE_CAREER, label: 'career', goal: 'Build a catapult network, claim EMC and compete with rivals.' },
	{ id: RULE_CAREER_ADV, label: 'careerAdv · explorer', goal: 'Explore a wrapped frontier with lone stars and Capital auction.', values: { periodic: true, auctionAdv: true } },
	{ id: RULE_TOUR, label: 'visit all tour', goal: 'Visit every planet system within the flight cap.' },
	{ id: RULE_ROUTE, label: 'route length', goal: 'Plan the longest single trajectory.' },
	{ id: RULE_MONEY, label: 'money for visit', goal: 'Collect planet-visit profit for ten launches.' },
	{ id: RULE_MAXDIST_EMC, label: 'max distance · EMC', goal: 'Reach far and return to the launch planet without an impulse.' },
	{ id: RULE_MAXDIST_IMP, label: 'max distance · IMP', goal: 'Reach the farthest point after one impulse; land far away.' }
];
const COMPARE_FEATURES = [
	{ id: 'goal', label: 'Goal' },
	{ id: 'periodic', label: 'Periodic / FFT', setting: 'periodic', toggle: true },
	{ id: 'source', label: 'Gravity source', setting: 'source' },
	{ id: 'gravityScale', label: 'Gravity strength', setting: 'gravityScale' },
	{ id: 'forceScale', label: 'Force scale', setting: 'forceScale' },
	{ id: 'spaceWearScale', label: 'Spacecraft wear', setting: 'spaceWearScale' },
	{ id: 'padScale', label: 'Pad output', setting: 'padScale' },
	{ id: 'rotScale', label: 'Rotation scale', setting: 'rotScale' },
	{ id: 'payScale', label: 'Visit pay', setting: 'payScale' },
	{ id: 'bot', label: 'Rival difficulty', setting: 'bot' },
	{ id: 'cheat', label: 'Cheats', setting: 'cheat' },
	{ id: 'players', label: 'Company count', setting: 'players' },
	{ id: 'universe', label: 'Planet count', setting: 'universe' },
	{ id: 'tradeSpeed', label: 'Trade clock speed', setting: 'tradeSpeed' },
	{ id: 'startMode', label: 'Starting position', setting: 'startMode' },
	{ id: 'permanentCorruption', label: 'Entrenched corruption', setting: 'permanentCorruption', toggle: true },
	{ id: 'explorerRoster', label: 'Explorer roster', setting: 'explorerRoster', toggle: true },
	{ id: 'auction', label: 'Capital auction', setting: 'auction', toggle: true },
	{ id: 'fog', label: 'Exploration fog', setting: 'fog', toggle: true },
	{ id: 'atmos', label: 'Atmospheres', setting: 'atmos', toggle: true },
	{ id: 'obsDt', label: 'Continuous observation', setting: 'obsDt', toggle: true },
	{ id: 'fleet', label: 'Fleet', setting: 'fleet', toggle: true },
	{ id: 'harvestTick', label: 'Harvest income', setting: 'harvestTick', toggle: true },
	{ id: 'negativeBalance', label: 'Credit spending', setting: 'negativeBalance', toggle: true },
	{ id: 'randomCommercial', label: 'Random commercial rails', setting: 'randomCommercial', toggle: true },
	{ id: 'giftAll', label: 'Starting gift · all', setting: 'giftAll' },
	{ id: 'giftHuman', label: 'Starting gift · human', setting: 'giftHuman' },
	{ id: 'giftBot', label: 'Starting gift · rivals', setting: 'giftBot' }
];
let compareChoice = null;
const compareDrafts = Object.create(null);

function customPresets() {
	try {
		const raw = root.localStorage && root.localStorage.getItem(CUSTOM_PRESETS_KEY);
		const parsed = raw ? JSON.parse(raw) : [];
		if (!Array.isArray(parsed)) return [];
		return parsed.filter(item => item && typeof item.id === 'string' &&
			typeof item.label === 'string' && item.values && typeof item.values === 'object')
			.map(item => ({ id: item.id, label: item.label, values: item.values, custom: true }));
	} catch (e) { return []; }
}

function allPresets() {
	return PRESETS.concat(customPresets());
}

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
	if (!applyingSettings && GAMEPLAY_KEYS.includes(id)) {
		refreshPresetUi();
		refreshModeCompareUi();
	}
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
	return out;
}

function compareKey(type, id) { return type + ':' + id; }

function compareEntry(type, id) {
	if (type === 'mode') return COMPARE_MODES.find(item => item.id === id);
	return allPresets().find(item => item.id === id);
}

function compareBaseValues() {
	const values = readStoredGameplayObj();
	/* Runtime state is authoritative when controls were opened by a URL/replay. */
	values.mode = game.on ? (game.freeFly && game.rule === RULE_CAREER ? MODE_FREEFLY : game.rule) : PLAY_LAB;
	values.periodic = Boolean(periodicMode);
	values.source = mode === MODE_PORTS ? MODE_PORTS : MODE_PLANETS;
	values.bot = game.bot || values.bot;
	values.startMode = game.startMode || values.startMode;
	values.players = game.playerCount || values.players;
	values.gravityScale = gravityScale;
	values.forceScale = forceScale;
	values.freeFly = Boolean(game.freeFly);
	return values;
}

function compareEffective(entry, type, base) {
	const draft = compareDrafts[compareKey(type, entry.id)] || {};
	const values = Object.assign({}, base, entry.values || {}, draft);
	if (values.mode === MODE_FREEFLY) values.freeFly = true;
	return values;
}

function compareFeatureValue(feature, values) {
	let value = values[feature.setting];
	if (feature.setting === 'auction' || feature.setting === 'fog' ||
		feature.setting === 'atmos' || feature.setting === 'obsDt') {
		const advanced = values.mode === RULE_CAREER_ADV;
		const advancedKey = feature.setting + 'Adv';
		value = advanced ? values[advancedKey] : values[feature.setting];
	}
	if (feature.setting === 'periodic') value = Boolean(value);
	if (feature.toggle) return value ? 'On' : 'Off';
	if (feature.setting === 'source') return value === MODE_PORTS ? 'Moving ports' : 'Planets';
	if (feature.setting === 'startMode') return ({ planet: 'Planet HQ', space: 'Space', capital: 'Capital' })[value] || String(value);
	if (feature.setting === 'bot') return ({ off: 'Off', easy: 'Easy', normal: 'Normal', hard: 'Hard' })[value] || String(value);
	if (feature.setting === 'players' || feature.setting === 'universe') return Number(value) > 0 ? String(value) : 'Automatic';
	if (feature.setting === 'cheat') return ({ '': 'Off', communism: 'Communism', endgame: 'Endgame' })[value] || String(value);
	if (feature.setting === 'tradeSpeed') return '×' + Number(value).toFixed(3).replace(/\.?0+$/, '');
	if (['gravityScale', 'forceScale', 'spaceWearScale', 'padScale', 'rotScale', 'payScale'].includes(feature.setting)) {
		return '×' + Number(value).toFixed(2).replace(/\.?0+$/, '');
	}
	return value === undefined || value === '' ? 'Default' : String(value);
}

function escapeCompareText(value) {
	return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function compareTable(title, type, entries, base) {
	let html = '<section class="modeCompareSection"><h4>' + title + '</h4><table class="modeCompareTable"><thead><tr><th scope="col">Feature</th>';
	for (const entry of entries) {
		const selected = compareChoice && compareChoice.type === type && compareChoice.id === entry.id;
		html += '<th scope="col"><button type="button" class="columnPick' + (selected ? ' selectedColumn' : '') + '" data-compare-choice="' + type + ':' + escapeCompareText(entry.id) + '">' + escapeCompareText(entry.label) + '</button></th>';
	}
	html += '</tr></thead><tbody>';
	for (const feature of COMPARE_FEATURES) {
		html += '<tr><th scope="row">' + escapeCompareText(feature.label) + '</th>';
		for (const entry of entries) {
			const values = compareEffective(entry, type, base);
			if (feature.id === 'goal') {
				const goalMode = values.mode === RULE_CAREER && values.freeFly ? MODE_FREEFLY : values.mode;
				let goal = type === 'mode' ? entry.goal : (COMPARE_MODES.find(modeEntry => modeEntry.id === goalMode) || {}).goal;
				goal = goal || 'Use this preset’s configured rules and settings.';
				html += '<td class="goalCell">' + escapeCompareText(goal) + '</td>';
				continue;
			}
			let key = feature.setting;
			if (['auction', 'fog', 'atmos', 'obsDt'].includes(key) && values.mode === RULE_CAREER_ADV) key += 'Adv';
			const explicit = Object.prototype.hasOwnProperty.call(entry.values || {}, key) ||
				Object.prototype.hasOwnProperty.call(compareDrafts[compareKey(type, entry.id)] || {}, key);
			const value = compareFeatureValue(feature, values);
			const inheritedClass = explicit ? '' : ' class="inherited"';
			if (feature.toggle) {
				html += '<td' + inheritedClass + '><button type="button" class="toggleCell" data-compare-toggle="' + type + ':' + escapeCompareText(entry.id) + ':' + key + '">' + (explicit ? '' : '↳ ') + escapeCompareText(value) + (explicit ? '' : ' · inherited') + '</button></td>';
			} else {
				html += '<td' + inheritedClass + '>' + (explicit ? '' : '↳ ') + escapeCompareText(value) + (explicit ? '' : ' · inherited') + '</td>';
			}
		}
		html += '</tr>';
	}
	return html + '</tbody></table></section>';
}

function refreshModeCompareUi() {
	if (!modeComparePanelEl || modeComparePanelEl.hidden || !modeCompareTablesEl) return;
	const base = compareBaseValues();
	const presets = allPresets();
	modeCompareTablesEl.innerHTML = compareTable('Game modes', 'mode', COMPARE_MODES, base) +
		compareTable('Presets', 'preset', presets, base);
	const entry = compareChoice && compareEntry(compareChoice.type, compareChoice.id);
	const valid = Boolean(entry);
	if (modeComparePlayEl) modeComparePlayEl.disabled = !valid;
	if (modeCompareSaveEl) modeCompareSaveEl.disabled = !valid;
	if (modeCompareSelectionEl) modeCompareSelectionEl.textContent = valid
		? 'Selected: ' + entry.label : 'Select a mode or preset column.';
}

function openModeCompare() {
	if (!modeComparePanelEl) return;
	modeComparePanelEl.hidden = false;
	if (modeCompareBtnEl) modeCompareBtnEl.setAttribute('aria-expanded', 'true');
	if (!compareChoice) compareChoice = { type: 'mode', id: MODE_FREEFLY };
	refreshModeCompareUi();
}

function closeModeCompare() {
	if (!modeComparePanelEl) return;
	modeComparePanelEl.hidden = true;
	if (modeCompareBtnEl) modeCompareBtnEl.setAttribute('aria-expanded', 'false');
	if (modeCompareBtnEl && modeCompareBtnEl.focus) modeCompareBtnEl.focus();
}

function compareTarget(entry, type) {
	const target = Object.assign(compareBaseValues(), entry.values || {},
		compareDrafts[compareKey(type, entry.id)] || {});
	if (type === 'mode') {
		target.mode = entry.id;
		target.freeFly = entry.id === MODE_FREEFLY;
	}
	if (target.mode === MODE_FREEFLY) target.freeFly = true;
	return target;
}

function playCompareChoice() {
	if (!compareChoice) return;
	const entry = compareEntry(compareChoice.type, compareChoice.id);
	if (!entry || careerInputLocked()) return;
	applyGameplaySettings(compareTarget(entry, compareChoice.type), { persist: true });
	closeModeCompare();
}

function copyCompareChoiceAsPreset() {
	if (!compareChoice) return;
	const entry = compareEntry(compareChoice.type, compareChoice.id);
	if (!entry) return;
	const target = compareTarget(entry, compareChoice.type);
	const presets = customPresets();
	let label = 'My preset ' + (presets.length + 1);
	if (typeof root.prompt === 'function') {
		const answer = root.prompt('Name this preset', label);
		if (answer === null) return;
		if (String(answer).trim()) label = String(answer).trim().slice(0, 48);
	}
	let id = 'custom-' + Date.now().toString(36);
	while (allPresets().some(item => item.id === id)) id += '-x';
	const values = {};
	for (const key of GAMEPLAY_KEYS) values[key] = target[key];
	presets.push({ id, label, values });
	storageWrite(CUSTOM_PRESETS_KEY, JSON.stringify(presets));
	compareChoice = { type: 'preset', id };
	refreshPresetUi();
	refreshModeCompareUi();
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
	const wantMode = want.mode === MODE_FREEFLY ? RULE_CAREER : want.mode;
	if (currentMode !== wantMode || periodicMode !== want.periodic || mode !== want.source) return false;
	const rawUniverse = game.on
		? planetCount
		: (game.planetUniverse > 0 ? game.planetUniverse : planetUniverseDefault(PLAY_LAB));
	const normUniverse = rawUniverse === planetUniverseDefault(currentMode) ? 0 : rawUniverse;
	if (normUniverse !== want.universe) return false;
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
			practiceImpPower === want.ffImpPower && practiceTankCap === want.ffTankCap &&
			Boolean(practicePrecalc) === Boolean(want.ffPrecalc) &&
			Boolean(practiceAllAtmos) === (want.ffAllAtmos !== false) &&
			Boolean(practiceStars) === (want.ffStars !== false)) &&
		fleetOn === want.fleet &&
		rosterOn === wantRoster &&
		auctionOn === wantAuction &&
		fogOn === wantFog &&
		atmosOn === wantAtmos &&
		obsDtOn === wantObsDt &&
		giftAll === want.giftAll && giftBot === want.giftBot && giftHuman === want.giftHuman;
}

function activePresetId() {
	const list = allPresets();
	for (let i = 0; i < list.length; i++) {
		if (presetMatchesLive(list[i])) return list[i].id;
	}
	return PRESET_CUSTOM;
}

function refreshPresetUi() {
	if (!presetPickEl) return;
	const id = activePresetId();
	const currentMode = game.on ? game.rule : PLAY_LAB;
	const menuKey = (id === PRESET_CUSTOM ? 'custom:' + currentMode : 'std') + ':' + customPresets().map(item => item.id).join(',');
	if (presetMenuKey !== menuKey) {
		presetMenuKey = menuKey;
		let html = '<option value="' + PRESET_RESET + '">↺ reset default · clear saved</option>';
		const presetList = allPresets();
		for (let i = 0; i < presetList.length; i++) {
			html += '<option value="' + escapeCompareText(presetList[i].id) + '">' + escapeCompareText(presetList[i].label) + '</option>';
		}
		if (id === PRESET_CUSTOM) {
			html += '<option value="' + PRESET_CUSTOM + '">custom · ' + currentMode + '</option>';
		}
		presetPickEl.innerHTML = html;
	}
	presetPickEl.value = id;
	refreshModeCompareUi();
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
	params.set('universe', String(universeParam()));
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
	else params.delete('you');
	if (game.on && game.bot !== BOT_NORMAL) params.set('bot', game.bot);
	else params.delete('bot');
	if (game.on && game.cheat) params.set('cheat', game.cheat);
	else params.delete('cheat');
	/* rival characters (0.8.2): the canonical override rides the share URL */
	if (game.on && game.chars) params.set('chars', game.chars);
	else params.delete('chars');
	if (!cleanParams && liteParam !== null) params.set('lite', liteParam);
	else params.delete('lite');
	if (cleanParams) params.delete('view');
	const soloRule = Boolean(game.on && RULES[game.rule] && RULES[game.rule].solo);
	if (game.on && !soloRule && game.playerCount > 0) params.set('players', String(game.playerCount));
	else params.delete('players');
	if (game.on && game.rule === RULE_CAREER) params.set('start', game.startMode);
	else params.delete('start');
	if (gravityScale !== 1) params.set('gs', String(gravityScale));
	else params.delete('gs');
	if (forceScale !== 1) params.set('fs', String(forceScale));
	else params.delete('fs');
	if (periodicMode) params.set('fft', '1');
	else params.delete('fft');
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
		if (practiceAtmosRadius !== 1) params.set('far', String(practiceAtmosRadius));
		else params.delete('far');
		if (practiceAtmosDensity !== 1) params.set('fad', String(practiceAtmosDensity));
		else params.delete('fad');
		if (practiceGasWorlds !== 2) params.set('fgw', String(practiceGasWorlds));
		else params.delete('fgw');
		/* the box is on in the profile, so only turning it off rides the link */
		if (!practiceAllAtmos) params.set('faa', '0');
		else params.delete('faa');
		if (practiceImpPower !== 1) params.set('fim', String(practiceImpPower));
		else params.delete('fim');
		if (practiceTankCap !== 1) params.set('ftc', String(practiceTankCap));
		else params.delete('ftc');
		if (practicePrecalc) params.set('fpc', '1');
		else params.delete('fpc');
		if (!practiceStars) params.set('fst', '0');
		else params.delete('fst');
	} else {
		params.delete('ff');
		params.delete('far');
		params.delete('fad');
		params.delete('fgw');
		params.delete('faa');
		params.delete('fim');
		params.delete('ftc');
		params.delete('fpc');
		params.delete('fst');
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
	if (target.mode === RULE_ROUTE && target.periodic) target.periodic = false;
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
		else if (game.on && game.rule === RULE_ROUTE && target.periodic) game.rule = target.mode;
		setPeriodicMode(Boolean(target.periodic || target.mode === RULE_CAREER_ADV), false);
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
		/* the practice profile: a career profile, so it only rides a career */
		game.freeFly = GravityGame.ruleIsCareer(target.mode) && Boolean(target.freeFly);
		GravityGame.setFreeFly(game.freeFly);
		/* its panel knobs ride the preset too (0.8.22 §6) */
		setPracticePanel(target.ffAtmosR, target.ffAtmosD, target.ffGasWorlds,
			target.ffStars !== false, false, target.ffAllAtmos !== false,
			target.ffImpPower, target.ffTankCap, Boolean(target.ffPrecalc));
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
	if (stored.mode === RULE_ROUTE && stored.periodic) stored.mode = PLAY_LAB;
	const prevApplying = applyingSettings;
	applyingSettings = true;
	try {
		if (stored.periodic !== periodicMode) {
			periodicMode = stored.periodic;
			syncPeriodicSims();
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
			stored.ffImpPower, stored.ffTankCap, Boolean(stored.ffPrecalc));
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
		const targetView = readSetting('view');
		if (targetView !== VIEW_SPACE) setViewMode(targetView);
		cleanCareerView = readSetting('cleanRender');
		if (careerCleanEl) careerCleanEl.checked = cleanCareerView;
		trailRivalsOn = readSetting('trails');
		if (trailViewEl) trailViewEl.checked = trailRivalsOn;
		predRivalsOn = readSetting('predicted');
		if (predViewEl) predViewEl.checked = predRivalsOn;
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
		cleanCareerView = settingDefault('cleanRender');
		if (careerCleanEl) careerCleanEl.checked = cleanCareerView;
		trailRivalsOn = settingDefault('trails');
		if (trailViewEl) trailViewEl.checked = trailRivalsOn;
		predRivalsOn = settingDefault('predicted');
		if (predViewEl) predViewEl.checked = predRivalsOn;
		setViewMode(settingDefault('view'));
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
	const preset = allPresets().find(entry => entry.id === id);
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
if (modeCompareBtnEl) modeCompareBtnEl.addEventListener('click', openModeCompare);
if (modeCompareCloseEl) modeCompareCloseEl.addEventListener('click', closeModeCompare);
window.addEventListener('keydown', event => {
	if (event.key !== 'Escape' || !modeComparePanelEl || modeComparePanelEl.hidden) return;
	if (event.preventDefault) event.preventDefault();
	if (event.stopImmediatePropagation) event.stopImmediatePropagation();
	closeModeCompare();
});
if (modeComparePlayEl) modeComparePlayEl.addEventListener('click', playCompareChoice);
if (modeCompareSaveEl) modeCompareSaveEl.addEventListener('click', copyCompareChoiceAsPreset);
if (modeCompareTablesEl) modeCompareTablesEl.addEventListener('click', event => {
	const target = event.target;
	const toggle = target && target.closest ? target.closest('[data-compare-toggle]') : null;
	if (toggle) {
		const parts = toggle.getAttribute('data-compare-toggle').split(':');
		if (parts.length !== 3) return;
		const type = parts[0], id = parts[1], key = parts[2];
		const entry = compareEntry(type, id);
		if (!entry) return;
		const draftKey = compareKey(type, id);
		const draft = compareDrafts[draftKey] || (compareDrafts[draftKey] = {});
		const current = compareEffective(entry, type, compareBaseValues())[key];
		draft[key] = !Boolean(current);
		refreshModeCompareUi();
		return;
	}
	const pick = target && target.closest ? target.closest('[data-compare-choice]') : null;
	if (!pick) return;
	const parts = pick.getAttribute('data-compare-choice').split(':');
	if (parts.length !== 2) return;
	compareChoice = { type: parts[0], id: parts[1] };
	refreshModeCompareUi();
});
