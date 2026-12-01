/*
 * Page plumbing of the background trade row (0.8.9 §1, §5): `&bt=curves` boots
 * the curves law with the live field attached and ships flying arcs; the url
 * carries it back; `off` hides traffic and runs lines; a link
 * without `bt` runs lines; moving ports darken curves and keep the straight law.
 * Run: node experiments/trade_view_dom_test.js
 */
'use strict';

const assert = require('assert');
const vm = require('vm');
const { loadPage } = require('./dom_stub.js');

let checks = 0;
function check(name, fn) {
	fn();
	checks += 1;
	console.log('ok - ' + name);
}

function curvedShips(sim) {
	let curved = 0, sailing = 0;
	for (let s = 0; s < sim.shipCount; s++) {
		if (sim.shipState[s] !== 1) continue;
		sailing += 1;
		if (sim.shipCurved[s] && sim.shipArc(s) > 1) curved += 1;
	}
	return { curved, sailing };
}

check('&bt=curves boots the curves law on the live field and ships ride arcs', () => {
	const env = loadPage({ search: '?mode=lab&seed=7&bt=curves' });
	env.runFrames(4);
	const sim = env.context.OrbitScene.sim;
	const run = code => vm.runInContext(code, env.context);
	assert.strictEqual(sim.tradeLaw, 'curves');
	assert.ok(sim.curvesLive(), 'curves live with the static planet field');
	assert.strictEqual(sim.arcSampler, run('cargoSim'), 'the sampler is the live game field');
	assert.ok(env.elements.get('tradeViewCurves').checked, 'curves radio checked');
	/* ships departing after the field attached fly arcs */
	sim.advanceTo(sim.t + 60);
	env.runFrames(2);
	const { curved, sailing } = curvedShips(sim);
	console.log('   sailing', sailing, 'curved', curved);
	assert.ok(sailing > 0 && curved >= Math.ceil(sailing * 0.5), 'most sailing ships fly arcs');
	assert.ok(/[?&]bt=curves/.test(run('location.search') + run('location.href')), 'the url carries bt=curves');
	/* off hides the traffic and runs the lines law (plan §1); back to curves
	 * is a law change and rebuilds the world */
	run("setTradeView('off')");
	assert.strictEqual(run('scene.traffic()'), false);
	assert.strictEqual(sim.tradeLaw, 'lines');
	env.runFrames(2);
	run("setTradeView('curves')");
	assert.strictEqual(run('scene.traffic()'), true);
	assert.strictEqual(sim.tradeLaw, 'curves');
	assert.ok(sim.curvesLive());
	/* moving ports: no static field, so departures keep the straight law */
	run('setSource(MODE_PORTS)');
	assert.ok(!sim.curvesLive(), 'ports field is not static');
	assert.ok(env.elements.get('tradeViewCurvesLabel').classList.contains('unavailable'));
});

check('a link without bt runs lines; switching to curves rebuilds the world', () => {
	const env = loadPage({ search: '?mode=lab&seed=7' });
	env.runFrames(4);
	const sim = env.context.OrbitScene.sim;
	const run = code => vm.runInContext(code, env.context);
	assert.strictEqual(sim.tradeLaw, 'lines');
	assert.ok(!sim.curvesLive());
	run("setTradeView('curves')");
	assert.strictEqual(sim.tradeLaw, 'curves');
	assert.ok(sim.curvesLive());
	sim.advanceTo(sim.t + 60);
	const { curved } = curvedShips(sim);
	assert.ok(curved > 0, 'arcs after the switch');
	run("setTradeView('lines')");
	assert.strictEqual(sim.tradeLaw, 'lines');
});

check('the periodic torus flies arcs through the FFT field and draws them', () => {
	const env = loadPage({ search: '?mode=lab&seed=7&fft=1&bt=curves' });
	env.runFrames(4);
	const sim = env.context.OrbitScene.sim;
	assert.ok(sim.periodic && sim.curvesLive());
	sim.advanceTo(sim.t + 60);
	env.runFrames(3);
	const { curved, sailing } = curvedShips(sim);
	console.log('   periodic sailing', sailing, 'curved', curved);
	assert.ok(curved > 0);
});

console.log('TRADE VIEW DOM OK · ' + checks + ' checks');
