/*
 * Universal settings storage, shareable URL subset, and presets (0.8.12):
 *   - factory boot invariants (lab default, zero storage writes, single #trim)
 *   - localStorage persistence + plain-open restore across gameplay & local UI
 *   - URL share subset (including pc=1, af=0, cheat, speed) & session-only override
 *   - built-in mode + settings presets, route -> *-fft transitions & custom badge
 *   - top-of-dropdown factory reset (clears localStorage, URL overrides & UI state)
 *   - ⧉ copy current shareable URL + no-clipboard fallback
 *
 * Run: node experiments/settings_presets_test.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadPage, mapSearch } = require('./dom_stub.js');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function pickPreset(page, value) {
	const sel = page.elements.get('presetPick');
	sel.value = value;
	page.fireElement(sel, 'change');
}

/* 1. Factory boot & markup invariants */
{
	assert.strictEqual((html.match(/\bid="trim"/g) || []).length, 1,
		'index.html has exactly one #trim slider');
	assert.strictEqual(html.includes('periodicDefaultBtn'), false,
		'legacy #periodicDefaultBtn removed in favor of top preset reset');

	const storage = {};
	const page = loadPage({ storage });
	const scene = page.context.GravityScene;
	assert.strictEqual(scene.playMode(), 'lab', 'plain boot defaults to lab');
	assert.strictEqual(scene.activePreset(), 'lab', 'plain boot matches lab preset');
	assert.strictEqual(page.elements.get('presetPick').value, 'lab');
	assert.strictEqual(page.elements.get('texturedHud').checked, true, 'textured HUD is the default appearance');
	assert.strictEqual(page.elements.get('dockedLayout').checked, true, 'docked layout is enabled by default');
	assert.strictEqual(page.context.OrbitScene.view.stageDocked, true, 'default map stage excludes both side rails');
	assert.strictEqual(page.context.OrbitScene.view.stageX, 332.8, 'default map stage begins at the left rail');
	assert.strictEqual(page.context.OrbitScene.view.stageW, 614, 'default map stage spans the free space between rails');
	assert.strictEqual(page.context.document.body.classList.contains('classicHud'), false,
		'default appearance uses the textured HUD');
	assert.deepStrictEqual(storage, {}, 'plain boot writes zero keys to localStorage');
	assert.strictEqual(page.context.OrbitScene.fastForwards(), 1, 'plain boot settles once');
	const pickHtml = page.elements.get('presetPick').innerHTML;
	assert.match(pickHtml, /^<option value="reset">↺ reset default · clear saved<\/option>/,
		'reset is the top item in the presets dropdown');
	assert.strictEqual(scene.presets().length, 23, '23 curated built-in presets');
}
console.log('1. factory boot & markup invariants ok');

/* 2. Universal localStorage persistence & plain-open restore */
{
	const storage = {};
	const p1 = loadPage({ search: mapSearch(3), storage });
	/* Change gameplay settings */
	p1.choose('botHard');
	p1.choose('srcPorts');
	p1.choose('startSpace');
	p1.setValue('expGravity', 1.5);
	p1.setValue('expForce', 1.25);
	p1.setValue('expWear', 0.75);
	p1.setValue('expPads', 1.5);
	p1.setValue('expRot', 0.5);
	p1.setValue('expPay', 2);
	p1.toggle('expHarvest');
	p1.toggle('expFleet');
	p1.toggle('permanentCorruption');
	p1.toggle('cheatCommunism');
	p1.setValue('giftAll', 6);
	p1.setValue('giftBot', 4);
	p1.setValue('giftHuman', 8);

	/* Change local-only view, comfort, background, sound & fold settings */
	p1.choose('viewPotential');
	p1.toggle('texturedHud');
	p1.toggle('dockedLayout');
	/* the span slider edits the tuned view's own span: zone span first, then |a| */
	p1.setValue('viewToneSpan', 100);
	p1.choose('viewMagnitude');
	p1.setValue('viewToneSpan', 500);
	p1.choose('viewPotential');
	p1.setValue('viewToneParam', 470);
	p1.setValue('viewMagAnchor', 520);
	p1.setValue('viewZoneAnchor', 300);
	p1.toggle('viewFarBorder');
	p1.toggle('viewFull');
	p1.toggle('careerClean');
	p1.toggle('trailView');
	p1.toggle('careerPauseLand');
	p1.toggle('careerAutoRepair');
	p1.toggle('giftPeek');
	p1.setValue('horizon', 35);
	p1.toggle('showOrbits');
	p1.toggle('showMoons');
	p1.click('soundToggle');
	p1.elements.get('soundEngine').value = 'trajectory';
	p1.fireElement(p1.elements.get('soundEngine'), 'change');
	p1.setValue('soundVolume', 70);
	p1.elements.get('statsStrip').open = true;
	p1.fireElement(p1.elements.get('statsStrip'), 'toggle');
	p1.elements.get('soundSettings').open = true;
	p1.fireElement(p1.elements.get('soundSettings'), 'toggle');
	p1.elements.get('backgroundSettings').open = true;
	p1.fireElement(p1.elements.get('backgroundSettings'), 'toggle');
	p1.click('foldBtn');
	p1.click('tradeFoldBtn');

	/* Save career as the remembered mode too */
	p1.choose('modeLab');
	p1.choose('modeCareer');

	const savedSnapshot = Object.assign({}, storage);
	assert.strictEqual(savedSnapshot['gravity.lastMode'], 'career');
	assert.strictEqual(savedSnapshot['gravity.texturedHud'], '0');
	assert.strictEqual(savedSnapshot['gravity.dockedLayout'], '0');
	assert.strictEqual(savedSnapshot['gravity.source'], 'ports');
	assert.strictEqual(savedSnapshot['gravity.bot'], 'hard');
	assert.strictEqual(savedSnapshot['gravity.startMode'], 'space');
	assert.strictEqual(savedSnapshot['gravity.permanentCorruption'], '1');
	assert.strictEqual(savedSnapshot['gravity.fleet'], '0');
	assert.strictEqual(savedSnapshot['gravity.cheat'], 'communism');
	assert.strictEqual(savedSnapshot['gravity.pauseOnLanding'], '0');
	assert.strictEqual(savedSnapshot['gravity.autoRepair'], '0');
	assert.strictEqual(savedSnapshot['gravity.horizon'], '35');
	assert.strictEqual(savedSnapshot['gravity.viewToneSpanMag'], '45');
	assert.strictEqual(savedSnapshot['gravity.viewToneSpanZone'], '4');
	assert.strictEqual(savedSnapshot['gravity.viewToneParam'], '1.47');
	assert.strictEqual(savedSnapshot['gravity.viewMagAnchor'], '120');
	assert.strictEqual(savedSnapshot['gravity.viewZoneAnchor'], '2.55');
	assert.strictEqual(savedSnapshot['gravity.farBorder'], '0');
	assert.strictEqual(savedSnapshot['gravity.showOrbits'], '0');
	assert.strictEqual(savedSnapshot['gravity.showMoons'], '0');
	assert.strictEqual(savedSnapshot['gravity.fold.cargoHud'], '1');
	assert.strictEqual(savedSnapshot['gravity.fold.tradeHud'], '1');
	assert.strictEqual(savedSnapshot['gravity-sound-enabled'], 'false');
	assert.strictEqual(savedSnapshot['gravity-sound-engine'], 'trajectory');
	assert.strictEqual(savedSnapshot['gravity-sound-volume'], '70');

	/* Plain open restores every gameplay and local setting without extra writes */
	const p2 = loadPage({ storage });
	assert.deepStrictEqual(storage, savedSnapshot, 'plain restore does not rewrite storage');
	assert.strictEqual(p2.context.OrbitScene.fastForwards(), 1, 'plain career restore settles once');
	const s2 = p2.context.GravityScene;
	assert.strictEqual(s2.playMode(), 'career');
	assert.strictEqual(s2.sourceMode(), 'ports');
	assert.strictEqual(s2.botLevel(), 'hard');
	assert.strictEqual(s2.startMode(), 'space');
	assert.strictEqual(s2.game.market.permanentCorruption, true, 'permanentCorruption applied on plain boot');
	assert.strictEqual(s2.career.fleetUnlocked, false, 'allowFleet=false applied on plain boot');
	assert.strictEqual(s2.career.cheat, 'communism', 'cheat applied on plain boot');
	assert.deepStrictEqual({ ...s2.experimentScales() }, {
		gravity: 1.5, force: 1.25, spaceWear: 0.75,
		pad: 1.5, rot: 0.5, pay: 2, harvestTick: true
	});
	assert.strictEqual(s2.startGifts().all, 6);
	assert.strictEqual(s2.startGifts().bot, 4);
	assert.strictEqual(s2.startGifts().human, 8);
	assert.strictEqual(s2.viewMode(), 'potential');
	assert.strictEqual(p2.elements.get('viewToneSpanLabel').textContent, 'S 4',
		'the potential view restores its own zone span');
	assert.strictEqual(p2.elements.get('viewToneParamLabel').textContent, '1.47');
	assert.strictEqual(p2.elements.get('viewMagAnchorLabel').textContent, '120 px/s² (g 1.08 pull)');
	assert.strictEqual(p2.elements.get('viewZoneAnchorLabel').textContent, 'g 2.55');
	assert.strictEqual(p2.elements.get('viewFarBorder').checked, false);
	assert.strictEqual(p2.elements.get('texturedHud').checked, false);
	assert.strictEqual(p2.elements.get('dockedLayout').checked, false);
	assert.strictEqual(p2.context.document.body.classList.contains('dockedLayout'), false,
		'classic layout preference restores on plain open');
	assert.strictEqual(p2.context.document.body.classList.contains('classicHud'), true,
		'classic HUD preference restores on plain open');
	assert.strictEqual(s2.frame(), 'full');
	assert.strictEqual(s2.cleanCareerView(), false);
	assert.strictEqual(s2.trailRivals(), false);
	assert.strictEqual(s2.pauseOnLanding(), false);
	assert.strictEqual(s2.careerPaused(), false, 'stored pauseOnLanding=false starts career unpaused');
	assert.strictEqual(s2.autoRepair(), false);
	assert.strictEqual(s2.sim.horizon, 35);
	assert.deepStrictEqual({ ...p2.context.OrbitScene.layers() },
		{ orbits: false, moons: false, links: true, routes: true });
	assert.strictEqual(p2.elements.get('cargoHud').classList.contains('folded'), true);
	assert.strictEqual(p2.elements.get('tradeHud').classList.contains('folded'), true);
	assert.strictEqual(p2.elements.get('statsStrip').open, true);
	assert.strictEqual(p2.elements.get('soundSettings').open, true);
	assert.strictEqual(p2.elements.get('backgroundSettings').open, true);
	assert.strictEqual(p2.elements.get('presetPick').value, 'custom');

	/* Lite + periodic + career plain open picks a saved periodic opening in 1 fast-forward */
	const litePeriodic = {
		'gravity.lite': '1',
		'gravity.periodic': '1',
		'gravity.lastMode': 'career'
	};
	const p3 = loadPage({ storage: litePeriodic, random: () => 0 });
	assert.strictEqual(p3.context.GravityScene.periodic(), true);
	assert.strictEqual(p3.context.GravityScene.playMode(), 'career');
	assert.strictEqual(p3.context.OrbitScene.fastForwards(), 1);
	assert.strictEqual(p3.elements.get('presetPick').value, 'career-fft');
}
console.log('2. universal localStorage persistence & plain-open restore ok');

/* 3. Shareable URL subset & URL-overrides-session-only precedence */
{
	const stored = {
		'gravity.lastMode': 'career',
		'gravity.texturedHud': '0',
		'gravity.periodic': '1',
		'gravity.bot': 'hard',
		'gravity.gs': '2',
		'gravity.horizon': '25',
		'gravity.view': 'field',
		'gravity.fold.cargoHud': '1'
	};
	const before = Object.assign({}, stored);
	const urlPage = loadPage({
		search: '?mode=tour&seed=77&gs=1.5&bot=easy&src=ports&speed=2',
		storage: stored
	});
	assert.deepStrictEqual(stored, before, 'URL parameters never overwrite stored defaults');
	const us = urlPage.context.GravityScene;
	assert.strictEqual(us.playMode(), 'tour', 'URL mode overrides stored career');
	assert.strictEqual(us.periodic(), false, 'URL classic overrides stored periodic');
	assert.strictEqual(us.botLevel(), 'easy', 'URL bot overrides stored hard');
	assert.strictEqual(us.experimentScales().gravity, 1.5, 'URL gs overrides stored 2');
	assert.strictEqual(us.sourceMode(), 'ports', 'URL src=ports applied');
	assert.strictEqual(urlPage.context.OrbitScene.trade.speed, 2, 'URL speed=2 applied');
	/* Local-only settings still come from localStorage */
	assert.strictEqual(urlPage.context.document.body.classList.contains('classicHud'), true,
		'local HUD appearance still applies on URL boot');
	assert.strictEqual(us.viewMode(), 'field', 'local view preference still applies on URL boot');
	assert.strictEqual(us.sim.horizon, 25, 'local horizon preference still applies on URL boot');
	assert.strictEqual(urlPage.elements.get('cargoHud').classList.contains('folded'), true,
		'local fold preference still applies on URL boot');

	/* Essential career settings round-trip via URL, while local settings stay out */
	const shareParams = new URL(us.shareUrl()).searchParams;
	assert.strictEqual(shareParams.has('horizon'), false, 'local horizon stays out of URL');
	assert.strictEqual(shareParams.has('view'), false, 'local view stays out of clean URL');
	assert.strictEqual(shareParams.has('texturedHud'), false, 'local HUD appearance stays out of URL');

	const careerUrlPage = loadPage({
		search: '?seed=12&mode=career&start=space&bot=hard&pc=1&af=0&cheat=communism&ws=1.5&ga=10'
	});
	const cs = careerUrlPage.context.GravityScene;
	assert.strictEqual(cs.playMode(), 'career');
	assert.strictEqual(cs.startMode(), 'space');
	assert.strictEqual(cs.botLevel(), 'hard');
	assert.strictEqual(cs.game.market.permanentCorruption, true);
	assert.strictEqual(cs.career.fleetUnlocked, false);
	assert.strictEqual(cs.career.cheat, 'communism');
	assert.strictEqual(cs.experimentScales().spaceWear, 1.5);
	assert.strictEqual(cs.startGifts().all, 10);
	const outParams = new URL(cs.shareUrl()).searchParams;
	assert.strictEqual(outParams.get('pc'), '1');
	assert.strictEqual(outParams.get('af'), '0');
	assert.strictEqual(outParams.get('cheat'), 'communism');
	assert.strictEqual(outParams.get('start'), 'space');
	assert.strictEqual(outParams.get('ga'), '10');
}
console.log('3. shareable URL subset & session-only precedence ok');

/* 4. Built-in presets (mode + settings), route -> *-fft, and custom matching */
{
	const storage = {};
	const page = loadPage({ search: '?mode=route&seed=9', storage });
	const scene = page.context.GravityScene;
	assert.strictEqual(scene.activePreset(), 'route');

	/* Switching directly from route to career-fft or lab-fft succeeds cleanly */
	pickPreset(page, 'lab-fft');
	assert.strictEqual(scene.playMode(), 'lab');
	assert.strictEqual(scene.periodic(), true);
	assert.strictEqual(scene.activePreset(), 'lab-fft');
	assert.strictEqual(storage['gravity.lastMode'], 'lab');
	assert.strictEqual(storage['gravity.periodic'], '1');

	pickPreset(page, 'route');
	assert.strictEqual(scene.playMode(), 'route');
	assert.strictEqual(scene.periodic(), false);
	assert.strictEqual(scene.activePreset(), 'route');

	pickPreset(page, 'career-space');
	assert.strictEqual(scene.playMode(), 'career');
	assert.strictEqual(scene.startMode(), 'space');
	assert.strictEqual(scene.activePreset(), 'career-space');

	pickPreset(page, 'career-hard');
	assert.strictEqual(scene.playMode(), 'career');
	assert.strictEqual(scene.startMode(), 'planet', 'preset resets unmentioned startMode to default');
	assert.strictEqual(scene.botLevel(), 'hard');
	assert.strictEqual(scene.game.market.permanentCorruption, true);
	assert.strictEqual(scene.experimentScales().spaceWear, 1.5);
	assert.strictEqual(scene.activePreset(), 'career-hard');

	/* Tweaking a scale moves picker to custom · career; restoring it matches again */
	page.setValue('expForce', 1.5);
	assert.strictEqual(page.elements.get('presetPick').value, 'custom');
	assert.match(page.elements.get('presetPick').innerHTML, /custom · career/);
	page.setValue('expForce', 1);
	assert.strictEqual(page.elements.get('presetPick').value, 'career-hard');

	pickPreset(page, 'lab-ports');
	assert.strictEqual(scene.playMode(), 'lab');
	assert.strictEqual(scene.sourceMode(), 'ports');
	assert.strictEqual(page.context.OrbitScene.trade.speed, 2);
	assert.strictEqual(scene.activePreset(), 'lab-ports');

	pickPreset(page, 'money-heavy');
	assert.strictEqual(scene.playMode(), 'money');
	assert.strictEqual(scene.sourceMode(), 'planets', 'preset resets source to planets');
	assert.strictEqual(scene.experimentScales().gravity, 2);
	assert.strictEqual(scene.botLevel(), 'hard');
	assert.strictEqual(scene.activePreset(), 'money-heavy');

	/* the max-distance presets select their rule and the wrapped long map */
	pickPreset(page, 'maxdist-imp');
	assert.strictEqual(scene.playMode(), 'maxdist-imp');
	assert.strictEqual(scene.periodic(), true, 'max-distance preset wraps the strip');
	assert.strictEqual(scene.activePreset(), 'maxdist-imp');
	pickPreset(page, 'maxdist-emc');
	assert.strictEqual(scene.playMode(), 'maxdist-emc');
	assert.strictEqual(scene.periodic(), true, 'max-distance preset wraps the strip');
	assert.strictEqual(scene.activePreset(), 'maxdist-emc');
}
console.log('4. built-in presets, route -> *-fft transition & custom badge ok');

/* 5. Top-of-dropdown reset clears storage, strips URL query/hash, and reverts all state */
{
	const storage = { 'gravity.view': 'potential', 'gravity.texturedHud': '0' };
	const page = loadPage({
		search: '?mode=tour&seed=19&bot=off&view=field&viewToneBase=80&viewToneLaw=blend&viewToneSpanMag=500&viewToneParam=1.4&viewMagAnchor=400&viewZoneAnchor=3&zoneScale=2&farBorder=0&lite=1&other=kept',
		hash: '#notes',
		storage,
		random: () => 0.25
	});
	const scene = page.context.GravityScene;
	assert.strictEqual(page.elements.get('texturedHud').checked, false);
	assert.strictEqual(page.context.document.body.classList.contains('classicHud'), true);
	page.setValue('expGravity', 2);
	page.setValue('horizon', 20);
	page.toggle('showOrbits');
	page.click('foldBtn');
	page.elements.get('soundEngine').value = 'samples';
	page.fireElement(page.elements.get('soundEngine'), 'change');
	assert.ok(Object.keys(storage).length >= 4, 'settings written before reset');

	pickPreset(page, 'reset');
	assert.deepStrictEqual(storage, {}, 'reset clears every stored setting from localStorage');
	assert.strictEqual(page.elements.get('texturedHud').checked, true, 'reset restores textured HUD default');
	assert.strictEqual(page.context.document.body.classList.contains('classicHud'), false,
		'reset restores textured HUD styling');
	assert.strictEqual(scene.playMode(), 'lab', 'reset returns to factory lab mode');
	assert.strictEqual(scene.activePreset(), 'lab');
	assert.strictEqual(page.elements.get('presetPick').value, 'lab');
	assert.strictEqual(scene.periodic(), false);
	assert.strictEqual(scene.experimentScales().gravity, 1);
	assert.strictEqual(scene.viewMode(), 'space', 'reset restores space view');
	assert.strictEqual(scene.liteMode(), false, 'reset clears ?lite=1 session override too');
	assert.strictEqual(scene.sim.horizon, 60, 'reset restores 60 s horizon');
	assert.deepStrictEqual({ ...page.context.OrbitScene.layers() },
		{ orbits: true, moons: true, links: true, routes: true });
	assert.strictEqual(page.elements.get('cargoHud').classList.contains('folded'), false);
	assert.strictEqual(page.elements.get('soundEngine').value, 'voronoi');
	const resetUrl = new URL(page.context.location.href);
	assert.strictEqual(resetUrl.hash, '', 'reset clears URL hash');
	assert.strictEqual(resetUrl.searchParams.get('mode'), 'lab');
	assert.strictEqual(resetUrl.searchParams.get('universe'), '26');
	assert.strictEqual(resetUrl.searchParams.has('other'), false, 'reset strips extra query params');
	assert.strictEqual(resetUrl.searchParams.has('lite'), false, 'reset strips lite query param');
	assert.strictEqual(resetUrl.searchParams.has('view'), false, 'reset strips view query param');
	assert.strictEqual(resetUrl.searchParams.has('viewToneBase'), false, 'reset strips the retired tone base query param');
		assert.strictEqual(resetUrl.searchParams.has('viewToneLaw'), false, 'reset strips the retired tone law query param');
	assert.strictEqual(resetUrl.searchParams.has('viewToneSpanMag'), false, 'reset strips |a| span query param');
	assert.strictEqual(resetUrl.searchParams.has('viewToneSpanZone'), false, 'reset strips zone span query param');
	assert.strictEqual(resetUrl.searchParams.has('viewToneParam'), false, 'reset strips tone param query param');
	assert.strictEqual(resetUrl.searchParams.has('viewMagAnchor'), false, 'reset strips |a| anchor query param');
	assert.strictEqual(resetUrl.searchParams.has('viewZoneAnchor'), false, 'reset strips zone anchor query param');
	assert.strictEqual(resetUrl.searchParams.has('zoneScale'), false, 'reset strips the stale zone scale query param');
	assert.strictEqual(resetUrl.searchParams.has('farBorder'), false, 'reset strips far border query param');
		assert.strictEqual(page.elements.get('viewToneParam').value, '1000', 'reset restores tone base slider default');
	/* space view falls back to the zone span: default 20 sits at position 371 */
	assert.strictEqual(page.elements.get('viewToneSpan').value, '371', 'reset restores span slider default (zone S 20)');
	assert.strictEqual(page.elements.get('viewMagAnchor').value, '511', 'reset restores |a| anchor slider default');
	assert.strictEqual(page.elements.get('viewZoneAnchor').value, '226', 'reset restores zone anchor slider default');
	assert.strictEqual(page.elements.get('viewFarBorder').checked, true, 'reset restores far border default');
}
console.log('5. top-of-dropdown factory reset ok');

/* 6. Copy current button (#settingsCopyBtn) + no-clipboard fallback */
{
	const page = loadPage({ search: '?mode=lab&seed=42' });
	pickPreset(page, 'tour-fft');
	page.setValue('expForce', 1.4);
	page.click('settingsCopyBtn');
	const copied = new URL(page.clipboardText);
	assert.strictEqual(copied.searchParams.get('mode'), 'tour');
	assert.strictEqual(copied.searchParams.get('seed'), '42');
	assert.strictEqual(copied.searchParams.get('fft'), '1');
	assert.strictEqual(copied.searchParams.get('fs'), '1.4');
	assert.strictEqual(page.elements.get('presetLink').hidden, true);

	/* Without navigator.clipboard, #presetLink reveals the URL for manual copy */
	vm.runInContext('delete navigator.clipboard;', page.context);
	page.click('settingsCopyBtn');
	assert.strictEqual(page.elements.get('presetLink').hidden, false);
	assert.strictEqual(page.elements.get('presetLink').value, copied.toString());
}
console.log('6. copy current shareable URL & fallback ok');

/* Details queue toggle events after programmatic changes, including after reset. */
{
	const storage = {
		'gravity.statsOpen': '1',
		'gravity.soundOpen': '1',
		'gravity.bgOpen': '1'
	};
	const page = loadPage({ storage });
	const details = [
		['statsStrip', 'gravity.statsOpen'],
		['soundSettings', 'gravity.soundOpen'],
		['backgroundSettings', 'gravity.bgOpen']
	];
	const restored = { ...storage };
	const localStorage = page.context.localStorage;
	const setItem = localStorage.setItem;
	let writes = 0;
	localStorage.setItem = function (...args) {
		writes++;
		return setItem.apply(this, args);
	};
	for (const [id] of details) page.fireElement(page.elements.get(id), 'toggle');
	assert.deepStrictEqual(storage, restored, 'queued restore toggles preserve stored preferences');
	assert.strictEqual(writes, 0, 'queued restore toggles do not write storage');

	pickPreset(page, 'reset');
	writes = 0;
	for (const [id] of details) page.fireElement(page.elements.get(id), 'toggle');
	assert.deepStrictEqual(storage, {}, 'queued reset toggles do not recreate cleared keys');
	assert.strictEqual(writes, 0, 'queued reset toggles do not write storage');

	for (const [id, key] of details) {
		const el = page.elements.get(id);
		el.open = true;
		page.fireElement(el, 'toggle');
		assert.strictEqual(storage[key], '1', id + ' user open is saved');
		el.open = false;
		page.fireElement(el, 'toggle');
		assert.strictEqual(storage[key], '0', id + ' user close is saved');
	}
}
console.log('7. queued details toggles & user persistence ok');

/* 8. Rival characters: ?chars= pins a new run, shares, and resets */
{
	/* a cast override pins the rival slots of the run it starts */
	const page = loadPage({ search: '?seed=12&mode=career&chars=builder,emissary' });
	const scene = page.context.GravityScene;
	assert.strictEqual(scene.bot.rivals[0].career.character, 'builder', 'R1 pinned');
	assert.strictEqual(scene.bot.rivals[1].career.character, 'emissary', 'R2 pinned');
	assert.strictEqual(scene.bot.rivals[0].career.bribeProne, false, 'builder never bribes');
	assert.strictEqual(scene.bot.careerCast.join(','), 'builder,emissary',
		'the controller keeps the canonical override');
	const outParams = new URL(scene.shareUrl()).searchParams;
	assert.strictEqual(outParams.get('chars'), 'builder,emissary',
		'the override rides the share URL');

	/* a preset application clears the session override it does not supply */
	pickPreset(page, 'career');
	assert.strictEqual(scene.game.chars, null, 'preset clears the cast override');
	assert.strictEqual(new URL(scene.shareUrl()).searchParams.has('chars'), false);

	/* a malformed override rejects the whole link with a visible note */
	const bad = loadPage({ search: '?seed=12&mode=career&chars=builder,nope' });
	assert.strictEqual(bad.context.GravityScene.game.on, false,
		'a bad cast never starts a run');
	assert.notStrictEqual(bad.context.linkNote, '', 'the rejection is visible');

	/* reset clears it too, and an absent override means the seeded draw */
	const plain = loadPage({ search: '?seed=12&mode=career' });
	const drawn = plain.context.GravityScene.bot.rivals[0].career.character;
	assert.ok(['builder', 'emissary', 'rocketeer', 'racer'].includes(drawn),
		'no override draws a persona');
	pickPreset(plain, 'reset');
	assert.strictEqual(plain.context.GravityScene.game.chars, null, 'reset clears chars');
}
console.log('8. rival character cast override ok');
console.log('SETTINGS & PRESETS TEST OK');
