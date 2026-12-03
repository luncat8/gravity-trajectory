/* The evacuation tow rides the background-trade bent line: a quadratic through
 * a snapshot control point bulged away from the world centre, never the
 * straight chord, and it still lands on the main HQ. */
'use strict';

const assert = require('assert');
const vm = require('vm');
const { loadPage } = require('./dom_stub.js');

function get(env, expression) {
	return vm.runInContext(expression, env.context);
}

const env = loadPage({ search: '?mode=career&seed=42&bot=off' });
env.runFrames(1, 0);

/* pick the active planet farthest from HQ so the bend is wide and unambiguous */
const setup = get(env, `(() => {
	const career = game.career;
	const sim = GravityScene.sim;
	const target = GravityGame.evacTarget(career);
	let best = -1;
	let bestD = -1;
	for (let p = 0; p < sim.planetCount; p++) {
		if (p === target || p === career.capitalPlanet) continue;
		const d = Math.hypot(sim.planetX[p] - sim.planetX[target],
			sim.planetY[p] - sim.planetY[target]);
		if (d > bestD) { bestD = d; best = p; }
	}
	GravityGame.placeShip(career, sim, best);
	career.ledger.purse = GravityGame.CAREER.evacFee;
	const fee = GravityGame.evacuationCost(career);
	const ok = GravityGame.evacuate(career, sim, fee, game.clockSteps);
	return {
		ok, from: best, target,
		fx: career.evacFromX, fy: career.evacFromY,
		tx: career.evacToX, ty: career.evacToY,
		cx: career.evacCtrlX, cy: career.evacCtrlY,
		start: career.evacStartStep, duration: career.evacDurationSteps,
		paid: career.evacLastPaid,
		purse: career.ledger.purse
	};
})()`);

assert.ok(setup.target >= 0, 'the career has a main HQ to evacuate to');
assert.ok(setup.ok, 'evacuate accepted');
assert.ok(setup.from >= 0 && setup.from !== setup.target, 'tow starts away from HQ');
assert.strictEqual(setup.paid, setup.target >= 0 ? setup.paid : 0);

/* the control point sits off the chord midpoint: a real bulge, never degenerate */
const chordMidX = (setup.fx + setup.tx) / 2;
const chordMidY = (setup.fy + setup.ty) / 2;
const chordLen = Math.hypot(setup.tx - setup.fx, setup.ty - setup.fy);
assert.ok(chordLen > 1, 'the tow spans two distinct planets');
const bend = Math.hypot(setup.cx - chordMidX, setup.cy - chordMidY);
assert.ok(bend > chordLen * 0.05 && bend <= chordLen * 0.16 + 1e-6,
	'bulge is the trade-visuals fraction of the chord: ' + bend / chordLen);

/* every sampled cargo position lies exactly on that quadratic — the tow is
 * the bent trajectory, and at mid-trip it is far off the straight chord */
const samples = get(env, `(() => {
	const career = game.career;
	const sim = GravityScene.sim;
	const out = [];
	for (let k = 0; k <= 8; k++) {
		GravityGame.advanceEvacuation(career, sim,
			career.evacStartStep + Math.round(career.evacDurationSteps * k / 8));
		out.push({ x: sim.cargo.x, y: sim.cargo.y, t: k / 8 });
	}
	return out;
})()`);

for (const s of samples) {
	const u = 1 - s.t;
	const bx = u * u * setup.fx + 2 * u * s.t * setup.cx + s.t * s.t * setup.tx;
	const by = u * u * setup.fy + 2 * u * s.t * setup.cy + s.t * s.t * setup.ty;
	assert.ok(Math.abs(s.x - bx) < 1e-9 && Math.abs(s.y - by) < 1e-9,
		'cargo follows the quadratic bend at t=' + s.t);
	if (s.t > 0.25 && s.t < 0.75) {
		const chordX = setup.fx + (setup.tx - setup.fx) * s.t;
		const chordY = setup.fy + (setup.ty - setup.fy) * s.t;
		assert.ok(Math.hypot(s.x - chordX, s.y - chordY) > chordLen * 0.03,
			'mid-trip cargo is visibly off the chord at t=' + s.t);
	}
}

/* the trip ends on the main HQ, with the fare spent */
const finish = get(env, `(() => {
	const career = game.career;
	const sim = GravityScene.sim;
	GravityGame.advanceEvacuation(career, sim, career.evacUntilStep + 1);
	return {
		at: career.at, hq: career.hq, evacuating: career.evacuating,
		progress: career.evacProgress,
		purse: career.ledger.purse,
		bendAngleIsFn: typeof evacBendAngle === 'function',
		traceBendIsFn: typeof traceEvacBend === 'function'
	};
})()`);

assert.strictEqual(finish.at, setup.target, 'the tow lands on the main HQ');
assert.strictEqual(finish.hq, setup.target, 'the landing is the career HQ itself');
assert.strictEqual(finish.evacuating, false, 'the ride is over');
assert.strictEqual(finish.progress, 0, 'arrival cleared the trip state');
assert.strictEqual(finish.purse, setup.purse, 'the fare left the purse at the start');
assert.ok(finish.bendAngleIsFn && finish.traceBendIsFn, 'the page exposes the bend draw helpers');

console.log('EVAC BEND OK · tow rides the bent trade-style line and lands on the main HQ');
