/*
 * 0.8.25 sliding endless residency: the loaded 7x7 chunk roster follows the
 * live ship across chunk seams, stable planet ids remap index identities, and
 * the home chunk stays pinned. Runs in the node page stub (no browser).
 *
 * Run: node experiments/endless_slide_test.js
 */
'use strict';

const assert = require('assert');
const vm = require('vm');
const { loadPage } = require('./dom_stub.js');
const GravityGame = require('../gravity_game.js');

let passed = 0;
function check(name, fn) { fn(); passed++; console.log('ok - ' + name); }
function get(env, expr) { return vm.runInContext(expr, env.context); }

const page = loadPage({ search: '?mode=freefly&seed=193847&endless=1' });
page.runFrames(2, 16);

check('the id-keyed commercial helper preserves bounded p plus one seeds', () => {
	GravityGame.setRandomCommercial(true);
	for (let p = 0; p < 192; p++) {
		const bounded = GravityGame.commercialPadRecord(193847, p);
		const keyed = GravityGame.commercialPadRecordKey(193847, p + 1);
		assert.strictEqual(keyed.commTier, bounded.commTier);
		assert.strictEqual(keyed.chargeKwh, bounded.chargeKwh);
	}
	GravityGame.setRandomCommercial(false);
});

check('endless practice starts with a roster centered on the ship', () => {
	assert.strictEqual(get(page, 'endlessMode'), true);
	assert.strictEqual(get(page, 'cargoSim.endless'), true);
	const n = get(page, 'endlessPlanetIds.length');
	assert.ok(n > 20 && n <= 192, 'a 7x7 chunk roster is loaded: ' + n);
	const cx = get(page, 'endlessCenterChunkX');
	const cy = get(page, 'endlessCenterChunkY');
	const shipCx = get(page, 'Math.floor(cargoSim.cargo.x / EndlessWorld.CHUNK_SIZE)');
	const shipCy = get(page, 'Math.floor(cargoSim.cargo.y / EndlessWorld.CHUNK_SIZE)');
	assert.strictEqual(cx, shipCx, 'center chunk follows ship x');
	assert.strictEqual(cy, shipCy, 'center chunk follows ship y');
});

check('the retrograde camera edge stays resident at minimum zoom', () => {
	const ids = get(page, 'endlessPlanetIds');
	const behindChunk = get(page, 'EndlessWorld.fastChunkPlanets(tradeSim.seed, endlessCenterChunkX - 3, endlessCenterChunkY)');
	assert.ok(behindChunk.length > 0, 'the trailing third chunk has planets');
	for (let i = 0; i < behindChunk.length; i++) {
		assert.ok(ids.includes(behindChunk[i].id), 'trailing planet remains in the live roster: ' + behindChunk[i].id);
	}
	const camera = get(page, 'OrbitScene');
	camera.setCameraZoom(0.5);
	assert.strictEqual(camera.view.zoom, 0.5, 'minimum zoom exposes the largest view the roster must cover');
});

check('a seam crossing slides the roster and keeps the home planet', () => {
	const beforeCx = get(page, 'endlessCenterChunkX');
	const beforeCy = get(page, 'endlessCenterChunkY');
	const beforeIds = get(page, 'endlessPlanetIds.slice()');
	const hqId = get(page, 'endlessPlanetIds[game.career.hq]');
	assert.ok(typeof hqId === 'string' && hqId.length > 0, 'home has a stable id');

	// Move the ship 3 chunks east and 2 south, then trigger the slide.
	get(page, `(function () {
		const step = EndlessWorld.CHUNK_SIZE;
		cargoSim.cargo.x += 3 * step;
		cargoSim.cargo.y += 2 * step;
		slideEndlessWorldIfMoved();
	})()`);

	const afterCx = get(page, 'endlessCenterChunkX');
	const afterCy = get(page, 'endlessCenterChunkY');
	assert.strictEqual(afterCx, beforeCx + 3);
	assert.strictEqual(afterCy, beforeCy + 2);
	const afterIds = get(page, 'endlessPlanetIds.slice()');
	assert.strictEqual(afterIds.length, beforeIds.length > 0 ? afterIds.length : 0);
	assert.ok(afterIds.length > 20);

	// The roster actually changed (it is centered elsewhere).
	let same = afterIds.length === beforeIds.length;
	for (let i = 0; same && i < afterIds.length; i++) same = afterIds[i] === beforeIds[i];
	assert.ok(!same, 'roster ids change after a slide');

	// The home planet is still present (pinned) and career.hq points at it.
	const hqIndex = get(page, 'game.career.hq');
	assert.ok(hqIndex >= 0, 'hq index is valid');
	const hqIdAfter = get(page, 'endlessPlanetIds[game.career.hq]');
	assert.strictEqual(hqIdAfter, hqId, 'hq stable id preserved');
});

check('a planet near the new ship position is in the roster', () => {
	const near = get(page, `(function () {
		const x = cargoSim.cargo.x, y = cargoSim.cargo.y;
		for (let i = 0; i < tradeSim.planetCount; i++) {
			const dx = tradeSim.planetX[i] - x;
			const dy = tradeSim.planetY[i] - y;
			if (dx * dx + dy * dy < 2000 * 2000) return i;
		}
		return -1;
	})()`);
	assert.ok(near >= 0, 'a local planet exists near the slid ship');
});

check('live advance still equals the endless field after a slide', () => {
	const err = get(page, `(function () {
		const x = cargoSim.cargo.x + 200, y = cargoSim.cargo.y - 150;
		const out = { ax: 0, ay: 0 };
		cargoSim.fieldAtEndless(x, y, out);
		const st = { x: x, y: y, vx: 0, vy: 0 };
		cargoSim.advance(st, 1 / 120);
		return Math.hypot(st.vx * 120 - out.ax, st.vy * 120 - out.ay);
	})()`);
	assert.ok(err < 1e-9, 'post-slide live advance exact at refresh: ' + err);
});

check('sliding back to the original chunk restores the original center and home', () => {
	const homeId = get(page, `(function(){ return game.career.hq >= 0 ? endlessPlanetIds[game.career.hq] : null; })()`);
	const originCx = get(page, 'Math.floor((cargoSim.cargo.x - 3 * EndlessWorld.CHUNK_SIZE) / EndlessWorld.CHUNK_SIZE)');
	const originCy = get(page, 'Math.floor((cargoSim.cargo.y - 2 * EndlessWorld.CHUNK_SIZE) / EndlessWorld.CHUNK_SIZE)');
	get(page, `(function () {
		const step = EndlessWorld.CHUNK_SIZE;
		cargoSim.cargo.x -= 3 * step;
		cargoSim.cargo.y -= 2 * step;
		slideEndlessWorldIfMoved();
	})()`);
	assert.strictEqual(get(page, 'endlessCenterChunkX'), originCx);
	assert.strictEqual(get(page, 'endlessCenterChunkY'), originCy);
	const homeIdAfter = get(page, `(function(){ return game.career.hq >= 0 ? endlessPlanetIds[game.career.hq] : null; })()`);
	assert.strictEqual(homeIdAfter, homeId, 'home stable id survives a round trip');
});

check('a seam keeps a planet\'s wild and gas facts with the planet', () => {
	/* the market's empty/gas arrays are index-keyed while the window is keyed by
	 * stable id: a crossing must re-derive them, not let a flag wander to the
	 * neighbour that took the slot */
	const facts = () => get(page, `(function () {
		const out = {};
		for (let i = 0; i < endlessPlanetIds.length; i++) {
			out[endlessPlanetIds[i]] = game.market.empty[i] + '/' + game.market.gas[i];
		}
		return out;
	})()`);
	let prev = facts();
	for (let s = 0; s < 12; s++) {
		get(page, `cargoSim.cargo.x += EndlessWorld.CHUNK_SIZE;`);
		page.runFrames(1, 16);
		const cur = facts();
		for (const id of Object.keys(cur)) {
			if (id in prev && prev[id] !== cur[id]) assert.fail('planet ' + id + ' changed facts ' + prev[id] + ' -> ' + cur[id]);
		}
		assert.strictEqual(get(page, 'game.market.empty[game.career.hq]'), 0, 'the home is never wild');
		prev = cur;
	}
});

check('a seam crossing does not re-cut the canvases', () => {
	/* `syncTopology`/`resizeOverlay` clear the map canvas: called on every seam
	 * they blanked one frame of the flight (a blink whose cadence followed the
	 * motion). The window load only owes the still paint and the field raster. */
	let resizes = 0;
	let paints = 0;
	get(page, `(function () {
		window.__seamProbe = { resizes: 0, topology: 0 };
		const overlay = resizeOverlay;
		resizeOverlay = function () { window.__seamProbe.resizes++; return overlay.apply(this, arguments); };
		const topology = OrbitScene.syncTopology;
		OrbitScene.syncTopology = function () { window.__seamProbe.topology++; return topology.apply(this, arguments); };
	})()`);
	get(page, `cargoSim.cargo.x += EndlessWorld.CHUNK_SIZE;`);
	page.runFrames(1, 16);
	resizes = get(page, 'window.__seamProbe.resizes');
	paints = get(page, 'window.__seamProbe.topology');
	assert.strictEqual(get(page, 'endlessCenterChunkX'), get(page, 'Math.floor(cargoSim.cargo.x / EndlessWorld.CHUNK_SIZE)'),
		'the seam really crossed');
	assert.strictEqual(resizes, 0, 'no overlay resize on a seam');
	assert.strictEqual(paints, 0, 'no backdrop re-cut on a seam');
});

check('every roster planet, gas discs included, is drawn after a seam', () => {
	/* `world.planetCount` is what the drawn layer gates on: left at the
	 * generated world's CLASSIC_PLANETS, a window of 120 worlds painted 48 —
	 * the rest drew their well and mass sign but no disc, no orbit and no
	 * gas, so a gas giant lost its sky. The trade limit and the HUD count
	 * read the same field and must follow the roster. */
	const drawn = () => get(page, `(function () {
		let gas = 0, gasDrawn = 0, drawn = 0;
		for (let i = 0; i < endlessPlanetIds.length; i++) {
			const inPlay = OrbitScene.planetInPlay(i);
			if (inPlay) drawn++;
			if (game.market.gas[i] === 1) {
				gas++;
				if (inPlay) gasDrawn++;
			}
		}
		return { n: endlessPlanetIds.length, drawn: drawn, gas: gas, gasDrawn: gasDrawn,
			world: tradeSim.world.planetCount, limit: tradeSim.tradePlanetLimit };
	})()`);
	for (let s = 0; s < 4; s++) {
		const d = drawn();
		assert.strictEqual(d.world, d.n, 'world.planetCount follows the roster: ' + d.world + '/' + d.n);
		assert.strictEqual(d.drawn, d.n, 'every roster planet is in play for the drawn layer');
		assert.strictEqual(d.gasDrawn, d.gas, 'every gas world draws its atmosphere disc');
		assert.ok(d.limit >= d.n, 'trade may reach every roster planet: ' + d.limit + '/' + d.n);
		get(page, `cargoSim.cargo.x += EndlessWorld.CHUNK_SIZE;`);
		page.runFrames(1, 16);
	}
});

check('the shop charge sync survives a pad that no longer carries a battery', () => {
	/* the reported crash: a live span outlived its pad and read a null battery */
	get(page, `(function () {
		careerFollow = false;
		refreshCareerPanel();
		setPadChargeUi(null, null, null);
		setPadChargeUi(document.getElementById('careerShopCharge'), null, { chargeKwh: 0, battery: null });
		setPadChargeUi(document.getElementById('careerShopCharge'), null, GravityGame.padAt(game.career, careerPickPlanet()));
	})()`);
	/* and the frame loop keeps syncing it across a window that moves the pick */
	for (let s = 0; s < 6; s++) {
		get(page, `cargoSim.cargo.x += EndlessWorld.CHUNK_SIZE;`);
		page.runFrames(1, 16);
	}
});


check('a seam discards the old path and slot-keyed prediction', () => {
	get(page, `(function () {
		cargoSim.predCount = 2;
		cargoSim.predLogCount = 1;
		cargoSim.predLogPlanet[0] = 0;
		cargoSim.predVisit[0] = 1;
		cargoSim.cargo.x += EndlessWorld.CHUNK_SIZE;
		slideEndlessWorldIfMoved();
	})()`);
	assert.strictEqual(get(page, 'cargoSim.predCount'), 0);
	assert.strictEqual(get(page, 'cargoSim.predLogCount'), 0);
	assert.strictEqual(get(page, 'cargoSim.predVisit[0]'), 0);
});


check('type, light, career universe and market scale stay defined across a slide', () => {
	const before = get(page, `(function () {
		const center = EndlessWorld.fastChunkPlanets(tradeSim.seed, endlessCenterChunkX, endlessCenterChunkY);
		const at = center.length ? endlessPlanetIds.indexOf(center[0].id) : -1;
		if (at < 0) throw new Error('no center planet for stable-fact check');
		const id = endlessPlanetIds[at];
		game.market.lastVisitStep[at] = 731;
		game.market.visitPay[at] = 12.5;
		return { id: id, last: 731, pay: 12.5, light: tradeSim.world.planetLight[at], careerLight: game.career.light[at],
			period: game.galaxy.period[at], phase: game.galaxy.phase[at], tier: game.galaxy.commercialPads[at].commTier };
	})()`);
	get(page, 'cargoSim.cargo.x += EndlessWorld.CHUNK_SIZE;');
	page.runFrames(1, 16);
	const after = get(page, `(function () {
		const at = endlessPlanetIds.indexOf(${JSON.stringify(before.id)});
		if (at < 0) throw new Error('tracked inner planet left roster unexpectedly');
		return { at: at, id: endlessPlanetIds[at], type: tradeSim.world.planetType[at], light: tradeSim.world.planetLight[at],
			careerLight: game.career.light[at], last: game.market.lastVisitStep[at], pay: game.market.visitPay[at],
			period: game.galaxy.period[at], phase: game.galaxy.phase[at], tier: game.galaxy.commercialPads[at].commTier,
			careerCount: game.career.planetCount, marketCount: game.market.planetCount,
			k: game.market.k, n: endlessPlanetIds.length,
			lightExpected: (0.25 + 0.75 * tradeSim.world.planetLight[at]) *
				(0.5 + 0.5 * Math.max(0, Math.min(1, Math.sqrt(tradeSim.world.lum) / 1.5)))};
	})()`);
	assert.ok(Array.from({ length: after.n }, (_, i) => get(page, `tradeSim.world.planetType[${i}]`)).every(Number.isInteger));
	assert.strictEqual(after.id, before.id);
	assert.strictEqual(after.last, before.last);
	assert.strictEqual(after.pay, before.pay);
	assert.strictEqual(after.light, before.light);
	assert.strictEqual(after.careerLight, after.lightExpected);
	assert.strictEqual(after.period, before.period);
	assert.strictEqual(after.phase, before.phase);
	assert.strictEqual(after.tier, before.tier);
	assert.strictEqual(after.careerCount, after.n);
	assert.strictEqual(after.marketCount, after.n);
	assert.strictEqual(after.k, get(page, 'GravityGame.MONEY.k') * (26 / after.n));
	assert.strictEqual(get(page, 'cargoSim.visitedCount'), get(page, 'cargoSim.visited.reduce((n, v) => n + v, 0)'));
});

check('new market slots start with reset clocks and discarded debris is rebuilt safely', () => {
	const defaults = get(page, '({ step: -GravityGame.initSteps(), corruption: OrbitEcon.CORRUPTION_TRADITION, bribe: GravityGame.BRIBE_OPEN })');
	const old = get(page, 'endlessPlanetIds.slice()');
	get(page, `(function () {
		game.market.lastVisitStep.fill(999);
		game.market.visitPay.fill(44);
		game.market.debris = { marker: true };
		game.market.debrisStep = 42;
		cargoSim.cargo.x += 4 * EndlessWorld.CHUNK_SIZE;
		slideEndlessWorldIfMoved();
	})()`);
	assert.strictEqual(get(page, 'game.market.debris'), null);
	assert.strictEqual(get(page, 'game.market.debrisStep'), -1);
	const hasNew = get(page, `(function () {
		for (let i = 0; i < endlessPlanetIds.length; i++) if (!${JSON.stringify(old)}.includes(endlessPlanetIds[i])) {
			if (game.market.lastVisitStep[i] !== ${defaults.step} || game.market.visitPay[i] !== 0 ||
				game.market.corruption[i] !== ${defaults.corruption} || game.market.bribeVisitStep[i] !== ${defaults.bribe}) return false;
			return true;
		}
		return false;
	})()`);
	assert.strictEqual(hasNew, true, 'new arrivals have resetMarket defaults');
	page.runFrames(1, 16);
	const field = get(page, 'game.market.debris');
	if (field) for (const p of field.planet) assert.ok(p < get(page, 'tradeSim.planetCount'));
});


check('photos, ports, launch book, helper and pending turret follow or clear their planet', () => {
	const target = get(page, `(function () {
		const row = EndlessWorld.fastChunkPlanets(tradeSim.seed, endlessCenterChunkX, endlessCenterChunkY);
		const i = endlessPlanetIds.indexOf(row[0].id);
		photoSpace[i] = 1;
		photoLanded[i] = 1;
		game.career.launchBook.entries.push({ sentinel: true });
		const bookVersion = game.career.launchBook.version;
		helperState.best = { origin: i, body: i };
		helperState.bestScore = 99;
		cargoSim.cargo.x += EndlessWorld.CHUNK_SIZE;
		slideEndlessWorldIfMoved();
		const photoIndex = endlessPlanetIds.indexOf(row[0].id);
		const photoStayed = photoIndex >= 0 && photoSpace[photoIndex] === 1 && photoLanded[photoIndex] === 1;
		const ports = [];
		for (let p = 0; p < tradeSim.portCount; p++) ports.push(endlessPlanetIds[tradeSim.portPlanet[p]]);
		const queued = slotTurrets[0];
		queued.pending = true;
		queued.body = 0;
		queued.pad = game.career.pads[0];
		queued.energy = 1;
		queued.pad.reservedKwh += 1;
		cargoSim.cargo.x += 5 * EndlessWorld.CHUNK_SIZE;
		slideEndlessWorldIfMoved();
		return { id: row[0].id, photoStayed: photoStayed, ports: ports, bookVersion: bookVersion,
			queuedPad: queued.pad };
	})()`);
	assert.strictEqual(target.photoStayed, true);
	assert.strictEqual(get(page, 'game.career.launchBook.entries.length'), 0);
	assert.strictEqual(get(page, 'game.career.launchBook.version'), target.bookVersion + 2);
	assert.strictEqual(get(page, 'helperState.best'), null);
	assert.strictEqual(get(page, 'slotTurrets[0].pending'), false);
	assert.strictEqual(target.queuedPad.reservedKwh, 0);
	const portState = get(page, `(function () {
		const out = [];
		for (let p = 0; p < tradeSim.portCount; p++) {
			const i = tradeSim.portPlanet[p];
			out.push({ id: endlessPlanetIds[i], port: p, state: tradeSim.planetPort[i], colony: tradeSim.colonyOn[i] });
		}
		return out;
	})()`);
	for (const row of portState) {
		assert.ok(target.ports.includes(row.id), 'no stale port remains on a departed identity');
		assert.strictEqual(row.state, row.port);
		assert.strictEqual(row.colony, row.port);
	}
});

check('capacity fallback keeps the center and pinned home at four planets per chunk', () => {
	const homeId = get(page, 'endlessPlanetIds[game.career.hq]');
	const original = get(page, 'EndlessWorld.fastChunkPlanets');
	get(page, `(function () {
		const home = ${JSON.stringify(homeId)};
		const homeChunk = EndlessWorld.planetChunk(home);
		const homeX = homeChunk[0], homeY = homeChunk[1];
		EndlessWorld.fastChunkPlanets = function (seed, x, y) {
			const out = [];
			for (let i = 0; i < 4; i++) out.push({ id: (x === homeX && y === homeY && i === 0) ? home :
				(seed + ':0,0:' + x + ',' + y + ':' + i), localX: 100 + i * 10, localY: 100 + i * 10, mass: 0.3 });
			return out;
		};
		window.__capacityHome = home;
		applyEndlessWorld(1000, 1000, home);
	})()`);
	assert.ok(get(page, 'endlessPlanetIds.length') <= 192);
	assert.ok(get(page, 'endlessPlanetIds.includes(window.__capacityHome)'));
	assert.ok(get(page, 'endlessPlanetIds.some(id => id.includes(\'1000,1000\'))'));
	get(page, `EndlessWorld.fastChunkPlanets = ${original};`);
});

check('practice fog reveals follow stable planet ids across slides', () => {
	const fog = loadPage({ search: '?mode=freefly&seed=193847&endless=1&ffog=object' });
	fog.runFrames(2, 16);
	const before = get(fog, `(() => {
		practiceFogKnown.fill(0);
		for (let i = 0; i < planetCount; i++) practiceFogKnown[i] = i % 3 === 0 ? 1 : 0;
		fogRevision++;
		syncFogView(true);
		return { ids: endlessPlanetIds.slice(), known: Array.from(practiceFogKnown) };
	})()`);
	const slide = (dx, dy) => get(fog, `(() => {
		cargoSim.cargo.x += ${dx} * EndlessWorld.CHUNK_SIZE;
		cargoSim.cargo.y += ${dy} * EndlessWorld.CHUNK_SIZE;
		slideEndlessWorldIfMoved();
	})()`);
	slide(1, 0);
	const after = get(fog, `({ ids: endlessPlanetIds.slice(), known: Array.from(practiceFogKnown),
		pred: Array.from(fogPredMask) })`);
	let checked = 0;
	for (let old = 0; old < before.ids.length; old++) {
		const id = before.ids[old];
		const index = after.ids.indexOf(id);
		if (index < 0) continue;
		const expected = before.known[old] ? 1 : 0;
		assert.strictEqual(after.known[index], expected, 'reveal follows ' + id);
		assert.strictEqual(after.pred[index], expected, 'prediction mask follows ' + id);
		checked++;
	}
	assert.ok(checked > 20, 'the slide has surviving planets to check: ' + checked);
	const departedKnown = before.ids.find((id, i) => before.known[i] && !after.ids.includes(id));
	assert.ok(departedKnown, 'a revealed planet leaves the window');
	slide(-1, 0);
	const back = get(fog, `({ ids: endlessPlanetIds.slice(), known: Array.from(practiceFogKnown) })`);
	for (let old = 0; old < before.ids.length; old++) {
		const index = back.ids.indexOf(before.ids[old]);
		if (index < 0) continue;
		assert.strictEqual(back.known[index], before.known[old] ? 1 : 0,
			'reveal survives unload/reload for ' + before.ids[old]);
	}
	const restored = back.ids.indexOf(departedKnown);
	assert.ok(restored >= 0, 'the departed planet returns');
	assert.strictEqual(back.known[restored], 1, 'its reveal was not lost while unloaded');
	fog.runFrames(1, 16);
	const paint = get(fog, `(() => {
		collectPracticeFogDiscs(fogPredMask);
		let missing = 0;
		for (let i = 0; i < fogClearedCount; i++) {
			const x = fogDiscCleared[i * 3], y = fogDiscCleared[i * 3 + 1];
			const r = fogDiscCleared[i * 3 + 2];
			const x0 = Math.floor((x - r) / FOG_MASK_CHUNK);
			const x1 = Math.floor((x + r) / FOG_MASK_CHUNK);
			const y0 = Math.floor((y - r) / FOG_MASK_CHUNK);
			const y1 = Math.floor((y + r) / FOG_MASK_CHUNK);
			for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
				const left = cx * FOG_MASK_CHUNK, top = cy * FOG_MASK_CHUNK;
				const nx = Math.max(left, Math.min(x, left + FOG_MASK_CHUNK));
				const ny = Math.max(top, Math.min(y, top + FOG_MASK_CHUNK));
				const dx = x - nx, dy = y - ny;
				if (dx * dx + dy * dy >= r * r) continue;
				if (!fogMaskChunks.has(cx + ',' + cy)) missing++;
			}
		}
		return { missing, cleared: fogClearedCount };
	})()`);
	assert.ok(paint.cleared > 0, 'the paint check has current brush discs');
	assert.strictEqual(paint.missing, 0,
		'every current reveal retains its mask chunks after the seam and trim');
});

console.log('ENDLESS SLIDE OK · ' + passed + ' checks');
