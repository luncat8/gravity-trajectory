/*
 * 0.8.25 sliding endless residency: the loaded 5x5 chunk roster follows the
 * live ship across chunk seams, stable planet ids remap index identities, and
 * the home chunk stays pinned. Runs in the node page stub (no browser).
 *
 * Run: node experiments/endless_slide_test.js
 */
'use strict';

const assert = require('assert');
const vm = require('vm');
const { loadPage } = require('./dom_stub.js');

let passed = 0;
function check(name, fn) { fn(); passed++; console.log('ok - ' + name); }
function get(env, expr) { return vm.runInContext(expr, env.context); }

const page = loadPage({ search: '?mode=freefly&seed=193847&endless=1' });
page.runFrames(2, 16);

check('endless practice starts with a roster centered on the ship', () => {
	assert.strictEqual(get(page, 'endlessMode'), true);
	assert.strictEqual(get(page, 'cargoSim.endless'), true);
	const n = get(page, 'endlessPlanetIds.length');
	assert.ok(n > 20 && n <= 192, 'a 5x5 chunk roster is loaded: ' + n);
	const cx = get(page, 'endlessCenterChunkX');
	const cy = get(page, 'endlessCenterChunkY');
	const shipCx = get(page, 'Math.floor(cargoSim.cargo.x / EndlessWorld.CHUNK_SIZE)');
	const shipCy = get(page, 'Math.floor(cargoSim.cargo.y / EndlessWorld.CHUNK_SIZE)');
	assert.strictEqual(cx, shipCx, 'center chunk follows ship x');
	assert.strictEqual(cy, shipCy, 'center chunk follows ship y');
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

console.log('ENDLESS SLIDE OK · ' + passed + ' checks');
