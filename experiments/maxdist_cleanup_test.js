/* Max-distance transitions must rebuild the world, not just relabel its size.
 * Run: node experiments/maxdist_cleanup_test.js */
'use strict';

const assert = require('assert');
const vm = require('vm');
const { loadPage } = require('./dom_stub.js');
const Field = require('../gravity_field.js');

function get(env, source) {
	return vm.runInContext(source, env.context);
}

function checkOrdinaryWorld(env, periodic) {
	const ctx = env.context;
	const trade = ctx.OrbitScene.sim;
	const w = periodic ? 3200 : 1600;
	const h = periodic ? 2000 : 1000;
	const count = periodic ? 104 : 26;
	assert.strictEqual(trade.worldW, w);
	assert.strictEqual(trade.worldH, h);
	assert.strictEqual(trade.world.width, w, 'generated geometry must match metadata');
	assert.strictEqual(trade.world.height, h);
	assert.strictEqual(trade.world.planetCount, periodic ? 192 : 48);
	assert.strictEqual(get(env, 'planetCount'), count, 'ordinary active roster');
	assert.strictEqual(ctx.GravityScene.sim.planetCount, count);
	assert.strictEqual(get(env, 'planetMask.reduce((n, p) => n + p, 0)'), count);
	assert.ok(get(env, 'slotModeShip.every(s => s === null)'));
	assert.strictEqual(ctx.GravityScene.game.modeShip, null);
	assert.strictEqual(ctx.GravityScene.bot.maxDistStart, -1);
	assert.strictEqual(env.elements.get('viewFullLabel').hidden, periodic);
	for (let p = 0; p < trade.planetCount; p++) {
		assert.ok(trade.planetX[p] >= 0 && trade.planetX[p] <= w, 'planet x inside rebuilt world');
		assert.ok(trade.planetY[p] >= 0 && trade.planetY[p] <= h, 'planet y inside rebuilt world');
	}
	const sims = get(env, '[cargoSim, helperProbe, bot.probe, bot.exitProbe, bot.burnShotSim, ...bot.rivals.map(r => r.sim)]');
	for (const sim of sims) {
		assert.strictEqual(sim.worldW, w);
		assert.strictEqual(sim.worldH, h);
		assert.strictEqual(sim.periodic, periodic);
		assert.strictEqual(sim.maxDist, false);
		assert.strictEqual(sim.returnToStart, false);
		assert.strictEqual(sim.ship, null);
	}
	assert.strictEqual(trade.maxDist, false);
	assert.strictEqual(trade.returnToStart, false);
	assert.ok(ctx.OrbitScene.view.scale > 0);
}

for (const periodic of [false, true]) {
	for (const rule of ['maxdist-emc', 'maxdist-imp']) {
		const env = loadPage({ search: '?mode=' + rule + '&seed=7&fft=' + Number(periodic) });
		env.runFrames(2);
		assert.strictEqual(env.context.OrbitScene.sim.world.width, 4800);
		assert.strictEqual(env.context.GravityScene.sim.planetCount, 78);
		assert.strictEqual(env.elements.get('viewFullLabel').hidden, true);
		const priorX = env.context.OrbitScene.sim.planetX;
		env.context.GravityScene.stopGame();
		env.runFrames(2);
		checkOrdinaryWorld(env, periodic);
		assert.notStrictEqual(env.context.OrbitScene.sim.planetX, priorX, 'lab gets fresh world arrays');
		assert.strictEqual(env.context.GravityScene.game.on, false);
		assert.strictEqual(env.context.GravityScene.sim.status, 0, 'old trial cannot keep flying in lab');
		console.log('ok - ' + rule + ' → lab · ' + (periodic ? 'periodic' : 'open'));
	}
	const env = loadPage({ search: '?mode=maxdist-emc&seed=7&fft=' + Number(periodic) });
	env.runFrames(2);
	env.context.GravityScene.setPlayMode('tour');
	env.runFrames(2);
	checkOrdinaryWorld(env, periodic);
	assert.strictEqual(env.context.GravityScene.game.rule, 'tour');
	console.log('ok - maxdist → tour · ' + (periodic ? 'periodic' : 'open'));
}

/* A topology change inside the trial must retain the strip and rebuild its
 * snapshot; returning to lab must then use the newly selected topology. */
{
	const env = loadPage({ search: '?mode=maxdist-emc&seed=7' });
	env.runFrames(2);
	env.context.GravityScene.setPeriodic(false);
	env.runFrames(2);
	assert.strictEqual(env.context.OrbitScene.sim.world.width, 4800);
	assert.strictEqual(env.context.GravityScene.sim.periodic, false);
	assert.strictEqual(env.context.GravityScene.sim.returnToStart, true);
	env.context.GravityScene.setPlayMode('lab');
	env.runFrames(2);
	checkOrdinaryWorld(env, false);
	console.log('ok - periodic trial → open trial → lab');
}

/* The CPU raster must include the last strip planet, not silently stop at 48. */
{
	const sim = { bodyCount: 78, bodyX: new Float64Array(78), bodyY: new Float64Array(78),
		strength: new Float64Array(78), gravityScale: 1 };
	const view = { scale: 1, offX: 0, offY: 0 };
	for (const mode of ['field', 'potential', 'magnitude']) {
		const blank = Field.renderBuffer(new Uint8ClampedArray(4 * 4 * 4), 4, 4, sim, view, 4, 4, mode);
		sim.strength[77] = 2;
		const lit = Field.renderBuffer(new Uint8ClampedArray(4 * 4 * 4), 4, 4, sim, view, 4, 4, mode);
		assert.notDeepStrictEqual(lit, blank, mode + ' includes planet 77');
		sim.strength[77] = 0;
	}
	console.log('ok - 78-body field and potential raster');
}

console.log('MAXDIST CLEANUP OK · generated worlds, rosters, probes, ships, topology and raster');
