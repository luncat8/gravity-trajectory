/* Visit highlights and both canvas layers must describe the same frame. */
'use strict';
const assert = require('assert');
const vm = require('vm');
const { loadPage, mapSearch } = require('./dom_stub.js');

for (const [name, search] of [
	['endless free-fly', '?mode=freefly&seed=193847&endless=1'],
	['career', mapSearch(42)]
]) {
	const page = loadPage({ search });
	const run = code => vm.runInContext(code, page.context);
	page.runFrames(2, 16);
	run(`
		window.renderedAreas = [];
		window.renderedOutlines = [];
		drawSystemArea = (i, px, style) => { if (style === AREA_LIT) window.renderedAreas.push(i); };
		drawPlanetVisitOutline = (x, y) => {
			for (let i = 0; i < PLANETS; i++) {
				if (planetMask[i] && tradeSim.planetX[i] === x && tradeSim.planetY[i] === y) {
					window.renderedOutlines.push(i); break;
				}
			}
		};
		cleanCareerView = false;
		cargoSim.status = STATUS_FLYING;
		cargoSim.predCount = 2;
		cargoSim.predVisit.fill(0);
		cargoSim.predLogCount = 0;
		game.money.inside.fill(0);
		window.visiblePlanets = [];
		for (let i = 0; i < PLANETS; i++) if (planetMask[i] && !fogHidden(i)) window.visiblePlanets.push(i);
	`);
	const ids = run('window.visiblePlanets');
	assert.ok(ids.length >= 2, name + ': two visible planets');
	const [predicted, nearby] = ids;
	run(`
		cargoSim.predVisit[${predicted}] = 1;
		cargoSim.cargo.x = tradeSim.planetX[${nearby}];
		cargoSim.cargo.y = tradeSim.planetY[${nearby}];
		updateHarvestMasks();
		drawSystemVisits(1000);
	`);
	assert.ok(run('window.renderedAreas').includes(predicted), name + ': trace visit lights system even if log is empty');
	assert.ok(run('window.renderedOutlines').includes(predicted), name + ': trace visit lights planet');
	assert.ok(!run('window.renderedAreas').includes(nearby), name + ': proximity alone does not fake a visit');
	run(`
		window.renderedAreas.length = 0;
		window.renderedOutlines.length = 0;
		cargoSim.predVisit[${predicted}] = 0;
		drawSystemVisits(1001);
	`);
	assert.ok(!run('window.renderedAreas').includes(predicted), name + ': no stale timed highlight');
	assert.ok(!run('window.renderedOutlines').includes(predicted), name + ': planet follows the same state');
	console.log('ok - ' + name + ' highlights use the current trace');
}

const page = loadPage({ search: '?mode=freefly&seed=193847&endless=1' });
const run = code => vm.runInContext(code, page.context);
page.runFrames(2, 16);
run(`
	window.paints = [];
	const originalPaint = scene.paintFrame;
	scene.paintFrame = function(now) {
		window.paints.push(['world', now, view.offX, view.offY, endlessCenterChunkX]);
		originalPaint(now);
	};
	const originalDraw = draw;
	draw = function(now) {
		window.paints.push(['overlay', now, view.offX, view.offY, endlessCenterChunkX]);
		originalDraw(now);
	};
	cargoSim.cargo.x += EndlessWorld.CHUNK_SIZE;
`);
page.runFrames(1, 16);
const paints = run('window.paints');
assert.strictEqual(paints.length, 2, 'one paint per layer');
assert.strictEqual(paints[0][0], 'world');
assert.strictEqual(paints[1][0], 'overlay');
assert.deepStrictEqual(Array.from(paints[0].slice(1)), Array.from(paints[1].slice(1)),
	'layers use the same time, camera and post-slide roster');
console.log('ok - seam paints both layers from the same frame');
