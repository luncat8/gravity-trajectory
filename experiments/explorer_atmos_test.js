/*
 * Gas atmospheres & the FC-1 fuel collector (`0.8.21` §5, drafts/fuel-collector.md):
 * `ATMOS_DRAG` opposes velocity inside a gas world's `atmosR` disc (clamped so one
 * DT step can never reverse the ship), `FC-1` scoops `FUEL_COLLECT_KG_PER_SEC` of
 * tank fuel per live flight step inside the same disc, and every sim — live,
 * prediction, bot, helper, fog preview and scan probe — traces the same law.
 *
 * Run: node experiments/explorer_atmos_test.js
 */
'use strict';

const assert = require('assert');
const Game = require('../gravity_game.js');
const Sim = require('../gravity_sim.js');
const Tech = require('../orbit_tech.js');
const World = require('../orbit_world.js');
const { loadPage } = require('./dom_stub.js');

const DT = Sim.DT;
const DRAG = Sim.ATMOS_DRAG;
const RATE = Sim.FUEL_COLLECT_KG_PER_SEC;
const W = World.WORLD_W;
const H = World.WORLD_H;
const near = (actual, expected, tol, note) => assert.ok(Math.abs(actual - expected) <= tol,
	`${note}: ${actual} != ${expected} ±${tol}`);
const step = (state) => Math.sqrt(state.vx * state.vx + state.vy * state.vy);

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
	return { sim, x, y, radius, atmosR };
}

/* ── 1. braking only inside atmosR ─────────────────────────────────────── */

for (const periodic of [false, true]) {
	/* outside the disc the trajectory is bit-identical with and without the rule */
	const a = world({ periodic });
	const b = world({ periodic, noAtmos: true });
	const out = { x: 150, y: 800, vx: 300, vy: 12 };
	const s0 = JSON.parse(JSON.stringify(out));
	a.sim.advance(out, DT);
	b.sim.advance(s0, DT);
	assert.deepStrictEqual(out, s0, `outside atmosR nothing changes (periodic=${periodic})`);

	/* inside: a constant `DRAG` opposes the velocity, one clamp per DT step */
	const inside = { x: 600, y: 500 - 120, vx: 300, vy: 0 };
	const speed0 = step(inside);
	for (let i = 0; i < 120; i++) a.sim.advance(inside, DT);
	near(step(inside), speed0 - DRAG * 1.0, 1e-9,
		`one second inside loses exactly ${DRAG} px/s (periodic=${periodic})`);
	assert.ok(inside.vx > 0, 'the direction is preserved');
}

/* overlapping discs stack their braking; a masked gas world brakes nothing */
{
	const w = world({ gas2: true });
	/* (900, 350) sits inside both 300 px discs — one step must decelerate twice */
	const s = { x: 900, y: 500 - 150, vx: 300, vy: 0 };
	const speed0 = step(s);
	w.sim.advance(s, DT);
	near(step(s), speed0 - 2 * DRAG * DT, 1e-9, 'two containing discs decelerate twice');
	const m = world({ maskGas: 0 });
	const t = { x: 600, y: 500 - 120, vx: 300, vy: 0 };
	const t0 = step(t);
	m.sim.advance(t, DT);
	near(step(t), t0, 1e-12, 'a fog-masked gas world never brakes (preview = live law)');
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

/* periodic CSR and classic brute reads agree on the same walk */
{
	const a = world({ periodic: true });
	const b = world({ periodic: false });
	const s1 = { x: 500, y: 380, vx: 300, vy: -20 };
	const s2 = JSON.parse(JSON.stringify(s1));
	for (let i = 0; i < 240; i++) {
		a.sim.advance(s1, DT);
		b.sim.advance(s2, DT);
		assert.deepStrictEqual(s1, s2, 'index and brute-force atmospheres read identically at step ' + i);
	}
}

/* ── 2. escape without landing stays possible ──────────────────────────── */

for (const noAtmos of [false, true]) {
	const w = world({ gravity: true, noAtmos });
	const s = { x: 800 + 150, y: 500, vx: Sim.SPEED_MAX, vy: 0 };
	let minR = Infinity;
	for (let i = 0; i < Math.ceil(30 / DT); i++) {
		w.sim.advance(s, DT);
		const r = Math.sqrt((s.x - 800) * (s.x - 800) + (s.y - 500) * (s.y - 500));
		if (r < minR) minR = r;
	}
	const finalR = Math.sqrt((s.x - 800) * (s.x - 800) + (s.y - 500) * (s.y - 500));
	assert.ok(minR > 40 + 5, `escape never touches the planet (min ${minR.toFixed(1)} px, atmos=${!noAtmos})`);
	assert.ok(finalR > 300, `escape leaves the atmosphere (final ${finalR.toFixed(1)} px, atmos=${!noAtmos})`);
}

/* ── 3. FC-1 fly-through fuel collection ───────────────────────────────── */

/* the anchor fly-through (drafts/fuel-collector.md): a speed-300 shot grazing
 * the 300 px disc near the planet crosses ~595 px ≈ 1.98 s — `RATE` is set so
 * this fills ≈ 8 kg, 20% of an FT-1's 40 kg */
function flyThrough(withCollector, tankCap, fuelKg) {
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
	while (w.sim.status === Sim.STATUS_FLYING && w.sim.cargo.x < 800 + 300) {
		const dx = w.sim.cargo.x - 800;
		const dy = w.sim.cargo.y - 500;
		if (dx * dx + dy * dy < 300 * 300) inside++;
		w.sim.stepOne();
	}
	assert.ok(inside > 200, 'the fly-through really crossed the disc: ' + inside + ' steps');
	return { fuel: w.sim.ship.fuelKg, inside, mass: w.sim.ship.mass };
}

{
	const run = flyThrough(true, 40, 0);
	near(run.fuel, 8, 0.35, 'the anchor fly-through fills ≈ 8 kg (20% FT-1)');
	near(run.fuel, RATE * run.inside * DT, 1e-9, 'per-step scooping law holds exactly');
	assert.strictEqual(flyThrough(false, 40, 0).fuel, 0, 'no collector, no fill');
	assert.strictEqual(flyThrough(true, null, 0).fuel, 0, 'no tank, no fill');
	assert.strictEqual(flyThrough(true, 40, 40).fuel, 40, 'a full tank fills nothing');
	assert.strictEqual(flyThrough(true, 40, 39.5).fuel, 40, 'tank room caps the fill');
	/* `ship.mass` stays the dry+parts+cargo figure: tank fuel is priced at burn
	 * time (`impulseDeltaV`), so scooping must not move the ship's mass */
	assert.strictEqual(run.mass, 0, 'scooping never moves ship.mass');
}

/* the cycle-orbit anchor is the same law: an inner loop (r ≈ 239 px at 300 px/s,
 * ≈ 5 s inside) fills ≈ 20 kg = 50% of an FT-1 per cycle */
{
	near(RATE * 5, 20, 1e-9, '5 s inside fills 20 kg (50% FT-1 per cycle)');
	assert.ok(RATE * 5 < Tech.TANKS[1].fuelCap, 'a cycle stays within an FT-1');
}

/* ── 4. exact prediction / bot / live parity ───────────────────────────── */

{
	/* the live flight with an FC-1 scooping aboard traces the exact same
	 * trajectory as one without it — collection is mass-free by model */
	function liveTrace(withCollector) {
		const w = world({ gravity: true });
		w.sim.ship = { fuelCollector: withCollector, tank: { fuelCap: 40 }, fuelKg: 0 };
		w.sim.launch(0, 0.6, 260);
		const xs = [w.sim.cargo.x];
		const ys = [w.sim.cargo.y];
		while (w.sim.status === Sim.STATUS_FLYING && xs.length < 600) {
			xs.push(w.sim.cargo.x);
			ys.push(w.sim.cargo.y);
			w.sim.stepOne();
		}
		return { xs, ys, fuel: w.sim.ship.fuelKg, end: w.sim.status };
	}
	const withIt = liveTrace(true);
	const without = liveTrace(false);
	assert.deepStrictEqual(withIt.xs, without.xs, 'collector aboard changes no x coordinate');
	assert.deepStrictEqual(withIt.ys, without.ys, 'collector aboard changes no y coordinate');
	assert.ok(withIt.fuel > 0, 'the collector still filled the tank');

	/* the aim preview (predictFull) is the same law as the live flight */
	const w = world({ gravity: true });
	w.sim.ship = { fuelCollector: true, tank: { fuelCap: 40 }, fuelKg: 0 };
	w.sim.predictFull(0, 0.6, 260, 2);
	const predX = Array.from(w.sim.predX.subarray(0, Math.min(w.sim.predSteps, 240)));
	const predY = Array.from(w.sim.predY.subarray(0, Math.min(w.sim.predSteps, 240)));
	w.sim.launch(0, 0.6, 260);
	for (let i = 0; i < predX.length && w.sim.status === Sim.STATUS_FLYING; i++) {
		near(w.sim.cargo.x, predX[i], 1e-3, 'predict/live x parity at step ' + i);
		near(w.sim.cargo.y, predY[i], 1e-3, 'predict/live y parity at step ' + i);
		w.sim.stepOne();
	}
}

/* ── 5. the `atmos` flag: URL `at`, rule defaults, shared radii, FC-1 shop ─ */

{
	const page = loadPage({ search: '?mode=careerAdv&seed=42' });
	const ctx = page.context;
	assert.strictEqual(ctx.eval('game.atmos'), true, 'careerAdv defaults atmos on');
	assert.strictEqual(ctx.eval('GravityGame.atmosphereOn()'), true, 'the rule flag is on');
	const expect = Array.from(ctx.eval(
		'GravityGame.atmosphereRadii(game.market, tradeSim)'));
	const read = (expr) => Array.from(ctx.eval(expr));
	assert.deepStrictEqual(read('Array.from(cargoSim.atmosR)'), expect,
		'cargoSim carries the run radii');
	assert.deepStrictEqual(read('Array.from(bot.probe.atmosR)'), expect, 'bot probe parity');
	assert.deepStrictEqual(read('Array.from(bot.player.sim.atmosR)'), expect, 'bot player parity');
	assert.ok(ctx.eval('bot.rivals.length') > 0, 'rivals exist on this seed');
	assert.deepStrictEqual(read('Array.from(bot.rivals[0].sim.atmosR)'), expect, 'rival parity');
	const gas = read('Array.from(game.market.gas)');
	const rx = read('Array.from(tradeSim.orbitRX)');
	const ry = read('Array.from(tradeSim.orbitRY)');
	let gasCount = 0;
	for (let p = 0; p < expect.length; p++) {
		if (gas[p] === 1) {
			gasCount++;
			near(expect[p], (rx[p] + ry[p]) / 2, 1e-9, 'gas world ' + p + ' radius = mean orbit');
		} else {
			assert.strictEqual(expect[p], 0, 'world ' + p + ' carries no atmosphere');
		}
	}
	assert.ok(gasCount > 0, 'the explorer roster put gas in this world');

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

console.log('EXPLORER ATMOS OK · drag law, escape, FC-1 ' + RATE + ' kg/s ≈ 8 kg fly-through, parity, flags');
