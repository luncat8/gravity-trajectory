/*
 * The two economy settings as the page exposes them (`0.8.22` free-fly
 * practice): the `negative balance · may launch` and `random commercial rails`
 * boxes, the `career · free-fly practice` preset, and the `nb` / `rc` link.
 *
 * Run: node experiments/economy_page_test.js
 */
'use strict';

const assert = require('assert');
const vm = require('vm');
const { loadPage } = require('./dom_stub.js');

let passed = 0;
function check(name, fn) {
	fn();
	passed++;
	console.log('ok - ' + name);
}

function get(env, expr) { return vm.runInContext(expr, env.context); }

/* --- 1. both boxes exist, start off, and drive the game flags ------------ */

const store = {};
const env = loadPage({ search: '?seed=5', storage: store });
env.runFrames(2, 16);

check('both boxes are in the experimental panel and start off', () => {
	const negative = get(env, `document.getElementById('expNegative')`);
	const rails = get(env, `document.getElementById('expRandomCommercial')`);
	assert.ok(negative && rails, 'both inputs exist in the page');
	assert.strictEqual(negative.checked, false, 'the credit rule starts off');
	assert.strictEqual(rails.checked, false, 'the rail roll starts off');
	assert.strictEqual(get(env, 'GravityGame.negativeBalanceLaunchOn()'), false);
	assert.strictEqual(get(env, 'GravityGame.randomCommercialOn()'), false);
});

check('ticking the credit box turns the law on without a restart', () => {
	const before = get(env, 'game.clockSteps');
	env.toggle('expNegative');
	assert.strictEqual(get(env, 'GravityGame.negativeBalanceLaunchOn()'), true,
		'the law is on');
	assert.strictEqual(get(env, 'game.clockSteps') >= before, true,
		'the run was not restarted');
	assert.strictEqual(store['gravity.negativeBalance'], '1', 'the choice is stored');
});

/* --- 2. the free-fly practice preset carries both, with no rivals -------- */

check('the free-fly practice preset is beside the career presets', () => {
	const labels = get(env, 'PRESETS.map(p => p.label)');
	assert.ok(labels.includes('career · free-fly practice'),
		'preset list: ' + labels.join(' | '));
	const preset = get(env, `PRESETS.find(p => p.id === 'career-freefly').values`);
	assert.strictEqual(preset.negativeBalance, true, 'the preset enables credit');
	assert.strictEqual(preset.randomCommercial, true, 'the preset rolls the rails');
	assert.strictEqual(preset.bot, 'off', 'the practice run has no rivals');
	assert.strictEqual(preset.mode, 'career', 'it is a career-shaped practice run');
});

check('applying the preset sets both flags and stores them', () => {
	get(env, `(() => {
		const preset = PRESETS.find(p => p.id === 'career-freefly');
		applyGameplaySettings(Object.assign({}, gameplayDefaultsObj(), preset.values),
			{ fromPreset: true });
	})()`);
	assert.strictEqual(get(env, 'GravityGame.negativeBalanceLaunchOn()'), true,
		'the preset turns the credit rule on');
	assert.strictEqual(get(env, 'GravityGame.randomCommercialOn()'), true,
		'the preset rolls the rails');
	assert.strictEqual(get(env, `document.getElementById('expNegative').checked`), true,
		'the box shows the preset');
	assert.strictEqual(get(env, `document.getElementById('expRandomCommercial').checked`), true,
		'the rail box shows the preset');
});

check('the preset round-trips through a share link', () => {
	const url = get(env, '(() => { syncSeedUrl(); return buildShareUrl(false, false); })()');
	assert.ok(url.includes('nb=1'), 'the link carries nb=1 · ' + url);
	assert.ok(url.includes('rc=1'), 'the link carries rc=1');
});

/* --- 3. a link boots the laws before the rails are seeded ---------------- */

const linked = loadPage({ search: '?rule=career&seed=7&rate=1&nb=1&rc=1' });
linked.runFrames(2, 16);

check('a nb=1&rc=1 career boot turns both laws on', () => {
	assert.strictEqual(get(linked, 'GravityGame.negativeBalanceLaunchOn()'), true);
	assert.strictEqual(get(linked, 'GravityGame.randomCommercialOn()'), true);
});

check('the run the link started carries rolled commercial rails', () => {
	const tiers = get(linked, `(() => {
		const pads = game.galaxy.commercialPads;
		let count = 0;
		let strong = 0;
		for (let p = 0; p < pads.length; p++) {
			if (!pads[p]) continue;
			count += 1;
			if (pads[p].commTier > 1) strong += 1;
		}
		return { count: count, strong: strong };
	})()`);
	assert.ok(tiers.count > 0, 'the galaxy has standing commercial rails');
	assert.ok(tiers.strong > 0, 'some of them are stronger than EMC-1');
});

check('a plain career boot keeps the old flat EMC-1 and the purse gate', () => {
	assert.strictEqual(get(env, 'GravityGame.negativeBalanceLaunchOn()'), true,
		'the earlier tick is still live on this page');
	const plain = loadPage({ search: '?rule=career&seed=7&rate=1' });
	plain.runFrames(2, 16);
	assert.strictEqual(get(plain, 'GravityGame.negativeBalanceLaunchOn()'), false,
		'no nb on the link · the credit rule is off');
	assert.strictEqual(get(plain, 'GravityGame.randomCommercialOn()'), false,
		'no rc on the link · the rails stay stock');
});

console.log('\nECONOMY PAGE OK · ' + passed + ' checks');
