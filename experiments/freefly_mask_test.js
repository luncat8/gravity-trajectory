/* 0.8.22 fog modes step 3: the mask fog's weight map, wrapped snapshot and
 * sim hook. Node-only (no page): coarse vs full-resolution weights, the
 * disc-complement rule, `fieldAt` masked vs true, the periodic/endless
 * refusal, and determinism. Run: node experiments/freefly_mask_test.js
 */
'use strict';
const assert = require('assert');
const GravityGrid = require('../gravity_grid.js');
const Sim = require('../gravity_sim.js');

let checks = 0;
function check(name, fn) {
	fn();
	checks++;
	console.log('PASS ' + name);
}

const W = 3200;
const H = 2000;

/* a finished true snapshot over a classic world: three bodies, drained to
 * readiness the way the page's pump does */
function trueWorld() {
	const sim = new Sim(W, H);
	const x = new Float64Array(Sim.MAX_BODIES);
	const y = new Float64Array(Sim.MAX_BODIES);
	const r = new Float64Array(Sim.MAX_BODIES).fill(24);
	const g = new Float64Array(Sim.MAX_BODIES).fill(1);
	x[0] = 800; y[0] = 500;
	x[1] = 2400; y[1] = 1500;
	x[2] = 1600; y[2] = 1000;
	g[2] = 3;
	const orbit = new Float64Array(Sim.MAX_BODIES);
	const cos = new Float64Array(Sim.MAX_BODIES).fill(1);
	const sin = new Float64Array(Sim.MAX_BODIES);
	const fill = (t, ox, oy, n) => {
		for (let i = 0; i < n; i++) { ox[i] = x[i]; oy[i] = y[i]; }
	};
	sim.setPrecalc(true);
	sim.setPlanets(3, x, y, r, orbit, orbit, cos, sin);
	sim.setField(3, r, g, fill, true);
	let guard = 0;
	while (!sim.preparePrecalc(1 << 20, 1000)) assert(++guard < 10000);
	const snapshot = sim.precalcGrid();
	assert.ok(snapshot, 'the true grid finished');
	return { sim, snapshot };
}

check('mask geometry: coarse square cells vs the force grid full resolution', () => {
	const { snapshot } = trueWorld();
	const coarse = GravityGrid.maskGeometry(snapshot, 'cpu');
	assert.strictEqual(coarse.coarse, true);
	assert.strictEqual(coarse.maskX, 16, 'about 16 cells across the padded width');
	assert.strictEqual(coarse.maskY, 10, '10 cells down the padded height');
	assert.strictEqual(coarse.dx, coarse.dy, 'square cells');
	assert.strictEqual(coarse.minX, snapshot.minX, 'coarse map shares the force grid origin');
	assert.strictEqual(coarse.minY, snapshot.minY);
	const full = GravityGrid.maskGeometry(snapshot, 'gpu');
	assert.strictEqual(full.coarse, false);
	assert.strictEqual(full.maskX, snapshot.gridX, 'full resolution keeps the force axes');
	assert.strictEqual(full.maskY, snapshot.gridY);
	assert.strictEqual(full.dx, snapshot.dx);
});

check('coarse weights are binary; full resolution carries a smooth rim', () => {
	const { snapshot } = trueWorld();
	const cleared = [{ x: 1600, y: 1000, r: 400 }];
	const coarse = GravityGrid.buildMask(
		GravityGrid.maskGeometry(snapshot, 'cpu'), cleared, []);
	let ones = 0;
	for (const w of coarse.weight) {
		assert.ok(w === 0 || w === 1, 'coarse weight is a cell-centre bit, got ' + w);
		if (w === 1) ones++;
	}
	assert.ok(ones > 0, 'the brush cleared cells');
	const full = GravityGrid.buildMask(
		GravityGrid.maskGeometry(snapshot, 'gpu'), cleared, []);
	let mid = 0;
	let core = 0;
	for (const w of full.weight) {
		if (w === 1) core++;
		if (w > 0 && w < 1) mid++;
	}
	assert.ok(core > 0, 'full resolution reads full visibility through the disc');
	assert.ok(mid > 0, 'and a smoothstep across the rim band');
});

check('the hidden disc wins even inside a brush (disc complement)', () => {
	const { snapshot } = trueWorld();
	const geometry = GravityGrid.maskGeometry(snapshot, 'cpu');
	const hiddenCenter = {
		x: geometry.minX + 8.5 * geometry.dx,
		y: geometry.minY + 5.5 * geometry.dy
	};
	const cleared = [{ ...hiddenCenter, r: 400 }];
	const hidden = [{ ...hiddenCenter, r: 250 }];
	const coarse = GravityGrid.buildMask(geometry, cleared, hidden);
	/* use cell centres on the actual padded map: the hidden well is 0 even
	 * under the brush, while the next coarse cell is still readable */
	const at = (mask, cx, cy) => mask.weight[
		Math.floor((cy - mask.minY) / mask.dy) * mask.maskX +
		Math.floor((cx - mask.minX) / mask.dx)];
	assert.strictEqual(at(coarse, hiddenCenter.x, hiddenCenter.y), 0, 'hidden well inside the brush');
	assert.strictEqual(at(coarse, hiddenCenter.x + geometry.dx, hiddenCenter.y), 1,
		'brush outside the well');
	const full = GravityGrid.buildMask(
		GravityGrid.maskGeometry(snapshot, 'gpu'), cleared, hidden);
	assert.strictEqual(at(full, hiddenCenter.x, hiddenCenter.y), 0, 'full resolution hides the well too');
});

check('fieldAt: masked equals true inside the brush, zero over a hidden well', () => {
	const { sim, snapshot } = trueWorld();
	const masked = GravityGrid.maskedSnapshot(snapshot, GravityGrid.buildMask(
		GravityGrid.maskGeometry(snapshot, 'cpu'),
		[{ x: 800, y: 500, r: 500 }],
		[{ x: 2400, y: 1500, r: 300 }]));
	assert.strictEqual(sim.setMaskedGrid(masked), true, 'a classic sim accepts the mask');
	const out = { ax: 0, ay: 0 };
	const truth = { ax: 0, ay: 0 };
	/* inside the cleared brush, away from the hidden disc: weight is exactly
	 * 1, so the masked sample is bit-identical to the true one */
	sim.fieldAt(800, 700, out);
	snapshot.sample(800, 700, sim.gravityScale, truth);
	assert.strictEqual(out.ax, truth.ax, 'masked ax equals truth in the brush');
	assert.strictEqual(out.ay, truth.ay, 'masked ay equals truth in the brush');
	/* advance is the route's hot sampler, not fieldAt: inside the brush its
	 * first Euler step must use exactly the same true acceleration */
	const inside = { x: 800, y: 700, vx: 0, vy: 0 };
	sim.advance(inside, 0.001);
	assert.strictEqual(inside.vx, out.ax * 0.001, 'advance keeps true ax inside the brush');
	assert.strictEqual(inside.vy, out.ay * 0.001, 'advance keeps true ay inside the brush');
	/* over the hidden well the weight is 0: zero acceleration, while the
	 * truth there is a real pull — the intended lie */
	sim.fieldAt(2400, 1500, out);
	snapshot.sample(2400, 1500, sim.gravityScale, truth);
	assert.ok(out.ax === 0, 'hidden well reads zero ax');
	assert.ok(out.ay === 0, 'hidden well reads zero ay');
	assert.ok(Math.hypot(truth.ax, truth.ay) > 0, 'the true field is not zero there');
	const hidden = { x: 2400, y: 1500, vx: 0, vy: 0 };
	sim.advance(hidden, 0.001);
	assert.ok(hidden.vx === 0 && hidden.vy === 0, 'advance cannot see the hidden well');
	/* open space outside every cleared disc: skipped, as asked */
	sim.fieldAt(3000, 100, out);
	assert.ok(out.ax === 0, 'masked area is skipped');
	assert.ok(out.ay === 0, 'masked area is skipped');
	assert.strictEqual(sim.setMaskedGrid(null), true, 'and clears back to the truth');
	const trueStep = { x: 2400, y: 1500, vx: 0, vy: 0 };
	sim.advance(trueStep, 0.001);
	assert.ok(Math.hypot(trueStep.vx, trueStep.vy) > 0,
		'clearing the mask restores the hidden well to advance');
	sim.fieldAt(800, 700, out);
	snapshot.sample(800, 700, sim.gravityScale, truth);
	assert.strictEqual(out.ax, truth.ax, 'cleared sim samples the true grid again');
});

check('periodic and endless sims refuse the mask (the torus rule)', () => {
	const { snapshot } = trueWorld();
	const mask = GravityGrid.maskedSnapshot(snapshot, GravityGrid.buildMask(
		GravityGrid.maskGeometry(snapshot, 'cpu'), [], []));
	const periodic = new Sim(1600, 1000);
	periodic.setPeriodic(true);
	assert.strictEqual(periodic.setMaskedGrid(mask), false, 'the torus refuses');
	assert.strictEqual(periodic.maskedGrid_, null, 'and keeps none');
	const endless = new Sim(1600, 1000);
	endless.endless = true;
	assert.strictEqual(endless.setMaskedGrid(mask), false, 'the endless map refuses');
	assert.strictEqual(endless.maskedGrid_, null, 'and keeps none');
});

check('builds are deterministic: same discs, same bytes, same samples', () => {
	const { snapshot } = trueWorld();
	const geometry = GravityGrid.maskGeometry(snapshot, 'cpu');
	const cleared = [{ x: 800, y: 500, r: 520 }, { x: 1600, y: 1000, r: 64 }];
	const hidden = [{ x: 2400, y: 1500, r: 320 }];
	const a = GravityGrid.buildMask(geometry, cleared, hidden);
	const b = GravityGrid.buildMask(geometry, cleared, hidden);
	assert.deepStrictEqual(a.weight, b.weight, 'identical weight bytes');
	const sa = GravityGrid.maskedSnapshot(snapshot, a);
	const sb = GravityGrid.maskedSnapshot(snapshot, b);
	const oa = { ax: 0, ay: 0 };
	const ob = { ax: 0, ay: 0 };
	for (const [x, y] of [[800, 700], [2400, 1500], [1600, 900], [3100, 1900]]) {
		sa.sample(x, y, 1, oa);
		sb.sample(x, y, 1, ob);
		assert.strictEqual(oa.ax, ob.ax, 'sample ax deterministic at ' + x + ',' + y);
		assert.strictEqual(oa.ay, ob.ay, 'sample ay deterministic at ' + x + ',' + y);
	}
});

console.log('FREE FLY MASK TEST OK · ' + checks + ' checks');
