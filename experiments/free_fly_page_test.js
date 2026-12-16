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
const { loadPage, mapSearch } = require('./dom_stub.js');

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
	/* one company, and its seeded home is the only seat — the seat is what
	 * lets the practice record a flight for `copy replay` (0.8.24) */
	assert.strictEqual(get(env, 'JSON.stringify(game.galaxy.mapSeats)'),
		get(env, 'JSON.stringify([game.career.hq])'), 'the one home is the seat');
	assert.strictEqual(get(env, 'document.getElementById("modeFreeFly").checked'), true);
	assert.strictEqual(get(env, 'document.getElementById("modeCareer").checked'), false);
});

check('the practice opens in space, coasting, with the collector on', () => {
	assert.strictEqual(get(env, 'game.galaxy.actors.length'), 1);
	assert.strictEqual(get(env, 'game.career.at'), -1, 'opened in space');
	assert.strictEqual(get(env, 'game.career.flying'), true, 'coasting');
	assert.strictEqual(get(env, 'cargoSim.status'), 1, 'the live sim is flying');
	assert.strictEqual(get(env, 'game.career.hq') >= 0, true, 'a home still exists');
	assert.strictEqual(get(env, 'game.career.ship.fuelCollector'), true, 'FC-1 fitted');
	assert.strictEqual(get(env, 'game.career.owned["FC-1"]'), true, 'and owned');
	/* the opening point keeps clear of every world, and the coast points at
	 * open field: the practice never begins inside a sky or on a collision */
	assert.ok(get(env, `GravityGame.practiceClearance(tradeSim.world, game.career.planetMask, cargoSim.cargo.x, cargoSim.cargo.y)`) > 100,
		'opened clear of every core');
	assert.ok(get(env, 'Math.hypot(cargoSim.cargo.vx, cargoSim.cargo.vy)') > 4, 'coasting, not still');
	assert.strictEqual(get(env, 'game.career.ship.hold.id'), 'HOLD-0');
	assert.strictEqual(get(env, 'game.career.ship.engine.id'), 'IMP-2');
	assert.strictEqual(get(env, 'game.career.ship.tank.id'), 'FT-2', 'a tank the scoop can top up');
	assert.strictEqual(get(env, 'game.career.ship.obs.id'), 'OBS-0');
	assert.strictEqual(get(env, 'game.career.ship.fuelKg'), 45, 'half a tank: the scoop is the lesson');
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
	assert.strictEqual(get(linked, 'JSON.stringify(game.galaxy.mapSeats)'),
		get(linked, 'JSON.stringify([game.career.hq])'), 'the one home is the seat');
	assert.strictEqual(get(linked, 'game.career.ended'), 0);
	assert.strictEqual(get(linked, 'document.getElementById("modeFreeFly").checked'), true);
});

check('endless practice skips roster fairness composition', () => {
	const endless = loadPage({ search: '?mode=freefly&seed=193847&endless=1' });
	endless.runFrames(2, 16);
	get(endless, `globalThis.compositionCalls = 0;
		GravityGame.startComposition = () => { compositionCalls++; return { ok: false }; };
		globalThis.rosterReport = rosterFairnessReport(); syncRosterFairness(1);`);
	assert.strictEqual(get(endless, 'compositionCalls'), 0);
	assert.strictEqual(get(endless, 'rosterReport.ok'), true);
	get(endless, `globalThis.departureForecastCalls = 0;
		const savedDepartureForecast = bot.careerDeparture;
		bot.careerDeparture = () => { departureForecastCalls++; throw new Error('synchronous exit forecast'); };
		cargoSim.predCount = 2; cargoSim.predReason = END_IMPACT; cargoSim.predBody = 0;
		cargoSim.status = STATUS_FLYING; updateLiveHud();
		bot.careerDeparture = savedDepartureForecast;`);
	assert.strictEqual(get(endless, 'departureForecastCalls'), 0,
		'endless HUD updates do not synchronously run a career exit-probe fan');
});

/* --- 3b. the practice is the remembered mode ---------------------------- */

/* the profile outlives the page: the radio writes `freefly` as the mode, so a
 * plain open (no address) comes back on the practice, not on the lab or on a
 * plain career */
const remembered = {};

check('the radio remembers the practice as the mode', () => {
	const page = loadPage({ search: '', storage: remembered });
	page.runFrames(2, 16);
	assert.strictEqual(get(page, 'game.freeFly'), false, 'a plain open starts outside it');
	page.choose('modeFreeFly');
	page.runFrames(2, 16);
	assert.strictEqual(get(page, 'game.freeFly'), true);
	assert.strictEqual(remembered['gravity.lastMode'], 'freefly', 'the mode is the practice');
	assert.ok(get(page, 'buildShareUrl(false, false)').includes('mode=freefly'),
		'the address names it too');
});

check('a plain open after the practice comes back on it', () => {
	const page = loadPage({ search: '', storage: remembered });
	page.runFrames(2, 16);
	assert.strictEqual(get(page, 'game.on'), true, 'the run restarts');
	assert.strictEqual(get(page, 'game.freeFly'), true, 'the profile is on');
	assert.strictEqual(get(page, 'game.rule'), 'career', 'on the career rule underneath');
	assert.strictEqual(get(page, 'document.getElementById("modeFreeFly").checked'), true);
	assert.strictEqual(get(page, 'document.getElementById("freeflyPanel").hidden'), false,
		'the panel is open');
});

check('the lab drops the practice on the way out', () => {
	const page = loadPage({ search: '', storage: remembered });
	page.runFrames(2, 16);
	page.choose('modeLab');
	page.runFrames(2, 16);
	assert.strictEqual(remembered['gravity.lastMode'], 'lab');
	assert.strictEqual(get(page, 'game.freeFly'), false, 'the profile goes with the run');
	assert.strictEqual(get(page, 'document.getElementById("freeflyPanel").hidden'), true,
		'the panel closes in the lab');
	const after = loadPage({ search: '', storage: remembered });
	after.runFrames(2, 16);
	assert.strictEqual(get(after, 'game.on'), false, 'a plain open stays in the lab');
	assert.strictEqual(get(after, 'game.freeFly'), false);
});

check('mode=freefly alone boots the practice', () => {
	const page = loadPage({ search: '?mode=freefly&seed=7', storage: {} });
	page.runFrames(2, 16);
	assert.strictEqual(get(page, 'game.on'), true);
	assert.strictEqual(get(page, 'game.rule'), 'career');
	assert.strictEqual(get(page, 'game.freeFly'), true, 'the mode carries the profile');
	assert.strictEqual(get(page, 'bot.count'), 0, 'one company');
});

check('the live knobs ride the address and come back', () => {
	const page = loadPage({ search: '?mode=freefly&seed=7', storage: {} });
	page.runFrames(2, 16);
	page.setValue('ffAtmosD', 1.7);
	page.toggle('ffAllAtmos');
	page.toggle('ffStars');
	/* the two geometry knobs are live edits (no restart to rewrite the
	 * address), so they sync it themselves */
	page.setValue('ffAtmosR', 1.5);
	page.setValue('ffGasWorlds', 4);
	assert.strictEqual(get(page, 'practiceSpeedWear'), false, 'speed wear is optional and off by default');
	page.toggle('ffSpeedWear');
	assert.strictEqual(get(page, 'cargoSim.removeSpeedCeiling'), false,
		'the physical speed limit stays capped unless explicitly opted out');
	page.toggle('ffUncappedSpeed');
	assert.strictEqual(get(page, 'cargoSim.removeSpeedCeiling'), true);
	const url = get(page, 'location.search');
	assert.ok(url.includes('fad=1.7'), 'the density · ' + url);
	assert.ok(url.includes('faa=0'), 'the wide sky off · ' + url);
	assert.ok(url.includes('fst=0'), 'the stars off · ' + url);
	assert.ok(url.includes('far=1.5'), 'the radius · ' + url);
	assert.ok(url.includes('fgw=4'), 'the gas roster · ' + url);
	assert.ok(url.includes('fwear=1'), 'optional speed wear · ' + url);
	assert.ok(url.includes('fcap=1'), 'optional uncapped speed · ' + url);
	const back = loadPage({ search: url, storage: {} });
	back.runFrames(2, 16);
	assert.strictEqual(get(back, 'practiceAtmosDensity'), 1.7);
	assert.strictEqual(get(back, 'practiceAllAtmos'), false);
	assert.strictEqual(get(back, 'practiceStars'), false);
	assert.strictEqual(get(back, 'practiceAtmosRadius'), 1.5);
	assert.strictEqual(get(back, 'practiceGasWorlds'), 4);
	assert.strictEqual(get(back, 'practiceSpeedWear'), true);
	assert.strictEqual(get(back, 'practiceUncappedSpeed'), true);
	assert.strictEqual(get(back, 'cargoSim.removeSpeedCeiling'), true);
	assert.strictEqual(get(back, 'document.getElementById("ffAtmosD").value'), '1.7');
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

check('endless topology is a free-fly option and round-trips through settings and links', () => {
	const store = {};
	const page = loadPage({ search: '?mode=freefly&seed=193847&endless=1&faa=1', storage: store });
	page.runFrames(3, 16);
	assert.strictEqual(get(page, 'game.freeFly'), true);
	assert.strictEqual(get(page, 'game.endless'), true);
	assert.strictEqual(get(page, 'cargoSim.endless'), true);
	assert.strictEqual(get(page, 'cargoSim.periodic'), false);
	assert.strictEqual(get(page, `document.getElementById('ffEndless').checked`), true);
	assert.strictEqual(get(page, `document.getElementById('ffPrecalc').disabled`), true);
	assert.strictEqual(get(page, `document.getElementById('topologyEndless').disabled`), false,
		'the topology radio is selectable inside a practice');
	/* absolute chunk placement: a neighborhood built only from positive chunks
	 * would leave the start half of the field empty */
	assert.ok(get(page, 'tradeSim.planetX.some(x => x < 0)'), 'negative chunks keep their world position');
	assert.ok(get(page, 'tradeSim.planetX.some(x => x > 0)'), 'and positive chunks do too');
	assert.ok(get(page, 'Array.from(cargoSim.strength).some(s => s > 0.5)'),
		'visible endless planets carry a real gravity strength');
	const field = get(page, '(() => { const o = { x: 0, y: 0 }; cargoSim.fieldAt(cargoSim.cargo.x, cargoSim.cargo.y, o); return [o.ax, o.ay]; })()');
	assert.ok(Number.isFinite(field[0]) && Number.isFinite(field[1]), 'the endless field is finite');
	assert.ok(Math.hypot(field[0], field[1]) > 0.05, 'and not a zero field');
	/* the practice's gas lesson must survive the roster swap: the fuel discs
	 * are derived from the endless worlds' own types, not the old bounded map */
	assert.ok(get(page, 'Array.from(cargoSim.gasR || []).some(r => r > 0)'),
		'endless practice keeps fuel gas worlds');
	assert.ok(get(page, `document.getElementById('ffPanelTag').textContent.includes('fuel')`),
		'and the panel tag reports them');
	const url = get(page, '(() => { syncSeedUrl(); return buildShareUrl(false, false); })()');
	assert.ok(url.includes('endless=1') && url.includes('ff=1'), 'practice link carries topology and profile');
	assert.strictEqual(store['gravity.endless'], '1');
	const reload = loadPage({ search: '', storage: store });
	reload.runFrames(3, 16);
	assert.strictEqual(get(reload, 'game.freeFly'), true);
	assert.strictEqual(get(reload, 'game.endless'), true, 'stored practice restores endless before run setup');
	assert.strictEqual(get(reload, 'cargoSim.endless'), true);
});

check('the practice endless control rebuilds the run and excludes the precalc grid', () => {
	const page = loadPage({ search: '?mode=freefly&seed=7' });
	page.runFrames(2, 16);
	page.toggle('ffEndless');
	page.runFrames(2, 16);
	assert.strictEqual(get(page, 'game.endless'), true);
	assert.strictEqual(get(page, 'cargoSim.endless'), true);
	assert.strictEqual(get(page, 'practicePrecalc'), false);
	assert.strictEqual(get(page, `document.getElementById('ffEndless').checked`), true);
});

check('the topology radio switches a running practice into endless mode', () => {
	const page = loadPage({ search: '?mode=freefly&seed=7' });
	page.runFrames(2, 16);
	page.choose('topologyEndless');
	page.runFrames(2, 16);
	assert.strictEqual(get(page, 'game.endless'), true);
	assert.strictEqual(get(page, 'cargoSim.endless'), true);
	assert.strictEqual(get(page, `document.getElementById('topologyEndless').checked`), true);
	page.runFrames(2, 16);
	assert.ok(get(page, 'cargoSim.predCount') <= 30 * 120 + 1,
		'an endless preview is capped instead of tracing the whole 240 s horizon');
});

check('leaving endless practice for a plain career drops the topology', () => {
	const page = loadPage({ search: '?mode=freefly&seed=7&endless=1' });
	page.runFrames(2, 16);
	assert.strictEqual(get(page, 'game.endless'), true);
	page.choose('modeCareer');
	page.runFrames(3, 16);
	assert.strictEqual(get(page, 'game.rule'), 'career');
	assert.strictEqual(get(page, 'game.freeFly'), false);
	assert.strictEqual(get(page, 'endlessMode'), false, 'a plain career cannot inherit endless');
	assert.strictEqual(get(page, 'game.endless'), false);
	assert.strictEqual(get(page, 'cargoSim.endless'), false);
});

check('the practice radio opens the profile economy by itself', () => {
	/* 0.8.22 §2: both economy settings are part of the profile. The preset
	 * carries them, and the radio is the same one-click start, so it turns
	 * them on too instead of leaving a plain career's two off */
	const page = loadPage({ search: '?rule=career&seed=7' });
	page.runFrames(2, 16);
	assert.strictEqual(get(page, 'GravityGame.negativeBalanceLaunchOn()'), false,
		'a plain career starts with the credit rule off');
	page.choose('modeFreeFly');
	page.runFrames(2, 16);
	assert.strictEqual(get(page, 'game.freeFly'), true);
	assert.strictEqual(get(page, 'GravityGame.negativeBalanceLaunchOn()'), true,
		'the practice turns the credit rule on');
	assert.strictEqual(get(page, 'GravityGame.randomCommercialOn()'), true,
		'and the rolled commercial rails');
});

check('a practice started from a link is the remembered mode', () => {
	/* a URL boot never reaches applyGameplaySettings: the start itself has to
	 * store the mode, or a plain reopen drops the practice */
	const store = {};
	let page = loadPage({ search: '?mode=freefly&seed=21250&fgw=2', storage: store });
	page.runFrames(3, 16);
	assert.strictEqual(store['gravity.lastMode'], 'freefly', 'the mode is stored');
	assert.strictEqual(store['gravity.freeFly'], '1', 'and the profile flag');
	page = loadPage({ search: '', storage: store });
	page.runFrames(3, 16);
	assert.strictEqual(get(page, 'game.on'), true, 'a plain open comes back on the run');
	assert.strictEqual(get(page, 'game.freeFly'), true, 'as the practice');
	assert.strictEqual(get(page, 'game.rule'), 'career');
	assert.strictEqual(get(page, `document.getElementById('modeFreeFly').checked`), true,
		'with the practice radio checked');
});

check('the panel is its own sidebar panel, not a drawer group', () => {
	/* the report: the knobs existed but were below the fold inside the folded
	 * right drawer, so a player never saw them. They are a panel of their own
	 * now, in the left HUD stack, above the career drawer */
	const fs = require('fs');
	const path = require('path');
	const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
	const leftHud = html.slice(html.indexOf('<div id="leftHud"'));
	const panel = leftHud.indexOf('<aside id="freeflyPanel"');
	assert.ok(panel > 0, 'the panel is inside #leftHud');
	assert.ok(panel < leftHud.indexOf('<aside id="careerHud"'),
		'and it comes before the career drawer');
	assert.ok(!/<div id="freeflyPanel"/.test(html), 'it is no longer a nested group div');
	assert.ok(/id="freeflyFold"/.test(html), 'the panel can be folded');
	assert.ok(html.indexOf('id="freeflyPanel"') < html.indexOf('id="experimentGroup"') ||
		html.indexOf('id="experimentGroup"') < 0, 'the drawer is not its parent');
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
	/* the all-atmospheres box is on (0.8.23): with no fuel world left, every
	 * in-play world still carries its thin braking skin, and *none* of them
	 * fills a tank — the two sets are what the box exists to separate */
	assert.notStrictEqual(get(env, 'cargoSim.atmosR'), null, 'the sky is still there');
	assert.strictEqual(get(env, 'cargoSim.gasR !== null && Array.from(cargoSim.gasR).every(r => r === 0)'), true,
		'no disc is a fuel disc');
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

check('IMP power and FT capacity tune the fitted parts live', () => {
	/* 0.8.22 §5: two scalars on the fitted IMP-x / FT-x, applied to the hull
	 * the flight and the predicted trace read, and restored on leaving */
	const page = loadPage({ search: '?mode=freefly&seed=7' });
	page.runFrames(3, 16);
	const stock = get(page, `(() => ({ thrust: game.career.ship.engine.thrust,
		isp: game.career.ship.engine.isp, cap: game.career.ship.tank.fuelCap,
		empty: game.career.ship.tank.emptyMass }))()`);
	page.setValue('ffImpPower', 1.5);
	page.setValue('ffTankCap', 2);
	page.runFrames(1, 16);
	assert.ok(Math.abs(get(page, 'game.career.ship.engine.thrust') - stock.thrust * 1.5) < 1e-9,
		'IMP power scales the thrust');
	assert.ok(Math.abs(get(page, 'game.career.ship.engine.isp') - stock.isp * 1.5) < 1e-9,
		'and the exhaust speed');
	assert.ok(Math.abs(get(page, 'game.career.ship.tank.fuelCap') - stock.cap * 2) < 1e-9,
		'FT capacity scales the tank');
	assert.strictEqual(get(page, 'document.getElementById("ffImpPowerLabel").textContent'), '×1.5');
	/* the tuned copy is a copy: the shop must still see the IMP-2 as fitted,
	 * not offer to sell the part that is already on the ship */
	/* a practice opens coasting, and a refit is a ground job: land first */
	assert.strictEqual(get(page, `GravityGame.partRefusal(game.career, OrbitTech.KIND_ENGINE,
		OrbitTech.ENGINES[1])`), 'land on a planet to refit', 'a refit waits for a landing');
	page.context.__home = get(page, 'game.career.hq');
	get(page, `GravityGame.placeShip(game.career, cargoSim, __home)`);
	page.runFrames(1, 16);
	assert.strictEqual(get(page, `GravityGame.partRefusal(game.career, OrbitTech.KIND_ENGINE,
		OrbitTech.ENGINES[1])`), 'already fitted', 'the tuned IMP-2 reads as fitted');
	assert.strictEqual(get(page, 'tierIndex(OrbitTech.ENGINES, game.career.ship.engine)'), 1,
		'and maps back to its ladder rung');
	/* a second edit re-tunes from the ladder value, never compounding */
	page.setValue('ffImpPower', 1);
	page.runFrames(1, 16);
	assert.strictEqual(get(page, 'game.career.ship.engine.thrust'), stock.thrust,
		'back to 1 restores the stock thrust');
	/* the link carries both, and a fork flies the same hull */
	page.setValue('ffImpPower', 0.5);
	const url = get(page, '(() => { syncSeedUrl(); return buildShareUrl(false, false); })()');
	assert.ok(url.includes('fim=0.5'), 'the IMP scalar rides the link · ' + url);
	const fork = loadPage({ search: url.slice(url.indexOf('?')) });
	fork.runFrames(3, 16);
	assert.ok(Math.abs(get(fork, 'game.career.ship.engine.thrust') - stock.thrust * 0.5) < 1e-9,
		'the fork opens the tuned engine');
	/* a plain career keeps the stock ladder whatever the panel remembers */
	const store = { 'gravity.ffImpPower': '0.5', 'gravity.ffTankCap': '3',
		'gravity.lastMode': 'career' };
	const career = loadPage({ search: '', storage: store });
	career.runFrames(5, 16);
	assert.strictEqual(get(career, 'game.freeFly'), false, 'a remembered career');
	assert.strictEqual(get(career, 'practiceImpPower'), 0.5, 'the panel remembers');
	/* a plain career may already be airborne on a URL boot, so read the panel
	 * scalars and the sim's fitted parts rather than the job's engine */
	assert.strictEqual(get(career, 'game.career.ship.practiceImp'), undefined,
		'the career hull carries no practice scalar');
	assert.strictEqual(get(career, 'cargoSim.precalc'), false, 'and no practice grid');
});

check('the precalc grid is the practice\'s own switch', () => {
	const page = loadPage({ search: '?mode=freefly&seed=7' });
	page.runFrames(3, 16);
	assert.strictEqual(get(page, 'cargoSim.precalc'), false, 'off by default');
	const direct = get(page, 'cargoSim.fieldAt(cargoSim.cargo.x, cargoSim.cargo.y, {}).ax');
	page.toggle('ffPrecalc');
	page.runFrames(2, 16);
	assert.strictEqual(get(page, 'cargoSim.precalc'), true, 'the box installs the grid');
	assert.notStrictEqual(get(page, 'cargoSim.precalcGrid()'), null, 'and it is built');
	assert.strictEqual(get(page, 'precalcFieldReady'), true, 'the pump sees it ready');
	const grid = get(page, 'cargoSim.fieldAt(cargoSim.cargo.x, cargoSim.cargo.y, {}).ax');
	assert.ok(direct !== 0 && Math.abs(grid - direct) / Math.abs(direct) < 0.05,
		'bilinear reads the same field · ' + grid + ' vs ' + direct);
	const url = get(page, '(() => { syncSeedUrl(); return buildShareUrl(false, false); })()');
	assert.ok(url.includes('fpc=1'), 'the switch rides the link · ' + url);
	/* the torus has no grid, so the box is refused there */
	const torus = loadPage({ search: '?mode=freefly&seed=7&fft=1&fpc=1' });
	torus.runFrames(3, 16);
	assert.strictEqual(get(torus, 'cargoSim.periodic'), true, 'a torus run');
	assert.strictEqual(get(torus, 'cargoSim.precalcGrid()'), null, 'no grid exists');
	/* and leaving the profile drops the grid with the rest of the profile */
	page.choose('modeCareer');
	page.runFrames(3, 16);
	assert.strictEqual(get(page, 'cargoSim.precalc'), false, 'a career start drops it');
});

/* --- the all-atmospheres box (0.8.23) ----------------------------------- */

check('the box is on in the practice and covers every in-play world', () => {
	assert.strictEqual(get(env, `!!document.getElementById('ffAllAtmos')`), true, 'the row exists');
	assert.strictEqual(get(env, 'practiceAllAtmos'), true, 'on by default in the profile');
	assert.strictEqual(get(env, 'document.getElementById("ffAllAtmos").checked'), true);
	assert.strictEqual(get(env, 'practiceAllAtmosOn()'), true);
	/* every in-play world that is not a lone star carries air … */
	const worlds = get(env, `(() => {
		const atmosR = cargoSim.atmosR;
		let airy = 0, inPlay = 0, stars = 0;
		for (let p = 0; p < cargoSim.planetCount; p++) {
			if (cargoSim.planetMask && cargoSim.planetMask[p] === 0) continue;
			inPlay += 1;
			if (game.market.star[p] === 1) { stars += 1; continue; }
			if (atmosR && atmosR[p] > 0) airy += 1;
		}
		return { airy: airy, inPlay: inPlay, stars: stars };
	})()`);
	assert.strictEqual(worlds.airy, worlds.inPlay - worlds.stars, 'air on every living world');
	/* … and a disc always clears its own core, so the ring is a rim */
	assert.strictEqual(get(env, `(() => {
		const atmosR = cargoSim.atmosR;
		for (let p = 0; p < cargoSim.planetCount; p++) {
			if (!(atmosR && atmosR[p] > 0)) continue;
			if (atmosR[p] < cargoSim.planetR[p] + 8) return false;
		}
		return true;
	})()`), true, 'no disc inside its planet');
});

check('the fuel discs stay the scoop set under the wide sky', () => {
	/* the drawn air and the brake widen; the tank still fills only at the
	 * gas worlds, which is the whole point of the two arrays */
	assert.notStrictEqual(get(env, 'cargoSim.gasR'), null, 'the scoop set is explicit');
	const fuel = get(env, 'Array.from(cargoSim.gasR).filter(r => r > 0).length');
	assert.strictEqual(fuel, 2, 'two fuel discs');
	const gasR = get(env, 'game.market.gas');
	assert.strictEqual(get(env, `(() => {
		const gasR = cargoSim.gasR;
		for (let p = 0; p < cargoSim.planetCount; p++) {
			if ((gasR[p] > 0) !== (game.market.gas[p] === 1)) return false;
		}
		return true;
	})()`), true, 'the scoop set is exactly the gas worlds');
	/* a point inside a thin non-fuel disc brakes and does not scoop */
	const st = get(env, `(() => {
		const sim = new GravitySim(1600, 1000);
		sim.setPlanets(cargoSim.planetCount, tradeSim.planetX, tradeSim.planetY, tradeSim.planetR,
			tradeSim.orbitRX, tradeSim.orbitRY, tradeSim.orbitTiltCos, tradeSim.orbitTiltSin);
		sim.setPlanetMask(cargoSim.planetMask);
		sim.setAtmosphere(cargoSim.atmosR);
		sim.setGas(cargoSim.gasR);
		let thin = -1, fuelP = -1;
		for (let p = 0; p < sim.planetCount; p++) {
			if (sim.atmosR[p] > 0 && sim.gasR[p] === 0) { thin = p; break; }
		}
		for (let p = 0; p < sim.planetCount; p++) {
			if (sim.gasR[p] > 0) { fuelP = p; break; }
		}
		const probe = (p) => sim.atmosphereDensity(sim.planetX[p] + sim.planetR[p] * 1.2,
			sim.planetY[p], 0, 0);
		const scoop = (p) => sim.atmosphereDensity(sim.planetX[p] + sim.planetR[p] * 1.2,
			sim.planetY[p], 0, 0, true);
		return { thin: probe(thin), thinScoop: scoop(thin), fuel: probe(fuelP), fuelScoop: scoop(fuelP) };
	})()`);
	assert.ok(st.fuel > 0 && st.fuelScoop > 0, 'a fuel disc brakes and scoops');
	assert.ok(st.thin > 0, 'a thin disc brakes');
	assert.strictEqual(st.thinScoop, 0, 'a thin disc never fills the tank');
});

check('the box is editable in either direction, live', () => {
	const before = get(env, 'game.seed');
	env.toggle('ffAllAtmos');
	env.runFrames(1, 16);
	assert.strictEqual(get(env, 'practiceAllAtmos'), false);
	assert.strictEqual(get(env, 'cargoSim.gasR'), null, 'one set again: the fuel discs');
	const fuelOnly = get(env, 'Array.from(cargoSim.atmosR).filter(r => r > 0).length');
	assert.strictEqual(fuelOnly, 2, 'only the fuel discs are drawn');
	assert.strictEqual(get(env, 'game.seed'), before, 'a paint/law knob never restarts the run');
	env.toggle('ffAllAtmos');
	env.runFrames(1, 16);
	assert.strictEqual(get(env, 'practiceAllAtmos'), true);
	assert.strictEqual(get(env, 'cargoSim.gasR !== null'), true, 'the wide sky is back');
	/* the link carries the off state (on is the profile default) */
	env.toggle('ffAllAtmos');
	const url = get(env, '(() => { syncSeedUrl(); return buildShareUrl(false, false); })()');
	assert.ok(url.includes('faa=0'), 'a turned-off box rides the link · ' + url);
	env.toggle('ffAllAtmos');
	const urlOn = get(env, '(() => { syncSeedUrl(); return buildShareUrl(false, false); })()');
	assert.ok(!urlOn.includes('faa'), 'the default stays off the link · ' + urlOn);
	assert.strictEqual(get(loadPage({ search: '?rule=career&seed=7&ff=1&faa=0' }), 'practiceAllAtmos'), false);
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
		cargoSim._skyDensity = 0.5;
		cargoSim._gasDensity = 0.5;
		cargoSim._gasDescending = true;
		updateFlightGas(cargoSim, ship, true);
		return document.getElementById('flightGas').textContent;
	})()`);
	const RATE = get(env, 'GravitySim.FUEL_COLLECT_KG_PER_SEC');
	assert.strictEqual(text, '50 % · scoop · ' + (RATE * 0.5).toFixed(1) + ' kg/s', 'the live row · ' + text);
	const brake = get(env, `(() => {
		cargoSim._gasDescending = false;
		updateFlightGas(cargoSim, game.career.ship, true);
		return document.getElementById('flightGas').textContent;
	})()`);
	assert.strictEqual(brake, '50 % · brake · scoop needs a dive', 'climbing out · ' + brake);
	/* a thin, non-fuel disc of the wide sky: it brakes and never fills */
	const thin = get(env, `(() => {
		cargoSim._skyDensity = 0.4;
		cargoSim._gasDensity = 0;
		cargoSim._gasDescending = true;
		updateFlightGas(cargoSim, game.career.ship, true);
		return document.getElementById('flightGas').textContent;
	})()`);
	assert.strictEqual(thin, '40 % · brake · no fuel here', 'thin air · ' + thin);
	get(env, '(() => { cargoSim._skyDensity = 0; cargoSim._gasDensity = 0; cargoSim._gasDescending = false; })()');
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

/* --- the help drawer's gas example (0.8.23) ---------------------------- */

check('the help drawer explains the gas atmosphere with a drawn example', () => {
	const drawer = loadPage({ search: '?rule=career&seed=7&ff=1' });
	drawer.runFrames(2, 16);
	get(drawer, 'setHelpOpen(true)');
	const section = get(drawer, `document.getElementById('helpAtmosSection')`);
	assert.ok(section, 'the example section exists');
	assert.strictEqual(section.hidden, false, 'shown where worlds carry air');
	const svg = get(drawer, `document.getElementById('helpAtmosDemo')`);
	assert.ok(svg, 'the schematic is drawn');
	/* the stub does not model SVG, so the picture is read off the page source:
	 * shapes inline (never an external file, which the drawer's iframe blocks),
	 * described for a reader, and both airs painted */
	const page = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
	const markup = page.slice(page.indexOf('id="helpAtmosSection"'), page.indexOf('id="helpRivalsTitle"'));
	assert.ok(markup.includes('<svg'), 'the schematic is inline');
	assert.ok(markup.includes('role="img"') && markup.includes('aria-label='), 'described as an image');
	assert.ok(markup.includes('airThin') && markup.includes('airFuel'), 'both airs are painted');
	assert.ok(markup.includes('dive') && markup.includes('climb'), 'the descending rule is shown');
	assert.ok(/descend/i.test(markup), 'the text names the descending gate');
	assert.ok(/scoop|fills/i.test(markup), 'and the fill');
	assert.ok(markup.includes('all atmospheres'), 'and the practice box it relates to');
});

check('the example hides where no world carries air', () => {
	const plain = loadPage({ search: '?mode=lab&seed=7' });
	plain.runFrames(2, 16);
	get(plain, 'setHelpOpen(true)');
	assert.strictEqual(get(plain, 'GravityGame.atmosphereOn()'), false);
	assert.strictEqual(get(plain, `document.getElementById('helpAtmosSection').hidden`), true,
		'no air, no example');
	/* a lab can force the rule on, but derives no gas roster: the example would
	 * picture discs that no lab field carries, so it stays hidden there */
	const atmos = loadPage({ search: '?mode=lab&seed=7&at=1' });
	atmos.runFrames(2, 16);
	get(atmos, '(() => { GravityGame.setAtmosphereRule(true); game.atmos = true; setHelpOpen(true); })()');
	assert.strictEqual(get(atmos, 'atmosHelpShown()'), false, 'a lab is not an air world');
	const career = loadPage({ search: '?rule=career&seed=7&at=1' });
	career.runFrames(2, 16);
	get(career, 'setHelpOpen(true)');
	assert.strictEqual(get(career, `document.getElementById('helpAtmosSection').hidden`), false,
		'a career with the rule on shows it');
});

check('a non-career rule refuses ff=1', () => {
	const lab = loadPage({ search: '?mode=lab&seed=7&ff=1' });
	lab.runFrames(2, 16);
	assert.strictEqual(get(lab, 'game.freeFly'), false, 'the lab is not a practice');
	assert.strictEqual(get(lab, 'GravityGame.freeFlyOn()'), false);
});

/* --- 6. a practice is a lab that keeps flying (0.8.24) ------------------ */

check('a practice flight leaves the mode row free', () => {
	/* the practice always has a hull in the air (it opens coasting), so the
	 * career's flight lock would grey the row for good — the reported bug.
	 * A practice has no score or seat plan to protect, so the row stays live */
	const page = loadPage({ search: '?mode=freefly&seed=21250&fgw=2' });
	page.runFrames(2, 16);
	assert.strictEqual(get(page, 'cargoSim.status'), 1, 'the hull is flying');
	for (const id of ['modeCareer', 'modeFreeFly', 'modeCareerAdv', 'modeLab', 'modeTour', 'modeMoney']) {
		assert.strictEqual(get(page, `document.getElementById('${id}').disabled`), false,
			id + ' stays selectable in a practice flight');
	}
	assert.strictEqual(get(page, `document.getElementById('presetPick').disabled`), false,
		'the preset select too');
	/* a career keeps the lock: its run has shots, a seat plan and a recording */
	const career = loadPage({ search: mapSearch(42) });
	career.runFrames(2, 16);
	get(career, '(() => { cargoSim.status = STATUS_FLYING; refreshGameUi(); })()');
	assert.strictEqual(get(career, `document.getElementById('modeCareer').disabled`), true,
		'a career flight still locks the rule');
	assert.strictEqual(get(career, `document.getElementById('modeLab').disabled`), false,
		'and the lab stays the way out');
});

check('copy replay records the practice and re-flies it', () => {
	const page = loadPage({ search: '?mode=freefly&seed=21250&fgw=2' });
	page.runFrames(4, 16);
	assert.strictEqual(get(page, 'Boolean(careerRecording.record)'), true,
		'the practice keeps a career recording');
	page.click('gameCopy');
	page.runFrames(1, 16);
	const text = page.clipboardText || get(page, `document.getElementById('gameLink').value`);
	assert.ok(text && text.startsWith('GRAVITY_ACTIONS:'), 'a copyable replay text');
	const data = JSON.parse(text.slice('GRAVITY_ACTIONS:'.length));
	assert.strictEqual(data.ff, true, 'it names the practice');
	assert.strictEqual(data.far, 1);
	assert.strictEqual(data.fgw, 2);
	assert.strictEqual(data.atm, true, 'the atmosphere flag is `atm`, not the auction tick');
	assert.strictEqual(data.fim, 1, 'the IMP scalar rides the copy');
	assert.strictEqual(data.ftc, 1, 'and the FT scalar');
	assert.strictEqual(data.fpc, false, 'and the precalc switch');
	assert.strictEqual(get(page, 'validCareerActions(' + JSON.stringify(JSON.stringify(data)) + ')'),
		false, 'a string is not a payload');
	page.context.__payload = data;
	assert.strictEqual(get(page, 'validCareerActions(__payload)'), true, 'and the payload is valid');
	/* paste it into a plain page: the payload has to open the practice itself */
	const target = loadPage({ search: '?mode=lab' });
	target.runFrames(2, 16);
	target.elements.get('replayInput').value = text;
	target.click('replayLoad');
	target.runFrames(2, 16);
	assert.strictEqual(get(target, 'careerActionReplay.active'), true, 'the replay runs');
	assert.strictEqual(get(target, 'game.freeFly'), true, 'on the practice profile');
	assert.strictEqual(get(target, 'practiceGasWorlds'), 2, 'with the panel knobs it was copied on');
	assert.strictEqual(get(target, 'Array.from(game.market.gas).filter(g => g === 1).length'), 2,
		'the same two gas worlds');
	for (let i = 0; i < 40 && get(target, 'careerActionReplay.active'); i++) target.runFrames(30, 16);
	assert.strictEqual(get(target, 'careerActionReplay.active'), false, 'the replay finished');
	assert.ok(/history matches|inputs skipped/.test(get(target, `document.getElementById('careerMsg').textContent`)),
		'and verified its own history · ' + get(target, `document.getElementById('careerMsg').textContent`));
});

check('the shipped copy control records the practice and its knobs', () => {
	/* the user's report was about the *control*, not the codec: a practice
	 * flight must hand over a payload that reopens as a practice, on the same
	 * sky and the same IMP/FT fit, through the button the game ships */
	const page = loadPage({ search: '?mode=freefly&seed=21250&fgw=2&fim=1.5&ftc=2' });
	page.runFrames(4, 16);
	const control = get(page, `(() => {
		const button = document.getElementById('gameCopy');
		if (!button) return null;
		return { exists: true, disabled: Boolean(button.disabled) };
	})()`);
	assert.ok(control && control.exists, 'the copy control exists in a practice');
	assert.strictEqual(control.disabled, false, 'and is live (not the reported grey wall)');
	page.click('gameCopy');
	page.runFrames(1, 16);
	const text = page.clipboardText || get(page, `document.getElementById('gameLink').value`);
	assert.ok(text && text.startsWith('GRAVITY_ACTIONS:'), 'a copyable replay text');
	const data = JSON.parse(text.slice('GRAVITY_ACTIONS:'.length));
	assert.strictEqual(data.ff, true, 'the copy names the practice');
	assert.strictEqual(data.fim, 1.5, 'the IMP scalar');
	assert.strictEqual(data.ftc, 2, 'the FT scalar');
	const target = loadPage({ search: '?mode=lab' });
	target.runFrames(2, 16);
	target.elements.get('replayInput').value = text;
	target.click('replayLoad');
	target.runFrames(2, 16);
	assert.strictEqual(get(target, 'careerActionReplay.active'), true, 'the replay runs');
	assert.strictEqual(get(target, 'game.freeFly'), true, 'on the practice profile');
	assert.strictEqual(get(target, 'practiceImpPower'), 1.5, 'with the IMP scalar it was copied on');
	assert.strictEqual(get(target, 'practiceTankCap'), 2, 'and the FT one');
	for (let i = 0; i < 40 && get(target, 'careerActionReplay.active'); i++) target.runFrames(30, 16);
	assert.strictEqual(get(target, 'careerActionReplay.active'), false, 'the replay finished');
	assert.ok(/history matches|inputs skipped/.test(get(target, `document.getElementById('careerMsg').textContent`)),
		'and verified its own history · ' + get(target, `document.getElementById('careerMsg').textContent`));
});

check('a negative purse does not block a free practice refit', () => {
	/* the practice fits parts for nothing; a purse below zero (the tab the
	 * preset's credit rule allows) must not turn those buttons into the
	 * reported grey wall */
	const page = loadPage({ search: '?mode=freefly&seed=21250&fgw=2' });
	page.runFrames(2, 16);
	get(page, `(() => {
		const career = game.career;
		career.flying = false;
		career.at = career.hq;
		career.ledger.purse = -8.5;
		refreshGameUi();
	})()`);
	assert.strictEqual(get(page, 'purseTooSmall(game.career, 0)'), false, 'a zero price fits');
	/* the credit rule is the profile's own default: a red purse buys like it
	 * launches, the price going on the tab (the draft's "allow negative money
	 * balance"), so the shop must not grey a priced build out */
	assert.strictEqual(get(page, 'GravityGame.negativeBalanceLaunchOn()'), true,
		'the practice opens the credit rule itself');
	assert.strictEqual(get(page, 'purseTooSmall(game.career, 2)'), false,
		'a priced build is offered in the red');
	const arms = get(page, `(() => {
		const career = game.career;
		const next = nextTier(career, OrbitTech.CATAPULTS, career.pads[career.hq].catapult);
		return next ? next.buildCost : 0;
	})()`);
	assert.ok(arms > 0, 'a bigger rail is on offer on the home planet');
	assert.strictEqual(get(page, `GravityGame.buildGear(game.career, game.career.hq,
		OrbitTech.KIND_CATAPULT, nextTier(game.career, OrbitTech.CATAPULTS,
		game.career.pads[game.career.hq].catapult))`), true,
		'a red purse may still buy the rail, on the tab');
	assert.ok(get(page, 'game.career.ledger.purse') < -8.5, 'and the price goes on the tab');
	/* with the rule off, the old gate is back */
	get(page, 'GravityGame.setNegativeBalanceLaunch(false)');
	assert.strictEqual(get(page, 'purseTooSmall(game.career, 2)'), true,
		'without the rule a priced build is purse-gated again');
	get(page, 'GravityGame.setNegativeBalanceLaunch(true); game.career.ledger.purse = -8.5');
	const engine = get(page, `(() => {
		const career = game.career;
		const next = nextTier(career, OrbitTech.ENGINES, career.ship.engine);
		return next ? next.id : '';
	})()`);
	assert.ok(engine, 'a bigger engine is on offer');
	assert.strictEqual(get(page, `GravityGame.installPart(game.career, OrbitTech.KIND_ENGINE,
		OrbitTech.ENGINES.filter(e => e.id === '${engine}')[0])`), true,
		'the free refit goes through on a negative purse');
	assert.strictEqual(get(page, `game.career.ship.engine.id`), engine);
	assert.strictEqual(get(page, 'game.career.ledger.purse'), -8.5, 'and costs nothing');
});

check('a geometry knob retunes the sky without restarting the run', () => {
	/* the reported teleport: a gas-world or radius edit used to restart the
	 * practice, putting the hull back on its opening coast. The knobs are live
	 * now: the clock keeps running, the hull keeps its place, the sky moves */
	const page = loadPage({ search: '?mode=freefly&seed=21250&fgw=2' });
	page.runFrames(2, 16);
	page.runFrames(60, 16);
	const before = get(page, `(() => ({ clock: game.clockSteps, x: cargoSim.cargo.x, y: cargoSim.cargo.y,
		fuel: game.career.ship.fuelKg, world: game.seed }))()`);
	page.setValue('ffGasWorlds', 4);
	page.runFrames(1, 16);
	const after = get(page, `(() => ({ clock: game.clockSteps, x: cargoSim.cargo.x, y: cargoSim.cargo.y,
		fuel: game.career.ship.fuelKg, world: game.seed,
		gas: Array.from(game.market.gas).filter(g => g === 1).length }))()`);
	assert.strictEqual(after.gas, 4, 'the roof has four gas worlds');
	assert.strictEqual(after.world, before.world, 'the same field');
	assert.ok(after.clock > before.clock, 'the clock was never reset');
	assert.ok(Math.hypot(after.x - before.x, after.y - before.y) < 60, 'the hull kept its place');
	assert.strictEqual(after.fuel, before.fuel, 'and its fuel');
	assert.strictEqual(get(page, 'game.career.ship.engine.id'), 'IMP-2', 'and its parts');
	page.setValue('ffAtmosR', 1.5);
	page.runFrames(1, 16);
	assert.strictEqual(get(page, 'Math.round(practiceAtmosRadius * 10)'), 15);
	assert.strictEqual(get(page, 'cargoSim.atmosR !== null'), true, 'the discs reach the live sim');
	assert.strictEqual(get(page, `document.getElementById('careerMsg').textContent`).includes('sky updated'),
		true, 'the notice says what happened');
});

check('a lost practice flight comes home instead of stranding', () => {
	/* 0.8.22 §3.2: a practice never ends, so a flight that landed nowhere puts
	 * the hull back on its home planet, sound and on the practice ration — the
	 * place a fresh practice starts from, so the next launch is one drag away */
	const page = loadPage({ search: '?mode=freefly&seed=21250&fgw=2' });
	page.runFrames(2, 16);
	page.runFrames(40, 16);
	get(page, '(() => { cargoSim.stepLimit = cargoSim.liveSteps + 2; })()');
	let ended = null;
	for (let i = 0; i < 20; i++) {
		page.runFrames(10, 16);
		ended = get(page, `(() => ({ flying: game.career.flying, at: game.career.at,
			hq: game.career.hq, ended: game.career.ended,
			fuel: game.career.ship.fuelKg,
			landed: cargoSim.landedBody }))()`);
		if (!ended.flying) break;
	}
	assert.strictEqual(ended.flying, false, 'the lost flight is over');
	assert.strictEqual(ended.at, ended.hq, 'the hull is back on its home planet');
	assert.strictEqual(ended.ended, 0, 'the practice never ends');
	assert.strictEqual(ended.fuel, get(page, 'GravityGame.practiceFuelKg(game.career.ship.tank)'),
		'refuelled to the practice ration');
	assert.strictEqual(ended.landed, ended.hq, 'the sim is landed on the home world');
	assert.strictEqual(get(page, 'game.career.ship.fuelCollector'), true, 'collector still fitted');
});

check('a practice refuses to save a start map', () => {
	/* a map file carries no practice flag, so a practice saved as a start map
	 * would reopen as a plain career with no gas panel. The buttons say why */
	const page = loadPage({ search: '?mode=freefly&seed=21250&fgw=2' });
	page.runFrames(2, 16);
	const before = get(page, 'savedMapList().length');
	page.click('mapSave');
	page.runFrames(1, 16);
	const note = get(page, `document.getElementById('careerMsg').textContent`);
	assert.ok(note.includes('a practice has no planned opening to save its map'),
		'says why · ' + note);
	assert.ok(note.includes('copy its replay'), 'and points at the replay');
	assert.strictEqual(get(page, 'savedMapList().length'), before, 'nothing was recorded');
});

check('the endless free-fly shop fits reinforced tanks and repair drones', () => {
	const page = loadPage({ search: '?mode=freefly&endless=1&seed=7' });
	page.runFrames(2, 16);
	get(page, 'GravityGame.placeShip(game.career, cargoSim, game.career.hq); refreshCareerPanel()');
	const html = get(page, `document.getElementById('careerShop').innerHTML`);
	assert.ok(html.includes('FT-e2') && html.includes('FT-e3'), 'endless reinforced tank rows');
	assert.ok(html.includes('RD-1') && html.includes('RD-2') && html.includes('RD-3'), 'repair drone rows');
	get(page, `careerAct({ act: 'fitRepairDrone', tier: 1 })`);
	assert.strictEqual(get(page, 'game.career.ship.repairDrone.id'), 'RD-2');
	assert.ok(get(page, `document.getElementById('careerShop').innerHTML`).includes('stow repair drone'));
});

check('leaving practice clears the uncapped speed ceiling and replays carry fcap', () => {
	const page = loadPage({ search: '?mode=freefly&seed=7&fcap=1' });
	page.runFrames(2, 16);
	assert.strictEqual(get(page, 'cargoSim.removeSpeedCeiling'), true);
	assert.strictEqual(get(page, 'bot.burnShotSim.removeSpeedCeiling'), true);
	assert.strictEqual(get(page, 'practiceRecordOpening().fcap'), true);
	assert.strictEqual(get(page, 'validPracticeOpening({ ff: true, rule: "career", fcap: "1" })'), false);
	page.choose('modeCareer');
	page.runFrames(2, 16);
	assert.strictEqual(get(page, 'cargoSim.removeSpeedCeiling'), false, 'career keeps the 320 px/s ceiling');
	assert.strictEqual(get(page, 'bot.burnShotSim.removeSpeedCeiling'), false, 'bot burn probe resets too');
});

console.log('\nFREE FLY PAGE OK · ' + passed + ' checks');
