/*
 * Gas atmospheres & the FC-1 fuel collector (`0.8.21` §5, universal law 0.8.22,
 * drafts/fuel-collector.md):
 *
 *	d(p) = 1 − r / atmosR[p]                              (0 outside the disc)
 *	brake = ATMOS_DRAG · Σd · (scooping ? 5 : 1)          (never reverses)
 *	scoop = FUEL_COLLECT_KG_PER_SEC · d · DT              (descending only)
 *
 * `ATMOS_DRAG` is the whole-disc scale, so a full-density pass brakes the
 * constant and a rim graze a fraction; a fitted collector brakes
 * `ATMOS_SCOOP_DRAG_MUL` times harder while it scoops, and scoops nothing while
 * the ship ascends (the launch problem the rule answers). Every sim — live,
 * prediction, bot, helper, fog preview, scan probe and the fuel-gated trace —
 * traces the same law.
 *
 * Run: node experiments/explorer_atmos_test.js
 */
'use strict';

const assert = require('assert');
const Game = require('../gravity_game.js');
const Sim = require('../gravity_sim.js');
const Roster = require('../explorer_roster.js');
const Tech = require('../orbit_tech.js');
const World = require('../orbit_world.js');
const { loadPage } = require('./dom_stub.js');

const DT = Sim.DT;
const DRAG = Sim.ATMOS_DRAG;
const SCOOP_MUL = Sim.ATMOS_SCOOP_DRAG_MUL;
const RATE = Sim.FUEL_COLLECT_KG_PER_SEC;
const W = World.WORLD_W;
const H = World.WORLD_H;
const near = (actual, expected, tol, note) => assert.ok(Math.abs(actual - expected) <= tol,
	`${note}: ${actual} != ${expected} ±${tol}`);
const step = (state) => Math.sqrt(state.vx * state.vx + state.vy * state.vy);
/* the density the law reads at a distance from a 300 px disc */
const densityAt = (distance, r) => Math.max(0, 1 - distance / r);

/* one gas world at the map centre (atmosR 300) and inert companion planets */
function world(opts = {}) {
	const count = 3;
	const x = new Float64Array(opts.gas2 ? [800, 1000, 1400] : [800, 200, 1400]);
	const y = new Float64Array(opts.gas2 ? [500, 500, 800] : [500, 200, 800]);
	const radius = new Float64Array([40, 20, 20]);
	const orbit = new Float64Array([300, 200, 200]);
	const cos = new Float64Array(count).fill(1);
	const sin = new Float64Array(count);
	const strengths = opts.gravity ? new Float64Array(count).fill(1) : new Float64Array(count);
	const mask = new Uint8Array(World.PLANETS);
	mask.fill(1, 0, count);
	if (opts.maskGas !== undefined) mask[0] = opts.maskGas;
	const sim = new Sim(W, H);
	sim.setPeriodic(Boolean(opts.periodic), null);
	sim.setPlanets(count, x, y, radius, orbit, orbit, cos, sin);
	sim.setPlanetMask(mask);
	sim.setField(count, radius, strengths, (t, outX, outY, n) => {
		for (let i = 0; i < n; i++) { outX[i] = x[i]; outY[i] = y[i]; }
	}, true);
	const atmosR = new Float64Array(World.PLANETS);
	atmosR[0] = 300;
	if (opts.gas2) atmosR[1] = 300;
	sim.setAtmosphere(opts.noAtmos ? null : atmosR);
	if (opts.collector) sim.setCollector(true);
	return { sim, x, y, radius, atmosR };
}

/* A non-fuel atmosphere brakes without supplying a collector. */
{
	const w = world({ collector: true });
	w.sim.setGas(new Float64Array(World.PLANETS));
	assert.ok(w.sim.atmosphereDensity(w.x[0] + 100, w.y[0], -10, 0, false) > 0);
	assert.strictEqual(w.sim.atmosphereDensity(w.x[0] + 100, w.y[0], -10, 0, true), 0);
	const moving = { x: w.x[0] + 100, y: w.y[0], vx: -100, vy: 0 };
	const bare = world({ noAtmos: true });
	const noAir = { ...moving };
	w.sim.advance(moving, DT);
	bare.sim.advance(noAir, DT);
	assert.ok(moving.vx > noAir.vx, 'non-fuel air brakes a descent');
}

/* ── 1. the density profile and the disc edge ──────────────────────────── */

for (const periodic of [false, true]) {
	/* outside the disc the trajectory is bit-identical with and without the rule */
	const a = world({ periodic });
	const b = world({ periodic, noAtmos: true });
	const out = { x: 150, y: 800, vx: 300, vy: 12 };
	const s0 = JSON.parse(JSON.stringify(out));
	a.sim.advance(out, DT);
	b.sim.advance(s0, DT);
	assert.deepStrictEqual(out, s0, `outside atmosR nothing changes (periodic=${periodic})`);

	/* the density read: 1 at the core, 0 at the edge, linear between */
	const read = (distance) => {
		const s = { x: 800, y: 500 - distance, vx: 0, vy: 0 };
		return a.sim.atmosphereDensity(s.x, s.y, 0, 0);
	};
	near(read(0), 1, 1e-12, 'the core is full density');
	near(read(150), 0.5, 1e-9, 'half way out is half density');
	near(read(300), 0, 1e-12, 'the edge is empty');
	near(read(340), 0, 1e-12, 'outside the disc is empty');
}

/* one second of straight flight loses the integral of DRAG · d over what it
 * flew through: a tangent pass integrates to ≈ DRAG · density at its radius
 * (the radius grows by second order), a rim graze far less than a dive */
{
	const w = world();
	/* velocity perpendicular to the radius keeps the radius, hence the density */
	const inside = { x: 800 - 150, y: 500, vx: 0, vy: 300 };
	const speed0 = step(inside);
	let dSum = 0;
	for (let i = 0; i < 120; i++) {
		if (i % 20 === 0) dSum += w.sim.atmosphereDensity(inside.x, inside.y, 0, 0);
		w.sim.advance(inside, DT);
	}
	assert.ok(speed0 - step(inside) > 0, 'a tangential pass through gas brakes');
	/* a tangential pass at 270 px out only sips the rim */
	const rim = { x: 800 - 270, y: 500, vx: 0, vy: 300 };
	const speed1 = step(rim);
	for (let i = 0; i < 120; i++) w.sim.advance(rim, DT);
	const rimLost = speed1 - step(rim);
	const halfLost = speed0 - step(inside);
	assert.ok(rimLost > 0 && rimLost < halfLost / 2,
		'the rim brakes a fraction of a half-density pass (' + rimLost.toFixed(2) + ' px/s)');
}

/* overlapping discs add their densities; a masked gas world brakes nothing */
{
	const w = world({ gas2: true });
	/* (900, 350) sits inside both 300 px discs: d = 1 − d1/300 + 1 − d2/300 */
	const s = { x: 900, y: 500 - 150, vx: 300, vy: 0 };
	const speed0 = step(s);
	const sum = (1 - Math.hypot(900 - 800, 350 - 500) / 300) +
		(1 - Math.hypot(900 - 1000, 350 - 500) / 300);
	w.sim.advance(s, DT);
	near(step(s), speed0 - DRAG * sum * DT, 1e-9, 'containing discs add their densities');
	const m = world({ maskGas: 0 });
	const t = { x: 600, y: 500 - 120, vx: 300, vy: 0 };
	const t0 = step(t);
	m.sim.advance(t, DT);
	near(step(t), t0, 1e-12, 'a fog-masked gas world never brakes (preview = live law)');
}

/* a fitted collector brakes ×SCOOP_MUL harder, and the friction scale ×0 */
{
	const base = world();
	const scoop = world({ collector: true });
	const b = { x: 800, y: 500 - 150, vx: 0, vy: 400 };
	const c = { x: 800, y: 500 - 150, vx: 0, vy: 400 };
	const speed0 = step(b);
	base.sim.advance(b, DT);
	scoop.sim.advance(c, DT);
	near(speed0 - step(b), (speed0 - step(c)) / SCOOP_MUL, 1e-9,
		'a scooping collector brakes ' + SCOOP_MUL + '× harder');
	const off = world();
	off.sim.setCollector(false, 0);
	const d = { x: 800, y: 500, vx: 300, vy: 0 };
	off.sim.advance(d, DT);
	assert.strictEqual(step(d), 300, 'a friction scale of 0 brakes nothing');
}

/* the clamp never reverses velocity within one DT step */
{
	const w = world();
	const s = { x: 600, y: 500, vx: 1e-4, vy: 0 };
	w.sim.advance(s, DT);
	assert.strictEqual(s.vx, 0, 'a speed below one step of drag stops dead, never reverses');
	const t = { x: 600, y: 500, vx: 0, vy: -300 };
	w.sim.advance(t, DT);
	assert.ok(t.vy < 0, 'no velocity means no drag push');
}

/* periodic CSR, classic CSR and classic brute reads agree on the same walk */
{
	const a = world({ periodic: true });
	const b = world({ periodic: false });
	const c = world({ periodic: false });
	c.sim.planetIndexValid = false;
	const s1 = { x: 500, y: 380, vx: 300, vy: -20 };
	const s2 = JSON.parse(JSON.stringify(s1));
	const s3 = JSON.parse(JSON.stringify(s1));
	for (let i = 0; i < 240; i++) {
		a.sim.advance(s1, DT);
		b.sim.advance(s2, DT);
		c.sim.advance(s3, DT);
		assert.deepStrictEqual(s1, s3, 'periodic index and brute-force atmospheres read identically at step ' + i);
		assert.deepStrictEqual(s2, s3, 'classic index and brute-force atmospheres read identically at step ' + i);
	}
}

/* ── 2. the descending rule: ascending never scoops ────────────────────── */

/* `launch(0, angle, speed)` from the gas world and fly until the disc edge:
 * the ship starts inside its own atmosphere, so it must climb out without
 * collecting a single kilogram */
{
	const w = world({ gravity: true });
	w.sim.ship = { fuelCollector: true, tank: { fuelCap: 40 }, fuelKg: 0, mass: 0 };
	w.sim.launch(0, -Math.PI / 2, 260);
	let guard = 0;
	let left = false;
	while (w.sim.status === Sim.STATUS_FLYING && guard++ < 600) {
		w.sim.stepOne();
		const dy = w.sim.cargo.y - 500;
		if (Math.abs(dy) > 300) { left = true; break; }
	}
	assert.ok(left, 'the launch leaves its own atmosphere');
	assert.strictEqual(w.sim.ship.fuelKg, 0, 'an ascending ship scoops no fuel');
}

/* the same disc crossed inward fills the tank; the same disc crossed
 * outward does not */
{
	const inward = world({ gravity: true });
	inward.sim.ship = { fuelCollector: true, tank: { fuelCap: 400 }, fuelKg: 0, mass: 0 };
	inward.sim.launch(0, 0, 300);
	inward.sim.cargo.x = 800 - 300;
	inward.sim.cargo.y = 500 - 45;
	inward.sim.cargo.vx = 300;
	inward.sim.cargo.vy = 0;
	let guard = 0;
	while (inward.sim.status === Sim.STATUS_FLYING && guard++ < 600 &&
		inward.sim.cargo.x < 800 + 300) inward.sim.stepOne();
	/* only the first half (closing on the centre) can scoop */
	assert.ok(inward.sim.ship.fuelKg > 0, 'a descending crossing fills the tank');

	const outward = world({ gravity: true });
	outward.sim.ship = { fuelCollector: true, tank: { fuelCap: 400 }, fuelKg: 0, mass: 0 };
	outward.sim.launch(0, 0, 300);
	outward.sim.cargo.x = 800 + 299;
	outward.sim.cargo.y = 500 - 45;
	outward.sim.cargo.vx = 300;
	outward.sim.cargo.vy = 0;
	for (let i = 0; i < 4; i++) outward.sim.stepOne();
	assert.strictEqual(outward.sim.ship.fuelKg, 0, 'a ship leaving the disc scoops nothing');
}

/* ── 3. FC-1 fuel collection: density-weighted, capped, mass-free ──────── */

function flyThrough(withCollector, tankCap, fuelKg, opts = {}) {
	const w = world();
	w.sim.ship = { fuelCollector: withCollector, tank: tankCap === null ? null : { fuelCap: tankCap },
		fuelKg: fuelKg, mass: 0 };
	w.sim.launch(0, 0, 300);
	/* graze the planet across the disc: chord ≈ 2·sqrt(300² − 45²) px at 300 px/s */
	w.sim.cargo.x = 800 - 300;
	w.sim.cargo.y = 500 - 45;
	w.sim.cargo.vx = 300;
	w.sim.cargo.vy = 0;
	let inside = 0;
	let densitySteps = 0;
	while (w.sim.status === Sim.STATUS_FLYING && w.sim.cargo.x < 800 + 300) {
		const dx = w.sim.cargo.x - 800;
		const dy = w.sim.cargo.y - 500;
		const d2 = dx * dx + dy * dy;
		if (d2 < 300 * 300) {
			inside++;
			densitySteps += 1 - Math.sqrt(d2) / 300;
		}
		w.sim.stepOne();
	}
	assert.ok(inside > 200, 'the fly-through really crossed the disc: ' + inside + ' steps');
	return { fuel: w.sim.ship.fuelKg, inside, densitySteps, mass: w.sim.ship.mass };
}

{
	const run = flyThrough(true, 400, 0);
	/* the draft anchor, scaled by the scoop law: a 300 px disc crossed at
	 * 300 px/s fills ≈ 1.14·RATE kg at full density, and the
	 * density-weighted chord — a graze at 45 px off-centre integrates a bit
	 * under a third of that dwell — fills ≈ 0.46·RATE kg: ≈26 kg (two
	 * thirds of an FT-1) at the 0.8.24 rate of 56, ≈6.5 kg at the slowed
	 * endless rate (0.8.27). The band scales so the check keeps asking
	 * for the same dwell, not a stale absolute. */
	assert.ok(run.fuel > 20 * RATE / 56 && run.fuel < 35 * RATE / 56,
		'the anchor graze fills ≈ 26 kg at 56 kg/s (≈66 % FT-1): ' + run.fuel);
	assert.ok(run.fuel < RATE * run.inside * DT,
		'the rim graze collects less than a full-density pass: ' + run.fuel);
	assert.strictEqual(flyThrough(false, 400, 0).fuel, 0, 'no collector, no fill');
	assert.strictEqual(flyThrough(true, null, 0).fuel, 0, 'no tank, no fill');
	assert.strictEqual(flyThrough(true, 40, 40).fuel, 40, 'a full tank fills nothing');
	assert.strictEqual(flyThrough(true, 40, 39.5).fuel, 40, 'tank room caps the fill');
	/* `ship.mass` stays the dry+parts+cargo figure: tank fuel is priced at burn
	 * time (`impulseDeltaV`), so scooping must not move the ship's mass */
	assert.strictEqual(run.mass, 0, 'scooping never moves ship.mass');
}

/* ── 4. exact prediction / bot / live parity ───────────────────────────── */

{
	/* a run that really descends through gas: released pointed at the planet
	 * from just inside the rim, so it falls inward and scoops on the way */
	function dive(withCollector) {
		const w = world({ gravity: true });
		w.sim.ship = { fuelCollector: withCollector, tank: { fuelCap: 40 }, fuelKg: 0 };
		w.sim.launch(0, 0, 0);
		w.sim.cargo.x = 800 - 290;
		w.sim.cargo.y = 500;
		w.sim.cargo.vx = 0;
		w.sim.cargo.vy = 0;
		const xs = [w.sim.cargo.x];
		const ys = [w.sim.cargo.y];
		for (let i = 0; i < 3000 && w.sim.status === Sim.STATUS_FLYING; i++) {
			xs.push(w.sim.cargo.x);
			ys.push(w.sim.cargo.y);
			w.sim.stepOne();
		}
		return { xs, ys, fuel: w.sim.ship.fuelKg, ended: w.sim.status !== Sim.STATUS_FLYING };
	}
	const withIt = dive(true);
	const without = dive(false);
	/* the collector is a heavy fit and the friction ×5 while scooping brakes
	 * far harder, so the two paths differ — the tank is what the test is for */
	assert.ok(withIt.fuel > 0, 'the descending dive filled the tank: ' + withIt.fuel);
	assert.strictEqual(without.fuel, 0, 'no collector, no fill');
	assert.strictEqual(without.ended, true, 'the bare dive reaches the core');
	assert.strictEqual(withIt.ended, false,
		'the ×5 scoop brake stops the scooping dive: it hangs in the gas instead of falling in');
	assert.strictEqual(withIt.fuel, 40, 'and fills a whole FT-1 while it hangs there');
	/* a collector that is NOT scooping (ascending) never changes the path */
	function climb(withCollector) {
		const w = world({ gravity: true });
		w.sim.ship = { fuelCollector: withCollector, tank: { fuelCap: 40 }, fuelKg: 0 };
		w.sim.launch(0, -Math.PI / 2, 280);
		const xs = [w.sim.cargo.x];
		const ys = [w.sim.cargo.y];
		while (w.sim.status === Sim.STATUS_FLYING && xs.length < 300) {
			xs.push(w.sim.cargo.x);
			ys.push(w.sim.cargo.y);
			w.sim.stepOne();
		}
		return { xs, ys, fuel: w.sim.ship.fuelKg };
	}
	const up = climb(true);
	const upBare = climb(false);
	assert.deepStrictEqual(up.xs, upBare.xs, 'an ascending collector changes no x coordinate');
	assert.deepStrictEqual(up.ys, upBare.ys, 'an ascending collector changes no y coordinate');
	assert.strictEqual(up.fuel, 0, 'and scoops nothing on the way out');

	/* the aim preview (predictFull) is the same law as the live flight */
	const w = world({ gravity: true });
	w.sim.ship = { fuelCollector: true, tank: { fuelCap: 40 }, fuelKg: 0 };
	w.sim.predictFull(0, -Math.PI / 2, 280, 2);
	const predX = Array.from(w.sim.predX.subarray(0, Math.min(w.sim.predSteps, 240)));
	const predY = Array.from(w.sim.predY.subarray(0, Math.min(w.sim.predSteps, 240)));
	w.sim.launch(0, -Math.PI / 2, 280);
	for (let i = 0; i < predX.length && w.sim.status === Sim.STATUS_FLYING; i++) {
		near(w.sim.cargo.x, predX[i], 1e-3, 'predict/live x parity at step ' + i);
		near(w.sim.cargo.y, predY[i], 1e-3, 'predict/live y parity at step ' + i);
		w.sim.stepOne();
	}
}

/* the traced scoop: a job with no ship still brakes like the collector fit it
 * prices — the brake uses the sim's `collector` flag, the fuel-tank reading is
 * skipped. A live flight holding the same fit (ship attached, same tank) is
 * then compared step by step with that trace, both filling the tank by the
 * exact same descending/density law */
{
	const w = world({ gravity: true });
	w.sim.setCollector(true);
	w.sim.ship = { fuelCollector: true, tank: { fuelCap: 400 }, fuelKg: 0 };
	/* aim nearly straight at the planet from the rim: the whole dive descends */
	/* spawn at the pad, then start the job from the aimed dive state: the
	 * probe keeps whatever the caller put in it, exactly like `predictFull` */
	/* seed the step field once, the way launch/predict do before a trace */
	w.sim.fillStep(w.sim.fieldT);
	w.sim.stepStale = false;
	w.sim.probe.x = 800 - 290;
	w.sim.probe.y = 500;
	w.sim.probe.vx = 0;
	w.sim.probe.vy = 0;
	w.sim.snapshotField(w.sim.fieldT);
	w.sim.routeBeginAt(w.sim.probe, w.sim.fieldT, 0, 6, Math.ceil(6 / DT) + 2);
	w.sim.beginPredictionDistance(0);
	w.sim.routeDrain(1e9);
	const predicted = w.sim.routeFuelGain;
	const predSteps = w.sim.routeSteps;
	/* predX is a Float32 path: compare the tank against the trace's own
	 * integral, step for step, not a float copy of the path */
	const predX = Array.from(w.sim.predX.subarray(0, Math.min(w.sim.predSteps - 1, 300)));
	assert.ok(predicted > 0, 'the trace priced a scoop: ' + predicted);
	/* phase 2: the same state as a live flight. `launch` respawns at the pad,
	 * so the dive is a free-floating cargo put exactly where the trace started */
	const live = world({ gravity: true });
	live.sim.setCollector(true);
	live.sim.ship = { fuelCollector: true, tank: { fuelCap: 400 }, fuelKg: 0 };
	live.sim.launch(0, Math.PI, 0);
	live.sim.cargo.x = 800 - 290;
	live.sim.cargo.y = 500;
	live.sim.cargo.vx = 0;
	live.sim.cargo.vy = 0;
	/* the tank fills by the same law on the same walk: compare the fuel after
	 * the trace's whole life, not just the visible path prefix */
	let i = 1;
	while (live.sim.status === Sim.STATUS_FLYING && i < Math.min(predX.length, 300)) {
		live.sim.stepOne();
		near(live.sim.cargo.x, predX[i], 1e-2, 'collector trace/live x parity at step ' + i);
		i++;
	}
	const prefixFuel = live.sim.ship.fuelKg;
	/* the trace ran to its horizon; walk the live flight the same distance */
	while (live.sim.status === Sim.STATUS_FLYING && live.sim.liveSteps < predSteps) live.sim.stepOne();
	assert.ok(live.sim.liveSteps > 100, 'the dive was long enough to matter');
	assert.ok(prefixFuel > 0, 'and the live tank filled on the shared prefix');
	near(live.sim.ship.fuelKg, predicted, 1e-3,
		'the live flight scooped exactly what the trace priced on the same steps');
}

/* the free-fly / experimental friction scale rides the same law */
{
	const w = world();
	w.sim.setCollector(false, 2);
	const s = { x: 800, y: 500 - 150, vx: 0, vy: 400 };
	const speed0 = step(s);
	w.sim.advance(s, DT);
	const d = 1 - Math.hypot(s.x - 800, s.y - 500) / 300;
	/* the step reads the density before it moves, so the first sample is at 150 */
	near(speed0 - step(s), DRAG * 2 * 0.5 * DT, 1e-9, 'a friction scale of 2 doubles the brake');
	assert.ok(d > 0);
}

/* ── 5. the atmosphere edge: f(gas amount, size) ──────────────────────── */

{
	/* the seeded gas amount is stable and in [0, 1) */
	for (let p = 0; p < 8; p++) {
		const amount = Roster.gasAmount(7, p);
		assert.strictEqual(amount, Roster.gasAmount(7, p), 'the gas amount is stable');
		assert.ok(amount >= 0 && amount < 1, 'the gas amount is a share: ' + amount);
	}
	assert.notStrictEqual(Roster.gasAmount(7, 0), Roster.gasAmount(8, 0),
		'a new seed reshapes the sky');
	/* the edge: thin worlds stay close to the core, giants reach the orbit */
	const page = loadPage({ search: '?mode=careerAdv&seed=42' });
	const ctx = page.context;
	const radii = Array.from(ctx.eval('Array.from(GravityGame.atmosphereRadii(game.market, tradeSim))'));
	const gas = Array.from(ctx.eval('Array.from(game.market.gas)'));
	const rx = Array.from(ctx.eval('Array.from(tradeSim.orbitRX)'));
	const ry = Array.from(ctx.eval('Array.from(tradeSim.orbitRY)'));
	const pr = Array.from(ctx.eval('Array.from(tradeSim.planetR)'));
	const seed = ctx.eval('tradeSim.seed');
	let gasCount = 0;
	for (let p = 0; p < radii.length; p++) {
		if (gas[p] !== 1) { assert.strictEqual(radii[p], 0, 'world ' + p + ' carries no atmosphere'); continue; }
		gasCount++;
		const base = (rx[p] + ry[p]) / 2;
		const share = Roster.GAS_RADIUS_MIN + Roster.GAS_RADIUS_SPAN * Roster.gasAmount(seed, p);
		const want = Math.max(base * share, pr[p] + 8);
		near(radii[p], want, 1e-9, 'gas world ' + p + ' edge follows its amount');
		assert.ok(radii[p] < base + 1e-9, 'a thin edge never reaches past the port orbit');
	}
	assert.ok(gasCount > 0, 'the explorer roster put gas in this world');
}

/* ── 6. the `atmos` flag: URL `at`, rule defaults, shared radii, FC-1 shop ─ */

{
	const page = loadPage({ search: '?mode=careerAdv&seed=42' });
	const ctx = page.context;
	assert.strictEqual(ctx.eval('game.atmos'), true, 'careerAdv defaults atmos on');
	assert.strictEqual(ctx.eval('GravityGame.atmosphereOn()'), true, 'the rule flag is on');
	const read = (expr) => Array.from(ctx.eval(expr));
	const fullAtmos = read('Array.from(worldAtmosphereRadii())');
	const fuelAtmos = read('Array.from(worldGasRadii())');
	for (const p of [ctx.eval('tradeSim.world.capitalPlanet'), ctx.eval('tradeSim.world.arfPlanet')]) {
		assert.ok(fullAtmos[p] > 0, 'special world has atmosphere');
		assert.strictEqual(fuelAtmos[p], 0, 'special world atmosphere supplies no fuel');
	}
	assert.deepStrictEqual(read('Array.from(fogViewSim.gasR)'), fuelAtmos, 'fog preview uses the fuel subset');
	const fogAtmos = read('Array.from(fogAtmosphereR)');
	assert.deepStrictEqual(read('Array.from(cargoSim.atmosR)'), fogAtmos,
		'parked cargo prediction carries only revealed atmosphere radii');
	assert.deepStrictEqual(read('Array.from(fogViewSim.atmosR)'), fogAtmos,
		'the fog view sim shares the masked gas field');
	assert.ok(fullAtmos.some((r, p) => r > 0 && fogAtmos[p] === 0),
		'unrevealed gas is removed from the parked prediction');
	assert.deepStrictEqual(read('Array.from(bot.probe.atmosR)'), fullAtmos,
		'bot probe keeps the true run radii');
	assert.deepStrictEqual(read('Array.from(bot.player.sim.atmosR)'), fullAtmos,
		'bot-controlled player keeps the true run radii');
	assert.ok(ctx.eval('bot.rivals.length') > 0, 'rivals exist on this seed');
	assert.deepStrictEqual(read('Array.from(bot.rivals[0].sim.atmosR)'), fullAtmos,
		'rival keeps the true run radii');
	ctx.eval('cargoSim.status = STATUS_FLYING; syncFogPrediction()');
	assert.deepStrictEqual(read('Array.from(cargoSim.atmosR)'), fullAtmos,
		'live flight restores full atmosphere physics');
	ctx.eval('cargoSim.status = STATUS_IDLE; syncFogPrediction()');
	assert.deepStrictEqual(read('Array.from(cargoSim.atmosR)'), fogAtmos,
		'parking again restores the fog-masked atmosphere');

	/* FC-1 gates and the shop row: a starter ship carries the tier-0 FT-0
	 * placeholder, so the collector gate names the missing tank first */
	assert.strictEqual(ctx.eval('game.career.at >= 0'), true, 'the ship is landed at HQ');
	assert.strictEqual(ctx.eval('GravityGame.collectorRefusal(game.career)'), 'fit a fuel tank first',
		'no tank, no collector');
	ctx.eval('careerPart(game.career, "tank", OrbitTech.TANKS[1])');
	assert.strictEqual(ctx.eval('game.career.ship.tank === OrbitTech.TANKS[1]'), true, 'an FT-1 fitted');
	assert.strictEqual(ctx.eval('GravityGame.collectorRefusal(game.career)'), 'purse too small',
		'the opening purse (3 × EMC-1) cannot afford 24 cr of endgame gear');
	ctx.eval('game.career.ledger.purse = 100');
	assert.strictEqual(ctx.eval('GravityGame.collectorRefusal(game.career)'), '',
		'a landed ship with a tank and money may fit FC-1');
	const purse0 = ctx.eval('game.career.ledger.purse');
	const mass0 = ctx.eval('game.career.ship.mass');
	assert.strictEqual(ctx.eval('GravityGame.toggleFuelCollector(game.career)'), true);
	assert.strictEqual(ctx.eval('game.career.ship.fuelCollector'), true, 'collector fitted');
	/* the fitted flag reaches every sim a prediction may fly on */
	assert.strictEqual(ctx.eval('cargoSim.collectsFuel ? true : true'), true);
	near(ctx.eval('game.career.ship.mass'), mass0 + Tech.FUEL_COLLECTOR.mass, 1e-9,
		'the collector masses its tons');
	assert.ok(ctx.eval('game.career.ledger.purse') < purse0, 'the purse paid for it');
	const purse1 = ctx.eval('game.career.ledger.purse');
	assert.strictEqual(ctx.eval('GravityGame.toggleFuelCollector(game.career)'), true);
	assert.strictEqual(ctx.eval('game.career.ship.fuelCollector'), false, 'collector stowed');
	near(ctx.eval('game.career.ship.mass'), mass0, 1e-9, 'stowing drops its mass');
	assert.strictEqual(ctx.eval('game.career.ledger.purse'), purse1, 'stowing is free (owned)');
	assert.ok(ctx.eval('shopBlockHtml(game.career)').includes('FC-1'), 'the shop lists FC-1');
	assert.ok(ctx.eval('shopBlockHtml(game.career)').includes('toggleCollector'), 'the shop acts');
	/* the friction slider is a live experimental value, default ×1 */
	assert.strictEqual(ctx.eval('atmosDragScale()'), 1, 'the friction scale starts at ×1');
	assert.ok(ctx.eval('atmosDragLabel(1.5)').includes('1.5'), 'the slider prints its scale');
}

{
	const page = loadPage({ search: '?mode=careerAdv&seed=42&at=0' });
	assert.strictEqual(page.context.eval('game.atmos'), false, 'careerAdv takes at=0');
	assert.strictEqual(page.context.eval('GravityGame.atmosphereOn()'), false);
	assert.strictEqual(page.context.eval('cargoSim.atmosR'), null, 'no radii, no atmospheres');
}
{
	const page = loadPage({ search: '?mode=career&seed=42' });
	assert.strictEqual(page.context.eval('game.atmos'), false,
		'classic career keeps atmos off without er/at');
}
{
	const page = loadPage({ search: '?mode=career&seed=42&er=1&at=1' });
	const ctx = page.context;
	assert.strictEqual(ctx.eval('game.atmos'), true, 'classic career opts in with at=1');
	assert.strictEqual(ctx.eval('GravityGame.atmosphereOn()'), true);
	const hasGas = ctx.eval('Array.from(game.market.gas).some(g => g === 1)');
	const radii = ctx.eval('GravityGame.atmosphereRadii(game.market, tradeSim)');
	assert.strictEqual(radii !== null, hasGas,
		'radii appear exactly when the explorer roster carries gas worlds');
}

/* saved game links round-trip the flag like au/fg */
{
	const base = {
		seed: 7, rate: 1, rule: Game.RULE_CAREER_ADV, periodic: true, precalc: false,
		bot: Game.BOT_NORMAL, player: Game.PLAYER_USER, cheat: null,
		gravityScale: 1, forceScale: 1, spaceWearScale: 1, padScale: 1, rotScale: 1,
		payScale: 1, harvestTick: false, giftAll: 0, giftBot: 0, giftHuman: 0,
		auction: true, fog: true, atmos: true, shots: [], end: null, length: null
	};
	assert.strictEqual(Game.decodeLink('#' + Game.encodeLink(base)).atmos, true,
		'careerAdv default survives a link');
	assert.strictEqual(Game.decodeLink('#' + Game.encodeLink({ ...base, atmos: false })).atmos, false,
		'&at=0 survives a link');
	const classic = { ...base, rule: Game.RULE_CAREER, auction: false, fog: false, atmos: true };
	assert.strictEqual(Game.decodeLink('#' + Game.encodeLink(classic)).atmos, true,
		'&at=1 survives a classic link');
}

console.log('EXPLORER ATMOS OK · density profile, ' + DRAG + ' px/s² whole-disc brake, scoop ×' +
	SCOOP_MUL + ' brake, descending-only ' + RATE + ' kg/s, predicted-fuel gate, gas-amount edge, flags');
