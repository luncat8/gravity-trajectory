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
 * Every knob is live (0.8.24): the density, the friction slider and the
 * all-atmospheres box are read by the sims on their next step, while the
 * radius and the gas roster re-derive the disc sets and hand them to every
 * sim and to the drawn sky. A geometry edit therefore changes the field
 * around the flight in progress instead of restarting the run — the hull
 * keeps its place, its fuel and its course, which is what a practice is for.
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
const ffImpPowerEl = $('ffImpPower');
const ffTankCapEl = $('ffTankCap');
const ffSpeedWearEl = $('ffSpeedWear');
const ffUncappedSpeedEl = $('ffUncappedSpeed');
const ffPrecalcEl = $('ffPrecalc');
const ffEndlessEl = $('ffEndless');
const ffStarsEl = $('ffStars');
const ffFogOffEl = $('ffFogOff');
const ffFogObjEl = $('ffFogObj');
const ffFogMaskEl = $('ffFogMask');
const ffFogREl = $('ffFogR');
const ffFogRLabelEl = $('ffFogRLabel');
const ffFogBrushEl = $('ffFogBrush');
const ffFogShowEl = $('ffFogShow');
const ffFogSatEl = $('ffFogSat');
const ffFogRefogEl = $('ffFogRefog');
const ffPrevFoggedEl = $('ffPrevFogged');
const ffPrevTrueEl = $('ffPrevTrue');
const ffAtmosRLabelEl = $('ffAtmosRLabel');
const ffAtmosDLabelEl = $('ffAtmosDLabel');
const ffGasWorldsLabelEl = $('ffGasWorldsLabel');
const ffImpPowerLabelEl = $('ffImpPowerLabel');
const ffTankCapLabelEl = $('ffTankCapLabel');
const ffReseedBtn = $('ffReseed');
const ffNewSeedBtn = $('ffNewSeed');
const ffPanelTagEl = $('ffPanelTag');

/* the panel's five knobs: two geometry, two live gas scales, one paint */
let practiceAtmosRadius = readSetting('ffAtmosR');
let practiceAtmosDensity = readSetting('ffAtmosD');
let practiceEngine = readSetting('ffEngine');
let practiceGasWorlds = readSetting('ffGasWorlds');
let practiceAllAtmos = readSetting('ffAllAtmos');
let practiceImpPower = readSetting('ffImpPower');
let practiceTankCap = readSetting('ffTankCap');
let practiceSpeedWear = readSetting('ffSpeedWear');
let practiceUncappedSpeed = readSetting('ffUncappedSpeed');
let practicePrecalc = readSetting('ffPrecalc');
let practiceStars = readSetting('ffStars');
/* the fog row (0.8.22 fog modes): the practice's own reveal law, and the
 * `known` set both modes read — a practice never borrows the career's */
let practiceFogMode = readSetting('ffFog');
let practiceFogRadius = readSetting('ffFogR');
let practiceFogBrush = readSetting('ffFogBrush');
let practiceFogShow = readSetting('ffFogShow');
/* §5 item 7: a static sensor at the world centre, 0.7 × reveal radius */
let practiceFogSat = readSetting('ffFogSat');
/* the prototype re-fog (0.8.22 follow-up): the noise gradually fills old
 * cleared zones again; one global switch for the shared cleared-mask —
 * off by default, persists with the rest of the fog row */
let fogRefogOn = Boolean(readSetting('ffFogRefog'));
/* the A/B preview switch (0.8.22 §5 item 5): which candidate field's
 * prediction is drawn active (gold) while the other one dims */
let practicePreviewMode = readSetting('ffPreview');
/* the last divergence readout (§5 item 2), kept on the panel tag */
let practicePreviewError = '';
let practiceFogKnown = null;
/* stable identity: `fogViewCareer()` hands this out while the row is on, so
 * the per-frame fog gates never allocate */
const practiceFogViewObj = { revealed: null };
const practiceFogFresh = new Int32Array(PLANETS);

/* the practice is the run, not the switch: a saved map or a link that never
 * opened the profile is not a practice however the setting stands. `game.freeFly`
 * is the run's intent and `startGame` re-opens the law from it on every start,
 * so the two agree wherever this is asked. */
function practiceRun() {
	return game.on && game.rule === RULE_CAREER && Boolean(game.freeFly);
}

function stockPracticeSky() {
	return gravityScale === 1 && atmosDrag === 1 && practiceGasWorlds === 2 && practiceAllAtmos &&
		practiceAtmosRadius === 1 && practiceAtmosDensity === 1 && practiceImpPower === 1 && practiceTankCap === 1;
}

function practiceRadiusLabel(value) {
	return 'radius ×' + (Math.round(value * 10) / 10);
}

function practiceDensityLabel(value) {
	return 'density ×' + (Math.round(value * 10) / 10);
}

function practiceGasLabel(value) {
	if (endlessMode) return '≈' + Math.round(value * 20 / 6) + '% fuel';
	return value + (value === 1 ? ' world' : ' worlds');
}

function practiceScaleLabel(value) {
	return '×' + (Math.round(value * 10) / 10);
}

/* ── fog modes (0.8.22 plan fog modes) ─────────────────────────────────── */

function practiceFogRadiusLabel(value) {
	return value + ' px';
}

/* mask fog reads the classic precalc grid; without it the law is object fog
 * (the radio is disabled and a live toggle downgrades with a notice) */
function practiceFogMaskAllowed() {
	/* moving port fields have no completed classic snapshot to wrap */
	return practiceRun() && mode === MODE_PLANETS && cargoSim.fieldStatic &&
		effectivePrecalc() && !endlessMode;
}

function practiceShipRevealRadius() {
	return practiceFogRadius * (practiceFogBrush ? 1 : 0.4);
}

function practiceFogSatRadius() {
	return practiceFogRadius * 0.7;
}

/* ── fog disc geometry (one source) ── the cleared and hidden discs the mask
 * weights, the hidden area's noise holes and the `show hidden` debug circles
 * all read: revealed bodies at 1.6 × reveal radius, the ship's brush, the
 * static satellite, and each hidden body's system reach. Fills the pooled
 * buffers and leaves the counts in the two lets — call, then read; no
 * allocation, so the per-frame noise punch may call it too. The career fog's
 * collector shares the buffers (room for the fleet's ship circles). */
const fogDiscCleared = new Float64Array((PLANETS + 12) * 3);
const fogDiscHidden = new Float64Array(PLANETS * 3);
/* -1 is fixed geometry; a non-negative id identifies a moving ship whose
 * previous and current discs must be joined into one continuous brush trail. */
const fogDiscMoving = new Int32Array(PLANETS + 12);
/* Join two moving samples only when the fixed-step flight counter advances. */
const fogDiscSteps = new Float64Array(PLANETS + 12);
let fogClearedCount = 0;
let fogHiddenCount = 0;

function collectPracticeFogDiscs(mask) {
	const cap = tradeSim.planetCount || PLANETS;
	const radius = practiceFogRadius;
	let cleared = 0;
	let hidden = 0;
	for (let p = 0; p < cap; p++) {
		if (!planetMask[p]) continue;
		if (mask && mask[p]) {
			const i = cleared * 3;
			fogDiscCleared[i] = tradeSim.planetX[p];
			fogDiscCleared[i + 1] = tradeSim.planetY[p];
			fogDiscCleared[i + 2] = radius * 1.6;
			fogDiscMoving[cleared] = -1;
			fogDiscSteps[cleared] = 0;
			cleared++;
		} else {
			const i = hidden * 3;
			fogDiscHidden[i] = tradeSim.planetX[p];
			fogDiscHidden[i + 1] = tradeSim.planetY[p];
			fogDiscHidden[i + 2] = Math.max(tradeSim.planetR[p] +
				Math.max(tradeSim.orbitRX[p], tradeSim.orbitRY[p]), radius);
			hidden++;
		}
	}
	const sim = activeSim();
	const ship = sim.cargo;
	const i = cleared * 3;
	fogDiscCleared[i] = ship.x;
	fogDiscCleared[i + 1] = ship.y;
	fogDiscCleared[i + 2] = practiceShipRevealRadius();
	/* Landings, home returns and scripted evacuation are placements/samples,
	 * not a straight flown segment between two rendered positions. */
	fogDiscMoving[cleared] = sim.status === STATUS_FLYING ? 0 : -1;
	fogDiscSteps[cleared] = sim.status === STATUS_FLYING ? sim.liveSteps : 0;
	cleared++;
	if (practiceFogSat) {
		const j = cleared * 3;
		fogDiscCleared[j] = tradeSim.worldW * 0.5;
		fogDiscCleared[j + 1] = tradeSim.worldH * 0.5;
		fogDiscCleared[j + 2] = practiceFogSatRadius();
		fogDiscMoving[cleared] = -1;
		fogDiscSteps[cleared] = 0;
		cleared++;
	}
	fogClearedCount = cleared;
	fogHiddenCount = hidden;
}

/* Career fog (0.8.21 §4) fills the same buffers with the geometry
 * `revealExplorerCareer` actually grants: every revealed body at R_BASE (the
 * HQ's own body at R_RADAR), then each of the company's flying ships' sensor
 * circles — main first, then the fleet, no per-frame closure — so the noise
 * holes match the reveal. The hidden list stays empty: only the practice row
 * draws debug circles. */
function collectCareerFogDiscs(career) {
	const cap = tradeSim.planetCount || PLANETS;
	const slots = fogDiscCleared.length / 3;
	let cleared = 0;
	for (let p = 0; p < cap && cleared < slots; p++) {
		if (!planetMask[p] || !career.revealed[p]) continue;
		const i = cleared * 3;
		fogDiscCleared[i] = tradeSim.planetX[p];
		fogDiscCleared[i + 1] = tradeSim.planetY[p];
		fogDiscCleared[i + 2] = career.hq === p ? ExplorerFog.R_RADAR : ExplorerFog.R_BASE;
		fogDiscMoving[cleared] = -1;
		fogDiscSteps[cleared] = 0;
		cleared++;
	}
	const fleet = career.fleet;
	const fleetCount = fleet ? fleet.length : 0;
	for (let s = -1; s < fleetCount; s++) {
		const sim = s < 0 ? career.sim : fleet[s].sim;
		if (!sim || sim.status !== STATUS_FLYING || cleared >= slots) continue;
		const gear = s < 0 ? career.ship : fleet[s].ship;
		const i = cleared * 3;
		fogDiscCleared[i] = sim.cargo.x;
		fogDiscCleared[i + 1] = sim.cargo.y;
		fogDiscCleared[i + 2] = ExplorerFog.R_BASE * OrbitTech.obsReach(gear);
		/* The flagship is 0; fleet records carry their stable positive id. */
		fogDiscMoving[cleared] = s < 0 ? 0 : fleet[s].id;
		fogDiscSteps[cleared] = sim.liveSteps;
		cleared++;
	}
	fogClearedCount = cleared;
	fogHiddenCount = 0;
}

function practiceFogOn() {
	return practiceRun() && practiceFogMode !== 'off';
}

/* the one revealed set both modes read: the view mask, the prediction masks
 * and the mask grid all hang off this object while the row is on */
function practiceFogView() {
	if (!practiceFogOn()) return null;
	if (!practiceFogKnown) resetPracticeFog();
	practiceFogViewObj.revealed = practiceFogKnown;
	return practiceFogViewObj;
}

/* starting set: the ship's opening circle; from here on reveals are permanent */
function resetPracticeFog() {
	practiceFogKnown = new Uint8Array(PLANETS);
	/* replacing the reveal array must re-key every fog consumer */
	fogRevision++;
	if (practiceFogMode === 'off') return;
	const field = syncExplorerFogField();
	ExplorerFog.revealCircle(practiceFogKnown, field,
		cargoSim.cargo.x, cargoSim.cargo.y, practiceShipRevealRadius());
	if (practiceFogSat) {
		ExplorerFog.revealCircle(practiceFogKnown, field,
			tradeSim.worldW * 0.5, tradeSim.worldH * 0.5, practiceFogSatRadius());
	}
}

/* the reveal is the teaching moment: the preview jumps to the true well on
 * the next sync, and the notice row says which body did it. Consumes the
 * shared fresh buffer immediately, so two reveal passes can follow. */
function announcePracticeFogFresh(count) {
	for (let i = count - 1; i >= 0; i--) {
		careerNotice('revealed ' + planetName(practiceFogFresh[i]) + ' · preview changed');
	}
	return count;
}

/* one reveal pass per career clock step: the ship's live position is the
 * trail, so this is also the "trail passes it" reveal; the static satellite
 * re-checks its fixed circle in the same pass. A change re-keys the fog view
 * exactly like a career discovery */
function stepPracticeFog() {
	if (!practiceFogOn()) return;
	if (!practiceFogKnown) resetPracticeFog();
	const field = syncExplorerFogField();
	let fresh = 0;
	if (practiceFogSat) {
		fresh += announcePracticeFogFresh(ExplorerFog.revealCircle(practiceFogKnown, field,
			tradeSim.worldW * 0.5, tradeSim.worldH * 0.5, practiceFogSatRadius(), practiceFogFresh));
	}
	fresh += announcePracticeFogFresh(ExplorerFog.revealCircle(practiceFogKnown, field,
		cargoSim.cargo.x, cargoSim.cargo.y, practiceShipRevealRadius(), practiceFogFresh));
	if (fresh === 0) return;
	fogRevision++;
	syncFogView();
}

/* the gas scale the sims actually carry: the panel's value inside a practice,
 * plain 1 everywhere else, so a knob left over from a practice never thickens
 * a career's (or the lab's) air. The radius reads the same way, below. */
function practiceDensityScale() {
	return practiceRun() ? practiceAtmosDensity : 1;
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

/* the panel, opened on the run this start builds: the starfield, the gas
 * scale and the collector. The discs themselves are rebuilt by `startGame`
 * from the same knobs, so a restart and a live edit agree. */
function applyPracticePanel() {
	if (scene.setStars) scene.setStars(practiceStars);
	resetPracticeFog();
	applyPracticeDensity();
	applyPracticeScalars();
	applyPracticePrecalc();
	applyPracticeSpeedCeiling();
	if (practiceRun()) GravityGame.setPracticeSpeedWear(game.career, practiceSpeedWear);
	/* the collector is the scoop end of the gas law and a practice is for
	 * practising it (§5): the practice hull carries FC-1 from the start, and
	 * the shop's stow button still drops it for a brake-only pass */
	if (practiceRun() && game.career && game.career.ship &&
		!game.career.ship.fuelCollector) {
		/* the fit re-prices the hull itself (refitShip inside the toggle) */
		GravityGame.toggleFuelCollector(game.career);
	}
}

/* The IMP/FT scalars live on the career's ship record (0.8.22 §5), so a
 * prediction that shares the hull reads the same engine and tank the flight
 * does. Switching the profile off restores the stock ladder parts. */
function applyPracticeScalars() {
	const career = game.career;
	if (!career || !career.ship) return false;
	const ship = career.ship;
	const run = practiceRun();
	if (!run && ship.practiceImp === undefined) return false;
	ship.practiceImp = run ? practiceImpPower : 1;
	ship.practiceTank = run ? practiceTankCap : 1;
	const ok = GravityGame.applyPracticeFit(career);
	/* off the profile the hull is back on the stock ladder, and the marks go */
	if (!run) {
		delete ship.practiceImp;
		delete ship.practiceTank;
	}
	return ok;
}

/* The pre-calculated classic field (0.8.22 §4): the practice switch shares
 * the page's budgeted frame pump (`pumpPrecalc`) and propagates to probes,
 * bots and fleet sims without blocking the input path. */
function applyPracticePrecalc() {
	const want = effectivePrecalc();
	if (ffPrecalcEl) {
		ffPrecalcEl.checked = practicePrecalc;
		ffPrecalcEl.disabled = !practiceRun() || cargoSim.periodic || endlessMode;
	}
	syncPrecalcSims(want);
	return want;
}

/* A geometry knob is live (0.8.24): the gas roster is re-derived from the
 * panel and every disc set goes to the sims and the drawn sky, so the field
 * changes around the flight in progress. Nothing restarts — a restart here
 * would put the hull back on its opening coast, which read as a teleport. */
function practiceGeometryChanged(reason) {
	if (!practiceRun()) return false;
	if (endlessMode) deriveEndlessGas();
	else GravityGame.derivePracticeGas(game.market, planetMask, tradeSim.world, practiceGasWorlds);
	pushWorldAtmosphere();
	/* no restart means no `startGame` to rewrite the address: the knob that
	 * moved is what a link has to fork, so it syncs here instead */
	syncSeedUrl();
	careerNotice(reason + ' · sky updated');
	refreshPracticePanelUi();
	hudAt = -Infinity;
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
	if (practiceRun()) practiceGeometryChanged('radius ×' + value);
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
	if (practiceRun()) practiceGeometryChanged('gas ' + practiceGasLabel(value));
	else refreshPracticePanelUi();
}

function onPracticeImpPowerInput() {
	if (careerInputLocked() || replay.on) {
		if (ffImpPowerEl) ffImpPowerEl.value = String(practiceImpPower);
		return;
	}
	const value = Math.max(0.2, Math.min(2, Math.round(Number(ffImpPowerEl.value) * 10) / 10));
	practiceImpPower = value;
	saveSetting('ffImpPower', value);
	if (ffImpPowerLabelEl) ffImpPowerLabelEl.textContent = practiceScaleLabel(value);
	applyPracticeScalars();
	dirty = true;
	hudAt = -Infinity;
	syncSeedUrl();
}

function onPracticeTankCapInput() {
	if (careerInputLocked() || replay.on) {
		if (ffTankCapEl) ffTankCapEl.value = String(practiceTankCap);
		return;
	}
	const value = Math.max(0.2, Math.min(4, Math.round(Number(ffTankCapEl.value) * 10) / 10));
	practiceTankCap = value;
	saveSetting('ffTankCap', value);
	if (ffTankCapLabelEl) ffTankCapLabelEl.textContent = practiceScaleLabel(value);
	applyPracticeScalars();
	/* a capacity edit changes what a tank holds: the practice keeps the ration */
	if (game.career && game.career.ship) {
		game.career.ship.fuelKg = Math.min(game.career.ship.fuelKg,
			GravityGame.practiceFuelKg(game.career.ship.tank));
	}
	dirty = true;
	hudAt = -Infinity;
	syncSeedUrl();
}

function onPracticeSpeedWearChange() {
	if (careerInputLocked() || replay.on) {
		if (ffSpeedWearEl) ffSpeedWearEl.checked = practiceSpeedWear;
		return;
	}
	practiceSpeedWear = Boolean(ffSpeedWearEl && ffSpeedWearEl.checked);
	saveSetting('ffSpeedWear', practiceSpeedWear);
	if (practiceRun()) GravityGame.setPracticeSpeedWear(game.career, practiceSpeedWear);
	hudAt = -Infinity;
	syncSeedUrl();
	return true;
}

function applyPracticeSpeedCeiling() {
	const want = practiceRun() && practiceUncappedSpeed;
	const sims = [cargoSim, tradeSim, helperProbe, bot && bot.sim, bot && bot.probe,
		bot && bot.exitProbe, bot && bot.burnShotSim];
	for (const sim of sims) if (sim) sim.removeSpeedCeiling = want;
}

function onPracticeUncappedSpeedChange() {
	if (careerInputLocked() || replay.on) {
		if (ffUncappedSpeedEl) ffUncappedSpeedEl.checked = practiceUncappedSpeed;
		return;
	}
	practiceUncappedSpeed = Boolean(ffUncappedSpeedEl && ffUncappedSpeedEl.checked);
	saveSetting('ffUncappedSpeed', practiceUncappedSpeed);
	applyPracticeSpeedCeiling();
	syncSeedUrl();
}

function onPracticeEndlessChange() {
	if (careerInputLocked() || replay.on || !practiceRun()) {
		if (ffEndlessEl) ffEndlessEl.checked = endlessMode;
		return;
	}
	const want = Boolean(ffEndlessEl && ffEndlessEl.checked);
	if (want === endlessMode) return;
	if (setTopologyMode(want ? 'endless' : 'normal', true)) {
		saveSetting('endless', endlessMode);
		saveSetting('periodic', periodicMode);
		syncSeedUrl();
	}
}

function onPracticePrecalcChange() {
	if (careerInputLocked() || replay.on) {
		if (ffPrecalcEl) ffPrecalcEl.checked = practicePrecalc;
		return;
	}
	practicePrecalc = Boolean(ffPrecalcEl && ffPrecalcEl.checked);
	saveSetting('ffPrecalc', practicePrecalc);
	applyPracticePrecalc();
	refreshPracticePanelUi();
	dirty = true;
	syncSeedUrl();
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
	pushWorldAtmosphere();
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
		if (ffStarsEl) ffStarsEl.checked = practiceStars;
		return;
	}
	practiceStars = Boolean(ffStarsEl && ffStarsEl.checked);
	saveSetting('ffStars', practiceStars);
	/* paint only: the starfield never enters the sim, so it is live */
	if (scene.setStars) scene.setStars(practiceStars);
	syncSeedUrl();
}

/* ── the fog row ───────────────────────────────────────────────────────── */

/* the link, the preset and the settings restore all come through here: state
 * first, then the controls. Turning the row on mid-run seeds `known` from the
 * ship's circle (reveals are permanent, so turning it off never un-reveals) */
function setPracticeFog(mode, radius, brush, show, sat, persist) {
	const nextMode = mode === 'object' || mode === 'mask' ? mode : 'off';
	const nextRadius = Number.isFinite(radius)
		? Math.max(60, Math.min(600, Math.round(radius / 10) * 10)) : 260;
	const nextBrush = brush === undefined ? true : Boolean(brush);
	const nextShow = show === undefined ? false : Boolean(show);
	const nextSat = sat === undefined ? false : Boolean(sat);
	const modeChanged = nextMode !== practiceFogMode;
	const satChanged = nextSat !== practiceFogSat;
	const lawChanged = modeChanged || nextRadius !== practiceFogRadius ||
		nextBrush !== practiceFogBrush || satChanged;
	const showChanged = nextShow !== practiceFogShow;
	practiceFogMode = nextMode;
	practiceFogRadius = nextRadius;
	practiceFogBrush = nextBrush;
	practiceFogShow = nextShow;
	practiceFogSat = nextSat;
	if (persist !== false) {
		saveSetting('ffFog', nextMode);
		saveSetting('ffFogR', nextRadius);
		saveSetting('ffFogBrush', nextBrush);
		saveSetting('ffFogShow', nextShow);
		saveSetting('ffFogSat', nextSat);
	}
	if (modeChanged && nextMode !== 'off' && game.on) resetPracticeFog();
	/* a satellite switched on mid-run reveals its circle at once (its disc
	 * joins the mask and the noise holes through lawChanged either way) */
	if (satChanged && game.on) stepPracticeFog();
	if (lawChanged) fogRevision++;
	refreshPracticePanelUi();
	return modeChanged || lawChanged || showChanged;
}

function onPracticeFogModeChange(el) {
	if (careerInputLocked() || replay.on) {
		refreshPracticePanelUi();
		return;
	}
	/* the fired radio names the mode; the group's other radios follow in the
	 * refresh below (a real browser unchecks them itself) */
	const mode = el && el.checked && el.value ? el.value : practiceFogMode;
	if (setPracticeFog(mode, practiceFogRadius, practiceFogBrush, practiceFogShow, practiceFogSat)) {
		syncSeedUrl();
	}
}

function onPracticeFogRadiusInput() {
	if (careerInputLocked()) {
		if (ffFogREl) ffFogREl.value = String(practiceFogRadius);
		return;
	}
	const value = Math.max(60, Math.min(600, Math.round(Number(ffFogREl.value) / 10) * 10));
	if (value === practiceFogRadius) return;
	if (setPracticeFog(practiceFogMode, value, practiceFogBrush, practiceFogShow, practiceFogSat)) syncSeedUrl();
}

function onPracticeFogBrushChange() {
	if (careerInputLocked() || replay.on) {
		if (ffFogBrushEl) ffFogBrushEl.checked = practiceFogBrush;
		return;
	}
	const brush = Boolean(ffFogBrushEl && ffFogBrushEl.checked);
	if (setPracticeFog(practiceFogMode, practiceFogRadius, brush, practiceFogShow, practiceFogSat)) syncSeedUrl();
}

function onPracticeFogShowChange() {
	if (replay.on || careerActionReplay.active) {
		if (ffFogShowEl) ffFogShowEl.checked = practiceFogShow;
		return;
	}
	const show = Boolean(ffFogShowEl && ffFogShowEl.checked);
	if (setPracticeFog(practiceFogMode, practiceFogRadius, practiceFogBrush, show, practiceFogSat)) syncSeedUrl();
}

function onPracticeFogSatChange() {
	if (replay.on || careerActionReplay.active) {
		if (ffFogSatEl) ffFogSatEl.checked = practiceFogSat;
		return;
	}
	const sat = Boolean(ffFogSatEl && ffFogSatEl.checked);
	if (setPracticeFog(practiceFogMode, practiceFogRadius, practiceFogBrush, practiceFogShow, sat)) syncSeedUrl();
}

function onPracticeFogRefogChange() {
	if (replay.on || careerActionReplay.active) {
		if (ffFogRefogEl) ffFogRefogEl.checked = fogRefogOn;
		return;
	}
	fogRefogOn = Boolean(ffFogRefogEl && ffFogRefogEl.checked);
	saveSetting('ffFogRefog', fogRefogOn);
	syncSeedUrl();
}

/* ── the A/B preview switch (0.8.22 §5 item 5) ── a viewer preference like
 * the trail checkboxes: local only, never on the link or in a preset. The
 * gold line is the named field's prediction, the other one dims; both traces
 * themselves are computed in gui_game.js and care nothing for this switch */

function setPracticePreview(mode, persist) {
	const next = mode === 'true' ? 'true' : 'fogged';
	if (next === practicePreviewMode) {
		refreshPracticePanelUi();
		return false;
	}
	practicePreviewMode = next;
	if (persist !== false) saveSetting('ffPreview', next);
	/* both lines re-trace on the next frame (one frame, while paused) */
	previewAltForce = true;
	dirty = true;
	refreshPracticePanelUi();
	return true;
}

function onPracticePreviewChange(el) {
	if (replay.on || careerActionReplay.active) {
		refreshPracticePanelUi();
		return;
	}
	const mode = el && el.checked && el.value ? el.value : practicePreviewMode;
	setPracticePreview(mode);
}

/* item 2's readout: one string, printed in the notice row at landing and kept
 * on the panel tag until the next value or a fresh field */
function practiceSetPreviewError(text) {
	practicePreviewError = text || '';
	if (ffPanelTagEl) ffPanelTagEl.textContent = practicePanelTagText();
}

function practiceClearPreviewError() {
	practiceSetPreviewError('');
}

function practicePreviewAnnounce() {
	if (practicePreviewError) careerNotice(practicePreviewError);
}

/* ↺ new field: the same seed, a fresh run of it (a restart, not a new world) */
function practiceNewField() {
	if (careerInputLocked() || replay.on) return false;
	if (!practiceRun()) return false;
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
	startGame(newRunSeed(), false, RULE_CAREER, game.bot, game.player, game.cheat);
	refreshPracticePanelUi();
	return true;
}

/* the link, the stored settings and a preset all come through here, so the
 * fields, the labels and the sims never disagree */
function setPracticePanel(atmosR, atmosD, gasWorlds, stars, persist, allAtmos,
	impPower, tankCap, precalc, speedWear, uncappedSpeed) {
	const r = Number.isFinite(atmosR) ? Math.max(0, Math.min(2, Math.round(atmosR * 100) / 100)) : 1;
	const d = Number.isFinite(atmosD) ? Math.max(0, Math.min(2, Math.round(atmosD * 100) / 100)) : 1;
	const g = Number.isInteger(Number(gasWorlds)) ? Math.max(0, Math.min(6, Number(gasWorlds))) : 2;
	const s = stars === undefined ? true : Boolean(stars);
	const a = allAtmos === undefined ? true : Boolean(allAtmos);
	practiceAtmosRadius = r;
	practiceAtmosDensity = d;
	practiceGasWorlds = g;
	practiceStars = s;
	practiceImpPower = Number.isFinite(impPower) ? Math.max(0.2, Math.min(2, Math.round(impPower * 10) / 10)) : 1;
	practiceTankCap = Number.isFinite(tankCap) ? Math.max(0.2, Math.min(4, Math.round(tankCap * 10) / 10)) : 1;
	practiceSpeedWear = speedWear === undefined ? practiceSpeedWear : Boolean(speedWear);
	practiceUncappedSpeed = uncappedSpeed === undefined ? practiceUncappedSpeed : Boolean(uncappedSpeed);
	practicePrecalc = Boolean(precalc);
	if (persist !== false) {
		saveSetting('ffAtmosR', r);
		saveSetting('ffAtmosD', d);
		saveSetting('ffGasWorlds', g);
		saveSetting('ffImpPower', practiceImpPower);
		saveSetting('ffTankCap', practiceTankCap);
		saveSetting('ffSpeedWear', practiceSpeedWear);
		saveSetting('ffUncappedSpeed', practiceUncappedSpeed);
		saveSetting('ffPrecalc', practicePrecalc);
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
	if (ffPrecalcEl) ffPrecalcEl.disabled = !shown || cargoSim.periodic || endlessMode;
	if (ffEndlessEl) {
		ffEndlessEl.checked = endlessMode;
		ffEndlessEl.disabled = !shown || periodicMode;
	}
	if (!shown) return;
	/* mask fog needs a static planet grid: a topology, source or precalc
	 * toggle that takes it away downgrades the law once with the reason */
	if (practiceFogMode === 'mask' && !practiceFogMaskAllowed()) {
		practiceFogMode = 'object';
		saveSetting('ffFog', 'object');
		fogRevision++;
		careerNotice('mask fog · static planet grid gone · object fog');
	}
	if (ffAtmosREl) ffAtmosREl.value = String(practiceAtmosRadius);
	if (ffAtmosDEl) ffAtmosDEl.value = String(practiceAtmosDensity);
	if (ffGasWorldsEl) ffGasWorldsEl.value = String(practiceGasWorlds);
	if (ffImpPowerEl) ffImpPowerEl.value = String(practiceImpPower);
	if (ffTankCapEl) ffTankCapEl.value = String(practiceTankCap);
	if (ffSpeedWearEl) ffSpeedWearEl.checked = practiceSpeedWear;
	if (ffUncappedSpeedEl) ffUncappedSpeedEl.checked = practiceUncappedSpeed;
	if (ffPrecalcEl) ffPrecalcEl.checked = practicePrecalc;
	if (ffStarsEl) ffStarsEl.checked = practiceStars;
	if (ffFogOffEl) ffFogOffEl.checked = practiceFogMode === 'off';
	if (ffFogObjEl) ffFogObjEl.checked = practiceFogMode === 'object';
	if (ffFogMaskEl) {
		ffFogMaskEl.checked = practiceFogMode === 'mask';
		ffFogMaskEl.disabled = !practiceFogMaskAllowed();
	}
	if (ffFogREl) ffFogREl.value = String(practiceFogRadius);
	if (ffFogBrushEl) ffFogBrushEl.checked = practiceFogBrush;
	if (ffFogShowEl) ffFogShowEl.checked = practiceFogShow;
	if (ffFogSatEl) ffFogSatEl.checked = practiceFogSat;
	if (ffFogRefogEl) ffFogRefogEl.checked = fogRefogOn;
	if (ffFogRLabelEl) ffFogRLabelEl.textContent = practiceFogRadiusLabel(practiceFogRadius);
	if (ffPrevFoggedEl) ffPrevFoggedEl.checked = practicePreviewMode !== 'true';
	if (ffPrevTrueEl) ffPrevTrueEl.checked = practicePreviewMode === 'true';
	if (ffAtmosRLabelEl) ffAtmosRLabelEl.textContent = practiceRadiusLabel(practiceAtmosRadius);
	if (ffAtmosDLabelEl) ffAtmosDLabelEl.textContent = practiceDensityLabel(practiceAtmosDensity);
	if (ffGasWorldsLabelEl) ffGasWorldsLabelEl.textContent = practiceGasLabel(practiceGasWorlds);
	if (ffImpPowerLabelEl) ffImpPowerLabelEl.textContent = practiceScaleLabel(practiceImpPower);
	if (ffTankCapLabelEl) ffTankCapLabelEl.textContent = practiceScaleLabel(practiceTankCap);
	if (ffPanelTagEl) ffPanelTagEl.textContent = practicePanelTagText();
}

/* the tag keeps the last divergence readout beside the field law */
function practicePanelTagText() {
	return practiceStatsTag() + ' · ' + practiceFieldTag() +
		(practicePreviewError ? ' · ' + practicePreviewError : '');
}

/* the field law, printed the way the status line reads it (0.8.22 §7): the
 * precalc grid with its fill, or the direct sum — and the torus has no grid,
 * as everywhere */
function practiceFieldTag() {
	if (endlessMode) return slotIsBot(0) ? 'explorer → east' : 'endless LOD';
	if (cargoSim.periodic) return 'torus';
	if (!cargoSim.precalc) return 'direct';
	if (!precalcFieldReady) return 'grid ' + Math.floor(precalcFieldProgress * 100) + ' %';
	/* mask fog reports its weight map beside the field law (0.8.22 §4):
	 * the coarse cpu grid or the force grid's own full resolution */
	if (practiceRun() && practiceFogMode === 'mask' && fogMaskedSnapshot) {
		return 'grid · mask ' + fogMaskedSnapshot.maskX + '×' + fogMaskedSnapshot.maskY;
	}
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
	const scale = practiceRun() ? practiceAtmosRadius : 1;
	if (practiceAllAtmosOn()) {
		return GravityGame.worldAtmosphereRadii(game.market, tradeSim, null, scale, endlessMode ? endlessGasKeys : null);
	}
	if (careerAdvRule()) return GravityGame.explorerAtmosphereRadii(game.market, tradeSim, null, scale);
	return GravityGame.atmosphereRadii(game.market, tradeSim, null, scale, endlessMode ? endlessGasKeys : null);
}

/* the scoop set under those same discs: the fuel gas worlds alone, so the
 * wider sky brakes everywhere and still fills the tank only at a gas giant.
 * `null` when the discs themselves are the fuel gas set — the sims' fast path
 * then costs nothing, except in Explorer career and the practice's ticked box */
function worldGasRadii() {
	if (!practiceAllAtmosOn() && !careerAdvRule()) return null;
	const fuel = GravityGame.atmosphereRadii(game.market, tradeSim, null,
		practiceRun() ? practiceAtmosRadius : 1, endlessMode ? endlessGasKeys : null);
	if (fuel !== null) return fuel;
	/* no fuel world has air, but the wide sky is up: the scoop set is an
	 * explicit all-zero array, not `null` — `null` means "the two sets agree",
	 * which would make every thin disc a fuel disc */
	return new Float64Array(PLANETS);
}

/* Endless explorer: re-price a fan of grazing coasts every three seconds.
 * Keep the live far correction fixed during the short forecasts: advance
 * still integrates every local well, overlap, ram brake and descent gate.
 * Only the winning impulse touches the ship, through the normal fuel law. */
const EXPLORER_INTERVAL = Math.round(3 / DT);
const explorerProbe = { x: 0, y: 0, vx: 0, vy: 0 };
const explorerChoice = { angle: 0, dv: 0, score: 0 };

function explorerCoast(sim, dx, dy, limit) {
	const dv = Math.hypot(dx, dy);
	if (dv > limit || (dv > 0 && dv < 0.1)) return;
	const ship = sim.ship;
	const c = sim.cargo;
	const p = explorerProbe;
	p.x = c.x;
	p.y = c.y;
	p.vx = c.vx + dx;
	p.vy = c.vy + dy;
	let dvUsed = dv;
	/* Entry speed picks the pricing regime: a stalled ship (the same <19
	 * arm explorerBurn triggers on) prices an escape sequence as one modest
	 * burn, so re-kicked launches out of a pocket can beat sitting still;
	 * anything already flying pays the full Δv price, or a dv90 kick would
	 * beat coasting at spawn speed and the probe would launch the rocket
	 * that burns the tank out before the field ends (0.8.27). */
	const entrySpeed = Math.hypot(c.vx, c.vy);
	const stall = entrySpeed < 19;
	let cost = OrbitTech.impulseFuel(dv, ship.engine, ship.mass, ship.fuelKg);
	let room = ship.tank.fuelCap - ship.fuelKg + cost;
	let gain = 0;
	let reward = 0;
	let risk = 0;
	const dt = 1.25;
	/* the forecast's own step: at career gravity (0.8.27) a single 1.25 s
	 * Euler step bends tens of px near a core — more than the 10 px gap it
	 * is checking — so the coarse pass rated a fatal burn safe (min gap 25.6
	 * coarse vs −7.3 fine on the burn that ended the run). Eight slices
	 * keep the bend under a px without changing the 30 s horizon (an A/B
	 * at twelve slices scored worse — the tighter gap readings shifted the
	 * reject pattern faster than the accuracy paid for itself, 0.8.27). */
	const sub = 8;
	const h = dt / sub;
	for (let k = 0; k < 24; k++) {
		/* A stall can't be cured by one impulse: in a gravity pocket the
		 * single kick decelerates back to rest inside the horizon, every
		 * candidate round-trips, and the probe parks the ship full in open
		 * space (0.8.27). Roll the candidate out the way the bot would
		 * actually fly it — re-kick every three seconds while still stalled
		 * (the same speed arm explorerBurn triggers on) — and price the
		 * whole sequence, so a real escape trajectory can beat doing
		 * nothing. The sequence stops when the tank can't fund it. */
		if (k > 0 && stall && dv > 0.1 && Math.hypot(p.vx, p.vy) < 19
			&& Math.floor(k * dt / 3) > Math.floor((k - 1) * dt / 3)) {
			const need = OrbitTech.impulseFuel(dvUsed + dv, ship.engine, ship.mass, ship.fuelKg);
			if (need < ship.fuelKg) {
				p.vx += dx;
				p.vy += dy;
				dvUsed = dvUsed + dv;
				cost = need;
				room = ship.tank.fuelCap - ship.fuelKg + cost;
			}
		}
		for (let s = 0; s < sub; s++) {
			sim.advance(p, h, Infinity);
			if (ship.fuelCollector && sim._gasDescending) {
				const scoop = Math.min(room - gain, GravitySim.FUEL_COLLECT_KG_PER_SEC * sim._gasDensity * h);
				gain += scoop;
				reward += scoop * (1 - (k * sub + s) / (48 * sub));
			}
			/* Leave extra clearance at massive cores:10 px over the 3.5 px
			 * hull, since the sub-stepped forecast now lands within a px of
			 * the live path (the old 20 px bought accuracy the coarse step
			 * needed — it priced every deep approach out of the fan). */
			for (let i = 0; i < sim.planetCount; i++) {
				const x = p.x - sim.planetX[i];
				const y = p.y - sim.planetY[i];
				const d2 = x * x + y * y;
				if (d2 > 14400) continue;
				const gap = Math.sqrt(d2) - sim.planetR[i];
				if (gap < 10) return;
				risk = Math.max(risk, (52 + 10 * sim.strength[i] - gap) * 1.5);
			}
		}
	}
	/* A full tank in a drag trap isn't a successful pass. Prefer an
	 * eastbound exit with enough speed to reach the next disc — but only
	 * enough: both east terms saturate (progress at 40 px/s, exit at twice
	 * cruise), or a ×1 field's slingshots outrank every other score term and
	 * the probe ratchets the ship faster on kicks until the tank is gone
	 * (0.8.27). The caps leave the margin the endurance sweep needs (10 px/s)
	 * while keeping slow, scoopable flight the best-scoring style. */
	const speed = Math.hypot(p.vx, p.vy);
	/* Price steering in Δv so the efficient engine banks its advantage
	 * rather than spending it on more course changes — but from a stall,
	 * cap the price at one modest burn: an escape sequence (re-kicks out
	 * of a pocket) spends 60–150 px/s of Δv total, and an uncapped price
	 * would rank every escape below sitting still at −28 (0.8.27). Flying
	 * ships pay in full. The tank guard below still counts every kilogram. */
	const score = Math.min((p.x - c.x) / 60, 40) + 0.8 * Math.min(p.vx, 56)
		- 1 * Math.max(0, 60 - speed)
		+ 5 * reward - 1.7 * Math.min(dvUsed, stall ? 30 : Infinity) - risk
		- Math.max(0, 12 - ship.fuelKg + cost) * 2;
	if (score <= explorerChoice.score) return;
	explorerChoice.score = score;
	explorerChoice.angle = Math.atan2(dy, dx);
	explorerChoice.dv = dv;
}

function explorerBurn(career, sim) {
	if (sim.liveSteps % EXPLORER_INTERVAL !== 1 || !sim.endlessFar.valid) return null;
	const limit = sim.burnLimit();
	if (!(limit > 0)) return null;
	const c = sim.cargo;
	const speed = Math.hypot(c.vx, c.vy);
	const angle = Math.atan2(c.vy, c.vx);
	explorerChoice.score = -Infinity;
	explorerChoice.dv = 0;
	explorerCoast(sim, 0, 0, limit);
	for (let i = -16; i <= 16; i++) {
		if (i === 0) continue;
		const a = angle + i * 0.05;
		explorerCoast(sim, speed * Math.cos(a) - c.vx, speed * Math.sin(a) - c.vy, limit);
	}
	const cruise = GravityGame.ENDLESS_CRUISE_SPEED;
	for (let i = -5; i <= 5; i++) {
		explorerCoast(sim, cruise * Math.cos(i * 0.15) - c.vx, cruise * Math.sin(i * 0.15) - c.vy, limit);
	}
	/* A stalled scoop needs an outward kick, not another turn at zero speed.
	 * Three rungs (0.8.27): a cheap nudge leaves a calm park — one big kick
	 * prices itself out of that (dv90 costs more score than the stall it
	 * cures, so the probe sat full in open space forever); the mid rung
	 * corrects a drifting capture; the full-limit blow clears a deep hang,
	 * where a ×1 well prices escape at 60–90 px/s. Bounded practice
	 * collapses the rungs to its single old kick: stock thrust caps every
	 * rung at the same value. */
	if (speed < 19 || explorerChoice.score < -15) {
		let prev = 0;
		for (const size of [24, 48, 90]) {
			const kick = Math.min(size, limit * 0.99);
			if (!(kick > prev + 0.5)) continue;
			prev = kick;
			for (let i = 0; i < 16; i++) {
				const a = i * Math.PI / 8;
				explorerCoast(sim, kick * Math.cos(a), kick * Math.sin(a), limit);
			}
		}
	}
	const burn = explorerChoice;
	if (burn.dv < 0.1) return null;
	burn.angle = GravityGame.angleOf(GravityGame.angleUnits(burn.angle));
	burn.dv = Math.floor(burn.dv * GravityGame.SPEED_STEPS) / GravityGame.SPEED_STEPS;
	return GravityGame.careerBurn(career, sim, burn.angle, burn.dv) ? burn : null;
}
