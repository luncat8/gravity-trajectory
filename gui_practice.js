/*
 * The free-fly practice panel (0.8.22 §6):
 *
 *	atmosphere radius ×   ffAtmosR       0…2   multiplies every air disc
 *	atmosphere density ×  ffAtmosD       0…2   the gas itself (brake + scoop)
 *	gas worlds            ffGasWorlds    0…6   how many worlds refuel a scoop
 *	all atmospheres       ffAllAtmos on/off   brake everywhere, scoop on gas
 *	stars                 ffStars     on/off   the practice starfield
 *	↺ new field / new seed             reseed and clear the trail
 *
 * The friction × slider (the experimental `atmosDrag`) is the practice's too,
 * so it is not duplicated here. Two classes of knob:
 *
 *  - density, friction, the all-atmospheres box and the sim clocks apply live
 *    to the live step and the next prediction trace (the sims read them every
 *    frame);
 *  - radius and the gas roster change geometry, so they land on the restart
 *    `startGame` runs — and a change made in flight waits for the next landing
 *    (`practicePanelIdle`), so the environment never changes under a flight.
 *
 * The practice opens in space (0.8.23): a coasting ship in the middle of the
 * field, clock running, tank full and FC-1 fitted, so the first thing a dive
 * into a sky does is brake and scoop — the gas is the subject.
 *
 * Part of the gui family (0.5 plan): a flat global script, no IIFE, no build,
 * file:// friendly. Loaded by index.html after gui_predict.js.
 */

'use strict';

const freeflyPanelEl = $('freeflyPanel');
const ffAtmosREl = $('ffAtmosR');
const ffAtmosDEl = $('ffAtmosD');
const ffGasWorldsEl = $('ffGasWorlds');
const ffAllAtmosEl = $('ffAllAtmos');
const ffStarsEl = $('ffStars');
const ffAtmosRLabelEl = $('ffAtmosRLabel');
const ffAtmosDLabelEl = $('ffAtmosDLabel');
const ffGasWorldsLabelEl = $('ffGasWorldsLabel');
const ffReseedBtn = $('ffReseed');
const ffNewSeedBtn = $('ffNewSeed');
const ffPanelTagEl = $('ffPanelTag');

/* the three knobs that change geometry, and the one that only paints */
let practiceAtmosRadius = readSetting('ffAtmosR');
let practiceAtmosDensity = readSetting('ffAtmosD');
let practiceGasWorlds = readSetting('ffGasWorlds');
let practiceAllAtmos = readSetting('ffAllAtmos');
let practiceStars = readSetting('ffStars');
/* the geometry a live run was built with: a practice in flight compares its
 * knobs against this, so a pending change can wait for the landing */
const practiceField = { atmosR: 1, gasWorlds: 2 };
let practicePending = false;

/* the practice is the run, not the switch: a saved map or a link that never
 * opened the profile is not a practice however the setting stands. `game.freeFly`
 * is the run's intent and `startGame` re-opens the law from it on every start,
 * so the two agree wherever this is asked. */
function practiceRun() {
	return game.on && game.rule === RULE_CAREER && Boolean(game.freeFly);
}

function practiceRadiusLabel(value) {
	return 'radius ×' + (Math.round(value * 10) / 10);
}

function practiceDensityLabel(value) {
	return 'density ×' + (Math.round(value * 10) / 10);
}

function practiceGasLabel(value) {
	return value + (value === 1 ? ' world' : ' worlds');
}

/* the gas scale the sims actually carry: the panel's value inside a practice,
 * plain 1 everywhere else, so a knob left over from a practice never thickens
 * a career's (or the lab's) air. The radius reads the same way, below. */
function practiceDensityScale() {
	return practiceRun() ? practiceAtmosDensity : 1;
}

/* the geometry knobs the live run was built with, or the stored ones when no
 * practice is running: what a rebuild has to reproduce */
function practiceFieldAtmosRadius() {
	return practiceRun() && !practicePending ? practiceField.atmosR : practiceAtmosRadius;
}

function practiceFieldGasWorlds() {
	return practiceRun() && !practicePending ? practiceField.gasWorlds : practiceGasWorlds;
}

/* one density scale for every sim that brakes on gas: the live sim, the
 * prediction and the probe all read it on their next advance, like the
 * friction slider — no restart, no re-trace */
function applyPracticeDensity() {
	const mul = practiceDensityScale();
	cargoSim.setCollector(cargoSim.collector, cargoSim.atmosDrag, cargoSim.atmosProfile, mul);
	helperProbe.setCollector(helperProbe.collector, helperProbe.atmosDrag,
		helperProbe.atmosProfile, mul);
	/* the bot's own friction push comes from the slider; only the gas changes */
	bot.setCollector(atmosDrag, mul);
}

/* the panel's geometry, opened on the run this start builds: the discs a
 * practice flew with are the discs it has, and an in-flight edit waits */
function applyPracticePanel() {
	practiceField.atmosR = practiceAtmosRadius;
	practiceField.gasWorlds = practiceGasWorlds;
	practicePending = false;
	if (scene.setStars) scene.setStars(practiceStars);
	applyPracticeDensity();
	/* the collector is the scoop end of the gas law and a practice is for
	 * practising it (§5): the practice hull carries FC-1 from the start, and
	 * the shop's stow button still drops it for a brake-only pass */
	if (practiceRun() && game.career && game.career.ship &&
		!game.career.ship.fuelCollector) {
		/* the fit re-prices the hull itself (refitShip inside the toggle) */
		GravityGame.toggleFuelCollector(game.career);
	}
}

/* a geometry knob changed: a landed practice restarts so the field (and every
 * disc in it) is the one the panel now describes; a flying one waits */
function practiceFieldChanged(reason) {
	/* a knob turned back to the geometry the run was built with asks for
	 * nothing: the pending rebuild is withdrawn, so a round trip through the
	 * sliders never restarts a practice */
	practicePending = practiceField.atmosR !== practiceAtmosRadius ||
		practiceField.gasWorlds !== practiceGasWorlds;
	if (!practicePending) {
		refreshPracticePanelUi();
		return false;
	}
	if (!practiceRun() || !practicePanelIdle()) {
		careerNotice('field change waits for the landing');
		refreshPracticePanelUi();
		return false;
	}
	careerNotice(reason + ' · new field');
	startGame(game.seed, game.fixedRate, RULE_CAREER, game.bot, game.player, game.cheat);
	practicePending = false;
	refreshPracticePanelUi();
	return true;
}

/* A practice has no landing to wait for (0.8.23): it opens in space and
 * coasts, so a geometry edit is applied at once — the field is rebuilt on the
 * panel's knobs exactly like ↺ new field, and the practice is flying the new
 * discs a frame later. The `practicePending` machinery stays for the notice
 * and the tag, but nothing can leave it pending now. */
function practicePanelIdle() {
	return true;
}

/* a pending geometry change lands with the flight: the run is rebuilt on the
 * panel's knobs, once, at the first landing after the edit. The pending flag
 * stays up through the restart — that is what makes the rebuild read the new
 * knobs — and the start clears it once the field is built. */
function practiceFieldSync() {
	if (!practicePending || !practicePanelIdle()) return false;
	if (practiceField.atmosR === practiceAtmosRadius &&
		practiceField.gasWorlds === practiceGasWorlds) {
		practicePending = false;
		return false;
	}
	startGame(game.seed, game.fixedRate, RULE_CAREER, game.bot, game.player, game.cheat);
	careerNotice('field rebuilt · ' + practiceGasLabel(practiceGasWorlds));
	return true;
}

/* ── the controls ─────────────────────────────────────────────────────── */

/* a live knob: the sims read the value on their next step */
function setPracticeAtmosDensity(next, persist) {
	const value = Number.isFinite(next) ? Math.max(0, Math.min(2, Math.round(next * 100) / 100)) : 1;
	if (value === practiceAtmosDensity) return false;
	practiceAtmosDensity = value;
	if (persist !== false) saveSetting('ffAtmosD', value);
	if (ffAtmosDEl) ffAtmosDEl.value = String(value);
	if (ffAtmosDLabelEl) ffAtmosDLabelEl.textContent = practiceDensityLabel(value);
	applyPracticeDensity();
	cancelHelperForChange('density');
	hudAt = -Infinity;
	return true;
}

function onPracticeAtmosDensityInput() {
	/* a live knob in flight too: the next step and the next prediction trace
	 * read it, and the environment of the flight in progress never changes
	 * under it beyond the gas it is already in */
	if (replay.on) {
		if (ffAtmosDEl) ffAtmosDEl.value = String(practiceAtmosDensity);
		return;
	}
	/* the density is a live knob but it still changes the field a link
	 * forks: the address follows every edit, not only a rebuild */
	if (setPracticeAtmosDensity(Number(ffAtmosDEl.value))) syncSeedUrl();
}

function onPracticeAtmosRadiusInput() {
	if (careerInputLocked()) {
		if (ffAtmosREl) ffAtmosREl.value = String(practiceAtmosRadius);
		return;
	}
	const value = Math.max(0, Math.min(2, Math.round(Number(ffAtmosREl.value) * 10) / 10));
	practiceAtmosRadius = value;
	saveSetting('ffAtmosR', value);
	if (ffAtmosRLabelEl) ffAtmosRLabelEl.textContent = practiceRadiusLabel(value);
	/* a disc is geometry: a landed practice rebuilds on it, a flight waits */
	if (practiceRun()) practiceFieldChanged('atmosphere radius ' + practiceRadiusLabel(value).replace('radius ', ''));
	else refreshPracticePanelUi();
}

function onPracticeGasWorldsInput() {
	if (careerInputLocked()) {
		if (ffGasWorldsEl) ffGasWorldsEl.value = String(practiceGasWorlds);
		return;
	}
	const value = Math.max(0, Math.min(6, Math.round(Number(ffGasWorldsEl.value))));
	if (value === practiceGasWorlds) return;
	practiceGasWorlds = value;
	saveSetting('ffGasWorlds', value);
	if (ffGasWorldsLabelEl) ffGasWorldsLabelEl.textContent = practiceGasLabel(value);
	if (!GravityGame.atmosphereOn() && value > 0) {
		/* a practice without the atmosphere rule has nothing to fly in */
		game.atmos = true;
		GravityGame.setAtmosphereRule(true);
		if (expAtmosEl) expAtmosEl.checked = true;
		saveSetting('atmos', true);
	}
	if (practiceRun()) practiceFieldChanged('gas ' + practiceGasLabel(value));
	else refreshPracticePanelUi();
}

/* "all atmospheres" is a live knob: the box widens (or narrows) every sim's
 * air right here — the drawn discs, the brake and the next prediction trace —
 * while the scoop set never moves off the fuel gas worlds. Only the disc
 * geometry is seeded, so nothing needs a rebuild; a flight in progress keeps
 * flying and finds the new air where the box put it. */
function setPracticeAllAtmos(next, persist) {
	const want = Boolean(next);
	if (want === practiceAllAtmos) {
		if (ffAllAtmosEl) ffAllAtmosEl.checked = want;
		return false;
	}
	practiceAllAtmos = want;
	if (persist !== false) saveSetting('ffAllAtmos', want);
	if (ffAllAtmosEl) ffAllAtmosEl.checked = want;
	/* the box is the practice's subject: ticking it opens the rule it needs */
	if (want && !GravityGame.atmosphereOn()) {
		game.atmos = true;
		GravityGame.setAtmosphereRule(true);
		if (expAtmosEl) expAtmosEl.checked = true;
		saveSetting('atmos', true);
	}
	const atmosR = worldAtmosphereRadii();
	const gasR = worldGasRadii();
	cargoSim.setAtmosphere(atmosR);
	cargoSim.setGas(gasR);
	helperProbe.setAtmosphere(atmosR);
	helperProbe.setGas(gasR);
	if (bot.setAtmosphere) bot.setAtmosphere(atmosR, gasR);
	if (scene.setAtmosR) scene.setAtmosR(atmosR);
	if (scene.setGasR) scene.setGasR(gasR);
	refreshPracticePanelUi();
	hudAt = -Infinity;
	return true;
}

function onPracticeAllAtmosChange() {
	if (replay.on || careerActionReplay.active) {
		if (ffAllAtmosEl) ffAllAtmosEl.checked = practiceAllAtmos;
		return;
	}
	if (setPracticeAllAtmos(Boolean(ffAllAtmosEl && ffAllAtmosEl.checked))) syncSeedUrl();
}

function onPracticeStarsChange() {
	if (replay.on || careerActionReplay.active) {
		if (ffAllAtmosEl) ffAllAtmosEl.checked = practiceAllAtmos;
	if (ffStarsEl) ffStarsEl.checked = practiceStars;
		return;
	}
	practiceStars = Boolean(ffStarsEl && ffStarsEl.checked);
	saveSetting('ffStars', practiceStars);
	/* paint only: the starfield never enters the sim, so it is live */
	if (scene.setStars) scene.setStars(practiceStars);
	syncSeedUrl();
}

/* ↺ new field: the same seed, a fresh run of it (a restart, not a new world) */
function practiceNewField() {
	if (careerInputLocked() || replay.on) return false;
	if (!practiceRun()) return false;
	practicePending = false;
	careerNotice('new field · seed ' + game.seed);
	startGame(game.seed, game.fixedRate, RULE_CAREER, game.bot, game.player, game.cheat);
	refreshPracticePanelUi();
	return true;
}

/* ↺ new seed: a different field, the same practice profile */
function practiceNewSeed() {
	if (careerInputLocked() || replay.on) return false;
	if (!practiceRun()) return false;
	clearMapField();
	practicePending = false;
	startGame(newRunSeed(), false, RULE_CAREER, game.bot, game.player, game.cheat);
	refreshPracticePanelUi();
	return true;
}

/* the link, the stored settings and a preset all come through here, so the
 * fields, the labels and the sims never disagree */
function setPracticePanel(atmosR, atmosD, gasWorlds, stars, persist, allAtmos) {
	const r = Number.isFinite(atmosR) ? Math.max(0, Math.min(2, Math.round(atmosR * 100) / 100)) : 1;
	const d = Number.isFinite(atmosD) ? Math.max(0, Math.min(2, Math.round(atmosD * 100) / 100)) : 1;
	const g = Number.isInteger(Number(gasWorlds)) ? Math.max(0, Math.min(6, Number(gasWorlds))) : 2;
	const s = stars === undefined ? true : Boolean(stars);
	const a = allAtmos === undefined ? true : Boolean(allAtmos);
	practiceAtmosRadius = r;
	practiceAtmosDensity = d;
	practiceGasWorlds = g;
	practiceStars = s;
	if (persist !== false) {
		saveSetting('ffAtmosR', r);
		saveSetting('ffAtmosD', d);
		saveSetting('ffGasWorlds', g);
		saveSetting('ffStars', s);
	}
	setPracticeAllAtmos(a, persist);
	applyPracticeDensity();
	if (scene.setStars) scene.setStars(s);
	refreshPracticePanelUi();
}

/* ── paint ────────────────────────────────────────────────────────────── */

/* the whole panel shows only under the profile; a pending geometry change
 * says so on the tag, and the reseed buttons are the way out of a stuck aim */
function refreshPracticePanelUi() {
	const shown = practiceRun();
	if (freeflyPanelEl) freeflyPanelEl.hidden = !shown;
	if (!shown) return;
	if (ffAtmosREl) ffAtmosREl.value = String(practiceAtmosRadius);
	if (ffAtmosDEl) ffAtmosDEl.value = String(practiceAtmosDensity);
	if (ffGasWorldsEl) ffGasWorldsEl.value = String(practiceGasWorlds);
	if (ffStarsEl) ffStarsEl.checked = practiceStars;
	if (ffAtmosRLabelEl) ffAtmosRLabelEl.textContent = practiceRadiusLabel(practiceAtmosRadius);
	if (ffAtmosDLabelEl) ffAtmosDLabelEl.textContent = practiceDensityLabel(practiceAtmosDensity);
	if (ffGasWorldsLabelEl) ffGasWorldsLabelEl.textContent = practiceGasLabel(practiceGasWorlds);
	if (ffPanelTagEl) {
		ffPanelTagEl.textContent = practicePending
			? 'field change waits for the landing'
			: practiceStatsTag() + ' · ' + practiceFieldTag();
	}
}

/* the field law, printed the way the status line reads it (0.8.22 §7): the
 * precalc grid with its fill, or the direct sum — and the torus has no grid,
 * as everywhere */
function practiceFieldTag() {
	if (cargoSim.periodic) return 'torus';
	if (!cargoSim.precalc) return 'direct';
	if (!precalcFieldReady) return 'grid ' + Math.floor(precalcFieldProgress * 100) + ' %';
	return 'grid';
}

/* the tag's other half: how much gas the field actually carries, read off the
 * sims the flight brakes on, so the panel and the sky agree */
function practiceStatsTag() {
	const atmosR = cargoSim.atmosR;
	if (!GravityGame.atmosphereOn() || !atmosR) return 'no atmospheres';
	let count = 0;
	let fuel = 0;
	const gasR = cargoSim.gasR;
	for (let p = 0; p < cargoSim.planetCount && p < PLANETS; p++) {
		if (!(atmosR[p] > 0)) continue;
		count += 1;
		if (gasR === null || gasR[p] > 0) fuel += 1;
	}
	if (count <= 0) return 'no atmospheres';
	/* the wide sky says which of its discs refuel, since the others only brake */
	if (gasR !== null && count > fuel) return count + ' · air · ' + fuel + ' fuel';
	return count + ' · gas';
}

/* the all-atmospheres box, live: a practice run with the row ticked widens
 * the sky to every in-play world; everywhere else (and in a plain career that
 * never shows the row) the sky stops at the fuel gas worlds, as before */
function practiceAllAtmosOn() {
	return practiceRun() && practiceAllAtmos;
}

/* every call site that used to compute atmosphere discs now goes through this
 * one, so the practice's radius knob reaches every sim and the drawn disc */
function worldAtmosphereRadii() {
	const scale = practiceRun() ? practiceFieldAtmosRadius() : 1;
	if (practiceAllAtmosOn()) {
		return GravityGame.worldAtmosphereRadii(game.market, tradeSim, null, scale);
	}
	return GravityGame.atmosphereRadii(game.market, tradeSim, null, scale);
}

/* the scoop set under those same discs: the fuel gas worlds alone, so the
 * wider sky brakes everywhere and still fills the tank only at a gas giant.
 * `null` when the discs themselves are the fuel gas set — the sims' fast path
 * then costs nothing, which is every run outside the practice's ticked box */
function worldGasRadii() {
	if (!practiceAllAtmosOn()) return null;
	const fuel = GravityGame.atmosphereRadii(game.market, tradeSim, null,
		practiceFieldAtmosRadius());
	if (fuel !== null) return fuel;
	/* no fuel world has air, but the wide sky is up: the scoop set is an
	 * explicit all-zero array, not `null` — `null` means "the two sets agree",
	 * which would make every thin disc a fuel disc */
	return new Float64Array(PLANETS);
}
