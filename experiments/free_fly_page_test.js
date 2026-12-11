/*
 * The free-fly practice as the page exposes it (0.8.22): the `free fly
 * practice` radio, the `ff=1` link, the preset, and the run the page starts —
 * one company, a random field, no rivals, no seats and no end state.
 *
 * Run: node experiments/free_fly_page_test.js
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

/* --- 1. the radio sits in the mode row ---------------------------------- */

const env = loadPage({ search: '?rule=career&seed=7&rate=1' });
env.runFrames(2, 16);

check('the mode row carries the practice radio', () => {
	const el = get(env, `document.getElementById('modeFreeFly')`);
	assert.ok(el, 'the radio exists');
	assert.strictEqual(el.value, 'freefly');
	assert.strictEqual(el.checked, false, 'a plain career is not a practice');
	assert.strictEqual(get(env, 'game.freeFly'), false);
});

/* --- 2. the radio starts the practice ----------------------------------- */

check('the practice radio starts a practice run', () => {
	env.choose('modeFreeFly');
	env.runFrames(2, 16);
	assert.strictEqual(get(env, 'game.freeFly'), true, 'the profile is on');
	assert.strictEqual(get(env, 'GravityGame.freeFlyOn()'), true, 'the law follows the run');
	assert.strictEqual(get(env, 'game.rule'), 'career', 'a practice is a career');
	assert.strictEqual(get(env, 'game.bot'), 'off', 'the practice has no rivals');
	assert.strictEqual(get(env, 'bot.count'), 0, 'no rival companies');
	assert.strictEqual(get(env, 'game.galaxy.mapSeats'), null, 'nobody is seated');
	assert.strictEqual(get(env, 'document.getElementById("modeFreeFly").checked'), true);
	assert.strictEqual(get(env, 'document.getElementById("modeCareer").checked'), false);
});

check('the practice run is one company with the stock hull', () => {
	assert.strictEqual(get(env, 'game.galaxy.actors.length'), 1);
	assert.strictEqual(get(env, 'game.career.at'), get(env, 'game.career.hq'));
	assert.strictEqual(get(env, 'game.career.hq') >= 0, true);
	assert.strictEqual(get(env, 'game.career.ship.hold.id'), 'HOLD-0');
	assert.strictEqual(get(env, 'game.career.ship.engine.id'), 'IMP-2');
	assert.strictEqual(get(env, 'game.career.ship.tank.id'), 'FT-1');
	assert.strictEqual(get(env, 'game.career.ship.obs.id'), 'OBS-0');
	assert.strictEqual(get(env, 'game.career.ship.fuelKg'), 40, 'a full tank');
	assert.strictEqual(get(env, 'game.career.ship.condition'), 1);
});

check('the practice has no end state and no board', () => {
	assert.strictEqual(get(env, 'game.career.ended'), 0, 'the run is open');
	assert.strictEqual(get(env, 'game.career.tasks.every(t => t.kind === 0)'), true);
	assert.strictEqual(get(env, 'game.career.capitalPlanet'), -1, 'no Capital');
	assert.strictEqual(get(env, 'game.career.arfPlanet'), -1, 'no A.R.F.');
});

check('the science tab is gone in a practice', () => {
	assert.strictEqual(get(env, `document.getElementById('careerScienceTab').hidden`), true);
});

check('the career radio leaves the practice', () => {
	env.choose('modeCareer');
	env.runFrames(2, 16);
	assert.strictEqual(get(env, 'game.freeFly'), false);
	assert.strictEqual(get(env, 'GravityGame.freeFlyOn()'), false, 'the law went with it');
	assert.strictEqual(get(env, 'game.galaxy.mapSeats') !== null, true, 'the career seats again');
});

/* --- 3. the link and the preset ----------------------------------------- */

check('the practice rides the share link', () => {
	env.choose('modeFreeFly');
	env.runFrames(2, 16);
	const url = get(env, '(() => { syncSeedUrl(); return buildShareUrl(false, false); })()');
	assert.ok(url.includes('ff=1'), 'the link carries ff=1 · ' + url);
});

const linked = loadPage({ search: '?rule=career&seed=7&rate=1&ff=1' });
linked.runFrames(2, 16);

check('an ff=1 link boots the practice', () => {
	assert.strictEqual(get(linked, 'game.freeFly'), true);
	assert.strictEqual(get(linked, 'GravityGame.freeFlyOn()'), true);
	assert.strictEqual(get(linked, 'bot.count'), 0);
	assert.strictEqual(get(linked, 'game.galaxy.mapSeats'), null);
	assert.strictEqual(get(linked, 'game.career.ended'), 0);
	assert.strictEqual(get(linked, 'document.getElementById("modeFreeFly").checked'), true);
});

check('the preset carries the practice', () => {
	const preset = get(linked, `PRESETS.find(p => p.id === 'career-freefly').values`);
	assert.strictEqual(preset.freeFly, true, 'the preset opens the profile');
	assert.strictEqual(preset.mode, 'career');
	assert.strictEqual(preset.negativeBalance, true, 'the preset enables credit');
	assert.strictEqual(preset.randomCommercial, true, 'the preset rolls the rails');
	assert.strictEqual(preset.bot, 'off');
	assert.strictEqual(preset.players, 1, 'one company');
});

check('applying the preset starts the practice', () => {
	get(linked, `(() => {
		const preset = PRESETS.find(p => p.id === 'career-freefly');
		applyGameplaySettings(Object.assign({}, gameplayDefaultsObj(), preset.values),
			{ fromPreset: true });
	})()`);
	linked.runFrames(2, 16);
	assert.strictEqual(get(linked, 'game.freeFly'), true);
	assert.strictEqual(get(linked, 'GravityGame.freeFlyOn()'), true);
	assert.strictEqual(get(linked, 'bot.count'), 0);
	assert.strictEqual(get(linked, 'GravityGame.negativeBalanceLaunchOn()'), true);
	assert.strictEqual(get(linked, 'GravityGame.randomCommercialOn()'), true);
});

/* --- 4. a non-career rule refuses the practice --------------------------- */

check('a non-career rule refuses ff=1', () => {
	const lab = loadPage({ search: '?mode=lab&seed=7&ff=1' });
	lab.runFrames(2, 16);
	assert.strictEqual(get(lab, 'game.freeFly'), false, 'the lab is not a practice');
	assert.strictEqual(get(lab, 'GravityGame.freeFlyOn()'), false);
});

console.log('\nFREE FLY PAGE OK · ' + passed + ' checks');
