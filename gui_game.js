/*
 * Game session: start and stop, the career run, the fixed-step loop, bot settling, flight end and the rival settle.
 *
 * Part of the gui family (0.5 plan): a flat global script, no IIFE, no build,
 * file:// friendly. Loaded by index.html; nothing here is exported per file.
 */

'use strict';

/* the max-distance mode ship (0.8.1 §4): no pads, no career. The EMC variant
 * is a bare hull; the IMP variant carries IMP-1 and the largest stock tank,
 * fuelled full for one long burn */
function makeModeShip(rule) {
	const imp = rule === RULE_MAXDIST_IMP;
	const ship = { hold: OrbitTech.HOLDS[0], engine: null, tank: OrbitTech.TANKS[0],
		obs: OrbitTech.OBS[0], cargoTons: 0, fuelKg: 0, mass: 0 };
	if (imp) {
		ship.engine = OrbitTech.ENGINES[0];
		ship.tank = OrbitTech.TANKS[OrbitTech.TANKS.length - 1];
		ship.fuelKg = ship.tank.fuelCap;
	}
	ship.mass = OrbitTech.shipMass(ship, 0);
	return ship;
}

/* stamp the max-distance rule on every sim and arm the shared start planet:
 * no pads, every ship sits on the start planet, and the aim is locked to it
 * until the first launch (0.8.1 §3) */
function setupMaxDistRun() {
	const ret = Boolean(RULES[game.rule].returnToStart);
	const ship0 = slotModeShip[0];
	tradeSim.maxDist = true;
	tradeSim.returnToStart = ret;
	cargoSim.maxDist = true;
	cargoSim.returnToStart = ret;
	cargoSim.ship = ship0;
	cargoSim.setLaunchNetwork(null, ship0);
	cargoSim.landedBody = game.startPlanet;
	helperProbe.maxDist = true;
	helperProbe.returnToStart = ret;
	bot.probe.maxDist = true;
	bot.probe.returnToStart = ret;
	bot.exitProbe.maxDist = true;
	bot.exitProbe.returnToStart = ret;
	bot.burnShotSim.maxDist = true;
	bot.burnShotSim.returnToStart = ret;
	for (let i = 0; i < bot.count; i++) {
		const r = bot.rivals[i];
		r.sim.maxDist = true;
		r.sim.returnToStart = ret;
		r.sim.ship = slotModeShip[i + 1];
		r.sim.setLaunchNetwork(null, slotModeShip[i + 1]);
		r.sim.landedBody = game.startPlanet;
	}
	if (bot.player && bot.player.sim) {
		bot.player.sim.maxDist = true;
		bot.player.sim.returnToStart = ret;
		bot.player.sim.ship = ship0;
	}
	game.modeShip = ship0;
	aimBody = game.startPlanet;
	armed = false;
	aiming = false;
	pressing = false;
	slotAim[0].body = game.startPlanet;
	slotAim[0].armed = false;
}

/* clear the long-strip stamp from every sim and drop the mode ships. Rival
 * sims are reused across runs (`ensureRivals` only grows the roster), so a
 * max-distance run's stamps must be cleared on any path that leaves the mode,
 * not only on `stopGame` */
function clearMaxDistStamps() {
	tradeSim.maxDist = false;
	tradeSim.returnToStart = false;
	cargoSim.maxDist = false;
	cargoSim.returnToStart = false;
	helperProbe.maxDist = false;
	helperProbe.returnToStart = false;
	bot.probe.maxDist = false;
	bot.probe.returnToStart = false;
	bot.exitProbe.maxDist = false;
	bot.exitProbe.returnToStart = false;
	bot.burnShotSim.maxDist = false;
	bot.burnShotSim.returnToStart = false;
	for (let i = 0; i < bot.rivals.length; i++) {
		const r = bot.rivals[i];
		if (!r || !r.sim) continue;
		r.sim.maxDist = false;
		r.sim.returnToStart = false;
		r.sim.ship = null;
		r.sim.setLaunchNetwork(null, null);
	}
	if (bot.player && bot.player.sim) {
		bot.player.sim.maxDist = false;
		bot.player.sim.returnToStart = false;
		bot.player.sim.ship = null;
	}
	for (let s = 0; s < MAX_PLAYERS; s++) slotModeShip[s] = null;
	game.modeShip = null;
	bot.maxDistStart = -1;
}

/* the mirror of `setupMaxDistRun`: clear the long-strip stamp from every sim,
 * drop the mode ships and the run rule, and return the world to the topology's
 * own dimensions. Called from `stopGame` when a max-distance run ends, so a
 * later lab/tour run starts clean (0.8.1 §3) */
function resetMaxDistRun() {
	clearMaxDistStamps();
	game.startPlanet = -1;
	game.rule = RULE_TOUR;
	game.farthest = 0;
	game.length = 0;
	game.planetUniverse = 0;
	resetWorldSize();
	initPlanetUniverse(planetUniverseDefault(PLAY_LAB));
	tradeSim.setEmptyMask(null);
	scene.reset(tradeSim.seed, true);
	scene.settle();
	clearCargo();
	applyPlanetUniverse();
	attachWorld();
}

/* copy a finished flight's farthest record into the slot's score fields; the
 * score is the geometric maximum, or 0 when a return run did not land back
 * on the start planet (0.8.1 §1, §5) */
function recordSlotFarthest(slot, sim) {
	slotFarthest[slot] = sim.farthest;
	slotFarthestStep[slot] = sim.farthestStep;
	slotDnf[slot] = Boolean(sim.dnf);
	if (slot === 0) {
		game.farthest = sim.farthest;
		game.length = slotDnf[slot] ? 0 : sim.farthest;
	}
}

function slotScore(slot) {
	return slotDnf[slot] ? 0 : slotFarthest[slot];
}

/* ── start ── startGame, the career run start, strengths, seat plans */

function startGame(seed, fixedRate, rule, botLevel, playerType, cheat) {
	commsResetSession();
	clearPracticePreview();
	cancelCareerPlanning();
	const armedField = PlanetGravity.armed();
	if (armedField && armedField.seed !== (seed >>> 0)) clearMapField();
	careerRecordingClear();
	const wasCareer = careerRule();
	cancelCareerWait();
	for (let s = 0; s < slotTurrets.length; s++) cancelTurret(slotTurrets[s]);
	slotPaused.fill(false);
	stopReplay();
	linkNote = '';
	game.on = true;
	game.seed = seed;
	game.fixedRate = fixedRate;
	/* a run start is one of the two events allowed to re-fit the magnitude
	 * tone range (and re-sample the far border) — never the camera */
	if (typeof GravityField !== 'undefined' && GravityField.markToneFit) GravityField.markToneFit();
	if (fieldRenderer && fieldRenderer.invalidate) fieldRenderer.invalidate();
	if (rule) game.rule = rule;
	game.cheat = GravityGame.ruleIsCareer(game.rule) && GravityGame.CHEATS[cheat] ? cheat : null;
	/* the practice profile (0.8.22 §3): one company, a random field, no
	 * special worlds and no end state. The switch follows the run, so a plain
	 * career never inherits it and the specials come back with it. */
	const practice = GravityGame.ruleIsCareer(game.rule) && Boolean(game.freeFly);
	/* endless is a practice/lab topology, and a run must never start a plain
	 * career (or route/max-distance trial) on it: the mode radios and the
	 * practice switch can leave the flag on across a rule change, so the start
	 * itself is the last word */
	if (endlessMode && !practice && (GravityGame.ruleIsCareer(game.rule) ||
		game.rule === RULE_ROUTE || GravityGame.ruleIsMaxDist(game.rule))) {
		endlessMode = false;
		saveSetting('endless', false);
	}
	if (precalcMode && (periodicMode || endlessMode || GravityGame.ruleIsMaxDist(game.rule))) {
		precalcMode = false;
		saveSetting('precalc', false);
	}
	GravityGame.setFreeFly(practice);
	/* the profile's two economy settings (0.8.22 §2) ride the profile, whichever
	 * door opened it — the radio, a preset or a link. A plain career keeps the
	 * remembered toggles; a pure lab link has already reset them. */
	if (practice) openPracticeEconomy();
	GravityGame.setSpecialPlanets(!practice);
	/* the practice runs the plain seeded field (0.8.22 §4): no roster-derived
	 * lone stars, empty worlds or gas atmospheres — the practice panel's own
	 * gas-world slider is what gives a practice its atmospheres, and the
	 * atmosphere rule is on because the gas is the subject (§3.1) */
	if (practice && game.explorerRoster) {
		game.explorerRoster = false;
		if (expExplorerEl) expExplorerEl.checked = false;
	}
	if (practice && !game.atmos) {
		game.atmos = true;
		GravityGame.setAtmosphereRule(true);
		if (expAtmosEl) expAtmosEl.checked = true;
	}
	/* both ladders share their rungs, but a rung means a different pace in each:
	 * a mode switch returns to the pace that mode is balanced at */
	if (careerRule() !== wasCareer) resetPlayback();
	if (botLevel) game.bot = botLevel;
	/* 0 means "follow the difficulty level's rival count" */
	if (game.playerCount > 0) game.playerCount = Math.max(1, Math.min(MAX_PLAYERS, game.playerCount));
	/* the practice is one company: the roster is fixed at one seat */
	if (practice) game.playerCount = 1;
	/* every rule hands any slot to either the keyboard or the bot; a career's
	 * rival setting still picks how many companies share the map */
	if (playerType) {
		game.player = playerType;
		slotTypes[0] = playerType;
	} else {
		game.player = slotTypes[0];
	}
	for (let i = 0; i < rivalTypesArg.length; i++) rivalTypesArg[i] = slotTypes[i + 1];
	syncModeRadios();
	syncBotRadios();
	updateHelp(game.rule);
	game.shots.length = 0;
	game.steps = 0;
	game.clockSteps = 0;
	game.length = 0;
	game.farthest = 0;
	game.startPlanet = -1;
	slotFarthest.fill(0);
	slotFarthestStep.fill(0);
	slotDnf.fill(false);
	game.doneSteps = -1;
	resetRoutePlan();
	resetAllRouteBest();
	if (helperState.active) stopHelper();
	playerBotSyncNeeded = true;
	predGain = 0;
	GravityGame.resetMarket(game.market);
	game.market.permanentCorruption = $('permanentCorruption').checked;
	GravityGame.resetLedger(game.money);
	/* the max-distance long map (0.8.1 §2) is a world property: size every
	 * live, rival and helper sim before the trade world is rebuilt, and pick
	 * the 78-body roster before the universe is initialised */
	const maxDist = Boolean(RULES[game.rule] && RULES[game.rule].maxDist);
	if (maxDist) {
		maxDistMode = true;
		syncMaxDistSims();
	} else {
		/* a non-maxdist run never carries the long-strip stamp; rival sims are
		 * reused across runs, so clear any maxdist residue before sizing back */
		clearMaxDistStamps();
		resetWorldSize();
	}
	/* Select the new rule's universe before the trade world is rebuilt and
	 * fast-forwarded. Otherwise a career first simulates the previous 26-world
	 * map, then retires half its ports at t+07:00; ships already in flight keep
	 * route coordinates from that discarded map. */
	if (maxDist) {
		initPlanetUniverse(MAXDIST_PLANETS);
	} else if (!pendingUniverse()) {
		initPlanetUniverse(game.planetUniverse > 0 ? game.planetUniverse : planetUniverseDefault(game.rule));
	}
	tradeSim.setEmptyMask(null);
	if (scene.setStarMask) scene.setStarMask(null);
	/* a fresh world re-hides everything until the first reveal pass runs */
	if (scene.setFogMask) scene.setFogMask(null);
	fogViewKey = '';
	scene.reset(seed, true);
	scene.setGameClock(true);
	if (careerRule()) {
		/* Explorer roster (`careerAdv` or the `er=1` career toggle) derives
		 * lone stars, 50% empty worlds, and gas atmospheres before `settle()`
		 * advances `t = 0 → 420`, retiring both stars and empty worlds from
		 * `OrbitSim` trade while keeping natural planet gravity. Classic
		 * `career` derives the historical tail-empty heavy worlds. A practice
		 * is a plain field: settled worlds only, and its own gas roster from
		 * the panel (0.8.22 §6). */
		if (practiceRun()) {
			GravityGame.deriveEmptyWorlds(game.market, planetMask, planetCount, tradeSim.world);
			GravityGame.derivePracticeGas(game.market, planetMask, tradeSim.world,
				practiceGasWorlds);
			tradeSim.setEmptyMask(game.market.empty, game.market.heavy);
		} else if (careerAdvRule() || game.explorerRoster) {
			GravityGame.deriveExplorerWorlds(game.market, planetMask, tradeSim.world);
			tradeSim.setEmptyMask(game.market.nonTrade, game.market.nonTrade);
			if (scene.setStarMask) scene.setStarMask(game.market.star);
		} else {
			GravityGame.deriveEmptyWorlds(game.market, planetMask, planetCount, tradeSim.world);
			tradeSim.setEmptyMask(game.market.empty, game.market.heavy);
		}
	}
	scene.settle();
	clearCargo();
	/* the max-distance start planet is one planet for every entrant, and each
	 * slot gets its own mode ship so a race does not share one fuel tank */
	if (maxDist) {
		game.startPlanet = pickMaxDistStart(seed);
		bot.maxDistStart = game.startPlanet;
		for (let s = 0; s < MAX_PLAYERS; s++) slotModeShip[s] = makeModeShip(game.rule);
	}
	cargoSim.fieldT = tradeSim.t;
	cargoSim.fieldRate = scene.trade.speed;
	bot.reset(seed, game.rule, game.bot, game.player, rivalTypesArg,
		game.playerCount > 0 ? game.playerCount - 1 : undefined);
	/* rival characters (0.8.2): the session override pins the rival slots of
	 * the run this starts; saved runs and recordings re-pin their own cast */
	bot.careerCast = game.chars ? GravityBot.parseCharacterCast(game.chars) : null;
	applyPlanetUniverse();
	ensureValidActiveSlot(-1);
	turret = slotTurrets[activeSlotIndex()];
	attachWorld();
	if (careerRule()) {
		applyStartGifts();
		startCareerRun(seed);
	} else {
		careerPaused = false;
		if (scene.setFrozen) scene.setFrozen(false);
		if (maxDist) setupMaxDistRun();
		else cargoSim.setLaunchNetwork(null, null);
	}
	careerFollow = true;
	careerNotice('');
	if (routeRule()) bot.useField(cargoSim, mode);
	launchState = -1;
	hideCopyText();
	refreshGameUi();
	careerRecordingReset();
	/* every start remembers the mode it opened (0.8.24): a practice booted
	 * from a link or the radio has to be the mode a plain reopen comes back
	 * to, or the next reload silently drops the practice */
	rememberStartedMode();
	syncSeedUrl();
}

/* The stored `mode` names the practice rather than the career rule under it
 * (0.8.24). A plain career start already writes its mode through
 * `applyGameplaySettings`, so this covers the one case that does not: a practice
 * booted from a link. It writes only that — a boot must never overwrite the
 * stored defaults for any other rule. */
function rememberStartedMode() {
	if (!game.on) return;
	if (!game.freeFly || game.rule !== RULE_CAREER) return;
	saveSetting('mode', MODE_FREEFLY, true);
	saveSetting('freeFly', true, true);
	saveSetting('endless', endlessMode, true);
	saveSetting('periodic', periodicMode, true);
}

/* Special worlds and every classic starting (or restored) HQ have a standard
 * well: the classic seat plan traces homes at g 1, so the field matches what it
 * planned. In `careerAdv` (and auction starts), auctioned planets keep their
 * natural seeded gravity (`0.8.21` §1/§3) while specials still pin `g = 1`. */
function pinCareerStrengths() {
	const fixed = [game.career.capitalPlanet, game.career.arfPlanet];
	/* the practice keeps every well at its natural gravity (0.8.22 §4) */
	if (!careerAdvRule() && !game.freeFly && game.startMode !== GravityGame.START_AUCTION) {
		for (let i = 0; i < game.galaxy.actors.length; i++) fixed.push(game.galaxy.actors[i].hq);
	}
	for (let i = 0; i < fixed.length; i++) {
		const planet = fixed[i];
		if (planet < 0 || game.market.star[planet] === 1) continue;
		planetBaseStrength[planet] = 1;
		portPlanetStrength[planet] = 1;
	}
	syncPlanetStrengths();
	if (mode === MODE_PORTS) cargoSim.refreshField();
	syncPlanetGravity();
}

/* one galaxy per career run: YOU join first, then every rival career, so pads
 * and usage tax are shared ground from the first launch */
function startCareerRun(seed) {
	cancelTurret();
	GravityGame.resetGalaxy(game.galaxy, seed);
	/* the practice seats nobody (0.8.22 §3): one company, a plain seeded home
	 * and no opening search. The galaxy keeps no seats, so the career history
	 * is not recorded either — a practice has nothing to replay. */
	if (game.freeFly) {
		startFreeFlyRun(seed);
		return;
	}
	/* 0.7.47 WS4: the opening seat search is a resumable walk. Run it
	 * synchronously for the synchronous budget; a roster that cannot be
	 * seated fairly inside it becomes the planning state instead. */
	const startMode = careerAdvRule() ? GravityGame.START_AUCTION
		: (game.startMode === GravityGame.START_CAPITAL && game.auction
			? GravityGame.START_AUCTION : game.startMode);
	/* a saved map seats this run from its record and skips the opening search */
	liteArmOpening(seed);
	if (startMode === GravityGame.START_PLANET) {
		if (GravityMaps.applySeats(game.galaxy, tradeSim.world, tradeSim,
			planetMask, planetCount, 1 + bot.count, cargoSim)) {
			/* applySeats already remembered the record's plan */
			startCareerWithPlan(null, seed, GravityGame.START_PLANET);
			return;
		}
		const search = GravityGame.createSeatSearch(tradeSim.world, tradeSim,
			planetMask, planetCount, 1 + bot.count, cargoSim);
		const out = search.step(CAREER_SEARCH_SYNC_MS);
		if (out.accepted) {
			applySeatPlan(search, seed);
			return;
		}
		if (out.done && !search.bestPlan()) {
			/* no set at any tier can be seated: start planet anyway below the
			 * minimal line and let the weak roster warning carry the news */
			startCareerWithPlan(null, seed, startMode, true);
			return;
		}
		beginCareerPlanning(search, seed, startMode);
		return;
	}
	/* no-HQ starts (space, capital, auction) seat nothing at t = 0; record
	 * `-1` seats on the galaxy so full-save and replay snapshots stay enabled */
	if (startMode === GravityGame.START_AUCTION) {
		game.galaxy.mapSeats = new Array(1 + bot.count).fill(-1);
		game.galaxy.openingTargetPay = 0;
	}
	startCareerWithPlan(null, seed, startMode);
}

/* The practice run (0.8.22 §3): one company on the field the seed made. No
 * seat search and no seat plan — the home is a plain seeded pick. The galaxy
 * carries that one home as its seat once the company stands, which is what
 * opens the career recording: a practice flight is copyable like any other
 * (0.8.24), and the seat is only written after the home is drawn, so the
 * practice never reads it back as a planned seat. */
function startFreeFlyRun(seed) {
	game.galaxy.mapSeats = null;
	applyPracticePanel();
	GravityGame.startFreeFly(game.career, cargoSim, seed, tradeSim, game.galaxy,
		endlessMode ? practiceEngine : 2);
	GravityGame.setPracticeSpeedWear(game.career, practiceSpeedWear);
	applyPracticePanel();
	game.galaxy.mapSeats = [game.career.hq];
	finishCareerStart(seed);
}

/* take a completed, accepted search's plan and finish the start exactly as
 * the synchronous path does today */
function applySeatPlan(search, seed) {
	applySeatPlanPlan(search.bestPlan(), seed);
}
/* apply a plan snapshot directly — the WS4 decisions carry the tier that
 * was complete when they appeared, not the live search */
function applySeatPlanPlan(plan, seed) {
	GravityGame.rememberSeatPlan(game.galaxy, tradeSim.world, tradeSim,
		planetMask, planetCount, 1 + bot.count, cargoSim, plan.homes, plan.targetPay);
	startCareerWithPlan(plan, seed, GravityGame.START_PLANET);
}

/* hand the run its galaxy and seats, then start every career. The plan's
 * homes live on `galaxy.mapSeats` (rememberSeatPlan / prepareCareerStarts
 * set it); `startCareer` reads one home per company from there, so no single
 * homePlanet is passed here. A no-HQ start seats nothing, so its galaxy is
 * opened without any seat search (WS5). */
function startCareerWithPlan(plan, seed, startMode, skipSeatSearch) {
	if (startMode === GravityGame.START_PLANET && !skipSeatSearch) {
		GravityGame.prepareCareerStarts(game.galaxy, tradeSim.world, tradeSim,
			planetMask, planetCount, 1 + bot.count, cargoSim);
	}
	GravityGame.startCareer(game.career, cargoSim, seed, tradeSim, game.cheat,
		game.galaxy, undefined, startMode, game.player === PLAYER_BOT);
	finishCareerStart(seed);
}

const explorerFogField = {
	count: 0, planetX: null, planetY: null, mask: null,
	periodic: false, width: OrbitSim.WORLD_W, height: OrbitSim.WORLD_H
};

/* the live field and the auction board the reveal calls read; the auction
 * clock steps before the frame draws, so every listing clears for every
 * company at the next `updateExplorerReveals` call */
function syncExplorerFogField() {
	const world = tradeSim.world;
	explorerFogField.count = world.planetX.length;
	explorerFogField.planetX = world.planetX;
	explorerFogField.planetY = world.planetY;
	explorerFogField.mask = planetMask;
	explorerFogField.periodic = periodicMode;
	explorerFogField.width = tradeSim.worldW;
	explorerFogField.height = tradeSim.worldH;
	explorerFogField.auction = game.galaxy ? game.galaxy.auction : null;
	return explorerFogField;
}

function revealExplorerCareer(career, sim) {
	if (!career || !career.revealed) return 0;
	let changed = ExplorerFog.revealCompany(career.revealed, explorerFogField, career);
	/* every open lot is public to every company while the board runs */
	const auction = explorerFogField.auction;
	if (auction && auction.active) {
		for (let i = 0; i < auction.lots.length; i++) {
			changed += ExplorerFog.revealLot(career.revealed, explorerFogField, auction.lots[i].planet);
		}
	}
	if (sim && sim.status === STATUS_FLYING) {
		changed += ExplorerFog.revealShip(career.revealed, explorerFogField,
			sim.cargo.x, sim.cargo.y, career.ship);
	}
	for (let i = 0; i < career.fleet.length; i++) {
		const ship = career.fleet[i];
		if (ship.sim.status === STATUS_FLYING) {
			changed += ExplorerFog.revealShip(career.revealed, explorerFogField,
				ship.sim.cargo.x, ship.sim.cargo.y, ship.ship);
		}
	}
	return changed;
}

function updateExplorerReveals() {
	if (!careerRule() || !game.fog) return;
	syncExplorerFogField();
	let changed = 0;
	for (let i = 0; i < game.galaxy.actors.length; i++) {
		const career = game.galaxy.actors[i];
		const sim = i === 0 ? cargoSim : bot.rivals[i - 1] && bot.rivals[i - 1].sim;
		changed += revealExplorerCareer(career, sim);
	}
	/* discoveries are the only events that re-mask the view and rebuild the
	 * fog prediction field: at most one body per call, ≤ 32 per run */
	if (changed > 0) fogRevision++;
	syncFogView();
}

/* ── 0.8.21 §4 phase 3: the zero-leak information boundary ──
 *
 * `fogViewCareer()` is the human company the page is pointed at; while fog is
 * on, its `revealed` array is the one visibility list every layer reads:
 * `fogHidden(p)` (exported by orbit_view.js) hides the body from the space
 * view, trade layers, pills, hover, shop and book, and `fogPredMask` /
 * `fogStrength` carry the same boundary into the aim and helper prediction.
 * Live flight physics never reads any of it: only the prediction field swaps,
 * and only while the viewed ship is not flying. */

let fogRevision = 0;
let fogViewKey = '';
let fogPredMask = null;   /* Uint8Array: planetMask && revealed — sim prediction mask */
let fogStrength = null;   /* Float64Array: prediction gravity, 0 at unrevealed bodies */
let fogAtmosphereR = null; /* Float64Array: atmosphere radii, 0 at unrevealed bodies */
let fogPredSim = null;    /* the parked sim currently carrying the fog prediction field */
let fogMaskBase_ = null;      /* the completed *true* snapshot the mask wraps (0.8.22 §3) */
let fogMaskedSnapshot = null; /* base × weight; null outside mask fog */
let fogMaskViewKey = '';      /* base revision the current mask was built from */

/* mask fog is the practice row's third mode (0.8.22 §3): a static classic
 * planet grid only — moving port fields, the torus and endless maps have no
 * per-cell mask; the panel keeps `mask` disabled there (practiceFogMaskAllowed) */
function fogMaskViewOn() {
	const career = fogViewCareer();
	return career !== null && career === practiceFogViewObj &&
		practiceFogMode === 'mask' && practiceFogMaskAllowed();
}

/* restore the active true source; mask fog keeps its planet strengths, the
 * weight map is the only lie */
function setTruePredictionField(sim) {
	if (mode === MODE_PORTS) {
		sim.setField(tradeSim.portCount, portRadius, portStrength, fillPorts, false);
		return;
	}
	sim.setField(activePlanetExtent(), tradeSim.planetR, planetStrength, fillPlanets, true);
}

/*
 * Rebuild the weight-wrapped truth (0.8.22 §3): readable discs around every
 * visible body (revealRadius × 1.6), the ship (brush-scaled) and the static
 * satellite (× 0.7), minus each hidden body's system reach — the hidden disc
 * wins even inside a brush. The discs come from `collectPracticeFogDiscs`, the
 * one source the noise holes and the `show hidden` circles read too, so mask
 * and view can never drift apart. Keyed outside by (base revision,
 * fogRevision), so this runs on a reveal or a field rebuild, never on a frame;
 * while the true grid is still building it returns null and the key-check
 * retries.
 */
function buildFogMaskedSnapshot() {
	const base = fogMaskBase_;
	if (!base) return null;
	if (!fogViewCareer()) return null;
	collectPracticeFogDiscs(fogPredMask);
	const cleared = [];
	for (let i = 0; i < fogClearedCount; i++) {
		cleared.push({ x: fogDiscCleared[i * 3], y: fogDiscCleared[i * 3 + 1], r: fogDiscCleared[i * 3 + 2] });
	}
	const hidden = [];
	for (let i = 0; i < fogHiddenCount; i++) {
		hidden.push({ x: fogDiscHidden[i * 3], y: fogDiscHidden[i * 3 + 1], r: fogDiscHidden[i * 3 + 2] });
	}
	const geometry = GravityGrid.maskGeometry(base, base.builder);
	return GravityGrid.maskedSnapshot(base, GravityGrid.buildMask(geometry, cleared, hidden));
}

function fogViewCareer() {
	if (!careerRule() || !game.on) return null;
	/* the practice fog row owns the view while it is on (0.8.22 fog modes);
	 * inside a practice it wins over the career `fg=1` fog */
	const practice = practiceFogView();
	if (practice) return practice;
	if (!game.fog) return null;
	const career = activeCareer();
	return career && career.revealed ? career : null;
}

/* rebuild the prediction mask + strength from the viewing company's reveals;
 * fresh arrays each call so a sim's setPlanetMask/setField sees the new refs.
 * Only called from syncFogView, i.e. on fog/slot/discovery events */
function syncFogMasks() {
	const career = fogViewCareer();
	if (!career) {
		fogPredMask = null;
		fogStrength = null;
		fogAtmosphereR = null;
		return false;
	}
	const mask = new Uint8Array(PLANETS);
	const str = new Float64Array(PLANETS);
	const atmosR = worldAtmosphereRadii();
	const knownAtmosR = atmosR ? new Float64Array(PLANETS) : null;
	let knownGas = false;
	for (let i = 0; i < PLANETS; i++) {
		if (planetMask[i] && career.revealed[i]) {
			mask[i] = 1;
			str[i] = planetStrength[i];
			if (knownAtmosR) {
				knownAtmosR[i] = atmosR[i];
				if (atmosR[i] > 0) knownGas = true;
			}
		}
	}
	fogPredMask = mask;
	fogStrength = str;
	fogAtmosphereR = knownGas ? knownAtmosR : null;
	return true;
}

function setFogPredictionField(sim) {
	if (mode === MODE_PORTS) {
		sim.setField(tradeSim.portCount, portRadius, fogPortStrength, fillFogPorts, false);
		return;
	}
	sim.setField(activePlanetExtent(), tradeSim.planetR, fogStrength, fillPlanets, true);
}

/* the field/potential overlay and flight forecast use the revealed field only;
 * it is rebuilt on discovery, never during the frame's live flight step */
function syncFogViewSim() {
	if (!fogViewCareer() || !fogPredMask) return;
	const cap = tradeSim.planetCount || PLANETS;
	fogViewSim.setWorldSize(tradeSim.worldW, tradeSim.worldH);
	fogViewSim.setPeriodic(periodicMode, null);
	/* An endless chunk window is not a finite map edge. */
	fogViewSim.setEndless(endlessMode, tradeSim.seed);
	fogViewSim.setPrecalc(cargoSim.precalc, null);
	fogViewSim.setPlanets(cap, tradeSim.planetX, tradeSim.planetY, tradeSim.planetR,
		tradeSim.orbitRX, tradeSim.orbitRY, tradeSim.orbitTiltCos, tradeSim.orbitTiltSin,
		tradeSim.reportScale2);
	fogViewSim.setPlanetMask(fogPredMask);
	fogViewSim.setAtmosphere(fogAtmosphereR);
	fogViewSim.setGas(worldGasRadii());
	if (fogMaskViewOn() && fogMaskedSnapshot) {
		/* mask fog: true strengths on the in-flight sim, the weight-wrapped
		 * truth is the field its traces step through */
		setTruePredictionField(fogViewSim);
		fogViewSim.setMaskedGrid(fogMaskedSnapshot);
	} else {
		fogViewSim.setMaskedGrid(null);
		setFogPredictionField(fogViewSim);
	}
	fogViewSim.setScales(cargoSim.gravityScale, cargoSim.forceScale);
	fogViewSim.setCollector(cargoSim.collector, cargoSim.atmosDrag, cargoSim.atmosProfile,
		cargoSim.atmosDensity);
	fogViewSim.aimMask = fogPredMask;
	fogViewSim.fieldT = cargoSim.fieldT;
	fogViewSim.fieldRate = cargoSim.fieldRate;
}

function fogFieldSim() {
	return fogViewCareer() ? fogViewSim : cargoSim;
}

/* push the current reveal state into every layer: the space view's fog mask,
 * the overlay sim, the shop planet dropdown and — if a prediction is live —
 * the masked prediction field itself. Key-checked, so the frame pump may
 * call it every frame without rebuilding anything */
function syncFogView(force) {
	const career = fogViewCareer();
	/* the practice row (`p`) and the career fog (`c`) are different sources
	 * over one revealed set: switching between them must re-key even when the
	 * revision counter happens to match */
	const source = career ? (career === practiceFogViewObj ? 'p' : 'c') + activeSlotIndex() : 'off';
	const key = source + '/' + fogRevision;
	/* A field edit may invalidate cargoSim while its parked aim swap is in.
	 * Its saved stamp excludes our own fog-side setters; a mismatch is an
	 * unsignalled true-world rebuild, so force a clean base capture now. */
	if (!force && fogMaskViewOn()) {
		if (fogPredSim === cargoSim) {
			const saved = cargoSim._fogSaved;
			if (saved && saved.precalcStamp !== cargoSim.precalcRevision_) force = true;
		} else if (fogMaskBase_ && fogMaskBase_.fieldRevision !== cargoSim.precalcRevision_) {
			force = true;
		}
	}
	/* a forced re-key means the world under the fog changed: drop the parked
	 * swap and the mask's base together — both are re-derived below (the base
	 * once the new true grid is ready) and re-swapped by the next
	 * syncFogPrediction, so a stale snapshot can never wrap a new field */
	if (force) {
		if (fogPredSim) {
			const sim = fogPredSim;
			fogSwapOut(sim);
			fogPredSim = null;
			/* the swap's saved body count may predate a universe edit; put the
			 * current true source back before asking it for a fresh snapshot */
			if (sim === cargoSim) setTruePredictionField(sim);
		}
		fogMaskBase_ = null;
		fogMaskedSnapshot = null;
	}
	/* capture only while the parked fog swap is out. A practice world may
	 * already have its own planetMask (the valid-body roster), so that is not
	 * a reliable test for whether the sim's field has been swapped. */
	if (fogPredSim !== cargoSim) {
		const grid = cargoSim.precalcGrid();
		if (grid) fogMaskBase_ = grid;
	}
	const maskKey = fogMaskViewOn() ? (fogMaskBase_ ? fogMaskBase_.revision : 'wait') : 'off';
	if (!force && key === fogViewKey && maskKey === fogMaskViewKey) return;
	fogViewKey = key;
	fogMaskViewKey = maskKey;
	const on = syncFogMasks();
	if (scene.setFogMask) scene.setFogMask(on ? career.revealed : null);
	/* mask fog builds its weight-wrapped truth before any layer reads it */
	if (fogMaskViewOn()) fogMaskedSnapshot = buildFogMaskedSnapshot();
	else fogMaskedSnapshot = null;
	if (on) syncFogViewSim();
	/* the picker re-lists every in-play body when fog lifts too */
	if (game.on && careerRule()) fillCareerPlanets(activeCareer());
	if (fieldRenderer && fieldRenderer.invalidate) fieldRenderer.invalidate();
	if (fogPredSim && on) {
		fogPredSim.setPlanetMask(fogPredMask);
		fogPredSim.setAtmosphere(fogAtmosphereR);
		if (fogMaskViewOn() && fogMaskedSnapshot) {
			/* upgrading a parked sim that fell back to the object lie: the
			 * true strengths come back, the weight map is the only lie */
			const saved = fogPredSim._fogSaved;
			if (saved && fogPredSim.strength !== saved.strength) {
				fogPredSim.setField(saved.count, saved.bodyR, saved.strength,
					saved.fill, saved.stat);
			}
			fogPredSim.setMaskedGrid(fogMaskedSnapshot);
		} else {
			fogPredSim.setMaskedGrid(null);
			setFogPredictionField(fogPredSim);
		}
		if (fogPredSim._fogSaved) {
			fogPredSim._fogSaved.precalcStamp = fogPredSim.precalcRevision_;
		}
	}
	/* a discovery widens what the flight preview may read: the mask is the
	 * same array the aim swap uses, so it just has to be re-pointed */
	syncFogAimMask();
	dirty = true;
	hudAt = -Infinity;
}

/* the live ship always flies the true field. Parked aim previews swap that
 * field in temporarily; a flying preview traces on fogViewSim instead, leaving
 * the live sim and its precalculated field untouched. */
function fogPredictActive() {
	if (!fogViewCareer()) return false;
	if (!game.on || slotIsBot(activeSlotIndex())) return false;
	if (activeSim().status === STATUS_FLYING) return false;
	return mode === MODE_PLANETS || mode === MODE_PORTS;
}

function fogPreviewActive() {
	return fogPredSim !== null;
}

function fogSwapIn(sim) {
	sim._fogSaved = {
		mask: sim.planetMask, atmosphere: sim.atmosR, count: sim.bodyCount, bodyR: sim.bodyR,
		strength: sim.strength, fill: sim.fillField, stat: sim.fieldStatic
	};
	fogPredSim = sim;
	sim.setPlanetMask(fogPredMask);
	sim.setAtmosphere(fogAtmosphereR);
	if (fogMaskViewOn() && fogMaskedSnapshot) {
		/* mask fog: the true strengths stay, the weight-wrapped grid is the
		 * only lie (0.8.22 §3) */
		sim.setMaskedGrid(fogMaskedSnapshot);
	} else {
		sim.setMaskedGrid(null);
		setFogPredictionField(sim);
	}
	sim._fogSaved.precalcStamp = sim.precalcRevision_;
}

function fogSwapOut(sim) {
	const saved = sim._fogSaved;
	if (!saved) return;
	sim._fogSaved = null;
	sim.setMaskedGrid(null);
	sim.setPlanetMask(saved.mask);
	sim.setAtmosphere(saved.atmosphere);
	sim.setField(saved.count, saved.bodyR, saved.strength, saved.fill, saved.stat);
}

/* a vessel born from a parked ship's sim (a scout, a bought fleet ship) copies
 * that sim's mask and field — which is the fog preview while the human is
 * parked. Run the birth on the true world and hand the preview back after;
 * the pump would re-swap it on the next frame anyway */
function withTrueWorld(sim, fn) {
	const swapped = fogPredSim === sim;
	if (swapped) { fogSwapOut(sim); fogPredSim = null; }
	const out = fn();
	if (swapped) fogSwapIn(sim);
	return out;
}

function copyFogFlightPrediction(sim, prediction) {
	sim.routeActive = prediction.routeActive;
	sim.routeStartStep = prediction.routeStartStep;
	sim.routeStride = prediction.routeStride;
	sim.routeCount = prediction.routeCount;
	sim.routeReason = prediction.routeReason;
	sim.routeHit = prediction.routeHit;
	sim.routeSteps = prediction.routeSteps;
	sim.routeTime = prediction.routeTime;
	sim.routeLength = prediction.routeLength;
	sim.routeFieldT = prediction.routeFieldT;
	sim.routeMs = prediction.routeMs;
	sim.routeSliceMs = prediction.routeSliceMs;
	sim.routeFuelCap = prediction.routeFuelCap;
	sim.routeFuelKg = prediction.routeFuelKg;
	sim.routeFuelGain = prediction.routeFuelGain;
	sim.predStartX = prediction.predStartX;
	sim.predStartY = prediction.predStartY;
	sim.predFarthest = prediction.predFarthest;
	sim.predFarthestX = prediction.predFarthestX;
	sim.predFarthestY = prediction.predFarthestY;
	sim.predFarthestStep = prediction.predFarthestStep;
	sim.predCount = prediction.predCount;
	sim.predTime = prediction.predTime;
	sim.predLength = prediction.predLength;
	sim.predReason = prediction.predReason;
	sim.predBody = prediction.predBody;
	sim.predSteps = prediction.predSteps;
	sim.predMs = prediction.predMs;
	sim.predFieldT = prediction.predFieldT;
	sim.predRate = prediction.predRate;
	sim.predVisits = prediction.predVisits;
	sim.predNewVisits = prediction.predNewVisits;
	sim.aimLostBody = prediction.aimLostBody;
	sim.predVisit.set(prediction.predVisit);
	sim.predInside.set(prediction.predInside);
	sim.predLogCount = prediction.predLogCount;
	sim.predOpenCount = prediction.predOpenCount;
	for (let i = 0; i < prediction.predLogCount; i++) {
		sim.predLogPlanet[i] = prediction.predLogPlanet[i];
		sim.predLogStep[i] = prediction.predLogStep[i];
		sim.predLogDwell[i] = prediction.predLogDwell[i];
	}
}

function predictFoggedFlight(sim, angle, dv, budgetMs, burn) {
	const ahead = aimAheadSeconds();
	const fogged = fogViewCareer() !== null && !slotIsBot(activeSlotIndex()) &&
		fogPredMask !== null && sim.aimMask === fogPredMask;
	if (!fogged) {
		if (burn) sim.predictBurn(angle, dv, budgetMs, ahead);
		else sim.predictFlight(budgetMs, ahead);
		return;
	}
	const prediction = fogViewSim;
	prediction.predX = sim.predX;
	prediction.predY = sim.predY;
	prediction.setScales(sim.gravityScale, sim.forceScale);
	prediction.setCollector(sim.collector, sim.atmosDrag, sim.atmosProfile, sim.atmosDensity);
	prediction.ship = sim.ship;
	prediction.aimMask = fogPredMask;
	prediction.fieldT = sim.fieldT;
	prediction.fieldRate = sim.fieldRate;
	prediction.traceFromCargo(sim, angle, burn ? dv : 0, budgetMs, true, ahead);
	copyFogFlightPrediction(sim, prediction);
}

/* called from the frame pump before any game step: cheap when nothing changed */
/*
 * The live sim always keeps the true field. Parked aim traces use a temporary
 * fog swap; in-flight traces use fogViewSim, a separate masked sim whose path
 * buffers are shared with the active HUD. Hidden gravity, collisions, visits
 * and gas therefore cannot bend the preview, while the next live step remains
 * unchanged. aimAheadSeconds() still limits how far a fog forecast is drawn.
 */
function syncFogAimMask() {
	const on = fogViewCareer() !== null && !slotIsBot(activeSlotIndex()) &&
		fogPredMask !== null;
	const sim = activeSim();
	const mask = on ? fogPredMask : null;
	if (sim.aimMask !== mask) sim.aimMask = mask;
	/* a rival sim or a probe never carries the human's mask */
	for (let i = 0; i < bot.count; i++) {
		const rival = bot.rivals[i].sim;
		if (rival && rival.aimMask !== null) rival.aimMask = null;
	}
}

function syncFogPrediction() {
	syncFogAimMask();
	let want = fogPredictActive();
	/* mask fog waits for its wrapped truth: swapping in early would trade the
	 * object fallback for a base the sim's own planetMask then invalidates —
	 * the unswapped window is exactly what keeps the base capture alive */
	if (want && fogMaskViewOn() && !fogMaskedSnapshot) want = false;
	const sim = activeSim();
	if (want && fogPredSim === sim) return;
	if (!want && fogPredSim === null) return;
	if (fogPredSim && fogPredSim !== sim) fogSwapOut(fogPredSim);
	if (want) fogSwapIn(sim);
	else {
		fogSwapOut(fogPredSim);
		fogPredSim = null;
	}
	dirty = true;
	hudAt = -Infinity;
}

/* ── practice preview tools (0.8.22 §5 items 1, 2, 5) ── the ghost trail,
 * the divergence readout and the A/B alternate trace. Practice profile only;
 * every buffer is pooled and reused and no sim behaviour changes: the live
 * flight and the shown prediction are exactly what they were. */

let ghostX = null;         /* the last live path, mirrored while flying */
let ghostY = null;
let ghostCount = 0;
let ghostStride = 1;
let previewCapX = null;    /* the shown prediction, captured at launch */
let previewCapY = null;
let previewCapCount = 0;
let previewCapStride = 1;
let previewAltSim = null;  /* the pooled alternate trace (the other field) */
let previewAltValid = false;
let previewAltSig = '';
let previewAltForce = false;

/* item 1: the mirror of the live trail. The sim clears the trail inside its
 * own finish() (within the ending stepOne), so the practice mirrors it while
 * the flight is alive and freezes on the last whole copy — called after each
 * game step. Points are copied incrementally; a compaction or a fresh launch
 * changes the layout under the mirror and recopies once. */
function practiceGhostCapture(sim) {
	const count = sim.trailCount;
	if (count < 1) return;
	if (!ghostX || ghostX.length < sim.trailX.length) {
		ghostX = new Float32Array(sim.trailX.length);
		ghostY = new Float32Array(sim.trailY.length);
		ghostCount = 0;
	}
	if (ghostStride !== sim.trailStride || ghostCount > count) ghostCount = 0;
	ghostStride = sim.trailStride;
	for (let i = ghostCount; i < count; i++) {
		ghostX[i] = sim.trailX[i];
		ghostY[i] = sim.trailY[i];
	}
	ghostCount = count;
}

/* item 2: the prediction the player was shown, pooled at launch */
function practicePreviewCapture(sim) {
	const count = Math.min(sim.predCount, GravitySim.PATH_MAX);
	if (count < 1) return;
	if (!previewCapX) {
		previewCapX = new Float32Array(GravitySim.PATH_MAX);
		previewCapY = new Float32Array(GravitySim.PATH_MAX);
	}
	for (let i = 0; i < count; i++) {
		previewCapX[i] = sim.predX[i];
		previewCapY[i] = sim.predY[i];
	}
	previewCapCount = count;
	previewCapStride = sim.routeStride;
}

/* item 2: k = min(landing step, prediction end), both read through their own
 * stride (trailStride survives compaction): Δpath is the gap at k, and Δv the
 * difference of the stride-long segment velocities ending there — identical
 * to the segment-difference form when both strides match */
function practicePreviewReadError(sim) {
	if (previewCapCount < 2 || ghostCount < 2) return;
	const landingStep = sim.liveSteps;
	const predEndStep = (previewCapCount - 1) * previewCapStride;
	const k = Math.min(landingStep, predEndStep);
	const iT = Math.max(1, Math.min(ghostCount - 1, Math.round(k / ghostStride)));
	const iP = Math.max(1, Math.min(previewCapCount - 1, Math.round(k / previewCapStride)));
	const dpx = worldDeltaX(ghostX[iT] - previewCapX[iP]);
	const dpy = worldDeltaY(ghostY[iT] - previewCapY[iP]);
	const path = Math.sqrt(dpx * dpx + dpy * dpy);
	const secsLive = ghostStride * GravitySim.DT;
	const secsPred = previewCapStride * GravitySim.DT;
	const liveDx = worldDeltaX(ghostX[iT] - ghostX[iT - 1]) / secsLive;
	const liveDy = worldDeltaY(ghostY[iT] - ghostY[iT - 1]) / secsLive;
	const predDx = worldDeltaX(previewCapX[iP] - previewCapX[iP - 1]) / secsPred;
	const predDy = worldDeltaY(previewCapY[iP] - previewCapY[iP - 1]) / secsPred;
	const vx = liveDx - predDx;
	const vy = liveDy - predDy;
	const dv = Math.sqrt(vx * vx + vy * vy);
	practiceSetPreviewError('preview error · Δv ' + dv.toFixed(1) +
		' px/s · Δpath ' + path.toFixed(1) + ' px');
}

/* item 5: the A/B is a fog comparison, so it lives only while the practice
 * fog row is on and an aim is up */
function practicePreviewWanted() {
	return practiceRun() && fogViewCareer() !== null && aimBody >= 0;
}

function practicePreviewAltActive() {
	return practiceRun() && previewAltValid && practicePreviewMode === 'true' &&
		(aiming || armed);
}

/* the shown preview plays the dimmed alternate exactly while the switch
 * names the other field active */
function practicePreviewShownDimmed() {
	return practicePreviewAltActive();
}

function previewAltSignature() {
	return aimBody + '/' + aimAngle + '/' + aimSpeed + '/' + fogRevision + '/' +
		practiceFogMode + '/' + practiceFogRadius + '/' + practiceFogBrush + '/' +
		(fogMaskViewKey || '') + '/' + mode + '/' + periodicMode + '/' + endlessMode;
}

/*
 * Item 5: the same aim re-traced on the true field in one frame into the
 * pooled alternate sim (under the fog row the shown prediction is the fogged
 * one, so the other field is always the truth). `preview: true | fogged` only
 * decides which line is drawn gold — flipping it swaps the colours for free.
 * The trace runs when a shot is armed or the clock is paused, never in the
 * middle of an unpaused drag.
 */
function practicePreviewAltTick() {
	const force = previewAltForce;
	previewAltForce = false;
	if (!practicePreviewWanted() || !(armed || careerPaused)) {
		previewAltValid = false;
		return;
	}
	const sig = previewAltSignature();
	if (!force && previewAltValid && sig === previewAltSig) return;
	if (!previewAltSim) previewAltSim = new GravitySim(OrbitSim.WORLD_W, OrbitSim.WORLD_H);
	const alt = previewAltSim;
	const cap = tradeSim.planetCount || PLANETS;
	alt.setWorldSize(tradeSim.worldW, tradeSim.worldH);
	alt.setPeriodic(periodicMode, null);
	/* the true field borrows the live sim's grid; no second build */
	alt.setPrecalc(cargoSim.precalc, cargoSim);
	alt.setPlanets(cap, tradeSim.planetX, tradeSim.planetY, tradeSim.planetR,
		tradeSim.orbitRX, tradeSim.orbitRY, tradeSim.orbitTiltCos, tradeSim.orbitTiltSin,
		tradeSim.reportScale2);
	alt.setPlanetMask(planetMask);
	alt.setAtmosphere(worldAtmosphereRadii());
	alt.setGas(worldGasRadii());
	alt.setMaskedGrid(null);
	setTruePredictionField(alt);
	alt.setScales(cargoSim.gravityScale, cargoSim.forceScale);
	alt.setCollector(cargoSim.collector, cargoSim.atmosDrag, cargoSim.atmosProfile,
		cargoSim.atmosDensity);
	alt.aimMask = null;
	alt.fieldT = cargoSim.fieldT;
	alt.fieldRate = cargoSim.fieldRate;
	if (cargoSim.precalc && !GravitySim.readyPrecalc(alt)) {
		previewAltValid = false;
		return;
	}
	alt.predictFull(aimBody, aimAngle, aimSpeed, aimTraceSeconds());
	previewAltSig = sig;
	previewAltValid = true;
}

/* a fresh field makes every pooled preview stale: the ghost, the capture,
 * the alternate trace and the readout all go together */
function clearPracticePreview() {
	ghostCount = 0;
	ghostStride = 1;
	previewCapCount = 0;
	previewCapStride = 1;
	previewAltValid = false;
	previewAltSig = '';
	if (previewAltSim) previewAltSim.predCount = 0;
	practiceClearPreviewError();
}

/* the common tail after seats and the first career exist */
function finishCareerStart(seed) {
	const effStart = careerAdvRule() ? GravityGame.START_AUCTION
		: (game.startMode === GravityGame.START_CAPITAL && game.auction
			? GravityGame.START_AUCTION : game.startMode);
	bot.onCareerTrace = recordCareerTrace;
	bot.startCareers(game.galaxy, seed, tradeSim, effStart);
	pinCareerStrengths();
	bot.setPlanetMask(planetMask, planetCount);
	/* gas atmospheres (0.8.21 §5): every bot-owned sim shares the run's radii
	 * — and, under the practice's all-atmospheres box, the narrower scoop set */
	bot.setAtmosphere(worldAtmosphereRadii(), worldGasRadii());
	/* YOU as a bot: the page keeps the ship, the bot plans and shops for it */
	bot.attachCareerPlayer(game.career, cargoSim);
	/* the bought fleet (0.7.45): an empty alias on a fresh company, and the
	 * standing box intent re-arms its mirror after a restart */
	bot.attachFleet(game.career, tradeSim);
	syncFleetCheckbox();
	game.career.forceScale = cargoSim.forceScale;
	/* a gifted radar turns the view on from step 0, like building it */
	if (game.career.radar) predRivalsOn = true;
	/* the ship starts landed on HQ — a practice opens in space instead, and a
	 * flight must not open frozen — so the landing pause applies from turn one
	 * only to a company whose ship is on a world, and a bot-run YOU never
	 * needs the clock stopped to aim */
	const opensLanded = Boolean(game.career && game.career.at >= 0);
	for (let s = 0; s < slotCount(); s++) {
		slotPaused[s] = pauseOnLanding && !slotIsBot(s) && opensLanded;
	}
	/* a fresh run starts with the landing pause alone: the previous run's
	 * world hold must not freeze the opening */
	worldHold = false;
	careerPaused = otherPlayerPaused(-1);
	if (careerPaused) careerPauseNow = performance.now();
	if (scene.setFrozen) scene.setFrozen(careerPaused);
	refreshCareerClockUi();
	/* the panel carries the session's cheat intent: adopt the reset's own cheat
	 * into the boxes, then re-apply the intent a single-slot reset could not
	 * carry (the test fit on a communism reset) */
	cheatPanelAdopt();
	cheatPanelApply();
	initCareerAuction();
	updateExplorerReveals();
	syncFogView(true);
	syncFogPrediction();
	if (careerAuctionActive()) {
		careerPaused = true;
		careerPauseNow = performance.now();
		if (scene.setFrozen) scene.setFrozen(true);
		refreshCareerClockUi();
	}
	/* 0.7.47 WS4: the planning path starts the career asynchronously (after
	 * startGame's tail), so the recording is created here — after the rivals
	 * exist — not only in startGame. The synchronous path re-creates it right
	 * after, which is harmless and keeps the full roster in the snapshot. */
	careerRecordingReset();
	/* the practice panel is the last word on the fresh hull (0.8.22 §4, §5):
	 * `startFreeFly` fits a stock ladder ship and a plain career start must
	 * not keep a grid the practice switched on, so IMP/FT and the precalc
	 * switch are applied here, on every start, whichever mode it opens. Both
	 * calls are no-ops off the profile. */
	applyPracticeScalars();
	applyPracticePrecalc();
	applyPracticeSpeedCeiling();
}

/* 0.7.47 WS4: the seat search is a resumable walk, so a roster the
 * synchronous budget cannot seat fairly does not block the page. The run
 * enters a planning state, the frame loop advances the search a few
 * milliseconds at a time, and H reports the live best until a tier accepts
 * or the player decides. Only a completed tier can become a plan. */

/* ── seat search ── roster planets, fair-search decisions and reports, sliced planning */

/* Adding a planet to an active career does not reseat its existing HQs. */
function addPlanetForRoster() {
	if (!careerRule()) return;
	if (planetCount >= planetUniverseCap()) return;
	if (!setPlanetUniverseSize(planetCount + 1)) return;
	if (careerPlanning) {
		cancelCareerPlanning();
		startGame(game.seed, game.fixedRate, game.rule, game.bot, game.player, game.cheat);
	}
}

/* The live WS4 decision, or null while the walk is still running. `plan`
 * is the snapshot taken when the decision appeared (the completed tier at
 * offer time — mid-tier progress never leaks into it); `canAdvance` says a
 * deeper pass is still running. */
function careerPlanningDecision() {
	if (!careerPlanning || !careerPlanSearch || !careerPlanDecision) return null;
	return {
		kind: careerPlanDecision.kind,
		plan: Boolean(careerPlanDecision.plan),
		canAdvance: Boolean(careerPlanDecision.canAdvance),
		tier: careerPlanSearch.tier
	};
}

/* H's search decision (WS4): start with the tier that was complete when the
 * card offered it — the snapshot the decision carries, not a later best. */
function playFairSearchAsIs() {
	const decision = careerPlanDecision;
	if (!careerPlanning || !careerPlanSearch || !decision) return;
	const seed = careerPlanSeed;
	const plan = decision.plan;
	cancelCareerPlanning();
	if (plan) applySeatPlanPlan(plan, seed);
	else startCareerWithPlan(null, seed, GravityGame.START_PLANET, true);
	commsInvalidate();
	refreshGameUi();
}

/* the live roster's fairness for H (WS3). Only a planet start that is not
 * already planning is judged: a saved-map boot or a no-HQ start owns its
 * opening, so the roster is not the deciding factor. */
function rosterFairnessReport() {
	if (endlessMode || practiceRun() || !careerRule() || careerPlanning || game.rule === RULE_CAREER_ADV ||
		game.explorerRoster || game.startMode !== GravityGame.START_PLANET ||
		!tradeSim.world || !planetMask) {
		return { ok: true, planets: planetCount, players: playerCountShown() };
	}
	const comp = GravityGame.startComposition(tradeSim.world, planetMask, planetCount,
		playerCountShown(), cargoSim, game.startMode, game.market.empty, game.market.heavy);
	return { ok: comp.ok, planets: planetCount, players: playerCountShown(), composition: comp };
}

/* the live seat-search report for H (WS4). A completed tier that accepted
 * clears the report; while planning it names the tier, the best weakest
 * share so far, and which criterion is still unmet. `step(0)` is a no-op
 * that only reads the current best, so it never advances the walk. */
/* flat search fields for H's snapshot (WS4): the live report plus the
 * frozen decision, in the one shape comms_copy's gates read */
function fairSearchSnapshotFields() {
	if (!careerPlanning || !careerPlanSearch) {
		return {
			searchActive: false, searchTier: 0, searchWeakest: 0,
			searchUnmet: '', searchProgress: 0, searchDecision: '',
			searchPlan: false, searchCanAdvance: false, searchPay: '', searchHasBest: false
		};
	}
	const rep = seatSearchReport();
	const decision = careerPlanningDecision();
	return {
		searchActive: true,
		searchTier: rep.tier,
		searchWeakest: rep.weakest,
		searchUnmet: rep.unmet,
		searchProgress: rep.progress,
		searchDecision: decision ? decision.kind : '',
		searchPlan: Boolean(decision && decision.plan),
		searchCanAdvance: Boolean(decision && decision.canAdvance),
		searchPay: rep.pay,
		searchHasBest: rep.hasBest
	};
}

function seatSearchReport() {
	if (!careerPlanning || !careerPlanSearch) {
		return { active: false, tier: 0, weakest: 0, unmet: '', progress: 0 };
	}
	const out = careerPlanSearch.step(0);
	const best = out.best;
	const weakest = best && best.stats ? Math.round(best.ratio * 100) : 0;
	const unmet = !best ? 'no complete candidate evaluated yet' :
		best.unmet === 'distinct' ? 'each company needs a distinct first landing' :
		best.unmet === 'exit-safe' ? 'a starter rail cannot safely launch from every first landing' :
		best.unmet ? 'weakest opening pays less than 55% of the strongest' : '';
	const pay = best && Number.isFinite(best.minPay) && Number.isFinite(best.maxPay)
		? best.minPay.toFixed(1) + '–' + best.maxPay.toFixed(1) + ' cr' : '';
	return {
		active: true,
		tier: out.tier,
		weakest: weakest,
		unmet: unmet,
		pay: pay,
		hasBest: Boolean(best && pay),
		progress: Math.round(out.progress * 100)
	};
}
const CAREER_SEARCH_SYNC_MS = 2000;
const CAREER_SEARCH_FRAME_MS = 8;

/* enter the planning state with a live search and a frozen run */
function beginCareerPlanning(search, seed, startMode) {
	careerPlanning = true;
	careerPlanSearch = search;
	careerPlanSeed = seed;
	careerPlanMode = startMode;
	careerPlanDecision = null;
	/* the run is open but the careers are not started yet: hold the clock */
	careerPaused = true;
	careerPauseNow = performance.now();
	if (scene.setFrozen) scene.setFrozen(true);
	refreshCareerClockUi();
	refreshGameUi();
	commsResetVisit(playerCareer(), playerCareer().at);
	commsInvalidate();
}

/* Completed tiers are safe to start; keep looking while that offer is open. */
function stepCareerPlanning(budgetMs) {
	if (!careerPlanning || !careerPlanSearch) return;
	if (careerPlanDecision && !careerPlanDecision.canAdvance &&
		careerPlanSearch.step(0).done) return;
	const out = careerPlanSearch.step(budgetMs);
	if (out.accepted) {
		const seed = careerPlanSeed;
		const plan = careerPlanSearch.bestPlan();
		cancelCareerPlanning();
		applySeatPlanPlan(plan, seed);
		commsInvalidate();
		refreshGameUi();
		return;
	}
	if (out.done) {
		const plan = careerPlanSearch.bestPlan();
		const comp = GravityGame.startComposition(tradeSim.world, planetMask, planetCount,
			1 + bot.count, cargoSim, game.startMode, game.market.empty, game.market.heavy);
		if (!comp.ok) {
			const seed = careerPlanSeed;
			cancelCareerPlanning();
			if (plan) applySeatPlanPlan(plan, seed);
			else startCareerWithPlan(null, seed, GravityGame.START_PLANET, true);
			commsInvalidate();
			refreshGameUi();
			return;
		}
		const canAdvance = careerPlanSearch.canAdvanceTier();
		careerPlanDecision = { kind: 'tier-end', plan: plan, canAdvance: canAdvance };
		if (canAdvance) careerPlanSearch.advanceTier();
		commsInvalidate();
		refreshGameUi();
		return;
	}
	commsInvalidate();
}

/* cancel the planning state: called on restart, a roster change, or a decision */
function cancelCareerPlanning() {
	/* an abandoned search must not keep a half-built probe grid alive (or
	 * resume it on a later, different field): drop the unfinished build */
	if (careerPlanSearch) GravityGame.cancelOpeningPrecalc();
	careerPlanning = false;
	careerPlanSearch = null;
	careerPlanSeed = 0;
	careerPlanMode = GravityGame.START_PLANET;
	careerPlanDecision = null;
}

/* the planning driver: ~6-10 ms per frame from the frame loop */
function tickCareerPlanning() {
	if (careerPlanning) stepCareerPlanning(CAREER_SEARCH_FRAME_MS);
}

/* Test harness: finish planning without advancing the game clock. */
function drainCareerPlanning() {
	let guard = 0;
	while (careerPlanning && guard++ < 600) {
		const decision = careerPlanningDecision();
		if (decision) {
			if (decision.canAdvance) {
				stepCareerPlanning(CAREER_SEARCH_FRAME_MS);
				continue;
			}
			playFairSearchAsIs();
			continue;
		}
		stepCareerPlanning(CAREER_SEARCH_FRAME_MS);
	}
}

/* ── mode, bot & roster controls ── play mode, bot level, player count, universe, slot types */

/* one flat row: lab stops the run, every other mode starts its rule at once */
function setPlayMode(next) {
	if (next === PLAY_LAB) {
		if (game.on) stopGame();
		cancelCareerPlanning();
		/* the lab closes the practice too: leaving the profile on would reopen
		 * the panel and restart the practice at the next plain open */
		if (game.freeFly) {
			game.freeFly = false;
			GravityGame.setFreeFly(false);
			saveSetting('freeFly', false);
		}
		saveSetting('mode', PLAY_LAB);
		updateRuleHelp(PLAY_LAB);
		syncModeRadios();
		refreshGameUi();
		refreshPresetUi();
		return;
	}
	/* the practice radio is a career profile, not a rule (0.8.22 §1) */
	if (next === MODE_FREEFLY) {
		setFreeFlyMode(true);
		return;
	}
	if (!RULES[next]) {
		syncModeRadios();
		refreshPresetUi();
		return;
	}
	/* the plain career radio leaves the practice: the profile is a property
	 * of the run, so the run starts again without it */
	if (next === RULE_CAREER && game.freeFly) {
		setFreeFlyMode(false);
		return;
	}
	if (next === RULE_ROUTE && (periodicMode || endlessMode)) {
		linkNote = endlessMode
			? 'route length unavailable with endless map (no exit boundary)'
			: 'route length unavailable with periodic FFT';
		syncModeRadios();
		refreshGameUi();
		refreshPresetUi();
		return;
	}
	if (game.on && game.rule === next && !RULES[next].maxDist) {
		updateRuleHelp(next);
		refreshPresetUi();
		return;
	}
	/* a max-distance rule and careerAdv default to the wrapped FFT map; the
	 * topology controls stay enabled so the player may drop to the open map.
	 * An explicit endless choice is left alone (endless is a user-chosen topology). */
	if ((RULES[next].maxDist || next === RULE_CAREER_ADV) && !periodicMode && !endlessMode) {
		setPeriodicMode(true, false);
		saveSetting('periodic', true);
		saveSetting('endless', false);
	}
	/* switching between career and careerAdv resets an unpinned universe so each
	 * mode picks its own default (16 vs 32 on periodic) unless explicitly set */
	if (!hasStoredSetting('universe') || game.planetUniverse === planetUniverseDefault(game.rule)) {
		game.planetUniverse = 0;
	}
	/* each career rule keeps its own auction toggle preference */
	/* fog of war: each career rule keeps its own remembered toggle
	 * (default on in careerAdv, off in classic career) */
	game.fog = next === RULE_CAREER_ADV ? readSetting('fogAdv') : readSetting('fog');
	if (expFogEl) expFogEl.checked = game.fog;
	/* gas atmospheres (0.8.21 §5): same per-rule remembered toggle */
	game.atmos = next === RULE_CAREER_ADV ? readSetting('atmosAdv') : readSetting('atmos');
	GravityGame.setAtmosphereRule(game.atmos);
	if (expAtmosEl) expAtmosEl.checked = game.atmos;
	/* OBS-dt continuous observation (0.8.21 §7): same per-rule remembered toggle */
	game.obsDt = next === RULE_CAREER_ADV ? readSetting('obsDtAdv') : readSetting('obsDt');
	GravityGame.setObsDtRule(game.obsDt);
	if (expObsDtEl) expObsDtEl.checked = game.obsDt;
	if (next === RULE_CAREER_ADV) {
		game.auction = readSetting('auctionAdv');
		if (expAuctionEl) expAuctionEl.checked = game.auction;
	} else if (next === RULE_CAREER) {
		game.auction = readSetting('auction');
		if (expAuctionEl) expAuctionEl.checked = game.auction;
	}
	cancelCareerPlanning();
	saveSetting('mode', next);
	updateRuleHelp(next);
	startGame(game.on ? game.seed : tradeSim.seed, game.on ? game.fixedRate : false, next);
	refreshPresetUi();
}

/* the practice profile's two economy settings (0.8.22 §2): on with the profile,
 * stored like any other setting so a reload and a link keep them, and left
 * alone when the profile closes — a plain career decides them itself */
function openPracticeEconomy() {
	if (!GravityGame.negativeBalanceLaunchOn()) {
		GravityGame.setNegativeBalanceLaunch(true);
		saveSetting('negativeBalance', true);
	}
	if (expNegativeEl) expNegativeEl.checked = GravityGame.negativeBalanceLaunchOn();
	if (!GravityGame.randomCommercialOn()) {
		GravityGame.setRandomCommercial(true);
		saveSetting('randomCommercial', true);
	}
	if (expRandomCommercialEl) expRandomCommercialEl.checked = GravityGame.randomCommercialOn();
}

/*
 * The practice profile (0.8.22 §1): the `free fly practice` radio is a
 * preset, not a rule. The run keeps `rule = career` and the profile rides it,
 * so the run restarts when the profile changes — one company, no rivals, no
 * end state.
 */
function setFreeFlyMode(on) {
	const want = Boolean(on);
	if (want && !practiceRun() && endlessMode && stockPracticeSky()) return applyPreset('endless-explorer');
	if (game.on && game.rule === RULE_CAREER && Boolean(game.freeFly) === want) {
		syncModeRadios();
		refreshPresetUi();
		return;
	}
	game.freeFly = want;
	saveSetting('freeFly', want);
	/* the atmosphere rule is the practice's subject (0.8.22 §3.1), so opening
	 * the profile opens it; a plain career keeps the remembered toggle */
	if (want && !game.atmos) {
		game.atmos = true;
		GravityGame.setAtmosphereRule(true);
		if (expAtmosEl) expAtmosEl.checked = true;
		saveSetting('atmos', true);
	}
	if (want) {
		game.bot = BOT_OFF;
		saveSetting('bot', BOT_OFF);
		syncBotRadios();
		/* the profile's two economy settings are on by default (0.8.22 §2):
		 * credit mode allows all prices to go on the tab, and the rolled rails
		 * are the ladder to practise. The preset carries both; the radio is the
		 * same one-click start, so it turns them on too. */
		openPracticeEconomy();
	}
	cancelCareerPlanning();
	/* the remembered mode names the practice, not the career rule under it:
	 * a plain-open reload reads `freefly` back as this profile */
	saveSetting('mode', want ? MODE_FREEFLY : RULE_CAREER);
	updateRuleHelp(want ? MODE_FREEFLY : RULE_CAREER);
	startGame(game.on ? game.seed : tradeSim.seed, game.on ? game.fixedRate : false, RULE_CAREER,
		game.bot, endlessMode ? (want ? PLAYER_BOT : PLAYER_USER) : game.player);
	refreshPresetUi();
}

/*
 * Difficulty is the skill of the controllers, not a world parameter. A live run
 * keeps its field, purses, pads and clock: only the next bot decision is planned
 * at the new level, so a switch costs no world rebuild. `off` still restarts,
 * because its level fields no rivals at all (a roster change, not a skill), and
 * in the lab the radio only sets the level of the next run instead of starting
 * one.
 */
function setBot(next) {
	/* the practice has one company: the level row is off with the run */
	if (game.freeFly) return;
	if (replay.on || careerInputLocked() || next === game.bot) return;
	saveSetting('bot', next);
	/* a live search is bound to the current roster: a difficulty change
	 * cancels it and restarts the run with the new level */
	if (careerPlanning) {
		cancelCareerPlanning();
		startGame(game.seed, game.fixedRate, game.rule, next, game.player, game.cheat);
		refreshPresetUi();
		return;
	}
	game.bot = next;
	if (!game.on) {
		syncBotRadios();
		refreshGameUi();
		syncSeedUrl();
		refreshPresetUi();
		return;
	}
	/* `off` fields no rivals at all, so it is a roster reset, not a skill */
	if (next === BOT_OFF) {
		startGame(game.seed, game.fixedRate, game.rule, next, game.player, game.cheat);
		refreshPresetUi();
		return;
	}
	if (careerRule()) recordCareerAction('difficulty', { bot: next });
	bot.setLevel(next);
	/* outside a career the level also fields its rival count; the scoreboard's
	 * +/- pins the roster, so a level never overrides a count the player set */
	if (!careerRule() && game.playerCount === 0) {
		const target = bot.spec().count;
		if (activeSlot >= 1 + target) selectSlot(0);
		bot.setRivals(target, game.clockSteps);
		for (let s = 1; s < slotTypes.length; s++) {
			slotTypes[s] = s - 1 < bot.count ? bot.rivalTypes[s - 1] : PLAYER_BOT;
		}
	}
	syncBotRadios();
	refreshGameUi();
	careerRecordingCapture(true);
	syncSeedUrl(replay.on);
	refreshPresetUi();
}

/* the scoreboard +/- sets how many players share the run; a human-only rule
 * keeps YOU human and the rest are rival careers. 0 means the difficulty
 * level picks the rival count */
function playerCountShown() {
	return game.playerCount > 0 ? game.playerCount : 1 + bot.count;
}

function setPlayerCount(delta, replayPlanet) {
	/* the practice has one company: the roster row is off with the run */
	if (game.freeFly) return false;
	if (replay.on || careerInputLocked()) return false;
	/* a roster edit is the fix for an unfair roster: apply the delta and
	 * cancel the live search, restarting it with the new count (WS4 guards) */
	if (careerPlanning) {
		const current = playerCountShown();
		const next = Math.max(1, Math.min(MAX_PLAYERS, current + Math.sign(delta)));
		if (next !== current) {
			game.playerCount = next;
			if (replayPlanet === undefined) saveSetting('players', next);
		}
		cancelCareerPlanning();
		startGame(game.seed, game.fixedRate, game.rule, game.bot, game.player, game.cheat);
		refreshPresetUi();
		return true;
	}
	careerRecordingMark();
	const current = playerCountShown();
	const count = Math.max(1, Math.min(MAX_PLAYERS, current + Math.sign(delta)));
	if (count === current) return false;
	if (delta > 0) {
		const cap = planetUniverseCap();
		if (planetCount >= cap) return false;
		/* A live career must choose the new bot's generated world before enabling
		 * it. The planner keeps existing companies in place and verifies that the
		 * new G=1 HQ has a free, non-heavy, starter-exitable first landing at pay
		 * comparable to the run's original opening band. */
		let home = replayPlanet ?? -1;
		if (careerRule() && replayPlanet === undefined) {
			const expansion = GravityGame.planCareerExpansion(game.galaxy, tradeSim.world, tradeSim,
				planetMask, planetCount, cargoSim);
			if (!expansion) {
				careerNotice('no safe generated HQ is available for another player');
				return false;
			}
			home = expansion.planet;
		}
		if (replayPlanet !== undefined && planetMask[home] !== 0) return false;
		const before = planetMask.slice();
		if (!setPlanetUniverseSize(planetCount + 1, home)) return false;
		let added = -1;
		for (let i = 0; i < cap; i++) {
			if (planetMask[i] && !before[i]) { added = i; break; }
		}
		if (game.on) {
			slotTypes[count - 1] = PLAYER_BOT;
			if (careerRule()) {
				recordCareerAction('playerCount', { delta: 1, planet: added });
				planetBaseStrength[added] = 1;
				portPlanetStrength[added] = 1;
				syncPlanetStrengths();
				bot.addCareerRival(game.galaxy, tradeSim, added, game.clockSteps);
				if (mode === MODE_PORTS) cargoSim.refreshField();
				syncPlanetGravity();
			} else {
				bot.addRival(added, game.clockSteps);
				if (routeRule()) bot.useField(cargoSim, mode);
				game.doneSteps = -1;
				for (let i = 0; i < bot.count; i++) bot.rivals[i].doneSteps = -1;
			}
			game.playerCount = count;
			if (replayPlanet === undefined) {
				saveSetting('players', count);
				saveSetting('universe', planetCount);
			}
			commsInvalidate();
			refreshGameUi();
			refreshPlanetUniverseUi();
			careerRecordingCapture(true);
			syncSeedUrl(replay.on);
			refreshPresetUi();
			return true;
		}
	} else if (game.on) {
		if (activeSlotIndex() === current - 1) selectSlot(0);
		if (careerRule()) {
			cancelTurret(slotTurrets[current - 1]);
			recordCareerAction('playerCount', { delta: -1 });
			slotPaused[current - 1] = false;
			bot.removeCareerRival();
		}
		else bot.removeRival();
		game.playerCount = count;
		if (replayPlanet === undefined) saveSetting('players', count);
		commsInvalidate();
		syncCareerPause();
		refreshGameUi();
		refreshPlanetUniverseUi();
		careerRecordingCapture(true);
		syncSeedUrl(replay.on);
		refreshPresetUi();
		return true;
	}
	game.playerCount = count;
	if (replayPlanet === undefined) saveSetting('players', count);
	if (game.on) startGame(game.seed, game.fixedRate, game.rule, game.bot, game.player, game.cheat);
	else {
		syncScoreControls();
		refreshPlanetUniverseUi();
	}
	syncSeedUrl(replay.on);
	refreshPresetUi();
}

/* the planet-count input and the player +/- reflect the live state */
function refreshPlanetUniverseUi() {
	const cap = planetUniverseCap();
	if (planetCountInputEl) {
		if (document.activeElement !== planetCountInputEl) {
			planetCountInputEl.value = planetCount;
		}
		planetCountInputEl.min = PLANET_UNIVERSE_MIN;
		planetCountInputEl.max = cap;
		planetCountInputEl.disabled = replay.on || careerActionReplay.active;
	}
	const shown = playerCountShown();
	if (playerCountValueEl) playerCountValueEl.textContent = shown;
	if (playerCountDownEl) playerCountDownEl.disabled = replay.on || careerActionReplay.active || shown <= 1;
	if (playerCountUpEl) playerCountUpEl.disabled = replay.on || careerActionReplay.active || shown >= MAX_PLAYERS ||
		planetCount >= cap;
	syncRosterFairness(shown);
}

/* 0.7.47 WS3: highlight the roster counters when no fair opening can seat the
 * live companies. The composition rule (WS2) is evaluated on the live world
 * and mask; a saved-map boot (fixed seats) or a no-HQ start never highlights,
 * because the roster is not the thing that decides the opening. */
function syncRosterFairness(shown) {
	const unfair = !endlessMode && !practiceRun() && careerRule() && !careerPlanning &&
		game.startMode === GravityGame.START_PLANET &&
		tradeSim.world && planetMask;
	let ok = true;
	if (unfair) {
		const comp = GravityGame.startComposition(tradeSim.world, planetMask, planetCount,
			shown, cargoSim, game.startMode, game.market.empty, game.market.heavy);
		ok = comp.ok;
	}
	const cls = 'rosterUnfair';
	if (playerCountRowEl) playerCountRowEl.classList.toggle(cls, !ok);
	if (planetRowEl) planetRowEl.classList.toggle(cls, !ok);
}

function setSlotType(slot, next) {
	if (replay.on || careerInputLocked() || careerPlanning) return;
	if (slot < 0 || slot >= slotTypes.length) return;
	const normalized = next === PLAYER_BOT ? PLAYER_BOT : PLAYER_USER;
	if (slotTypes[slot] === normalized && (slot !== 0 || game.player === normalized)) return;
	recordCareerAction('controller', { player: normalized }, slot);
	slotTypes[slot] = normalized;
	if (slot === 0) {
		game.player = normalized;
		saveSetting('player', normalized);
	}
	/* a career keeps its map, purses and pads: a ticked box hands the player
	 * over on the spot instead of wiping the run. The whole page follows the
	 * flip, because the helper buttons and the launch gate read who flies the
	 * active slot, not only which row is selected. */
	if (game.on && careerRule()) {
		applySlotTypeNow(slot);
		refreshGameUi();
		careerRecordingCapture(true);
		syncSeedUrl(replay.on);
		refreshPresetUi();
		return;
	}
	if (game.on) startGame(game.seed, game.fixedRate, game.rule, game.bot, slotTypes[0], game.cheat);
	else syncScoreControls();
	syncSeedUrl(replay.on);
	refreshPresetUi();
}

/* hand one career player over between the keyboard and the bot without a restart */
function applySlotTypeNow(slot) {
	cancelTurret(slotTurrets[slot]);
	setCareerPaused(!slotIsBot(slot) && pauseOnLanding && slotSim(slot).status !== STATUS_FLYING, slot);
	if (slot === 0) {
		bot.setPlayerType(slotTypes[0]);
		playerBotSyncNeeded = true;
		bot.attachCareerPlayer(game.career, cargoSim);
		return;
	}
	const rival = bot.rivals[slot - 1];
	bot.careerDropQueue(rival);
	bot.rivalTypes[slot - 1] = slotTypes[slot];
	if (!slotIsBot(slot) && rival.sim.status !== STATUS_FLYING) syncUserRivalFields();
}

/* one selection for the whole page: the HUD, career panels and pads follow it,
 * and a user slot is flown by hand from wherever the selection sits */
function selectSlot(slot) {
	if (!game.on || (replay.on && !replay.career)) return;
	if (slot < 0 || slot >= slotCount()) return;
	if (replay.on && replay.career) careerRecording.follow = -1;
	if (slot === activeSlot) return;
	if (helperState.active) stopHelper();
	lastAimTrace.origin = -1;
	const prev = activeSlot;
	/* A human player's live trace belongs to that player's turn: the canvas
	 * traces the selected player, never two players at once. The plan and the
	 * armed aim survive in slotPlans/slotAim, so coming back restores the shot
	 * (and re-traces it) instead of leaving a second line behind. */
	if (!slotIsBot(prev)) slotSim(prev).predCount = 0;
	slotAim[prev].armed = armed;
	slotAim[prev].body = aimBody;
	slotAim[prev].angle = aimAngle;
	slotAim[prev].speed = aimSpeed;
	aiming = false;
	pressing = false;
	savedArmed = false;
	blockedPlanet = -1;
	blockedKind = 0;
	blockedBy = -1;
	clearBurnAim();
	activeSlot = slot;
	turret = slotTurrets[slot];
	const nextAim = slotAim[slot];
	armed = nextAim.armed;
	aimBody = nextAim.body;
	aimAngle = nextAim.angle;
	aimSpeed = nextAim.speed;
	if (armed && aimBody >= 0) {
		placeGripFromSpeed();
		if (activeSim().predCount < 2) dirty = true;
	} else {
		refreshAimLabel();
	}
	refreshPredGain();
	/* the shop follows the newly selected ship, and the trace is traced again */
	careerFollow = true;
	dirty = true;
	launchState = -1;
	refreshGameUi();
}

/* ── stop & bot launches ── stopGame, the player-seat bot launch */

/* back to lab: the world stays, the clock returns to real time, a running flight continues */
function stopGame() {
	careerRecordingClear();
	const wasCareer = careerRule();
	cancelCareerWait();
	for (let s = 0; s < slotTurrets.length; s++) cancelTurret(slotTurrets[s]);
	slotPaused.fill(false);
	worldHold = false;
	stopReplay();
	cancelTurret();
	careerPaused = false;
	if (scene.setFrozen) scene.setFrozen(false);
	clearBurnAim();
	linkNote = '';
	game.on = false;
	/* back to the lab roster: re-fit the magnitude range and re-sample the
	 * far border for it (atomic per level — nothing blanks) */
	if (typeof GravityField !== 'undefined' && GravityField.markToneFit) GravityField.markToneFit();
	if (fieldRenderer && fieldRenderer.invalidate) fieldRenderer.invalidate();
	/* leaving a max-distance run: drop the long-strip stamp from every sim and
	 * the mode ships, and return the world to the topology's own dimensions, so
	 * a later lab/tour run does not inherit the 4800 × 1000 strip, its
	 * maxDist/returnToStart flags or a stale rule (0.8.1 §3 cleanup) */
	if (maxDistMode) resetMaxDistRun();
	applyExperiment();
	activeSlot = 0;
	turret = slotTurrets[0];
	predGain = 0;
	if (wasCareer) resetPlayback();
	else refreshPlaybackUi();
	cargoSim.setLaunchNetwork(null, null);
	tradeSim.setEmptyMask(null);
	if (scene.setStarMask) scene.setStarMask(null);
	if (scene.setFogMask) scene.setFogMask(null);
	fogViewKey = '';
	resetAllRouteBest();
	updateRuleHelp(selectedHelpRule());
	scene.setGameClock(false);
	cargoSim.stepLimit = Infinity;
	cargoSim.limitReason = END_TIME;
	launchState = -1;
	hideCopyText();
	refreshSelected();
	refreshGameUi();
	syncSeedUrl();
}

function launchPlayerBotIfReady(budgetMs, force) {
	if (!slotIsBot(0) || cargoSim.status === STATUS_FLYING || slotFlownDone(0)) return true;
	if (careerRule()) return careerPlayerBotLaunch();
	if (playerBotSyncNeeded) {
		bot.syncPlayer(cargoSim, game.money, game.shots.length,
			game.steps, game.length, game.doneSteps, game.clockSteps);
		playerBotSyncNeeded = false;
	}
	while (true) {
		const ready = bot.tickPlayer(game.clockSteps, game.market, force ? 1e9 : budgetMs);
		if (!ready) {
			if (!force) return false;
			continue;
		}
		break;
	}
	if (!bot.playerPlanValid(game.clockSteps, game.market)) return true;
	const origin = bot.player.planOrigin;
	const angle = GravityGame.angleOf(bot.player.planAngleU);
	const speed = GravityGame.speedOf(bot.player.planSpeedU);
	if (activeSlotIndex() === 0) {
		aimBody = origin;
		aimAngle = angle;
		aimSpeed = speed;
		placeGripFromSpeed();
		armed = true;
		fire(NO_ABORT);
		return true;
	}
	cargoSim.fieldT = tradeSim.t;
	cargoSim.fieldRate = scene.trade.speed;
	cargoSim.stepLimit = ruleSpec().capSteps;
	cargoSim.limitReason = END_TIME;
	game.shots.push(GravityGame.createShot(MODE_PLANETS, origin,
		bot.player.planAngleU, bot.player.planSpeedU, NO_ABORT));
	cargoSim.predict(origin, angle, speed);
	cargoSim.launch(origin, angle, speed);
	GravityGame.beginFlight(game.money, cargoSim);
	refreshGameUi();
	return true;
}

/*
 * YOU as a bot in career: the bot shops between flights and picks the shot, but
 * the page fires it through the same turret queue a hand-aimed launch uses, so
 * the world clock, the HUD and the flight end stay exactly as if YOU aimed.
 */
function careerPlayerBotLaunch() {
	/* The endless explorer never queues a career trade launch from a landing. */
	if (endlessMode && practiceRun()) return true;
	const career = game.career;
	if (career.ended !== GravityGame.CAREER_OPEN || slotTurrets[0].pending) return true;
	if (cargoSim.status === STATUS_FLYING) return true;
	const ready = bot.tickCareerPlayer(game.clockSteps, game.market, tradeSim,
		playerBotSyncNeeded);
	playerBotSyncNeeded = false;
	if (!ready) return true;
	const plan = bot.careerPlayerPlan();
	const selected = activeSlotIndex();
	if (selected !== 0) selectSlot(0);
	aimBody = plan.origin;
	aimAngle = plan.angle;
	aimSpeed = plan.speed;
	placeGripFromSpeed();
	dirty = true;
	armed = true;
	queueTurretShot(plan.body);
	if (selected !== 0) selectSlot(selected);
	return true;
}

/* ── step loop ── career world advance, stepCareerGame, stepGame, bot and replay burns */

function advanceCareerWorld() {
	tradeSim.advanceTo(tradeSim.t + DT * scene.trade.speed);
	cargoSim.fieldT = tradeSim.t;
	/* the rivals below already see what the auction settled on this step */
	stepCareerAuction();
	/* pending hand-flown barrels keep their slot: the gun must not place a
	 * company while its queued shot is still waiting to fire */
	let handQueued = 0;
	for (let s = 1; s < slotTurrets.length; s++) {
		if (slotTurrets[s].pending) handQueued |= 1 << (s - 1);
	}
	bot.stepCareer(game.clockSteps, game.market, tradeSim, scene.trade.speed, handQueued);
	/* the bought fleet flies after the rivals: the company pads are already
	 * advanced by the owner's careerAdvance above (0.7.45) */
	bot.stepFleet(game.clockSteps, game.market, tradeSim, scene.trade.speed);
}

/* 0.8.21 §7: the scout flies its own trajectory on the world clock — it is no
 * company vessel, so it moves even while the flagship sits on a pad. Every
 * discovery along the path re-masks the view; any flight end consumes it. */
const satelliteEnded = [];

function stepCareerSatellite() {
	if (!game.career || !game.career.satellite) return;
	const field = game.fog ? syncExplorerFogField() : null;
	if (GravityGame.stepSatellites(game.galaxy, game.clockSteps, field, satelliteEnded) > 0) {
		fogRevision++;
		syncFogView();
	}
	if (!satelliteEnded.length) return;
	for (let i = 0; i < satelliteEnded.length; i++) {
		const record = satelliteEnded[i];
		if (record.endReason === GravitySim.END_IMPACT && !GravityGame.starWorld(record.career, record.endBody)) {
			careerNotice('scout down on ' + planetName(record.endBody) + ' · map revealed');
		} else if (record.endReason === GravitySim.END_IMPACT) {
			careerNotice('scout burned up in a star · map revealed');
		} else {
			/* no time cap: a scout that lands nowhere left the field */
			careerNotice('scout lost · ' + (record.endReason === GravitySim.END_EXIT ? 'left the map' : 'flight ended'));
		}
	}
	satelliteEnded.length = 0;
	careerChanged();
}

function advanceCareerOneStep() {
	const flying = cargoSim.status === STATUS_FLYING;
	let manualRivals = 0;
	for (let i = 0; i < bot.count; i++) {
		if (!bot.isRivalBot(i) && bot.rivals[i].sim.status === STATUS_FLYING) manualRivals |= 1 << i;
	}
	careerBotBurn();
	game.clockSteps++;
	/* the debris field (0.8.8) advances on this clock step before anything
	 * samples it: careerWeatherWear below and the rivals inside
	 * advanceCareerWorld all read the same field time. The step guard makes
	 * the later stepCareerGame call a no-op. */
	GravityGame.advanceDebris(game.market, tradeSim, game.clockSteps);
	GravityGame.advanceReportRange(game.market, tradeSim, game.clockSteps);
	const moves = flying && cargoSim.liveSteps < cargoSim.stepLimit;
	GravityGame.careerAdvance(game.career, 1, moves,
		Math.sqrt(cargoSim.cargo.vx * cargoSim.cargo.vx + cargoSim.cargo.vy * cargoSim.cargo.vy));
	if (flying) {
		cargoSim.stepOne();
		/* the practice ghost mirror (0.8.22 §5 item 1): keep the pooled copy
		 * level with the live trail while the flight is alive — the sim's own
		 * finish() clears the trail inside the ending step, so the last whole
		 * copy is the flight's path */
		if (practiceRun()) practiceGhostCapture(cargoSim);
	}
	/* A forecast on a seam must see the same roster at every playback speed. */
	if (flying && endlessMode) slideEndlessWorldIfMoved();
	stepCareerSatellite();
	if (game.career && game.career.evacuating) {
		const arrived = !GravityGame.advanceEvacuation(game.career, cargoSim, game.clockSteps, tradeSim);
		if (arrived) endGameEvacuation(0);
	}
	if (moves) {
		GravityGame.careerWeatherWear(game.career, cargoSim);
		GravityGame.stepHarvest(game.money, game.market, cargoSim, game.clockSteps);
	}
	const medicSlot = !flying && game.career ? game.career.tasks[GravityGame.MEDIC_SLOT] : null;
	const medicKindBefore = medicSlot ? medicSlot.kind : -1;
	const medicPatientsBefore = medicSlot ? medicSlot.patients : -1;
	/* §7 automatic race-start placement: the gun moves the entered flagship to
	 * the race planet (a queued barrel or a live flight defers it) */
	if (game.career && GravityGame.sportGunStep(game.career, cargoSim,
			game.clockSteps, slotTurrets[0].pending)) {
		hudAt = -Infinity;
		careerNotice('race start · placed on ' + planetName(game.career.at));
		refreshGameUi();
	}
	advanceCareerWorld();
	if (careerRule() && game.fog && game.clockSteps % 60 === 0) updateExplorerReveals();
	stepPracticeFog();
	if (!flying && game.career && game.career.ended === GravityGame.CAREER_OPEN) {
		let dirtyTasks = medicSlot !== null &&
			(medicSlot.kind !== medicKindBefore || medicSlot.patients !== medicPatientsBefore);
		if (game.clockSteps % 60 === 0) {
			let expired = false;
			for (let i = 0; i < GravityGame.BOARD_SIZE; i++) {
				const task = game.career.tasks[i];
				if (task.kind !== GravityGame.TASK_NONE && game.clockSteps > task.deadline) {
					expired = true;
					break;
				}
			}
			/* a rival's entry (or an event announcing or closing) moves the
			 * shared sport offer behind the rendered board row */
			if (expired || GravityGame.sportMirrorStale(game.career)) {
				GravityGame.refreshBoard(game.career, tradeSim, game.clockSteps);
				dirtyTasks = true;
			}
		}
		if (dirtyTasks) {
			if (careerTaskEl && activeCareer() === game.career) {
				careerTaskEl.innerHTML = taskBlockHtml(game.career);
			}
			updateLiveHud();
		}
	}
	if (flying && cargoSim.status !== STATUS_FLYING) endGameFlight();
	if (manualRivals) {
		for (let i = 0; i < bot.count; i++) {
			if ((manualRivals & (1 << i)) && bot.rivals[i].sim.status !== STATUS_FLYING) endUserRivalFlight(i);
		}
	}
	/* New colonies may join the moving field between flights, not between frames. */
	if (mode === MODE_PORTS && cargoSim.bodyCount !== tradeSim.portCount && !clockDriverFlying() && syncPortRoster()) {
		syncUserRivalFields();
		fieldChanged();
	}
}

/* Frame time only decides how many settled steps to show, never when a ship
 * lands or which trade state the bot sees on a given step. */
function stepCareerGame(dt) {
	applyCareerActionsDue();
	if (careerAuctionActive() || careerWaitBusy() || careerPaused) { playAcc = 0; return; }
	tickTurrets();
	playAcc = Math.min(PLAY_MAX * 0.1, playAcc + dt * playScale());
	for (let n = 0; playAcc >= DT && n < MAX_GAME_STEPS; n++) {
		if (!careerWorldOpen() && !clockDriverFlying()) {
			playAcc = 0;
			if (careerActionReplay.active) finishCareerActionsReplay();
			return;
		}
		playAcc -= DT;
		if (slotIsBot(0)) careerPlayerBotLaunch();
		advanceCareerOneStep();
		tickTurrets();
		applyCareerActionsDue();
		if (careerPaused || careerWaitBusy()) { playAcc = 0; return; }
	}
}

/*
 * Playback scales the wall-clock slice fed to the fixed-step physics. Player
 * and rivals step in exact integer DT lockstep against the shared planet
 * market; if a rival is searching its next shot, clockSteps pauses for a few
 * 3 ms slices and resumes from the exact same step.
 */
function stepGame(now, dt) {
	if (replay.on && replay.career) {
		advanceCareerReplay(dt, false);
		return;
	}
	/* WS4: while the opening search is still planning, the run is open but
	 * no career exists yet, so the career clock holds */
	if (careerRule() && !replay.on) {
		if (careerPlanning) return;
		stepCareerGame(dt);
		return;
	}
	if (routeRule()) {
		playAcc = 0;
		if (replay.on) {
			if (!cargoSim.routeActive && cargoSim.predCount >= 2) finishRouteReplay();
			return;
		}
		bot.tickRoute(BOT_STEP_MS);
		const count = slotCount();
		const active = activeSlotIndex();
		for (let s = 0; s < count; s++) {
			if (s === active || slotIsBot(s)) continue;
			const bgSim = slotSim(s);
			if (!bgSim.routeActive) continue;
			bgSim.routeStep(2);
			syncSlotRouteFromSim(s, slotAim[s].body);
			if (!bgSim.routeActive) {
				rememberSlotRouteBest(s, slotAim[s].body,
					GravityGame.angleUnits(slotAim[s].angle),
					GravityGame.speedUnits(slotAim[s].speed));
			}
		}
		syncPlayerBotAim();
		syncRoutePlan();
		return;
	}
	if (replay.on && replay.phase !== PHASE_FLY && now >= replay.until) advanceReplay(now);
	const capSteps = ruleSpec().capSteps;
	if (!clockDriverFlying()) {
		playAcc = 0;
		if (replay.on) return;
		if (!hasLiveUser()) {
			if (slotIsBot(0) && !slotFlownDone(0)) {
				launchPlayerBotIfReady(BOT_STEP_MS, false);
			} else if (bot.count > 0) {
				bot.prepareStep(game.clockSteps, game.market, capSteps, BOT_STEP_MS, false);
			}
			return;
		}
		bot.tickIdle(game.clockSteps, game.market, BOT_STEP_MS);
		if (slotIsBot(0) && !slotFlownDone(0)) {
			if (playerBotSyncNeeded) {
				bot.syncPlayer(cargoSim, game.money, game.shots.length,
					game.steps, game.length, game.doneSteps, game.clockSteps);
				playerBotSyncNeeded = false;
			}
			bot.tickPlayer(game.clockSteps, game.market, BOT_STEP_MS);
		}
		return;
	}
	let scale = playScale() * (replay.on ? REPLAY_SPEEDS[replay.speed] : 1);
	if (scale > PLAY_MAX) scale = PLAY_MAX;
	playAcc += dt * scale;
	if (playAcc > PLAY_MAX * 0.1) playAcc = PLAY_MAX * 0.1;
	let wasSlot0Flying = cargoSim.status === STATUS_FLYING;
	let wasUserRivalMask = 0;
	for (let i = 0; i < bot.count; i++) {
		if (!bot.isRivalBot(i) && bot.rivals[i].sim.status === STATUS_FLYING) {
			wasUserRivalMask |= 1 << i;
		}
	}
	let stepsDone = 0;
	while (clockDriverFlying() && playAcc >= DT && stepsDone < MAX_GAME_STEPS) {
		if (!bot.prepareStep(game.clockSteps, game.market, capSteps, BOT_STEP_MS, false)) {
			playAcc = 0;
			break;
		}
		if (!replay.on && !launchPlayerBotIfReady(BOT_STEP_MS, false)) {
			playAcc = 0;
			break;
		}
		if (cargoSim.status === STATUS_FLYING) wasSlot0Flying = true;
		advanceGameOneStep();
		playAcc -= DT;
		stepsDone += 1;
	}
	if (wasSlot0Flying || cargoSim.status === STATUS_FLYING) {
		tradeSim.advanceTo(cargoSim.flightFieldT);
	} else {
		for (let i = 0; i < bot.count; i++) {
			const rSim = bot.rivals[i].sim;
			if ((wasUserRivalMask & (1 << i)) || rSim.status === STATUS_FLYING) {
				tradeSim.advanceTo(rSim.flightFieldT);
				break;
			}
		}
	}
	if (wasSlot0Flying && cargoSim.status !== STATUS_FLYING) {
		if (!clockDriverFlying()) playAcc = 0;
		endGameFlight();
	}
	for (let i = 0; i < bot.count; i++) {
		if ((wasUserRivalMask & (1 << i)) && bot.rivals[i].sim.status !== STATUS_FLYING) {
			if (!clockDriverFlying()) playAcc = 0;
			endUserRivalFlight(i);
		}
	}
}

/*
 * The bot flying YOU in career burns the impulse drive on its own schedule; the
 * page only records the burn into the live shot, so a replay re-flies it at the
 * same step, and refreshes the continuation preview.
 */
function careerBotBurn() {
	if (!careerRule() || replay.on || !slotIsBot(0)) return false;
	if (!game.career || cargoSim.status !== STATUS_FLYING) return false;
	const step = cargoSim.liveSteps;
	const explorer = endlessMode && practiceRun();
	const burn = explorer ? explorerBurn(game.career, cargoSim)
		: bot.tickCareerPlayerFlight(game.clockSteps, game.market);
	if (!burn) return false;
	if (game.shots.length > 0) {
		game.shots[game.shots.length - 1].burns.push(GravityGame.createBurn(step,
			GravityGame.angleUnits(burn.angle), GravityGame.speedUnits(burn.dv)));
	}
	dirty = true;
	if (explorer) return true;
	careerNotice('bot burn Δv ' + burn.dv.toFixed(1) + ' px/s → P' + burn.body +
		' · fuel ' + game.career.ship.fuelKg.toFixed(1) + ' kg');
	refreshGameUi();
	return true;
}

function applyReplayBurns() {
	const rShot = replay.activeShot;
	if (!rShot || !rShot.burns) return;
	while (replay.burnIndex < rShot.burns.length &&
		rShot.burns[replay.burnIndex].step === cargoSim.liveSteps) {
		const b = rShot.burns[replay.burnIndex++];
		const angle = GravityGame.angleOf(b.angle);
		const dv = GravityGame.speedOf(b.dv);
		const ok = careerRule()
			? GravityGame.careerBurn(game.career, cargoSim, angle, dv)
			: cargoSim.burn(angle, dv);
		if (!ok) continue;
		if (game.shots.length > 0) {
			game.shots[game.shots.length - 1].burns.push(
				GravityGame.createBurn(b.step, b.angle, b.dv));
		}
		dirty = true;
	}
}

function advanceGameOneStep() {
	if (careerRule() && !replay.on) {
		advanceCareerOneStep();
		return;
	}
	let endedLimit = false;
	if (cargoSim.status === STATUS_FLYING && cargoSim.liveSteps >= cargoSim.stepLimit) {
		cargoSim.stepOne();
		endedLimit = true;
	}
	/* career rivals own their flights: the bot steps and lands every company
	 * on the same world clock, whoever flies it */
	if (!careerRule()) {
		for (let i = 0; i < bot.count; i++) {
			const r = bot.rivals[i];
			if (bot.isRivalBot(i) || r.sim.status !== STATUS_FLYING) continue;
			if (r.sim.liveSteps < r.sim.stepLimit) continue;
			r.sim.stepOne();
			GravityGame.endFlight(r.ledger);
			if (r.sim.endReason === END_IMPACT && r.sim.endBody >= 0) {
				r.basePlanet = r.sim.endBody;
			}
			r.steps += r.sim.liveSteps;
			r.length += r.sim.flightLength;
			endedLimit = true;
		}
	}
	if (endedLimit && (!clockDriverFlying() ||
		(cargoSim.status !== STATUS_FLYING && !rivalFlying(false)))) {
		return;
	}
	if (replay.on && cargoSim.status === STATUS_FLYING) applyReplayBurns();
	game.clockSteps += 1;
	/* the debris field steps with the clock, before the wear reads below */
	if (careerRule()) GravityGame.advanceDebris(game.market, tradeSim, game.clockSteps);
	GravityGame.advanceReportRange(game.market, tradeSim, game.clockSteps);
	if (careerRule()) GravityGame.careerAdvance(game.career, 1,
		cargoSim.status === STATUS_FLYING && cargoSim.liveSteps < cargoSim.stepLimit,
		Math.sqrt(cargoSim.cargo.vx * cargoSim.cargo.vx + cargoSim.cargo.vy * cargoSim.cargo.vy));
	if (cargoSim.status === STATUS_FLYING) {
		cargoSim.stepOne();
		if (careerRule()) GravityGame.careerWeatherWear(game.career, cargoSim);
		GravityGame.stepHarvest(game.money, game.market, cargoSim, game.clockSteps);
		if (ruleSpec().stopOnTour && cargoSim.visitedCount === planetCount && game.doneSteps < 0) {
			game.doneSteps = game.steps + cargoSim.visitStep;
		}
	}
	if (careerRule()) bot.stepCareer(game.clockSteps, game.market, tradeSim, scene.trade.speed);
	else bot.stepOne(game.clockSteps, game.market);
}

/* ── flight end ── bot settle, endGameFlight, rival flight end, evacuation */

function settleBotsWhenUsersDone() {
	if (hasLiveUser() || replay.on) return;
	const spec = ruleSpec();
	if (slotIsBot(0) && !slotFlownDone(0)) return;
	if (bot.count > 0) {
		game.clockSteps = bot.settle(game.clockSteps, game.market, spec.capSteps);
	}
}

function endGameFlight() {
	clearBurnAim();
	/* 0.8.22 §5 item 2: read the preview error against the launch capture and
	 * the ghost mirror (the live trail itself is already gone here — the sim's
	 * finish() cleared it inside the ending step) */
	if (practiceRun()) practicePreviewReadError(cargoSim);
	const spec = ruleSpec();
	if (spec.stopOnTour && cargoSim.visitedCount === planetCount && game.doneSteps < 0) {
		game.doneSteps = game.steps + cargoSim.visitStep;
	}
	if (careerRule()) {
		const career = game.career;
		const delivered = career.delivered;
		const competitions = career.competitions;
		GravityGame.careerEndFlight(career, cargoSim, tradeSim, game.clockSteps);
		bot.traceCareerLanding(career, cargoSim, game.clockSteps);
		/* a miss is announced, not left for the player to infer from a HUD tag:
		 * the same sentence the trace and the status line print */
		const outcome = GravityGame.flightOutcomeText(cargoSim, career);
		if (outcome !== '') careerNotice(outcome + ' · the tow is the way back');
		autoRepairOnLanding();
		if (career.delivered > delivered) careerPhoto('delivery');
		else if (career.competitions > competitions) careerPhoto('sport');
		/* the shop follows the ship again after every landing / stranding */
		careerFollow = true;
		/* default: freeze the world clock at flight end (rivals too) so
		 * the next shot can be aimed in peace; the setting can turn it off */
		if (pauseOnLanding && !replay.on && !careerActionReplay.active && !slotIsBot(0)) setCareerPaused(true, 0);
	} else GravityGame.endFlight(game.money);
	game.steps += cargoSim.liveSteps;
	game.length += cargoSim.flightLength;
	if (maxDistRule()) recordSlotFarthest(0, cargoSim);
	playerBotSyncNeeded = true;
	const settleRivals = !careerRule() && !hasLiveUser() &&
		((slotBroke(0) && !(spec.stopOnTour && game.doneSteps >= 0)) ||
			(spec.maxShots > 0 && game.shots.length >= spec.maxShots));
	if (settleRivals && bot.count > 0) {
		game.clockSteps = bot.settle(game.clockSteps, game.market, spec.capSteps);
	}
	if (replay.on) {
		replay.activeShot = null;
		replay.burnIndex = 0;
		replay.phase = PHASE_GAP;
		replay.until = performance.now() + REPLAY_GAP_MS / REPLAY_SPEEDS[replay.speed];
	}
	moneyToastFor(0, cargoSim, game.money, game.shots.length);
	/* the readout goes to the notice row after the outcome line so the number
	 * survives a miss, where it matters most */
	if (practiceRun()) practicePreviewAnnounce();
	refreshGameUi();
}

function endUserRivalFlight(rIdx) {
	if (pauseAllowed() && pauseOnLanding && !careerActionReplay.active) setCareerPaused(true, rIdx + 1);
	const r = bot.rivals[rIdx];
	if (!careerRule()) settleBotsWhenUsersDone();
	if (maxDistRule()) recordSlotFarthest(rIdx + 1, r.sim);
	moneyToastFor(rIdx + 1, r.sim, r.ledger, r.shots.length);
	refreshGameUi();
}

function endGameEvacuation(slot) {
	clearBurnAim();
	const career = slot === 0 ? game.career : bot.rivals[slot - 1].career;
	if (!career) return;
	GravityGame.refreshBoard(career, tradeSim, game.clockSteps);
	careerFollow = true;
	if (slot === 0) playerBotSyncNeeded = true;
	if (pauseOnLanding && !replay.on && !careerActionReplay.active && !slotIsBot(slot)) {
		setCareerPaused(true, slot);
	}
	cargoSim.predCount = 0;
	careerNotice('evacuated to HQ ' + planetName(career.hq) + ' · paid ' +
		(career.evacLastPaid || 0).toFixed(2));
	commsInvalidate();
	careerChanged();
}

function signedMoney(value) {
	return (value < 0 ? '−' : '+') + Math.abs(value).toFixed(2);
}
