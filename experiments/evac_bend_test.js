/* The evacuation tow rides the cached pair route: the very bent line the
 * background trade traffic flies (TradeVisuals' path for from → HQ), so the
 * ride bends with the gravity field instead of sweeping one straight chord
 * across the map — and it still lands on the main HQ at the fare's price.
 * Run: node experiments/evac_bend_test.js */
'use strict';

const assert = require('assert');
const vm = require('vm');
const { loadPage } = require('./dom_stub.js');

function get(env, expression) {
	return vm.runInContext(expression, env.context);
}

const env = loadPage({ search: '?mode=career&seed=42&bot=off' });
env.runFrames(1, 0);

/* pick the far planet whose pair route to HQ bends hardest off its chord:
 * a wide, unambiguous field bend that a straight tow could never trace */
const setup = get(env, `(() => {
	const career = game.career;
	const sim = GravityScene.sim;
	const target = GravityGame.evacTarget(career);
	let best = -1, bestOff = -1, bestChord = 0;
	for (let p = 0; p < sim.planetCount; p++) {
		if (p === target || p === career.capitalPlanet) continue;
		const chord = Math.hypot(sim.planetX[p] - sim.planetX[target],
			sim.planetY[p] - sim.planetY[target]);
		if (chord < 400) continue;
		const entry = TradeVisuals.pairRoute(sim, p, target);
		if (!entry || entry.count < 4) continue;
		const ax = sim.planetX[p], ay = sim.planetY[p];
		const dx = sim.planetX[target] - ax, dy = sim.planetY[target] - ay;
		const len = Math.hypot(dx, dy) || 1;
		let mid = 0;
		const i = Math.floor(entry.count / 2);
		mid = Math.abs((entry.pts[i * 2] - ax) * dy - (entry.pts[i * 2 + 1] - ay) * dx) / len;
		const frac = mid / chord;
		if (frac > bestOff) { bestOff = frac; best = p; bestChord = chord; }
	}
	if (best < 0) return { target, best: -1 };
	GravityGame.placeShip(career, sim, best);
	career.ledger.purse = GravityGame.CAREER.evacFee;
	const fee = GravityGame.evacuationCost(career);
	const ok = GravityGame.evacuate(career, sim, fee, game.clockSteps);
	const entry = TradeVisuals.pairRoute(sim, best, target);
	return {
		ok, from: best, target, chord: bestChord, midFrac: bestOff,
		fx: career.evacFromX, fy: career.evacFromY,
		tx: career.evacToX, ty: career.evacToY,
		ctrlGone: career.evacCtrlX === undefined && career.evacCtrlY === undefined,
		entryCount: entry ? entry.count : 0,
		paid: career.evacLastPaid, fee,
		purse: career.ledger.purse,
		start: career.evacStartStep, duration: career.evacDurationSteps
	};
})()`);

assert.ok(setup.target >= 0, 'the career has a main HQ to evacuate to');
assert.ok(setup.from >= 0, 'seed 42 has a far pair whose route bends off the chord');
assert.ok(setup.ok, 'evacuate accepted');
assert.ok(setup.from >= 0 && setup.from !== setup.target, 'tow starts away from HQ');
assert.ok(setup.ctrlGone, 'the bespoke quadratic control point is gone');
assert.ok(setup.midFrac > 0.03 && setup.midFrac < 0.25,
	'the chosen pair route bends 3–25% off its chord: ' + setup.midFrac);
assert.ok(setup.entryCount >= 4, 'the pair route is a real polyline');
assert.strictEqual(setup.paid, setup.fee, 'the full fare leaves the purse');
assert.ok(setup.purse <= setup.fee, 'the purse paid up');
assert.ok(setup.duration > 0, 'the ride has a duration');

/* min distance from a point to the cached route polyline: the tow must ride
 * the very line the trade visuals hold, never a curve of its own */
const samples = get(env, `(() => {
	const career = game.career;
	const sim = GravityScene.sim;
	const entry = TradeVisuals.pairRoute(sim, career.evacFrom, GravityGame.evacTarget(career));
	function minDist(x, y) {
		let best = 1e9;
		for (let i = 1; i < entry.count; i++) {
			const x0 = entry.pts[(i - 1) * 2], y0 = entry.pts[(i - 1) * 2 + 1];
			const x1 = entry.pts[i * 2], y1 = entry.pts[i * 2 + 1];
			const vx = x1 - x0, vy = y1 - y0;
			const l2 = vx * vx + vy * vy || 1;
			let t = ((x - x0) * vx + (y - y0) * vy) / l2;
			t = t < 0 ? 0 : t > 1 ? 1 : t;
			best = Math.min(best, Math.hypot(x - (x0 + vx * t), y - (y0 + vy * t)));
		}
		return best;
	}
	const out = [];
	for (const p of [0.35, 0.5, 0.65]) {
		const step = career.evacStartStep + Math.round(career.evacDurationSteps * p);
		GravityGame.advanceEvacuation(career, sim, step, tradeSim);
		const x = sim.cargo.x, y = sim.cargo.y;
		/* off-chord at this sample */
		const ax = career.evacFromX, ay = career.evacFromY;
		const dx = career.evacToX - ax, dy = career.evacToY - ay;
		const len = Math.hypot(dx, dy) || 1;
		const off = Math.abs((x - ax) * dy - (y - ay) * dx) / len;
		out.push({ p, onRoute: minDist(x, y), offChord: off });
	}
	return out;
})()`);

for (const s of samples) {
	if (s.p === 0.5) {
		/* the middle of the ride: on the cached polyline (never a quadratic
		 * of its own) and visibly off the straight chord (never a chord) */
		assert.ok(s.onRoute < 0.5,
			'the tow sits on the cached pair route at mid-trip: ' + s.onRoute + ' px off');
		assert.ok(s.offChord > setup.chord * 0.03,
			'the tow is visibly off the straight chord at mid-trip: ' + s.offChord);
	} else {
		/* the shuttles approach and leave the polyline; stay in its corridor */
		assert.ok(s.onRoute < setup.chord * 0.25,
			'the tow stays in the route corridor at p=' + s.p + ': ' + s.onRoute + ' px off');
	}
}

/* the draw helpers speak the same path: a finite heading from the evaluator,
 * and the polyline trace runs without touching the control point it lost */
const heading = get(env, `(() => {
	const trip = game.career;
	const a = evacBendAngle(trip, 0.5);
	traceEvacBend(trip, 0.5);
	return Number.isFinite(a);
})()`);
assert.ok(heading, 'the page exposes a finite tow heading from the shared path');

/* the ride ends on the main HQ, with the fare already spent */
const finish = get(env, `(() => {
	const career = game.career;
	const sim = GravityScene.sim;
	GravityGame.advanceEvacuation(career, sim, career.evacUntilStep + 1);
	return {
		at: career.at, hq: career.hq, evacuating: career.evacuating,
		progress: career.evacProgress,
		purse: career.ledger.purse,
		cargoX: sim.cargo.x, cargoY: sim.cargo.y,
		toX: career.evacToX, toY: career.evacToY
	};
})()`);

assert.strictEqual(finish.at, setup.target, 'the tow lands on the main HQ');
assert.strictEqual(finish.hq, setup.target, 'the landing is the career HQ itself');
assert.strictEqual(finish.evacuating, false, 'the ride is over');
assert.strictEqual(finish.progress, 0, 'arrival cleared the trip state');
assert.strictEqual(finish.purse, setup.purse, 'the fare left the purse at the start');
	assert.strictEqual(finish.cargoX, setup.tx, 'the cargo sits on the HQ at arrival');
	assert.strictEqual(finish.cargoY, setup.ty, 'the cargo sits on the HQ at arrival');

console.log('EVAC BEND OK · tow rides the cached trade pair route and lands on the main HQ');
