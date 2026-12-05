/* 0.8.10 stage 2: opt-in GravitySim integration, readiness, invalidation,
 * adoption and live/full/fast/sliced agreement. No page flag or cache wiring.
 * Run: node experiments/precalc_sim_test.js
 */
'use strict';
const assert = require('assert');
const Sim = require('../gravity_sim.js');
const FFT = require('../gravity_fft.js');

let checks = 0;
function check(name, fn) {
	fn();
	checks++;
	console.log('PASS ' + name);
}

function make({ enabled = true, moving = false, periodic = false, count = 3, strength } = {}) {
	const sim = new Sim(1600, 1000);
	const x = new Float64Array(Sim.MAX_BODIES);
	const y = new Float64Array(Sim.MAX_BODIES);
	const r = new Float64Array(Sim.MAX_BODIES).fill(18);
	const g = strength || new Float64Array(Sim.MAX_BODIES).fill(1);
	for (let i = 0; i < Sim.MAX_BODIES; i++) {
		x[i] = 220 + (i % 12) * 100;
		y[i] = 220 + Math.floor(i / 12) * 32;
	}
	const orbit = new Float64Array(Sim.MAX_BODIES).fill(65);
	const cos = new Float64Array(Sim.MAX_BODIES).fill(1);
	const sin = new Float64Array(Sim.MAX_BODIES);
	const fill = (t, outX, outY, n) => {
		for (let i = 0; i < n; i++) {
			outX[i] = x[i] + (moving ? 10 * Math.cos(t) : 0);
			outY[i] = y[i];
		}
	};
	sim.setPeriodic(periodic);
	sim.setPrecalc(enabled);
	sim.setPlanets(count, x, y, r, orbit, orbit, cos, sin);
	sim.setField(count, r, g, fill, !moving);
	return sim;
}

function ready(sim) {
	let slices = 0;
	while (!sim.preparePrecalc(4096, 1000)) assert(++slices < 10000);
	return sim.precalcGrid();
}

check('default-off, moving and periodic sims never allocate a classic grid', () => {
	const fresh = new Sim(1600, 1000);
	assert.strictEqual(fresh.precalc, false);
	for (const sim of [make({ enabled: false }), make({ moving: true }), make({ periodic: true })]) {
		const before = FFT.solves;
		assert.strictEqual(sim.preparePrecalc(), true);
		assert.strictEqual(sim.precalcGrid(), null);
		assert.strictEqual(sim.precalcJob_, null);
		assert.strictEqual(sim.precalcBuilds, 0);
		sim.fieldAt(700, 500, {});
		assert.strictEqual(FFT.solves - before, sim.periodic ? 1 : 0);
	}
	const movingOn = make({ moving: true });
	const movingOff = make({ enabled: false, moving: true });
	movingOn.fieldRate = movingOff.fieldRate = 0.5;
	movingOn.launch(0, 0.4, 200);
	movingOff.launch(0, 0.4, 200);
	for (let i = 0; i < 240; i++) {
		movingOn.stepOne(); movingOff.stepOne();
		assert.deepStrictEqual(movingOn.cargo, movingOff.cargo);
	}
});

check('physics queries fail before mutation instead of building or silently changing law', () => {
	const sim = make();
	const cargo = { ...sim.cargo };
	const probe = { ...sim.probe };
	const out = { ax: 99, ay: 88 };
	for (const query of [
		() => sim.fieldAt(700, 500, out),
		() => sim.advance(sim.cargo, Sim.DT),
		() => sim.launch(0, 0, 200),
		() => sim.predict(0, 0, 200),
		() => sim.predictFull(0, 0, 200, 20),
		() => sim.predictFast(0, 0, 200, 20),
		() => sim.routeBegin(0, 0, 200, 20)
	]) {
		assert.throws(query, /precalc field not ready/);
		assert.deepStrictEqual(sim.cargo, cargo);
		assert.deepStrictEqual(sim.probe, probe);
		assert.deepStrictEqual(out, { ax: 99, ay: 88 });
		assert.strictEqual(sim.status, Sim.STATUS_IDLE);
		assert.strictEqual(sim.routeActive, false);
		assert.strictEqual(sim.precalcBuilds, 0);
	}
	assert.strictEqual(sim.preparePrecalc(17, 1000), false);
	assert.strictEqual(sim.precalcJob_.completedCells, 17);
	assert.strictEqual(sim.precalcGrid(), null);
	assert.throws(() => sim.launch(0, 0, 200), /not ready/);
	ready(sim);
	const snap = sim.precalcGrid();
	assert.strictEqual(snap.minX, -400);
	assert.strictEqual(snap.minY, -250);
	assert.strictEqual(snap.worldW, 2400);
	assert.strictEqual(snap.worldH, 1500);
	const expected = snap.sample(700, 500, sim.gravityScale, {});
	assert.deepStrictEqual(sim.fieldAt(700, 500, out), expected);
	assert.strictEqual(sim.precalcBuilds, 1);
});

check('refresh/spawn/fill/prediction/scales and identical setters retain the snapshot', () => {
	const sim = make();
	const snap = ready(sim);
	for (let i = 0; i < 3; i++) {
		sim.fieldT += 10;
		sim.refreshField();
		sim.fillStep(sim.fieldT);
		sim.spawn(sim.probe, 0, 0.3, 200, sim.fieldT);
		sim.setScales(0.25 + i, 1);
		sim.setPrecalc(true);
		assert.strictEqual(sim.setCount(sim.bodyCount), false);
		assert.strictEqual(sim.setStrength(0, sim.strength[0]), false);
		sim.setField(sim.bodyCount, sim.bodyR, sim.strength, sim.fillField, true);
		sim.predictFast(0, 0.3, 200, 2);
		assert.strictEqual(ready(sim), snap);
	}
	assert.strictEqual(sim.precalcBuilds, 1);
	assert.deepStrictEqual(sim.fieldAt(700, 500, {}), snap.sample(700, 500, 2.25, {}));
});

check('each field/strength/count/mask/extent/law change discards old state and builds once', () => {
	const sim = make();
	ready(sim);
	const changes = [
		() => sim.setStrength(1, -2),
		() => sim.resetField(),
		() => sim.setCount(2),
		() => sim.setCount(3),
		() => { sim.strength[2] = 4; sim.invalidateField(); },
		() => sim.setPlanetMask(new Uint8Array(Sim.MAX_BODIES).fill(1)),
		() => sim.setField(3, sim.bodyR, sim.strength.slice(), sim.fillField, true),
		() => { const fill = sim.fillField; sim.setField(3, sim.bodyR, sim.strength, (...a) => fill(...a), true); },
		() => { sim.bodyX[1] += 7; sim.invalidateField(); },
		() => sim.setWorldSize(4800, 1000),
		() => { sim.setPrecalc(false); sim.setPrecalc(true); },
		() => { sim.setPeriodic(true); sim.setPeriodic(false); }
	];
	for (const change of changes) {
		const before = sim.precalcBuilds;
		const old = sim.precalcGrid();
		change();
		assert.strictEqual(sim.precalcGrid(), null);
		assert.strictEqual(sim.precalcJob_, null);
		assert.throws(() => sim.fieldAt(700, 500, {}), /not ready/);
		const next = ready(sim);
		assert.notStrictEqual(next, old);
		assert.strictEqual(sim.precalcBuilds, before + 1);
		assert.strictEqual(ready(sim), next);
	}
	assert.strictEqual(sim.precalcGrid().worldW, 7200);
});

check('invalidations cancel partial jobs and stale sliced predictions', () => {
	const sim = make();
	sim.preparePrecalc(32, 1000);
	const abandoned = sim.precalcJob_;
	sim.setStrength(0, -1);
	assert.strictEqual(sim.precalcJob_, null);
	const snap = ready(sim);
	assert.strictEqual(abandoned.completedCells, 32);
	assert.strictEqual(sim.precalcBuilds, 2);
	assert.strictEqual(snap.fieldRevision, sim.precalcRevision_);
	sim.routeBegin(0, 0, 200, 20);
	assert.strictEqual(sim.routeActive, true);
	sim.invalidateField();
	assert.strictEqual(sim.routeActive, false);
	assert.strictEqual(sim.predCount, 0);
	ready(sim);
	assert.strictEqual(sim.routeStep(1), true);
	assert.strictEqual(sim.predCount, 0);
});

check('moving/static transitions discard pending grids, and pending live steps do not advance the clock', () => {
	const sim = make();
	sim.preparePrecalc(32, 1000);
	sim.setField(sim.bodyCount, sim.bodyR, sim.strength, sim.fillField, false);
	assert.strictEqual(sim.precalcJob_, null);
	assert.strictEqual(sim.precalcGrid(), null);
	assert.strictEqual(sim.preparePrecalc(), true);
	sim.fieldAt(700, 500, {});
	assert.strictEqual(sim.precalcBuilds, 1);
	sim.setField(sim.bodyCount, sim.bodyR, sim.strength, sim.fillField, true);
	ready(sim);
	sim.launch(0, 0.7, 240);
	const cargo = { ...sim.cargo };
	const acc = sim.acc;
	sim.invalidateField();
	assert.throws(() => sim.stepOne(), /not ready/);
	assert.throws(() => sim.step(0.05), /not ready/);
	assert.throws(() => sim.predictBurn(1, 10, 1000), /not ready/);
	assert.deepStrictEqual(sim.cargo, cargo);
	assert.strictEqual(sim.acc, acc);
	assert.strictEqual(sim.liveSteps, 0);
});

check('compatible probes share the owner job/snapshot, follow invalidation and do not mutate it', () => {
	const owner = make();
	const probe = make({ strength: owner.strength });
	probe.setPrecalc(true, owner);
	assert.strictEqual(probe.preparePrecalc(23, 1000), false);
	assert.strictEqual(owner.precalcJob_.completedCells, 23);
	assert.strictEqual(probe.precalcJob_, null);
	const snap = ready(probe);
	assert.strictEqual(snap, owner.precalcGrid());
	assert.strictEqual(owner.precalcBuilds, 1);
	assert.strictEqual(probe.precalcBuilds, 0);
	const ax = snap.ax.slice();
	probe.setScales(3, 1);
	probe.predictFast(0, 0.3, 200, 10);
	assert.deepStrictEqual(snap.ax, ax);
	probe.routeBegin(0, 0.3, 200, 10);
	owner.setStrength(1, -2);
	assert.strictEqual(owner.precalcGrid(), null);
	assert.strictEqual(probe.precalcGrid(), null);
	assert.throws(() => probe.fieldAt(700, 500, {}), /not ready/);
	const next = ready(probe);
	assert.notStrictEqual(next, snap);
	assert.strictEqual(next, owner.precalcGrid());
	assert.strictEqual(probe.precalcBuilds, 0);
	assert.strictEqual(owner.precalcBuilds, 2);
	assert.strictEqual(probe.routeActive, false);
});

check('mismatched fields never adopt; local edits detach; cyclic borrowing is rejected', () => {
	const owner = make();
	const probes = [make(), make(), make(), make()];
	probes[0].setCount(2);
	probes[1].setWorldSize(800, 500);
	probes[2].bodyX[0] += 1;
	probes[3].setStrength(0, -2);
	const ownerSnap = ready(owner);
	for (const probe of probes) {
		probe.setPrecalc(true, owner);
		const snap = ready(probe);
		assert.notStrictEqual(snap, ownerSnap);
		assert.strictEqual(probe.precalcSource_, null);
		assert.strictEqual(probe.precalcBuilds, 1);
	}
	const probe = make();
	probe.setPrecalc(true, owner);
	assert.strictEqual(ready(probe), ownerSnap);
	probe.setStrength(0, -1);
	assert.strictEqual(probe.precalcSource_, null);
	assert.notStrictEqual(ready(probe), ownerSnap);
	assert.strictEqual(owner.precalcGrid(), ownerSnap);
	assert.throws(() => owner.setPrecalc(true, owner), /cyclic/);
	probe.setPrecalc(true, owner);
	assert.throws(() => owner.setPrecalc(true, probe), /cyclic/);
});

check('borrower strength edits copy shared source arrays before detaching from their owner', () => {
	for (const reset of [false, true]) {
		const owner = make();
		owner.setStrength(0, -2);
		const ownerSnap = ready(owner);
		const probe = make({ strength: owner.strength });
		probe.setPrecalc(true, owner);
		assert.strictEqual(ready(probe), ownerSnap);
		if (reset) probe.resetField();
		else probe.setStrength(0, 4);
		assert.notStrictEqual(probe.strength, owner.strength);
		assert.strictEqual(probe.precalcSource_, null);
		assert.strictEqual(owner.strength[0], -2);
		assert.strictEqual(owner.precalcGrid(), ownerSnap);
		assert.strictEqual(probe.strength[0], reset ? 1 : 4);
		assert.notStrictEqual(ready(probe), ownerSnap);
	}
});

check('masked high-index source edits cannot reuse the previous snapshot', () => {
	const sim = make({ count: Sim.MAX_BODIES });
	sim.strength.fill(0);
	sim.strength[191] = 5;
	sim.invalidateField();
	const first = ready(sim);
	const before = sim.fieldAt(700, 500, {});
	sim.strength[191] = -2;
	sim.invalidateField();
	const next = ready(sim);
	const after = sim.fieldAt(700, 500, {});
	assert.notStrictEqual(next, first);
	assert(Math.abs(before.ax + after.ax * 2.5) < 1e-5);
	assert(Math.abs(before.ay + after.ay * 2.5) < 1e-5);
});

check('live, full, fast, sliced and burn prediction use identical grid physics', () => {
	const sim = make();
	const snap = ready(sim);
	const angle = 0.7;
	const speed = 240;
	const horizon = 12;
	const advance = sim.advance;
	let path;
	sim.advance = function (state, dt) {
		advance.call(this, state, dt);
		path.push(state.x, state.y, state.vx, state.vy);
	};
	path = [];
	sim.predictFull(0, angle, speed, horizon);
	const full = path;
	const expected = [sim.predReason, sim.predBody, sim.predSteps, sim.predLength, sim.predFarthest];
	assert(full.length > 400);
	path = [];
	sim.predictFast(0, angle, speed, horizon);
	assert.deepStrictEqual(path, full);
	path = [];
	sim.routeBegin(0, angle, speed, horizon);
	while (!sim.routeStep(0.01)) { /* bounded slices */ }
	assert.deepStrictEqual(path, full);
	assert.deepStrictEqual([sim.predReason, sim.predBody, sim.predSteps, sim.predLength, sim.predFarthest], expected);
	path = [];
	sim.stepLimit = Math.ceil(horizon / Sim.DT);
	sim.limitReason = Sim.END_TIME;
	sim.launch(0, angle, speed);
	while (sim.status === Sim.STATUS_FLYING) sim.stepOne();
	assert.deepStrictEqual(path, full);
	assert.strictEqual(sim.endReason, expected[0]);
	assert.strictEqual(sim.liveSteps, expected[2]);
	assert.strictEqual(sim.flightLength, expected[3]);
	assert.strictEqual(sim.farthest, expected[4]);
	// A live continuation with a real impulse matches the burn forecast step for step.
	sim.clear();
	sim.launch(0, angle, speed);
	for (let i = 0; i < 120; i++) sim.stepOne();
	assert.strictEqual(sim.status, Sim.STATUS_FLYING);
	path = [];
	sim.predictBurn(1.2, 25, 1e9);
	const burn = path;
	path = [];
	assert.strictEqual(sim.burn(1.2, 25), true);
	while (sim.status === Sim.STATUS_FLYING) sim.stepOne();
	assert.deepStrictEqual(path, burn);
	assert.strictEqual(sim.precalcGrid(), snap);
	assert.strictEqual(sim.precalcBuilds, 1);
});

console.log('PRECALC SIM OK (' + checks + ' checks)');
