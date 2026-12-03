/* Background trade is a local display choice, never an economy law: the four
 * views (off, port–port line, bent line, flock) may switch at any time and
 * must leave the run, its events and its RNG byte-identical.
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

function stats(env) {
	return env.context.TradeVisuals.stats();
}

check('all four choices are offered; no solver is loaded or allocated', () => {
	const html = fs.readFileSync('index.html', 'utf8');
	assert.deepStrictEqual(Array.from(html.matchAll(/name="tradeView" value="([^"]+)"/g), m => m[1]),
		['off', 'lines', 'bent', 'flock']);
	assert.ok(!html.includes('tradeArc'));
	assert.ok(!SCRIPTS.some(file => file.includes('trade_arcs')));
	const visualsAt = SCRIPTS.indexOf('trade_visuals.js');
	const viewAt = SCRIPTS.indexOf('orbit_view.js');
	assert.ok(visualsAt >= 0 && visualsAt < viewAt, 'visuals load before the renderer');
	const env = loadPage({ search: '?mode=lab&seed=7' });
	env.runFrames(4);
	assert.ok(env.elements.get('tradeViewLines').checked);
	assert.strictEqual(run(env, 'scene.traffic()'), true);
	assert.strictEqual(run(env, 'scene.trafficMode()'), 'lines');
	assert.strictEqual(run(env, 'TradeVisuals.stats().mode'), 'lines');
	assert.strictEqual(run(env, 'TradeVisuals.stats().pool'), false,
		'lines schedules no visual pool');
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
	check('switching views never resets or mutates the world (' + (fft ? 'torus' : 'bounded') + ')', () => {
		const env = loadPage({ search: '?mode=lab&seed=7' + (fft ? '&fft=1' : '') });
		env.runFrames(2);
		const sim = env.context.OrbitScene.sim;
		const queue = sim.events;
		const before = tradeState(env);
		for (const mode of ['off', 'bent', 'flock', 'lines']) {
			run(env, "setTradeView('" + mode + "')");
			assert.strictEqual(run(env, 'scene.trafficMode()'), mode);
			assert.strictEqual(run(env, 'scene.traffic()'), mode !== 'off');
			assert.strictEqual(tradeState(env), before, mode + ' changed the economy');
			assert.strictEqual(sim.events, queue, mode + ' replaced the event heap');
		}
		const time = sim.t;
		env.runFrames(4);
		assert.ok(sim.t > time, 'switching does not pause the shared clock');
		/* the pool appears only while a visual mode draws, and drops on off;
		 * economy equality across these frames is the parity check below */
		run(env, "setTradeView('bent')");
		env.runFrames(3);
		assert.strictEqual(stats(env).pool, true, 'bent builds a pool');
		run(env, "setTradeView('flock')");
		env.runFrames(3);
		assert.strictEqual(stats(env).pool, true, 'flock keeps a pool');
		assert.strictEqual(sim.events, queue, 'visual frames replaced the event heap');
		run(env, "setTradeView('off')");
		env.runFrames(2);
		assert.strictEqual(stats(env).pool, false, 'off releases the pool');
	});
}

check('four-way economy parity after frames and a large fast-forward', () => {
	const search = '?mode=lab&seed=7';
	const envs = {
		lines: loadPage({ search }),
		off: loadPage({ search, storage: { 'gravity.tradeView': 'off' } }),
		bent: loadPage({ search, storage: { 'gravity.tradeView': 'bent' } }),
		flock: loadPage({ search, storage: { 'gravity.tradeView': 'flock' } })
	};
	for (const key of Object.keys(envs)) {
		envs[key].runFrames(8);
		assert.strictEqual(run(envs[key], 'scene.trafficMode()'), key);
	}
	/* flock actually exercised pending agents before the jump */
	assert.strictEqual(stats(envs.flock).pool, true);
	for (const key of Object.keys(envs)) envs[key].context.OrbitScene.sim.advanceTo(900);
	const reference = tradeState(envs.lines);
	for (const key of Object.keys(envs)) {
		assert.strictEqual(tradeState(envs[key]), reference, key + ' diverged');
	}
	/* save/restore: the stored flock choice replays to the same economy */
	const reloaded = loadPage({ search, storage: { 'gravity.tradeView': 'flock' } });
	reloaded.runFrames(8);
	reloaded.context.OrbitScene.sim.advanceTo(900);
	assert.strictEqual(run(reloaded, 'scene.trafficMode()'), 'flock');
	assert.strictEqual(tradeState(reloaded), reference, 'reloaded view diverged');
});

check('local views survive seed and saved-map loads; unsupported stored modes fall back', () => {
	for (const search of ['?mode=lab&seed=7', mapSearch(42)]) {
		for (const value of ['bent', 'flock']) {
			const env = loadPage({ search, storage: { 'gravity.tradeView': value } });
			assert.strictEqual(run(env, 'scene.trafficMode()'), value, search);
			assert.ok(env.elements.get('tradeView' + value[0].toUpperCase() + value.slice(1)).checked);
		}
		const env = loadPage({ search, storage: { 'gravity.tradeView': 'off' } });
		assert.strictEqual(run(env, 'scene.traffic()'), false);
		assert.ok(env.elements.get('tradeViewOff').checked);
		run(env, "setTradeView('lines')");
	}
	for (const value of ['curves', 'planets', 'invalid']) {
		const env = loadPage({ search: '?mode=lab&seed=7', storage: { 'gravity.tradeView': value } });
		assert.ok(env.elements.get('tradeViewLines').checked);
	}
});

check('invalid mode requests cannot enable anything; the share URL stays clean', () => {
	const env = loadPage({ search: '?mode=lab&seed=7' });
	run(env, 'setSource(MODE_PORTS)');
	const before = tradeState(env);
	run(env, "setTradeView('curves'); setTradeView('planets'); setTradeView('flock')");
	assert.strictEqual(run(env, 'tradeView'), 'flock');
	run(env, "setTradeView('curves'); setTradeView('planets')");
	assert.strictEqual(run(env, 'tradeView'), 'flock', 'unknown modes are rejected');
	assert.strictEqual(run(env, 'scene.trafficMode()'), 'flock');
	run(env, "scene.setTraffic('nonsense')");
	assert.strictEqual(run(env, 'scene.trafficMode()'), 'lines', 'unknown scene modes fall back');
	assert.strictEqual(tradeState(env), before);
	run(env, "setTradeView('off'); setTradeView('lines')");
	assert.strictEqual(tradeState(env), before);
	assert.ok(!/[?&]bt=/.test(run(env, 'buildShareUrl()')));
});

check('lite schedules no visual builds or agent steps', () => {
	const search = '?mode=lab&seed=7&lite=1';
	const env = loadPage({ search, storage: { 'gravity.tradeView': 'flock' } });
	assert.strictEqual(run(env, 'scene.trafficMode()'), 'flock');
	assert.strictEqual(run(env, 'scene.traffic()'), true, 'lite keeps the lines visible');
	const before = tradeState(env);
	env.runFrames(6);
	assert.strictEqual(stats(env).pool, false, 'lite never allocates the visual pool');
	assert.strictEqual(tradeState(env), before, 'lite frames touched the economy');
	/* leaving lite resumes visual work on the next frames */
	run(env, 'liteMode = false; applyLite();');
	env.runFrames(4);
	assert.strictEqual(stats(env).pool, true, 'full profile resumes visual builds');
});

console.log('TRADE VIEW DOM OK · ' + checks + ' checks');
