/*
 * Ballistic trade arcs (0.8.9 `curves`): a trade ship leaves its port at its
 * own speed and coasts through the game's gravity field until it meets the
 * destination port, which keeps moving on its closed-form ellipse.
 *
 * One solve is a pure function of (start point, launch speed, destination
 * track, field): the same inputs always give the same arc, the same flight
 * time and the same samples, so the trade world stays deterministic whether
 * an arc is solved at departure, re-solved after a restore, or re-solved for
 * drawing. Nothing here consumes the trade sim's random stream.
 *
 * Units: trade-minutes and world px. The field is sampled from the live game
 * accessor (`GravitySim.prototype.fieldAt`, px/s² of game time), converted by
 * `ACCEL`: a trade-minute is `TRADE_MIN_IN_GAME_SEC` game seconds at the default
 * backdrop rate, and `TRADE_GRAV_SCALE` softens the pull so a hop keeps roughly
 * the straight-line flight time (trade cadence parity, plan §2).
 *
 * The shooter: integrate from the dock with a launch bearing, stop at the
 * first closest approach to the moving target, and correct the bearing on the
 * signed side miss with the secant method. A run that hits a planet core,
 * outlasts `MAX_TIME_RATIO` × the straight flight, or never closes is a
 * failure; the caller then flies today's straight law for that departure.
 */
(function (root) {
	'use strict';

	const TRADE_MIN_IN_GAME_SEC = 2;
	/* tuned on the page's 26-planet lab world: 0.0015 bent a median 4–5 px
	 * (reads as lines); 0.02 with a ring start 20 px off the planet bent a
	 * median ~15–20 px. Round 3 (user): pull ×4 of that is the new ×1, with
	 * economy launches (below). The page's `pull ×` slider scales it.
	 *
	 * TIME_STRETCH: a ballistic path's shape depends only on pull / speed²,
	 * so pull / k² with every speed / k flies the same curves k× slower. The
	 * shapes are those of pull 0.08 with a spare of 0.2 of the class speed;
	 * k keeps the curved trade's cadence near the straight law's (economy
	 * launches fall through the wells ~2.5× faster than the class speed). */
	const TIME_STRETCH = 2.5;
	const TRADE_GRAV_SCALE = 0.08 / (TIME_STRETCH * TIME_STRETCH);
	const ACCEL = TRADE_MIN_IN_GAME_SEC * TRADE_MIN_IN_GAME_SEC * TRADE_GRAV_SCALE;
	/* integration step, trade-minutes: 0.1 × TIME_STRETCH keeps ≤ 2.5 px a
	 * step at the stretched speeds (the same steps as the unstretched arc) */
	const DT_ARC = 0.1 * TIME_STRETCH;
	/* samples kept for drawing: every step, so 256 trade-minutes at most */
	const MAX_SAMPLES = 1024;
	/* search budget: secant runs, then a bearing scan of ±SCAN_STEPS ×
	 * SCAN_ANGLE and false-position runs inside the found bracket */
	const SECANT_RUNS = 8;
	const SCAN_STEPS = 24;
	const SCAN_ANGLE = 0.1;
	const BRACKET_RUNS = 16;
	const MAX_STEP = 0.5;
	/* launch-speed factors tried in order when the arc at the ship's own speed is blocked */
	const SPEED_TRIES = [1, 1.25, 0.8, 1.6, 0.65, 2, 2.5];
	/* economy launches (round 3): a trade ship leaves with just enough speed
	 * to climb the field's highest hill on the way, keeping ECONOMY_SPARE of
	 * its class speed on top; the tries rise, so the first arc that connects
	 * is the cheapest launch */
	const ECONOMY_SPARE = 0.2 / TIME_STRETCH;
	const ECONOMY_TRIES = [1, 1.1, 1.25, 1.5, 2, 2.5];
	const CLIMB_STEPS = 64;
	/* why the last bracket search gave up (diagnostics for the bench) */
	const FAIL_NONE = 0, FAIL_NO_BRACKET = 1, FAIL_DEAD = 2, FAIL_SLOW = 3;
	const MAX_RUNS = 2 + SECANT_RUNS + 2 * SCAN_STEPS + 1 + BRACKET_RUNS + 1;
	const MAX_TIME_RATIO = 3;
	/* the arc must pass within this of the moving port to count as a meeting */
	const HIT_TOL = 0.5;
	/* clearance from every planet core (px beyond its radius) */
	const CORE_MARGIN = 2;
	/* first secant probe: this far (radians) off the straight bearing */
	const PROBE_ANGLE = 0.05;
	/* core-test grid cell, px (a planet's reach disk spans a few cells at most) */
	const CELL = 32;

	function minImage(d, period) {
		return d - period * Math.round(d / period);
	}

	function wrap(v, period) {
		return v - period * Math.floor(v / period);
	}

	/*
	 * A reusable solver: preallocated sample buffers, no allocation per solve.
	 * `job` fields, all set by the caller before `solve(job)`:
	 *   sampler    object with fieldAt(x, y, out) — the live game field
	 *   periodic   torus world (wrap field samples, minimum-image targets)
	 *   width, height
	 *   x0, y0     start point (the departure port at departure time)
	 *   speed      launch speed, px per trade-minute
	 *   lineTime   the straight law's flight time for this hop (budget base)
	 *   targetAt(t, out)  destination port at t trade-minutes after departure
	 *   planetX, planetY, planetR, planetCount, planetMask (optional)
	 *   economy    (optional) `speed` is the spare speed over the hill: the
	 *              launch is economySpeed(job), tried at ECONOMY_TRIES
	 */
	function Solver() {
		this.x = new Float64Array(MAX_SAMPLES);
		this.y = new Float64Array(MAX_SAMPLES);
		this.n = 0;
		this.time = 0;
		this.endX = 0;
		this.endY = 0;
		this.miss = 0;
		this.runs = 0;
		this.field = { ax: 0, ay: 0 };
		this.target = { x: 0, y: 0 };
	}

	/*
	 * The core test's index: planets binned into CELL-px cells by the box of
	 * their reach disk, so a step checks one cell's few planets instead of
	 * every planet. Rebuilt once per solve (O(planets)); points off the grid
	 * of a bounded world are in open space.
	 */
	Solver.prototype.buildIndex = function (job) {
		const cols = Math.max(1, Math.ceil(job.width / CELL));
		const rows = Math.max(1, Math.ceil(job.height / CELL));
		const cells = cols * rows;
		if (!this.cellStart || this.cellStart.length < cells + 1) {
			this.cellStart = new Int32Array(cells + 1);
			this.cellFill = new Int32Array(cells);
		}
		const start = this.cellStart;
		const fill = this.cellFill;
		start.fill(0, 0, cells + 1);
		this.cols = cols;
		this.rows = rows;
		const count = job.planetCount;
		const mask = job.planetMask;
		/* two passes: count each cell's planets, then place them */
		for (let pass = 0; pass < 2; pass++) {
			if (pass === 1) {
				for (let c = 0; c < cells; c++) start[c + 1] += start[c];
				fill.fill(0, 0, cells);
				const need = start[cells];
				if (!this.cellIds || this.cellIds.length < need) this.cellIds = new Int32Array(Math.max(need, 64));
			}
			for (let i = 0; i < count; i++) {
				if (mask && !mask[i]) continue;
				const r = job.planetR[i];
				if (!(r > 0)) continue;
				const reach = r + CORE_MARGIN;
				const c0 = Math.floor((job.planetX[i] - reach) / CELL), c1 = Math.floor((job.planetX[i] + reach) / CELL);
				const r0 = Math.floor((job.planetY[i] - reach) / CELL), r1 = Math.floor((job.planetY[i] + reach) / CELL);
				for (let rr = r0; rr <= r1; rr++) {
					let row = rr;
					if (job.periodic) row = ((row % rows) + rows) % rows;
					else if (row < 0 || row >= rows) continue;
					for (let cc = c0; cc <= c1; cc++) {
						let col = cc;
						if (job.periodic) col = ((col % cols) + cols) % cols;
						else if (col < 0 || col >= cols) continue;
						const cell = row * cols + col;
						if (pass === 0) start[cell + 1] += 1;
						else this.cellIds[start[cell] + fill[cell]++] = i;
					}
				}
			}
		}
	};

	/* the planet core the point is inside of (with margin), or -1 */
	Solver.prototype.hitCore = function (job, x, y) {
		let col = Math.floor(x / CELL), row = Math.floor(y / CELL);
		if (job.periodic) {
			col = ((col % this.cols) + this.cols) % this.cols;
			row = ((row % this.rows) + this.rows) % this.rows;
		} else if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) {
			return -1;
		}
		const cell = row * this.cols + col;
		const end = this.cellStart[cell + 1];
		for (let k = this.cellStart[cell]; k < end; k++) {
			const i = this.cellIds[k];
			let dx = job.planetX[i] - x;
			let dy = job.planetY[i] - y;
			if (job.periodic) {
				dx = minImage(dx, job.width);
				dy = minImage(dy, job.height);
			}
			const reach = job.planetR[i] + CORE_MARGIN;
			if (dx * dx + dy * dy < reach * reach) return i;
		}
		return -1;
	};

	/*
	 * Fly one bearing. Returns the signed miss at the first closest approach
	 * (its size is the distance to the port, its sign the side the port passes
	 * on, relative to the ship's motion against it), or NaN when the
	 * run fails. Sets time/end; with `store`, keeps every step's position.
	 */
	Solver.prototype.fly = function (job, angle, store) {
		const field = this.field;
		const target = this.target;
		const W = job.width, H = job.height;
		const periodic = job.periodic;
		const maxTime = job.lineTime * (job.maxTimeRatio || MAX_TIME_RATIO) + 1;
		let x = job.x0, y = job.y0;
		let vx = Math.cos(angle) * job.speed;
		let vy = Math.sin(angle) * job.speed;
		let t = 0;
		let n = 0;
		if (store) {
			this.x[0] = x;
			this.y[0] = y;
			n = 1;
		}
		job.targetAt(0, target);
		let rx = periodic ? minImage(target.x - x, W) : target.x - x;
		let ry = periodic ? minImage(target.y - y, H) : target.y - y;
		let prevD2 = rx * rx + ry * ry;
		let prevX = x, prevY = y, prevRx = rx, prevRy = ry;
		/* the departure port's own core is fine to start beside, not inside */
		/* kick-drift-kick (leapfrog): one field sample per step, the end-of-step
		 * pull is the next step's first kick */
		const kick = (job.accel > 0 ? job.accel : ACCEL) * DT_ARC * 0.5;
		job.sampler.fieldAt(periodic ? wrap(x, W) : x, periodic ? wrap(y, H) : y, field);
		while (t < maxTime) {
			vx += field.ax * kick;
			vy += field.ay * kick;
			x += vx * DT_ARC;
			y += vy * DT_ARC;
			job.sampler.fieldAt(periodic ? wrap(x, W) : x, periodic ? wrap(y, H) : y, field);
			vx += field.ax * kick;
			vy += field.ay * kick;
			t += DT_ARC;
			if (!Number.isFinite(x) || !Number.isFinite(y)) return NaN;
			if (this.hitCore(job, x, y) >= 0) return NaN;
			job.targetAt(t, target);
			rx = periodic ? minImage(target.x - x, W) : target.x - x;
			ry = periodic ? minImage(target.y - y, H) : target.y - y;
			const d2 = rx * rx + ry * ry;
			if (d2 > prevD2) {
				/* the previous step was the closest approach: refine it on the
				 * segment by the relative motion's minimum (linear in a step) */
				const dvx = rx - prevRx, dvy = ry - prevRy;
				const dd = dvx * dvx + dvy * dvy;
				let f = dd > 0 ? -(prevRx * dvx + prevRy * dvy) / dd : 0;
				if (f < 0) f = 0; else if (f > 1) f = 1;
				const mx = prevRx + dvx * f, my = prevRy + dvy * f;
				this.endX = prevX + (x - prevX) * f;
				this.endY = prevY + (y - prevY) * f;
				this.time = t - DT_ARC * (1 - f);
				if (store) {
					if (n >= MAX_SAMPLES) return NaN;
					this.x[n - 1] = this.endX;
					this.y[n - 1] = this.endY;
					this.n = n;
				}
				/* signed by the side of the relative motion, so |miss| is the
				 * true closest distance to the moving port */
				const h = Math.sqrt(dd);
				const dist = Math.sqrt(mx * mx + my * my);
				if (!(h > 0)) return dist;
				const side = dvx * my - dvy * mx;
				return side < 0 ? -dist : dist;
			}
			if (store) {
				if (n >= MAX_SAMPLES) return NaN;
				this.x[n] = x;
				this.y[n] = y;
				n++;
			}
			prevD2 = d2;
			prevX = x; prevY = y; prevRx = rx; prevRy = ry;
		}
		return NaN;
	};

	/*
	 * Solve the hop. True on success: `time`, `endX/endY`, `miss` and the
	 * samples `x/y[0..n)` (start … meeting point, unwrapped from the start)
	 * describe the arc. False: fly the straight law instead.
	 */
	/*
	 * Solve the hop at the job's speed, then — when a planet stands in the
	 * way — at the fixed fallback speed factors in order: a faster or slower
	 * ship meets the moving port elsewhere and later, on a different arc.
	 * `speedUsed` is the launch speed of the arc found.
	 */
	/*
	 * The economy launch speed for `job`: √(spare² + 2·climb), where climb is
	 * the highest potential rise (trade units) on the straight line from the
	 * start to the straight law's meeting point, and spare the job's speed.
	 */
	Solver.prototype.economySpeed = function (job) {
		const target = this.target;
		const field = this.field;
		const W = job.width, H = job.height;
		job.targetAt(job.lineTime, target);
		const dx = job.periodic ? minImage(target.x - job.x0, W) : target.x - job.x0;
		const dy = job.periodic ? minImage(target.y - job.y0, H) : target.y - job.y0;
		const accel = job.accel > 0 ? job.accel : ACCEL;
		const sx = dx / CLIMB_STEPS, sy = dy / CLIMB_STEPS;
		let phi = 0, top = 0, prev = 0;
		for (let k = 0; k <= CLIMB_STEPS; k++) {
			const x = job.x0 + sx * k, y = job.y0 + sy * k;
			job.sampler.fieldAt(job.periodic ? wrap(x, W) : x, job.periodic ? wrap(y, H) : y, field);
			const a = (field.ax * sx + field.ay * sy) * accel;
			if (k > 0) {
				phi -= (prev + a) * 0.5;
				if (phi > top) top = phi;
			}
			prev = a;
		}
		this.climb = top;
		return Math.sqrt(job.speed * job.speed + 2 * top);
	};

	Solver.prototype.solve = function (job) {
		if (!job.sampler || !(job.speed > 0) || !(job.lineTime > 0)) return false;
		this.buildIndex(job);
		const spare = job.speed;
		const base = job.economy ? this.economySpeed(job) : job.speed;
		let runs = 0;
		let ok = false;
		const tries = job.economy ? ECONOMY_TRIES : (job.speedTries || SPEED_TRIES);
		for (let i = 0; i < tries.length && !ok; i++) {
			job.speed = base * tries[i];
			ok = this.solveAt(job);
			runs += this.runs;
			if (ok) this.speedUsed = job.speed;
		}
		job.speed = spare;
		this.runs = runs;
		return ok;
	};

	Solver.prototype.solveAt = function (job) {
		const target = this.target;
		this.runs = 0;
		this.n = 0;
		this.fail = FAIL_NONE;
		if (!job.sampler || !(job.speed > 0) || !(job.lineTime > 0)) return false;
		/* the straight law's meeting point is the first bearing */
		job.targetAt(job.lineTime, target);
		const dx = job.periodic ? minImage(target.x - job.x0, job.width) : target.x - job.x0;
		const dy = job.periodic ? minImage(target.y - job.y0, job.height) : target.y - job.y0;
		const straight = Math.atan2(dy, dx);
		let best = this.secant(job, straight);
		if (!Number.isFinite(best)) best = this.bracket(job, straight);
		if (!Number.isFinite(best)) return false;
		const miss = this.fly(job, best, true);
		this.runs++;
		if (!Number.isFinite(miss) || Math.abs(miss) > HIT_TOL || this.n < 2) return false;
		this.miss = Math.abs(miss);
		this.angle = best;
		return true;
	};

	/* phase 1: secant from the straight bearing; the bearing, or NaN */
	Solver.prototype.secant = function (job, straight) {
		let a0 = straight;
		let m0 = this.fly(job, a0, false);
		this.runs++;
		if (!Number.isFinite(m0)) return NaN;
		if (Math.abs(m0) <= HIT_TOL) return a0;
		let a1 = a0 + PROBE_ANGLE;
		let m1 = this.fly(job, a1, false);
		this.runs++;
		for (let k = 0; k < SECANT_RUNS; k++) {
			if (!Number.isFinite(m1) || m1 === m0) return NaN;
			if (Math.abs(m1) <= HIT_TOL) return a1;
			let a2 = a1 - m1 * (a1 - a0) / (m1 - m0);
			const step = a2 - a1;
			if (step > MAX_STEP) a2 = a1 + MAX_STEP; else if (step < -MAX_STEP) a2 = a1 - MAX_STEP;
			const m2 = this.fly(job, a2, false);
			this.runs++;
			a0 = a1; m0 = m1; a1 = a2; m1 = m2;
		}
		return Number.isFinite(m1) && Math.abs(m1) <= HIT_TOL ? a1 : NaN;
	};

	/*
	 * phase 2: scan bearings outward from the straight one for two live
	 * neighbours whose misses change sign, nearest the straight bearing
	 * first, then close the bracket with the Illinois false-position method.
	 */
	Solver.prototype.bracket = function (job, straight) {
		const steps = job.scanSteps || SCAN_STEPS;
		const step = job.scanAngle || SCAN_ANGLE;
		if (!this.scanA || this.scanA.length < 2 * steps + 1) {
			this.scanA = new Float64Array(2 * steps + 1);
			this.scanM = new Float64Array(2 * steps + 1);
		}
		const angles = this.scanA;
		const misses = this.scanM;
		for (let i = -steps; i <= steps; i++) {
			const a = straight + i * step;
			angles[i + steps] = a;
			misses[i + steps] = this.fly(job, a, false);
			this.runs++;
		}
		/* the sign change nearest the middle */
		let lo = -1;
		for (let d = 0; d < steps && lo < 0; d++) {
			for (const i of [steps + d, steps - d - 1]) {
				const ma = misses[i], mb = misses[i + 1];
				if (Number.isFinite(ma) && Number.isFinite(mb) && (ma === 0 || ma * mb < 0)) {
					lo = i;
					break;
				}
			}
		}
		if (lo < 0) { this.fail = FAIL_NO_BRACKET; return NaN; }
		let a0 = angles[lo], m0 = misses[lo];
		let a1 = angles[lo + 1], m1 = misses[lo + 1];
		if (Math.abs(m0) <= HIT_TOL) return a0;
		if (Math.abs(m1) <= HIT_TOL) return a1;
		for (let k = 0; k < BRACKET_RUNS; k++) {
			const a = a1 - m1 * (a1 - a0) / (m1 - m0);
			const m = this.fly(job, a, false);
			this.runs++;
			/* a dead run inside a live bracket: the miss is not continuous here */
			if (!Number.isFinite(m)) { this.fail = FAIL_DEAD; return NaN; }
			if (Math.abs(m) <= HIT_TOL) return a;
			if (m * m1 < 0) {
				a0 = a1;
				m0 = m1;
			} else {
				m0 *= 0.5;
			}
			a1 = a;
			m1 = m;
		}
		this.fail = FAIL_SLOW;
		return NaN;
	};

	const TradeArcs = {
		TRADE_MIN_IN_GAME_SEC, TRADE_GRAV_SCALE, ACCEL, DT_ARC, MAX_SAMPLES, MAX_RUNS,
		MAX_TIME_RATIO, HIT_TOL, CORE_MARGIN, FAIL_NONE, FAIL_NO_BRACKET, FAIL_DEAD, FAIL_SLOW, SPEED_TRIES,
		ECONOMY_SPARE, ECONOMY_TRIES, TIME_STRETCH,
		SCAN_STEPS, SCAN_ANGLE,
		Solver,
		createSolver: () => new Solver()
	};

	if (typeof module !== 'undefined' && module.exports) module.exports = TradeArcs;
	else root.TradeArcs = TradeArcs;
})(typeof globalThis !== 'undefined' ? globalThis : this);
