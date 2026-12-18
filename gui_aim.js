/*
 * Aim input: the grip press, drag and snap, fine trim, the aim label and guidance, sound telemetry and taking over a saved aim.
 *
 * Part of the gui family (0.5 plan): a flat global script, no IIFE, no build,
 * file:// friendly. Loaded by index.html; nothing here is exported per file.
 */

'use strict';

/* launch base is always a static planet core */
function updateAim() {
	const cx = tradeSim.planetX[aimBody];
	const cy = tradeSim.planetY[aimBody];
	let dx = worldDeltaX(gripX - cx);
	let dy = worldDeltaY(gripY - cy);
	let len = Math.sqrt(dx * dx + dy * dy);
	if (len > GRIP_MAX) {
		const k = GRIP_MAX / len;
		dx *= k;
		dy *= k;
		len = GRIP_MAX;
	}
	gripX = wrapWorldX(cx + dx);
	gripY = wrapWorldY(cy + dy);
	if (len > 0.5) {
		aimAngle = Math.atan2(dy, dx);
		gripLen = len;
	} else {
		gripLen = 0;
	}
	aimCeiling = speedCeiling(aimBody);
	aimSpeed = activeCareerSim().speedAt(gripLen, aimCeiling);
	snapAim();
	refreshAimLabel();
}

/* game shots live on an integer grid so the link carries the exact launch
 * inputs; the grid point is floored at the pad ceiling so a maximum drag
 * still rounds to a shot the pad can fire */
function snapAim() {
	if (!game.on) return;
	aimAngle = GravityGame.angleOf(GravityGame.angleUnits(aimAngle));
	const maxU = Math.floor(speedCeiling(aimBody) * GravityGame.SPEED_STEPS + 1e-9);
	const units = GravityGame.speedUnits(aimSpeed);
	aimSpeed = GravityGame.speedOf(units < maxU ? units : maxU);
}

function placeGripFromSpeed() {
	const ceiling = speedCeiling(aimBody);
	aimCeiling = ceiling;
	if (aimSpeed > ceiling) aimSpeed = ceiling;
	else if (aimSpeed < SPEED_MIN) aimSpeed = SPEED_MIN;
	snapAim();
	gripLen = activeCareerSim().gripLength(aimSpeed, ceiling);
	const cx = tradeSim.planetX[aimBody];
	const cy = tradeSim.planetY[aimBody];
	gripX = wrapWorldX(cx + Math.cos(aimAngle) * gripLen);
	gripY = wrapWorldY(cy + Math.sin(aimAngle) * gripLen);
	refreshAimLabel();
}

function beginPress(planet, event, wx, wy) {
	pressing = true;
	pressPlanet = planet;
	pressClientX = event.clientX;
	pressClientY = event.clientY;
	pendGripX = wx;
	pendGripY = wy;
}

function syncSoundLoop() {
	const live = sound.engine() === 'trajectory' || sound.engine() === 'voronoi';
	if (replay.on) sound.setLoop('idle');
	else if (aiming || (live && burnAiming)) sound.setLoop('aim');
	else if ((armed && (!routeRule() || live)) || (live && burnArmed)) sound.setLoop('armed');
	else sound.setLoop('idle');
}

function updateSoundTelemetry() {
	const sim = activeSim();
	const preview = !replay.on && (aiming || armed || burnAiming || burnArmed);
	if (preview && sim.predCount >= 2) {
		const destination = !sim.routeActive && sim.predReason === END_IMPACT ? sim.predBody : -1;
		aimSoundState.sim = sim;
		aimSoundState.ready = true;
		aimSoundState.tracing = sim.routeActive;
		aimSoundState.hasProfit = game.on && !routeRule();
		aimSoundState.profit = careerRule() ? aimEconomics.net + predGain - aimEconomics.gain : predGain;
		aimSoundState.length = sim.predLength;
		aimSoundState.destination = destination;
		/* The aim drone follows the selected launch direction; the flight
		 * sonification derives each planet's bearing from the live trajectory. */
		aimSoundState.aimBody = aimBody;
		aimSoundState.aimAngle = aimAngle;
		aimSoundState.aimSpeed = aimSpeed;
		aimSoundState.aimCeiling = aimCeiling;
		aimSoundState.emcKnown = careerRule() && destination >= 0;
		aimSoundState.emcReady = !aimSoundState.emcKnown || aimEconomics.launchable;
		aimSoundState.emcTier = aimSoundState.emcKnown ? aimEconomics.tier : 0;
		aimSoundState.emcSpeed = aimSoundState.emcKnown ? aimEconomics.speed : 0;
		sound.updateAim(aimSoundState);
	} else sound.updateAim(null);
	sound.updateFlight(soundFlightSim && soundFlightSim.status === STATUS_FLYING && !replay.on ? soundFlightSim : null);
}

function takeOverAim(now) {
	if (!canAimFrom(pressPlanet)) {
		pressing = false;
		showBlocked(pressPlanet, now);
		hudAt = -Infinity;
		return;
	}
	/* re-aiming rewrites the queued shot, so the pending one is cancelled */
	cancelTurret();
	if (careerRule()) lastAimTrace.cleared = false;
	blockedPlanet = -1;
	blockedKind = 0;
	blockedBy = -1;
	const best = activeRouteBest();
	if (routeRule() && best.ready && pressPlanet !== best.origin) resetRouteBest();
	savedArmed = armed;
	savedBody = aimBody;
	savedAngle = aimAngle;
	savedSpeed = aimSpeed;
	aimBody = pressPlanet;
	aiming = true;
	armed = false;
	syncSoundLoop();
	gripX = pendGripX;
	gripY = pendGripY;
	updateAim();
	activeSim().predCount = 0;
	dirty = true;
	hudAt = -Infinity;
}

function restoreSaved() {
	aimBody = savedBody;
	aimAngle = savedAngle;
	aimSpeed = savedSpeed;
	armed = true;
	placeGripFromSpeed();
	dirty = true;
}


/* ── turret, burns & launch ── turret queue, burn aim and grip, executeBurn, launch, fire, record shot, clear cargo */
/* the barrel must line up with the aimed direction before the rail fires */
function cancelTurret(queued = turret) {
	if (!queued.pending) return;
	const queuedSlot = slotTurrets.indexOf(queued);
	if (queuedSlot >= 0) {
		recordCareerAction('cancelLaunch', undefined, queuedSlot);
		slotCareer(queuedSlot).plannedLanding = -1;
	}
	queued.pending = false;
	GravityGame.releaseEnergy(queued.pad, queued.energy);
	careerNotice('');
	launchState = -1;
	hudAt = -Infinity;
	refreshGameUi();
	refreshCareerWaitUi(playerCareer(), playerCareer().ended !== GravityGame.CAREER_OPEN);
}

/* the barrel turns with the in-game career clock, so a queued launch fires
 * when the barrel lines up with the aim on world time, not on wall clock,
 * and the aimed shot's energy is reserved from the pad battery at the click;
 * an entered race shot queued on the race planet holds until the gun */
function queueTurretShot(plannedLanding = -1) {
	playerCareer().plannedLanding = plannedLanding;
	if (!slotIsBot(activeSlotIndex())) recordCareerAction('launch', { origin: aimBody, angle: aimAngle, speed: aimSpeed });
	const period = GravityGame.turretPeriod(game.galaxy, aimBody);
	const startStep = GravityGame.sportHoldStep(playerCareer(), aimBody, game.clockSteps);
	const seconds = startStep * DT;
	const gun = GravityGame.turretAngle(game.galaxy, aimBody, seconds);
	let delta = aimAngle - gun;
	delta -= Math.floor(delta / TAU) * TAU;
	const wait = delta < 0.02 ? 0 : delta / TAU * period;
	turret.pending = true;
	turret.body = aimBody;
	turret.angle = aimAngle;
	turret.speed = aimSpeed;
	/* the queued shot claims its energy now: the first to queue gets the
	 * charge, whether it is the pad owner or a guest */
	turret.pad = GravityGame.padAt(playerCareer(), aimBody);
	turret.energy = activeCareerSim().launchEnergy(aimBody, aimSpeed);
	GravityGame.reserveEnergy(turret.pad, turret.energy);
	turret.fireAt = startStep + Math.ceil(wait / DT);
	if (slotIsBot(activeSlotIndex())) bot.traceCareerQueue(playerCareer(), aimBody, aimAngle, aimSpeed,
		turret.energy, turret.fireAt, game.clockSteps);
	/* the barrel only turns while the world clock runs */
	setCareerPaused(false);
	careerNotice(wait > 0
		? 'EMC turning · ' + wait.toFixed(1) + ' s to ' + planetName(aimBody)
		: 'EMC aligned · ' + planetName(aimBody));
	launchState = -1;
	hudAt = -Infinity;
	refreshGameUi();
	careerWaitBtn.disabled = true;
}

/* entering the race while a shot is already queued on its planet before the
 * gun re-floors that barrel: an entrant never fires before the start. Pure
 * timing math on the queued aim, so a recording replays it step for step. */
function reFloorTurretForRace(task) {
	if (!turret.pending || turret.body !== task.planet || game.clockSteps >= task.startsAt) return;
	const period = GravityGame.turretPeriod(game.galaxy, turret.body);
	const gun = GravityGame.turretAngle(game.galaxy, turret.body, task.startsAt * DT);
	let delta = turret.angle - gun;
	delta -= Math.floor(delta / TAU) * TAU;
	const wait = delta < 0.02 ? 0 : delta / TAU * period;
	const floored = task.startsAt + Math.ceil(wait / DT);
	if (floored > turret.fireAt) turret.fireAt = floored;
}

/* the world clock turns the barrel; once it reaches the aligned step the
 * queued shot fires by itself (a paused clock holds the barrel still) */
function turretReady() {
	for (let s = 0; s < slotCount(); s++) {
		if (slotTurrets[s].pending && game.clockSteps >= slotTurrets[s].fireAt) return true;
	}
	return false;
}

function tickTurrets() {
	if (careerActionReplay.active || careerPaused || !turretReady()) return;
	const selectedSlot = activeSlotIndex();
	for (let s = 0; s < slotCount(); s++) {
		const queued = slotTurrets[s];
		if (!queued.pending || game.clockSteps < queued.fireAt) continue;
		selectSlot(s);
		tickTurret();
	}
	selectSlot(selectedSlot);
}

function tickTurret() {
	if (!turret.pending || game.clockSteps < turret.fireAt || careerPaused) return false;
		const career = playerCareer();
	if (career.ended !== GravityGame.CAREER_OPEN || GravityGame.padAt(career, turret.body) !== turret.pad) {
		cancelTurret();
		return false;
	}
/* Same-step clicks can occur on either side of a barrel firing, even
	 * while another player holds time. Keep the order without wall pauses. */
	recordCareerAction('fireQueued');
	turret.pending = false;
	aimBody = turret.body;
	aimAngle = turret.angle;
	aimSpeed = turret.speed;
	armed = true;
	careerNotice('');
	fire(NO_ABORT);
	if (!playerCareer().flying) playerCareer().plannedLanding = -1;
	return true;
}

function cancelAim() {
	const sim = activeSim();
	cancelTurret();
	aiming = false;
	armed = false;
	pressing = false;
	savedArmed = false;
	dirty = false;
	syncSoundLoop();
	if (game.on && routeRule() && !replay.on) resetSlotRoutePlan(activeSlotIndex());
	if (sim.status !== STATUS_FLYING) sim.predCount = 0;
	else dirty = true;
	refreshRouteBestUi();
	hudAt = -Infinity;
}

/* the manual burn belongs to the selected player's own ship: another player's
 * coasting drive must not take the launch row, and a bot burns by itself */
function canImpulse() {
	if (replay.on || careerInputLocked() || playerIsBot()) return false;
	const sim = activeSim();
	if (maxDistRule()) {
		const ship = activeShip();
		return Boolean(ship && ship.engine) &&
			sim.status === STATUS_FLYING && sim.burnLimit() > 0;
	}
	if (!careerRule()) return false;
	return sim.status === STATUS_FLYING && sim.burnLimit() > 0 &&
		GravityGame.careerShipUsable(playerCareer());
}

function isBurnPaused() {
	/* the max-distance impulse is a one-shot point burn: it aims while the
	 * flight clock runs, so the arm does not need the shared clock held */
	if (maxDistRule()) return canImpulse();
	return careerPaused && canImpulse();
}

function clearBurnAim() {
	burnAiming = false;
	burnArmed = false;
	savedBurnArmed = false;
}

function setBurnPaused(next) {
	if (next && !canImpulse()) return false;
	setCareerPaused(next);
	return true;
}

function snapBurnAim() {
	burnAngle = GravityGame.angleOf(GravityGame.angleUnits(burnAngle));
	const maxU = Math.floor(burnCeiling * GravityGame.SPEED_STEPS + 1e-9);
	const units = GravityGame.speedUnits(burnDv);
	burnDv = GravityGame.speedOf(units < maxU ? units : maxU);
}

function updateBurnAim() {
	const sim = activeSim();
	const cx = sim.cargo.x;
	const cy = sim.cargo.y;
	let dx = worldDeltaX(gripX - cx);
	let dy = worldDeltaY(gripY - cy);
	let len = Math.sqrt(dx * dx + dy * dy);
	if (len > GRIP_MAX) {
		const k = GRIP_MAX / len;
		dx *= k;
		dy *= k;
		len = GRIP_MAX;
	}
	gripX = wrapWorldX(cx + dx);
	gripY = wrapWorldY(cy + dy);
	if (len > 0.25) {
		burnAngle = Math.atan2(dy, dx);
		gripLen = len;
	} else {
		gripLen = 0;
	}
	burnCeiling = sim.burnLimit();
	burnDv = sim.speedAt(gripLen, burnCeiling, 0);
	snapBurnAim();
	refreshAimLabel();
}

function placeBurnGrip() {
	const sim = activeSim();
	burnCeiling = sim.burnLimit();
	if (burnDv > burnCeiling) burnDv = burnCeiling;
	else if (burnDv < 0) burnDv = 0;
	snapBurnAim();
	gripLen = sim.gripLength(burnDv, burnCeiling, 0);
	gripX = wrapWorldX(sim.cargo.x + Math.cos(burnAngle) * gripLen);
	gripY = wrapWorldY(sim.cargo.y + Math.sin(burnAngle) * gripLen);
	refreshAimLabel();
}

/* the practice's free impulse gesture (0.8.22 §6): `alt` + drag on a coasting
 * ship, no pause needed — the flight clock is held for the length of the drag
 * and the world keeps drawing under it. `alt` is chosen over `shift` because
 * `shift` is already the aim precision modifier. */
function altBurnPress(event, wx, wy) {
	if (!event.altKey || !practiceRun() || !canImpulse()) return false;
	if (burnAiming) return true;
	if (careerPaused) return false;
	/* hold the clock where the drag started, and put it back if the drag is
	 * abandoned: an impulse belongs to the step it was aimed on */
	careerPaused = true;
	altBurnHeld = true;
	if (!beginBurnPress(event, wx, wy)) {
		releaseAltBurnPause();
		return false;
	}
	dirty = true;
	return true;
}

/* give the clock back after an `alt` drag: it was held only for the aim */
function releaseAltBurnPause() {
	if (!altBurnHeld) return false;
	altBurnHeld = false;
	if (!burnArmed && cargoSim.status === STATUS_FLYING) setCareerPaused(false);
	refreshGameUi();
	return true;
}

/* the burn press is taken only on a paused flight: a flying ship is still a
 * moving target, so a press there belongs to the planets underneath */
function beginBurnPress(event, wx, wy) {
	if (!isBurnPaused()) return false;
	lastWX = wx;
	lastWY = wy;
	pressClientX = event.clientX;
	pressClientY = event.clientY;
	pendGripX = wx;
	pendGripY = wy;
	takeOverBurnAim();
	return true;
}

function takeOverBurnAim() {
	if (!isBurnPaused()) return;
	savedBurnArmed = burnArmed;
	savedBurnAngle = burnAngle;
	savedBurnDv = burnDv;
	burnAiming = true;
	burnArmed = false;
	gripX = pendGripX;
	gripY = pendGripY;
	updateBurnAim();
	dirty = true;
	launchState = -1;
	hudAt = -Infinity;
}

/* Enter is the whole loop: burn the armed vector, then continue the flight */
function executeBurn() {
	if (!canImpulse() || !burnArmed || !(burnDv > 0)) return false;
	const angleU = GravityGame.angleUnits(burnAngle);
	const dvU = GravityGame.speedUnits(burnDv);
	if (dvU < 1) return false;
	const angle = GravityGame.angleOf(angleU);
	const dv = GravityGame.speedOf(dvU);
	const slot = activeSlotIndex();
	const sim = slotSim(slot);
	const step = sim.liveSteps;
	const maxDist = maxDistRule();
	const ship = activeShip();
	const beforeFuel = ship.fuelKg;
	if (maxDist ? !GravityGame.modeBurn(ship, sim, angle, dv)
		: !GravityGame.careerBurn(playerCareer(), sim, angle, dv)) return false;
	if (!maxDist) {
		recordCareerAction('burn', { angleU: angleU, dvU: dvU, live: step });
		bot.traceCareerBurn(playerCareer(), sim, angle, dv, game.clockSteps);
	}
	const used = beforeFuel - ship.fuelKg;
	const shots = slotShots(slot);
	if (shots.length > 0) {
		shots[shots.length - 1].burns.push(GravityGame.createBurn(step, angleU, dvU));
	}
	setCareerPaused(false);
	const remDv = OrbitTech.impulseDeltaV(ship.fuelKg, ship.engine, ship.mass, ship.fuelKg);
	const refill = maxDist ? '' : ' · replacement ' +
		costText(used * GravityGame.fuelPrice(playerCareer()));
	careerNotice('burned Δv ' + dv.toFixed(1) + ' px/s (−' + used.toFixed(1) + ' kg) · fuel ' +
		ship.fuelKg.toFixed(1) + ' kg' + refill +
		(remDv > 0.05 ? ' · Δv ' + remDv.toFixed(1) + ' px/s left' : ' · tank empty'));
	refreshGameUi();
	return true;
}

/* The game bar and keyboard both control the shared career clock. A human seat
 * holds its own pause; a bot seat holds none, so a press from a bot row holds
 * (or releases) the world clock for every seat. */
function toggleFlightPause() {
	if (careerActionReplay.halted) {
		careerActionReplay.halted = false;
		worldHold = false;
		for (let s = 0; s < slotCount(); s++) slotPaused[s] = false;
		syncCareerPause();
		return true;
	}
	if (!pauseAllowed() || careerInputLocked()) return false;
	const slot = activeSlotIndex();
	if (slotIsBot(slot)) {
		if (worldHold || otherPlayerPaused(-1)) {
			setWorldHold(false);
			for (let s = 0; s < slotCount(); s++) {
				if (!slotIsBot(s) && slotPaused[s]) setCareerPaused(false, s);
			}
		} else setWorldHold(true);
		return true;
	}
	if (worldHold) {
		setWorldHold(false);
		if (slotPaused[slot]) setCareerPaused(false, slot);
		return true;
	}
	setCareerPaused(!slotPaused[slot]);
	return true;
}

function launchShot() {
	if (careerInputLocked() || careerAuctionActive()) return;
	if (canImpulse()) {
		if (burnArmed) executeBurn();
		return;
	}
	if (routeRule() && game.on) return;
	if (turret.pending) {
		cancelTurret();
		careerNotice('launch cancelled');
		return;
	}
	if (careerRule() && !playerIsBot() && activeSim().status !== STATUS_FLYING &&
		GravityGame.foundRefusal(playerCareer()) === '') {
		return careerAct({ act: 'foundColony' });
	}
	/* a worn ship is serviced first; the shot follows only if the repair went
	 * through, and with no firable shot the click is the repair alone */
	if (repairOffered()) {
		const chained = shotFiresRepaired();
		if (!careerRepair() || !chained) return;
	}
	launchArmedShot();
}

/* the landed, hand-flown career ship is below new */
function repairOffered() {
	if (!careerRule() || replay.on || playerIsBot() || careerWaitBusy()) return false;
	const career = playerCareer();
	return career.ended === GravityGame.CAREER_OPEN && career.at >= 0 &&
		activeSim().status !== STATUS_FLYING && career.ship.condition < 1;
}

/* the armed shot is legal once the ship is repaired and the purse paid for both */
function shotFiresRepaired() {
	return armed && canAimFrom(aimBody) && !gameLocked() &&
		activeSim().canFire(aimBody, aimSpeed) &&
		GravityGame.repairLaunchBlock(playerCareer(), activeCareerSim(), aimBody, aimSpeed) === '';
}

/* launch as armed, without servicing the ship */
function launchArmedShot() {
	if (!armed || !canAimFrom(aimBody) || gameLocked()) return;
	if (!activeSim().canFire(aimBody, aimSpeed)) return;
	if (careerRule() && !GravityGame.careerCanFire(playerCareer(), activeCareerSim(), aimBody, aimSpeed)) {
		if (!GravityGame.careerShipUsable(playerCareer())) {
			careerNotice('ship worn out · repair ' + costText(GravityGame.repairCost(playerCareer())) +
				' · visits pay nothing until repaired');
		}
		return;
	}
	/* in career the click queues the shot: the barrel winds to the aim */
	if (careerRule() && !replay.on) {
		queueTurretShot();
		return;
	}
	if (careerRule()) setCareerPaused(false);
	fire(NO_ABORT);
}

function fire(abortStep) {
	if (game.on && routeRule()) return;
	/* the classic precalc law refuses physics before its grid is ready; the
	 * shot is not recorded either, so a held click simply waits */
	if (!precalcFieldReady) return;
	clearBurnAim();
	const slot = activeSlotIndex();
	const sim = slotSim(slot);

	if (game.on) recordSlotShot(slot, abortStep);
	predictShot();
	dirty = false;
	/* the shown prediction is captured for the practice readout (0.8.22 §5
	 * item 2) — pooled copy, before launch touches any flight state */
	if (practiceRun() && slot === 0) practicePreviewCapture(sim);
	sim.launch(aimBody, aimAngle, aimSpeed);
	if (!replay.on && (!game.on || slot === 0 || !slotIsBot(slot))) {
		sound.launch();
		soundFlightSim = sim;
	}
	if (game.on) {
		if (careerRule()) {
			GravityGame.careerBeginFlight(playerCareer(), sim, game.clockSteps);
			bot.traceCareerFire(playerCareer(), sim, game.clockSteps);
			if (playerCareer().fragileLost) {
				careerNotice('fragile load lost · fired at ' + Math.round(aimSpeed) +
					' px/s · it survives a ' + fragileLimitText() + ' · contract void');
			}
			careerPhoto('catapult');
		} else GravityGame.beginFlight(slotLedger(slot), sim);
		if (slot > 0) bot.rivals[slot - 1].basePlanet = aimBody;
	}
	aiming = false;
	armed = false;
	pressing = false;
	savedArmed = false;
	blockedPlanet = -1;
	hudAt = -Infinity;
	if (game.on) refreshGameUi();
	if (careerRule()) careerRecordingCapture(true);
}

/* the launch state must not depend on frame timing, so roster and clock are re-read here */
function recordSlotShot(slot, abortStep) {
	const sim = slotSim(slot);
	if (mode === MODE_PORTS) {
		syncPortRoster();
		syncUserRivalFields();
	} else if (slot > 0) {
		syncUserRivalFields();
	}
	sim.fieldT = tradeSim.t;
	sim.fieldRate = scene.trade.speed;
	/* a career/route flight runs to its landing, its burn-up or its wear-out;
	 * only a replayed abort has a step limit */
	sim.stepLimit = abortStep === NO_ABORT ? ruleSpec().capSteps : abortStep;
	sim.limitReason = abortStep === NO_ABORT ? END_TIME : END_ABORT;
	slotShots(slot).push(GravityGame.createShot(mode, aimBody,
		GravityGame.angleUnits(aimAngle), GravityGame.speedUnits(aimSpeed), abortStep));
}

function clearCargo() {
	sound.reset();
	soundFlightSim = null;
	photoSpace.fill(0);
	photoLanded.fill(0);
	photoCareer.fill(0);
	if (root.PhotoDeck) root.PhotoDeck.hide();
	playAcc = 0;
	cargoSim.clear();
	clearBurnAim();
	aiming = false;
	armed = false;
	pressing = false;
	savedArmed = false;
	blockedPlanet = -1;
	blockedUntil = -Infinity;
	dirty = false;
	if (helperState.active) stopHelper();
	hudAt = -Infinity;
	if (typeof resetEndlessResidency === 'function') resetEndlessResidency();
}

/* gravity source: static planets or their moving ports */
function setSource(next, restartRoute = true) {
	if (careerInputLocked()) return;
	if (next === mode && cargoSim.fillField) return;
	cancelHelperForChange('gravity source');
	if (fogPredSim === activeSim()) {
		fogSwapOut(fogPredSim);
		fogPredSim = null;
	}
	mode = next;
	if (!careerActionReplay.active && !replay.on) saveSetting('source', mode);
	careerRecordingMark();
	recordCareerAction('source', { mode: next });
	srcPlanetsEl.checked = mode === MODE_PLANETS;
	srcPortsEl.checked = mode === MODE_PORTS;
	if (restartRoute && game.on && routeRule() && !replay.on) {
		/* every route plan is traced in one field; changing it restarts the contest */
		startGame(game.seed, game.fixedRate, game.rule, game.bot, game.player, game.cheat);
		refreshPresetUi();
		return;
	}
	cancelAim();
	hoverBody = -1;
	refreshHoverLabel();
	setSelected(-1);
	applyMode();
	if (typeof practiceRun === 'function' && practiceRun() &&
		typeof refreshPracticePanelUi === 'function') refreshPracticePanelUi();
	syncFogView(true);
	syncFogPrediction();
	refreshViewUi();
	syncTradeViewRadios();
	if (activeSim().status === STATUS_FLYING) dirty = true;
	hudAt = -Infinity;
	syncSeedUrl(replay.on);
	refreshPresetUi();
	careerRecordingCapture(true);
}


/* ── field input ── HUD pad press, pointer down/move/up, trim input, reset, harvest masks */

function hudPadPress(event) {
	const node = event.target;
	if (!node || node === tradeCanvas) return false;
	const inCargo = Boolean(cargoHudEl && typeof cargoHudEl.contains === 'function' && cargoHudEl.contains(node));
	const inLeft = Boolean(leftHudEl && typeof leftHudEl.contains === 'function' && leftHudEl.contains(node));
	const inFoot = Boolean(flightHudEl && typeof flightHudEl.contains === 'function' && flightHudEl.contains(node));
	if (!inCargo && !inLeft && !inFoot) return false;
	if (node.closest && node.closest('button, input, select, label, textarea, summary, .scoreEntry')) return false;
	const wx = worldX(event.clientX - view.stageX);
	const wy = worldY(event.clientY - view.stageY);
	if (isBurnPaused() && shipAt(wx, wy)) return true;
	const planet = planetAt(wx, wy);
	return planet >= 0 && canAimFrom(planet);
}

function onPointerDown(event) {
	sound.unlock();
	if (event.button !== 0 || (event.target !== tradeCanvas && !hudPadPress(event))) return;
	const wx = worldX(event.clientX - view.stageX);
	const wy = worldY(event.clientY - view.stageY);
	/* the radar reveal (0.7.50): pressing another ship holds its radar mark */
	radarPressSim = event.target === tradeCanvas ? radarShipAt(wx, wy) : null;
	/* the practice's `alt` chord: an impulse on a coasting ship */
	if (event.altKey && shipAt(wx, wy) && altBurnPress(event, wx, wy)) return;
	if (isBurnPaused() && shipAt(wx, wy)) {
		if (beginBurnPress(event, wx, wy)) return;
	}
	const planet = planetAt(wx, wy);
	const body = bodyAt(wx, wy);
	if (planet < 0 && body < 0) {
		if (!aiming && !pressing && !burnAiming && selected >= 0) {
			setSelected(-1);
			helperUpdateUi();
		}
		return;
	}
	lastWX = wx;
	lastWY = wy;
	if (body >= 0) {
		setSelected(body);
	} else if (mode === MODE_PORTS && tradeSim.planetPort[planet] !== NO_PORT) {
		setSelected(tradeSim.planetPort[planet]);
	}
	const basePlanet = planet >= 0 ? planet : fieldPortPlanet[body];
	if (basePlanet >= 0 && routeRule() && routeOccupiedBy(basePlanet) >= 0) {
		showBlocked(basePlanet, performance.now());
		hudAt = -Infinity;
		return;
	}
	if (basePlanet >= 0 && !gameLocked()) {
		if (!canAimFrom(basePlanet)) showBlocked(basePlanet, performance.now());
		beginPress(basePlanet, event, wx, wy);
	}
}

function onPointerMove(event) {
	const wx = worldX(event.clientX - view.stageX);
	const wy = worldY(event.clientY - view.stageY);
	fine = event.shiftKey;
	if (burnAiming) {
		const prevAngle = burnAngle;
		const prevDv = burnDv;
		const dx = wx - lastWX;
		const dy = wy - lastWY;
		const sens = fine ? SENS_FINE : 1;
		gripX += dx * sens;
		gripY += dy * sens;
		updateBurnAim();
		if (burnAngle !== prevAngle || burnDv !== prevDv || activeSim().predCount < 2) {
			dirty = true;
		}
	} else if (aiming) {
		const prevAngle = aimAngle;
		const prevSpeed = aimSpeed;
		const dx = wx - lastWX;
		const dy = wy - lastWY;
		const sens = fine ? SENS_FINE : 1;
		gripX += dx * sens;
		gripY += dy * sens;
		updateAim();
		const sim = activeSim();
		if (aimAngle !== prevAngle || aimSpeed !== prevSpeed ||
			(sim.predCount < 2 && !sim.routeActive)) {
			dirty = true;
		}
	} else if (pressing) {
		const dx = wx - lastWX;
		const dy = wy - lastWY;
		const sens = fine ? SENS_FINE : 1;
		pendGripX += dx * sens;
		pendGripY += dy * sens;
		const movedX = event.clientX - pressClientX;
		const movedY = event.clientY - pressClientY;
		if (movedX * movedX + movedY * movedY > DRAG_TAKEOVER_PX * DRAG_TAKEOVER_PX) {
			takeOverAim(performance.now());
		}
	} else {
		const onCanvas = event.target === tradeCanvas;
		const body = onCanvas ? bodyAt(wx, wy) : -1;
		const planet = onCanvas ? planetAt(wx, wy) : -1;
		if (body !== hoverBody) {
			hoverBody = body;
			refreshHoverLabel();
		}
		hoverPlanet = planet;
		/* the radar reveal (0.7.50): hovering another ship shows its mark */
		const fleet = onCanvas ? null : fleetRowTarget(event.target);
		radarHoverSim = onCanvas ? radarShipAt(wx, wy) : fleet ? fleet.sim : null;
	}
	lastWX = wx;
	lastWY = wy;
}

function onPointerUp(event) {
	radarPressSim = null;
	fine = event.shiftKey;
	if (burnAiming) {
		burnAiming = false;
		if (gripLen > 6 / view.scale && burnDv >= GravityGame.speedOf(1)) {
			burnArmed = true;
		} else if (savedBurnArmed) {
			burnAngle = savedBurnAngle;
			burnDv = savedBurnDv;
			burnArmed = true;
			placeBurnGrip();
		} else {
			burnArmed = false;
		}
		savedBurnArmed = false;
		/* an armed `alt` drag keeps the clock held until Enter fires it; an
		 * abandoned one gives the clock straight back */
		if (altBurnHeld && !burnArmed) {
			altBurnHeld = false;
			setCareerPaused(false);
		}
		dirty = true;
		refreshAimLabel();
		launchState = -1;
		hudAt = -Infinity;
		refreshGameUi();
		return;
	}
	if (pressing && !aiming) {
		pressing = false;
		return;
	}
	if (!aiming) return;
	aiming = false;
	pressing = false;
	const sim = activeSim();
	const reach = tradeSim.planetR[aimBody] + 6 / view.scale;
	if (gripLen > reach && aimSpeed > SPEED_MIN + 4) {
		armed = true;
		if (sim.predCount < 2 && !sim.routeActive) dirty = true;
		else {
			syncRoutePlan();
			rememberRouteBest();
		}
	} else if (savedArmed) {
		restoreSaved();
	} else {
		armed = false;
		dirty = false;
		if (sim.status !== STATUS_FLYING) sim.predCount = 0;
		else dirty = true;
		if (routeRule() && !replay.on) resetSlotRoutePlan(activeSlotIndex());
	}
	savedArmed = false;
	syncSoundLoop();
	refreshAimLabel();
	hudAt = -Infinity;
}

function onTrimInput() {
	const value = Number(trimSlider.value);
	const delta = value - trimLast;
	trimLast = value;
	if (delta === 0) return;
	/* a trim rewrites the queued shot's speed, so the pending one is cancelled */
	cancelTurret();
	const factor = 1 + delta / 100;
	if (burnArmed && canImpulse()) {
		const ceiling = activeSim().burnLimit();
		const minDv = GravityGame.speedOf(1);
		burnDv = burnDv * factor;
		if (burnDv < minDv) burnDv = minDv;
		else if (burnDv > ceiling) burnDv = ceiling;
		placeBurnGrip();
		dirty = true;
		launchState = -1;
	} else if (armed) {
		const ceiling = speedCeiling(aimBody);
		aimSpeed = aimSpeed * factor;
		if (aimSpeed < SPEED_MIN) aimSpeed = SPEED_MIN;
		else if (aimSpeed > ceiling) aimSpeed = ceiling;
		placeGripFromSpeed();
		dirty = true;
	} else if (selected >= 0 && !game.on) {
		setBodyStrength(selected, cargoSim.strength[selected] * factor);
		refreshSelected();
		refreshHoverLabel();
		fieldChanged();
	}
	trimLabel.textContent = (value > 0 ? '+' : '') + value.toFixed(1) + '%';
	hudAt = -Infinity;
}

function resetTrim() {
	trimSlider.value = '0';
	trimLast = 0;
	trimLabel.textContent = '0%';
}

function updateHarvestMasks() {
	const sim = activeSim();
	const activePred = aiming || armed || sim.status === STATUS_FLYING;
	predHarvestMask.fill(0);
	if (activePred) {
		for (let k = 0; k < sim.predLogCount; k++) {
			predHarvestMask[sim.predLogPlanet[k]] = 1;
		}
	}
	liveHarvestMask.fill(0);
	if (game.on && sim.status === STATUS_FLYING) {
		const inside = slotLedger(activeSlotIndex()).inside;
		for (let i = 0; i < PLANETS; i++) {
			if (planetMask[i] && inside[i]) liveHarvestMask[i] = 1;
		}
	}
}
