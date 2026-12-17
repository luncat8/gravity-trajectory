/*
 * Ballistic cargo under the gravity of planets or moving trade ports.
 *
 * Launches and landings always use static planet cores so the launch base stays
 * steady in every gravity mode. Prediction and live flight share advance(),
 * impact() and markSystemsAt() on one fixed step, so predicted paths, landings
 * and planet-system visits match live flight. While flying, predictFlight()
 * continues the path ahead of the cargo until it lands (bounded by frame budget).
 * A flight ends on impact, leaving the play area, the step cap or an abort; the
 * area is the planet field grown by OrbitWorld.AREA_SCALE, so a ship can fly
 * beyond the framed canvas.
 *
 * Launch gate: with `pads` attached (career), a planet can only be launched from
 * when its pad has a catapult, and a shot only fires while the pad battery and
 * rail force cover the ship mass at that speed (OrbitTech launch model).
 *
 * Experimental scales (setScales): a system-wide gravity multiplier applied to
 * every body's strength, and a catapult rail-force multiplier used by the
 * career launch gate. Both default to 1, so a plain sim is unchanged.
 */
(function (root) {
	'use strict';

	const OrbitTech = typeof module !== 'undefined' && module.exports
		? require('./orbit_tech.js')
		: root.OrbitTech;
	/* the play area is the world field grown by OrbitWorld.AREA_SCALE, so every
	 * sim on every path (live flight, prediction, bot probe) ends a flight at the
	 * same edge without carrying its own copy of the ratio */
	const OrbitWorld = typeof module !== 'undefined' && module.exports
		? require('./orbit_world.js')
		: root.OrbitWorld;
	/* the experimental periodic FFT torus (0.8.0): a radix-2 solver that turns
	 * the static planet field into an immutable grid snapshot. Loaded by
	 * index.html before this file; under Node it is required directly. */
	const GravityFFT = typeof module !== 'undefined' && module.exports
		? require('./gravity_fft.js')
		: root.GravityFFT;
	const GravityGrid = typeof module !== 'undefined' && module.exports
		? require('./gravity_grid.js')
		: root.GravityGrid;
	const EndlessWorld = typeof module !== 'undefined' && module.exports
		? require('./endless_world.js')
		: root.EndlessWorld;
	const AREA_PAD = (OrbitWorld.AREA_SCALE - 1) / 2;

	/* ── constants & clock contract ── step, field and cargo constants; gameSeconds..wallSeconds, the conversions every reader goes through */

	const DT = 1 / 120;
	const MU = 400000;
	const SOFT = 60;
	const SOFT2 = SOFT * SOFT;
	const CARGO_R = 3.5;
	const SPAWN_GAP = 8;
	const SPEED_MIN = 30;
	const SPEED_MAX = 320;
	const GRIP_MAX = 240;
	const STRENGTH_MIN = -2;
	const STRENGTH_MAX = 5;
	const HORIZON = 60;
	const FLY_HORIZON = 240;
	const MAX_STEPS = 7350;
	const PATH_MAX = 28900;
	const TRAIL_MAX = 8192;
	const TRAIL_STRIDE = 2;
	const BUDGET_MS = 10;
	const BUDGET_EVERY = 64;
	const MAX_BODIES = 192;
	/* clear-weather system areas: the default report scale for every sim */
	const REPORT_FULL = new Float64Array(MAX_BODIES).fill(1);
	const FIELD_STRIDE = 4;
	const VEL_EPS = 0.05;
	const NO_BODY = -1;
	const STRIDE_FAST = 1;
	const STRIDE_MID = 2;
	/* gas-atmosphere braking & FC-1 collection (0.8.21 §5, universal rule
	 * 0.8.22): every gas disc decelerates by its own density profile, not one
	 * constant. The profile is 1 at the planet core and falls linearly to 0 at
	 * the disc edge `atmosR[p]` (how a real atmosphere thins), so a shot that
	 * grazes the rim barely drags and one that dives deep pays. `ATMOS_DRAG`
	 * is the whole-disc scale: a full-density pass loses `ATMOS_DRAG` px/s per
	 * second, a grazing one a fraction of it. The collector scoops
	 * `FUEL_COLLECT_KG_PER_SEC` of tank fuel per flight step weighted by the
	 * same density — and only while the ship descends (reduces its distance to
	 * the disc's planet), so scooping never pays for the launch itself: an
	 * ascending ship collects nothing, a coasting dive fills the tank. The
	 * binary `descending` flag is symmetric over the flight, so prediction
	 * traces (which have no ship) can compute a landing's fuel gate too.
	 * Both live in the shared step law, so live flight, prediction and every
	 * bot/helper probe trace identical physics. `FUEL_COLLECT_KG_PER_SEC` is
	 * calibrated to the drafts/fuel-collector.md anchors: a 300 px disc
	 * crossed at 300 px/s fills ≈16 kg at full density and a graze ≈6.5 kg —
	 * cut ×4 (0.8.27) so a tank is a dwell, not a touch: one slow pass or
	 * several encounters fill it, and the tank, not the ship, is the limit. */
	const ATMOS_DRAG = 6;
	const ATMOS_SCOOP_DRAG_MUL = 5;
	const FUEL_COLLECT_KG_PER_SEC = 14;
	/* the density profile: `ATMOS_PROFILE_LINEAR` is the spec's linear
	 * (1 − r/R); the squared profile is the throttle a coarse DT step needs,
	 * because the measured 1/120 s walk takes each step at its start point and
	 * a linear rim would otherwise be over-braked (0.21 vs 0.50 loss at half
	 * density). Both are one integer flag on the sim, default linear. */
	const ATMOS_PROFILE_LINEAR = 0;
	const ATMOS_PROFILE_SQUARED = 1;

	/* the flight preview may be cut by the world's own knowledge: a flight
	 * that comes near an unrevealed body loses the exact trace from there on.
	 * `aimMask` marks the bodies the tracing sim may read (null = all); the
	 * trace ends at the first step inside a masked-out body's reach. */
	const AIM_LOST_BODY = 6;

	const STATUS_IDLE = 0;
	const STATUS_FLYING = 1;
	const STATUS_ENDED = 2;

	const END_OPEN = 0;
	const END_IMPACT = 1;
	const END_EXIT = 2;
	const END_TIME = 3;
	const END_TRUNCATED = 4;
	const END_ABORT = 5;
	/* the preview crossed into a body the aim mask denies it (fog) */
	const END_LOST = 6;
	const FULL_BUDGET_MS = 1e9;
	/* rows = spawn-inside systems (step 0) + entries, so long loop flights
	 * keep every tail visit and its dwell */
	const PRED_LOG_MAX = 96;

	/* 64×64 CSR spatial grid for classic & periodic impact & system proximity */
	const IDX_BITS = 6;
	const IDX_GRID = 1 << IDX_BITS;
	const IDX_MASK = IDX_GRID - 1;
	const IDX_CELLS = IDX_GRID * IDX_GRID;
	const IDX_SYS_STEP_PAD = 24;
	const IDX_STEP_JUMP = 16;
	const IDX_EPS = 1e-3;
	const idxCursorScratch = new Int32Array(IDX_CELLS);
	let idxRadiiScratch = new Float64Array(MAX_BODIES);

	/* --- the clock (0.7.1) --------------------------------------------------
	 * A game second is the unit of the whole game. One physics step is DT of a
	 * game second and the sim knows no other clock: a flight, a board deadline,
	 * a contract, a barrel turn, an arrest, a pad refill and a political grace
	 * are all priced in game seconds. Pace (`playScale`) converts game seconds
	 * to real seconds: ×4 in career at the default, ×1 in the lab.
	 * The orbit rate (`scene.trade.speed`) advances the trade sky AND its moving
	 * ports, which are gravity sources. It changes trajectories, not gravity
	 * strength; pad charging and politics do not read it. Flights, idle time
	 * and waits advance that one orbit clock by game seconds × rate.
	 * The conversions, and the only ones a reader may use:
	 *   game s = steps · DT        real s = game s / pace
	 *   pad s  = game s · SUN_SEC_PER_GAME_SEC
	 *   orbit min = game s · orbit rate
	 * SUN_SEC_PER_GAME_SEC is the career's sun: a panel sees this many pad
	 * seconds of sunlight per game second. It is a balance price, not a second
	 * animation clock, even though it equals the default orbit rate in minutes.
	 */
	const SUN_SEC_PER_GAME_SEC = 30;
	/* one press of `wait` moves the clock 60 game seconds — 1800 pad seconds
	 * (30 pad minutes) of sunlight — and costs 2 real seconds of easing */
	const WAIT_SEC = 60;
	const WAIT_PAD_SEC = WAIT_SEC * SUN_SEC_PER_GAME_SEC;
	const WAIT_PAD_MIN = WAIT_PAD_SEC / 60;

	function gameSeconds(steps) {
		return steps * DT;
	}

	function padSeconds(gameSec) {
		return gameSec * SUN_SEC_PER_GAME_SEC;
	}

	function padMinutes(gameSec) {
		return gameSec * SUN_SEC_PER_GAME_SEC / 60;
	}

	/* the same orbit clock the moving gravity field reads */
	function tradeMinutes(gameSec, rate) {
		return gameSec * rate;
	}

	function stepsForGameSeconds(seconds) {
		return Math.max(1, Math.round(seconds / DT));
	}

	/* the real seconds `steps` take to run at `pace`; a paused clock takes none */
	function wallSeconds(steps, pace) {
		return pace > 0 ? steps * DT / pace : 0;
	}

	/* ── sim record & field setup ── constructor, planets, mask, bodies, field stride and drift */

	/* `worldW`/`worldH` frame the planet field; a flight may run out to the
	 * area, AREA_SCALE times the field and centred on it */
	function GravitySim(worldW, worldH) {
		this.worldW = worldW;
		this.worldH = worldH;
		this.padX = worldW * AREA_PAD;
		this.padY = worldH * AREA_PAD;
		/* periodic torus topology (0.8.0 `&fft=1`): the play area IS the world,
		 * pad 0, xy wrap. Off (default) is the shipped open-plane game. */
		this.periodic = false;
		/* 0.8.25 endless topology: unbounded chunked map. Gravity comes from
		 * EndlessWorld's mass-conserving hierarchy (no FFT, no precalc grid). */
		this.endless = false;
		this.endlessSeed = 0;
		/* optional practice rule: ignore the artificial 320 px/s input ceiling,
		 * while keeping rail/engine physics as the actual speed limit. */
		this.removeSpeedCeiling = false;
		this.endlessFieldOptions = { gravityScale: 0, softening: SOFT };
		/* the held far-field correction (0.8.25 §4): live flight sums its
		 * visible chunk roster directly and adds everything the roster does
		 * not carry — the converged hierarchy field minus that sum — sampled
		 * on a distance cadence so a body loop stays cheap while distant mass
		 * and the reference sheet still act on every state. Refreshed exactly
		 * at the state it is applied to when the cadence fires (or when a
		 * roster rebuild invalidates it), so a slide never injects a force
		 * jump; the convergence query itself is never sampled before it is
		 * done. */
		this.endlessFar = { valid: false, x: 0, y: 0, ax: 0, ay: 0 };
		this._farOut = { ax: 0, ay: 0 };

		this.planetCount = 0;
		this.planetCapacity = 0;
		/* null = every configured planet is in play; a Uint8Array marks the
		 * subset a run may visit / crash on, so the world size can change live */
		this.planetMask = null;
		/* the mask fog's wrapped snapshot (0.8.22 §3): prediction sims only —
		 * the live sim never carries one, so the live advance never reads it */
		this.maskedGrid_ = null;
		this.planetX = null;
		this.planetY = null;
		this.planetR = null;
		/* gas-atmosphere radii (0.8.21 §5): > 0 only on worlds whose
		 * atmosphere rules are on; a shared array, never copied. `atmosR` is
		 * the world's air (the brake + the drawn sky), `gasR` the subset a
		 * ram scoop may fill from — null keeps the two sets identical, which
		 * is the plain gas-world rule; the practice's "all atmospheres" box
		 * makes `atmosR` wide and `gasR` the two fuel-gas discs. */
		this.atmosR = null;
		this.gasR = null;
		/* atmosphere rules that act on this sim without a career ship: the
		 * FC-1 flag (a prediction trace must brake like the flight it
		 * previews) and the experimental friction scale (settings / free-fly
		 * mode). Both are read by advance() and scoopFuel(). */
		this.collector = false;
		this.atmosDrag = 1;
		this.atmosDensity = 1;
		this.atmosProfile = ATMOS_PROFILE_LINEAR;
		/* the aim mask the prediction may read (fog); null keeps every body */
		this.aimMask = null;
		this.aimLostBody = NO_BODY;
		this.sysCos = new Float64Array(MAX_BODIES);
		this.sysSin = new Float64Array(MAX_BODIES);
		this.sysInvRX = new Float64Array(MAX_BODIES);
		this.sysInvRY = new Float64Array(MAX_BODIES);
		this.sysBoundR2 = new Float64Array(MAX_BODIES);
		/* the flown ship's OBS reach (OrbitTech.obsReach): every system ellipse,
		 * bound and index below is fitted at this many port orbits */
		this.obsReach = 1;
		this.orbitRX = null;
		this.orbitRY = null;
		this.tiltCos = null;
		this.tiltSin = null;
		/* squared per-planet scale of each system ellipse: the career's OBS
		 * report range (the world's table, game_market.js); 1 elsewhere */
		this.sysScale2 = REPORT_FULL;
		this.planetMinX = Infinity;
		this.planetMaxX = -Infinity;
		this.planetMinY = Infinity;
		this.planetMaxY = -Infinity;

		/* 0.8.0+ proximity index: flat 64×64 CSR tables (torus in periodic,
		 * clamped AABB in classic; disabled in endless) for active impact discs
		 * and system ellipses so per-step proximity checks touch 0 planets in
		 * open space and only covering planets near wells. */
		this.planetIndexValid = false;
		this.idxMinX = 0;
		this.idxMinY = 0;
		this.idxInvW = 0;
		this.idxInvH = 0;
		this.impCellStart = null;
		this.impCellIds = null;
		this.sysCellStart = null;
		this.sysCellIds = null;
		this._lastInsideRef = null;
		this._lastInsideX = 0;
		this._lastInsideY = 0;

		this.bodyCount = 0;
		this.bodyR = null;
		this.strength = null;
		this.fillField = null;
		this.fieldStatic = true;
		this.fieldT = 0;
		this.fieldRate = 0;
		this.stepStale = true;
		/* 0.8.0 periodic snapshot cache: a solved immutable grid (or a borrowed
		 * one from a source sim), invalidated on any field identity/count/
		 * topology/strength change. null until the first solve or adoption.
		 * periodicGridBuilder_ is the *requested* builder the cache was built
		 * under (0.8.11): switching cpu|gpu re-solves, a refused GPU build
		 * keeps the request so it is not retried every sample. */
		this.periodicGrid_ = null;
		this.periodicGridBuilder_ = null;
		this.periodicSource_ = null;
		this.precalc = false;
		this.precalcBuilder = 'cpu';
		this.precalcGrid_ = null;
		this.precalcJob_ = null;
		this.precalcSource_ = null;
		this.precalcRevision_ = 0;
		this.precalcBuilds = 0;
		this._precalcGeom = null;
		/* scratch output for grid sampling so advance() never allocates */
		this._accOut = null;
		this.bodyX = new Float64Array(MAX_BODIES);
		this.bodyY = new Float64Array(MAX_BODIES);
		this.stepX = new Float64Array(MAX_BODIES);
		this.stepY = new Float64Array(MAX_BODIES);
		this.savedStepX = new Float64Array(MAX_BODIES);
		this.savedStepY = new Float64Array(MAX_BODIES);
		this.velX = new Float64Array(MAX_BODIES);
		this.velY = new Float64Array(MAX_BODIES);
		this.predBodyX = new Float64Array(MAX_BODIES);
		this.predBodyY = new Float64Array(MAX_BODIES);
		this.predBodyCount = 0;
		this.predFieldT = 0;
		this.predRate = 0;

		this.horizon = HORIZON;

		this.cargo = { x: 0, y: 0, vx: 0, vy: 0 };
		this.probe = { x: 0, y: 0, vx: 0, vy: 0 };
		this.status = STATUS_IDLE;
		this.origin = NO_BODY;
		this.angle = 0;
		this.speed = 0;
		this.flightTime = 0;
		this.flightLength = 0;
		this.maxDist = false;
		this.returnToStart = false;
		this.startPlanet = NO_BODY;
		this.startX = 0;
		this.startY = 0;
		this.farthest = 0;
		this.farthestX = 0;
		this.farthestY = 0;
		this.farthestStep = 0;
		this.dnf = false;
		this.predStartX = 0;
		this.predStartY = 0;
		this.predFarthest = 0;
		this.predFarthestX = 0;
		this.predFarthestY = 0;
		this.predFarthestStep = 0;
		this.flightFieldT = 0;
		this.liveSteps = 0;
		/* a flight reaching stepLimit steps ends with limitReason (game cap, replayed abort) */
		this.stepLimit = Infinity;
		this.limitReason = END_TIME;
		this.acc = 0;
		this.endReason = END_OPEN;
		this.endBody = NO_BODY;
		this.landedBody = NO_BODY;
		/* career network view: pads[planet] = { catapult, panel, battery, chargeKwh },
		 * ship = { mass } — null means every planet is a free launch base */
		this.pads = null;
		this.ship = null;
		/* experimental multipliers (see setScales) */
		this.gravityScale = 1;
		this.forceScale = 1;

		this.visited = new Uint8Array(MAX_BODIES);
		this.visitedCount = 0;
		this.visitStep = 0;
		this.predVisit = new Uint8Array(MAX_BODIES);
		this.predInside = new Uint8Array(MAX_BODIES);
		this.predEntered = new Int32Array(MAX_BODIES);
		this.predLogPlanet = new Int32Array(PRED_LOG_MAX);
		this.predLogStep = new Int32Array(PRED_LOG_MAX);
		/* flight steps the ship stayed inside each log row's system after the
		 * row's step; predLogOpen[p] is p's open row or -1 when outside */
		this.predLogDwell = new Int32Array(PRED_LOG_MAX);
		this.predLogOpen = new Int32Array(MAX_BODIES);
		this.predOpenPlanets = new Int32Array(MAX_BODIES);
		this.predOpenCount = 0;
		this.predLogCount = 0;
		this.predVisits = 0;
		this.predNewVisits = 0;

		this.trailX = new Float32Array(TRAIL_MAX);
		this.trailY = new Float32Array(TRAIL_MAX);
		this.trailCount = 0;
		this.trailStride = TRAIL_STRIDE;

		this.predX = new Float32Array(PATH_MAX);
		this.predY = new Float32Array(PATH_MAX);
		this.predCount = 0;
		this.predTime = 0;
		this.predLength = 0;
		this.predReason = END_OPEN;
		this.predBody = NO_BODY;
		this.predSteps = 0;
		this.predMs = 0;

		/* resumable trace job: a long horizon is computed in per-frame slices */
		this.routeActive = false;
		this.routeStorePath = true;
		/* gas scratch of the last advance(): the density sum of the whole sky
		 * at the sampled point (`_skyDensity`, the brake) and of the fuel-gas
		 * discs alone (`_gasDensity`, the scoop), plus the closing sign on the
		 * disc the collector would weigh */
		this._skyDensity = 0;
		this._gasDensity = 0;
		this._gasDescending = false;
		this._gasBody = NO_BODY;
		this._gasInward = 0;
		/* fuel the traced flight would scoop (predicted landing gate) */
		this.routeFuelKg = 0;
		this.routeFuelCap = 0;
		this.routeFuelGain = 0;
		this.routeStartStep = 0;
		this.routeHorizon = HORIZON;
		this.routeMaxSteps = 0;
		this.routeStride = 1;
		this.routeTime = 0;
		this.routeLength = 0;
		this.routeSteps = 0;
		this.routeT0 = 0;
		this.routeFieldT = 0;
		this.routeReason = END_OPEN;
		this.routeHit = NO_BODY;
		this.routeCount = 0;
		this.routeMs = 0;
		this.routeSliceMs = 0;
		this._accOut = { ax: 0, ay: 0 };
	}

	/* static planet bases + port-orbit ellipses defining each planet system;
	 * `scale2` (optional) is the shared squared report scale per planet, read
	 * live, so the bounds and index below stay the unscaled supersets */
	GravitySim.prototype.setPlanets = function (
		count, px, py, pr, orbitRX, orbitRY, tiltCos, tiltSin, scale2
	) {
		this.sysScale2 = scale2 || REPORT_FULL;
		let populated = count;
		while (populated > 0 && !(pr[populated - 1] > 0) &&
			!(orbitRX[populated - 1] > 0) && !(orbitRY[populated - 1] > 0)) {
			populated--;
		}
		this.planetCapacity = populated;
		this.planetCount = populated;
		if (this.planetMask) while (this.planetCount > 0 && !this.planetMask[this.planetCount - 1]) this.planetCount--;
		this.planetX = px;
		this.planetY = py;
		this.planetR = pr;
		this.orbitRX = orbitRX;
		this.orbitRY = orbitRY;
		this.tiltCos = tiltCos;
		this.tiltSin = tiltSin;
		/* a new roster invalidates the held far correction: it was sampled
		 * against the previous window's sum (0.8.25 sliding residency) */
		if (this.endless) this.endlessFar.valid = false;
		this.fitSystems();
	};

	/* the ship's OBS reach (0.8.8 F) scales every system ellipse of this sim:
	 * the visit, entry and report areas follow the device it flies. Refits
	 * are rare, so a change refits the ellipses and the index once. */
	GravitySim.prototype.setObsReach = function (reach) {
		if (reach === this.obsReach) return;
		this.obsReach = reach;
		if (this.orbitRX) this.fitSystems();
	};

	/* a sim flying a ship keeps its reach on the ship's fitted device */
	GravitySim.prototype.syncObsReach = function () {
		if (this.ship !== null) this.setObsReach(OrbitTech.obsReach(this.ship));
	};

	GravitySim.prototype.fitSystems = function () {
		const populated = this.planetCapacity;
		const px = this.planetX, py = this.planetY, pr = this.planetR;
		const orbitRX = this.orbitRX, orbitRY = this.orbitRY;
		const tiltCos = this.tiltCos, tiltSin = this.tiltSin;
		const reach = this.obsReach;
		let minX = Infinity, maxX = -Infinity;
		let minY = Infinity, maxY = -Infinity;
		for (let i = 0; i < populated; i++) {
			const rx = orbitRX[i] * reach;
			const ry = orbitRY[i] * reach;
			if (!(rx > 0) || !(ry > 0)) {
				this.sysCos[i] = 1;
				this.sysSin[i] = 0;
				this.sysInvRX[i] = 0;
				this.sysInvRY[i] = 0;
				this.sysBoundR2[i] = 0;
				continue;
			}
			const major = rx >= ry ? rx : ry;
			this.sysCos[i] = tiltCos[i];
			this.sysSin[i] = tiltSin[i];
			this.sysInvRX[i] = 1 / rx;
			this.sysInvRY[i] = 1 / ry;
			this.sysBoundR2[i] = major * major;
			/* One conservative box covers both the port ellipse and the impact disc. */
			const box = Math.max(major, pr[i] + CARGO_R);
			if (px[i] - box < minX) minX = px[i] - box;
			if (px[i] + box > maxX) maxX = px[i] + box;
			if (py[i] - box < minY) minY = py[i] - box;
			if (py[i] + box > maxY) maxY = py[i] + box;
		}
		this.planetMinX = minX;
		this.planetMaxX = maxX;
		this.planetMinY = minY;
		this.planetMaxY = maxY;
		this.buildPlanetIndex();
	};

	/* the run's active planet subset; `null` keeps every planet in play */
	GravitySim.prototype.setPlanetMask = function (mask) {
		const nextMask = mask || null;
		if (this.planetMask !== nextMask) this.invalidatePrecalc(false);
		this.planetMask = nextMask;
		this.planetCount = this.planetCapacity;
		if (nextMask) while (this.planetCount > 0 && !nextMask[this.planetCount - 1]) this.planetCount--;
		this._lastInsideRef = null;
		if (this.periodic) {
			if (this.periodicSource_ && this.periodicSource_.planetMask !== nextMask) {
				this.invalidatePeriodic();
			} else {
				this.invalidateField();
			}
		}
		if (!this.endless && this.planetCapacity > 0) this.buildPlanetIndex();
		else this.planetIndexValid = false;
	};

	/* a configured planet the run may actually enter / land on */
	GravitySim.prototype.planetActive = function (planet) {
		return planet >= 0 && planet < this.planetCount &&
			(!this.planetMask || this.planetMask[planet] === 1);
	};

	/* gas-atmosphere radii (0.8.21 §5): a shared `Float64Array`, 0 where a world
	 * carries no atmosphere. Rare, so the proximity index splat widens once to
	 * cover every atmosphere disc — but only when the radii really changed,
	 * since every world attach re-pushes the run's array. The radii are the
	 * world's air: the brake, and whatever draws the disc. */
	GravitySim.prototype.setAtmosphere = function (atmosR) {
		const next = atmosR || null;
		if (this.atmosR === next) return;
		if (this.atmosR !== null && next !== null && this.atmosR.length === next.length) {
			let same = true;
			for (let i = 0; i < next.length; i++) {
				if (this.atmosR[i] !== next[i]) { same = false; break; }
			}
			if (same) return;
		}
		this.atmosR = next;
		if (!this.endless && this.planetCapacity > 0) this.buildPlanetIndex();
	};

	/* the discs a ram scoop may fill from: the fuel-gas subset of the air.
	 * null means "the same discs" — a world with a fuel-gas sky is a world a
	 * collector fills in, so the plain rule costs no second array; a practice
	 * that brakes on every world's air still fills only on the gas giants. */
	GravitySim.prototype.setGas = function (gasR) {
		this.gasR = gasR || null;
	};

	/* the ram-scoop fit a sim without an attached ship brakes and scoops
	 * with (a prediction trace, a probe, the free-fly lab): `collector` is
	 * the FC-1 flag, `dragMul` the experimental friction scale, `profile`
	 * the density curve and `densityMul` the practice's atmosphere-density
	 * scale — the one knob that thins or thickens the gas itself, so it
	 * scales braking and the scoop together (friction scales braking alone) */
	GravitySim.prototype.setCollector = function (collector, dragMul, profile, densityMul) {
		this.collector = Boolean(collector);
		this.atmosDrag = dragMul >= 0 ? dragMul : 1;
		if (profile !== undefined) this.atmosProfile = profile === ATMOS_PROFILE_SQUARED
			? ATMOS_PROFILE_SQUARED : ATMOS_PROFILE_LINEAR;
		if (densityMul !== undefined) this.atmosDensity = densityMul >= 0 ? densityMul : 1;
	};

	/* the live ship's collector, mirrored onto the sim so traces and probes
	 * brake and scoop exactly like the flight they price (atmosR attaches and
	 * the ship's fit rarely changes, so this is called on attach and refit) */
	GravitySim.prototype.syncCollector = function () {
		const ship = this.ship;
		this.collector = ship !== null && Boolean(ship.fuelCollector);
	};

	GravitySim.prototype.beyondPlanets = function (x, y) {
		if (this.endless) return false;
		return x < this.planetMinX || x > this.planetMaxX ||
			y < this.planetMinY || y > this.planetMaxY;
	};

	/* fillField(t, outX, outY, count) writes gravity body positions at field time t */
	GravitySim.prototype.setField = function (count, bodyR, strength, fillField, fieldStatic) {
		if (bodyR && count <= bodyR.length) {
			while (count > 0 && bodyR[count - 1] === 0) count--;
		}
		if (this.bodyCount !== count || this.strength !== strength ||
			this.fillField !== fillField || this.fieldStatic !== fieldStatic) this.invalidatePrecalc(false);
		this.bodyCount = count;
		this.bodyR = bodyR;
		this.strength = strength;
		this.fillField = fillField;
		this.fieldStatic = fieldStatic;
		this.stepStale = true;
		/* the window changed: the held far correction must re-sample against
		 * this roster or a slide would pop the acceleration (0.8.25 §4) */
		if (this.endless) this.endlessFar.valid = false;
		if (this.periodic) {
			if (!fieldStatic ||
				(this.periodicSource_ && this.periodicGrid_ !== null &&
					strength !== this.periodicSource_.strength)) {
				this.invalidatePeriodic();
			} else {
				this.invalidateField();
			}
		}
		this.refreshField();
	};

	GravitySim.prototype.setCount = function (count) {
		if (count === this.bodyCount) return false;
		this.invalidatePrecalc(false);
		this.bodyCount = count;
		this.stepStale = true;
		if (this.periodic) this.invalidateField();
		this.refreshField();
		return true;
	};

	GravitySim.prototype.refreshField = function () {
		this.stepStale = true;
		if (this.fillField) this.fillField(this.fieldT, this.bodyX, this.bodyY, this.bodyCount);
	};

	GravitySim.prototype.fillStep = function (t) {
		if (this.fillField) this.fillField(t, this.stepX, this.stepY, this.bodyCount);
	};

	GravitySim.prototype.fieldStride = function () {
		const r = this.fieldRate < 0 ? -this.fieldRate : this.fieldRate;
		if (r > 6) return STRIDE_FAST;
		if (r > 2) return STRIDE_MID;
		return FIELD_STRIDE;
	};

	/* ── 0.8.0 periodic topology ── toggle the torus; adopt a shared field
	 * snapshot from `gridSource` (a sibling sim with the same field) so probes
	 * never re-solve or mutate a live grid. An invalidation drops any borrow. */

	GravitySim.prototype.setPeriodic = function (periodic, gridSource) {
		const next = !!periodic;
		if (next && this.endless) this.setEndless(false);
		let source = (next && gridSource && gridSource !== this) ? gridSource : null;
		while (source && source.periodicSource_ && source.periodicSource_ !== this) {
			source = source.periodicSource_;
		}
		if (this.periodic === next && this.periodicSource_ === source) return;
		const modeChanged = this.periodic !== next;
		if (modeChanged) this.invalidatePrecalc(true);
		this.periodic = next;
		this.padX = (next || this.endless) ? 0 : this.worldW * AREA_PAD;
		this.padY = (next || this.endless) ? 0 : this.worldH * AREA_PAD;
		this._precalcGeom = null;
		this.periodicGrid_ = null;
		this.periodicSource_ = source;
		if (modeChanged && this.planetCapacity > 0) this.buildPlanetIndex();
	};

	/* 0.8.25 endless topology: unbounded chunked world. Mutually exclusive with
	 * periodic FFT and precalculated gravity grids. The caller owns chunk
	 * residency and supplies local planets via setPlanets/setField. */
	GravitySim.prototype.setEndless = function (endless, seed) {
		const next = !!endless;
		const nextSeed = (seed >>> 0);
		if (this.endless === next && this.endlessSeed === nextSeed) return;
		if (next) {
			if (this.periodic) this.setPeriodic(false);
			if (this.precalc) this.setPrecalc(false);
		}
		/* the compact root cache is keyed by seed; release it when a run's
		 * topology or seed changes so a bounded career does not retain an
		 * endless convergence neighborhood (0.8.25 §4). */
		if ((!next && this.endless) || (next && this.endlessSeed !== nextSeed)) {
			if (EndlessWorld && EndlessWorld.clearRootCache) EndlessWorld.clearRootCache();
		}
		const modeChanged = this.endless !== next;
		this.endless = next;
		this.endlessSeed = nextSeed;
		this.padX = (next || this.periodic) ? 0 : this.worldW * AREA_PAD;
		this.padY = (next || this.periodic) ? 0 : this.worldH * AREA_PAD;
		this._precalcGeom = null;
		this.stepStale = true;
		this.endlessFar.valid = false;
		if (modeChanged) {
			if (next || this.planetCapacity <= 0) {
				this.planetIndexValid = false;
				this._lastInsideRef = null;
			} else {
				this.buildPlanetIndex();
			}
		}
	};

	/* Resize the torus/open field (FFT mode is 3200×2000, classic 1600×1000).
	 * Call before setPeriodic so a borrowed grid is re-established after. */
	GravitySim.prototype.setWorldSize = function (w, h) {
		if (!(w > 0) || !(h > 0)) return false;
		if (this.worldW === w && this.worldH === h) return false;
		this.invalidatePrecalc(true);
		this.worldW = w;
		this.worldH = h;
		this.padX = (this.periodic || this.endless) ? 0 : w * AREA_PAD;
		this.padY = (this.periodic || this.endless) ? 0 : h * AREA_PAD;
		this._precalcGeom = null;
		this.invalidatePeriodic();
		if (this.planetCapacity > 0) this.buildPlanetIndex();
		return true;
	};

	/* In-place strength/mask sync: drop both grids and any partial classic job,
	 * keeping candidate source links for validation at the next preparation. */
	GravitySim.prototype.invalidateField = function () {
		this.invalidatePrecalc(false);
		this.periodicGrid_ = null;
	};

	/* drop the cached/borrowed grid so the next sample re-solves. Also forget
	 * any borrowed source: this sim's field identity just diverged. */
	GravitySim.prototype.invalidatePeriodic = function () {
		this.periodicGrid_ = null;
		this.periodicSource_ = null;
	};

	/* The immutable snapshot this sim samples (`{gridX, gridY, worldW, worldH,
	 * ax, ay, phi, revision, sample, samplePhi}`), or null for moving sources
	 * or before the first solve. Not a gameplay API — test contract only. */
	GravitySim.prototype.periodicGrid = function () {
		if (!this.periodic) return null;
		if (this.fieldStatic) return this.periodicGrid_;
		return null;
	};

	GravitySim.prototype.ensurePeriodicGrid = function () {
		const requested = this.precalcBuilder === 'gpu' ? 'gpu' : 'cpu';
		const source = this.periodicSource_;
		if (this.periodicGrid_ !== null && this.periodicGridBuilder_ === requested &&
			(!source || this.periodicGrid_ === source.periodicGrid_)) {
			return this.periodicGrid_;
		}
		if (source) {
			/* borrow only from a source that requested the same builder:
			 * float rounding differs between builders, so a mixed chain must
			 * not pretend one identity */
			if (source.periodic && source.fieldStatic && this.fieldStatic &&
				source.worldW === this.worldW && source.worldH === this.worldH &&
				source.precalcBuilder === requested) {
				const shared = source.ensurePeriodicGrid();
				this.periodicGrid_ = shared;
				this.periodicGridBuilder_ = requested;
				return shared;
			}
			this.periodicGrid_ = null;
			this.periodicSource_ = null;
		}
		if (this.periodicGrid_ !== null && this.periodicGridBuilder_ === requested) {
			return this.periodicGrid_;
		}
		const W = this.worldW, H = this.worldH;
		const g = GravityFFT.gridFor(W, H);
		const snap = GravityFFT.solve(
			g.gridX, g.gridY, W, H,
			this.bodyX, this.bodyY, this.strength, this.bodyCount, requested);
		this.periodicGrid_ = snap;
		this.periodicGridBuilder_ = requested;
		return snap;
	};

	/* ── 0.8.10 classic precalc ── explicit budgeted preparation, never an
	 * implicit build or direct-law fallback from a physics query. Sources are
	 * candidate snapshot owners; adoption validates the actual static field. */

	/*
	 * The mask fog's second snapshot (0.8.22 §3): a weight-wrapped copy of a
	 * *true* grid that `fieldAt`/`advance` prefer while it is set. Only
	 * prediction sims ever carry it — the parked aim swap and `fogViewSim` —
	 * and the live flight keeps the true one. Periodic and endless sims have
	 * no per-cell mask; that refusal *is* the torus rule the panel follows.
	 */
	GravitySim.prototype.setMaskedGrid = function (snapshot) {
		if (!snapshot) {
			this.maskedGrid_ = null;
			return true;
		}
		if (this.periodic || this.endless) return false;
		this.maskedGrid_ = snapshot;
		return true;
	};

	GravitySim.prototype.setPrecalc = function (precalc, gridSource, builder) {
		const next = !!(precalc && !this.endless);
		const source = next && gridSource ? gridSource : null;
		/* inherit the requested builder from the borrowed source even when the
		 * law itself is off (the periodic chain shares grids without precalc),
		 * unless the caller states one explicitly */
		const nextBuilder = builder === 'gpu' ||
			(builder === undefined && gridSource && gridSource.precalcBuilder === 'gpu') ? 'gpu' : 'cpu';
		for (let owner = source; owner; owner = owner.precalcSource_) {
			if (owner === this) throw new Error('GravitySim: cyclic precalc source');
		}
		if (this.precalc === next && this.precalcSource_ === source &&
			this.precalcBuilder === nextBuilder) return;
		this.invalidatePrecalc(true);
		this.precalc = next;
		this.precalcBuilder = nextBuilder;
		this.precalcSource_ = source;
		this.routeActive = false;
		this.predCount = 0;
	};

	GravitySim.prototype.invalidatePrecalc = function (dropSource) {
		this.precalcGrid_ = null;
		this.precalcJob_ = null;
		this.precalcRevision_++;
		if (dropSource) this.precalcSource_ = null;
		if (!this.precalc) return;
		this.routeActive = false;
		this.predCount = 0;
	};

	GravitySim.prototype.precalcGrid = function () {
		if (!this.precalc || this.periodic || this.endless || !this.fieldStatic) return null;
		if (this.precalcSource_ && this.precalcGrid_ !== this.precalcSource_.precalcGrid()) return null;
		return this.precalcGrid_;
	};

	/* the grid geometry this sim's precalc law builds or adopts (the flight
	 * area, not the field box), or null when the law does not apply (off,
	 * periodic, moving). Cache-key identity only — the grid itself is built
	 * by preparePrecalc. Cached per geometry: world size and topology are the
	 * only inputs, and cache keys read it on hot trace paths. */
	GravitySim.prototype.precalcGeometry = function () {
		if (!this.precalc || this.periodic || this.endless || !this.fieldStatic) return null;
		if (!this._precalcGeom) {
			this._precalcGeom = GravityGrid.gridFor(
				this.worldW + 2 * this.padX, this.worldH + 2 * this.padY);
		}
		return this._precalcGeom;
	};

	/* drain a sim's budgeted grid build/adoption to readiness. A no-op when the
	 * grid is already ready or the law does not apply. Setup callers (probes,
	 * fleet sims) call this once after installing their field, so the first
	 * physics query never races a half-built snapshot. */
	GravitySim.readyPrecalc = function (sim, maxCells = 8192, budgetMs = 4) {
		if (!sim.precalc || sim.periodic || sim.endless || !sim.fieldStatic) return true;
		let guard = 0;
		while (!sim.preparePrecalc(maxCells, budgetMs)) {
			if (++guard > 100000) throw new Error('GravitySim: precalc build did not finish');
		}
		return true;
	};

	/* ── budgeted readiness (0.8.10 browser stage) ── one shared wall-clock
	 * deadline for every grid prepared inside a scope. The page's frame pump
	 * and the sliced seat search open a scope; headless setup never does, so
	 * outside a scope tryReadyPrecalc drains exactly like readyPrecalc and
	 * every synchronous result is unchanged. Inside a scope each call spends
	 * what is left of the shared deadline, but always at least
	 * PRECALC_MIN_SLICE_MS, so a caller that restarts after a pause always
	 * makes progress, even when earlier work used up the frame. */
	let precalcDeadline = Infinity;
	const PRECALC_MIN_SLICE_MS = 1;
	const PRECALC_SLICE_CELLS = 1 << 30;

	GravitySim.PRECALC_MIN_SLICE_MS = PRECALC_MIN_SLICE_MS;

	/* run fn with a shared budget of budgetMs from now, measured on this
	 * module's clock (callers may run on another one, e.g. a test's fake
	 * clock); nested scopes keep the tighter deadline and restore the outer.
	 * A non-finite or NaN budget opens no scope. */
	GravitySim.withPrecalcBudget = function (budgetMs, fn) {
		if (!Number.isFinite(budgetMs)) return fn();
		const outer = precalcDeadline;
		const deadline = performance.now() + Math.max(0, budgetMs);
		precalcDeadline = deadline < outer ? deadline : outer;
		try {
			return fn();
		} finally {
			precalcDeadline = outer;
		}
	};

	/* true while a budgeted scope is open: callers that can pause may */
	GravitySim.precalcBudgeted = function () {
		return precalcDeadline !== Infinity;
	};

	/* one budgeted slice toward readiness. True when no grid is needed or
	 * the snapshot is ready; false keeps the job (and its progress) for the
	 * next call. Outside a scope this drains, so it never returns false. */
	GravitySim.tryReadyPrecalc = function (sim) {
		if (!sim.precalc || sim.periodic || sim.endless || !sim.fieldStatic) return true;
		if (precalcDeadline === Infinity) return GravitySim.readyPrecalc(sim);
		const left = precalcDeadline - performance.now();
		return sim.preparePrecalc(PRECALC_SLICE_CELLS,
			left > PRECALC_MIN_SLICE_MS ? left : PRECALC_MIN_SLICE_MS);
	};

	/* drop an unfinished build without touching an adopted snapshot: a
	 * cancelled preparation (restart, abandoned planning) frees its buffers
	 * and the next preparation starts from the field installed then */
	GravitySim.prototype.cancelPrecalc = function () {
		if (!this.precalcJob_) return false;
		this.precalcJob_ = null;
		return true;
	};

	/* readiness in [0, 1] for loading feedback: 1 when no grid is needed or
	 * it is ready, the build fraction of this sim's (or its candidate
	 * source's) running job otherwise, 0 before any slice ran */
	GravitySim.prototype.precalcProgress = function () {
		if (!this.precalc || this.periodic || this.endless || !this.fieldStatic) return 1;
		if (this.precalcGrid()) return 1;
		let job = this.precalcJob_;
		for (let owner = this.precalcSource_; !job && owner; owner = owner.precalcSource_) {
			if (owner.precalcGrid() && this.precalcMatches(owner)) return 1;
			job = owner.precalcJob_;
		}
		return job ? job.completedCells / job.totalCells : 0;
	};

	GravitySim.prototype.precalcMatches = function (source) {
		if (!source.precalc || source.periodic || !source.fieldStatic ||
			source.precalcBuilder !== this.precalcBuilder ||
			source.worldW !== this.worldW || source.worldH !== this.worldH ||
			source.bodyCount !== this.bodyCount) return false;
		for (let i = 0; i < this.bodyCount; i++) {
			if (source.bodyX[i] !== this.bodyX[i] || source.bodyY[i] !== this.bodyY[i] ||
				source.strength[i] !== this.strength[i]) return false;
		}
		return true;
	};

	/* true also means no grid is needed (off, periodic, moving). Setup callers
	 * keep slicing until ready, then permit launch, prediction and painting. */
	GravitySim.prototype.preparePrecalc = function (maxCells = 8192, budgetMs = 4) {
		if (!this.precalc || this.periodic || this.endless || !this.fieldStatic) return true;
		if (this.precalcGrid()) return true;
		if (this.precalcGrid_) this.invalidatePrecalc(false);
		const source = this.precalcSource_;
		if (source && this.precalcMatches(source)) {
			if (!source.preparePrecalc(maxCells, budgetMs)) return false;
			this.precalcGrid_ = source.precalcGrid();
			return true;
		}
		this.precalcSource_ = null;
		this.precalcGrid_ = null;
		if (!this.precalcJob_) {
			this.precalcJob_ = GravityGrid.createJob({
				worldW: this.worldW + 2 * this.padX,
				worldH: this.worldH + 2 * this.padY,
				minX: -this.padX, minY: -this.padY,
				xs: this.bodyX, ys: this.bodyY, strengths: this.strength,
				count: this.bodyCount, fieldRevision: this.precalcRevision_,
				builder: this.precalcBuilder
			});
			this.precalcBuilds++;
		}
		const snapshot = this.precalcJob_.step(maxCells, budgetMs);
		if (!snapshot) return false;
		this.precalcGrid_ = snapshot;
		this.precalcJob_ = null;
		return true;
	};

	GravitySim.prototype.requirePrecalcGrid = function () {
		const snapshot = this.precalcGrid();
		if (!snapshot) throw new Error('GravitySim: precalc field not ready; call preparePrecalc before physics');
		return snapshot;
	};

	/* how far the gravity centres moved since the last prediction snapshot, in px */
	GravitySim.prototype.fieldDrift = function () {
		if (this.predCount < 2) return 0;
		if (this.predBodyCount !== this.bodyCount) return Infinity;
		let worst = 0;
		const W = this.worldW, H = this.worldH;
		for (let i = 0; i < this.bodyCount; i++) {
			let dx = this.bodyX[i] - this.predBodyX[i];
			let dy = this.bodyY[i] - this.predBodyY[i];
			/* equivalent seam positions report a small drift, not ~W */
			if (this.periodic) { dx = GravityFFT.minImage(dx, W); dy = GravityFFT.minImage(dy, H); }
			const d = Math.sqrt(dx * dx + dy * dy);
			if (d > worst) worst = d;
		}
		return worst;
	};

	/* ── career launch gate ── attachCareer, pads and ship, launch energy, speed and burn limits */

	/*
	 * With a launch network the vessel fires only from the pad it sits on. Every
	 * rail gate (the drag ceiling, the launch button, the launch book) reads this
	 * pair, so the page points it at the selected player's ship and network: a
	 * career company's sim knows only its own landing.
	 */
	GravitySim.prototype.attachCareer = function (career) {
		this.pads = career.launchPads;
		this.ship = career.ship;
		this.syncCollector();
	};

	GravitySim.prototype.canLaunchFrom = function (planet) {
		const limit = this.planetCount > 0 ? this.planetCount : this.bodyCount;
		if (planet < 0 || planet >= limit) return false;
		if (this.landedBody >= 0 && planet !== this.landedBody) return false;
		if (this.pads === null) return true;
		return this.landedBody === planet && this.pads[planet].catapult !== null;
	};

	GravitySim.prototype.setLaunchNetwork = function (pads, ship) {
		this.pads = pads;
		this.ship = ship;
		this.syncCollector();
	};

	/* kWh the pad battery spends on a launch at `speed`; 0 without a network */
	GravitySim.prototype.launchEnergy = function (planet, speed) {
		if (this.pads === null || this.pads[planet].catapult === null) return 0;
		return OrbitTech.launchEnergy(this.ship.mass, this.pads[planet].catapult, speed);
	};

	/* The rail's force and remaining charge are the only career launch ceiling;
	 * SPEED_MAX is retained solely for non-career aim controls. */
	GravitySim.prototype.speedLimit = function (planet) {
		if (this.pads === null) return SPEED_MAX;
		const pad = this.pads[planet];
		if (pad.catapult === null) return 0;
		const free = pad.chargeKwh - pad.reservedKwh;
		const limit = OrbitTech.speedLimit(free, this.ship.mass, pad.catapult, this.forceScale);
		return this.removeSpeedCeiling || limit <= SPEED_MAX ? limit : SPEED_MAX;
	};

	GravitySim.prototype.canFire = function (planet, speed) {
		if (!this.canLaunchFrom(planet)) return false;
		return speed >= 0 && speed <= this.speedLimit(planet) + 1e-9;
	};

	/* largest single in-flight Δv burn available right now; 0 when grounded or dry */
	GravitySim.prototype.burnLimit = function () {
		if (this.status !== STATUS_FLYING || this.liveSteps >= this.stepLimit) return 0;
		if (this.ship === null) return SPEED_MAX;
		const limit = OrbitTech.burnLimit(this.ship.fuelKg, this.ship.engine, this.ship.mass);
		return this.removeSpeedCeiling || limit <= SPEED_MAX ? limit : SPEED_MAX;
	};

	GravitySim.prototype.canBurn = function (dv) {
		return dv > 0 && dv <= this.burnLimit() + 1e-9;
	};

	/* ── field sampling & visits ── fieldAt, scales, relocate, system marks and inside tests */

	/* 0.8.25 endless: density-contrast gravity from the deterministic chunk
	 * hierarchy. fieldAtEndless runs EndlessWorld's resumable Chebyshev-shell
	 * query to its tail/change convergence, using the compact typed-root LOD
	 * evaluator and per-root reference-sheet compensation. A fixed root window
	 * would make the field depend on a source cutoff; the convergence rule is
	 * the boundary condition instead. ENDLESS_GRAVITY_SCALE lifts the
	 * normalized mass units to game-playable acceleration (the module's
	 * reference density is intentionally sparse); 1024 puts a mean chunk
	 * planet near a bounded map planet's strength, and the page builds the
	 * visible roster with the same constant so the live body loop and the
	 * hierarchy field read one law. */
	const ENDLESS_GRAVITY_SCALE = 1024;
	GravitySim.ENDLESS_GRAVITY_SCALE = ENDLESS_GRAVITY_SCALE;
	/* Far-correction refresh cadence in world units: how far a state may move
	 * from the point its held correction was sampled at. The converged shell
	 * query is deliberately more expensive than the old fixed 17×17 window,
	 * so live flight holds its correction over a short measured span instead
	 * of re-running the query at every Euler step. At 64 units the worst
	 * measured held drift on the deterministic fixtures is ~0.11 px/s²; route
	 * traces use 192 units (~0.35 px/s²) and still fit their slice budget.
	 * A refresh is exact at the state where it fires, and a roster rebuild
	 * invalidates the correction immediately, so a slide never injects a
	 * force jump. */
	const ENDLESS_FAR_SPAN_LIVE = 64;
	const ENDLESS_FAR_SPAN_TRACE = 192;
	/* Roots evaluated per resumable query step. This is a work-deferral budget,
	 * not a source cutoff: fieldAtEndless keeps stepping the same deterministic
	 * shell query until its tail/change rule converges, so a smaller budget
	 * changes only how many loop iterations it takes, never the field or the
	 * shell radius at which convergence is declared (0.8.25 §0.4). */
	const ENDLESS_SOURCE_BUDGET = 256;
	const ENDLESS_QUERY_ROOT_LIMIT = 100000;
	/* Optional test hook: set GravitySim.__fieldStats = { calls: 0, roots: 0 }
	 * before a run to count converged field queries and evaluated roots. It
	 * never changes the field; acceptance tests use it to prove that a source
	 * budget changes only the step size, not the convergence cutoff. */
	GravitySim.ENDLESS_FAR_SPAN_LIVE = ENDLESS_FAR_SPAN_LIVE;
	GravitySim.ENDLESS_FAR_SPAN_TRACE = ENDLESS_FAR_SPAN_TRACE;
	GravitySim.ENDLESS_SOURCE_BUDGET = ENDLESS_SOURCE_BUDGET;
	GravitySim.prototype.fieldAtEndless = function (x, y, out, rootBudget) {
		const EW = EndlessWorld;
		const RS = EW.ROOT_SIZE;
		const qRootX = Math.floor(x / RS);
		const qRootY = Math.floor(y / RS);
		const qLocalX = x - qRootX * RS;
		const qLocalY = y - qRootY * RS;
		const opts = this.endlessFieldOptions;
		opts.gravityScale = this.gravityScale * ENDLESS_GRAVITY_SCALE;
		const budget = Number.isInteger(rootBudget) && rootBudget > 0
			? rootBudget : ENDLESS_SOURCE_BUDGET;
		const query = EW.createFieldQuery(this.endlessSeed, qRootX, qRootY,
			qLocalX, qLocalY, {
				gravityScale: opts.gravityScale,
				softening: opts.softening,
				/* the plan's tail tolerance is in the hierarchy's own field
				 * units; the live field is multiplied by the same gravity
				 * scale, so scale the convergence bound with it instead of
				 * silently tightening it by 1024× and never converging */
				tolerance: EW.DEFAULT_TAIL_TOLERANCE * opts.gravityScale
			});
		while (!query.done) {
			query.step(budget);
			if (query.rootsProcessed > ENDLESS_QUERY_ROOT_LIMIT) {
				throw new RangeError('GravitySim: endless field query did not converge');
			}
		}
		out.ax = query.fieldX;
		out.ay = query.fieldY;
		if (GravitySim.__fieldStats) {
			GravitySim.__fieldStats.calls++;
			GravitySim.__fieldStats.roots += query.rootsProcessed;
		}
		return out;
	};

	/* gravitational acceleration (px/s²) at world point (x, y) into `out` */
	GravitySim.prototype.fieldAt = function (x, y, out) {
		if (this.endless && this.fieldStatic) return this.fieldAtEndless(x, y, out);
		/* periodic static field: sample the pre-solved immutable grid (the g
		 * field slider and refreshes never re-solve — scale is applied here). */
		if (this.periodic && this.fieldStatic) {
			const snap = this.ensurePeriodicGrid();
			snap.sample(x, y, this.gravityScale, out);
			return out;
		}
		if (this.precalc && !this.periodic && !this.endless && this.fieldStatic) {
			/* the mask fog's wrapped truth wins while a prediction sim carries
			 * it (0.8.22 §3); the live sim never sets one */
			const snap = this.maskedGrid_ || this.requirePrecalcGrid();
			return snap.sample(x, y, this.gravityScale, out);
		}
		const px = this.bodyX;
		const py = this.bodyY;
		const strength = this.strength;
		const count = this.bodyCount;
		const periodic = this.periodic;
		const mu = MU * this.gravityScale * (periodic ? GravityFFT.PERIODIC_STRENGTH : 1);
		const W = this.worldW, H = this.worldH;
		const halfW = W * 0.5, halfH = H * 0.5;
		let ax = 0;
		let ay = 0;
		for (let i = 0; i < count; i++) {
			const s = strength[i];
			if (s === 0) continue;
			let dx = px[i] - x;
			let dy = py[i] - y;
			/* moving periodic sources keep the direct minimum-image sum with
			 * PERIODIC_STRENGTH and half-world Nyquist tie zeroing */
			if (periodic) {
				dx = GravityFFT.minImage(dx, W);
				dy = GravityFFT.minImage(dy, H);
				const inv = 1 / (dx * dx + dy * dy + SOFT2);
				const a = mu * s * inv * Math.sqrt(inv);
				if (dx !== -halfW) ax += dx * a;
				if (dy !== -halfH) ay += dy * a;
			} else {
				const inv = 1 / (dx * dx + dy * dy + SOFT2);
				const a = mu * s * inv * Math.sqrt(inv);
				ax += dx * a;
				ay += dy * a;
			}
		}
		out.ax = ax;
		out.ay = ay;
		return out;
	};

	/* experimental world knobs; both 1 = the plain game */
	GravitySim.prototype.setScales = function (gravityScale, forceScale) {
		this.gravityScale = gravityScale;
		this.forceScale = forceScale;
	};

	/* puts the idle vessel on `planet` (career start, evacuation); visits are kept */
	GravitySim.prototype.relocate = function (planet) {
		this.status = STATUS_IDLE;
		this.origin = NO_BODY;
		this.endReason = END_OPEN;
		this.endBody = NO_BODY;
		this.landedBody = planet;
		this.trailCount = 0;
		this.trailStride = TRAIL_STRIDE;
		this.predCount = 0;
		this.routeActive = false;
	};

	/* ── 0.8.0+ proximity index ── flat 64×64 CSR tables (torus in periodic,
	 * clamped AABB in classic; disabled in endless) for active impact discs and
	 * system ellipses so per-step proximity checks (impact / stepInsideAt /
	 * markSystemsAt / atmosphereDensity) touch 0 planets in open space and only
	 * covering planets near wells. Builds once per setPlanets / setPlanetMask /
	 * setAtmosphere / setWorldSize / topology switch and reuses typed buffers,
	 * so the hot path allocates nothing.
	 *
	 * Correctness: each active planet i is splatted in ascending index order
	 * into every cell within its reach (+ IDX_EPS for ULP safety, and
	 * + IDX_SYS_STEP_PAD on system discs so a continuous step exiting an
	 * ellipse visits that cell and clears prevInside[i] = 0). Ascending order
	 * preserves lowest-index impact ties, enteredOut order, and IEEE-754
	 * atmosphere-density summation order bit-identically to the brute loop. */

	function buildDiscCSR(px, py, count, mask, radii, W, H, cellStart, prevIds) {
		const invW = IDX_GRID / W, invH = IDX_GRID / H;
		const cellW = W / IDX_GRID, cellH = H / IDX_GRID;
		const halfW = cellW * 0.5, halfH = cellH * 0.5;
		idxCursorScratch.fill(0);
		for (let i = 0; i < count; i++) {
			if (mask && !mask[i]) continue;
			const r0 = radii[i];
			if (!(r0 > 0)) continue;
			const reach = r0 + IDX_EPS;
			const reach2 = reach * reach;
			const cxp = px[i] - W * Math.floor(px[i] / W);
			const cyp = py[i] - H * Math.floor(py[i] / H);
			let ix0 = 0, spanX = IDX_GRID;
			if (reach * 2 < W) {
				ix0 = Math.floor((cxp - reach) * invW);
				spanX = Math.floor((cxp + reach) * invW) - ix0 + 1;
				if (spanX > IDX_GRID) spanX = IDX_GRID;
			}
			let iy0 = 0, spanY = IDX_GRID;
			if (reach * 2 < H) {
				iy0 = Math.floor((cyp - reach) * invH);
				spanY = Math.floor((cyp + reach) * invH) - iy0 + 1;
				if (spanY > IDX_GRID) spanY = IDX_GRID;
			}
			for (let ky = 0; ky < spanY; ky++) {
				const cy = (iy0 + ky) & IDX_MASK;
				let dyBox = Math.abs(GravityFFT.minImage((cy + 0.5) * cellH - cyp, H)) - halfH;
				if (dyBox < 0) dyBox = 0;
				const dy2 = dyBox * dyBox;
				if (dy2 > reach2) continue;
				const row = cy << IDX_BITS;
				for (let kx = 0; kx < spanX; kx++) {
					const cx = (ix0 + kx) & IDX_MASK;
					let dxBox = Math.abs(GravityFFT.minImage((cx + 0.5) * cellW - cxp, W)) - halfW;
					if (dxBox < 0) dxBox = 0;
					if (dxBox * dxBox + dy2 <= reach2) idxCursorScratch[row | cx] += 1;
				}
			}
		}
		let total = 0;
		for (let c = 0; c < IDX_CELLS; c++) {
			cellStart[c] = total;
			total += idxCursorScratch[c];
			idxCursorScratch[c] = cellStart[c];
		}
		cellStart[IDX_CELLS] = total;
		const outIds = prevIds && prevIds.length >= total
			? prevIds : new Uint16Array(Math.max(64, total));
		for (let i = 0; i < count; i++) {
			if (mask && !mask[i]) continue;
			const r0 = radii[i];
			if (!(r0 > 0)) continue;
			const reach = r0 + IDX_EPS;
			const reach2 = reach * reach;
			const cxp = px[i] - W * Math.floor(px[i] / W);
			const cyp = py[i] - H * Math.floor(py[i] / H);
			let ix0 = 0, spanX = IDX_GRID;
			if (reach * 2 < W) {
				ix0 = Math.floor((cxp - reach) * invW);
				spanX = Math.floor((cxp + reach) * invW) - ix0 + 1;
				if (spanX > IDX_GRID) spanX = IDX_GRID;
			}
			let iy0 = 0, spanY = IDX_GRID;
			if (reach * 2 < H) {
				iy0 = Math.floor((cyp - reach) * invH);
				spanY = Math.floor((cyp + reach) * invH) - iy0 + 1;
				if (spanY > IDX_GRID) spanY = IDX_GRID;
			}
			for (let ky = 0; ky < spanY; ky++) {
				const cy = (iy0 + ky) & IDX_MASK;
				let dyBox = Math.abs(GravityFFT.minImage((cy + 0.5) * cellH - cyp, H)) - halfH;
				if (dyBox < 0) dyBox = 0;
				const dy2 = dyBox * dyBox;
				if (dy2 > reach2) continue;
				const row = cy << IDX_BITS;
				for (let kx = 0; kx < spanX; kx++) {
					const cx = (ix0 + kx) & IDX_MASK;
					let dxBox = Math.abs(GravityFFT.minImage((cx + 0.5) * cellW - cxp, W)) - halfW;
					if (dxBox < 0) dxBox = 0;
					if (dxBox * dxBox + dy2 <= reach2) {
						outIds[idxCursorScratch[row | cx]++] = i;
					}
				}
			}
		}
		return outIds;
	}

	function buildDiscCSRBox(px, py, count, mask, radii, minX, minY, spanW, spanH, cellStart, prevIds) {
		const invW = IDX_GRID / spanW, invH = IDX_GRID / spanH;
		const cellW = spanW / IDX_GRID, cellH = spanH / IDX_GRID;
		const halfW = cellW * 0.5, halfH = cellH * 0.5;
		const eps = Math.max(IDX_EPS, (spanW + spanH) * 1e-9);
		idxCursorScratch.fill(0);
		for (let i = 0; i < count; i++) {
			if (mask && !mask[i]) continue;
			const r0 = radii[i];
			if (!(r0 > 0)) continue;
			const reach = r0 + eps;
			const reach2 = reach * reach;
			const cxp = px[i] - minX;
			const cyp = py[i] - minY;
			let ix0 = Math.floor((cxp - reach) * invW);
			let ix1 = Math.floor((cxp + reach) * invW);
			if (ix0 < 0) ix0 = 0;
			if (ix1 >= IDX_GRID) ix1 = IDX_GRID - 1;
			let iy0 = Math.floor((cyp - reach) * invH);
			let iy1 = Math.floor((cyp + reach) * invH);
			if (iy0 < 0) iy0 = 0;
			if (iy1 >= IDX_GRID) iy1 = IDX_GRID - 1;
			for (let cy = iy0; cy <= iy1; cy++) {
				let dyBox = Math.abs((cy + 0.5) * cellH - cyp) - halfH;
				if (dyBox < 0) dyBox = 0;
				const dy2 = dyBox * dyBox;
				if (dy2 > reach2) continue;
				const row = cy << IDX_BITS;
				for (let cx = ix0; cx <= ix1; cx++) {
					let dxBox = Math.abs((cx + 0.5) * cellW - cxp) - halfW;
					if (dxBox < 0) dxBox = 0;
					if (dxBox * dxBox + dy2 <= reach2) idxCursorScratch[row | cx] += 1;
				}
			}
		}
		let total = 0;
		for (let c = 0; c < IDX_CELLS; c++) {
			cellStart[c] = total;
			total += idxCursorScratch[c];
			idxCursorScratch[c] = cellStart[c];
		}
		cellStart[IDX_CELLS] = total;
		const outIds = prevIds && prevIds.length >= total
			? prevIds : new Uint16Array(Math.max(64, total));
		for (let i = 0; i < count; i++) {
			if (mask && !mask[i]) continue;
			const r0 = radii[i];
			if (!(r0 > 0)) continue;
			const reach = r0 + eps;
			const reach2 = reach * reach;
			const cxp = px[i] - minX;
			const cyp = py[i] - minY;
			let ix0 = Math.floor((cxp - reach) * invW);
			let ix1 = Math.floor((cxp + reach) * invW);
			if (ix0 < 0) ix0 = 0;
			if (ix1 >= IDX_GRID) ix1 = IDX_GRID - 1;
			let iy0 = Math.floor((cyp - reach) * invH);
			let iy1 = Math.floor((cyp + reach) * invH);
			if (iy0 < 0) iy0 = 0;
			if (iy1 >= IDX_GRID) iy1 = IDX_GRID - 1;
			for (let cy = iy0; cy <= iy1; cy++) {
				let dyBox = Math.abs((cy + 0.5) * cellH - cyp) - halfH;
				if (dyBox < 0) dyBox = 0;
				const dy2 = dyBox * dyBox;
				if (dy2 > reach2) continue;
				const row = cy << IDX_BITS;
				for (let cx = ix0; cx <= ix1; cx++) {
					let dxBox = Math.abs((cx + 0.5) * cellW - cxp) - halfW;
					if (dxBox < 0) dxBox = 0;
					if (dxBox * dxBox + dy2 <= reach2) {
						outIds[idxCursorScratch[row | cx]++] = i;
					}
				}
			}
		}
		return outIds;
	}

	GravitySim.prototype.buildPlanetIndex = function () {
		const W = this.worldW, H = this.worldH;
		const count = this.planetCount;
		const periodic = this.periodic;
		if (this.endless || count <= 0 || !(W > 0) || !(H > 0) ||
			!this.planetX || !this.planetY || !this.planetR) {
			this.planetIndexValid = false;
			this._lastInsideRef = null;
			return;
		}
		if (!this.impCellStart) this.impCellStart = new Int32Array(IDX_CELLS + 1);
		if (!this.sysCellStart) this.sysCellStart = new Int32Array(IDX_CELLS + 1);
		if (idxRadiiScratch.length < count) idxRadiiScratch = new Float64Array(count);
		for (let i = 0; i < count; i++) idxRadiiScratch[i] = this.planetR[i] + CARGO_R;
		if (periodic) {
			this.impCellIds = buildDiscCSR(this.planetX, this.planetY, count, this.planetMask,
				idxRadiiScratch, W, H, this.impCellStart, this.impCellIds);
			for (let i = 0; i < count; i++) {
				idxRadiiScratch[i] = Math.sqrt(this.sysBoundR2[i]) + IDX_SYS_STEP_PAD;
				if (this.atmosR && this.atmosR[i] + IDX_EPS > idxRadiiScratch[i]) {
					idxRadiiScratch[i] = this.atmosR[i] + IDX_EPS;
				}
			}
			this.sysCellIds = buildDiscCSR(this.planetX, this.planetY, count, this.planetMask,
				idxRadiiScratch, W, H, this.sysCellStart, this.sysCellIds);
			this.idxMinX = 0;
			this.idxMinY = 0;
			this.idxInvW = IDX_GRID / W;
			this.idxInvH = IDX_GRID / H;
		} else {
			const px = this.planetX, py = this.planetY, mask = this.planetMask;
			const atmosR = this.atmosR;
			let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
			for (let i = 0; i < count; i++) {
				if (mask && !mask[i]) continue;
				let r = idxRadiiScratch[i];
				const sr = Math.sqrt(this.sysBoundR2[i]) + IDX_SYS_STEP_PAD;
				if (sr > r) r = sr;
				if (atmosR && atmosR[i] + IDX_EPS > r) r = atmosR[i] + IDX_EPS;
				if (!(r > 0)) continue;
				r += IDX_EPS;
				if (px[i] - r < minX) minX = px[i] - r;
				if (px[i] + r > maxX) maxX = px[i] + r;
				if (py[i] - r < minY) minY = py[i] - r;
				if (py[i] + r > maxY) maxY = py[i] + r;
			}
			if (!(maxX > minX) || !(maxY > minY)) {
				this.planetIndexValid = false;
				this._lastInsideRef = null;
				return;
			}
			const padX = Math.max(1, (maxX - minX) * 1e-6);
			const padY = Math.max(1, (maxY - minY) * 1e-6);
			minX -= padX; maxX += padX;
			minY -= padY; maxY += padY;
			const spanW = maxX - minX, spanH = maxY - minY;
			this.impCellIds = buildDiscCSRBox(px, py, count, mask, idxRadiiScratch,
				minX, minY, spanW, spanH, this.impCellStart, this.impCellIds);
			for (let i = 0; i < count; i++) {
				let sr = Math.sqrt(this.sysBoundR2[i]) + IDX_SYS_STEP_PAD;
				if (atmosR && atmosR[i] + IDX_EPS > sr) sr = atmosR[i] + IDX_EPS;
				idxRadiiScratch[i] = sr;
			}
			this.sysCellIds = buildDiscCSRBox(px, py, count, mask, idxRadiiScratch,
				minX, minY, spanW, spanH, this.sysCellStart, this.sysCellIds);
			this.idxMinX = minX;
			this.idxMinY = minY;
			this.idxInvW = IDX_GRID / spanW;
			this.idxInvH = IDX_GRID / spanH;
		}
		this._lastInsideRef = null;
		this.planetIndexValid = true;
	};

	GravitySim.prototype.markSystemsAt = function (x, y, mask) {
		this.syncObsReach();
		const count = this.planetCount;
		if (count === 0 || (!this.periodic && this.beyondPlanets(x, y))) return 0;
		const periodic = this.periodic;
		const W = this.worldW, H = this.worldH;
		if (this.planetIndexValid) {
			let cell;
			if (periodic) {
				cell = ((Math.floor(y * this.idxInvH) & IDX_MASK) << IDX_BITS) |
					(Math.floor(x * this.idxInvW) & IDX_MASK);
			} else {
				const cx = Math.floor((x - this.idxMinX) * this.idxInvW);
				const cy = Math.floor((y - this.idxMinY) * this.idxInvH);
				if (!(cx >= 0 && cx < IDX_GRID && cy >= 0 && cy < IDX_GRID)) return 0;
				cell = (cy << IDX_BITS) | cx;
			}
			const start = this.sysCellStart[cell];
			const end = this.sysCellStart[cell + 1];
			if (start === end) return 0;
			const ids = this.sysCellIds;
			const px = this.planetX, py = this.planetY, bound = this.sysBoundR2;
			const cos = this.sysCos, sin = this.sysSin, invRX = this.sysInvRX, invRY = this.sysInvRY;
			const scale2 = this.sysScale2;
			let added = 0;
			for (let j = start; j < end; j++) {
				const i = ids[j];
				if ((this.planetMask && !this.planetMask[i]) || mask[i]) continue;
				let dx = x - px[i];
				let dy = y - py[i];
				if (periodic) { dx = GravityFFT.minImage(dx, W); dy = GravityFFT.minImage(dy, H); }
				if (dx * dx + dy * dy > bound[i]) continue;
				const u = (dx * cos[i] + dy * sin[i]) * invRX[i];
				const v = (-dx * sin[i] + dy * cos[i]) * invRY[i];
				if (u * u + v * v <= scale2[i]) {
					mask[i] = 1;
					added += 1;
				}
			}
			return added;
		}
		const px = this.planetX;
		const py = this.planetY;
		const bound = this.sysBoundR2;
		const cos = this.sysCos;
		const sin = this.sysSin;
		const invRX = this.sysInvRX;
		const invRY = this.sysInvRY;
		const scale2 = this.sysScale2;
		let added = 0;
		for (let i = 0; i < count; i++) {
			if (this.planetMask && !this.planetMask[i]) continue;
			if (mask[i]) continue;
			let dx = x - px[i];
			let dy = y - py[i];
			/* a toroidal ellipse straddles the seam, so use the nearest image */
			if (this.periodic) { dx = GravityFFT.minImage(dx, W); dy = GravityFFT.minImage(dy, H); }
			if (dx * dx + dy * dy > bound[i]) continue;
			const u = (dx * cos[i] + dy * sin[i]) * invRX[i];
			const v = (-dx * sin[i] + dy * cos[i]) * invRY[i];
			if (u * u + v * v <= scale2[i]) {
				mask[i] = 1;
				added += 1;
			}
		}
		return added;
	};

	/*
	 * Updates `prevInside` in place for (x, y) and writes newly entered planet
	 * indices into `enteredOut`, returning the number of entries on this step.
	 */
	GravitySim.prototype.stepInsideAt = function (x, y, prevInside, enteredOut) {
		this.syncObsReach();
		const count = this.planetCount;
		if (count === 0) return 0;
		if (!this.periodic && this.beyondPlanets(x, y)) {
			prevInside.fill(0, 0, count);
			return 0;
		}
		const periodic = this.periodic;
		const W = this.worldW, H = this.worldH;
		if (this.planetIndexValid) {
			let cell;
			if (periodic) {
				cell = ((Math.floor(y * this.idxInvH) & IDX_MASK) << IDX_BITS) |
					(Math.floor(x * this.idxInvW) & IDX_MASK);
			} else {
				const cx = Math.floor((x - this.idxMinX) * this.idxInvW);
				const cy = Math.floor((y - this.idxMinY) * this.idxInvH);
				if (!(cx >= 0 && cx < IDX_GRID && cy >= 0 && cy < IDX_GRID)) {
					prevInside.fill(0, 0, count);
					this._lastInsideRef = prevInside;
					this._lastInsideX = x;
					this._lastInsideY = y;
					return 0;
				}
				cell = (cy << IDX_BITS) | cx;
			}
			const px = this.planetX, py = this.planetY, bound = this.sysBoundR2;
			const cos = this.sysCos, sin = this.sysSin, invRX = this.sysInvRX, invRY = this.sysInvRY;
			const scale2 = this.sysScale2;
			const jx = x - this._lastInsideX;
			const jy = y - this._lastInsideY;
			if (this._lastInsideRef !== prevInside ||
				!(jx >= -IDX_STEP_JUMP && jx <= IDX_STEP_JUMP &&
				  jy >= -IDX_STEP_JUMP && jy <= IDX_STEP_JUMP)) {
				const pmask = this.planetMask;
				for (let p = 0; p < count; p++) {
					if (!prevInside[p]) continue;
					if (pmask && !pmask[p]) { prevInside[p] = 0; continue; }
					let dx = x - px[p];
					let dy = y - py[p];
					if (periodic) { dx = GravityFFT.minImage(dx, W); dy = GravityFFT.minImage(dy, H); }
					if (dx * dx + dy * dy > bound[p]) { prevInside[p] = 0; continue; }
					const u = (dx * cos[p] + dy * sin[p]) * invRX[p];
					const v = (-dx * sin[p] + dy * cos[p]) * invRY[p];
					if (u * u + v * v > scale2[p]) prevInside[p] = 0;
				}
			}
			this._lastInsideRef = prevInside;
			this._lastInsideX = x;
			this._lastInsideY = y;
			const start = this.sysCellStart[cell];
			const end = this.sysCellStart[cell + 1];
			if (start === end) return 0;
			const ids = this.sysCellIds;
			let entered = 0;
			for (let j = start; j < end; j++) {
				const i = ids[j];
				if (this.planetMask && !this.planetMask[i]) { prevInside[i] = 0; continue; }
				let dx = x - px[i];
				let dy = y - py[i];
				if (periodic) { dx = GravityFFT.minImage(dx, W); dy = GravityFFT.minImage(dy, H); }
				if (dx * dx + dy * dy > bound[i]) { prevInside[i] = 0; continue; }
				const u = (dx * cos[i] + dy * sin[i]) * invRX[i];
				const v = (-dx * sin[i] + dy * cos[i]) * invRY[i];
				const inside = u * u + v * v <= scale2[i] ? 1 : 0;
				if (inside && !prevInside[i]) {
					enteredOut[entered] = i;
					entered += 1;
				}
				prevInside[i] = inside;
			}
			return entered;
		}
		const px = this.planetX;
		const py = this.planetY;
		const bound = this.sysBoundR2;
		const cos = this.sysCos;
		const sin = this.sysSin;
		const invRX = this.sysInvRX;
		const invRY = this.sysInvRY;
		const scale2 = this.sysScale2;
		let entered = 0;
		for (let i = 0; i < count; i++) {
			if (this.planetMask && !this.planetMask[i]) {
				prevInside[i] = 0;
				continue;
			}
			let dx = x - px[i];
			let dy = y - py[i];
			/* a toroidal system's inside test uses the nearest image too */
			if (this.periodic) { dx = GravityFFT.minImage(dx, W); dy = GravityFFT.minImage(dy, H); }
			if (dx * dx + dy * dy > bound[i]) {
				prevInside[i] = 0;
				continue;
			}
			const u = (dx * cos[i] + dy * sin[i]) * invRX[i];
			const v = (-dx * sin[i] + dy * cos[i]) * invRY[i];
			const inside = u * u + v * v <= scale2[i] ? 1 : 0;
			if (inside && !prevInside[i]) {
				enteredOut[entered] = i;
				entered += 1;
			}
			prevInside[i] = inside;
		}
		return entered;
	};

	/* ── flight physics ── strength, the drag map (speedAt/gripLength), advance, impact, edge, spawn */

	GravitySim.prototype.setStrength = function (body, value) {
		const clamped = value < STRENGTH_MIN ? STRENGTH_MIN
			: value > STRENGTH_MAX ? STRENGTH_MAX : value;
		if (clamped === this.strength[body]) return false;
		// A borrowing probe must not edit its owner through shared source arrays.
		if (this.precalcSource_) this.strength = this.strength.slice();
		this.strength[body] = clamped;
		this.invalidatePrecalc(true);
		if (this.periodic) this.invalidatePeriodic();
		return true;
	};

	GravitySim.prototype.resetField = function () {
		if (this.precalcSource_) this.strength = this.strength.slice();
		this.strength.fill(1);
		this.invalidatePrecalc(true);
		if (this.periodic) this.invalidatePeriodic();
	};

	/* drag length <-> speed over one full GRIP_MAX; `ceiling` is the pad's real
	 * fastest shot (or single-burn Δv cap when `floor` is 0), so a tighter cap
	 * compresses the whole range and every drag step gets finer */
	GravitySim.prototype.speedAt = function (length, ceiling, floor) {
		const low = floor === undefined ? SPEED_MIN : floor;
		const top = ceiling === undefined ? SPEED_MAX : ceiling;
		const span = top - low;
		let t = length / GRIP_MAX;
		if (t < 0) t = 0;
		else if (t > 1) t = 1;
		return span > 0 ? low + t * span : low;
	};

	GravitySim.prototype.gripLength = function (speed, ceiling, floor) {
		const low = floor === undefined ? SPEED_MIN : floor;
		const top = ceiling === undefined ? SPEED_MAX : ceiling;
		const span = top - low;
		let t = span > 0 ? (speed - low) / span : 1;
		if (t < 0) t = 0;
		else if (t > 1) t = 1;
		return t * GRIP_MAX;
	};

	/* ── atmosphere law (0.8.22 universal rule) ────────────────────────────
	 *
	 * How the gas density is read: `atmosR[p]` is the disc edge; density is 1
	 * at the planet core, 0 at the edge, linear in between:
	 *
	 *	d = 1 − r / atmosR[p]	  (0 outside the disc)
	 *
	 * The friction per second is `ATMOS_DRAG * Σd` (overlapping discs add
	 * their densities) — a full-density pass brakes `ATMOS_DRAG` px/s per
	 * second, a rim graze almost nothing, so the number in settings is the
	 * one strong brake and the profile supplies the gradient the old constant
	 * lacked. A fitted `FC-1` collector brakes `ATMOS_SCOOP_DRAG_MUL` times
	 * harder while it actually scoops (a ram scoop: the mouth catches the air
	 * the pump weighs), and nothing extra while ascending or when idle:
	 *
	 *	brake = ATMOS_DRAG · Σd · (collector && descending ? K : 1)
	 *
	 * `atmosDensity` scales every `d` before either reader sees it, so the
	 * practice's density knob thickens the gas itself: braking and the scoop
	 * move together, while the friction slider moves the brake alone.
	 *
	 * `descending` is the sign of the ship's closing speed on the disc it
	 * collects from (its nearest containing disc). Ascending never collects;
	 * a coasting dive fills the tank. The flag is symmetric for a fixed aim,
	 * so a prediction trace can reconstruct the exact same scoop (it has no
	 * ship, only the bool at its end), and the predicted landing's fuel can be
	 * priced from the trace (`routeFuelKg`).
	 *
	 * Both live in the shared step law, so live flight, prediction and every
	 * bot/helper probe trace identical physics.
	 */

	/* density-weighted gas of every containing disc at (x, y); returns the
	 * sum of densities (0 outside every disc) and leaves the nearest
	 * containing disc's body id and its inward speed on the sim scratch
	 * (`_gasBody`, `_gasInward`) for the scoop rule. The classic and periodic
	 * broadphase is the shared `sysCellIds` CSR (its splat radii cover every
	 * atmosphere disc); endless and unindexed sims loop the planet cores. Zero
	 * allocations.
	 *
	 * `scoopOnly` asks about the fuel-gas subset (`gasR`, or every disc when
	 * that subset is the whole sky): only the discs a ram scoop may fill from,
	 * whose inward speed is what the collector's descending gate reads. The
	 * brake always asks the whole air — a world that carries a sky but no fuel
	 * breathes on the ship and fills nothing. */
	GravitySim.prototype.atmosphereDensity = function (x, y, vx, vy, scoopOnly) {
		const atmosR = this.atmosR;
		if (atmosR === null) return 0;
		const gasR = scoopOnly ? this.gasR : null;
		const mask = this.planetMask;
		const px = this.planetX, py = this.planetY;
		const profiled = this.atmosProfile === ATMOS_PROFILE_SQUARED;
		/* the density scale (free-fly practice): one factor on every disc's
		 * gas, so the brake and the scoop stay the same law */
		const scale = this.atmosDensity;
		let sum = 0;
		let best = NO_BODY;
		let bestInward = 0;
		let bestDensity = -1;
		const periodic = this.periodic;
		if (this.planetIndexValid) {
			let cell;
			if (periodic) {
				cell = ((Math.floor(y * this.idxInvH) & IDX_MASK) << IDX_BITS) |
					(Math.floor(x * this.idxInvW) & IDX_MASK);
			} else {
				const cx = Math.floor((x - this.idxMinX) * this.idxInvW);
				const cy = Math.floor((y - this.idxMinY) * this.idxInvH);
				if (!(cx >= 0 && cx < IDX_GRID && cy >= 0 && cy < IDX_GRID)) {
					this._gasBody = NO_BODY;
					this._gasInward = 0;
					return 0;
				}
				cell = (cy << IDX_BITS) | cx;
			}
			const start = this.sysCellStart[cell];
			const end = this.sysCellStart[cell + 1];
			if (start === end) {
				this._gasBody = NO_BODY;
				this._gasInward = 0;
				return 0;
			}
			const ids = this.sysCellIds;
			const W = this.worldW, H = this.worldH;
			for (let j = start; j < end; j++) {
				const i = ids[j];
				if (mask && !mask[i]) continue;
				const r = atmosR[i];
				if (!(r > 0) || (gasR !== null && !(gasR[i] > 0))) continue;
				let dx = x - px[i];
				let dy = y - py[i];
				if (periodic) { dx = GravityFFT.minImage(dx, W); dy = GravityFFT.minImage(dy, H); }
				const d2 = dx * dx + dy * dy;
				if (!(d2 < r * r)) continue;
				const dist = Math.sqrt(d2);
				let d = 1 - dist / r;
				if (profiled) d *= d;
				d *= scale;
				sum += d;
				if (best === NO_BODY || d > bestDensity) {
					best = i;
					/* closing speed along the radius: positive when the ship
					 * moves toward the planet centre */
					const inward = dist > 0 ? -(vx * dx + vy * dy) / dist : 0;
					bestInward = inward;
					bestDensity = d;
				}
			}
			this._gasBody = best;
			this._gasInward = bestInward;
			return sum;
		}
		const W = this.worldW, H = this.worldH;
		for (let i = 0; i < this.planetCount; i++) {
			if (mask && !mask[i]) continue;
			const r = atmosR[i];
			if (!(r > 0) || (gasR !== null && !(gasR[i] > 0))) continue;
			let dx = x - px[i];
			let dy = y - py[i];
			if (this.periodic) {
				dx = GravityFFT.minImage(dx, W);
				dy = GravityFFT.minImage(dy, H);
			}
			const d2 = dx * dx + dy * dy;
			if (!(d2 < r * r)) continue;
			const dist = Math.sqrt(d2);
			let d = 1 - dist / r;
			if (profiled) d *= d;
			d *= scale;
			sum += d;
			if (best === NO_BODY || d > bestDensity) {
				best = i;
				const inward = dist > 0 ? -(vx * dx + vy * dy) / dist : 0;
				bestInward = inward;
				bestDensity = d;
			}
		}
		this._gasBody = best;
		this._gasInward = bestInward;
		return sum;
	};

	/* kept for the probes and tests that only ask "is this point in gas?" */
	GravitySim.prototype.atmosphereHits = function (x, y) {
		return this.atmosphereDensity(x, y, 0, 0) > 0 ? 1 : 0;
	};

	/* the sky a body carries, as the HUD and the help drawer name it: the
	 * edge the drawn disc and the law share, the brake at the core and the
	 * core scoop rate. Reads the sim's own arrays and knobs, so whatever a
	 * run put in the sky is exactly what a player can look up. */
	GravitySim.prototype.atmosphereInfo = function (planet) {
		const atmosR = this.atmosR;
		if (atmosR === null || planet < 0 || planet >= this.planetCount) return null;
		const edge = atmosR[planet];
		if (!(edge > 0)) return null;
		const gasR = this.gasR;
		const fills = gasR === null || gasR[planet] > 0;
		return {
			planet: planet,
			edge: edge,
			/* the whole-disc brake at full density, the friction slider and
			 * the gas knob included: `ATMOS_DRAG` is what ×1 buys */
			brake: ATMOS_DRAG * this.atmosDensity * this.atmosDrag,
			/* a scoop fills only where the gas is fuel: 14 kg/s at the core,
			 * falling with the same density the brake reads */
			scoop: fills ? FUEL_COLLECT_KG_PER_SEC : 0
		};
	};

	/* FC-1 fuel collection (0.8.21 §5, descending rule 0.8.22): the collector
	 * scoops a density-weighted rate of tank fuel per flight step, capped by
	 * tank room, and only while the ship closes on a disc. Ascending never
	 * fills. `ship.mass` stays the dry+parts+cargo figure by model — the burn
	 * math adds tank fuel ad hoc (`impulseDeltaV`), so only `fuelKg` moves
	 * here and nothing double-counts its mass. The gate reads the fitted
	 * collector on an attached ship (`ship.fuelCollector`) or the sim's own
	 * `collector` flag (a job/probe/trace has no ship). */
	GravitySim.prototype.collectsFuel = function () {
		const ship = this.ship;
		return ship !== null ? Boolean(ship.fuelCollector) : this.collector;
	};

	GravitySim.prototype.scoopFuel = function () {
		if (!this._gasDescending || !(this._gasDensity > 0)) return 0;
		if (!this.collectsFuel()) return 0;
		const ship = this.ship;
		if (ship === null || !ship.tank) return 0;
		const room = ship.tank.fuelCap - ship.fuelKg;
		if (!(room > 0)) return 0;
		const gained = Math.min(FUEL_COLLECT_KG_PER_SEC * this._gasDensity * DT, room);
		ship.fuelKg += gained;
		return gained;
	};

	GravitySim.prototype.advance = function (state, dt, farSpan) {
		let ax = 0;
		let ay = 0;
		if (this.periodic && this.fieldStatic) {
			/* sample the pre-solved immutable grid — no per-step FFT, no alloc */
			const out = this._accOut;
			const snap = this.ensurePeriodicGrid();
			snap.sample(state.x, state.y, this.gravityScale, out);
			ax = out.ax;
			ay = out.ay;
		} else if (this.precalc && !this.periodic && !this.endless && this.fieldStatic) {
			const out = this._accOut;
			/* the same masked preference as fieldAt: prediction sims carry the
			 * weight-wrapped truth, the live flight's mask stays null */
			(this.maskedGrid_ || this.requirePrecalcGrid()).sample(state.x, state.y, this.gravityScale, out);
			ax = out.ax;
			ay = out.ay;
		} else if (this.periodic) {
			const px = this.stepX;
			const py = this.stepY;
			const strength = this.strength;
			const count = this.bodyCount;
			const mu = MU * this.gravityScale * GravityFFT.PERIODIC_STRENGTH;
			const W = this.worldW, H = this.worldH;
			const halfW = W * 0.5, halfH = H * 0.5;
			for (let i = 0; i < count; i++) {
				const s = strength[i];
				if (s === 0) continue;
				const dx = GravityFFT.minImage(px[i] - state.x, W);
				const dy = GravityFFT.minImage(py[i] - state.y, H);
				const inv = 1 / (dx * dx + dy * dy + SOFT2);
				const a = mu * s * inv * Math.sqrt(inv);
				if (dx !== -halfW) ax += dx * a;
				if (dy !== -halfH) ay += dy * a;
			}
		} else {
			const px = this.stepX;
			const py = this.stepY;
			const strength = this.strength;
			const count = this.bodyCount;
			const mu = MU * this.gravityScale;
			for (let i = 0; i < count; i++) {
				const s = strength[i];
				if (s === 0) continue;
				const dx = px[i] - state.x;
				const dy = py[i] - state.y;
				const inv = 1 / (dx * dx + dy * dy + SOFT2);
				const a = mu * s * inv * Math.sqrt(inv);
				ax += dx * a;
				ay += dy * a;
			}
			/* 0.8.25 endless: the roster above is only the loaded window —
			 * everything past it (distant chunks at LOD, the reference sheet)
			 * arrives as the held correction. Refresh when the state has moved
			 * past its cadence span, using this very step's roster sum so the
			 * refresh lands exactly on fieldAtEndless(state); a roster rebuild
			 * clears `valid` (setField) and the next step re-samples against
			 * the new window, which keeps a slide force-continuous. */
			if (this.endless) {
				const far = this.endlessFar;
				const span = farSpan === undefined ? ENDLESS_FAR_SPAN_LIVE : farSpan;
				const fdx = state.x - far.x;
				const fdy = state.y - far.y;
				if (!far.valid || fdx * fdx + fdy * fdy > span * span) {
					this.fieldAtEndless(state.x, state.y, this._farOut);
					far.ax = this._farOut.ax - ax;
					far.ay = this._farOut.ay - ay;
					far.x = state.x;
					far.y = state.y;
					far.valid = true;
				}
				ax += far.ax;
				ay += far.ay;
			}
		}
		state.vx += ax * dt;
		state.vy += ay * dt;
		/* gas-atmosphere braking (0.8.21 §5, density profile 0.8.22): the
		 * deceleration follows the local gas density (`ATMOS_DRAG · Σd`), a
		 * fitted collector multiplies it (a ram scoop brakes harder), and
		 * the step never reverses the ship. Shared by live flight and every
		 * prediction trace through this single advance. */
		if (this.atmosR !== null) {
			/* two reads of one broadphase pass: the whole sky brakes, the
			 * fuel-gas discs alone are what the scoop may weigh */
			const sky = this.atmosphereDensity(state.x, state.y, state.vx, state.vy, false);
			const gas = this.gasR === null ? sky
				: this.atmosphereDensity(state.x, state.y, state.vx, state.vy, true);
			this._skyDensity = sky;
			this._gasDensity = gas;
			this._gasDescending = this._gasInward > 0;
			if (sky > 0) {
				/* a working ram scoop brakes harder: the disc it fills from is
				 * the one the collector weighs, `ATMOS_SCOOP_DRAG_MUL` times */
				const mul = this._gasDescending && this.collectsFuel()
					? ATMOS_SCOOP_DRAG_MUL : 1;
				const speed = Math.sqrt(state.vx * state.vx + state.vy * state.vy);
				if (speed > 0) {
					const dv = ATMOS_DRAG * this.atmosDrag * sky * mul * dt;
					const k = dv >= speed ? 0 : (speed - dv) / speed;
					state.vx *= k;
					state.vy *= k;
				}
			}
		} else {
			this._skyDensity = 0;
			this._gasDensity = 0;
			this._gasDescending = false;
		}
		state.x += state.vx * dt;
		state.y += state.vy * dt;
		/* wrap once onto the torus; the same advance drives live, sliced and
		 * full prediction, so all three share this single wrap. */
		if (this.periodic) {
			state.x -= this.worldW * Math.floor(state.x / this.worldW);
			state.y -= this.worldH * Math.floor(state.y / this.worldH);
		}
	};

	GravitySim.prototype.impact = function (x, y) {
		const usePlanets = this.planetCount > 0;
		if (usePlanets && !this.periodic && this.beyondPlanets(x, y)) return NO_BODY;
		const periodic = this.periodic;
		const W = this.worldW, H = this.worldH;
		if (usePlanets && this.planetIndexValid) {
			let cell;
			if (periodic) {
				cell = ((Math.floor(y * this.idxInvH) & IDX_MASK) << IDX_BITS) |
					(Math.floor(x * this.idxInvW) & IDX_MASK);
			} else {
				const cx = Math.floor((x - this.idxMinX) * this.idxInvW);
				const cy = Math.floor((y - this.idxMinY) * this.idxInvH);
				if (!(cx >= 0 && cx < IDX_GRID && cy >= 0 && cy < IDX_GRID)) return NO_BODY;
				cell = (cy << IDX_BITS) | cx;
			}
			const start = this.impCellStart[cell];
			const end = this.impCellStart[cell + 1];
			if (start === end) return NO_BODY;
			const ids = this.impCellIds;
			const px = this.planetX, py = this.planetY, pr = this.planetR;
			for (let j = start; j < end; j++) {
				const i = ids[j];
				if (this.planetMask && !this.planetMask[i]) continue;
				let dx = px[i] - x;
				let dy = py[i] - y;
				if (periodic) { dx = GravityFFT.minImage(dx, W); dy = GravityFFT.minImage(dy, H); }
				const reach = pr[i] + CARGO_R;
				if (dx * dx + dy * dy <= reach * reach) return i;
			}
			return NO_BODY;
		}
		const px = usePlanets ? this.planetX : this.stepX;
		const py = usePlanets ? this.planetY : this.stepY;
		const pr = usePlanets ? this.planetR : this.bodyR;
		const count = usePlanets ? this.planetCount : this.bodyCount;
		for (let i = 0; i < count; i++) {
			if (this.planetMask && !this.planetMask[i]) continue;
			let dx = px[i] - x;
			let dy = py[i] - y;
			/* a body at x=10 is hittable from x≈W-5 across the seam */
			if (this.periodic) { dx = GravityFFT.minImage(dx, W); dy = GravityFFT.minImage(dy, H); }
			const reach = pr[i] + CARGO_R;
			if (dx * dx + dy * dy <= reach * reach) return i;
		}
		return NO_BODY;
	};

	/* the first masked-out body whose system reach contains (x, y), or NO_BODY;
	 * the preview loses its accuracy from that step on (fog). Zero allocations
	 * and a null mask costs one compare, so a clear sky adds nothing. */
	GravitySim.prototype.aimBlindBody = function (x, y) {
		const mask = this.aimMask;
		if (mask === null || this.planetCount <= 0) return NO_BODY;
		const px = this.planetX;
		const py = this.planetY;
		const pr = this.planetR;
		const W = this.worldW, H = this.worldH;
		for (let i = 0; i < this.planetCount; i++) {
			if (mask[i]) continue;
			if (this.planetMask && !this.planetMask[i]) continue;
			let dx = x - px[i];
			let dy = y - py[i];
			if (this.periodic) {
				dx = GravityFFT.minImage(dx, W);
				dy = GravityFFT.minImage(dy, H);
			}
			const reach = pr[i] + AIM_LOST_BODY;
			if (dx * dx + dy * dy <= reach * reach) return i;
		}
		return NO_BODY;
	};

	GravitySim.prototype.outside = function (x, y) {
		if (this.periodic || this.endless) return false;
		return x < -this.padX || x > this.worldW + this.padX ||
			y < -this.padY || y > this.worldH + this.padY;
	};

	/*
	 * Spawn state at field time t0: always launches from the static planet core
	 * when planets are configured (stable base in both planet and moving-port modes).
	 */
	GravitySim.prototype.spawn = function (state, origin, angle, speed, t0) {
		if (this.precalc && !this.periodic && !this.endless && this.fieldStatic) this.requirePrecalcGrid();
		if (!this.fieldStatic || this.stepStale) {
			this.fillStep(t0);
			this.stepStale = false;
		}
		const ca = Math.cos(angle);
		const sa = Math.sin(angle);
		if (this.planetCount > 0) {
			const gap = this.planetR[origin] + SPAWN_GAP;
			state.x = this.planetX[origin] + ca * gap;
			state.y = this.planetY[origin] + sa * gap;
			state.vx = ca * speed;
			state.vy = sa * speed;
			/* a shot fired toward the left edge starts at x≈W−gap, not −gap */
			if (this.periodic) {
				state.x -= this.worldW * Math.floor(state.x / this.worldW);
				state.y -= this.worldH * Math.floor(state.y / this.worldH);
			}
			return;
		}
		const gap = this.bodyR[origin] + SPAWN_GAP;
		state.x = this.stepX[origin] + ca * gap;
		state.y = this.stepY[origin] + sa * gap;
		state.vx = ca * speed;
		state.vy = sa * speed;
		if (this.periodic) {
			state.x -= this.worldW * Math.floor(state.x / this.worldW);
			state.y -= this.worldH * Math.floor(state.y / this.worldH);
		}
		if (this.fieldStatic || this.fieldRate === 0) return;
		this.fillField(t0 + VEL_EPS, this.velX, this.velY, this.bodyCount);
		const plusX = this.velX[origin];
		const plusY = this.velY[origin];
		this.fillField(t0 - VEL_EPS, this.velX, this.velY, this.bodyCount);
		const k = this.fieldRate / (2 * VEL_EPS);
		state.vx += (plusX - this.velX[origin]) * k;
		state.vy += (plusY - this.velY[origin]) * k;
	};

	/* Distance is measured on the torus, not along an unwrapped trajectory. */
	GravitySim.prototype.distanceFrom = function (x, y, startX, startY) {
		let dx = x - startX;
		let dy = y - startY;
		if (this.periodic) {
			dx = GravityFFT.minImage(dx, this.worldW);
			dy = GravityFFT.minImage(dy, this.worldH);
		}
		return Math.sqrt(dx * dx + dy * dy);
	};

	GravitySim.prototype.updateFarthest = function (state, step, prediction) {
		const startX = prediction ? this.predStartX : this.startX;
		const startY = prediction ? this.predStartY : this.startY;
		const distance = this.distanceFrom(state.x, state.y, startX, startY);
		if (prediction) {
			if (distance <= this.predFarthest) return;
			this.predFarthest = distance;
			this.predFarthestX = state.x;
			this.predFarthestY = state.y;
			this.predFarthestStep = step;
			return;
		}
		if (distance <= this.farthest) return;
		this.farthest = distance;
		this.farthestX = state.x;
		this.farthestY = state.y;
		this.farthestStep = step;
	};

	GravitySim.prototype.beginPredictionDistance = function (origin) {
		this.predStartX = this.planetCount > 0 ? this.planetX[origin] : this.stepX[origin];
		this.predStartY = this.planetCount > 0 ? this.planetY[origin] : this.stepY[origin];
		this.predFarthest = 0;
		this.predFarthestX = this.predStartX;
		this.predFarthestY = this.predStartY;
		this.predFarthestStep = 0;
		this.updateFarthest(this.probe, 0, true);
	};

	/* ── prediction ── sliced route trace, predict/predictFull/predictFast, burn predictions */

	GravitySim.prototype.snapshotField = function (t0) {
		this.fillField(t0, this.predBodyX, this.predBodyY, this.bodyCount);
		this.predBodyCount = this.bodyCount;
		this.predFieldT = t0;
		this.predRate = this.fieldRate;
	};

	/*
	 * Store one traced point. Full resolution until the buffer is full, then the
	 * path is compacted 2:1 in place and the stride doubles, exactly like the
	 * trail: real shots (measured: under 160 s here) keep every step, while an
	 * edited-gravity marathon still cannot overflow the buffer.
	 */
	GravitySim.prototype.routePoint = function (x, y) {
		if (this.routeCount >= PATH_MAX) {
			const half = PATH_MAX >> 1;
			for (let i = 0; i < half; i++) {
				this.predX[i] = this.predX[i * 2];
				this.predY[i] = this.predY[i * 2];
			}
			this.routeCount = half;
			this.routeStride *= 2;
		}
		this.predX[this.routeCount] = x;
		this.predY[this.routeCount] = y;
		this.routeCount += 1;
	};

	/*
	 * Start a trace job at `state`. The job is resumable: routeStep() advances a
	 * slice and returns true once the flight has ended (impact, exit, horizon or
	 * wall), so a 1 800 s preview costs a few ms per frame instead of one stall.
	 * Every slice commits into the pred* readouts, so a paused job already shows
	 * its visits, length and time.
	 */
	GravitySim.prototype.routeBeginAt = function (state, t0, startStep, horizonSec, maxSteps) {
		if (this.precalc && !this.periodic && !this.endless && this.fieldStatic) this.requirePrecalcGrid();
		const visit = this.predVisit;
		visit.fill(0);
		this.markSystemsAt(state.x, state.y, visit);
		this.predInside.set(visit);
		this._lastInsideRef = this.predInside;
		this._lastInsideX = state.x;
		this._lastInsideY = state.y;
		this.predLogCount = 0;
		this.predLogOpen.fill(-1);
		this.predOpenCount = 0;
		/* systems the trace starts inside: a step-0 row waits for the first
		 * step, where the stay-pay collects its lump (0.7.39) */
		for (let p = 0; p < this.planetCount && this.predLogCount < PRED_LOG_MAX; p++) {
			if (!this.predInside[p] || (this.aimMask && !this.aimMask[p])) continue;
			this.predLogPlanet[this.predLogCount] = p;
			this.predLogStep[this.predLogCount] = 0;
			this.predLogDwell[this.predLogCount] = 0;
			this.predLogOpen[p] = this.predLogCount;
			this.predOpenPlanets[this.predOpenCount++] = p;
			this.predLogCount += 1;
		}
		this.predStartX = state.x;
		this.predStartY = state.y;
		this.predFarthest = 0;
		this.predFarthestX = state.x;
		this.predFarthestY = state.y;
		this.predFarthestStep = startStep;
		this.routeStorePath = true;
		this.predX[0] = state.x;
		this.predY[0] = state.y;
		this.aimLostBody = NO_BODY;
		this.routeStartStep = startStep;
		this.routeT0 = t0;
		this.routeHorizon = horizonSec;
		this.routeMaxSteps = maxSteps;
		this.routeStride = 1;
		this.routeCount = 1;
		this.routeTime = 0;
		this.routeLength = 0;
		this.routeSteps = 0;
		this.routeFieldT = t0;
		this.routeReason = END_OPEN;
		this.routeHit = NO_BODY;
		this.routeMs = 0;
		this.routeSliceMs = 0;
		this.routeActive = true;
		/* the fuel a flight with the same fit would carry past this trace:
		 * started from the live tank (or 0 for a fresh aim), scooped by the
		 * exact descending/density law in routeStep, so the landing gate can
		 * price an FC-1 run before it fires */
		this.routeFuelCap = this.ship !== null && this.ship.tank ? this.ship.tank.fuelCap : 0;
		this.routeFuelKg = this.ship !== null && this.ship.tank ? this.ship.fuelKg : 0;
		this.routeFuelGain = 0;

		this.predCount = 1;
		this.predTime = 0;
		this.predLength = 0;
		this.predSteps = 0;
		this.predReason = END_OPEN;
		this.predBody = NO_BODY;
		this.predVisits = 0;
		this.predNewVisits = 0;
	};

	/* aim at a static base: the job a preview keeps between frames */
	GravitySim.prototype.routeBegin = function (origin, angle, speed, horizonSec, storePath) {
		const t0 = this.fieldT;
		this.spawn(this.probe, origin, angle, speed, t0);
		if (storePath !== false) this.snapshotField(t0);
		this.routeBeginAt(this.probe, t0, 0, horizonSec, Math.ceil(horizonSec / DT) + 2);
		this.beginPredictionDistance(origin);
		if (storePath === false) this.routeStorePath = false;
	};

	GravitySim.prototype.routeStep = function (budgetMs) {
		if (!this.routeActive) return true;
		if (this.precalc && !this.periodic && !this.endless && this.fieldStatic) this.requirePrecalcGrid();
		const state = this.probe;
		const visit = this.predVisit;
		const inside = this.predInside;
		const enteredBuf = this.predEntered;
		const openPlanets = this.predOpenPlanets;
		let openCount = this.predOpenCount;
		const storePath = this.routeStorePath;
		const maxSteps = this.routeMaxSteps;
		const moving = !this.fieldStatic && this.fieldRate !== 0;
		const fieldStride = moving ? this.fieldStride() : FIELD_STRIDE;
		const capMs = budgetMs > 0 ? budgetMs : BUDGET_MS;
		const checkClock = capMs < FULL_BUDGET_MS;
		const started = performance.now();
		let reason = END_OPEN;
		let hit = NO_BODY;

		while (this.routeSteps < maxSteps) {
			const step = this.routeSteps;
			if (checkClock && (step & (BUDGET_EVERY - 1)) === 0 &&
				performance.now() - started > capMs) break;
			if (moving && step > 0 && (this.routeStartStep + step) % fieldStride === 0) {
				this.fillStep(this.routeFieldT);
			}
			const prevX = state.x;
			const prevY = state.y;
			/* traces carry the coarser far cadence: their frame budget is a
			 * slice, the held drift stays far below the path's own width */
			this.advance(state, DT, ENDLESS_FAR_SPAN_TRACE);
			/* the same scoop law stepOne runs, priced into the trace so a
			 * predicted landing knows its fuel (no ship on a job) */
			if (this.routeFuelCap > 0 && this.collectsFuel() &&
				this._gasDescending && this._gasDensity > 0 &&
				this.routeFuelKg < this.routeFuelCap) {
				const gain = Math.min(FUEL_COLLECT_KG_PER_SEC * this._gasDensity * DT,
					this.routeFuelCap - this.routeFuelKg);
				this.routeFuelKg += gain;
				this.routeFuelGain += gain;
			}
			/* periodic: use the pre-wrap step (hypot(v,dt)) so a seam crossing
			 * does not add ~W to the path length; classic keeps the live delta */
			let segLen;
			if (this.periodic) segLen = Math.hypot(state.vx, state.vy) * DT;
			else {
				const dx = state.x - prevX;
				const dy = state.y - prevY;
				segLen = Math.sqrt(dx * dx + dy * dy);
			}
			this.routeLength += segLen;
			this.routeTime += DT;
			this.routeFieldT += DT * this.fieldRate;
			this.routeSteps = step + 1;
			this.updateFarthest(state, this.routeStartStep + this.routeSteps, true);
			const entered = this.stepInsideAt(state.x, state.y, inside, enteredBuf);
			/* close what the ship left, drip one dwell step into what it kept */
			let o = 0;
			while (o < openCount) {
				const p = openPlanets[o];
				const row = this.predLogOpen[p];
				if (inside[p]) {
					this.predLogDwell[row] += 1;
					o += 1;
					continue;
				}
				this.predLogOpen[p] = -1;
				openPlanets[o] = openPlanets[--openCount];
			}
			for (let e = 0; e < entered; e++) {
				const p = enteredBuf[e];
				if (this.aimMask && !this.aimMask[p]) continue;
				visit[p] = 1;
				if (this.predLogCount < PRED_LOG_MAX) {
					const row = this.predLogCount;
					this.predLogPlanet[row] = p;
					this.predLogStep[row] = this.routeSteps;
					this.predLogDwell[row] = 0;
					this.predLogOpen[p] = row;
					openPlanets[openCount++] = p;
					this.predLogCount = row + 1;
				}
			}
			/* a hidden body the preview may not read ends the exact trace */
			const blind = this.aimBlindBody(state.x, state.y);
			if (blind !== NO_BODY) {
				this.aimLostBody = blind;
				reason = END_LOST;
				break;
			}
			hit = this.impact(state.x, state.y);
			if (hit >= 0) {
				reason = END_IMPACT;
				if (this.planetCount > 0 && !inside[hit]) {
					inside[hit] = 1;
					visit[hit] = 1;
					if (this.predLogCount < PRED_LOG_MAX) {
						this.predLogPlanet[this.predLogCount] = hit;
						this.predLogStep[this.predLogCount] = this.routeSteps;
						this.predLogDwell[this.predLogCount] = 0;
						this.predLogCount += 1;
					}
				}
			} else if (this.outside(state.x, state.y)) reason = END_EXIT;
			else if (this.routeTime >= this.routeHorizon - 1e-9) reason = END_TIME;
			/* the end point is always stored, so a sampled path still lands on the truth */
			if (storePath && (reason !== END_OPEN || this.routeSteps % this.routeStride === 0)) {
				this.routePoint(state.x, state.y);
			}
			if (reason !== END_OPEN) break;
		}

		this.predOpenCount = openCount;

		let totalVisits = 0;
		let newVisits = 0;
		for (let i = 0; i < this.planetCount; i++) {
			if (!visit[i]) continue;
			if (this.aimMask && !this.aimMask[i]) continue;
			totalVisits += 1;
			if (!this.visited[i]) newVisits += 1;
		}
		this.routeReason = reason;
		this.routeHit = hit;
		this.predVisits = totalVisits;
		this.predNewVisits = newVisits;
		this.predCount = this.routeCount;
		this.predTime = this.routeTime;
		this.predLength = this.routeLength;
		this.predReason = reason;
		this.predBody = hit;
		this.predSteps = this.routeSteps;
		this.routeSliceMs = performance.now() - started;
		this.routeMs += this.routeSliceMs;
		this.predMs = this.routeMs;
		this.routeActive = reason === END_OPEN;
		return !this.routeActive;
	};

	/* runs the job to its end under one budget across all slices */
	GravitySim.prototype.routeDrain = function (budgetMs) {
		let left = budgetMs > 0 ? budgetMs : BUDGET_MS;
		while (!this.routeStep(left)) {
			left -= this.routeSliceMs;
			if (left <= 0) {
				this.routeActive = false;
				this.routeReason = END_TRUNCATED;
				this.predReason = END_TRUNCATED;
				return false;
			}
		}
		return true;
	};

	GravitySim.prototype.routeProgress = function () {
		return this.routeMaxSteps > 0 ? this.routeSteps / this.routeMaxSteps : 1;
	};

	GravitySim.prototype.predict = function (origin, angle, speed, budgetMs) {
		const t0 = this.fieldT;
		this.spawn(this.probe, origin, angle, speed, t0);
		this.snapshotField(t0);
		const maxSteps = Math.min(MAX_STEPS, Math.ceil(this.horizon / DT) + 2);
		this.routeBeginAt(this.probe, t0, 0, this.horizon, maxSteps);
		this.beginPredictionDistance(origin);
		this.routeDrain(budgetMs);
	};

	/* the whole horizon whatever it costs: launching, the benches, a replay */
	GravitySim.prototype.predictFull = function (origin, angle, speed, horizonSec) {
		const t0 = this.fieldT;
		this.spawn(this.probe, origin, angle, speed, t0);
		this.snapshotField(t0);
		this.routeBeginAt(this.probe, t0, 0, horizonSec, Math.ceil(horizonSec / DT) + 2);
		this.beginPredictionDistance(origin);
		this.routeDrain(FULL_BUDGET_MS);
	};

	/* headless candidate evaluation (no path buffer writes) for bot search */
	GravitySim.prototype.predictFast = function (origin, angle, speed, horizonSec) {
		const t0 = this.fieldT;
		this.spawn(this.probe, origin, angle, speed, t0);
		this.routeBeginAt(this.probe, t0, 0, horizonSec, Math.ceil(horizonSec / DT) + 2);
		this.beginPredictionDistance(origin);
		this.routeStorePath = false;
		this.routeDrain(FULL_BUDGET_MS);
		this.routeStorePath = true;
	};

	/* continues trajectory forward from `source`'s live cargo with an optional
	 * velocity impulse (angle, dv); `storePath` false skips predX/predY writes */
	GravitySim.prototype.traceFromCargo = function (source, angle, dv, budgetMs, storePath, aheadSec) {
		if (source.status !== STATUS_FLYING) return;
		if (this.precalc && !this.periodic && !this.endless && this.fieldStatic) this.requirePrecalcGrid();
		const self = source === this;
		if (self) {
			this.savedStepX.set(this.stepX);
			this.savedStepY.set(this.stepY);
		} else {
			this.fieldRate = source.fieldRate;
			this.gravityScale = source.gravityScale;
			this.visited.set(source.visited);
			this.visitedCount = source.visitedCount;
			if (!source.stepStale) {
				this.stepX.set(source.stepX);
				this.stepY.set(source.stepY);
				this.stepStale = false;
			}
		}
		this.probe.x = source.cargo.x;
		this.probe.y = source.cargo.y;
		this.probe.vx = source.cargo.vx + (dv > 0 ? Math.cos(angle) * dv : 0);
		this.probe.vy = source.cargo.vy + (dv > 0 ? Math.sin(angle) * dv : 0);
		const t0 = source.flightFieldT;
		if (storePath) this.snapshotField(t0);
		const moving = !this.fieldStatic && this.fieldRate !== 0;
		const stride = moving ? this.fieldStride() : FIELD_STRIDE;
		const stale = self ? this.stepStale : source.stepStale;
		if (stale || (moving && source.liveSteps % stride === 0)) {
			this.fillStep(t0);
			if (!self) this.stepStale = false;
		}
		let horizon = Number.isFinite(aheadSec) && aheadSec > 0
			? Math.min(FLY_HORIZON, aheadSec) : FLY_HORIZON;
		let maxSteps = Math.min(PATH_MAX - 1, Math.ceil(horizon / DT) + 2);
		if (Number.isFinite(source.stepLimit)) {
			const rem = source.stepLimit > source.liveSteps ? source.stepLimit - source.liveSteps : 0;
			if (rem * DT < horizon) horizon = rem * DT;
			if (rem < maxSteps) maxSteps = rem;
		}
		this.routeBeginAt(this.probe, t0, source.liveSteps, horizon, maxSteps);
		this.predStartX = source.startX;
		this.predStartY = source.startY;
		this.predFarthest = source.farthest;
		this.predFarthestX = source.farthestX;
		this.predFarthestY = source.farthestY;
		this.predFarthestStep = source.farthestStep;
		this.routeStorePath = storePath;
		this.routeDrain(budgetMs);
		this.routeStorePath = true;
		if (self) {
			this.stepX.set(this.savedStepX);
			this.stepY.set(this.savedStepY);
		}
	};

	/* `aheadSec` (optional) caps the horizon: a fogged map traces only the
	 * stretch the player can actually know, so the preview follows the data
	 * instead of spending the frame on an invented trajectory */
	GravitySim.prototype.predictFlight = function (budgetMs, aheadSec) {
		this.traceFromCargo(this, 0, 0, budgetMs, true, aheadSec);
	};

	GravitySim.prototype.predictBurn = function (angle, dv, budgetMs, aheadSec) {
		this.traceFromCargo(this, angle, dv, budgetMs, true, aheadSec);
	};

	GravitySim.prototype.predictBurnFast = function (source, angle, dv) {
		this.traceFromCargo(source, angle, dv, FULL_BUDGET_MS, false);
	};

	/* ── live flight ── burn, launch, visits, trail, finish, stepOne/step, clear */

	/* instantaneous velocity impulse at the current fixed-step boundary */
	GravitySim.prototype.burn = function (angle, dv) {
		if (this.status !== STATUS_FLYING || !(dv > 0) || this.liveSteps >= this.stepLimit) {
			return false;
		}
		this.cargo.vx += Math.cos(angle) * dv;
		this.cargo.vy += Math.sin(angle) * dv;
		this.recordTrail();
		return true;
	};

	GravitySim.prototype.launch = function (origin, angle, speed) {
		const t0 = this.fieldT;
		this.spawn(this.cargo, origin, angle, speed, t0);
		this.startPlanet = origin;
		this.startX = this.planetCount > 0 ? this.planetX[origin] : this.stepX[origin];
		this.startY = this.planetCount > 0 ? this.planetY[origin] : this.stepY[origin];
		this.farthest = 0;
		this.farthestX = this.startX;
		this.farthestY = this.startY;
		this.farthestStep = 0;
		this.dnf = false;
		this.updateFarthest(this.cargo, 0, false);
		this.status = STATUS_FLYING;
		this.origin = origin;
		this.angle = angle;
		this.speed = speed;
		this.flightTime = 0;
		this.flightLength = 0;
		this.flightFieldT = t0;
		this.liveSteps = 0;
		this.acc = 0;
		this.endReason = END_OPEN;
		this.endBody = NO_BODY;
		this.trailCount = 0;
		this.trailStride = TRAIL_STRIDE;
		this.addVisits(this.markSystemsAt(this.cargo.x, this.cargo.y, this.visited));
		this.recordTrail();
	};

	GravitySim.prototype.addVisits = function (added) {
		if (added === 0) return;
		this.visitedCount += added;
		this.visitStep = this.liveSteps;
	};

	GravitySim.prototype.recordTrail = function () {
		const cargo = this.cargo;
		if (this.trailCount >= TRAIL_MAX) {
			/* compact 2:1 in place so long flights never lose their tail or allocate */
			const half = TRAIL_MAX >> 1;
			for (let i = 0; i < half; i++) {
				this.trailX[i] = this.trailX[i * 2];
				this.trailY[i] = this.trailY[i * 2];
			}
			this.trailCount = half;
			this.trailStride *= 2;
		}
		const slot = this.trailCount;
		this.trailX[slot] = cargo.x;
		this.trailY[slot] = cargo.y;
		this.trailCount = slot + 1;
	};

	GravitySim.prototype.finish = function (reason, body) {
		this.endReason = reason;
		this.endBody = body;
		this.dnf = this.maxDist && this.returnToStart &&
			(reason !== END_IMPACT || body !== this.startPlanet);
		if (reason === END_IMPACT && body >= 0) {
			if (this.planetCount > 0 && !this.visited[body]) {
				this.visited[body] = 1;
				this.addVisits(1);
			}
			this.landedBody = body;
		}
		this.status = STATUS_ENDED;
		this.acc = 0;
		/* a finished flight leaves no trail behind: once the ship is down the
		 * view is clean for the next aim (the prediction clears in the frame loop) */
		this.trailCount = 0;
		this.trailStride = TRAIL_STRIDE;
	};

	/* one fixed DT physics step; shared by real-time step(dt) and exact-step game races */
	GravitySim.prototype.stepOne = function () {
		if (this.status !== STATUS_FLYING) return;
		if (this.precalc && !this.periodic && !this.endless && this.fieldStatic) this.requirePrecalcGrid();
		/* checked before stepping: an abort recorded at step N replays as N steps */
		if (this.liveSteps >= this.stepLimit) {
			this.finish(this.limitReason, NO_BODY);
			return;
		}
		const cargo = this.cargo;
		const moving = !this.fieldStatic && this.fieldRate !== 0;
		const stride = moving ? this.fieldStride() : FIELD_STRIDE;
		if (this.stepStale || (moving && this.liveSteps % stride === 0)) {
			this.fillStep(this.flightFieldT);
			this.stepStale = false;
		}
		const prevX = cargo.x;
		const prevY = cargo.y;
		this.advance(cargo, DT);
		/* FC-1 collection (0.8.21 §5): live flight only — a trajectory is
		 * mass-free, so prediction traces match live flights bit-for-bit while
		 * the tank fills per deterministic step here. advanced()
		 * left the step's density and closing sign on the scratch, so the
		 * scoop is the same law the trace prices (`routeFuelGain`). */
		if (this.atmosR !== null) this.scoopFuel();
		/* periodic: pre-wrap step length (no ~W jump at the seam); classic
		 * keeps the live delta so fingerprints stay bit-identical */
		let segLen;
		if (this.periodic) segLen = Math.hypot(cargo.vx, cargo.vy) * DT;
		else {
			const dx = cargo.x - prevX;
			const dy = cargo.y - prevY;
			segLen = Math.sqrt(dx * dx + dy * dy);
		}
		this.flightLength += segLen;
		this.flightFieldT += DT * this.fieldRate;
		this.liveSteps += 1;
		this.updateFarthest(cargo, this.liveSteps, false);
		this.flightTime = this.liveSteps * DT;
		this.addVisits(this.markSystemsAt(cargo.x, cargo.y, this.visited));
		const body = this.impact(cargo.x, cargo.y);
		if (body >= 0) {
			this.finish(END_IMPACT, body);
			return;
		}
		if (this.outside(cargo.x, cargo.y)) {
			this.finish(END_EXIT, NO_BODY);
			return;
		}
		if (this.liveSteps >= this.stepLimit) {
			this.finish(this.limitReason, NO_BODY);
			return;
		}
		if (this.liveSteps % this.trailStride === 0) this.recordTrail();
	};

	GravitySim.prototype.step = function (dt) {
		if (this.status !== STATUS_FLYING || !(dt > 0)) return;
		if (this.precalc && !this.periodic && !this.endless && this.fieldStatic) this.requirePrecalcGrid();
		this.acc += dt;
		if (this.acc > 0.25) this.acc = 0.25;
		let guard = 0;
		while (this.acc >= DT && this.status === STATUS_FLYING && guard < 24) {
			this.stepOne();
			this.acc -= DT;
			guard += 1;
		}
		if (this.acc >= DT) this.acc = 0;
	};

	GravitySim.prototype.clear = function () {
		this.status = STATUS_IDLE;
		this.origin = NO_BODY;
		this.startPlanet = NO_BODY;
		this.startX = 0;
		this.startY = 0;
		this.farthest = 0;
		this.farthestX = 0;
		this.farthestY = 0;
		this.farthestStep = 0;
		this.dnf = false;
		this.predStartX = 0;
		this.predStartY = 0;
		this.predFarthest = 0;
		this.predFarthestX = 0;
		this.predFarthestY = 0;
		this.predFarthestStep = 0;
		this.flightTime = 0;
		this.flightLength = 0;
		this.liveSteps = 0;
		this.acc = 0;
		this.endReason = END_OPEN;
		this.endBody = NO_BODY;
		this.landedBody = NO_BODY;
		this.visited.fill(0);
		this.visitedCount = 0;
		this.visitStep = 0;
		this.predVisit.fill(0);
		this.predInside.fill(0);
		this.predLogCount = 0;
		this.predVisits = 0;
		this.predNewVisits = 0;
		this.trailCount = 0;
		this.trailStride = TRAIL_STRIDE;
		this.predCount = 0;
		this.predTime = 0;
		this.predLength = 0;
		this.predSteps = 0;
		this.predMs = 0;
		this.predReason = END_OPEN;
		this.predBody = NO_BODY;
		this.predBodyCount = 0;
		this.routeActive = false;
	};

	GravitySim.DT = DT;
	GravitySim.ATMOS_DRAG = ATMOS_DRAG;
	GravitySim.ATMOS_SCOOP_DRAG_MUL = ATMOS_SCOOP_DRAG_MUL;
	GravitySim.ATMOS_PROFILE_LINEAR = ATMOS_PROFILE_LINEAR;
	GravitySim.ATMOS_PROFILE_SQUARED = ATMOS_PROFILE_SQUARED;
	GravitySim.FUEL_COLLECT_KG_PER_SEC = FUEL_COLLECT_KG_PER_SEC;
	GravitySim.SUN_SEC_PER_GAME_SEC = SUN_SEC_PER_GAME_SEC;

	GravitySim.WAIT_SEC = WAIT_SEC;
	GravitySim.WAIT_PAD_SEC = WAIT_PAD_SEC;
	GravitySim.WAIT_PAD_MIN = WAIT_PAD_MIN;
	GravitySim.gameSeconds = gameSeconds;
	GravitySim.padSeconds = padSeconds;
	GravitySim.padMinutes = padMinutes;
	GravitySim.tradeMinutes = tradeMinutes;
	GravitySim.stepsForGameSeconds = stepsForGameSeconds;
	GravitySim.wallSeconds = wallSeconds;
	GravitySim.MU = MU;
	GravitySim.SOFT = SOFT;
	GravitySim.SOFT2 = SOFT2;
	GravitySim.CARGO_R = CARGO_R;
	GravitySim.SPAWN_GAP = SPAWN_GAP;
	GravitySim.SPEED_MIN = SPEED_MIN;
	GravitySim.SPEED_MAX = SPEED_MAX;
	GravitySim.GRIP_MAX = GRIP_MAX;
	GravitySim.STRENGTH_MIN = STRENGTH_MIN;
	GravitySim.STRENGTH_MAX = STRENGTH_MAX;
	GravitySim.HORIZON = HORIZON;
	GravitySim.FLY_HORIZON = FLY_HORIZON;
	GravitySim.BUDGET_MS = BUDGET_MS;
	GravitySim.PATH_MAX = PATH_MAX;
	GravitySim.PRED_LOG_MAX = PRED_LOG_MAX;
	GravitySim.MAX_BODIES = MAX_BODIES;
	GravitySim.FIELD_STRIDE = FIELD_STRIDE;
	GravitySim.NO_BODY = NO_BODY;
	GravitySim.STATUS_IDLE = STATUS_IDLE;
	GravitySim.STATUS_FLYING = STATUS_FLYING;
	GravitySim.STATUS_ENDED = STATUS_ENDED;
	GravitySim.END_OPEN = END_OPEN;
	GravitySim.END_IMPACT = END_IMPACT;
	GravitySim.END_EXIT = END_EXIT;
	GravitySim.END_TIME = END_TIME;
	GravitySim.END_TRUNCATED = END_TRUNCATED;
	GravitySim.END_ABORT = END_ABORT;
	GravitySim.END_LOST = END_LOST;
	GravitySim.AIM_LOST_BODY = AIM_LOST_BODY;
	GravitySim.PERIODIC_STRENGTH = GravityFFT ? GravityFFT.PERIODIC_STRENGTH : 0.5;
	GravitySim.minImage = GravityFFT ? GravityFFT.minImage : null;
	GravitySim.wrap = GravityFFT ? GravityFFT.wrap : null;

	if (typeof module !== 'undefined' && module.exports) module.exports = GravitySim;
	else root.GravitySim = GravitySim;
})(typeof globalThis !== 'undefined' ? globalThis : this);
