/* Background trade visuals keep the lab's economic contract and pick up the
 * career's game clock: every ship slot flies a continuous decorative shuttle
 * whose hop lasts the free-evac law's seconds — so the fleet moves at the
 * tow's pace, at any economy rate, and never while the clock is paused.
 * Run: node experiments/trade_pace_test.js */
'use strict';

const assert = require('assert');
const vm = require('vm');
const { loadPage } = require('./dom_stub.js');

function get(env, expression) {
	return vm.runInContext(expression, env.context);
}

/* the lab contract: lines schedules no pool, no trip and no hop */
const lab = loadPage({ search: '?mode=lab&seed=42' });
lab.runFrames(4, 16);
assert.strictEqual(get(lab, 'TradeVisuals.paced()'), false,
	'the lab runs the economic contract');
assert.strictEqual(get(lab, 'TradeVisuals.stats().pool'), false,
	'lab lines never allocate a pool');
assert.strictEqual(get(lab, `(() => {
	for (let s = 0; s < 64; s++) if (TradeVisuals.tripInfo(s)) return 'trip';
	return 'none';
})()`), 'none', 'lab lines keep no trips');

/* the career paces the shuttles on the game clock */
const env = loadPage({ search: '?mode=career&seed=42&bot=off' });
env.runFrames(4, 16);
assert.strictEqual(get(env, 'TradeVisuals.paced()'), true,
	'the career paces the visuals');
assert.strictEqual(get(env, 'TradeVisuals.stats().mode'), 'lines',
	'the default view is still lines');
assert.ok(get(env, 'TradeVisuals.stats().ready') > 0,
	'shuttles assemble for the ships already flying');

const first = get(env, `(() => {
	const hop = GravityGame.CAREER.evacFreeSeconds;
	for (let s = 0; s < tradeSim.shipCount; s++) {
		const info = TradeVisuals.tripInfo(s);
		if (!info || info.state !== 2) continue;
		const route = TradeVisuals.route(s);
		let len = 0;
		if (route) {
			for (let i = 1; i < route.count; i++) {
				len += Math.hypot(route.pts[i * 2] - route.pts[(i - 1) * 2],
					route.pts[i * 2 + 1] - route.pts[(i - 1) * 2 + 1]);
			}
		}
		const atStart = {};
		const atMiddle = {};
		TradeVisuals.move(s, info.depart, atStart);
		TradeVisuals.move(s, info.depart + info.span * 0.5, atMiddle);
		return {
			s, hop, span: info.span, depart: info.depart,
			clock: game.clockSteps * DT,
			routeLen: len, hasRoute: Boolean(route),
			movedHalf: Math.hypot(atMiddle.x - atStart.x, atMiddle.y - atStart.y)
		};
	}
	return null;
})()`);

assert.ok(first, 'a shuttle is already in the air');
assert.strictEqual(first.span, first.hop,
	'a hop lasts the free-evac law (game seconds): ' + first.span);
assert.ok(Math.abs(first.depart - first.clock) < 1e-9,
	'the shuttle departs on the game clock: ' + first.depart);
assert.ok(first.hasRoute && first.routeLen > 0,
	'the view can draw the shuttle line');
/* half a hop covers at most about half the path: bounded by four so a
 * shuttle can never whip past the tow it is paced against */
assert.ok(first.movedHalf <= first.routeLen * 0.5 * 4 + 1e-6,
	'half a hop stays near half the path: ' + first.movedHalf +
	' px of ' + first.routeLen + ' px');
assert.ok(first.movedHalf > first.routeLen * 0.05,
	'the shuttle is actually moving: ' + first.movedHalf + ' px');

/* the hop law is the clock's, not the economy's: raise the rate eight-fold
 * and the next shuttle still takes the free-evac seconds */
get(env, 'OrbitScene.setSpeed(1)');
assert.strictEqual(get(env, 'OrbitScene.trade.rate'), 8,
	'the economy now runs at rate ×8');
env.click('careerClock');   /* the career boots paused; let its clock run */

let after = null;
for (let i = 0; i < 6000 && !after; i++) {
	env.runFrames(1, 16);
	after = get(env, `(() => {
		const before = ${first.depart};
		for (let s = 0; s < tradeSim.shipCount; s++) {
			const info = TradeVisuals.tripInfo(s);
			if (info && info.state === 2 && info.depart > before) {
				return {
					s, span: info.span, depart: info.depart,
					hop: GravityGame.CAREER.evacFreeSeconds,
					clock: game.clockSteps * DT,
					rate: OrbitScene.trade.rate
				};
			}
		}
		return null;
	})()`);
}
assert.ok(after, 'a shuttle relaunches after its hop and rest');
assert.ok(after.depart > first.depart, 'the relaunch stamps a later departure');
assert.strictEqual(after.span, after.hop,
	'the relaunch keeps the free-evac hop at rate ×8: ' + after.span);
assert.ok(after.depart <= after.clock && after.clock - after.depart < 5,
	'the relaunch stamps the clock it just saw: ' + after.depart +
	' vs ' + after.clock);
assert.ok(after.rate >= 8, 'the rate really changed under it');

/* a paused career freezes the shuttles with the clock */
env.click('careerClock');
const frozen = get(env, `(() => {
	const info = TradeVisuals.tripInfo(${after.s});
	return { clock: game.clockSteps, depart: info ? info.depart : -1,
		paused: GravityScene.careerPaused() };
})()`);
assert.ok(frozen.paused, 'the career clock is paused');
env.runFrames(30, 16);
const later = get(env, `(() => {
	const info = TradeVisuals.tripInfo(${after.s});
	return { clock: game.clockSteps, depart: info ? info.depart : -1 };
})()`);
assert.strictEqual(later.clock, frozen.clock, 'the career clock stopped');
assert.strictEqual(later.depart, frozen.depart,
	'no shuttle relaunches while the clock is paused');

console.log('TRADE PACE OK · career shuttles ride the game clock at the free-evac hop');
