/* Background trade is a local display choice, never an economy law.
 * Run: node experiments/trade_view_dom_test.js */
'use strict';

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const { loadPage, mapSearch, SCRIPTS } = require('./dom_stub.js');

let checks = 0;
function check(name, fn) {
	fn();
	checks++;
	console.log('ok - ' + name);
}

function run(env, code) {
	return vm.runInContext(code, env.context);
}

function tradeState(env) {
	const state = env.context.GravityMaps.captureState(run(env, 'mapRunInfo()'));
	assert.ok(state.trade && state.tradeEvents && state.colonies);
	return JSON.stringify([state.trade, state.tradeEvents, state.tradeRand, state.colonies]);
}

check('only off and port–port line are offered; no solver is loaded or allocated', () => {
	const html = fs.readFileSync('index.html', 'utf8');
	assert.deepStrictEqual(Array.from(html.matchAll(/name="tradeView" value="([^"]+)"/g), m => m[1]),
		['off', 'lines']);
	assert.ok(!html.includes('tradeArc'));
	assert.ok(!SCRIPTS.some(file => file.includes('trade_arcs')));
	const env = loadPage({ search: '?mode=lab&seed=7' });
	env.runFrames(4);
	assert.ok(env.elements.get('tradeViewLines').checked);
	assert.strictEqual(run(env, 'scene.traffic()'), true);
	assert.strictEqual(env.context.TradeArcs, undefined);
	const sim = env.context.OrbitScene.sim;
	assert.ok(!Object.keys(sim).some(key => /^(arc|shipCurved|planetJob|tradeLaw)/.test(key)));
	let sailing = 0;
	for (let ship = 0; ship < sim.shipCount; ship++) {
		if (sim.shipState[ship] !== 1) continue;
		sailing++;
		const target = sim.shipTarget[ship];
		assert.ok(Math.abs(sim.shipAimX[ship] - sim.portX(target, sim.shipArrive[ship])) < 1e-6);
		assert.ok(Math.abs(sim.shipAimY[ship] - sim.portY(target, sim.shipArrive[ship])) < 1e-6);
	}
	assert.ok(sailing > 0);
});

for (const fft of [false, true]) {
	check('off/lines do not reset or mutate the world; economy continues (' + (fft ? 'torus' : 'bounded') + ')', () => {
		const env = loadPage({ search: '?mode=lab&seed=7' + (fft ? '&fft=1' : '') });
		env.runFrames(2);
		const sim = env.context.OrbitScene.sim;
		const queue = sim.events;
		const before = tradeState(env);
		run(env, "setTradeView('off')");
		assert.strictEqual(run(env, 'scene.traffic()'), false);
		assert.strictEqual(tradeState(env), before);
		assert.strictEqual(sim.events, queue);
		const time = sim.t;
		env.runFrames(4);
		assert.ok(sim.t > time, 'off does not pause the shared clock');
		const hidden = tradeState(env);
		run(env, "setTradeView('lines')");
		assert.strictEqual(run(env, 'scene.traffic()'), true);
		assert.strictEqual(tradeState(env), hidden);
		assert.strictEqual(sim.events, queue);
	});
}

check('hidden and visible traffic produce identical economics after frames and clock jumps', () => {
	for (const suffix of ['', '&fft=1']) {
		const search = '?mode=lab&seed=7' + suffix;
		const visible = loadPage({ search });
		const hidden = loadPage({ search, storage: { 'gravity.tradeView': 'off' } });
		visible.runFrames(8);
		hidden.runFrames(8);
		assert.strictEqual(tradeState(hidden), tradeState(visible));
		for (const env of [visible, hidden]) env.context.OrbitScene.sim.advanceTo(900);
		assert.strictEqual(tradeState(hidden), tradeState(visible));
	}
});

check('local off survives seed and saved-map loads; unsupported stored modes fall back to lines', () => {
	for (const search of ['?mode=lab&seed=7', mapSearch(42)]) {
		const storage = { 'gravity.tradeView': 'off' };
		const env = loadPage({ search, storage });
		assert.strictEqual(run(env, 'scene.traffic()'), false);
		assert.ok(env.elements.get('tradeViewOff').checked);
		run(env, "setTradeView('lines')");
		assert.strictEqual(storage['gravity.tradeView'], 'lines');
	}
	for (const value of ['curves', 'planets', 'invalid']) {
		const env = loadPage({ search: '?mode=lab&seed=7', storage: { 'gravity.tradeView': value } });
		assert.ok(env.elements.get('tradeViewLines').checked);
	}
});

check('moving gravity and invalid mode requests cannot enable deferred code', () => {
	const env = loadPage({ search: '?mode=lab&seed=7' });
	run(env, 'setSource(MODE_PORTS)');
	const before = tradeState(env);
	run(env, "setTradeView('curves'); setTradeView('planets')");
	assert.strictEqual(tradeState(env), before);
	assert.strictEqual(run(env, 'tradeView'), 'lines');
	run(env, "setTradeView('off'); setTradeView('lines')");
	assert.strictEqual(tradeState(env), before);
	assert.ok(!/[?&]bt=/.test(run(env, 'buildShareUrl()')));
});

console.log('TRADE VIEW DOM OK · ' + checks + ' checks');
