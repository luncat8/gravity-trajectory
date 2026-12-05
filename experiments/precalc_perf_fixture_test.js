/* Guard measurement fixtures against timing cache hits or fallback samples. */
'use strict';

const assert = require('assert');
const Sim = require('../gravity_sim.js');
const { fieldSamples, flightSteps, tradeWorld, fieldSim, gameFixture } = require('./precalc_perf_test.js');

let samples = 0;
let minY = Infinity, maxY = -Infinity;
const sampleSim = {
	worldW: 1600, worldH: 1000, padX: 400, padY: 250,
	fieldAt(x, y, out) {
		assert(x > -400 && x < 2000 && y > -250 && y < 1250, 'sample must use the grid, not direct fallback');
		minY = Math.min(minY, y);
		maxY = Math.max(maxY, y);
		samples++;
		out.ax = x;
		out.ay = y;
	}
};
assert(Number.isFinite(fieldSamples(sampleSim, 20000)));
assert.strictEqual(samples, 20000);
assert(minY < -200 && maxY > 1200, 'samples cover the whole flight area');

let launches = 0;
const fakeFlight = {
	predict() { throw new Error('flight measurement must not include prediction'); },
	launch() { launches++; this.status = Sim.STATUS_FLYING; this.liveSteps = 0; },
	stepOne() { if (++this.liveSteps === 17) this.status = Sim.STATUS_IDLE; }
};
assert.strictEqual(flightSteps(fakeFlight, 26), 26 * 17, 'report fixed physics steps, not frame calls');
assert.strictEqual(launches, 26);

const torusTrade = tradeWorld(9, 192, true);
const torus = fieldSim(torusTrade, 192, false);
assert.strictEqual(torus.periodic, true);
assert.strictEqual(torus.worldW, 3200);
assert.strictEqual(torus.worldH, 2000);
assert.strictEqual(torus.bodyCount, 192);
assert(torus.bodyR[191] > 0 && torus.planetMask[191] === 1, 'context must populate all 192 worlds');

const trade = tradeWorld(7, 4);
const sim = fieldSim(trade, 4, false);
const mask = new Uint8Array(192);
mask.fill(1, 0, 4);
const advance = Sim.prototype.advance;
let steps = 0;
Sim.prototype.advance = function (state, dt) { steps++; return advance.call(this, state, dt); };
try {
	const first = gameFixture();
	const second = gameFixture();
	const work = game => game.careerOpenings(trade.world, trade, mask, 4, null, sim);
	work(first);
	assert(steps > 0, 'cold opening must trace actual physics');
	steps = 0;
	work(first);
	assert.strictEqual(steps, 0, 'warm opening is only a cache hit');
	work(second);
	assert(steps > 0, 'a fresh fixture must not share opening caches');
} finally {
	Sim.prototype.advance = advance;
}
console.log('PRECALC PERF FIXTURE OK');
