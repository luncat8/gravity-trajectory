/*
 * Canvas renderer and trade controls for the background simulation.
 *
 * Port positions come from the closed-form ellipse in orbit_sim.js, so nothing
 * here integrates motion or recomputes a route. The trade world is fast-forwarded
 * to t+07:00 and then joins the frame loop at the slow default speed. The camera
 * is exported through OrbitScene so the cargo overlay can share the projection.
 */
(function (root) {
	'use strict';

	const $ = id => document.getElementById(id);
	const TAU = Math.PI * 2;
	const CAP = OrbitSim.PORTS;
	const NO_PORT = OrbitSim.NO_PORT;
	const NO_GOOD = OrbitSim.NO_GOOD;
	const EXPAND_COST = OrbitSim.EXPAND_COST;
	const GOOD_COLORS = ['#67e0ff', '#ffb26b', '#c58bff'];
	const GOOD_GLOWS = [
		'rgba(103, 224, 255, 0.55)',
		'rgba(255, 178, 107, 0.55)',
		'rgba(197, 139, 255, 0.55)'
	];
	const GOOD_NAMES = OrbitSim.GOOD_NAMES;
	const STAR_COLORS = ['#cfe6ff', '#9fc4e8', '#ffe3c2'];
	const COLONY_COLOR = '#8ef0c0';
	const COLONY_GLOW = 'rgba(142, 240, 192, 0.5)';
	const HUD_INTERVAL = 100;
	const STAR_COUNT = 240;
	const STATION_R = 5.6;
	const PROGRESS_R = 11;
	const DOCK_OFFSET = 15;
	const HOVER_PX = 17;
	const NO_DASH = [];
	const IDLE_DASH = [3, 7];
	const START_MINUTES = 420;
	/* Raw orbit speed is trade minutes per real second in the idle lab, or per
	 * game second in a flight (pace then converts to real time). Moving ports
	 * are gravity sources, so they share this clock. URLs carry the raw speed;
	 * the slider shows its multiple of the default. Pad charge and politics
	 * do not read it. */
	const TRADE_SPEED_DEFAULT = 0.125;
	const RATE_TITLE = 'Shared orbit clock: moving ports are gravity sources, so rate and pause change trajectories, not gravity strength. ×1 = raw 0.125, range ×1…×96; raw is trade min per game second in flight, per real second in the idle lab. Pad charge and politics use game time.';
	const VIEW_INSET = 14;
	const VIEW_FOOT_MAX = 120;
	const VIEW_FOOT_MIN = 76;
	const CAMERA_ZOOM_MIN = 0.5;
	const CAMERA_ZOOM_MAX = 4;
	const CAMERA_DEAD_X = 0.21;
	const CAMERA_DEAD_Y = 0.21;
	const CAMERA_EASE_SEC = 0.18;
	const FRAME_MAIN = 'main';
	const FRAME_FULL = 'full';
	const FRAMES = [FRAME_MAIN, FRAME_FULL];
	/* the two frames the zoom switch picks between: the planet field as drawn,
	 * and the whole flight area around it. Both follow the live world size
	 * (classic 1600×1000, FFT torus 3200×2000, max-distance strip 4800×1000);
	 * the area adds the classic 1.5× pad around whatever world is live. */
	function fieldBox() {
		return { x: 0, y: 0, w: sim.worldW, h: sim.worldH };
	}
	function areaBox() {
		const padX = sim.worldW * (OrbitWorld.AREA_SCALE - 1) / 2;
		const padY = sim.worldH * (OrbitWorld.AREA_SCALE - 1) / 2;
		return { x: -padX, y: -padY, w: sim.worldW + padX * 2, h: sim.worldH + padY * 2 };
	}
	const MOON_CAP = 2048;
	const TRACK_CAP = 512;
	const MOON_GRAV_K = 75;
	const MOON_COLORS = ['#dfeaff', '#ffe3b3', '#9be6ff', '#c9d6e8'];
	const seedRandom = OrbitWorld.seedRandom;

	function wrapX(x) {
		return x - sim.worldW * Math.floor(x / sim.worldW);
	}

	function wrapY(y) {
		return y - sim.worldH * Math.floor(y / sim.worldH);
	}

	function minDx(dx) {
		return dx - sim.worldW * Math.round(dx / sim.worldW);
	}

	function minDy(dy) {
		return dy - sim.worldH * Math.round(dy / sim.worldH);
	}

	function updateWorldBounds() {
		view.worldLeft = -view.offX / view.scale;
		view.worldRight = (view.stageW - view.offX) / view.scale;
		view.worldTop = -view.offY / view.scale;
		view.worldBottom = (view.stageH - view.offY) / view.scale;
	}

	function projectCamera() {
		view.offX = view.centerX - view.cameraX * view.scale;
		view.offY = view.centerY - view.cameraY * view.scale;
		updateWorldBounds();
	}

	function nearestImage(value, center, period) {
		return value + period * Math.round((center - value) / period);
	}

	function setCameraMode(next) {
		const mode = next === 'endless' || next === 'fft' ? next : 'fixed';
		if (view.cameraMode === mode) return false;
		view.cameraMode = mode;
		cameraReady = false;
		cameraWasActive = false;
		cameraOwner = null;
		resize();
		return true;
	}

	function setCameraFollow(on) {
		const next = Boolean(on);
		if (view.follow === next) return false;
		view.follow = next;
		cameraWasActive = false;
		cameraOwner = null;
		return true;
	}

	function setCameraZoom(next, anchorX, anchorY) {
		const value = Number(next);
		if (!Number.isFinite(value)) return false;
		const zoom = Math.max(CAMERA_ZOOM_MIN, Math.min(CAMERA_ZOOM_MAX,
			Math.round(value * 100) / 100));
		if (Math.abs(zoom - view.zoom) < 1e-9) return false;
		if (view.cameraMode === 'fixed') {
			view.zoom = zoom;
			return true;
		}
		let sx = Number.isFinite(anchorX) ? anchorX : view.centerX;
		let sy = Number.isFinite(anchorY) ? anchorY : view.centerY;
		if (view.follow && cameraWasActive) {
			sx = view.cameraTargetX * view.scale + view.offX;
			sy = view.cameraTargetY * view.scale + view.offY;
		}
		const worldX = (sx - view.offX) / view.scale;
		const worldY = (sy - view.offY) / view.scale;
		view.zoom = zoom;
		view.scale = view.baseScale * zoom;
		view.offX = sx - worldX * view.scale;
		view.offY = sy - worldY * view.scale;
		view.cameraX = (view.centerX - view.offX) / view.scale;
		view.cameraY = (view.centerY - view.offY) / view.scale;
		updateWorldBounds();
		stillDirty = true;
		hudAt = -Infinity;
		return true;
	}

	function zoomCameraBy(factor, anchorX, anchorY) {
		const amount = Number(factor);
		if (!(amount > 0) || !Number.isFinite(amount)) return false;
		return setCameraZoom(view.zoom * amount, anchorX, anchorY);
	}

	function updateCamera(targetX, targetY, active, dt, owner) {
		if (view.cameraMode === 'fixed' || !view.follow) return false;
		if (!active) {
			cameraWasActive = false;
			return false;
		}
		let shipX = targetX;
		let shipY = targetY;
		const periodic = view.cameraMode === 'fft';
		if (cameraWasActive && owner === cameraOwner && periodic) {
			shipX = view.cameraTargetX + minDx(targetX - lastShipX);
			shipY = view.cameraTargetY + minDy(targetY - lastShipY);
		}
		if (!cameraReady || !cameraWasActive || owner !== cameraOwner) {
			view.cameraX = shipX;
			view.cameraY = shipY;
			view.cameraTargetX = shipX;
			view.cameraTargetY = shipY;
			cameraReady = true;
			cameraWasActive = true;
			cameraOwner = owner;
			lastShipX = targetX;
			lastShipY = targetY;
			projectCamera();
			stillDirty = true;
			return true;
		}
		view.cameraTargetX = shipX;
		view.cameraTargetY = shipY;
		lastShipX = targetX;
		lastShipY = targetY;
		const screenX = shipX * view.scale + view.offX;
		const screenY = shipY * view.scale + view.offY;
		const deadX = view.usableW * CAMERA_DEAD_X;
		const deadY = view.usableH * CAMERA_DEAD_Y;
		let wantedX = view.cameraX;
		let wantedY = view.cameraY;
		if (screenX > view.centerX + deadX) wantedX = shipX - deadX / view.scale;
		else if (screenX < view.centerX - deadX) wantedX = shipX + deadX / view.scale;
		if (screenY > view.centerY + deadY) wantedY = shipY - deadY / view.scale;
		else if (screenY < view.centerY - deadY) wantedY = shipY + deadY / view.scale;
		const seconds = Math.max(0, Math.min(0.1, dt));
		const ease = 1 - Math.exp(-seconds / CAMERA_EASE_SEC);
		const oldX = view.cameraX;
		const oldY = view.cameraY;
		view.cameraX += (wantedX - view.cameraX) * ease;
		view.cameraY += (wantedY - view.cameraY) * ease;
		if (Math.abs(view.cameraX - oldX) < 1e-9 && Math.abs(view.cameraY - oldY) < 1e-9) return false;
		projectCamera();
		stillDirty = true;
		return true;
	}

	function resetCamera() {
		cameraReady = false;
		cameraWasActive = false;
		cameraOwner = null;
		if (view.cameraMode === 'fixed') return;
		view.cameraX = view.cameraMode === 'endless' ? 0 : sim.worldW * 0.5;
		view.cameraY = view.cameraMode === 'endless' ? 0 : sim.worldH * 0.5;
		cameraReady = true;
		projectCamera();
	}

	const canvas = $('c');
	const ctx = canvas.getContext('2d');
	const backdrop = document.createElement('canvas');
	const backCtx = backdrop.getContext('2d');
	/* the stage is the canvas rect in window CSS px: the whole window in the
	 * classic layout, only the free area between the docked panels otherwise.
	 * All projection coords are stage-local, so a docked canvas renders (and
	 * costs) exactly its visible size instead of the hidden full-window one */
	const view = {
		dpr: 1, scale: 1, baseScale: 1, offX: 0, offY: 0, frame: FRAME_MAIN,
		zoom: 1, follow: false, cameraMode: 'fixed', cameraX: 0, cameraY: 0,
		cameraTargetX: 0, cameraTargetY: 0, centerX: 0, centerY: 0, usableW: 0, usableH: 0,
		worldLeft: 0, worldRight: 0, worldTop: 0, worldBottom: 0,
		stageX: 0, stageY: 0, stageW: window.innerWidth, stageH: window.innerHeight,
		stageDocked: false
	};

	function setStageLayout(docked) {
		let left = 0;
		let right = 0;
		if (docked) {
			if (window.innerWidth <= 599) {
				left = 158;
				right = 264;
			} else {
				left = right = window.innerWidth <= 820
					? Math.min(270, Math.max(210, window.innerWidth * 0.33))
					: Math.min(364, Math.max(292, window.innerWidth * 0.26));
			}
		}
		setStage(left, 0, window.innerWidth - left - right, window.innerHeight, docked);
	}

	function setStage(x, y, width, height, docked) {
		const w = Math.max(1, Math.round(width));
		const h = Math.max(1, Math.round(height));
		const nextDocked = Boolean(docked);
		if (view.stageX === x && view.stageY === y && view.stageW === w &&
			view.stageH === h && view.stageDocked === nextDocked) return false;
		view.stageX = x;
		view.stageY = y;
		view.stageW = w;
		view.stageH = h;
		view.stageDocked = nextDocked;
		resize();
		return true;
	}
	let cameraReady = false;
	let cameraWasActive = false;
	let cameraOwner = null;
	let lastShipX = 0;
	let lastShipY = 0;

	const clockEl = $('tradeClock');
	const portsEl = $('tradePorts');
	const shipsEl = $('tradeShips');
	const deliveredEl = $('tradeDelivered');
	const coloniesEl = $('tradeColonies');
	const aimEl = $('tradeAim');
	const speedSlider = $('tradeSpeed');
	const speedControl = $('tradeRateControl');
	const speedLabel = $('tradeSpeedLabel');
	const speedHint = $('tradeRateHint');
	const pauseButton = $('tradePause');
	const orbitsBox = $('showOrbits');
	const linksBox = $('showLinks');
	const routesBox = $('showRoutes');
	const moonsBox = $('showMoons');

	const portPX = new Float64Array(CAP);
	const portPY = new Float64Array(CAP);
	const shipPX = new Float64Array(CAP);
	const shipPY = new Float64Array(CAP);
	const shipAngle = new Float64Array(CAP);
	const planetG = new Float64Array(OrbitSim.PLANETS).fill(1);
	const planetRootG = new Float64Array(OrbitSim.PLANETS);
	const sysPXX = new Float64Array(OrbitSim.PLANETS);
	const sysPXY = new Float64Array(OrbitSim.PLANETS);
	const sysQXX = new Float64Array(OrbitSim.PLANETS);
	const sysQXY = new Float64Array(OrbitSim.PLANETS);
	const sysCosI = new Float64Array(OrbitSim.PLANETS);
	const sysSinI = new Float64Array(OrbitSim.PLANETS);
	const sysMajorAngle = new Float64Array(OrbitSim.PLANETS);
	const moonPlanet = new Uint8Array(MOON_CAP);
	const moonKind = new Uint8Array(MOON_CAP);
	const moonTone = new Uint8Array(MOON_CAP);
	const moonA = new Float64Array(MOON_CAP);
	const moonE = new Float64Array(MOON_CAP);
	const moonMinor = new Float64Array(MOON_CAP);
	const moonMean = new Float64Array(MOON_CAP);
	const moonOmega = new Float64Array(MOON_CAP);
	const moonSize = new Float32Array(MOON_CAP);
	const moonAlpha = new Float32Array(MOON_CAP);
	const moonWX = new Float64Array(MOON_CAP);
	const moonWY = new Float64Array(MOON_CAP);
	const moonWZ = new Float64Array(MOON_CAP);
	const trackPlanet = new Uint8Array(TRACK_CAP);
	const trackA = new Float64Array(TRACK_CAP);
	const trackE = new Float64Array(TRACK_CAP);
	const trackMinor = new Float64Array(TRACK_CAP);
	let moonCount = 0;
	let trackCount = 0;
	const glows = GOOD_GLOWS.map(makeGlow);
	const colonyGlow = makeGlow(COLONY_GLOW);
	const starGlow = makeGlow('rgba(255, 206, 128, 0.85)');

	/* the fuel-gas discs inside `atmosR`; null = every disc in it is fuel */
	let gasR = null;
	/* the shared atmosphere sprite: a gas law's density profile, painted as a
	 * radial ramp so the disc reads as *thick near the core, thin at the rim* —
	 * the shape the brake and the scoop actually have (`1 − r/atmosR`) */
	let airGlow = null;
	let airGlowFuel = null;
	/* the cargo layer's active planet subset; null = every planet drawn */
	let planetMask = null;
	/* lone-star bodies (`careerAdv` / `explorerRoster`): bright stellar disc, no moons/orbits */
	let starMask = null;
	/*
	 * 0.8.21 §4 fog of war: the viewing company's revealed array (or null when
	 * fog is off). Unrevealed bodies — including undiscovered lone stars — are
	 * not in play for any drawn layer: planets, orbits, moons, stations,
	 * links, routes, builders, ships, hover cards and trade traffic.
	 */
	let fogMask = null;
	/* 0.8.21 §5: gas-atmosphere radii for the faint braking-disc overlay */
	let atmosR = null;
	/* the practice panel's `stars` box (0.8.22 §6): the starfield backdrop is
	 * paint only, so hiding it re-cuts the backdrop and touches no sim */
	let showStars = true;

	/* ── universe mask ── planet/port/ship in-play tests */

	function planetInPlay(planet) {
		return planet < sim.world.planetCount && (!planetMask || planetMask[planet] === 1) &&
			!fogHidden(planet);
	}
	/* the shared zero-leak test (0.8.21 §4): a body the viewing human company
	 * has not revealed yet is hidden everywhere, not just here */
	function fogHidden(planet) {
		return fogMask !== null && planet >= 0 && planet < fogMask.length &&
			!fogMask[planet];
	}
	function isStarBody(planet) {
		return starMask !== null && starMask[planet] === 1;
	}
	/* the masks are pushed in place and re-pushed often on the same content;
	 * a repaint is only owed when a mask really changed (0.8.21 lite paint
	 * budget: a still backdrop holds its single static paint) */
	function sameMask(a, b) {
		if (a === b) return true;
		if (!a || !b || a.length !== b.length) return false;
		for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
		return true;
	}
	function setPlanetMask(mask) {
		const next = mask || null;
		const changed = !sameMask(planetMask, next);
		planetMask = next;
		if (changed) stillDirty = true;
		/* the trade world must not colonise a planet the run does not play */
		if (sim.setPlanetMask) sim.setPlanetMask(planetMask);
	}
	function setStarMask(mask) {
		const next = mask || null;
		if (sameMask(starMask, next)) return;
		starMask = next;
		stillDirty = true;
	}
	/* the starfield backdrop (paint only): re-cut once, then the backdrop is
	 * the cached image every frame draws */
	function setStars(on) {
		on = on !== false;
		if (on === showStars) return false;
		showStars = on;
		paintBackdrop(window.innerWidth, window.innerHeight);
		stillDirty = true;
		return true;
	}
	function setFogMask(mask) {
		const next = mask || null;
		const sameReference = fogMask === next;
		const unchanged = sameMask(fogMask, next);
		/* Reveal arrays are mutated in place. Always adopt a replacement array,
		 * even when its current contents match, and repaint a same-array push. */
		fogMask = next;
		if (!unchanged || (sameReference && next !== null)) stillDirty = true;
	}
	/* the scoop subset of `atmosR` (a practice with the all-atmospheres box
	 * ticked): the discs a ram scoop fills in, painted darker than the rest of
	 * the air. null means the same set, i.e. every disc refuels */
	function setGasR(radii) {
		const next = radii || null;
		if (next === gasR) return;
		gasR = next;
		stillDirty = true;
	}

	function setAtmosR(radii) {
		const next = radii || null;
		if (next === atmosR) return;
		if (next !== null && atmosR !== null && next.length === atmosR.length) {
			let same = true;
			for (let i = 0; i < next.length; i++) {
				if (next[i] !== atmosR[i]) { same = false; break; }
			}
			if (same) return;
		}
		atmosR = next;
		stillDirty = true;
	}

	/*
	 * Ship and builder records are indexed by PORT, not by planet, and the
	 * trade world keeps colonising past the planet subset a run plays. A route
	 * whose origin or destination planet is not in play must not be drawn: the
	 * old code tested the port id against the planet mask, so port 3 (on a
	 * hidden planet) passed for planet 3 and its straight trace hung in space
	 * from a station that is not on screen. `portInPlay` is the one test.
	 */
	function portInPlay(port) {
		if (port < 0 || port >= sim.portCount) return false;
		return planetInPlay(sim.portPlanet[port]);
	}

	/* a ship is drawn only when both ends of its current plan are on screen */
	function shipInPlay(ship) {
		if (!portInPlay(sim.shipHome[ship])) return false;
		if (sim.shipState[ship] === 0) return portInPlay(sim.shipDock[ship]);
		return portInPlay(sim.shipTarget[ship]);
	}

	/* bent/flock trips are presentation only: off and lite keep the old
	 * straight interpolation and schedule no visual work at all; lines joins
	 * them only while a paced hop runs (the career's game clock) */
	function visualActive() {
		return showTraffic && !liteVisuals &&
			(tradeViewMode === 'bent' || tradeViewMode === 'flock' ||
				(tradeViewMode === 'lines' && TradeVisuals.paced()));
	}

	/* the visual clock: game seconds while the career's clock drives the
	 * world, the economic sim clock in the lab */
	function gameClockSeconds() {
		return game ? game.clockSteps * DT : 0;
	}

	/* the world waits for its first reset: the page boot names the seed, and
	 * its pre-history then runs once instead of once per seed it passes */
	const sim = new OrbitSim(7);
	let historyDue = true;
	let fastForwards = 0;

	let paused = false;
	/*
	 * Shared so the cargo layer can extrapolate port positions at the same rate.
	 * gameClock: the cargo layer advances the world itself, only while it flies.
	 */
	const tradeState = {
		speed: TRADE_SPEED_DEFAULT,
		rate: 1,
		speedDefault: TRADE_SPEED_DEFAULT,
		paused: false,
		gameClock: false
	};
	let moonClockT = sim.t;
	let showOrbits = orbitsBox.checked;
	let showLinks = linksBox.checked;
	let showRoutes = routesBox.checked;
	/* the trade row (0.8.9 §1): `off` hides traffic, `lines` keeps the plain
	 * port–port trace, `bent`/`flock` play the visual-only three-stage trips */
	const TRAFFIC_MODES = ['off', 'lines', 'bent', 'flock'];
	let tradeViewMode = 'lines';
	let showTraffic = true;
	/* lite schedules no visual builds or agent steps (0.8.9 §4) */
	let liteVisuals = false;
	const tripOut = { x: 0, y: 0, angle: 0 };
	/* page hook run just before the pre-history fast-forward */
	let showMoons = moonsBox ? moonsBox.checked : true;
	let pointerX = -1;
	let pointerY = -1;
	let hoverPort = -1;
	let hoverTitle = '';
	let hoverLine1 = '';
	let hoverLine2 = '';
	let framePulse = 0.5;
	/* a frozen world clock (paused career) stops the ambient pulse too */
	let pulseFrozen = false;
	let hudAt = -Infinity;
	let lastFrame = performance.now();
	/*
	 * Still backdrop (lite profile over static planets): the trade traffic,
	 * moons and pulses are decoration, so the canvas holds one static frame of
	 * the planets and repaints only when something it shows changed. The world
	 * clock is not this file's to skip: a run still advances `sim` itself.
	 */
	let still = false;
	let stillDirty = true;
	let paints = 0;
	const stillState = new Uint8Array(OrbitSim.PLANETS);
	const stillPort = new Int32Array(OrbitSim.PLANETS);
	const stillSpec = new Uint8Array(OrbitSim.PLANETS);

	/* ── backdrop & layout ── glow, rounded rects, the painted backdrop, resize, frames, positions, hover */

	/* the atmosphere sprite: `fill` at the core, transparent at the rim, on the
	 * same linear profile the sim brakes with — a wide ramp (0.55 → 0.18) so
	 * the density a dive crosses is visible, and a hard-ish stop at 0.92 so the
	 * disc keeps a readable edge instead of dissolving into the map. Rebuilt
	 * only when the tint changes (the free-fly practice's two tints). */
	function makeAirGlow(fill) {
		const size = 128;
		const sprite = document.createElement('canvas');
		sprite.width = size;
		sprite.height = size;
		const paint = sprite.getContext('2d');
		if (!paint || !paint.createRadialGradient) return sprite;
		const gradient = paint.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
		gradient.addColorStop(0, fill.replace('ALPHA', '0.55'));
		gradient.addColorStop(0.55, fill.replace('ALPHA', '0.18'));
		gradient.addColorStop(0.92, fill.replace('ALPHA', '0.05'));
		gradient.addColorStop(1, fill.replace('ALPHA', '0'));
		paint.fillStyle = gradient;
		paint.fillRect(0, 0, size, size);
		return sprite;
	}

	/* one sprite per tint, made on first use (a run with no atmosphere never
	 * allocates one) */
	function airSprite(fuel) {
		if (fuel) {
			if (airGlowFuel === null) airGlowFuel = makeAirGlow('rgba(126, 214, 214, ALPHA)');
			return airGlowFuel;
		}
		if (airGlow === null) airGlow = makeAirGlow('rgba(96, 158, 214, ALPHA)');
		return airGlow;
	}

	function makeGlow(fill) {
		const sprite = document.createElement('canvas');
		sprite.width = 64;
		sprite.height = 64;
		const paint = sprite.getContext('2d');
		const gradient = paint.createRadialGradient(32, 32, 0, 32, 32, 32);
		gradient.addColorStop(0, fill);
		gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
		paint.fillStyle = gradient;
		paint.fillRect(0, 0, 64, 64);
		return sprite;
	}

	function roundedRect(x, y, width, height, radius) {
		ctx.beginPath();
		ctx.moveTo(x + radius, y);
		ctx.arcTo(x + width, y, x + width, y + height, radius);
		ctx.arcTo(x + width, y + height, x, y + height, radius);
		ctx.arcTo(x, y + height, x, y, radius);
		ctx.arcTo(x, y, x + width, y, radius);
		ctx.closePath();
	}

	function paintBackdrop(width, height) {
		const dpr = view.dpr;
		backdrop.width = Math.round(width * dpr);
		backdrop.height = Math.round(height * dpr);
		backCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
		const sky = backCtx.createLinearGradient(0, 0, 0, height);
		sky.addColorStop(0, '#06101f');
		sky.addColorStop(0.55, '#030912');
		sky.addColorStop(1, '#02060c');
		backCtx.fillStyle = sky;
		backCtx.fillRect(0, 0, width, height);

		const cool = backCtx.createRadialGradient(
			width * 0.18, height * 0.18, 0,
			width * 0.18, height * 0.18, width * 0.62
		);
		cool.addColorStop(0, 'rgba(34, 92, 156, 0.20)');
		cool.addColorStop(1, 'rgba(0, 0, 0, 0)');
		backCtx.fillStyle = cool;
		backCtx.fillRect(0, 0, width, height);
		const warm = backCtx.createRadialGradient(
			width * 0.84, height * 0.78, 0,
			width * 0.84, height * 0.78, width * 0.4
		);
		warm.addColorStop(0, 'rgba(120, 62, 150, 0.12)');
		warm.addColorStop(1, 'rgba(0, 0, 0, 0)');
		backCtx.fillStyle = warm;
		backCtx.fillRect(0, 0, width, height);

		if (showStars) {
			const stars = seedRandom(31);
			for (let i = 0; i < STAR_COUNT; i++) {
				const x = stars() * width;
				const y = stars() * height;
				const size = 0.6 + stars() * 1.3;
				backCtx.globalAlpha = 0.18 + stars() * 0.62;
				backCtx.fillStyle = STAR_COLORS[i % STAR_COLORS.length];
				backCtx.fillRect(x, y, size, size);
			}
			backCtx.globalAlpha = 0.5;
			backCtx.strokeStyle = '#bcdcff';
			backCtx.lineWidth = 0.7;
			for (let i = 0; i < 9; i++) {
				const x = stars() * width;
				const y = stars() * height;
				backCtx.beginPath();
				backCtx.moveTo(x - 4, y);
				backCtx.lineTo(x + 4, y);
				backCtx.moveTo(x, y - 4);
				backCtx.lineTo(x, y + 4);
				backCtx.stroke();
			}
			backCtx.globalAlpha = 1;
		}

		if (view.cameraMode !== 'fixed') return;
		backCtx.setTransform(
			dpr * view.scale, 0, 0, dpr * view.scale,
			dpr * view.offX, dpr * view.offY
		);
		/* the play area is darker than the starfield, the planet field darker
		 * again, and both edges are drawn so a flight that leaves the framed
		 * canvas still reads as inside the area; on a periodic torus the world
		 * has no outer pad box */
		const box = sim.periodic ? fieldBox() : areaBox();
		const areaX = box.x;
		const areaY = box.y;
		const areaR = areaX + box.w;
		const areaB = areaY + box.h;
		if (!sim.periodic) {
			backCtx.fillStyle = 'rgba(7, 16, 30, 0.22)';
			backCtx.fillRect(areaX, areaY, box.w, box.h);
		}
		backCtx.fillStyle = sim.periodic ? 'rgba(7, 16, 30, 0.34)' : 'rgba(7, 16, 30, 0.20)';
		backCtx.fillRect(0, 0, sim.worldW, sim.worldH);
		backCtx.strokeStyle = 'rgba(96, 150, 200, 0.045)';
		backCtx.lineWidth = 1;
		backCtx.beginPath();
		for (let x = Math.ceil(areaX / 200) * 200; x < areaR; x += 200) {
			backCtx.moveTo(x, areaY);
			backCtx.lineTo(x, areaB);
		}
		for (let y = Math.ceil(areaY / 200) * 200; y < areaB; y += 200) {
			backCtx.moveTo(areaX, y);
			backCtx.lineTo(areaR, y);
		}
		backCtx.stroke();
		if (!sim.periodic) {
			backCtx.strokeStyle = 'rgba(103, 224, 255, 0.06)';
			backCtx.strokeRect(areaX, areaY, box.w, box.h);
		}
		backCtx.strokeStyle = 'rgba(103, 224, 255, 0.12)';
		backCtx.strokeRect(0, 0, sim.worldW, sim.worldH);
	}

	function resize() {
		const width = view.stageW;
		const height = view.stageH;
		const dpr = Math.min(2, window.devicePixelRatio || 1);
		canvas.width = Math.round(width * dpr);
		canvas.height = Math.round(height * dpr);
		canvas.style.left = view.stageX + 'px';
		canvas.style.top = view.stageY + 'px';
		canvas.style.width = width + 'px';
		canvas.style.height = height + 'px';
		view.dpr = dpr;
		/* classic: keep the chosen frame above the control bar (and below the
		 * view bar) without wasting height; a docked stage already excludes
		 * both bars, so it only keeps a small breathing inset */
		const inset = view.stageDocked ? 8 : VIEW_INSET;
		const foot = view.stageDocked ? inset
			: Math.min(VIEW_FOOT_MAX, Math.max(VIEW_FOOT_MIN, height * 0.08));
		const availW = Math.max(1, width - inset * 2);
		const availH = Math.max(1, height - inset - foot);
		const box = view.cameraMode === 'fixed' && view.frame === FRAME_FULL && !sim.periodic
			? areaBox() : fieldBox();
		view.usableW = availW;
		view.usableH = availH;
		view.centerX = inset + availW * 0.5;
		view.centerY = inset + availH * 0.5;
		view.baseScale = Math.min(availW / box.w, availH / box.h);
		view.scale = view.baseScale * (view.cameraMode === 'fixed' ? 1 : view.zoom);
		if (view.cameraMode === 'fixed') {
			view.offX = inset + (availW - box.w * view.scale) / 2 - box.x * view.scale;
			view.offY = inset + (availH - box.h * view.scale) / 2 - box.y * view.scale;
			view.cameraX = (view.centerX - view.offX) / view.scale;
			view.cameraY = (view.centerY - view.offY) / view.scale;
		} else {
			if (!cameraReady) {
				view.cameraX = view.cameraMode === 'endless' ? 0 : sim.worldW * 0.5;
				view.cameraY = view.cameraMode === 'endless' ? 0 : sim.worldH * 0.5;
				cameraReady = true;
			}
			projectCamera();
		}
		updateWorldBounds();
		paintBackdrop(width, height);
		hudAt = -Infinity;
		stillDirty = true;
	}

	/* the zoom switch: `main` frames the planet field, `full` frames the whole
	 * flight area so a ship outside the canvas is still on screen */
	function setFrame(next) {
		if (view.cameraMode !== 'fixed') return false;
		if (FRAMES.indexOf(next) < 0) return false;
		if (view.frame === next) return false;
		view.frame = next;
		resize();
		return true;
	}

	function updatePortPositions() {
		const periodic = sim.periodic;
		for (let p = 0; p < sim.portCount; p++) {
			const x = sim.portX(p, sim.t);
			const y = sim.portY(p, sim.t);
			portPX[p] = periodic ? wrapX(x) : x;
			portPY[p] = periodic ? wrapY(y) : y;
		}
	}

	function updateShipPositions() {
		const periodic = sim.periodic;
		const visual = visualActive();
		/* paced (the career's game clock): every slot keeps a decorative
		 * shuttle on the visual clock, and its marker is the ship — the
		 * economic pose only shows while a hop is still building */
		const paced = visual && TradeVisuals.paced();
		const clock = paced ? gameClockSeconds() : sim.t;
		for (let ship = 0; ship < sim.shipCount; ship++) {
			if (paced && shipInPlay(ship)) TradeVisuals.observe(sim, ship, clock);
			if (paced && shipInPlay(ship) && TradeVisuals.move(ship, clock, tripOut)) {
				shipPX[ship] = periodic ? wrapX(tripOut.x) : tripOut.x;
				shipPY[ship] = periodic ? wrapY(tripOut.y) : tripOut.y;
				shipAngle[ship] = tripOut.angle;
				continue;
			}
			if (sim.shipState[ship] === 0) {
				const port = sim.shipDock[ship];
				const angle = sim.shipDockAngle[ship];
				const x = portPX[port] + Math.cos(angle) * DOCK_OFFSET;
				const y = portPY[port] + Math.sin(angle) * DOCK_OFFSET;
				shipPX[ship] = periodic ? wrapX(x) : x;
				shipPY[ship] = periodic ? wrapY(y) : y;
				shipAngle[ship] = angle + Math.PI * 0.5;
				continue;
			}
			/* 0.8.9: bent/flock markers follow the cached three-stage trip;
			 * a trip that is still building falls back to the straight line */
			const trip = visual && !paced && shipInPlay(ship);
			if (trip) TradeVisuals.observe(sim, ship);
			if (trip && TradeVisuals.move(ship, sim.t, tripOut)) {
				shipPX[ship] = periodic ? wrapX(tripOut.x) : tripOut.x;
				shipPY[ship] = periodic ? wrapY(tripOut.y) : tripOut.y;
				shipAngle[ship] = tripOut.angle;
				continue;
			}
			const span = sim.shipArrive[ship] - sim.shipDepart[ship];
			let f = span > 0 ? (sim.t - sim.shipDepart[ship]) / span : 1;
			if (f < 0) f = 0;
			else if (f > 1) f = 1;
			const x = sim.shipStartX[ship] +
				(sim.shipAimX[ship] - sim.shipStartX[ship]) * f;
			const y = sim.shipStartY[ship] +
				(sim.shipAimY[ship] - sim.shipStartY[ship]) * f;
			shipPX[ship] = periodic ? wrapX(x) : x;
			shipPY[ship] = periodic ? wrapY(y) : y;
			shipAngle[ship] = Math.atan2(
				sim.shipAimY[ship] - sim.shipStartY[ship],
				sim.shipAimX[ship] - sim.shipStartX[ship]
			);
		}
	}

	function updateHover() {
		if (pointerX < 0 || pointerY < 0) {
			hoverPort = -1;
			return;
		}
		const wx = (pointerX - view.offX) / view.scale;
		const wy = (pointerY - view.offY) / view.scale;
		const reach = HOVER_PX / view.scale;
		let best = reach * reach;
		let hit = -1;
		for (let p = 0; p < sim.portCount; p++) {
			if (!planetInPlay(sim.portPlanet[p])) continue;
			const dx = sim.periodic ? minDx(portPX[p] - wx) : portPX[p] - wx;
			const dy = sim.periodic ? minDy(portPY[p] - wy) : portPY[p] - wy;
			const dist = dx * dx + dy * dy;
			if (dist < best) {
				best = dist;
				hit = p;
			}
		}
		if (hit !== hoverPort) {
			hoverPort = hit;
			updateHoverInfo();
		}
	}

	/* ── moons ── moon systems, tracks, stepping and drawing */

	function addMoon(planet, kind, tone, a, e, phase, size, alpha, dir) {
		if (moonCount >= MOON_CAP) return;
		const slot = moonCount;
		moonPlanet[slot] = planet;
		moonKind[slot] = kind;
		moonTone[slot] = tone;
		moonA[slot] = a;
		moonE[slot] = e;
		moonMinor[slot] = Math.sqrt(1 - e * e);
		moonMean[slot] = phase;
		moonOmega[slot] = dir * MOON_GRAV_K / (a * Math.sqrt(a));
		moonSize[slot] = size;
		moonAlpha[slot] = alpha;
		moonCount = slot + 1;
	}

	function addTrack(planet, a, e) {
		if (trackCount >= TRACK_CAP) return;
		const slot = trackCount;
		trackPlanet[slot] = planet;
		trackA[slot] = a;
		trackE[slot] = e;
		trackMinor[slot] = Math.sqrt(1 - e * e);
		trackCount = slot + 1;
	}

	/*
	 * Coplanar moons and ring/asteroid belts per planet (visual only).
	 * All bodies in a system share the port ellipse's plane (major-axis node,
	 * inclination b/a, prograde spin and apocenter axis) and obey Kepler motion.
	 */
	function initMoonSystems() {
		const rand = seedRandom(sim.seed ^ 0x51a7);
		moonCount = 0;
		trackCount = 0;
		for (let p = 0; p < sim.world.planetCount; p++) {
			const rx = sim.orbitRX[p];
			const ry = sim.orbitRY[p];
			const major = rx >= ry ? rx : ry;
			const minor = rx >= ry ? ry : rx;
			const node = rx >= ry ? sim.orbitTilt[p] : sim.orbitTilt[p] + Math.PI * 0.5;
			const cosI = minor / major;
			const sinI = Math.sqrt(Math.max(0, 1 - cosI * cosI));
			const cn = Math.cos(node);
			const sn = Math.sin(node);
			sysCosI[p] = cosI;
			sysSinI[p] = sinI;
			sysMajorAngle[p] = node;
			sysPXX[p] = cn;
			sysPXY[p] = sn;
			sysQXX[p] = -cosI * sn;
			sysQXY[p] = cosI * cn;

			const dir = sim.orbitOmega[p] < 0 ? -1 : 1;
			const type = sim.planetType[p];
			const r = sim.planetR[p];
			const ecc = 0.06 + rand() * 0.08;

			if (type === OrbitWorld.TYPE_GAS || type === OrbitWorld.TYPE_ICE) {
				const tone = type === OrbitWorld.TYPE_GAS ? 1 : 2;
				const innerCount = type === OrbitWorld.TYPE_GAS ? 24 : 16;
				const outerCount = type === OrbitWorld.TYPE_GAS ? 18 : 12;
				for (let k = 0; k < innerCount; k++) {
					const a = r * (1.45 + 0.55 * (k + rand()) / innerCount);
					addMoon(p, 1, tone, a, 0.03, rand() * TAU,
						0.8 + rand() * 0.55, 0.30 + rand() * 0.34, dir);
				}
				for (let k = 0; k < outerCount; k++) {
					const a = r * (2.18 + 0.58 * (k + rand()) / outerCount);
					addMoon(p, 1, tone, a, 0.03, rand() * TAU,
						0.75 + rand() * 0.5, 0.22 + rand() * 0.28, dir);
				}
				const moons = type === OrbitWorld.TYPE_GAS ? 4 : 3;
				for (let m = 0; m < moons; m++) {
					const frac = 0.31 + m * 0.165 + rand() * 0.04;
					const a = Math.max(r * 3.3 + m * 6, major * frac);
					if (a > major * 0.9) break;
					addMoon(p, 0, m === moons - 1 ? 1 : 0, a, ecc, rand() * TAU,
						1.25 + rand() * 0.85, 0.72 + rand() * 0.22, dir);
					addTrack(p, a, ecc);
				}
				continue;
			}

			if (type === OrbitWorld.TYPE_TERRAN) {
				const a1 = Math.max(r * 2.8, major * (0.44 + rand() * 0.14));
				addMoon(p, 0, 0, a1, ecc, rand() * TAU, 1.7 + rand() * 0.4, 0.88, dir);
				addTrack(p, a1, ecc);
				if (rand() < 0.45) {
					const a2 = Math.min(major * 0.84, a1 * 1.48);
					addMoon(p, 0, 3, a2, ecc, rand() * TAU, 1.05, 0.62, dir);
					addTrack(p, a2, ecc);
				}
				continue;
			}

			const ringed = rand() < 0.22;
			if (ringed) {
				for (let k = 0; k < 16; k++) {
					const a = r * (1.55 + 0.6 * (k + rand()) / 16);
					addMoon(p, 1, 3, a, 0.04, rand() * TAU,
						0.75 + rand() * 0.4, 0.22 + rand() * 0.24, dir);
				}
			} else if (rand() < 0.35) {
				/* outer asteroid / moonlet rubble belt within the system */
				for (let k = 0; k < 16; k++) {
					const a = major * (0.54 + 0.14 * (k + rand()) / 16);
					addMoon(p, 1, 3, a, ecc, rand() * TAU,
						0.75 + rand() * 0.45, 0.20 + rand() * 0.22, dir);
				}
			}
			const moons = rand() < 0.2 ? 0 : rand() < 0.62 ? 1 : 2;
			for (let m = 0; m < moons; m++) {
				const a = Math.max(r * (2.4 + m * 1.4), major * (0.30 + m * 0.24 + rand() * 0.08));
				if (a > major * 0.88) break;
				addMoon(p, 0, m === 0 ? 0 : 3, a, ecc, rand() * TAU,
					1.1 + rand() * 0.6, 0.68 + rand() * 0.2, dir);
				addTrack(p, a, ecc);
			}
		}
		stepMoons(0);
	}

	function stepMoons(dt) {
		for (let p = 0; p < OrbitSim.PLANETS; p++) {
			const g = planetG[p];
			planetRootG[p] = Math.sqrt(g < 0 ? -g : g);
		}
		for (let i = 0; i < moonCount; i++) {
			const p = moonPlanet[i];
			let M = moonMean[i] + moonOmega[i] * planetRootG[p] * dt;
			if (M >= TAU || M <= -TAU) M = M % TAU;
			moonMean[i] = M;
			const e = moonE[i];
			let E = M + e * Math.sin(M);
			E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
			const a = moonA[i];
			const xo = a * (Math.cos(E) - e);
			const yo = a * moonMinor[i] * Math.sin(E);
			moonWX[i] = sim.planetX[p] + xo * sysPXX[p] + yo * sysQXX[p];
			moonWY[i] = sim.planetY[p] + xo * sysPXY[p] + yo * sysQXY[p];
			moonWZ[i] = sysSinI[p] * yo;
		}
	}

	function forOrbitWrap(x, y, rx, ry, fn) {
		if (!sim.periodic) {
			fn(x, y);
			return;
		}
		const W = sim.worldW;
		const H = sim.worldH;
		if (view.cameraMode === 'fft') {
			x = wrapX(x);
			y = wrapY(y);
			const firstX = Math.ceil((view.worldLeft - rx - x) / W);
			const lastX = Math.floor((view.worldRight + rx - x) / W);
			const firstY = Math.ceil((view.worldTop - ry - y) / H);
			const lastY = Math.floor((view.worldBottom + ry - y) / H);
			for (let iy = firstY; iy <= lastY; iy++) {
				for (let ix = firstX; ix <= lastX; ix++) fn(x + ix * W, y + iy * H);
			}
			return;
		}
		fn(x, y);
		const sx = x - rx < 0 ? W : x + rx > W ? -W : 0;
		const sy = y - ry < 0 ? H : y + ry > H ? -H : 0;
		if (sx !== 0) fn(x + sx, y);
		if (sy !== 0) fn(x, y + sy);
		if (sx !== 0 && sy !== 0) fn(x + sx, y + sy);
	}

	function traceOrbitSegment(x0, y0, x1, y1) {
		if (!sim.periodic) {
			ctx.moveTo(x0, y0);
			ctx.lineTo(x1, y1);
			return;
		}
		if (view.cameraMode === 'fft') {
			const W = sim.worldW;
			const H = sim.worldH;
			const wx0 = wrapX(x0);
			const wy0 = wrapY(y0);
			const dx = minDx(wrapX(x1) - wx0);
			const dy = minDy(wrapY(y1) - wy0);
			const sx = nearestImage(wx0, view.cameraX, W);
			const sy = nearestImage(wy0, view.cameraY, H);
			const ex = sx + dx;
			const ey = sy + dy;
			const left = Math.min(sx, ex);
			const right = Math.max(sx, ex);
			const top = Math.min(sy, ey);
			const bottom = Math.max(sy, ey);
			const firstX = Math.ceil((view.worldLeft - right) / W);
			const lastX = Math.floor((view.worldRight - left) / W);
			const firstY = Math.ceil((view.worldTop - bottom) / H);
			const lastY = Math.floor((view.worldBottom - top) / H);
			for (let iy = firstY; iy <= lastY; iy++) {
				for (let ix = firstX; ix <= lastX; ix++) {
					const ox = ix * W;
					const oy = iy * H;
					ctx.moveTo(sx + ox, sy + oy);
					ctx.lineTo(ex + ox, ey + oy);
				}
			}
			return;
		}
		const wx0 = wrapX(x0);
		const wy0 = wrapY(y0);
		const wx1 = wrapX(x1);
		const wy1 = wrapY(y1);
		const dx = minDx(wx1 - wx0);
		const dy = minDy(wy1 - wy0);
		ctx.moveTo(wx0, wy0);
		ctx.lineTo(wx0 + dx, wy0 + dy);
		if (wx0 + dx !== wx1 || wy0 + dy !== wy1) {
			ctx.moveTo(wx1 - dx, wy1 - dy);
			ctx.lineTo(wx1, wy1);
		}
	}

	function drawMoonTracks() {
		ctx.strokeStyle = '#6f93b5';
		ctx.globalAlpha = 0.09;
		ctx.lineWidth = 0.7;
		ctx.setLineDash(NO_DASH);
		ctx.beginPath();
		for (let i = 0; i < trackCount; i++) {
			const p = trackPlanet[i];
			if (!planetInPlay(p) || isStarBody(p)) continue;
			const a = trackA[i];
			const focus = a * trackE[i];
			forOrbitWrap(sim.planetX[p], sim.planetY[p], a + focus, a + focus, (px, py) => {
				ctx.moveTo(px + (a - focus) * sysPXX[p], py + (a - focus) * sysPXY[p]);
				ctx.ellipse(
					px - focus * sysPXX[p], py - focus * sysPXY[p],
					a, a * trackMinor[i] * sysCosI[p],
					sysMajorAngle[p], 0, TAU
				);
			});
		}
		ctx.stroke();
		ctx.globalAlpha = 1;
	}

	function drawMoons(front) {
		const periodic = sim.periodic;
		for (let i = 0; i < moonCount; i++) {
			if (!planetInPlay(moonPlanet[i]) || isStarBody(moonPlanet[i])) continue;
			if ((moonWZ[i] >= 0) !== front) continue;
			const x = periodic ? wrapX(moonWX[i]) : moonWX[i];
			const y = periodic ? wrapY(moonWY[i]) : moonWY[i];
			const size = moonSize[i];
			ctx.fillStyle = MOON_COLORS[moonTone[i]];
			ctx.globalAlpha = moonAlpha[i];
			forOrbitWrap(x, y, size, size, (mx, my) => {
				if (moonKind[i] === 1) {
					ctx.fillRect(mx - size * 0.5, my - size * 0.5, size, size);
					return;
				}
				ctx.beginPath();
				ctx.arc(mx, my, size, 0, TAU);
				ctx.fill();
			});
		}
		ctx.globalAlpha = 1;
	}

	/* ── world drawing ── orbits, links, planets, builders, routes, stations, ships, hover cards */

	function orbitTrailAt(px, py, planet, colour) {
		/* fading arc behind the station shows which way the ellipse turns */
		const omega = sim.orbitOmega[planet];
		const phase = sim.orbitPhase[planet] + omega * sim.t;
		const behind = omega < 0;
		ctx.strokeStyle = colour;
		ctx.setLineDash(NO_DASH);
		for (let k = 0; k < 4; k++) {
			const near = phase - (behind ? -1 : 1) * 0.16 * k;
			const far = phase - (behind ? -1 : 1) * 0.16 * (k + 1);
			ctx.beginPath();
			ctx.ellipse(
				px, py,
				sim.orbitRX[planet], sim.orbitRY[planet],
				sim.orbitTilt[planet], near, far, behind
			);
			ctx.globalAlpha = 0.3 * (1 - k * 0.22);
			ctx.lineWidth = 1.4 - k * 0.25;
			ctx.stroke();
		}
	}

	function drawOrbits(trails) {
		ctx.lineWidth = 1;
		for (let planet = 0; planet < OrbitSim.PLANETS; planet++) {
			if (!planetInPlay(planet) || isStarBody(planet)) continue;
			const port = sim.planetPort[planet];
			const active = port !== NO_PORT;
			const colour = active ? GOOD_COLORS[sim.portSpec[port]] : '#3a5573';
			const rx = sim.orbitRX[planet];
			const ry = sim.orbitRY[planet];
			const reach = rx >= ry ? rx : ry;
			forOrbitWrap(sim.planetX[planet], sim.planetY[planet], reach, reach, (px, py) => {
				ctx.beginPath();
				ctx.ellipse(px, py, rx, ry, sim.orbitTilt[planet], 0, TAU);
				ctx.strokeStyle = colour;
				ctx.globalAlpha = 0.17;
				ctx.setLineDash(active ? NO_DASH : IDLE_DASH);
				ctx.stroke();
				if (active && trails) orbitTrailAt(px, py, planet, colour);
			});
		}
		ctx.globalAlpha = 1;
		ctx.setLineDash(NO_DASH);
	}

	function drawLinks() {
		ctx.beginPath();
		for (let p = 0; p < sim.portCount; p++) {
			if (!planetInPlay(sim.portPlanet[p])) continue;
			const base = p * OrbitSim.MAX_LINKS;
			const count = sim.partnerCount[p];
			for (let k = 0; k < count; k++) {
				const q = sim.partners[base + k];
				if (q === NO_PORT || q <= p || !planetInPlay(sim.portPlanet[q])) continue;
				traceOrbitSegment(portPX[p], portPY[p], portPX[q], portPY[q]);
			}
		}
		ctx.strokeStyle = 'rgba(126, 180, 230, 0.11)';
		ctx.lineWidth = 0.8;
		ctx.globalAlpha = 1;
		ctx.stroke();
	}

	function drawPlanets() {
		for (let planet = 0; planet < OrbitSim.PLANETS; planet++) {
			if (!planetInPlay(planet)) continue;
			const port = sim.planetPort[planet];
			const state = sim.planetState[planet];
			const r = sim.planetR[planet];
			if (isStarBody(planet)) {
				const corona = r * 3.4 + 10;
				forOrbitWrap(sim.planetX[planet], sim.planetY[planet], corona, corona, (x, y) => {
					ctx.globalAlpha = 0.78 + framePulse * 0.18;
					ctx.drawImage(starGlow, x - corona, y - corona, corona * 2, corona * 2);
					ctx.beginPath();
					ctx.arc(x, y, r, 0, TAU);
					ctx.fillStyle = '#fff5d6';
					ctx.globalAlpha = 1;
					ctx.fill();
					ctx.strokeStyle = '#ffcf6e';
					ctx.lineWidth = 1.8;
					ctx.setLineDash(NO_DASH);
					ctx.stroke();
					ctx.beginPath();
					ctx.arc(x, y, r + 4.5, 0, TAU);
					ctx.strokeStyle = 'rgba(255, 186, 92, 0.42)';
					ctx.lineWidth = 2.2;
					ctx.stroke();
				});
				continue;
			}
		const ar = atmosR ? atmosR[planet] : 0;
		const airX = ar > r + 2 ? ar : 0;
		/* a colour for the wrap padding: the painted disc reaches `airX` */
		forOrbitWrap(sim.planetX[planet], sim.planetY[planet], Math.max(r + 5, airX), Math.max(r + 5, airX), (x, y) => {
			/* the gas disc (0.8.21 §5, painted 0.8.23): `planetInPlay` already
			 * keeps fog-hidden worlds out, so unrevealed gas never paints.
			 *
			 * The fill is the sim's own density ramp (`1 − r/atmosR`), so what a
			 * dive crosses is what the player sees: dense and bright at the
			 * core, dissolving at the rim. The rim ring marks the exact edge
			 * the law uses, and the fuel-gas discs (the ones a scoop fills in)
			 * carry a paler, greener air and a double rim, so "brake here" and
			 * "fill here" are two different colours on the map. */
			if (airX > 0) {
				const fuel = gasR === null || gasR[planet] > 0;
				ctx.globalAlpha = 1;
				ctx.drawImage(airSprite(fuel), x - airX, y - airX, airX * 2, airX * 2);
				ctx.beginPath();
				ctx.arc(x, y, airX, 0, TAU);
				ctx.strokeStyle = fuel ? 'rgba(150, 226, 214, 0.34)' : 'rgba(96, 158, 214, 0.22)';
				ctx.lineWidth = 1;
				ctx.setLineDash(NO_DASH);
				ctx.stroke();
				if (fuel) {
					/* the scoop ring: a second, tighter circle reads as "the
					 * tank fills in here" without any text on the map */
					ctx.beginPath();
					ctx.arc(x, y, airX * 0.62, 0, TAU);
					ctx.strokeStyle = 'rgba(150, 226, 214, 0.13)';
					ctx.lineWidth = 1;
					ctx.stroke();
				}
			}
			ctx.beginPath();
			ctx.arc(x, y, r, 0, TAU);
				if (state === 1) {
					const colour = GOOD_COLORS[sim.portSpec[port]];
					ctx.fillStyle = '#101d31';
					ctx.fill();
					ctx.strokeStyle = colour;
					ctx.globalAlpha = 0.72;
					ctx.lineWidth = 1.4;
					ctx.setLineDash(NO_DASH);
					ctx.stroke();
					ctx.beginPath();
					ctx.arc(x, y, r + 4, 0, TAU);
					ctx.globalAlpha = 0.12;
					ctx.lineWidth = 2.4;
					ctx.stroke();
					return;
				}
				ctx.fillStyle = state === 2 ? '#131b16' : '#08111d';
				ctx.fill();
				ctx.strokeStyle = state === 2 ? COLONY_COLOR : 'rgba(78, 108, 138, 0.7)';
				ctx.globalAlpha = 0.75;
				ctx.lineWidth = 1;
				ctx.setLineDash(state === 2 ? [2, 3] : NO_DASH);
				ctx.stroke();
			});
		}
		ctx.globalAlpha = 1;
		ctx.setLineDash(NO_DASH);
	}

	function drawBuilders() {
		ctx.lineWidth = 1;
		for (let p = 0; p < sim.portCount; p++) {
			if (sim.builderActive[p] === 0) continue;
			if (!portInPlay(p)) continue;
			if (!planetInPlay(sim.builderTarget[p])) continue;
			const span = sim.builderArrive[p] - sim.builderDepart[p];
			let f = span > 0 ? (sim.t - sim.builderDepart[p]) / span : 1;
			if (f < 0) f = 0;
			else if (f > 1) f = 1;
			const rawX = sim.builderStartX[p] + (sim.builderEndX[p] - sim.builderStartX[p]) * f;
			const rawY = sim.builderStartY[p] + (sim.builderEndY[p] - sim.builderStartY[p]) * f;
			const x = sim.periodic ? wrapX(rawX) : rawX;
			const y = sim.periodic ? wrapY(rawY) : rawY;
			const endX = sim.periodic ? wrapX(sim.builderEndX[p]) : sim.builderEndX[p];
			const endY = sim.periodic ? wrapY(sim.builderEndY[p]) : sim.builderEndY[p];
			if (showRoutes) {
				ctx.beginPath();
				traceOrbitSegment(sim.builderStartX[p], sim.builderStartY[p],
					sim.builderEndX[p], sim.builderEndY[p]);
				ctx.strokeStyle = COLONY_COLOR;
				ctx.globalAlpha = 0.2;
				ctx.setLineDash([2, 6]);
				ctx.stroke();
			}
			forOrbitWrap(x, y, 18, 18, (sx, sy) => {
				ctx.globalAlpha = 0.5;
				ctx.drawImage(colonyGlow, sx - 18, sy - 18, 36, 36);
				ctx.beginPath();
				ctx.moveTo(sx, sy - 6);
				ctx.lineTo(sx + 4.4, sy);
				ctx.lineTo(sx, sy + 6);
				ctx.lineTo(sx - 4.4, sy);
				ctx.closePath();
				ctx.fillStyle = COLONY_COLOR;
				ctx.globalAlpha = 0.95;
				ctx.fill();
			});
			forOrbitWrap(endX, endY, 18, 18, (ex, ey) => {
				ctx.beginPath();
				ctx.arc(ex, ey, 12 + framePulse * 6, 0, TAU);
				ctx.strokeStyle = COLONY_COLOR;
				ctx.globalAlpha = 0.4;
				ctx.setLineDash(NO_DASH);
				ctx.stroke();
			});
		}
		ctx.globalAlpha = 1;
		ctx.setLineDash(NO_DASH);
	}

	function drawRoutes() {
		const visual = visualActive();
		const paced = visual && TradeVisuals.paced();
		for (let ship = 0; ship < sim.shipCount; ship++) {
			if (!paced && sim.shipState[ship] === 0) continue;
			if (!shipInPlay(ship)) continue;
			const path = visual ? TradeVisuals.route(ship) : null;
			/* a docked slot with no hop of its own has no line to draw */
			if (!path && sim.shipState[ship] === 0) continue;
			const good = sim.shipGood[ship];
			const colour = good === NO_GOOD ? '#8aa6bd' : GOOD_COLORS[good];
			const aimX = sim.periodic ? wrapX(sim.shipAimX[ship]) : sim.shipAimX[ship];
			const aimY = sim.periodic ? wrapY(sim.shipAimY[ship]) : sim.shipAimY[ship];
			ctx.beginPath();
			if (path) {
				/* unwrapped polyline: one min-image segment per edge, with the
				 * seam copies traceOrbitSegment already draws */
				for (let i = 0; i + 1 < path.count; i++) {
					traceOrbitSegment(path.pts[i * 2], path.pts[i * 2 + 1],
						path.pts[i * 2 + 2], path.pts[i * 2 + 3]);
				}
			} else {
				traceOrbitSegment(sim.shipStartX[ship], sim.shipStartY[ship],
					sim.shipAimX[ship], sim.shipAimY[ship]);
			}
			ctx.strokeStyle = colour;
			ctx.globalAlpha = 0.2;
			ctx.lineWidth = 0.9;
			ctx.setLineDash([4, 5]);
			ctx.stroke();
			forOrbitWrap(aimX, aimY, 3.6, 3.6, (x, y) => {
				ctx.beginPath();
				ctx.arc(x, y, 3.6, 0, TAU);
				ctx.globalAlpha = 0.62;
				ctx.setLineDash(NO_DASH);
				ctx.stroke();
			});
		}
		ctx.globalAlpha = 1;
		ctx.setLineDash(NO_DASH);
	}

	/* decorative flock explorers (0.8.9 §3): small background ships that fade
	 * and recycle; they never carry cargo */
	function drawExplorers() {
		const list = TradeVisuals.agents();
		if (!list) return;
		for (let i = 0; i < list.count; i++) {
			if (!list.state[i]) continue;
			const x = sim.periodic ? wrapX(list.x[i]) : list.x[i];
			const y = sim.periodic ? wrapY(list.y[i]) : list.y[i];
			const angle = list.angle[i];
			const alpha = (list.state[i] === 1 ? 1 : list.alpha[i]) * 0.6;
			const size = 2.6;
			forOrbitWrap(x, y, 8, 8, (sx, sy) => {
				ctx.beginPath();
				ctx.moveTo(sx - Math.cos(angle) * 7, sy - Math.sin(angle) * 7);
				ctx.lineTo(sx - Math.cos(angle) * 2, sy - Math.sin(angle) * 2);
				ctx.strokeStyle = '#9fb6cc';
				ctx.globalAlpha = alpha * 0.5;
				ctx.lineWidth = 1;
				ctx.stroke();
				ctx.beginPath();
				ctx.moveTo(sx + Math.cos(angle) * size, sy + Math.sin(angle) * size);
				ctx.lineTo(sx + Math.cos(angle + 2.6) * size * 0.8,
					sy + Math.sin(angle + 2.6) * size * 0.8);
				ctx.lineTo(sx + Math.cos(angle - 2.6) * size * 0.8,
					sy + Math.sin(angle - 2.6) * size * 0.8);
				ctx.closePath();
				ctx.fillStyle = '#9fb6cc';
				ctx.globalAlpha = alpha;
				ctx.fill();
			});
		}
		ctx.globalAlpha = 1;
	}

	/* one smooth highlight ~1 s after a flock route is discovered (§3) */
	function drawFlashes() {
		const n = TradeVisuals.flashCount();
		if (!n) return;
		ctx.setLineDash(NO_DASH);
		ctx.lineWidth = 2.2;
		for (let i = 0; i < n; i++) {
			const alpha = TradeVisuals.flashAlpha(i);
			if (alpha <= 0) continue;
			const path = TradeVisuals.flashPath(i);
			if (!path) continue;
			ctx.beginPath();
			for (let k = 0; k + 1 < path.count; k++) {
				traceOrbitSegment(path.pts[k * 2], path.pts[k * 2 + 1],
					path.pts[k * 2 + 2], path.pts[k * 2 + 3]);
			}
			ctx.strokeStyle = COLONY_COLOR;
			ctx.globalAlpha = alpha;
			ctx.stroke();
		}
		ctx.globalAlpha = 1;
	}

	function drawStations() {
		for (let p = 0; p < sim.portCount; p++) {
			const spec = sim.portSpec[p];
			const colour = GOOD_COLORS[spec];
			const planet = sim.portPlanet[p];
			if (!planetInPlay(planet)) continue;
			const x = portPX[p];
			const y = portPY[p];
			forOrbitWrap(x, y, 24, 24, (sx, sy) => {
				ctx.beginPath();
				traceOrbitSegment(sim.planetX[planet], sim.planetY[planet], sx, sy);
				ctx.strokeStyle = colour;
				ctx.globalAlpha = 0.22;
				ctx.lineWidth = 0.8;
				ctx.setLineDash(NO_DASH);
				ctx.stroke();
				ctx.globalAlpha = 0.62;
				ctx.drawImage(glows[spec], sx - 24, sy - 24, 48, 48);
				ctx.beginPath();
				ctx.moveTo(sx, sy - STATION_R);
				ctx.lineTo(sx + STATION_R, sy);
				ctx.lineTo(sx, sy + STATION_R);
				ctx.lineTo(sx - STATION_R, sy);
				ctx.closePath();
				ctx.fillStyle = '#06101b';
				ctx.globalAlpha = 1;
				ctx.fill();
				ctx.strokeStyle = colour;
				ctx.lineWidth = 1.6;
				ctx.stroke();
				ctx.beginPath();
				ctx.arc(sx, sy, 1.7, 0, TAU);
				ctx.fillStyle = colour;
				ctx.fill();
			});
		}

		for (let p = 0; p < sim.portCount; p++) {
			if (!planetInPlay(sim.portPlanet[p])) continue;
			const grown = sim.portProgress[p] / EXPAND_COST;
			const progress = grown > 1 ? 1 : grown;
			const ready = progress >= 1;
			if (progress <= 0.002) continue;
			/* a full ring only pulses while there is still somewhere to expand */
			let alpha = 0.62;
			if (ready) alpha = 0.35;
			if (ready && sim.planetEmpty > 0) alpha = 0.4 + framePulse * 0.55;
			forOrbitWrap(portPX[p], portPY[p], PROGRESS_R, PROGRESS_R, (x, y) => {
				ctx.beginPath();
				ctx.arc(x, y, PROGRESS_R,
					-Math.PI * 0.5, -Math.PI * 0.5 + TAU * progress);
				ctx.strokeStyle = COLONY_COLOR;
				ctx.globalAlpha = alpha;
				ctx.lineWidth = ready ? 2.4 : 1.6;
				ctx.stroke();
			});
		}
		ctx.globalAlpha = 1;
	}

	function drawShips() {
		for (let ship = 0; ship < sim.shipCount; ship++) {
			if (!shipInPlay(ship)) continue;
			const x = shipPX[ship];
			const y = shipPY[ship];
			const angle = shipAngle[ship];
			const sailing = sim.shipState[ship] === 1;
			const good = sim.shipGood[ship];
			const colour = good === NO_GOOD ? '#a8bfd3' : GOOD_COLORS[good];
			let size = sailing ? 4.2 : 3.4;
			if (sailing && good !== NO_GOOD) {
				size += 2.4 * Math.min(1, sim.shipAmount[ship] / OrbitSim.SHIP_CAPACITY);
			}
			forOrbitWrap(x, y, size + 13, size + 13, (sx, sy) => {
				if (sailing) {
					ctx.beginPath();
					ctx.moveTo(sx - Math.cos(angle) * 13, sy - Math.sin(angle) * 13);
					ctx.lineTo(sx - Math.cos(angle) * 3, sy - Math.sin(angle) * 3);
					ctx.strokeStyle = colour;
					ctx.globalAlpha = 0.3;
					ctx.lineWidth = 1.2;
					ctx.stroke();
				}
				ctx.beginPath();
				ctx.moveTo(sx + Math.cos(angle) * size, sy + Math.sin(angle) * size);
				ctx.lineTo(sx + Math.cos(angle + 2.6) * size * 0.8,
					sy + Math.sin(angle + 2.6) * size * 0.8);
				ctx.lineTo(sx + Math.cos(angle - 2.6) * size * 0.8,
					sy + Math.sin(angle - 2.6) * size * 0.8);
				ctx.closePath();
				ctx.fillStyle = colour;
				ctx.globalAlpha = 1;
				ctx.fill();
				ctx.strokeStyle = 'rgba(3, 8, 16, 0.85)';
				ctx.lineWidth = 0.7;
				ctx.stroke();
			});
		}
		ctx.globalAlpha = 1;
	}

	function drawHoverWorld() {
		if (hoverPort < 0 || !planetInPlay(sim.portPlanet[hoverPort])) return;
		const spec = sim.portSpec[hoverPort];
		const colour = GOOD_COLORS[spec];
		const x = view.cameraMode === 'fft'
			? nearestImage(portPX[hoverPort], view.cameraX, sim.worldW) : portPX[hoverPort];
		const y = view.cameraMode === 'fft'
			? nearestImage(portPY[hoverPort], view.cameraY, sim.worldH) : portPY[hoverPort];
		const base = hoverPort * OrbitSim.MAX_LINKS;
		const count = sim.partnerCount[hoverPort];

		forOrbitWrap(portPX[hoverPort], portPY[hoverPort],
			OrbitSim.EXPAND_RADIUS, OrbitSim.EXPAND_RADIUS, (sx, sy) => {
				ctx.beginPath();
				ctx.arc(sx, sy, OrbitSim.EXPAND_RADIUS, 0, TAU);
				ctx.strokeStyle = colour;
				ctx.globalAlpha = 0.17;
				ctx.lineWidth = 1;
				ctx.setLineDash([5, 10]);
				ctx.stroke();
			});

		ctx.beginPath();
		for (let k = 0; k < count; k++) {
			const q = sim.partners[base + k];
			if (q === NO_PORT) continue;
			traceOrbitSegment(x, y, portPX[q], portPY[q]);
		}
		ctx.strokeStyle = colour;
		ctx.globalAlpha = 0.48;
		ctx.lineWidth = 1.1;
		ctx.setLineDash(NO_DASH);
		ctx.stroke();

		for (let k = 0; k < count; k++) {
			const q = sim.partners[base + k];
			if (q === NO_PORT) continue;
			forOrbitWrap(portPX[q], portPY[q], 9, 9, (sx, sy) => {
				ctx.beginPath();
				ctx.arc(sx, sy, 9, 0, TAU);
				ctx.strokeStyle = colour;
				ctx.globalAlpha = 0.4;
				ctx.lineWidth = 1;
				ctx.stroke();
			});
		}

		const target = sim.scoreTarget(hoverPort);
		if (target !== NO_PORT) {
			ctx.beginPath();
			traceOrbitSegment(x, y, sim.planetX[target], sim.planetY[target]);
			ctx.strokeStyle = COLONY_COLOR;
			ctx.globalAlpha = 0.45;
			ctx.lineWidth = 1.1;
			ctx.setLineDash([3, 5]);
			ctx.stroke();
			forOrbitWrap(sim.planetX[target], sim.planetY[target], 20, 20, (tx, ty) => {
				ctx.beginPath();
				ctx.arc(tx, ty, 15 + framePulse * 5, 0, TAU);
				ctx.globalAlpha = 0.6;
				ctx.setLineDash(NO_DASH);
				ctx.stroke();
			});
		}

		forOrbitWrap(portPX[hoverPort], portPY[hoverPort], 16, 16, (sx, sy) => {
			ctx.beginPath();
			ctx.arc(sx, sy, 16, 0, TAU);
			ctx.strokeStyle = colour;
			ctx.globalAlpha = 0.55;
			ctx.lineWidth = 1.2;
			ctx.stroke();
		});
		ctx.globalAlpha = 1;
		ctx.setLineDash(NO_DASH);
	}

	function drawHoverCard() {
		if (hoverPort < 0 || pointerX < 0) return;
		const width = 224;
		const height = 76;
		let x = pointerX + 18;
		let y = pointerY + 18;
		if (x + width > window.innerWidth - 12) x = pointerX - width - 14;
		if (y + height > window.innerHeight - 12) y = pointerY - height - 14;
		roundedRect(x, y, width, height, 9);
		ctx.fillStyle = 'rgba(5, 13, 24, 0.94)';
		ctx.fill();
		ctx.strokeStyle = GOOD_COLORS[sim.portSpec[hoverPort]];
		ctx.globalAlpha = 0.4;
		ctx.lineWidth = 1;
		ctx.stroke();
		ctx.globalAlpha = 1;
		ctx.fillStyle = GOOD_COLORS[sim.portSpec[hoverPort]];
		roundedRect(x, y + 10, 2.5, height - 20, 1.5);
		ctx.fill();
		ctx.textAlign = 'left';
		ctx.textBaseline = 'alphabetic';
		ctx.font = '600 12px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
		ctx.fillText(hoverTitle, x + 12, y + 18);
		ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
		ctx.fillStyle = '#cfe0f0';
		ctx.fillText(hoverLine1, x + 12, y + 39);
		ctx.fillStyle = '#8fa8bf';
		ctx.fillText(hoverLine2, x + 12, y + 58);
	}

	let showBackdrop = true;

	/* ── paint & still frame ── beginPaint, paintStill, the stale test, draw */

	function drawCameraGrid() {
		const step = view.cameraMode === 'endless' ? 256 : 200;
		const startX = Math.floor(view.worldLeft / step) * step;
		const endX = Math.ceil(view.worldRight / step) * step;
		const startY = Math.floor(view.worldTop / step) * step;
		const endY = Math.ceil(view.worldBottom / step) * step;
		ctx.beginPath();
		for (let x = startX; x <= endX; x += step) {
			ctx.moveTo(x, view.worldTop);
			ctx.lineTo(x, view.worldBottom);
		}
		for (let y = startY; y <= endY; y += step) {
			ctx.moveTo(view.worldLeft, y);
			ctx.lineTo(view.worldRight, y);
		}
		ctx.strokeStyle = view.cameraMode === 'endless'
			? 'rgba(96, 150, 200, 0.035)' : 'rgba(96, 150, 200, 0.045)';
		ctx.lineWidth = 1 / view.scale;
		ctx.stroke();
	}

	/* clears to the sky (or the bare frame over the field view) and leaves
	 * the world transform applied inside a save() */
	function beginPaint() {
		paints += 1;
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		if (showBackdrop) ctx.drawImage(backdrop, 0, 0);
		ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
		ctx.save();
		ctx.translate(view.offX, view.offY);
		ctx.scale(view.scale, view.scale);
		if (view.cameraMode !== 'fixed') drawCameraGrid();
		else if (!showBackdrop) {
			if (!sim.periodic) {
				const area = areaBox();
				ctx.strokeStyle = 'rgba(103, 224, 255, 0.08)';
				ctx.lineWidth = 1;
				ctx.strokeRect(area.x, area.y, area.w, area.h);
			}
			ctx.strokeStyle = 'rgba(103, 224, 255, 0.16)';
			ctx.lineWidth = 1;
			ctx.strokeRect(0, 0, sim.worldW, sim.worldH);
		}
		if (sim.periodic && view.cameraMode !== 'fft' && typeof ctx.clip === 'function') {
			ctx.beginPath();
			ctx.rect(0, 0, sim.worldW, sim.worldH);
			ctx.clip();
		}
	}

	function paintStill() {
		beginPaint();
		if (showOrbits) drawOrbits(false);
		drawPlanets();
		ctx.restore();
		stillState.set(sim.planetState);
		stillPort.set(sim.planetPort);
		for (let p = 0; p < OrbitSim.PLANETS; p++) {
			const port = sim.planetPort[p];
			stillSpec[p] = port === NO_PORT ? 255 : sim.portSpec[port];
		}
		stillDirty = false;
	}

	/* a colony founded, lost, or shifting export spec recolours its planet and orbit */
	function stillStale() {
		if (stillDirty) return true;
		for (let p = 0; p < OrbitSim.PLANETS; p++) {
			const port = sim.planetPort[p];
			const spec = port === NO_PORT ? 255 : sim.portSpec[port];
			if (stillState[p] !== sim.planetState[p] || stillPort[p] !== port || stillSpec[p] !== spec) return true;
		}
		return false;
	}

	function draw(now) {
		if (!pulseFrozen) framePulse = 0.5 + 0.5 * Math.sin(now * 0.005);
		beginPaint();
		if (showOrbits) drawOrbits(true);
		if (showOrbits && showMoons) drawMoonTracks();
		if (showLinks) drawLinks();
		if (showMoons) drawMoons(false);
		drawPlanets();
		if (showMoons) drawMoons(true);
		if (showTraffic) drawBuilders();
		if (showTraffic && showRoutes) drawRoutes();
		drawStations();
		if (showTraffic) drawShips();
		if (visualActive()) {
			if (tradeViewMode === 'flock') drawExplorers();
			drawFlashes();
		}
		drawHoverWorld();
		ctx.restore();
		drawHoverCard();
	}

	/* ── HUD & clock controls ── clock text, hover info, HUD, pause, speed, game-clock lock */

	function formatClock(minutes) {
		const total = Math.floor(minutes);
		const hours = Math.floor(total / 60);
		const mins = total % 60;
		return 't+ ' + (hours < 10 ? '0' : '') + hours + ':' +
			(mins < 10 ? '0' : '') + mins;
	}

	function updateHoverInfo() {
		if (hoverPort < 0) {
			hoverTitle = '';
			hoverLine1 = '';
			hoverLine2 = '';
			return;
		}
		if (!planetInPlay(sim.portPlanet[hoverPort])) {
			hoverPort = -1;
			hoverTitle = '';
			hoverLine1 = '';
			hoverLine2 = '';
			return;
		}
		const spec = sim.portSpec[hoverPort];
		const progress = Math.min(1, sim.portProgress[hoverPort] / EXPAND_COST);
		const planet = sim.portPlanet[hoverPort];
		hoverTitle = 'PORT ' + hoverPort + ' · ' + GOOD_NAMES[spec]
			+ ' · ' + OrbitSim.TYPE_NAMES[sim.planetType[planet]];
		hoverLine1 = 'trade ' + Math.round(sim.portTrade[hoverPort]) +
			' · growth ' + Math.round(progress * 100) + '%';
		if (sim.builderActive[hoverPort] === 1) {
			hoverLine2 = 'colony ship → planet ' + sim.builderTarget[hoverPort];
			return;
		}
		if (progress >= 1) {
			hoverLine2 = 'colony ship ready';
			return;
		}
		const base = hoverPort * OrbitSim.MAX_LINKS;
		const count = sim.partnerCount[hoverPort];
		let links = 'links';
		for (let k = 0; k < count; k++) {
			const q = sim.partners[base + k];
			if (q !== NO_PORT) links += ' ' + q;
		}
		hoverLine2 = count > 0 ? links : 'no neighbours';
	}

	function updateHud(now) {
		if (now - hudAt < HUD_INTERVAL) return;
		hudAt = now;
		clockEl.textContent = formatClock(sim.t);
		let active = 0;
		for (let p = 0; p < sim.world.planetCount; p++) {
			/* the trade HUD counts the run's universe, not the fog-revealed
			 * subset: the body count is not a per-body leak */
			if (!planetMask || planetMask[p] === 1) active++;
		}
		portsEl.textContent = sim.portCount + ' / ' + active;
		shipsEl.textContent = sim.shipCount;
		deliveredEl.textContent = Math.round(sim.delivered);
		coloniesEl.textContent = sim.coloniesBuilt + ' / ' +
			Math.max(0, active - OrbitSim.INITIAL_PORTS);
		aimEl.textContent = sim.maxAimError < 0.0005
			? '0.000 px'
			: sim.maxAimError.toFixed(3) + ' px';
		updateHoverInfo();
	}

	function refreshPauseHint() {
		pauseButton.title = tradeState.gameClock
			? 'Orbits and moving-port gravity follow the game clock; use its time controls'
			: (paused ? 'Resume' : 'Pause') + ' the shared orbit clock (Space). Moving-port gravity follows it; ships keep flying on the flight clock';
	}

	function setPaused(value) {
		paused = value;
		tradeState.paused = value;
		pauseButton.textContent = paused ? 'play' : 'pause';
		pauseButton.classList.toggle('on', paused);
		refreshPauseHint();
	}

	/* URLs and physics use raw speed; only the label is a relative multiplier. */
	/* the paced hop is the free-evac law's seconds — the tow's full ride —
	 * so background ships take about as long as an evacuation; only the
	 * career asks for one, and only then does GravityGame need to exist */
	function paceHopSeconds() {
		return tradeState.gameClock && globalThis.GravityGame
			? GravityGame.CAREER.evacFreeSeconds : 0;
	}

	function setSpeed(value) {
		tradeState.speed = value;
		tradeState.rate = value / TRADE_SPEED_DEFAULT;
		speedLabel.textContent = '×' + tradeState.rate;
		speedSlider.value = String(value);
		TradeVisuals.setPace(paceHopSeconds(), tradeState.rate);
	}

	function setGameClock(on) {
		tradeState.gameClock = on;
		TradeVisuals.setPace(paceHopSeconds(), tradeState.rate);
		pauseButton.disabled = on;
		refreshPauseHint();
		moonClockT = sim.t;
	}

	function lockSpeed(locked, reason) {
		speedSlider.disabled = locked;
		const title = locked ? reason + '. ' + RATE_TITLE : RATE_TITLE;
		/* A disabled input may not show its own tooltip; its label still does. */
		speedControl.title = title;
		speedSlider.title = title;
		speedHint.textContent = locked
			? reason + '. Moving ports share this gravity clock.'
			: 'Moving ports: rate and pause also affect gravity and trajectories.';
	}

	/* ── world lifecycle & frame loop ── reset, settle, frame, still mode */

	/* rebuilds the world in place, so OrbitScene.sim stays the same object;
	 * `deferHistory` leaves the fast-forward to `settle`, for a boot that may
	 * reset again at once when it starts a run */
	function resetWorld(seed, deferHistory) {
		resetCamera();
		sim.reset(seed);
		/* visual caches, agents and flashes are disposable, never run state */
		TradeVisuals.reset(seed);
		/* startGame has already selected the new rule's universe. Retire hidden
		 * seed ports before the seven-minute fast-forward, so no background ship
		 * can depart on a route that the career immediately removes. */
		if (planetMask) sim.setPlanetMask(planetMask);
		historyDue = true;
		if (!deferHistory) settleWorld();
		hoverPort = -1;
		updateHoverInfo();
		hudAt = -Infinity;
		stillDirty = true;
	}

	/* runs a deferred pre-history; true when it had one to run */
	function settleWorld() {
		if (!historyDue) return false;
		historyDue = false;
		sim.step(START_MINUTES);
		fastForwards += 1;
		initMoonSystems();
		moonClockT = sim.t;
		stillDirty = true;
		return true;
	}

	let externalFrame = false;
	function frame(now) {
		if (externalFrame) return;
		requestAnimationFrame(frame);
		paintFrame(now);
	}

	function paintFrame(now) {
		const dt = Math.min(0.1, (now - lastFrame) / 1000);
		lastFrame = now;
		if (still) {
			if (stillStale()) paintStill();
			updateHud(now);
			return;
		}
		const gameClock = tradeState.gameClock;
		if (!gameClock && !paused && dt > 0) sim.step(dt * tradeState.speed);
		/* bounded visual builds/agent steps; off, lines (unpaced) and lite
		 * never get here — the paced career passes its game clock so markers
		 * and explorers move with the tow, never with the economy's rate */
		if (visualActive()) {
			TradeVisuals.tick(sim, now, TradeVisuals.paced() ? gameClockSeconds() : undefined);
		}
		if (showMoons && dt > 0 && (!gameClock || sim.t !== moonClockT)) stepMoons(dt);
		moonClockT = sim.t;
		updatePortPositions();
		if (showTraffic) updateShipPositions();
		updateHover();
		draw(now);
		updateHud(now);
	}

	function setStill(on) {
		on = Boolean(on);
		if (on === still) return;
		still = on;
		stillDirty = true;
		hoverPort = -1;
		/* moons resume from where they stopped, not from a jump over the pause */
		moonClockT = sim.t;
	}

	/* the trade row's choice (0.8.9 §1): switching is local presentation
	 * only — no world reset, no planner, no market update */
	function setTraffic(next) {
		const mode = TRAFFIC_MODES.includes(next) ? next : 'lines';
		if (mode !== tradeViewMode) {
			tradeViewMode = mode;
			TradeVisuals.setMode(mode);
			stillDirty = true;
		}
		showTraffic = mode !== 'off';
	}

	function setLite(on) {
		liteVisuals = Boolean(on);
	}

	/* the already-ready field-map snapshot (§Ownership): the page points this
	 * at the FFT grid when one exists; a missing map is the cheap fallback */
	function setFieldSource(snapshotFn, scaleFn) {
		TradeVisuals.setField(snapshotFn
			? { snapshot: snapshotFn, scale: scaleFn || (() => 1) }
			: null);
	}

	function setLayers(next) {
		if (!next) return;
		if (next.orbits !== undefined) {
			const on = Boolean(next.orbits);
			if (on !== showOrbits) stillDirty = true;
			showOrbits = on;
			if (orbitsBox) orbitsBox.checked = on;
		}
		if (next.moons !== undefined) {
			showMoons = Boolean(next.moons);
			if (moonsBox) moonsBox.checked = showMoons;
		}
		if (next.links !== undefined) {
			showLinks = Boolean(next.links);
			if (linksBox) linksBox.checked = showLinks;
		}
		if (next.routes !== undefined) {
			showRoutes = Boolean(next.routes);
			if (routesBox) routesBox.checked = showRoutes;
		}
	}

	speedSlider.addEventListener('input', () => {
		setSpeed(Number(speedSlider.value));
	});
	pauseButton.addEventListener('click', () => setPaused(!paused));
	orbitsBox.addEventListener('change', () => {
		showOrbits = orbitsBox.checked;
		stillDirty = true;
	});
	linksBox.addEventListener('change', () => {
		showLinks = linksBox.checked;
	});
	routesBox.addEventListener('change', () => {
		showRoutes = routesBox.checked;
	});
	if (moonsBox) {
		moonsBox.addEventListener('change', () => {
			showMoons = moonsBox.checked;
		});
	}
	canvas.addEventListener('pointermove', event => {
		const rect = canvas.getBoundingClientRect();
		pointerX = event.clientX - rect.left;
		pointerY = event.clientY - rect.top;
	});
	canvas.addEventListener('pointerleave', () => {
		pointerX = -1;
		pointerY = -1;
		hoverPort = -1;
	});
	window.addEventListener('resize', resize);
	window.addEventListener('keydown', event => {
		if (event.code !== 'Space') return;
		const tag = event.target && event.target.tagName;
		if (tag === 'INPUT' || tag === 'BUTTON' || tag === 'SELECT' || tag === 'TEXTAREA') return;
		event.preventDefault();
		if (!tradeState.gameClock) setPaused(!paused);
	});

	/* read-only world facts for the visual trips: effective planet strengths */
	TradeVisuals.setFacts({ planetG: planetG });

	/* the shared fog test for the gui layer (loaded after this file) */
	root.fogHidden = fogHidden;

	root.OrbitScene = {
		sim: sim,
		view: view,
		trade: tradeState,
		useExternalFrame: () => { externalFrame = true; },
		paintFrame: paintFrame,
		FRAME_MAIN,
		FRAME_FULL,
		setFrame,
		setStageLayout,
		setCameraMode,
		setCameraFollow,
		setCameraZoom,
		zoomCameraBy,
		updateCamera,
		resetCamera,
		cameraMode: () => view.cameraMode,
		syncTopology: resize,
		/* a caller that changed what the still paint shows (an endless seam
		 * swaps the whole roster) repaints without re-cutting the canvases */
		markStillDirty: () => { stillDirty = true; },
		/* Rebuild moon geometry after a roster change. */
		initMoons: initMoonSystems,
		planetG: planetG,
		setPlanetMask: setPlanetMask,
		setStarMask: setStarMask,
		setStars,
		starsOn: () => showStars,
		setFogMask: setFogMask,
		setAtmosR: setAtmosR,
		setGasR: setGasR,
		fogHidden: fogHidden,
		/* test hooks: the fog boundary gates every drawn trade layer */
		planetInPlay: planetInPlay,
		portInPlay: portInPlay,
		reset: resetWorld,
		settle: settleWorld,
		setStill,
		still: () => still,
		/* test hooks: canvas paints and seven-hour fast-forwards so far */
		paints: () => paints,
		fastForwards: () => fastForwards,
		setSpeed,
		setGameClock: setGameClock,
		lockSpeed: lockSpeed,
		/* freezes the ambient pulse: a paused world clock shows a still world */
		setFrozen: on => {
			pulseFrozen = Boolean(on);
		},
		setBackdrop: on => {
			on = Boolean(on);
			if (on !== showBackdrop) stillDirty = true;
			showBackdrop = on;
		},
		backdropVisible: () => showBackdrop,
		setTraffic,
		traffic: () => showTraffic,
		trafficMode: () => tradeViewMode,
		setLite,
		setFieldSource,
		layers: () => ({ orbits: showOrbits, moons: showMoons, links: showLinks, routes: showRoutes }),
		setLayers,
		moons: {
			count: () => moonCount,
			tracks: () => trackCount,
			planet: moonPlanet,
			kind: moonKind,
			a: moonA,
			e: moonE,
			omega: moonOmega,
			x: moonWX,
			y: moonWY,
			z: moonWZ,
			step: stepMoons
		}
	};

	setSpeed(Number(speedSlider.value));
	lockSpeed(false);
	setGameClock(false);
	resize();
	updateHud(performance.now());
	requestAnimationFrame(frame);
})(typeof globalThis !== 'undefined' ? globalThis : this);
