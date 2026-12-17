/* scratch: step 1 fog row smoke — delete after freefly_fog_test lands */
'use strict';
const assert = require('assert');
const vm = require('vm');
const { loadPage } = require('./dom_stub.js');

let passed = 0;
function check(name, fn) { fn(); passed++; console.log('ok - ' + name); }
const get = (env, expr) => vm.runInContext(expr, env.context);

const env = loadPage({ search: '?mode=freefly&seed=7' });
env.runFrames(2, 16);

check('row exists and starts off', () => {
	assert.ok(get(env, `document.getElementById('ffFogOff')`));
	assert.ok(get(env, `document.getElementById('ffFogObj')`));
	assert.ok(get(env, `document.getElementById('ffFogMask')`));
	assert.strictEqual(get(env, 'practiceFogMode'), 'off');
	assert.strictEqual(get(env, 'fogViewCareer()'), null);
});

check('turning object fog on builds the view source', () => {
	env.choose('ffFogObj');
	env.runFrames(2, 16);
	assert.strictEqual(get(env, 'practiceFogMode'), 'object');
	assert.strictEqual(get(env, 'practiceFogOn()'), true);
	assert.strictEqual(get(env, 'fogViewCareer() === practiceFogViewObj'), true);
	assert.ok(get(env, 'fogPredMask !== null'), 'prediction mask built');
	assert.ok(get(env, 'practiceFogKnown !== null'), 'known allocated');
	/* the opening coast is clear of every world, so the ship has to coast
	 * into its first circle before anything is known */
	for (let i = 0; i < 120 && get(env,
			`(() => { for (let p = 0; p < planetCount; p++) if (practiceFogKnown[p]) return false; return true; })()`); i++) {
		env.runFrames(1, 16);
	}
	const counts = get(env, `(() => {
		let known = 0, hidden = 0;
		for (let p = 0; p < planetCount; p++) { if (practiceFogKnown[p]) known++; else hidden++; }
		return { known, hidden };
	})()`);
	assert.ok(counts.known >= 1, 'the ship circle reveals something: ' + JSON.stringify(counts));
	assert.ok(counts.hidden >= 1, 'something stays hidden: ' + JSON.stringify(counts));
	/* the view mask hides the hidden bodies from every drawn layer */
	const hiddenIdx = get(env, `(() => {
		for (let p = 0; p < planetCount; p++) if (!practiceFogKnown[p]) return p;
		return -1;
	})()`);
	assert.ok(hiddenIdx >= 0);
	assert.strictEqual(get(env, `fogHidden(${hiddenIdx})`), true, 'hidden body is fogHidden');
});

check('the address carries the fog row and round-trips', () => {
	const url = get(env, '(() => { syncSeedUrl(); return buildShareUrl(false, false); })()');
	assert.ok(url.includes('ffog=object'), 'ffog in ' + url);
	const linked = loadPage({ search: '?mode=freefly&seed=7&ffog=object&ffr=300' });
	linked.runFrames(2, 16);
	assert.strictEqual(get(linked, 'practiceFogMode'), 'object');
	assert.strictEqual(get(linked, 'practiceFogRadius'), 300);
	assert.strictEqual(get(linked, 'practiceFogOn()'), true);
});

check('a mask link without pg=1 is refused whole', () => {
	const stray = loadPage({ search: '?mode=freefly&seed=7&ffog=mask' });
	stray.runFrames(2, 16);
	assert.strictEqual(get(stray, 'game.freeFly'), false, 'refused');
});

check('a mask link with pg=1 boots, and the mask radio is enabled', () => {
	const masked = loadPage({ search: '?mode=freefly&seed=7&ffog=mask&pg=1' });
	masked.runFrames(2, 16);
	assert.strictEqual(get(masked, 'game.freeFly'), true, 'boots');
	assert.strictEqual(get(masked, 'practiceFogMode'), 'mask');
	assert.strictEqual(get(masked, `document.getElementById('ffFogMask').disabled`), false);
	/* without precalc the radio is disabled */
	assert.strictEqual(get(env, `document.getElementById('ffFogMask').disabled`), true,
		'mask disabled without the grid');
});

check('turning the row off clears the view', () => {
	env.choose('ffFogOff');
	env.runFrames(2, 16);
	assert.strictEqual(get(env, 'practiceFogMode'), 'off');
	assert.strictEqual(get(env, 'fogViewCareer()'), null);
	assert.strictEqual(get(env, `fogHidden(0)`), false, 'bodies visible again');
});

console.log('PASS ' + passed);
