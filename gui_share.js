/*
 * Link and share plumbing: copy the replay or bot url, load state from the link and the search params, and the copy-only decision history.
 *
 * Part of the gui family (0.5 plan): a flat global script, no IIFE, no build,
 * file:// friendly. Loaded by index.html; nothing here is exported per file.
 */

'use strict';

function copyUrlText(text, btn, label) {
	hideCopyText();
	const fallback = () => {
		gameLinkEl.value = text;
		gameLinkEl.hidden = false;
		gameLinkEl.focus();
		gameLinkEl.select();
	};
	const clipboard = navigator.clipboard;
	if (!clipboard) { fallback(); return; }
	clipboard.writeText(text).then(() => {
		btn.textContent = 'copied ✓';
		setTimeout(() => { btn.textContent = label; }, 1600);
	}, fallback);
}

function hideCopyText() {
	gameLinkEl.hidden = true;
	gameLinkEl.value = '';
}

function copyLink() {
	if (careerRule()) {
		copyCareerActions();
		return;
	}
	if (routeRule() && (armed || aiming)) predictShot();
	const slot = activeSlotIndex();
	if (slot > 0) {
		const hash = bot.rivalLink(game.seed, scene.trade.speed, slot - 1,
			game.gravityScale, game.forceScale, game.spaceWearScale, game.harvestTick);
		if (!hash) return;
		copyUrlText(location.href.split('#')[0] + '#' + hash, gameCopyBtn, 'copy replay');
		return;
	}
	const url = location.href.split('#')[0] + '#' + GravityGame.encodeLink({
		seed: game.seed,
		rate: scene.trade.speed,
		rule: game.rule,
		bot: game.bot,
		player: game.player,
		cheat: game.cheat,
		periodic: game.periodic,
		endless: game.endless,
		freeFly: game.freeFly,
		precalc: cargoSim.precalc,
		gpu: cargoSim.precalcBuilder === 'gpu',
		gravityScale: game.gravityScale,
		forceScale: game.forceScale,
		spaceWearScale: game.spaceWearScale,
		padScale: game.padScale,
		rotScale: game.rotScale,
		payScale: game.payScale,
		harvestTick: game.harvestTick,
		giftAll: game.giftAll,
		giftBot: game.giftBot,
		giftHuman: game.giftHuman,
		auction: game.auction,
		shots: game.shots,
		visited: routeRule() ? routePlan.visits : cargoSim.visitedCount,
		steps: scoreSteps(),
		length: routeRule() ? routePlan.length : maxDistRule() ? slotScore(0) : undefined
	});
	copyUrlText(url, gameCopyBtn, 'copy replay');
}

function rivalCopyIndex() {
	const slot = activeSlotIndex();
	return slot > 0 ? slot - 1 : 0;
}

function copyBotLink() {
	if (careerRule() || bot.count === 0) return;
	const rIdx = rivalCopyIndex();
	if (bot.rivals[rIdx].shots.length === 0) return;
	const hash = bot.rivalLink(game.seed, scene.trade.speed, rIdx, game.gravityScale, game.forceScale,
		game.spaceWearScale, game.harvestTick);
	if (!hash) return;
	const url = location.href.split('#')[0] + '#' + hash;
	copyUrlText(url, botCopyBtn, 'copy rival');
}

function selectedBotActors() {
	const actors = [];
	if (slotIsBot(0)) actors.push(GravityBot.PLAYER_INDEX);
	for (let i = 0; i < bot.count; i++) {
		if (slotIsBot(i + 1)) actors.push(i);
	}
	return actors;
}

function botLogHeader(actors) {
	const names = actors.map(i => i === GravityBot.PLAYER_INDEX ? 'YOU' : 'R' + (i + 1));
	return game.rule + ' · ' + game.bot + ' · ' + bot.count + ' rivals · seed ' +
		game.seed + ' · t+ ' + (game.clockSteps * DT).toFixed(1) +
		' s (step ' + game.clockSteps + ') · sky ×' + scene.trade.rate +
		' · g ×' + gravityScale.toFixed(2) + ' · force ×' + forceScale.toFixed(2) +
		(careerRule() ? ' · space wear ×' + spaceWearScale.toFixed(2) +
			' · pads ×' + padScale.toFixed(2) + ' · rot ×' + rotScale.toFixed(2) +
			' · pay ×' + payScale.toFixed(2) : '') +
		' · ' + (cargoSim.fieldStatic ? 'planets · static · lists on' : 'ports · moving · lists off') +
		(endlessMode ? ' · endless'
			: (periodicMode ? ' · fft' + (gpuEngineMode ? ' · gpu grid' : '')
				: (cargoSim.precalc ? (gpuEngineMode ? ' · gpu grid' : ' · pg') : ''))) +
		(careerRule() && careerPaused ? ' · world clock paused' : '') +
		' · checked bots: ' + (names.length ? names.join(', ') : 'none');
}

const CAREER_SHARED_ACTIONS = new Set(['playerCount', 'universe', 'source', 'gravity', 'scales', 'difficulty']);

function careerLogRow(step, name, event, detail) {
	return '[' + step + ' · t+' + (step * DT).toFixed(1) + 's] ' + name + ' ' + event +
		(detail ? ' · ' + detail : '');
}

function careerLogEvent(entry) {
	const [step, slot, event, detail, a, b] = entry;
	let motion = '';
	if (event === 'fire') motion = ' · angle ' + b.toFixed(3);
	if (event === 'burn') motion = ' · angle ' + b.toFixed(3) + ' · flight step ' + a;
	if (event === 'land' && b !== END_IMPACT) motion = ' · ' + (b === END_EXIT ? 'left the map' : 'flight limit');
	return careerLogRow(step, careerEventRowName(slot), event, detail + motion);
}

function careerLogAction(entry) {
	const { step, slot, type, act, ...args } = entry;
	const detail = Object.entries(args).map(([key, value]) => key + '=' + value).join(' ');
	return careerLogRow(step, CAREER_SHARED_ACTIONS.has(type) ? 'world' : slotName(slot), act || type, detail);
}

function careerLogText(actors) {
	const slots = actors.map(index => index === GravityBot.PLAYER_INDEX ? 0 : index + 1);
	const start = careerRecording.record.start;
	const first = start.state.clock.clockSteps;
	const lines = [
		'gravity cargo · career actions and bot decisions',
		'career · ' + start.bot + ' · ' + (start.seats.length - 1) + ' rivals · seed ' + start.seed +
			' · steps ' + first + '–' + game.clockSteps + (careerPaused ? ' · world clock paused' : ''),
		'checked players: ' + slots.map(slotName).join(', ')
	];
	if (careerRecording.restored) lines.push('restored run · earlier history was not recorded');
	lines.push('opening · mask ' + start.state.mask + ' · rate ' + start.rate +
		' · ' + (start.source === MODE_PLANETS ? 'planets' : 'ports') +
		' · g/f/w/p/r/y ' + start.gs + '/' + start.fs + '/' + start.ws + '/' +
			(start.ps ?? 1) + '/' + (start.rs ?? 1) + '/' + (start.ys ?? 1) +
		(start.ht ? ' · stay-pay' : '') +
		(start.fft ? ' · fft' : '') +
		(start.gpu ? ' · gpu grid' : (start.pg ? ' · pg' : '')) +
		(start.state.market.permanentCorruption ? ' · entrenched corruption' : '') +
		(start.cheat ? ' · ' + start.cheat : ''));
	for (const slot of slots) {
		if (slot >= start.seats.length) continue;
		const controller = start.state.run.slots[slot] === PLAYER_BOT ? 'bot' : 'human';
		lines.push(careerLogRow(first, slotName(slot), careerRecording.restored ? 'resume' : 'start',
			'HQ P' + start.seats[slot] + ' · ' + controller));
	}
	const entries = careerHistory.filter(entry => Array.isArray(entry)
		? slots.includes(entry[1]) || entry[1] === CAREER_WORLD_SLOT
		: (slots.includes(entry.slot) || CAREER_SHARED_ACTIONS.has(entry.type)) &&
			entry.type !== 'fireQueued' && entry.type !== 'bookTrace');
	entries.sort((a, b) => (a.step ?? a[0]) - (b.step ?? b[0]));
	for (const entry of entries) lines.push(Array.isArray(entry) ? careerLogEvent(entry) : careerLogAction(entry));
	lines.push('', 'Current state:');
	for (const state of bot.traceHeaders(game.clockSteps, actors)) lines.push(state);
	return lines.join('\n');
}

function copyBotLog() {
	if (!game.on || replay.on || careerActionReplay.active) return;
	const actors = selectedBotActors();
	if (!actors.length) return;
	const text = careerRule() ? careerLogText(actors) : bot.decisionLog(game.clockSteps, botLogHeader(actors), actors);
	copyUrlText(text, botLogBtn, 'copy bot log');
}

function loadLink(hash = location.hash) {
	if (!GravityGame.isGameLink(hash)) return false;
	const params = new URLSearchParams(String(hash).replace(/^#/, ''));
	const pgParam = params.has('pg') ? params.get('pg') : null;
	if (pgParam !== null && pgParam !== '0' && pgParam !== '1') {
		linkNote = 'invalid precalc field flag';
		refreshGameUi();
		return false;
	}
	const wantPg = pgParam === '1';
	const gpuParam = params.has('gpu') ? params.get('gpu') : null;
	if (gpuParam !== null && gpuParam !== '0' && gpuParam !== '1') {
		linkNote = 'invalid GPU builder flag';
		refreshGameUi();
		return false;
	}
	/* the gpu/pg/fft coupling is validated by GravityGame.decodeLink below
	 * (the builder rides the classic grid or the periodic FFT) */
	const wantGpu = gpuParam === '1';
	const movieText = params.get('replay');
	if (movieText !== null) {
		const movie = CareerReplay.decode(movieText);
		loadingUrl = true;
		const ok = Boolean(movie && (pgParam === null || Boolean(movie.start.pg) === wantPg) &&
			(gpuParam === null || Boolean(movie.start.gpu) === wantGpu) &&
			startCareerReplay(movie, true));
		loadingUrl = false;
		if (!ok) {
			linkNote = 'invalid career replay';
			refreshGameUi();
			return false;
		}
		syncSeedUrl(true);
		refreshPresetUi();
		return true;
	}
	const endlessText = params.get('esave');
	if (endlessText !== null) {
		if (wantPg || wantGpu) {
			linkNote = wantPg ? 'precalc field unavailable with endless map'
				: 'GPU builder unavailable with endless map';
			refreshGameUi();
			return false;
		}
		const record = EndlessSave.decode(endlessText);
		loadingUrl = true;
		const ok = Boolean(record && startEndlessRunRecord(record));
		loadingUrl = false;
		if (!ok) {
			linkNote = 'invalid endless run save';
			refreshGameUi();
			return false;
		}
		syncSeedUrl(true);
		refreshPresetUi();
		return true;
	}
	const link = GravityGame.decodeLink(hash);
		if (!link || (link.endless && link.precalc)) {
			linkNote = game.on ? 'invalid game link' : 'invalid link · back to lab';
			refreshGameUi();
			refreshPresetUi();
			return false;
		}
		if (link.gpu && RULES[link.rule] && RULES[link.rule].maxDist) {
			linkNote = 'GPU builder unavailable in max-distance trials';
			refreshGameUi();
			refreshPresetUi();
			return false;
		}
	loadingUrl = true;
	clearMapField();
	setTopologyMode(link.endless ? 'endless' : (link.periodic ? 'fft' : 'normal'), false);
	setGpuEngineMode(Boolean(link.gpu), false);
	setPrecalcMode(Boolean(link.precalc), false);
	game.planetUniverse = 0;
	game.playerCount = 0;
	game.startMode = GravityGame.START_PLANET;
	syncStartRadios();
	if (permanentCorruptionEl) permanentCorruptionEl.checked = false;
	if (expFleetEl) expFleetEl.checked = true;
	if (expExplorerEl) expExplorerEl.checked = false;
	game.explorerRoster = false;
	/* careerAdv auction is enabled by default (0.8.21); hash links may also
	 * carry an explicit au flag */
	game.auction = link.rule === RULE_CAREER_ADV ? link.auction !== false : link.auction === true;
	if (expAuctionEl) expAuctionEl.checked = game.auction;
	/* fog and atmospheres (0.8.21 §4/§5) default on in careerAdv, opt-in in
	 * classic career; hash links may carry explicit fg / at flags */
	game.fog = link.rule === RULE_CAREER_ADV ? link.fog !== false : link.fog === true;
	if (expFogEl) expFogEl.checked = game.fog;
	game.atmos = link.rule === RULE_CAREER_ADV ? link.atmos !== false : link.atmos === true;
	GravityGame.setAtmosphereRule(game.atmos);
	if (expAtmosEl) expAtmosEl.checked = game.atmos;
	/* OBS-dt continuous observation (0.8.21 §7): same rule-keyed default */
	game.obsDt = link.rule === RULE_CAREER_ADV ? link.obsDt !== false : link.obsDt === true;
	GravityGame.setObsDtRule(game.obsDt);
	if (expObsDtEl) expObsDtEl.checked = game.obsDt;
	/* the two economy settings, before the run seeds its commercial rails */
	GravityGame.setNegativeBalanceLaunch(link.negativeBalance === true);
	if (expNegativeEl) expNegativeEl.checked = GravityGame.negativeBalanceLaunchOn();
	GravityGame.setRandomCommercial(link.randomCommercial === true);
	if (expRandomCommercialEl) expRandomCommercialEl.checked = GravityGame.randomCommercialOn();
	/* the practice profile, before the run starts its one company */
	game.freeFly = link.freeFly === true;
	GravityGame.setFreeFly(game.freeFly);
	game.chars = null;
	scene.setSpeed(link.rate);
	setExperimentScales(link.gravityScale, link.forceScale, link.harvestTick,
		link.spaceWearScale, link.padScale, link.rotScale, link.payScale);
	setGiftBudgets(link.giftAll, link.giftBot, link.giftHuman);
	startGame(link.seed, true, link.rule, link.bot, link.player, link.cheat);
		setSource(MODE_PLANETS, true);
		if (link.shots.length > 0) startReplay(link.shots, link.end, link.length);
		loadingUrl = false;
		refreshMapsUi();
		syncSeedUrl(true);
		refreshPresetUi();
		return true;
	}

/* `universe=` and `players=` are the two numbers the scoreboard edits, and a
 * url that carries them boots the map it describes (`syncSeedUrl` writes both
 * from the live state). Each is refused when out of range, like a bad seed. */
function readUniverseParam(params) {
	if (!params.has('universe')) return true;
	const count = Number(params.get('universe'));
	if (!Number.isInteger(count) || count < PLANET_UNIVERSE_MIN || count > planetUniverseCap()) {
		return false;
	}
	/* the scoreboard's number, which `startGame` keeps across a restart */
	game.planetUniverse = count;
	initPlanetUniverse(count);
	return true;
}

function readPlayersParam(params, rule) {
	if (!params.has('players') || (RULES[rule] && RULES[rule].solo)) return true;
	const count = Number(params.get('players'));
	if (!Number.isInteger(count) || count < 1 || count > MAX_PLAYERS) return false;
	game.playerCount = count;
	return true;
}

/* 0.7.47 WS5: a career address may name its start mode; anything else is
 * refused rather than silently falling back to a mode the link did not ask for. */
function readStartParam(params, rule) {
	if (!params.has('start') || !GravityGame.ruleIsCareer(rule) || rule === RULE_CAREER_ADV) {
		game.startMode = GravityGame.START_PLANET;
		return true;
	}
	const mode = params.get('start');
	if (!GravityGame.START_MODES[mode]) return false;
	game.startMode = mode;
	return true;
}

/* start-gift budgets `ga`/`gb`/`gh`: whole cr in 0..GIFT.budgetMax, absent = 0 */
function readUrlGifts(params) {
	const out = [0, 0, 0];
	const keys = ['ga', 'gb', 'gh'];
	for (let i = 0; i < keys.length; i++) {
		if (!params.has(keys[i])) continue;
		const value = Number(params.get(keys[i]));
		if (!Number.isInteger(value) || value < 0 || value > GravityGame.GIFT.budgetMax) return null;
		out[i] = value;
	}
	return out;
}

function readUrlScale(params, name, min, max) {
	if (!params.has(name)) return 1;
	const value = Number(params.get(name));
	if (!Number.isFinite(value) || value < min || value > max) return null;
	return Math.round(value * 100) / 100;
}

/* the practice panel (0.8.22 §6): a link carries every knob that changes the
 * field, so two links either fly the same practice or are refused whole */
const PRACTICE_PANEL_BOUNDS = {
	far: [0, 2], fad: [0, 2], fgw: [0, 6], fim: [0.2, 2], ftc: [0.2, 4]
};
const PRACTICE_PANEL_FIELDS = {
	far: 'atmosR', fad: 'atmosD', fgw: 'gasWorlds', fim: 'impPower', ftc: 'tankCap'
};

function readUrlPracticePanel(params) {
	/* the fog row rides the remembered gameplay settings: a link that names
	 * fog keys wins, a plain open keeps what the player left set */
	const out = { atmosR: 1, atmosD: 1, gasWorlds: 2, allAtmos: true,
		impPower: 1, tankCap: 1, speedWear: false, uncappedSpeed: false, precalc: false, stars: true,
		fog: readSetting('ffFog'), fogR: readSetting('ffFogR'),
		fogBrush: readSetting('ffFogBrush'), fogShow: readSetting('ffFogShow'),
		fogSat: readSetting('ffFogSat'), fogRefog: readSetting('ffFogRefog') };
	for (const key in PRACTICE_PANEL_BOUNDS) {
		if (!params.has(key)) continue;
		const value = Number(params.get(key));
		const bounds = PRACTICE_PANEL_BOUNDS[key];
		if (!Number.isFinite(value) || value < bounds[0] || value > bounds[1]) return null;
		if (key === 'fgw') {
			if (!Number.isInteger(value)) return null;
			out.gasWorlds = value;
		} else out[PRACTICE_PANEL_FIELDS[key]] = Math.round(value * 100) / 100;
	}
	const allAtmos = readUrlBool(params, 'faa', true);
	if (allAtmos === null) return null;
	out.allAtmos = allAtmos;
	const speedWear = readUrlBool(params, 'fwear', false);
	if (speedWear === null) return null;
	out.speedWear = speedWear;
	const uncappedSpeed = readUrlBool(params, 'fcap', false);
	if (uncappedSpeed === null) return null;
	out.uncappedSpeed = uncappedSpeed;
	const precalc = readUrlBool(params, 'fpc', false);
	if (precalc === null) return null;
	out.precalc = precalc;
	const stars = readUrlBool(params, 'fst', true);
	if (stars === null) return null;
	out.stars = stars;
	/* the fog row (0.8.22 fog modes): mask fog is a classic-grid law, so a
	 * link that asks for it without `&pg=1` on a classic field is refused whole */
	const fog = params.get('ffog');
	if (fog !== null && fog !== 'object' && fog !== 'mask') return null;
	if (fog === 'mask' && !(readUrlBool(params, 'pg', false) &&
			!readUrlBool(params, 'fft', false) && !readUrlBool(params, 'endless', false))) return null;
	if (fog !== null) out.fog = fog;
	if (params.has('ffr')) {
		const radius = Number(params.get('ffr'));
		if (!Number.isFinite(radius) || radius < 60 || radius > 600) return null;
		out.fogR = Math.round(radius / 10) * 10;
	}
	const fogBrush = readUrlBool(params, 'ffbs', out.fogBrush);
	if (fogBrush === null) return null;
	out.fogBrush = fogBrush;
	const fogShow = readUrlBool(params, 'ffhs', out.fogShow);
	if (fogShow === null) return null;
	out.fogShow = fogShow;
	const fogSat = readUrlBool(params, 'ffsat', out.fogSat);
	if (fogSat === null) return null;
	out.fogSat = fogSat;
	const fogRefog = readUrlBool(params, 'ffrf', out.fogRefog);
	if (fogRefog === null) return null;
	out.fogRefog = fogRefog;
	return out;
}

function readUrlBool(params, name, def) {
	if (!params.has(name)) return def;
	const raw = params.get(name);
	if (raw === '1' || raw === 'true') return true;
	if (raw === '0' || raw === 'false') return false;
	return null;
}

function loadSearchParams() {
	const search = location.search || '';
	if (!search || search === '?') return false;
	const params = new URLSearchParams(search);
	const viewParam = params.get('view');
	if (VIEW_MODES.includes(viewParam)) {
		loadingUrl = true;
		setViewMode(viewParam);
		loadingUrl = false;
	}
	const pgFlag = readUrlBool(params, 'pg', false);
	const gpuFlag = readUrlBool(params, 'gpu', false);
	if (pgFlag === null) {
		linkNote = 'invalid precalc field flag';
		refreshGameUi();
		return false;
	}
	if (gpuFlag === null) {
		linkNote = 'invalid GPU builder flag';
		refreshGameUi();
		return false;
	}
	/* the gpu/pg/fft coupling is checked with the resolved topology below */
	/* a saved map is a local file, not a shareable seed: it wins over the rest */
	if (params.has('map')) return loadSavedMapParam(params);
	if (!hasUrlGameHint(search)) return false;
	const fftFlag = readUrlBool(params, 'fft', false);
	if (fftFlag === null) return false;
	const endlessFlag = readUrlBool(params, 'endless', false);
	if (endlessFlag === null) return false;
	const topoEndless = endlessFlag === true;
	const topoFft = topoEndless ? false : (fftFlag === true);
	const exp = GravityGame.EXPERIMENT;
	const gsNum = readUrlScale(params, 'gs', exp.gravityMin, exp.gravityMax);
	const fsNum = readUrlScale(params, 'fs', exp.forceMin, exp.forceMax);
	const wsNum = readUrlScale(params, 'ws', exp.spaceWearMin, exp.spaceWearMax);
	const psNum = readUrlScale(params, 'ps', exp.padMin, exp.padMax);
	const rsNum = readUrlScale(params, 'rs', exp.rotMin, exp.rotMax);
	const ysNum = readUrlScale(params, 'ys', exp.payMin, exp.payMax);
	if (gsNum === null || fsNum === null || wsNum === null ||
		psNum === null || rsNum === null || ysNum === null) return false;
	const htFlag = readUrlBool(params, 'ht', false);
	const pcFlag = readUrlBool(params, 'pc', false);
	const afFlag = readUrlBool(params, 'af', true);
	const nbFlag = readUrlBool(params, 'nb', false);
	const rcFlag = readUrlBool(params, 'rc', false);
	const ffFlag = readUrlBool(params, 'ff', false);
	const ffPanel = readUrlPracticePanel(params);
	const engine = Number(params.get('fengine') ?? ENDLESS_EXPLORER.ffEngine);
	const drag = readUrlScale(params, 'fdrag', 0, 4);
	if ((engine !== 2 && engine !== 3) || drag === null) return false;
	const erFlag = readUrlBool(params, 'er', false);
	const auRaw = params.has('au') ? readUrlBool(params, 'au', false) : undefined;
	const fgRaw = params.has('fg') ? readUrlBool(params, 'fg', false) : undefined;
	const atRaw = params.has('at') ? readUrlBool(params, 'at', false) : undefined;
	const odRaw = params.has('od') ? readUrlBool(params, 'od', false) : undefined;
	if (htFlag === null || pcFlag === null || afFlag === null || nbFlag === null ||
		rcFlag === null || ffFlag === null || ffPanel === null || erFlag === null ||
		auRaw === null || fgRaw === null || atRaw === null || odRaw === null) return false;
	const gifts = readUrlGifts(params);
	if (!gifts) return false;
	const modeParam = params.get('mode');
	const gameParam = params.get('game');
	/* `mode=freefly` is the practice written as a mode (the radio and the
	 * stored setting use it): the rule underneath is the career, and the
	 * profile arrives with it even when `ff` is missing */
	const freeFlyParam = modeParam === MODE_FREEFLY;
	const modeRule = freeFlyParam ? RULE_CAREER : (modeParam && RULES[modeParam] ? modeParam : null);
	const hasCareerScale = params.has('ht') || params.has('pc') || params.has('nb') ||
		params.has('rc') || params.has('ff') || params.has('af') ||
		params.has('far') || params.has('fad') || params.has('fgw') ||
		params.has('faa') || params.has('fst') || params.has('fwear') || params.has('fcap') ||
		params.has('er') || params.has('au') || params.has('fg') || params.has('at') || params.has('cheat') || params.has('ws') ||
		params.has('ps') || params.has('rs') || params.has('ys') ||
		params.has('ga') || params.has('gb') || params.has('gh');
	const shouldGame = modeParam === 'game' || gameParam === '1' || modeRule !== null ||
		params.has('rule') || params.has('seed') || params.has('rate') || params.has('bot') ||
		hasCareerScale;
	const seedStr = params.get('seed');
	const seedNum = seedStr !== null ? Number(seedStr) : tradeSim.seed;
	if (seedStr !== null && (!Number.isInteger(seedNum) || seedNum < 1 || seedNum > 0xffffffff)) return false;
	const rateStr = params.get('rate');
	const speedStr = rateStr !== null ? rateStr : params.get('speed');
	const rateNum = speedStr !== null ? Number(speedStr) : scene.trade.speed;
	if (speedStr !== null && (!Number.isFinite(rateNum) || rateNum < 0.5 || rateNum > 12)) return false;
	const sourceStr = params.get('src') || params.get('source');
	const effectiveFft = !topoEndless && (topoFft || (!params.has('fft') && !params.has('endless') && (modeRule === RULE_CAREER_ADV ||
		(modeRule && RULES[modeRule] && RULES[modeRule].maxDist) ||
		params.get('rule') === RULE_CAREER_ADV)));
	const effectiveEndless = topoEndless;
	const targetCap = effectiveFft ? PLANETS : PLANET_UNIVERSE_MAX;
	if (params.has('universe')) {
		const uCount = Number(params.get('universe'));
		if (!Number.isInteger(uCount) || uCount < PLANET_UNIVERSE_MIN || uCount > targetCap) {
			return false;
		}
	}
	if (modeParam === PLAY_LAB || !shouldGame) {
		const hadField = Boolean(PlanetGravity.armed());
		const topologyChanged = periodicMode !== topoFft || endlessMode !== effectiveEndless;
		loadingUrl = true;
		clearMapField();
		setTopologyMode(effectiveEndless ? 'endless' : (topoFft ? 'fft' : 'normal'), false);
		if (!params.has('universe')) {
			game.planetUniverse = 0;
			initPlanetUniverse(planetUniverseDefault(PLAY_LAB));
		} else if (!readUniverseParam(params)) {
			loadingUrl = false;
			return false;
		}
		stopGame();
		if (permanentCorruptionEl) permanentCorruptionEl.checked = false;
		if (expFleetEl) expFleetEl.checked = afFlag;
		/* no career on this link: the credit rule is inert and the rail roll
		 * follows the world, so both fall back to off with the rest */
		GravityGame.setNegativeBalanceLaunch(false);
		if (expNegativeEl) expNegativeEl.checked = false;
		GravityGame.setRandomCommercial(false);
		if (expRandomCommercialEl) expRandomCommercialEl.checked = false;
		/* no career on this link: the practice profile is inert with the rest */
		GravityGame.setFreeFly(false);
		game.freeFly = false;
		/* a lab boot carries no practice: the panel goes with the profile —
		 * the fog row keeps the remembered state for the next practice */
		setPracticePanel(1, 1, 2, true, false);
		setPracticeFog(readSetting('ffFog'), readSetting('ffFogR'), readSetting('ffFogBrush'),
			readSetting('ffFogShow'), readSetting('ffFogSat'), false);
		fogRefogOn = Boolean(readSetting('ffFogRefog'));
		if (ffFogRefogEl) ffFogRefogEl.checked = fogRefogOn;
		if (expExplorerEl) expExplorerEl.checked = false;
		game.explorerRoster = false;
		if (expAuctionEl) expAuctionEl.checked = false;
		if (expAtmosEl) expAtmosEl.checked = false;
		game.auction = false;
		game.fog = false;
		game.atmos = false;
		GravityGame.setAtmosphereRule(false);
		setExperimentScales(gsNum, fsNum, false, wsNum, psNum, rsNum, ysNum);
		setGiftBudgets(gifts[0], gifts[1], gifts[2]);
		if (seedNum !== tradeSim.seed || topologyChanged) {
			scene.reset(seedNum);
			clearCargo();
			applyPlanetUniverse();
			attachWorld();
		} else if (hadField || params.has('universe')) {
			applyPlanetUniverse();
			attachWorld();
			cargoSim.refreshField();
			syncPlanetGravity();
		}
		applyTradeView();
		if (sourceStr === 'ports' || sourceStr === 'port') setSource(MODE_PORTS);
		else setSource(MODE_PLANETS);
		if (speedStr !== null) scene.setSpeed(rateNum);
		else scene.setSpeed(scene.trade.speedDefault);
		loadingUrl = false;
		refreshMapsUi();
		refreshGameUi();
		syncSeedUrl(true);
		refreshPresetUi();
		return true;
	}
	if (!shouldGame) return false;
	let ruleStr = params.get('rule');
	const botStr = params.get('bot');
	const playerStr = params.get('player') || params.get('you');
	if (ruleStr !== null && !RULES[ruleStr]) return false;
	if (!ruleStr && modeRule) ruleStr = modeRule;
	if (!ruleStr && hasCareerScale) ruleStr = RULE_CAREER;
	if (!ruleStr) ruleStr = RULE_TOUR;
	if (topoFft && ruleStr === RULE_ROUTE) {
		linkNote = 'route length unavailable with periodic FFT';
		refreshGameUi();
		return false;
	}
	if (effectiveEndless && ruleStr === RULE_ROUTE) {
		linkNote = 'route length unavailable with endless map (no exit boundary)';
		refreshGameUi();
		return false;
	}
	if (effectiveEndless && RULES[ruleStr] && RULES[ruleStr].maxDist) {
		linkNote = 'endless map unavailable in max-distance trials (fixed strip map)';
		refreshGameUi();
		return false;
	}
	if (effectiveEndless && GravityGame.ruleIsCareer(ruleStr) && !(ffFlag || freeFlyParam)) {
		linkNote = 'endless map is available in free-fly practice only';
		refreshGameUi();
		return false;
	}
	if (botStr !== null && !(botStr in GravityGame.BOTS)) return false;
	if (playerStr !== null && !(playerStr in GravityGame.PLAYER_TYPES)) return false;
	const cheatStr = params.get('cheat');
	if (cheatStr !== null && !(GravityGame.ruleIsCareer(ruleStr) && GravityGame.CHEATS[cheatStr])) return false;
	/* rival characters (0.8.2): a malformed override rejects the whole link
	 * with a visible note — never shifted slots or silent truncation */
	let charsStr = params.get('chars');
	if (charsStr !== null && !GravityBot.parseCharacterCast(charsStr,
		note => { linkNote = note; })) {
		refreshGameUi();
		return false;
	}
	game.chars = charsStr;
	const prevPeriodic = periodicMode;
	const prevEndless = endlessMode;
	const prevPrecalc = precalcMode;
	const prevGpu = gpuEngineMode;
	const wantPeriodic = !effectiveEndless && (((RULES[ruleStr] && RULES[ruleStr].maxDist) || ruleStr === RULE_CAREER_ADV) &&
		!params.has('fft') && !params.has('endless') ? true : topoFft);
	const wantEndless = effectiveEndless;
	if (pgFlag && (wantPeriodic || wantEndless || (RULES[ruleStr] && RULES[ruleStr].maxDist))) {
		linkNote = wantEndless ? 'precalc field unavailable with endless map'
			: (RULES[ruleStr] && RULES[ruleStr].maxDist)
				? 'precalc field unavailable in max-distance trials'
				: 'precalc field unavailable with periodic FFT';
		refreshGameUi();
		return false;
	}
	/* &gpu=1 rides the classic grid (&pg=1) or the periodic FFT (&fft=1);
	 * endless and max-distance runs never request the builder */
	if (gpuFlag && !pgFlag && (wantEndless || !wantPeriodic ||
		(RULES[ruleStr] && RULES[ruleStr].maxDist))) {
		linkNote = 'invalid GPU builder flag';
		refreshGameUi();
		return false;
	}
	loadingUrl = true;
	const isCareerUrl = GravityGame.ruleIsCareer(ruleStr);
	game.freeFly = isCareerUrl && (ffFlag || freeFlyParam);
	GravityGame.setFreeFly(game.freeFly);
	setTopologyMode(wantEndless ? 'endless' : (wantPeriodic ? 'fft' : 'normal'), false);
	setGpuEngineMode(gpuFlag, false);
	setPrecalcMode(pgFlag, false);
	if (!params.has('universe')) {
		game.planetUniverse = 0;
	} else if (!readUniverseParam(params)) {
		setTopologyMode(prevEndless ? 'endless' : (prevPeriodic ? 'fft' : 'normal'), false);
		setGpuEngineMode(prevGpu, false);
		setPrecalcMode(prevPrecalc, false);
		loadingUrl = false;
		return false;
	}
	/* a roster the url names replaces whatever the previous run left set */
	game.playerCount = 0;
	if (!readPlayersParam(params, ruleStr) || !readStartParam(params, ruleStr)) {
		setTopologyMode(prevEndless ? 'endless' : (prevPeriodic ? 'fft' : 'normal'), false);
		setGpuEngineMode(prevGpu, false);
		setPrecalcMode(prevPrecalc, false);
		loadingUrl = false;
		return false;
	}
	syncStartRadios();
	clearMapField();
	if (permanentCorruptionEl) permanentCorruptionEl.checked = isCareerUrl && pcFlag;
	if (expFleetEl) expFleetEl.checked = afFlag;
	/* the two economy settings are career laws; set them before the run seeds
	 * its commercial rails */
	GravityGame.setNegativeBalanceLaunch(isCareerUrl && nbFlag);
	if (expNegativeEl) expNegativeEl.checked = GravityGame.negativeBalanceLaunchOn();
	GravityGame.setRandomCommercial(isCareerUrl && rcFlag);
	if (expRandomCommercialEl) expRandomCommercialEl.checked = GravityGame.randomCommercialOn();
	/* the practice profile, before the run starts its one company; its panel
	 * keys only mean something inside a practice, so a half-carrying link is
	 * read whole or refused above */
	game.freeFly = isCareerUrl && (ffFlag || freeFlyParam);
	GravityGame.setFreeFly(game.freeFly);
	const expedition = effectiveEndless && game.freeFly;
	if (expedition) {
		practiceEngine = engine;
		setAtmosDrag(params.has('fdrag') ? drag : ENDLESS_EXPLORER.atmosDrag, false);
		if (!params.has('far')) ffPanel.atmosR = ENDLESS_EXPLORER.ffAtmosR;
		if (!params.has('fad')) ffPanel.atmosD = ENDLESS_EXPLORER.ffAtmosD;
		if (!params.has('fgw')) ffPanel.gasWorlds = ENDLESS_EXPLORER.ffGasWorlds;
		if (!params.has('faa')) ffPanel.allAtmos = ENDLESS_EXPLORER.ffAllAtmos;
		if (!params.has('fwear')) ffPanel.speedWear = ENDLESS_EXPLORER.ffSpeedWear;
	}
	setPracticePanel(ffPanel.atmosR, ffPanel.atmosD, ffPanel.gasWorlds,
		ffPanel.stars, false, ffPanel.allAtmos,
		ffPanel.impPower, ffPanel.tankCap, ffPanel.precalc, ffPanel.speedWear, ffPanel.uncappedSpeed);
	setPracticeFog(ffPanel.fog, ffPanel.fogR, ffPanel.fogBrush, ffPanel.fogShow, ffPanel.fogSat, false);
	fogRefogOn = Boolean(ffPanel.fogRefog);
	if (ffFogRefogEl) ffFogRefogEl.checked = fogRefogOn;
	if (expExplorerEl) expExplorerEl.checked = ruleStr === RULE_CAREER && erFlag;
	game.explorerRoster = ruleStr === RULE_CAREER && erFlag;
	const auFlag = ruleStr === RULE_CAREER_ADV
		? (auRaw === undefined ? true : auRaw)
		: (ruleStr === RULE_CAREER ? Boolean(auRaw) : false);
	game.auction = auFlag;
	if (expAuctionEl) expAuctionEl.checked = auFlag;
	/* fog of war (0.8.21 §4): careerAdv defaults on, career opts in with fg=1 */
	game.fog = ruleStr === RULE_CAREER_ADV
		? (fgRaw === undefined ? true : fgRaw)
		: (ruleStr === RULE_CAREER ? Boolean(fgRaw) : false);
	if (expFogEl) expFogEl.checked = game.fog;
	/* gas atmospheres (0.8.21 §5): careerAdv defaults on, career opts in with at=1 */
	game.atmos = ruleStr === RULE_CAREER_ADV
		? (atRaw === undefined ? true : atRaw)
		: (ruleStr === RULE_CAREER ? Boolean(atRaw) : false);
	GravityGame.setAtmosphereRule(game.atmos);
	if (expAtmosEl) expAtmosEl.checked = game.atmos;
	/* OBS-dt (0.8.21 §7): careerAdv defaults on, career opts in with od=1 */
	game.obsDt = ruleStr === RULE_CAREER_ADV
		? (odRaw === undefined ? true : odRaw)
		: (ruleStr === RULE_CAREER ? Boolean(odRaw) : false);
	GravityGame.setObsDtRule(game.obsDt);
	if (expObsDtEl) expObsDtEl.checked = game.obsDt;
	if (speedStr !== null) scene.setSpeed(rateNum);
	else scene.setSpeed(scene.trade.speedDefault);
	setExperimentScales(expedition && !params.has('gs') ? ENDLESS_EXPLORER.gravityScale : gsNum,
		fsNum, isCareerUrl && htFlag,
		wsNum, psNum, rsNum, ysNum);
	setGiftBudgets(gifts[0], gifts[1], gifts[2]);
	startGame(seedNum, rateStr !== null, ruleStr, expedition ? BOT_OFF : botStr || BOT_NORMAL,
		playerStr || (expedition ? PLAYER_BOT : PLAYER_USER),
		cheatStr || null);
	if (sourceStr === 'ports' || sourceStr === 'port') setSource(MODE_PORTS);
	else setSource(MODE_PLANETS);
	const shotsParam = params.get('shots');
	const endParam = params.get('end');
	const lenParam = params.get('len');
	if (shotsParam) {
		const fakeHash = '#game=1&seed=' + seedNum + '&rate=' + rateNum +
			'&rule=' + ruleStr + (botStr ? '&bot=' + botStr : '') +
			(fftFlag ? '&fft=1' : '') + (pgFlag ? '&pg=1' : '') + (gpuFlag ? '&gpu=1' : '') +
			'&shots=' + shotsParam + (endParam ? '&end=' + endParam : '') + (lenParam ? '&len=' + lenParam : '');
		const link = GravityGame.decodeLink(fakeHash);
		if (link && link.shots.length > 0) startReplay(link.shots, link.end, link.length);
	}
	loadingUrl = false;
	refreshMapsUi();
	syncSeedUrl(true);
	refreshPresetUi();
	return true;
}

/* Large careers copy as text when a browser address would be too long. */
function loadReplayText() {
	const input = $('replayInput');
	const note = $('replayLoadNote');
	if (!input) return;
	const text = input.value.trim();
	let ok = false;
	if (typeof CareerActions !== 'undefined' && text.startsWith(CareerActions.PREFIX)) {
		const data = CareerActions.decode(text);
		loadingUrl = true;
		ok = Boolean(data && startCareerActionsReplay(data));
		loadingUrl = false;
		if (ok) syncSeedUrl();
	} else if (text.startsWith(CareerReplay.PREFIX)) {
		const movie = CareerReplay.decode(text.slice(CareerReplay.PREFIX.length));
		loadingUrl = true;
		ok = Boolean(movie && startCareerReplay(movie, true));
		loadingUrl = false;
		if (ok) syncSeedUrl();
	} else if (text.startsWith(EndlessSave.PREFIX)) {
		const record = EndlessSave.decode(text);
		loadingUrl = true;
		ok = Boolean(record && startEndlessRunRecord(record));
		loadingUrl = false;
		if (ok) syncSeedUrl();
	} else {
		const at = text.indexOf('#');
		const hash = at >= 0 ? text.slice(at) : '#' + text.replace(/^#/, '');
		ok = loadLink(hash);
		if (ok && history.replaceState) {
			try { history.replaceState(null, '', location.href.split('#')[0] + hash); }
			catch (error) { /* Some file:// viewers do not permit history updates. */ }
			syncSeedUrl(true);
		}
	}
	if (note) note.textContent = ok ? 'replay opened' : 'not a valid replay';
}

const replayLoadButton = $('replayLoad');
if (replayLoadButton) replayLoadButton.addEventListener('click', loadReplayText);
$('careerSaveCopy').addEventListener('click', () => {
	if (careerRule()) copyCareerReplay();
});
