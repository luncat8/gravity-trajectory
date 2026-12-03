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

check('&bt=planets flies cached planet arcs from the pre-history on, with a cost readout', () => {
	const env = loadPage({ search: '?mode=lab&seed=7&bt=planets' });
	env.runFrames(4);
	const sim = env.context.OrbitScene.sim;
	const run = code => vm.runInContext(code, env.context);
	assert.strictEqual(sim.tradeLaw, 'planets');
	assert.ok(sim.curvesLive());
	assert.ok(env.elements.get('tradeViewPlanets').checked);
	/* the pre-history already flew arcs: ships sailing at t+07:00 curve */
	const early = curvedShips(sim);
	console.log('   at load: sailing', early.sailing, 'curved', early.curved);
	assert.ok(early.curved >= Math.ceil(early.sailing * 0.5), 'pre-history flights are arcs');
	sim.advanceTo(sim.t + 120);
	const stats = sim.arcStats;
	assert.ok(stats.cacheHits > 0 && stats.cacheLinks > 0, 'links reuse cached arcs');
	assert.ok(stats.curved > stats.straight, 'most departures curve');
	/* a planet flight starts at the departure port and ends on the destination port */
	for (let s = 0; s < sim.shipCount; s++) {
		const n = sim.shipArc(s);
		if (n < 2 || sim.shipCurved[s] !== 2) continue;
		assert.ok(Math.abs(sim.arcX[s][0] - sim.shipStartX[s]) < 1e-3);
		assert.ok(Math.abs(sim.arcX[s][n - 1] - sim.shipAimX[s]) < 1e-2);
	}
	run('updateHud(1e9)');
	const text = env.elements.get('tradeArcStats').textContent;
	console.log('   readout:', text);
	assert.ok(/% curved/.test(text) && /cache/.test(text));
	assert.ok(/[?&]bt=planets/.test(run('location.search') + run('location.href')));
});

check('a curves (port arcs) boot also curves from the pre-history on', () => {
	const env = loadPage({ search: '?mode=lab&seed=7&bt=curves' });
	env.runFrames(2);
	const { curved, sailing } = curvedShips(env.context.OrbitScene.sim);
	console.log('   at load: sailing', sailing, 'curved', curved);
	assert.ok(curved >= Math.ceil(sailing * 0.5));
});

check('a plain boot defaults to planet arcs; the sliders retune new departures', () => {
	const env = loadPage({});
	env.runFrames(2);
	const sim = env.context.OrbitScene.sim;
	const run = code => vm.runInContext(code, env.context);
	assert.strictEqual(sim.tradeLaw, 'planets', 'default law');
	assert.ok(env.elements.get('tradeViewPlanets').checked);
	assert.strictEqual(sim.arcPull, 1);
	assert.strictEqual(sim.arcSpeed, 1);
	const pull = env.elements.get('tradeArcPull');
	const speed = env.elements.get('tradeArcSpeed');
	pull.value = '1';
	speed.value = '-1';
	run('onArcTuningInput()');
	assert.strictEqual(sim.arcPull, 2);
	assert.strictEqual(sim.arcSpeed, 0.5);
	assert.strictEqual(sim.arcCache.size, 0, 'retuning flushes the planet arcs');
	sim.advanceTo(sim.t + 60);
	assert.ok(sim.arcStats.curved > 0, 'retuned arcs fly');
	assert.strictEqual(env.elements.get('tradeArcPullLabel').textContent, '×2');
	run('updateHud(1e9)');
	assert.strictEqual(env.elements.get('tradeArcSpeedLabel').textContent, '×0.5');
	assert.ok(/pull ×2 · spare ×0\.5/.test(env.elements.get('tradeArcStats').textContent),
		env.elements.get('tradeArcStats').textContent);
});

console.log('TRADE VIEW DOM OK · ' + checks + ' checks');
