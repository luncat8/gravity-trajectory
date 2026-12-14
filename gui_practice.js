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
const ffPrecalcEl = $('ffPrecalc');
const ffEndlessEl = $('ffEndless');
const ffStarsEl = $('ffStars');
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
let practicePrecalc = readSetting('ffPrecalc');
let practiceStars = readSetting('ffStars');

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
	applyPracticeDensity();
	applyPracticeScalars();
	applyPracticePrecalc();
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

/* The pre-calculated classic field (0.8.22 §4): the practice is the one place
 * the grid is offered interactively. The torus has no grid anywhere, so the row
 * is dim there and the flag is dropped. Installing it drains the build once,
 * like a headless setup, so the next frame is not gated. */
function applyPracticePrecalc() {
	const want = practiceRun() && practicePrecalc && !cargoSim.periodic && !cargoSim.endless;
	if (ffPrecalcEl) {
		ffPrecalcEl.checked = practicePrecalc;
		ffPrecalcEl.disabled = !practiceRun() || cargoSim.periodic || endlessMode;
	}
	if (cargoSim.precalc !== want) cargoSim.setPrecalc(want);
	/* one draining build on the switch, so the next frame is not gated */
	if (want) GravitySim.readyPrecalc(cargoSim);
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
	impPower, tankCap, precalc) {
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
	practicePrecalc = Boolean(precalc);
	if (persist !== false) {
		saveSetting('ffAtmosR', r);
		saveSetting('ffAtmosD', d);
		saveSetting('ffGasWorlds', g);
		saveSetting('ffImpPower', practiceImpPower);
		saveSetting('ffTankCap', practiceTankCap);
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
	if (ffAtmosREl) ffAtmosREl.value = String(practiceAtmosRadius);
	if (ffAtmosDEl) ffAtmosDEl.value = String(practiceAtmosDensity);
	if (ffGasWorldsEl) ffGasWorldsEl.value = String(practiceGasWorlds);
	if (ffImpPowerEl) ffImpPowerEl.value = String(practiceImpPower);
	if (ffTankCapEl) ffTankCapEl.value = String(practiceTankCap);
	if (ffPrecalcEl) ffPrecalcEl.checked = practicePrecalc;
	if (ffStarsEl) ffStarsEl.checked = practiceStars;
	if (ffAtmosRLabelEl) ffAtmosRLabelEl.textContent = practiceRadiusLabel(practiceAtmosRadius);
	if (ffAtmosDLabelEl) ffAtmosDLabelEl.textContent = practiceDensityLabel(practiceAtmosDensity);
	if (ffGasWorldsLabelEl) ffGasWorldsLabelEl.textContent = practiceGasLabel(practiceGasWorlds);
	if (ffImpPowerLabelEl) ffImpPowerLabelEl.textContent = practiceScaleLabel(practiceImpPower);
	if (ffTankCapLabelEl) ffTankCapLabelEl.textContent = practiceScaleLabel(practiceTankCap);
	if (ffPanelTagEl) ffPanelTagEl.textContent = practiceStatsTag() + ' · ' + practiceFieldTag();
}

/* the field law, printed the way the status line reads it (0.8.22 §7): the
 * precalc grid with its fill, or the direct sum — and the torus has no grid,
 * as everywhere */
function practiceFieldTag() {
	if (endlessMode) return slotIsBot(0) ? 'explorer → east' : 'endless LOD';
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
	const scale = practiceRun() ? practiceAtmosRadius : 1;
	if (practiceAllAtmosOn()) {
		return GravityGame.worldAtmosphereRadii(game.market, tradeSim, null, scale, endlessMode ? endlessGasKeys : null);
	}
	return GravityGame.atmosphereRadii(game.market, tradeSim, null, scale, endlessMode ? endlessGasKeys : null);
}

/* the scoop set under those same discs: the fuel gas worlds alone, so the
 * wider sky brakes everywhere and still fills the tank only at a gas giant.
 * `null` when the discs themselves are the fuel gas set — the sims' fast path
 * then costs nothing, which is every run outside the practice's ticked box */
function worldGasRadii() {
	if (!practiceAllAtmosOn()) return null;
	const fuel = GravityGame.atmosphereRadii(game.market, tradeSim, null,
		practiceAtmosRadius, endlessMode ? endlessGasKeys : null);
	if (fuel !== null) return fuel;
	/* no fuel world has air, but the wide sky is up: the scoop set is an
	 * explicit all-zero array, not `null` — `null` means "the two sets agree",
	 * which would make every thin disc a fuel disc */
	return new Float64Array(PLANETS);
}

/* Endless explorer: re-price a fan of grazing coasts every three seconds.
 * The forecast flies the live law — a dt the career wells resolve, the
 * trace's far-cadence, segment-exact core clearance — and only the winning
 * impulse touches the ship, through the normal fuel law. */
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
	const cost = OrbitTech.impulseFuel(dv, ship.engine, ship.mass, ship.fuelKg);
	const room = ship.tank.fuelCap - ship.fuelKg + cost;
	let gain = 0;
	let reward = 0;
	let risk = 0;
	/* The live law, forecast (0.8.27): dt 1/48 resolves a career-gravity
	 * well the way the ship's 1/120 steps do — a 0.25 s Euler coast and a
	 * held far correction diverge from the live path within seconds, which
	 * is how a forecast sailed through a core the ship then hit. The far
	 * correction rides the trace cadence (a held drift far below the path's
	 * own width, the same allowance `routeDrain` takes), and the gap is the
	 * step segment's closest approach, so no sample can leap a 10 px core. */
	const dt = 1 / 48;
	const steps = Math.round(30 / dt);
	let hit = -1;
	for (let k = 0; k < steps; k++) {
		const prevX = p.x;
		const prevY = p.y;
		sim.advance(p, dt, GravitySim.ENDLESS_FAR_SPAN_TRACE);
		if (ship.fuelCollector && sim._gasDescending) {
			const scoop = Math.min(room - gain, sim.scoopRate() * sim._gasDensity * dt);
			gain += scoop;
			reward += scoop * (1 - k / steps);
		}
		const segLen = Math.hypot(p.x - prevX, p.y - prevY);
		for (let i = 0; i < sim.planetCount; i++) {
			const ax = prevX - sim.planetX[i];
			const ay = prevY - sim.planetY[i];
			const bx = p.x - sim.planetX[i];
			const by = p.y - sim.planetY[i];
			/* Live death is planet + CARGO_R (3.5) — the forecast keeps a
			 * ~10 px margin for its own drift, not the old 16: a margin
			 * that wide rejected every orbit and pass at career speed and
			 * left the ship burning nothing while it spiralled in. */
			const reach = sim.planetR[i] + 14 + segLen;
			const a2 = ax * ax + ay * ay;
			const b2 = bx * bx + by * by;
			if (a2 > reach * reach && b2 > reach * reach) continue;
			const ex = bx - ax;
			const ey = by - ay;
			const e2 = ex * ex + ey * ey;
			let t = e2 > 0 ? -(ax * ex + ay * ey) / e2 : 0;
			if (t < 0) t = 0; else if (t > 1) t = 1;
			const nearX = ax + ex * t;
			const nearY = ay + ey * t;
			const gap = Math.sqrt(nearX * nearX + nearY * nearY) - sim.planetR[i];
			if (gap < 14) { hit = k; break; }
			/* Wider berth, nothing more: the hit window below is what
			 * handles an imminent impact, and a closing-weighted risk here
			 * reads every deliberate dive as a doomed approach. */
			risk = Math.max(risk, (52 + 10 * sim.strength[i] - gap) * 1.5);
		}
		if (hit >= 0) break;
	}
	/* Where the coast ENDS matters as much as what it clears: a capture
	 * orbits harmlessly for forty seconds and dies beyond the window, so a
	 * horizon that finishes still deep inside a well is priced by depth. */
	let endGap = Infinity;
	for (let i = 0; i < sim.planetCount; i++) {
		const g = Math.hypot(p.x - sim.planetX[i], p.y - sim.planetY[i]) - sim.planetR[i];
		if (g < endGap) endGap = g;
	}
	const speed = Math.hypot(p.vx, p.vy);
	/* 0.8.25's score shape at the ×1 constants: position and band, the
	 * scoop reward against Δv, the berth, and the reserve on the tank the
	 * coast ENDS with — burn minus scoop — so a dive that tops up beats a
	 * coast that drains, and depth at the horizon edge prices captures
	 * that would outlive the window. */
	const endFuel = ship.fuelKg - cost + gain;
	let score = (p.x - c.x) / 16 + 0.5 * p.vx - 4 * Math.max(0, 28 - speed)
		- 3 * Math.max(0, speed - 120)
		+ 4 * reward - 1.7 * dv - risk - Math.max(0, 36 - endFuel) * 2
		- Math.max(0, 90 - endGap) * 2;
	/* Receding horizon (0.8.27): the explorer re-plans every 3 s, so an
	 * impact inside the next eighteen seconds — six re-plans — is a hard
	 * reject, while a later one is a time-scaled penalty the re-plan can
	 * still live down: condemning any far hit outright left every candidate
	 * rejected and the ship burning nothing on its way in. */
	if (hit >= 0) {
		if (hit < 864) return;
		score -= 600 * (1 - hit * dt / 30);
	}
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
	for (let i = -8; i <= 8; i++) {
		if (i === 0) continue;
		const a = angle + i * 0.05;
		explorerCoast(sim, speed * Math.cos(a) - c.vx, speed * Math.sin(a) - c.vy, limit);
	}
	/* Disc-anchored grazes — only while the tank needs them. With a full
	 * bank these aims are pure pull: the pilot farmed one disc, burning and
	 * refilling, never crossing the window. The turn fan alone reaches
	 * ±23° of the current heading, which a passing ship rarely lines up
	 * with the disc it is about to cross, so a thirsty ship aims arcs at
	 * the nearest fuel discs instead — off-centre enough to bottom at the
	 * rim, across a full window spacing. */
	for (let i = 0, found = 0; career.ship.fuelKg < 80 && i < sim.planetCount && found < 3; i++) {
		const gas = sim.gasR === null ? sim.atmosR[i] > 0 : sim.gasR[i] > 0;
		if (!gas) continue;
		const gx = sim.planetX[i] - c.x;
		const gy = sim.planetY[i] - c.y;
		const gd = Math.hypot(gx, gy);
		if (gd > 1500 || gd < 60) continue;
		found++;
		const ga = Math.atan2(gy, gx);
		/* Gravity bends every aim inward, so one geometric offset bottoms
		 * below the core and gets rejected: fan the aim wider and let the
		 * forecast pick whichever arc actually grazes. */
		const off = Math.min(0.9, sim.atmosR[i] * 0.7 / gd);
		for (const k of [-2, -1.2, -0.6, 0.6, 1.2, 2]) {
			const aim = ga + off * k;
			explorerCoast(sim, speed * Math.cos(aim) - c.vx, speed * Math.sin(aim) - c.vy, limit);
		}
		/* The same aim slowed: a speed-preserving turn toward a disc ahead
		 * costs 2·v·sin(Δ/2), which prunes the instant the ship is fast —
		 * shedding a third on the way in is the affordable version. */
		explorerCoast(sim, 0.65 * speed * Math.cos(ga) - c.vx,
			0.65 * speed * Math.sin(ga) - c.vy, limit);
	}
	const cruise = GravityGame.ENDLESS_CRUISE_SPEED;
	for (let i = -3; i <= 3; i++) {
		explorerCoast(sim, cruise * Math.cos(i * 0.15) - c.vx, cruise * Math.sin(i * 0.15) - c.vy, limit);
	}
	/* A stalled scoop needs an outward kick, not another turn at zero speed
	 * — and a captured orbit needs the same kick at the burn cap: at career
	 * gravity escape from a well is a large fraction of the limit, so the
	 * weak-gravity 18 px/s nudge only ever circled the core. */
	if (speed < 19 || explorerChoice.score < -15) {
		const kick = Math.min(limit * 0.99, Math.max(30 - Math.min(12, speed), speed * 0.8));
		for (let i = 0; i < 8; i++) {
			const a = i * Math.PI / 4;
			explorerCoast(sim, kick * Math.cos(a), kick * Math.sin(a), limit);
		}
	}
	const burn = explorerChoice;
	if (burn.dv < 0.1) return null;
	burn.angle = GravityGame.angleOf(GravityGame.angleUnits(burn.angle));
	burn.dv = Math.floor(burn.dv * GravityGame.SPEED_STEPS) / GravityGame.SPEED_STEPS;
	return GravityGame.careerBurn(career, sim, burn.angle, burn.dv) ? burn : null;
}
