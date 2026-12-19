/*
 * 0.8.25 endless run persistence: compact seed + ship + per-planet delta saves,
 * sliding residency with stable ids, and a page-level save/reload round trip
 * that restores the ship, the regenerated world, the landing and the gravity
 * field. Runs in the node page stub (no browser binary in this sandbox).
 *
 * Run: node experiments/endless_save_test.js
 */
'use strict';

const assert = require('assert');
const vm = require('vm');
const { loadPage } = require('./dom_stub.js');
const EndlessWorld = require('../endless_world.js');
const EndlessSave = require('../endless_save.js');

let passed = 0;
function check(name, fn) {
	fn();
	passed++;
	console.log('ok - ' + name);
}
function get(env, expr) { return vm.runInContext(expr, env.context); }
function inPage(env, expr) { return get(env, '(function(){' + expr + '})()'); }
/* values that cross the vm boundary get the sandbox's prototypes */
function same(actual, expected, message) {
	assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)),
		JSON.parse(JSON.stringify(expected)), message);
}

/* --- 1. the per-planet delta store -------------------------------------- */

const sampleId = EndlessWorld.fastChunkPlanets(193847, 4, 2)[0].id;

check('planet ids map back to their absolute chunk', () => {
	assert.match(sampleId, /^\d+:-?\d+,-?\d+:\d+,\d+:\d+$/);
	assert.deepStrictEqual(EndlessWorld.planetChunk(sampleId), [4, 2]);
	assert.strictEqual(EndlessWorld.planetChunk('not-an-id'), null);
});

check('mutable deltas validate, round-trip sorted and clear', () => {
	EndlessWorld.clearDeltas();
	assert.throws(() => EndlessWorld.setPlanetDelta('bad', { stock: 1 }));
	assert.throws(() => EndlessWorld.setPlanetDelta(sampleId, { unknown: 1 }));
	assert.throws(() => EndlessWorld.setPlanetDelta(sampleId, { stock: Infinity }));
	EndlessWorld.setPlanetDelta(sampleId, { visited: true, stock: 3.5, owner: 'guild' });
	const second = EndlessWorld.fastChunkPlanets(193847, -1, 0)[0].id;
	EndlessWorld.setPlanetDelta(second, { price: 2.25 });
	const rows = EndlessWorld.captureDeltas();
	assert.strictEqual(rows.length, 2);
	assert.ok(rows[0][0] < rows[1][0], 'deterministic order');
	assert.deepStrictEqual(EndlessWorld.planetDelta(sampleId),
		{ visited: true, stock: 3.5, owner: 'guild' });
	assert.strictEqual(EndlessWorld.validDeltaRows(rows), true);
	assert.strictEqual(EndlessWorld.validDeltaRows([['bad', { stock: 1 }]]), false);
	assert.strictEqual(EndlessWorld.restoreDeltas(rows), true);
	assert.deepStrictEqual(EndlessWorld.captureDeltas(), rows);
	assert.strictEqual(EndlessWorld.restoreDeltas([[sampleId, { nope: 1 }]]), false);
	assert.strictEqual(EndlessWorld.captureDeltas().length, 2, 'a bad restore changes nothing');
	EndlessWorld.setPlanetDelta(sampleId, {});
	assert.strictEqual(EndlessWorld.planetDelta(sampleId), null, 'an empty delta is dropped');
	EndlessWorld.clearDeltas();
});

/* --- 2. the compact record codec ---------------------------------------- */

const sampleRecord = EndlessSave.create({
	seed: 193847, rule: 'career', rate: 0.125, universe: 64,
	center: [4, 2], ship: {
		x: 4608.25, y: 2500.5, vx: 3, vy: -4, status: 0, speed: 0,
		flightTime: 1.5, flightLength: 90, liveSteps: 180, condition: 0.8, flying: false
	},
	home: sampleId, landed: sampleId, fuel: 21,
	knobs: { far: 1.5, fad: 1, fgw: 3, faa: false, fim: 1.2, ftc: 2, fwear: true },
	deltas: [[sampleId, { visited: true, stock: 3.5 }]],
	clock: { steps: 420, tradeT: 12.5 }
});

check('a compact endless record encodes and decodes', () => {
	assert.ok(sampleRecord, 'the sample record is valid');
	assert.strictEqual(sampleRecord.kind, 'endless-run');
	assert.deepStrictEqual(sampleRecord.center, [4, 2]);
	assert.strictEqual(EndlessSave.valid(sampleRecord), true);
	const encoded = EndlessSave.encode(sampleRecord);
	assert.ok(encoded.length < 700, 'the encoded save is short: ' + encoded.length);
	assert.deepStrictEqual(EndlessSave.decode(encoded), sampleRecord);
	assert.deepStrictEqual(EndlessSave.decode(EndlessSave.PREFIX + encoded), sampleRecord);
	assert.strictEqual(EndlessSave.decode('gravity-endless:not-a-save'), null);
});

check('the codec refuses inconsistent or unbounded records', () => {
	const badCenter = Object.assign({}, sampleRecord, { center: [9, 9] });
	assert.strictEqual(EndlessSave.valid(badCenter), false, 'center is derived from the ship');
	const badShip = Object.assign({}, sampleRecord,
		{ ship: Object.assign({}, sampleRecord.ship, { x: NaN }) });
	assert.strictEqual(EndlessSave.valid(badShip), false);
	const badDelta = Object.assign({}, sampleRecord,
		{ deltas: [['bad-id', { stock: 1 }]] });
	assert.strictEqual(EndlessSave.valid(badDelta), false);
	const snapshot = Object.assign({}, sampleRecord, { planets: new Array(1000).fill(1) });
	assert.strictEqual(EndlessSave.valid(snapshot), false, 'no world snapshot');
	assert.strictEqual(EndlessSave.encode(badCenter), null);
});

/* --- 3. the page round trip --------------------------------------------- */

const live = loadPage({ search: '?mode=freefly&seed=193847&endless=1' });
live.runFrames(2, 16);

check('the page loads the save module in an endless practice', () => {
	assert.strictEqual(get(live, 'endlessMode'), true);
	assert.strictEqual(get(live, 'game.freeFly'), true);
	assert.strictEqual(get(live, 'cargoSim.endless'), true);
	assert.strictEqual(get(live, 'typeof EndlessSave'), 'object');
	assert.strictEqual(get(live, 'typeof endlessRunRecord'), 'function');
	assert.ok(get(live, 'endlessPlanetIds.length') > 20);
});

/* a delta for a planet outside the active window: it must survive a slide and
 * a reload without that chunk ever being loaded into the roster */
const farId = inPage(live, `
	return EndlessWorld.fastChunkPlanets(tradeSim.seed, endlessCenterChunkX + 7,
		endlessCenterChunkY + 3)[0].id;`);
const farDelta = { stock: 7.5, price: 2.25, owner: 'guild' };
inPage(live, `
	EndlessWorld.setPlanetDelta(${JSON.stringify(farId)}, ${JSON.stringify(farDelta)});
	const home = game.career.hq;
	cargoSim.visited[home] = 1;
	cargoSim.visitedCount++;
	return home;`);

check('a slide keeps the home visit and the far-chunk delta', () => {
	const homeId = get(live, 'endlessPlanetIds[game.career.hq]');
	inPage(live, `
		cargoSim.cargo.x += 3 * EndlessWorld.CHUNK_SIZE;
		cargoSim.cargo.y += 2 * EndlessWorld.CHUNK_SIZE;
		cargoSim.cargo.vx = 0; cargoSim.cargo.vy = 0;
		slideEndlessWorldIfMoved();
		return null;`);
	assert.notStrictEqual(get(live, 'endlessCenterChunkX'), 1, 'the window followed the ship');
	assert.strictEqual(get(live, 'endlessPlanetIds[game.career.hq]'), homeId);
	same(get(live, `EndlessWorld.planetDelta(${JSON.stringify(farId)})`),
		farDelta, 'the unloaded chunk keeps its economy delta');
	/* leave the window and come back: the delta store is the source of truth
	 * for mutable per-planet state, not the transient roster index */
	inPage(live, `
		cargoSim.cargo.x -= 3 * EndlessWorld.CHUNK_SIZE;
		cargoSim.cargo.y -= 2 * EndlessWorld.CHUNK_SIZE;
		slideEndlessWorldIfMoved();
		cargoSim.cargo.x += 3 * EndlessWorld.CHUNK_SIZE;
		cargoSim.cargo.y += 2 * EndlessWorld.CHUNK_SIZE;
		slideEndlessWorldIfMoved();
		return null;`);
	assert.strictEqual(get(live, 'cargoSim.visited[game.career.hq]'), 1,
		'a visit survives an unload/reload');
});

check('a landing on a distant chunk is part of the save', () => {
	inPage(live, `
		let best = -1, bd = Infinity;
		for (let i = 0; i < tradeSim.planetCount; i++) {
			const dx = tradeSim.planetX[i] - cargoSim.cargo.x;
			const dy = tradeSim.planetY[i] - cargoSim.cargo.y;
			const d = dx * dx + dy * dy;
			if (d < bd) { bd = d; best = i; }
		}
		cargoSim.cargo.x = tradeSim.planetX[best];
		cargoSim.cargo.y = tradeSim.planetY[best];
		cargoSim.cargo.vx = 0; cargoSim.cargo.vy = 0;
		cargoSim.relocate(best);
		cargoSim.visited[best] = 1;
		game.career.at = best;
		game.career.flying = false;
		game.clockSteps = 1234;
		tradeSim.t = 45.5;
		return null;`);
	assert.strictEqual(get(live, 'cargoSim.status'), 0);
	assert.ok(get(live, 'game.career.at') >= 0);
});

const record = get(live, 'endlessRunRecord()');
const before = get(live, `({
	center: [endlessCenterChunkX, endlessCenterChunkY],
	ids: endlessPlanetIds.slice(),
	xs: Array.from(tradeSim.planetX.slice(0, tradeSim.planetCount)),
	ys: Array.from(tradeSim.planetY.slice(0, tradeSim.planetCount)),
	ship: JSON.stringify(cargoSim.cargo),
	status: cargoSim.status,
	at: game.career.at,
	hq: game.career.hq,
	atId: endlessPlanetIds[game.career.at],
	hqId: endlessPlanetIds[game.career.hq],
	landedId: endlessPlanetIds[cargoSim.landedBody],
	visited: Array.from(cargoSim.visited.slice(0, tradeSim.planetCount)),
	deltas: EndlessWorld.captureDeltas(),
	clock: game.clockSteps,
	tradeT: tradeSim.t,
	field: (function () {
		const out = { ax: 0, ay: 0 };
		const points = [[cargoSim.cargo.x + 123, cargoSim.cargo.y - 77],
			[cargoSim.cargo.x - 2048, cargoSim.cargo.y + 1024],
			[0, 0]];
		return points.map(p => { cargoSim.fieldAtEndless(p[0], p[1], out); return [out.ax, out.ay]; });
	})()
})`);

check('the record carries no world snapshot', () => {
	assert.ok(record, 'a record was captured');
	assert.strictEqual(record.kind, 'endless-run');
	assert.strictEqual(record.endless, true);
	assert.strictEqual(record.seed, 193847);
	assert.strictEqual(EndlessSave.valid(record), true);
	assert.ok(JSON.stringify(record).length < 4096,
		'compact: ' + JSON.stringify(record).length + ' bytes');
	assert.strictEqual(record.state, undefined, 'no bounded run state');
	assert.strictEqual(record.planets, undefined, 'no planet array');
	assert.strictEqual(record.gravity, undefined, 'no force grid');
	same(record.center, before.center);
	same(record.center,
		[Math.floor(JSON.parse(before.ship).x / EndlessWorld.CHUNK_SIZE),
			Math.floor(JSON.parse(before.ship).y / EndlessWorld.CHUNK_SIZE)]);
	assert.ok(record.deltas.some(row => row[0] === farId && row[1].stock === 7.5),
		'the far-chunk economy delta is saved');
	same(record.deltas, before.deltas);
});

check('the save button records a compact endless run', () => {
	const saved = get(live, 'saveRunState()');
	same(saved, record);
	const registry = get(live, 'savedMapList()');
	same(registry[registry.length - 1], record);
	const text = get(live, 'GravityMaps.fileText([' + JSON.stringify(record) + '])');
	assert.match(text, /endless-run/);
	assert.doesNotMatch(text, /planetX/);
	assert.strictEqual(get(live, 'EndlessSave.valid(endlessRunRecord())'), true,
		'a second capture is still valid');
});

let copied = '';
check('copy full save produces a decodable endless link', () => {
	live.click('careerSaveCopy');
	copied = live.clipboardText;
	assert.ok(copied && (copied.includes('esave=') || copied.startsWith(EndlessSave.PREFIX)),
		'the clipboard carries an endless save: ' + String(copied).slice(0, 40));
	const hash = copied.includes('#') ? copied.slice(copied.indexOf('#') + 1) : '';
	const encoded = hash ? new URLSearchParams(hash).get('esave')
		: copied.slice(EndlessSave.PREFIX.length);
	same(EndlessSave.decode(encoded), record);
});

function assertRestored(env, label) {
	assert.strictEqual(get(env, 'endlessMode'), true, label + ': topology');
	assert.strictEqual(get(env, 'game.freeFly'), true, label + ': practice profile');
	assert.strictEqual(get(env, 'cargoSim.endless'), true, label + ': live sim topology');
	assert.strictEqual(get(env, 'game.seed'), 193847, label + ': seed');
	assert.strictEqual(get(env, 'game.on'), true, label + ': run is live');
	same(get(env, '[endlessCenterChunkX, endlessCenterChunkY]'),
		before.center, label + ': chunk center');
	same(get(env, 'endlessPlanetIds.slice()'), before.ids,
		label + ': regenerated chunk roster');
	same(get(env, 'Array.from(tradeSim.planetX.slice(0, tradeSim.planetCount))'),
		before.xs, label + ': absolute planet positions');
	same(get(env, 'Array.from(tradeSim.planetY.slice(0, tradeSim.planetCount))'),
		before.ys, label + ': absolute planet positions');
	assert.strictEqual(get(env, 'JSON.stringify(cargoSim.cargo)'), before.ship,
		label + ': absolute ship state');
	assert.strictEqual(get(env, 'cargoSim.status'), before.status, label + ': flight status');
	assert.strictEqual(get(env, 'endlessPlanetIds[game.career.at]'), before.atId,
		label + ': landing by stable id');
	assert.strictEqual(get(env, 'endlessPlanetIds[cargoSim.landedBody]'), before.landedId,
		label + ': sim landing by stable id');
	assert.strictEqual(get(env, 'endlessPlanetIds[game.career.hq]'), before.hqId,
		label + ': home by stable id');
	same(get(env, 'Array.from(cargoSim.visited.slice(0, tradeSim.planetCount))'),
		before.visited, label + ': mutable visits');
	same(get(env, `EndlessWorld.planetDelta(${JSON.stringify(farId)})`),
		farDelta, label + ': unloaded planet economy delta');
	same(get(env, 'EndlessWorld.captureDeltas()'), before.deltas,
		label + ': every mutable delta');
	assert.strictEqual(get(env, 'game.clockSteps'), before.clock, label + ': clock');
	assert.strictEqual(get(env, 'tradeSim.t'), before.tradeT, label + ': orbit clock');
	const field = inPage(env, `
		const out = { ax: 0, ay: 0 };
		const points = [[cargoSim.cargo.x + 123, cargoSim.cargo.y - 77],
			[cargoSim.cargo.x - 2048, cargoSim.cargo.y + 1024], [0, 0]];
		return points.map(p => { cargoSim.fieldAtEndless(p[0], p[1], out); return [out.ax, out.ay]; });`);
	same(field, before.field, label + ': gravity field');
	env.runFrames(2, 16);
	same(get(env, '[endlessCenterChunkX, endlessCenterChunkY]'),
		before.center, label + ': the restored window is stable');
	assert.strictEqual(get(env, 'endlessPlanetIds[cargoSim.landedBody]'), before.landedId,
		label + ': landing survives frames');
}

check('a fresh page restores the run from a saved record', () => {
	const env = loadPage({ search: '?mode=lab&seed=1' });
	env.runFrames(1, 16);
	assert.strictEqual(get(env, 'endlessMode'), false, 'the target page starts bounded');
	assert.strictEqual(get(env, 'startEndlessRunRecord(' + JSON.stringify(record) + ')'), true);
	assertRestored(env, 'record');
	assert.match(env.elements.get('mapNote').textContent, /loaded endless/);
});

check('paste-into-open-replay restores the compact text save', () => {
	const env = loadPage({ search: '?mode=lab&seed=1' });
	env.runFrames(1, 16);
	const encoded = EndlessSave.encode(record);
	env.elements.get('replayInput').value = EndlessSave.PREFIX + encoded;
	env.click('replayLoad');
	assert.strictEqual(env.elements.get('replayLoadNote').textContent, 'replay opened');
	assertRestored(env, 'text');
});

check('an esave link restores the run at boot', () => {
	const encoded = EndlessSave.encode(record);
	const hash = '#game=1&seed=193847&endless=1&esave=' + encoded;
	const env = loadPage({ search: '?mode=lab&seed=1', hash: hash });
	assertRestored(env, 'link');
});

check('the saved-map run picker restores an endless record', () => {
	const env = loadPage({ search: '?mode=freefly&seed=193847&endless=1' });
	env.runFrames(2, 16);
	/* the downloaded saved_maps.js is a page-local classic script in the stub */
	const index = get(env, 'savedMapList().push(' + JSON.stringify(record) + ') - 1');
	assert.ok(index >= 0, 'the endless run is in the page registry');
	env.elements.get('mapPick').value = String(index);
	assert.strictEqual(get(env, 'loadSavedMap("run")'), true);
	assertRestored(env, 'picker');
});

check('a compact input replay refuses an endless run', () => {
	get(live, 'copyCareerActions()');
	assert.match(live.elements.get('careerMsg').textContent, /copy full save/);
	assert.strictEqual(get(live, 'validCareerActions(careerActionsPayload())'), false);
	assert.strictEqual(get(live, 'endlessMode'), true);
});

check('an invalid endless record is refused without changing the run', () => {
	const env = loadPage({ search: '?mode=freefly&seed=193847&endless=1' });
	env.runFrames(2, 16);
	const shipBefore = get(env, 'JSON.stringify(cargoSim.cargo)');
	const bad = Object.assign({}, record, { ship: Object.assign({}, record.ship, { x: NaN }) });
	assert.strictEqual(get(env, 'startEndlessRunRecord(' + JSON.stringify(bad) + ')'), false);
	assert.strictEqual(get(env, 'JSON.stringify(cargoSim.cargo)'), shipBefore);
	assert.match(env.elements.get('mapNote').textContent, /invalid endless run save/);
});

check('fcap (remove 320 px/s ceiling) round-trips in endless saves', () => {
	const env = loadPage({ search: '?mode=freefly&seed=193847&endless=1&fcap=1' });
	env.runFrames(2, 16);
	assert.strictEqual(get(env, 'cargoSim.removeSpeedCeiling'), true);
	const saved = get(env, 'endlessRunRecord()');
	assert.strictEqual(saved.knobs.fcap, true);
	assert.strictEqual(EndlessSave.valid(Object.assign({}, saved,
		{ knobs: Object.assign({}, saved.knobs, { fcap: '1' }) })), false);
	const fresh = loadPage({ search: '?mode=freefly&seed=193847&endless=1' });
	fresh.runFrames(2, 16);
	assert.strictEqual(get(fresh, 'cargoSim.removeSpeedCeiling'), false);
	assert.strictEqual(get(fresh, 'startEndlessRunRecord(' + JSON.stringify(saved) + ')'), true);
	assert.strictEqual(get(fresh, 'cargoSim.removeSpeedCeiling'), true);
});

check('practice fog reveals and renderer masks survive an endless save restore', () => {
	const source = loadPage({ search: '?mode=freefly&seed=193847&endless=1&ffog=object' });
	source.runFrames(2, 16);
	const expected = get(source, `(() => {
		practiceFogKnown.fill(0);
		for (let i = 0; i < planetCount; i++) practiceFogKnown[i] = i % 3 === 0 ? 1 : 0;
		fogRevision++;
		syncFogView(true);
		return { ids: endlessPlanetIds.slice(), known: Array.from(practiceFogKnown),
			record: endlessRunRecord() };
	})()`);
	assert.ok(expected.record.deltas.some(row => row[1].practiceRevealed === true),
		'the compact record contains the practice reveal deltas');
	const restored = loadPage({ search: '?mode=freefly&seed=193847&endless=1&ffog=object' });
	restored.runFrames(1, 16);
	assert.strictEqual(get(restored, 'startEndlessRunRecord(' + JSON.stringify(expected.record) + ')'), true);
	const actual = get(restored, `({
		ids: endlessPlanetIds.slice(), known: Array.from(practiceFogKnown),
		pred: Array.from(fogPredMask),
		scene: Array.from({ length: planetCount }, (_, i) => OrbitScene.planetInPlay(i))
	})`);
	let checked = 0;
	for (let old = 0; old < expected.ids.length; old++) {
		const i = actual.ids.indexOf(expected.ids[old]);
		if (i < 0) continue;
		const wanted = expected.known[old] ? 1 : 0;
		assert.strictEqual(actual.known[i], wanted, 'restored reveal for ' + expected.ids[old]);
		assert.strictEqual(actual.pred[i], wanted, 'restored prediction mask for ' + expected.ids[old]);
		assert.strictEqual(actual.scene[i], wanted === 1, 'restored renderer mask for ' + expected.ids[old]);
		checked++;
	}
	assert.ok(checked > 20, 'the restored window has planets to compare');
});

check('an endless restore suspends the old fog flight before stamping the saved ship', () => {
	const flying = EndlessSave.create(Object.assign({}, record, {
		ship: Object.assign({}, record.ship, {
			x: 10000, y: 10000, status: 1, flying: true, liveSteps: 5000
		}),
		landed: null
	}));
	assert.ok(flying, 'the flying restore fixture is valid');
	const env = loadPage({ search: '?mode=freefly&seed=193847&endless=1&ffog=object' });
	env.runFrames(1, 16);
	get(env, `(() => {
		fogMaskReset(); fogMaskFrame = 1; fogClearedCount = 1;
		fogDiscMoving[0] = 0; fogDiscSteps[0] = 1;
		fogDiscCleared[0] = 100; fogDiscCleared[1] = 100; fogDiscCleared[2] = 40;
		fogMaskStampCurrent();
		window.__fogSuspendCalls = 0;
		const suspend = fogMaskSuspend;
		fogMaskSuspend = function () { window.__fogSuspendCalls++; return suspend(); };
	})()`);
	assert.strictEqual(get(env, 'startEndlessRunRecord(' + JSON.stringify(flying) + ')'), true);
	const result = get(env, `(() => {
		practiceFogSat = false;
		fogMaskFrame++;
		collectPracticeFogDiscs(null);
		fogMaskStampCurrent();
		return { calls: window.__fogSuspendCalls, count: fogClearedCount,
			moving: fogDiscMoving[0], steps: fogDiscSteps[0],
			middle: fogMaskChunks.has('25,25'), end: fogMaskChunks.has('50,50') };
	})()`);
	assert.ok(result.calls > 0, 'restore explicitly breaks the old moving sample');
	assert.strictEqual(result.count, 1, 'the fixture stamps only the saved ship');
	assert.strictEqual(result.moving, 0, 'the restored flying ship is a moving source');
	assert.strictEqual(result.steps, 5000, 'the saved flight counter is restored');
	assert.strictEqual(result.middle, false, 'restore does not paint a corridor from the old position');
	assert.strictEqual(result.end, true, 'the saved absolute position is stamped');
});

console.log('ENDLESS SAVE OK · ' + passed + ' checks');
