/*
 * Practice preview tools (0.8.22 plan fog modes §5 items 1, 2, 5) — the ghost
 * trail copied at each flight end, the launch-capture divergence readout and
 * the A/B preview switch (preview: true | fogged). All practice-profile only.
 *
 * Run: node experiments/practice_preview_test.js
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
const get = (env, expr) => vm.runInContext(expr, env.context);

const ERROR_RE = /^preview error · Δv \d+\.\d px\/s · Δpath \d+\.\d px$/;

/* the opening coast to its end, then the hull home and the clock released —
 * the same calls freefly_fog_test makes after the padless impact */
function flyOpeningAndPark(env) {
	let frames = 0;
	while (get(env, 'cargoSim.status === STATUS_FLYING')) {
		env.runFrames(1, 16);
		assert.ok(++frames < 4000, 'the opening ends (bounded ' + frames + ')');
	}
	get(env, `GravityGame.practiceHomeReturn(playerCareer(), cargoSim);
		setCareerPaused(false)`);
	env.runFrames(3, 16);
	assert.strictEqual(get(env, 'cargoSim.status === STATUS_FLYING'), false, 'parked');
}

function fireShot(env) {
	const flying = get(env, `(() => {
		aimBody = cargoSim.landedBody >= 0 ? cargoSim.landedBody : 0;
		aimAngle = 0.7; aimSpeed = 1.2; armed = true;
		setCareerPaused(false);
		fire(NO_ABORT);
		return cargoSim.status === STATUS_FLYING;
	})()`);
	assert.strictEqual(flying, true, 'the shot launches');
}

function flyToRest(env) {
	let frames = 0;
	for (;;) {
		env.runFrames(1, 16);
		if (!get(env, 'cargoSim.status === STATUS_FLYING')) return frames;
		assert.ok(++frames < 4000, 'the shot ends (bounded ' + frames + ')');
	}
}

function armAim(env) {
	get(env, `(() => {
		aimBody = cargoSim.landedBody >= 0 ? cargoSim.landedBody : 0;
		aimAngle = 0.7; aimSpeed = 40; armed = true;
	})()`);
	env.runFrames(2, 16);
}

/* --- 1–2. ghost trail and the divergence readout ------------------------ */

const plain = loadPage({ search: '?mode=freefly&seed=7' });
plain.runFrames(2, 16);

check('the launch capture holds the shown prediction', () => {
	flyOpeningAndPark(plain);
	fireShot(plain);
	assert.ok(get(plain, 'previewCapCount') >= 2, 'a captured path');
	assert.ok(get(plain, 'previewCapStride') >= 1, 'with its stride');
});

check('the flight end keeps the ghost trail and reads the error', () => {
	flyToRest(plain);
	assert.ok(get(plain, 'ghostCount') >= 2, 'the live path was copied');
	assert.ok(get(plain, 'ghostStride') >= 1, 'and keeps its stride');
	const err = get(plain, 'practicePreviewError');
	assert.match(err, ERROR_RE, 'readout format: ' + JSON.stringify(err));
});

check('the readout prints in the notice row and stays on the panel tag', () => {
	const notice = get(plain, `document.getElementById('careerMsg').textContent`);
	assert.ok(notice.includes('preview error · Δv'), 'notice row: ' + JSON.stringify(notice));
	const tag = get(plain, 'practicePanelTagText()');
	assert.ok(tag.includes(get(plain, 'practicePreviewError')), 'panel tag keeps the value');
});

check('the ghost is still held for the next aim', () => {
	const held = get(plain, 'ghostCount');
	armAim(plain);
	assert.strictEqual(get(plain, 'ghostCount'), held, 'nothing overwrote it');
	assert.strictEqual(get(plain, 'practicePreviewShownDimmed()'), false,
		'fog off: the shown prediction keeps its chrome');
});

/* --- 5. the A/B switch -------------------------------------------------- */

check('the A/B switch swaps gold between the two fields (fog on)', () => {
	const env = loadPage({ search: '?mode=freefly&seed=7&ffog=object' });
	env.runFrames(2, 16);
	flyOpeningAndPark(env);
	armAim(env);
	assert.strictEqual(get(env, 'practicePreviewWanted()'), true, 'the A/B is up');
	assert.strictEqual(get(env, 'previewAltValid'), true, 'the alternate was traced');
	assert.ok(get(env, 'previewAltSim.predCount') >= 2, 'a full alternate path');
	assert.strictEqual(get(env, 'practicePreviewMode'), 'fogged', 'default: the fogged line is gold');
	assert.strictEqual(get(env, 'practicePreviewShownDimmed()'), false, 'shown keeps the chrome');
	env.choose('ffPrevTrue');
	env.runFrames(2, 16);
	assert.strictEqual(get(env, 'practicePreviewMode'), 'true', 'the switch flipped');
	assert.strictEqual(get(env, 'practicePreviewShownDimmed()'), true,
		'the shown prediction dims under the true line');
	env.choose('ffPrevFogged');
	env.runFrames(2, 16);
	assert.strictEqual(get(env, 'practicePreviewShownDimmed()'), false, 'and back');
	assert.strictEqual(get(env, `document.getElementById('ffPrevTrue').checked`), false,
		'the radios follow');
	assert.strictEqual(get(env, `document.getElementById('ffPrevFogged').checked`), true);
});

check('the alternate trace reads the true field, not the fogged one', () => {
	const env = loadPage({ search: '?mode=freefly&seed=7&ffog=object' });
	env.runFrames(2, 16);
	flyOpeningAndPark(env);
	armAim(env);
	const hidden = get(env, `(() => {
		for (let i = 0; i < planetCount; i++) {
			if (planetMask[i] && !practiceFogKnown[i]) return i;
		}
		return -1;
	})()`);
	assert.ok(hidden >= 0, 'a hidden body exists');
	assert.strictEqual(get(env, 'fogStrength[' + hidden + ']'), 0, 'the fogged field hides it');
	assert.strictEqual(get(env, 'previewAltSim.strength[' + hidden + ']'),
		get(env, 'planetStrength[' + hidden + ']'), 'the alternate keeps the true well');
	assert.strictEqual(get(env, 'previewAltSim.aimMask'), null, 'and no blind-body cut');
	assert.ok(get(env, 'previewAltSim.predCount') >= 2, 'the true-field trace ran');
});

check('the A/B sleeps while the fog row is off', () => {
	const env = loadPage({ search: '?mode=freefly&seed=7' });
	env.runFrames(2, 16);
	flyOpeningAndPark(env);
	armAim(env);
	assert.strictEqual(get(env, 'practicePreviewWanted()'), false, 'no fog, no pair');
	assert.strictEqual(get(env, 'previewAltValid'), false, 'and no alternate trace');
	env.choose('ffPrevTrue');
	env.runFrames(2, 16);
	assert.strictEqual(get(env, 'practicePreviewShownDimmed()'), false,
		'the switch alone never dims the shown line');
});

check('a fresh field clears every pooled preview', () => {
	fireShot(plain);
	flyToRest(plain);
	assert.ok(get(plain, 'ghostCount') >= 2, 'ghost refilled');
	assert.ok(get(plain, 'practicePreviewError').length > 0, 'error refilled');
	get(plain, 'practiceNewField()');
	/* the fresh run's opening coast is already flying — the mirror restarts
	 * from its first step, so the cleared state is read before the frames */
	assert.strictEqual(get(plain, 'ghostCount'), 0, 'ghost gone');
	assert.strictEqual(get(plain, 'previewCapCount'), 0, 'capture gone');
	assert.strictEqual(get(plain, 'previewAltValid'), false, 'alternate gone');
	assert.strictEqual(get(plain, 'practicePreviewError'), '', 'readout gone');
	assert.strictEqual(get(plain, `document.getElementById('ffPanelTag').textContent.includes('preview error')`),
		false, 'and off the tag');
	plain.runFrames(2, 16);
	assert.strictEqual(get(plain, 'practicePreviewError'), '', 'the new flight starts clean');
});

console.log('PRACTICE PREVIEW TEST OK · ' + passed + ' checks');
