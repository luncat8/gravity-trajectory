/* Max-distance physics groundwork; the game modes are not wired yet. */
'use strict';

const assert = require('assert');
const Sim = require('../gravity_sim.js');
const FULL = 1e9;

function makeSim(periodic) {
	const sim = new Sim(4800, 1000);
	const x = Float64Array.of(120, 3000);
	const y = Float64Array.of(500, 800);
	const r = Float64Array.of(20, 20);
	const orbit = Float64Array.of(40, 40);
	const cos = Float64Array.of(1, 1);
	const sin = Float64Array.of(0, 0);
	sim.setPlanets(2, x, y, r, orbit, orbit, cos, sin);
	sim.setField(0, r, r, () => {}, true);
	if (periodic) sim.setPeriodic(true);
	return sim;
}

function close(a, b) {
	assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
}

for (const periodic of [false, true]) {
	const sim = makeSim(periodic);
	const duration = 8;
	const angle = Math.PI;
	const speed = 100;
	sim.predictFull(0, angle, speed, duration);
	const full = [sim.predFarthest, sim.predFarthestX, sim.predFarthestY, sim.predFarthestStep];
	let pathMaximum = 0;
	for (let i = 0; i < sim.predCount; i++) {
		let dx = sim.predX[i] - 120;
		let dy = sim.predY[i] - 500;
		if (periodic) {
			dx = Sim.minImage(dx, 4800);
			dy = Sim.minImage(dy, 1000);
		}
		pathMaximum = Math.max(pathMaximum, Math.hypot(dx, dy));
	}
	assert.ok(Math.abs(full[0] - pathMaximum) < 0.01);
	sim.predictFast(0, angle, speed, duration);
	close(sim.predFarthest, full[0]);
	assert.strictEqual(sim.predFarthestStep, full[3]);
	sim.routeBegin(0, angle, speed, duration, true);
	while (!sim.routeStep(0.001)) {}
	close(sim.predFarthest, full[0]);
	assert.strictEqual(sim.predFarthestStep, full[3]);
	sim.stepLimit = Math.round(duration / Sim.DT);
	sim.launch(0, angle, speed);
	assert.strictEqual(sim.farthestStep, 0);
	close(sim.farthest, 20 + 8);
	while (sim.status === Sim.STATUS_FLYING) sim.stepOne();
	close(sim.farthest, full[0]);
	close(sim.farthestX, full[1]);
	close(sim.farthestY, full[2]);
	assert.strictEqual(sim.farthestStep, full[3]);
	assert.strictEqual(sim.dnf, false);
}

// A full lap must not be scored as unwrapped distance, and ties retain the
// earliest step. The terminal impact point must be counted before finish.
{
	const sim = makeSim(true);
	sim.launch(0, 0, 100);
	const points = [[1300, 500], [2520, 500], [3700, 500], [1300, 500]];
	let i = 0;
	sim.advance = state => { [state.x, state.y] = points[i++]; };
	sim.impact = () => i === points.length ? 1 : Sim.NO_BODY;
	while (sim.status === Sim.STATUS_FLYING) sim.stepOne();
	close(sim.farthest, 2400);
	assert.strictEqual(sim.farthestStep, 2);
	assert.strictEqual(sim.endBody, 1);
}
{
	const sim = makeSim(false);
	sim.maxDist = true;
	sim.returnToStart = true;
	sim.launch(0, 0, 100);
	sim.advance = state => { state.x = 3000; state.y = 800; };
	sim.stepOne();
	assert.strictEqual(sim.endReason, Sim.END_IMPACT);
	assert.strictEqual(sim.dnf, true);
	close(sim.farthest, Math.hypot(2880, 300));
	assert.strictEqual(sim.farthestStep, 1);
}

// A mid-flight prediction carries the already achieved maximum, including when
// a burn heads back toward the origin; it must not modify the live record.
{
	const sim = makeSim(false);
	sim.stepLimit = 180;
	sim.launch(0, 0, 100);
	for (let i = 0; i < 90; i++) sim.stepOne();
	const live = [sim.farthest, sim.farthestX, sim.farthestY, sim.farthestStep];
	sim.predictBurn(Math.PI, 200, FULL);
	close(sim.predFarthest, live[0]);
	assert.strictEqual(sim.predFarthestStep, live[3]);
	assert.deepStrictEqual([sim.farthest, sim.farthestX, sim.farthestY, sim.farthestStep], live);
	const other = makeSim(false);
	other.predictBurnFast(sim, Math.PI, 200);
	close(other.predFarthest, live[0]);
	assert.strictEqual(other.predFarthestStep, live[3]);
	assert.deepStrictEqual([sim.farthest, sim.farthestX, sim.farthestY, sim.farthestStep], live);
}

// A continuation that exceeds the old maximum reports an absolute flight step.
{
	const sim = makeSim(false);
	sim.stepLimit = 180;
	sim.launch(0, 0, 100);
	for (let i = 0; i < 60; i++) sim.stepOne();
	const prior = sim.farthest;
	sim.predictFlight(FULL);
	const expected = sim.predFarthest;
	const expectedStep = sim.predFarthestStep;
	assert.ok(expected > prior);
	assert.strictEqual(expectedStep, 180);
	close(sim.farthest, prior);
	while (sim.status === Sim.STATUS_FLYING) sim.stepOne();
	close(sim.farthest, expected);
	assert.strictEqual(sim.farthestStep, expectedStep);
}

// Without planets the launch origin is the configured field body's centre.
{
	const sim = new Sim(4800, 1000);
	const radius = Float64Array.of(20);
	const strength = Float64Array.of(0);
	const fill = (t, x, y) => { x[0] = 200; y[0] = 400; };
	sim.setField(1, radius, strength, fill, true);
	sim.predictFull(0, 0, 100, 1);
	assert.strictEqual(sim.predStartX, 200);
	assert.strictEqual(sim.predStartY, 400);
	const expected = sim.predFarthest;
	sim.stepLimit = Math.round(1 / Sim.DT);
	sim.launch(0, 0, 100);
	while (sim.status === Sim.STATUS_FLYING) sim.stepOne();
	close(sim.farthest, expected);
}

// Return runs need an impact on the launch body. Other modes keep the maximum.
{
	const sim = makeSim(false);
	sim.maxDist = true;
	sim.returnToStart = true;
	for (const [reason, body, dnf] of [
		[Sim.END_IMPACT, 1, true], [Sim.END_IMPACT, 0, false],
		[Sim.END_EXIT, Sim.NO_BODY, true], [Sim.END_TIME, Sim.NO_BODY, true],
		[Sim.END_ABORT, Sim.NO_BODY, true]
	]) {
		sim.launch(0, 0, 100);
		sim.stepOne();
		const farthest = sim.farthest;
		sim.finish(reason, body);
		assert.strictEqual(sim.dnf, dnf);
		assert.strictEqual(sim.farthest, farthest);
	}
	sim.returnToStart = false;
	sim.launch(0, 0, 100);
	sim.finish(Sim.END_EXIT, Sim.NO_BODY);
	assert.strictEqual(sim.dnf, false);
	sim.clear();
	assert.strictEqual(sim.farthest, 0);
	assert.strictEqual(sim.predFarthest, 0);
	assert.strictEqual(sim.startPlanet, Sim.NO_BODY);
}

console.log('maxdist physics groundwork: passed');
