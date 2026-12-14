/*
 * Can a collecting ship fly out of a gas planet? (0.8.24)
 *
 * The report behind this file: in the practice, a collector-filled tank was
 * not enough to climb back out of a gas world's disc — IMP-1/IMP-2 had
 * neither the thrust (one burn's cap) nor the exhaust speed (what a tank's kg
 * buy), and the collector's 10 t made the small hulls worse.
 *
 * The field is the shipped practice (seed 21250, two gas worlds), so the
 * depths and the wells are the ones a player meets: the escape Δv of a disc
 * is 3 px/s at 0.95 of its radius, ~14 at 0.9, ~31 at 0.8, ~50 at 0.7 and
 * ~90-120 deep inside — the whole reason a full FT-1 on IMP-2 (~22 px/s)
 * cannot leave, while IMP-2 on an FT-2 (~48) and IMP-3 on an FT-3 (~133) can.
 *
 * The practice opens on half an FT-2 (2026-12-11), so one check measures the
 * ration too: ~24 px/s leaves from 0.85 R and stalls at 0.8, which is what
 * makes the scoop, not the tank, the way deeper.
 *
 * Run: node experiments/atmos_escape_test.js
 */
'use strict';

const assert = require('assert');
const vm = require('vm');
const { loadPage } = require('./dom_stub.js');

const page = loadPage({ search: '?mode=freefly&seed=21250&fgw=2' });
page.runFrames(2, 16);
const get = expr => vm.runInContext(expr, page.context);

let passed = 0;
function check(name, fn) {
	fn();
	passed++;
	console.log('ok - ' + name);
}

/* the gas worlds of the booted practice: index, core, fuel-disc radius */
const GAS = JSON.parse(get(`(() => {
	const out = [];
	for (let p = 0; p < cargoSim.planetCount; p++) {
		if (!(cargoSim.gasR[p] > 0)) continue;
		out.push({ p: p, core: cargoSim.planetR[p], r: cargoSim.gasR[p] });
	}
	return JSON.stringify(out);
})()`));

/* the escape Δv of a disc at `frac` of its radius, measured on the live field:
 * a ship launched outward at that speed clears the air, anything slower falls
 * back in. This is the well the engines have to pay. */
function needDv(p, r0) {
	return get(`(() => {
		const p = ${p};
		const r0 = ${r0};
		function escapes(dv) {
			cargoSim.launch(p, 0, 0);
			cargoSim.cargo.x = cargoSim.planetX[p] + r0;
			cargoSim.cargo.y = cargoSim.planetY[p];
			cargoSim.cargo.vx = dv;
			cargoSim.cargo.vy = 0;
			for (let i = 0; i < 120 * 300; i++) {
				cargoSim.stepOne();
				if (cargoSim.status !== GravitySim.STATUS_FLYING) return false;
				const r = Math.hypot(cargoSim.cargo.x - cargoSim.planetX[p],
					cargoSim.cargo.y - cargoSim.planetY[p]);
				if (r > cargoSim.gasR[p] &&
					cargoSim.atmosphereDensity(cargoSim.cargo.x, cargoSim.cargo.y, 0, 0) === 0) return true;
			}
			return false;
		}
		let lo = 0;
		let hi = 4000;
		if (!escapes(hi)) return -1;
		for (let k = 0; k < 26; k++) {
			const mid = (lo + hi) / 2;
			if (escapes(mid)) hi = mid; else lo = mid;
		}
		return hi;
	})()`);
}

/* fly the fit for real: place it at `frac` of the disc, spend the whole tank
 * outward (each burn at the law's own cap), then coast until it is out of the
 * air or back on the ground */
function flyOut(p, frac, engineId, tankId, collector, fuelFrac) {
	const fuelShare = Number.isFinite(fuelFrac) ? fuelFrac : 1;
	return get(`(() => {
		const engine = OrbitTech.ENGINES.filter(e => e.id === '${engineId}')[0];
		const tank = OrbitTech.TANKS.filter(t => t.id === '${tankId}')[0];
		const ship = { hold: OrbitTech.HOLDS[0], engine: engine, tank: tank, obs: OrbitTech.OBS[0],
			fuelCollector: ${collector ? 'true' : 'false'},
			fuelKg: Math.round(tank.fuelCap * ${fuelShare}) };
		const mass = OrbitTech.shipMass(ship, 0);
		cargoSim.ship = ship;
		cargoSim.launch(${p}, 0, 0);
		cargoSim.cargo.x = cargoSim.planetX[${p}] + Math.max(cargoSim.planetR[${p}] + 3,
			cargoSim.gasR[${p}] * ${frac});
		cargoSim.cargo.y = cargoSim.planetY[${p}];
		cargoSim.cargo.vx = 0;
		cargoSim.cargo.vy = 0;
		let burned = 0;
		for (let guard = 0; guard < 64; guard++) {
			const fuel = ship.fuelKg;
			const cap = OrbitTech.burnLimit(fuel, engine, mass);
			if (!(cap > 1e-6)) break;
			const used = OrbitTech.impulseFuel(cap, engine, mass, fuel);
			if (!(used > 1e-9) || !cargoSim.burn(0, cap)) break;
			ship.fuelKg = fuel - used;
			burned += cap;
		}
		let escaped = false;
		for (let i = 0; i < 120 * 300; i++) {
			cargoSim.stepOne();
			if (cargoSim.status !== GravitySim.STATUS_FLYING) break;
			const r = Math.hypot(cargoSim.cargo.x - cargoSim.planetX[${p}],
				cargoSim.cargo.y - cargoSim.planetY[${p}]);
			if (r > cargoSim.gasR[${p}] &&
				cargoSim.atmosphereDensity(cargoSim.cargo.x, cargoSim.cargo.y, 0, 0) === 0) {
				escaped = true;
				break;
			}
		}
		return JSON.stringify({ escaped: escaped, burned: burned, fuel: ship.fuelKg, mass: mass });
	})()`);
}

const PRACTICE = 'IMP-2';
const PRACTICE_TANK = 'FT-2';

/* ── 1. the practice's own fit ─────────────────────────────────────────── */

check('the practice opens on IMP-2 + FT-2 + FC-1', () => {
	assert.strictEqual(get('game.career.ship.engine.id'), PRACTICE);
	assert.strictEqual(get('game.career.ship.tank.id'), PRACTICE_TANK);
	assert.strictEqual(get('game.career.ship.fuelCollector'), true);
	assert.strictEqual(GAS.length, 2, 'two gas worlds in the field');
});

check('the practice fit climbs out of both gas worlds at 0.75 R', () => {
	for (const world of GAS) {
		const need = needDv(world.p, world.r * 0.75);
		const run = JSON.parse(flyOut(world.p, 0.75, PRACTICE, PRACTICE_TANK, true));
		assert.strictEqual(run.escaped, true,
			'planet ' + world.p + ' at 0.75 R (needs ' + need.toFixed(0) + ' px/s)');
	}
});

check('the opening half tank leaves the rim, not the middle', () => {
	/* the practice opens on half an FT-2 (2026-12-11), so the first dive has a
	 * ceiling: it leaves from ~0.85 R and stalls at 0.8 R. The scoop on the way
	 * down is what buys a deeper start, which is the lesson the ration is for */
	for (const world of GAS) {
		const rim = JSON.parse(flyOut(world.p, 0.85, PRACTICE, PRACTICE_TANK, true, 0.5));
		assert.strictEqual(rim.escaped, true, 'planet ' + world.p + ' leaves from 0.85 R');
	}
	const deep = JSON.parse(flyOut(GAS[0].p, 0.8, PRACTICE, PRACTICE_TANK, true, 0.5));
	assert.strictEqual(deep.escaped, false, 'and stalls at 0.8 R');
	const full = JSON.parse(flyOut(GAS[0].p, 0.85, PRACTICE, PRACTICE_TANK, true));
	assert.ok(full.burned > deep.burned * 1.8,
		'half a tank is half the Δv: ' + deep.burned.toFixed(1) + ' of ' + full.burned.toFixed(1));
});

check('a full FT-1 on IMP-2 is not enough (the reported fit)', () => {
	const run = JSON.parse(flyOut(GAS[0].p, 0.8, PRACTICE, 'FT-1', true));
	assert.strictEqual(run.escaped, false,
		'IMP-2 + FT-1 + FC-1 stalls at 0.8 R: ' + run.burned.toFixed(1) + ' px/s of a full tank');
});

check('IMP-1 stays the space engine', () => {
	const run = JSON.parse(flyOut(GAS[0].p, 0.9, 'IMP-1', 'FT-1', true));
	assert.strictEqual(run.escaped, false, 'IMP-1 + FT-1 + FC-1 stays in the air');
	assert.strictEqual(run.burned < 5, true, 'and it has almost nothing to spend: ' + run.burned.toFixed(1));
});

check('IMP-3 + FT-3 climbs out from deep inside', () => {
	const run = JSON.parse(flyOut(GAS[0].p, 0.4, 'IMP-3', 'FT-3', true));
	assert.strictEqual(run.escaped, true, 'a top fit leaves from 0.4 R');
	assert.strictEqual(run.burned > 100, true, 'on a > 100 px/s tank: ' + run.burned.toFixed(1));
});

check('the ladder is ordered by how deep it can leave from', () => {
	/* the same tank, rung by rung: the deepest fraction of the disc each one
	 * clears. IMP-1 never leaves, IMP-2 leaves from the rim, IMP-3 deeper. */
	const depth = (engineId) => {
		for (const frac of [0.4, 0.5, 0.6, 0.7, 0.8, 0.9]) {
			if (JSON.parse(flyOut(GAS[0].p, frac, engineId, 'FT-2', true)).escaped) return frac;
		}
		return 1;
	};
	const imp1 = depth('IMP-1');
	const imp2 = depth(PRACTICE);
	const imp3 = depth('IMP-3');
	assert.strictEqual(imp1 > 0.9, true, 'IMP-1 only leaves at the very rim: ' + imp1);
	assert.strictEqual(imp2 < 0.8, true, 'IMP-2 leaves from inside: ' + imp2);
	assert.strictEqual(imp3 < imp2, true, 'IMP-3 leaves deeper than IMP-2: ' + imp3 + ' vs ' + imp2);
});

/* ── 2. the well, for the record ───────────────────────────────────────── */

check('the discs are deep enough that a tank of Δv is the whole fight', () => {
	const shallow = needDv(GAS[0].p, GAS[0].r * 0.95);
	const deep = needDv(GAS[0].p, GAS[0].r * 0.5);
	assert.strictEqual(shallow < 10, true, 'a rim graze needs a nudge: ' + shallow.toFixed(1));
	assert.strictEqual(deep > 50, true, 'a dive needs a real tank: ' + deep.toFixed(1));
});

/* ── 3. scooping while it climbs ───────────────────────────────────────── */

check('the scoop keeps working on the way down and stops on the way up', () => {
	const rate = get(`(() => {
		const ship = { hold: OrbitTech.HOLDS[0], engine: OrbitTech.ENGINES[1],
			tank: OrbitTech.TANKS[2], obs: OrbitTech.OBS[0], fuelCollector: true, fuelKg: 0 };
		cargoSim.ship = ship;
		const p = ${GAS[0].p};
		cargoSim.launch(p, 0, 0);
		cargoSim.cargo.x = cargoSim.planetX[p] + cargoSim.gasR[p] * 0.5;
		cargoSim.cargo.y = cargoSim.planetY[p];
		cargoSim.cargo.vx = -12;
		cargoSim.cargo.vy = 0;
		const before = ship.fuelKg;
		for (let i = 0; i < 30; i++) cargoSim.stepOne();
		const gained = ship.fuelKg - before;
		/* now climb: the same gas must add nothing */
		ship.fuelKg = 0;
		for (let i = 0; i < 30; i++) {
			cargoSim.cargo.vx = Math.abs(cargoSim.cargo.vx) + 0.5;
			cargoSim.stepOne();
		}
		return JSON.stringify({ gained: gained, climbed: ship.fuelKg });
	})()`);
	const run = JSON.parse(rate);
	/* the floor tracks FUEL_COLLECT_KG_PER_SEC: at the 56 kg/s law this is
	 * the same >5 kg the check always asked for (slightly stricter — 5.6),
	 * and at the slowed endless rate it asks for the same density in the
	 * same 0.25 s rather than a stale absolute (0.8.27). */
	const RATE = get('GravitySim.FUEL_COLLECT_KG_PER_SEC');
	assert.strictEqual(run.gained > RATE * 0.1, true,
		'a descending dive scoops in 0.25 s: ' + run.gained.toFixed(1) + ' kg (need > ' + (RATE * 0.1).toFixed(2) + ')');
	assert.strictEqual(run.climbed, 0, 'and an ascending ship scoops nothing');
});

console.log('\nATMOS ESCAPE OK · ' + passed + ' checks · the practice fit (' +
	GAS.length + ' gas worlds, seed 21250) leaves the air, IMP-1 does not');
