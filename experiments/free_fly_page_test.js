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

/* --- 4. the practice panel (0.8.22 §6) ---------------------------------- */

check('the panel shows only under the profile', () => {
	assert.strictEqual(get(env, `document.getElementById('freeflyPanel').hidden`), false,
		'open in the practice');
	assert.strictEqual(get(linked, `document.getElementById('freeflyPanel').hidden`), false,
		'an ff=1 link opens it too');
	const lab = loadPage({ search: '?mode=lab' });
	lab.runFrames(2, 16);
	assert.strictEqual(get(lab, `document.getElementById('freeflyPanel').hidden`), true,
		'the lab has no practice field');
});

check('the practice field carries the panel\'s gas worlds', () => {
	assert.strictEqual(get(env, 'GravityGame.atmosphereOn()'), true,
		'a practice opens the atmosphere rule');
	const gas = get(env, 'Array.from(game.market.gas).filter(g => g === 1).length');
	assert.strictEqual(gas, 2, 'the default 2 gas worlds');
	assert.notStrictEqual(get(env, 'cargoSim.atmosR'), null, 'the discs reach the live sim');
	assert.strictEqual(get(env, 'GravityGame.freeFlyOn()'), true);
});

check('atmosphere density is live and scales the gas', () => {
	const base = get(env, 'cargoSim.atmosphereDensity(0, 0, 0, 0)');
	env.setValue('ffAtmosD', 1.5);
	assert.strictEqual(get(env, 'practiceAtmosDensity'), 1.5);
	assert.strictEqual(get(env, 'cargoSim.atmosDensity'), 1.5, 'the live sim reads it');
	assert.strictEqual(get(env, 'helperProbe.atmosDensity'), 1.5, 'and the probe');
	assert.strictEqual(get(env, 'bot.probe.atmosDensity'), 1.5, 'and every bot probe');
	/* a point inside a gas disc brakes `density` times harder for the same position */
	const inside = get(env, `(() => {
		const atmosR = cargoSim.atmosR;
		for (let p = 0; p < cargoSim.planetCount; p++) {
			if (atmosR && atmosR[p] > 0) return { p: p, x: cargoSim.planetX[p], y: cargoSim.planetY[p], r: atmosR[p] };
		}
		return null;
	})()`);
	if (inside) {
		const scale = get(env, 'cargoSim.atmosphereDensity(' + inside.x + ' + ' + inside.r +
			' * 0.25, ' + inside.y + ', 0, 0)');
		assert.ok(Math.abs(scale - 0.75 * 1.5) < 1e-6, 'density ×1.5 at 1/4 R is 1.125 · ' + scale);
	}
	assert.strictEqual(typeof base, 'number');
	assert.strictEqual(get(env, `document.getElementById('expAtmosDrag').value`), String(get(env, 'atmosDrag')),
		'the friction slider stays the brake-only knob');
});

check('the gas-world count changes the field and the link', () => {
	env.setValue('ffGasWorlds', 4);
	assert.strictEqual(get(env, 'Array.from(game.market.gas).filter(g => g === 1).length'), 4,
		'four gas worlds');
	assert.strictEqual(get(env, 'practiceRun()'), true, 'the practice survived the restart');
	assert.strictEqual(get(env, 'GravityGame.freeFlyOn()'), true, 'and so did the law');
	env.setValue('ffGasWorlds', 0);
	assert.strictEqual(get(env, 'Array.from(game.market.gas).filter(g => g === 1).length'), 0);
	assert.strictEqual(get(env, 'cargoSim.atmosR'), null, 'no gas, no discs');
	env.setValue('ffGasWorlds', 2);
	/* the panel rides the link, so a fork flies the same field */
	env.setValue('ffAtmosR', 1.5);
	const url = get(env, '(() => { syncSeedUrl(); return buildShareUrl(false, false); })()');
	assert.ok(url.includes('ff=1'), 'still the practice · ' + url);
	assert.ok(url.includes('far=1.5'), 'the radius rides the link · ' + url);
	/* 2 worlds is the default, so the link does not spell it */
	assert.ok(!url.includes('fgw'), 'a default gas count stays off the link · ' + url);
	env.setValue('ffGasWorlds', 3);
	const url3 = get(env, '(() => { syncSeedUrl(); return buildShareUrl(false, false); })()');
	assert.ok(url3.includes('fgw=3'), 'a changed gas count rides it · ' + url3);
	env.setValue('ffGasWorlds', 2);
});

check('the radius knob scales every disc', () => {
	const radii = get(env, 'Array.from(cargoSim.atmosR || [])');
	const one = get(env, `Array.from(GravityGame.atmosphereRadii(game.market, tradeSim, null, 1) || [])`);
	let compared = 0;
	for (let p = 0; p < radii.length; p++) {
		if (!(one[p] > 0)) continue;
		assert.ok(Math.abs(radii[p] - one[p] * 1.5) < 1e-6, 'disc ' + p + ' ×1.5');
		compared += 1;
	}
	assert.ok(compared > 0, 'a disc exists to scale');
	env.setValue('ffAtmosR', 1);
});

check('a non-practice link refuses the panel keys', () => {
	const stray = loadPage({ search: '?mode=career&seed=7&far=1.5' });
	stray.runFrames(2, 16);
	assert.strictEqual(get(stray, 'game.freeFly'), false, 'the link is refused whole');
	const bad = loadPage({ search: '?rule=career&seed=7&ff=1&fad=9' });
	bad.runFrames(2, 16);
	assert.strictEqual(get(bad, 'game.freeFly'), false, 'an out-of-range knob refuses the practice');
});

check('the ★ box paints only, and ↺ new field restarts', () => {
	env.setValue('ffAtmosD', 1);
	const before = get(env, 'game.seed');
	get(env, '(() => { practiceNewField(); })()');
	env.runFrames(2, 16);
	assert.strictEqual(get(env, 'game.seed'), before, '↺ new field keeps the seed');
	assert.strictEqual(get(env, 'practiceRun()'), true);
	assert.strictEqual(get(env, 'document.getElementById("ffStars").checked'), true);
	env.toggle('ffStars');
	assert.strictEqual(get(env, 'practiceStars'), false);
	assert.strictEqual(get(env, 'OrbitScene.starsOn()'), false, 'the backdrop follows');
	assert.strictEqual(get(env, 'game.seed'), before, 'a paint toggle never restarts the run');
	env.toggle('ffStars');
	assert.strictEqual(get(env, 'OrbitScene.starsOn()'), true);
});

/* --- the HUD gas row and the alt impulse gesture ------------------------- */

check('the flight HUD carries a gas row under the profile', () => {
	assert.strictEqual(get(env, `document.getElementById('flightGasRow').hidden`), false,
		'a practice with discs shows it');
	const landedText = get(env, '(() => { updateFlightGas(cargoSim, game.career.ship, false);\n\t\treturn document.getElementById(\'flightGas\').textContent; })()');
	assert.ok(landedText.includes('landed'), 'a landed ship reads landed · ' + landedText);
	assert.strictEqual(get(linked, `document.getElementById('flightGasRow').hidden`), false,
		'an ff=1 link shows it too');
	const lab = loadPage({ search: '?mode=lab' });
	lab.runFrames(2, 16);
	assert.strictEqual(get(lab, `document.getElementById('flightGasRow').hidden`), true,
		'the lab has no gas row');
});

check('a gas pass reads density and the scoop state', () => {
	/* put the ship inside a disc, descending: the row names the density and
	 * the kg/s the scoop is adding, the two numbers the flight law uses */
	const text = get(env, `(() => {
		const ship = game.career.ship;
		ship.fuelCollector = true;
		ship.fuelKg = 10;
		cargoSim._gasDensity = 0.5;
		cargoSim._gasDescending = true;
		updateFlightGas(cargoSim, ship, true);
		return document.getElementById('flightGas').textContent;
	})()`);
	assert.strictEqual(text, '50 % · scoop · 7.0 kg/s', 'the live row · ' + text);
	const brake = get(env, `(() => {
		cargoSim._gasDescending = false;
		updateFlightGas(cargoSim, game.career.ship, true);
		return document.getElementById('flightGas').textContent;
	})()`);
	assert.strictEqual(brake, '50 % · brake · scoop needs a dive', 'climbing out · ' + brake);
	get(env, '(() => { cargoSim._gasDensity = 0; cargoSim._gasDescending = false; })()');
});

check('alt+drag arms an impulse on a coasting practice ship', () => {
	/* a flying ship, a pointer on it, alt held: the drag aims an impulse
	 * without the pause key, and an abandoned drag gives the clock back */
	const armed = get(env, `(() => {
		const sim = cargoSim;
		sim.status = STATUS_FLYING;
		sim.cargo.x = tradeSim.planetX[0] + 40;
		sim.cargo.y = tradeSim.planetY[0];
		careerPaused = false;
		const wx = sim.cargo.x, wy = sim.cargo.y;
		const ok = altBurnPress({ altKey: true, clientX: 0, clientY: 0 }, wx, wy);
		return { ok: ok, held: altBurnHeld, paused: careerPaused };
	})()`);
	assert.strictEqual(armed.ok, true, 'the chord takes the press');
	assert.strictEqual(armed.held, true);
	assert.strictEqual(armed.paused, true, 'the clock is held for the aim only');
	const released = get(env, `(() => {
		burnArmed = false;
		altBurnHeld = true;
		const back = releaseAltBurnPause();
		return { back: back, held: altBurnHeld, paused: careerPaused };
	})()`);
	assert.strictEqual(released.back, true);
	assert.strictEqual(released.held, false);
	assert.strictEqual(released.paused, false, 'an abandoned drag resumes the clock');
	get(env, '(() => { cargoSim.status = STATUS_ENDED; careerPaused = false; })()');
});

check('the gas knobs do not leak into a plain career', () => {
	/* the stored density is a practice knob: a career restarted out of a
	 * practice must fly ordinary air, and its discs must not carry the
	 * practice's radius either */
	env.setValue('ffAtmosD', 1.6);
	env.setValue('ffAtmosR', 1.4);
	env.choose('modeCareer');
	env.runFrames(2, 16);
	assert.strictEqual(get(env, 'practiceRun()'), false, 'the career is not a practice');
	assert.strictEqual(get(env, 'cargoSim.atmosDensity'), 1, 'plain air');
	assert.strictEqual(get(env, 'bot.probe.atmosDensity'), 1, 'and on the bot probes');
	assert.strictEqual(get(env, 'practiceDensityScale()'), 1);
	assert.ok(String(get(env, '(() => { syncSeedUrl(); return buildShareUrl(false, false); })()'))
		.indexOf('fad') < 0, 'the career link carries no practice knob');
	/* back to the practice: the knobs are the ones the panel stored */
	env.choose('modeFreeFly');
	env.runFrames(2, 16);
	assert.strictEqual(get(env, 'cargoSim.atmosDensity'), 1.6, 'the practice gets them back');
	assert.strictEqual(get(env, 'practiceAtmosRadius'), 1.4);
	env.setValue('ffAtmosD', 1);
	env.setValue('ffAtmosR', 1);
});

/* --- 5. a non-career rule refuses the practice --------------------------- */

check('a non-career rule refuses ff=1', () => {
	const lab = loadPage({ search: '?mode=lab&seed=7&ff=1' });
	lab.runFrames(2, 16);
	assert.strictEqual(get(lab, 'game.freeFly'), false, 'the lab is not a practice');
	assert.strictEqual(get(lab, 'GravityGame.freeFlyOn()'), false);
});

console.log('\nFREE FLY PAGE OK · ' + passed + ' checks');
