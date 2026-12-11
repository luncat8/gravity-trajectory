/*
 * Fog of war reveal model (`explorer_fog.js`, `0.8.21` §4): the Capital,
 * landed planet and owned pads, the pad and ship sensor circles (`R_BASE`,
 * widened by OBS), the HQ radar (`R_RADAR`), permanence, the play mask and
 * the torus minimum image. Node only, no page.
 *
 * Run: node experiments/explorer_fog_test.js
 */
'use strict';

const assert = require('assert');
const vm = require('vm');
const OrbitTech = require('../orbit_tech.js');
const ExplorerFog = require('../explorer_fog.js');
const { loadPage } = require('./dom_stub.js');

const { R_BASE, R_RADAR } = ExplorerFog;
/* P0 Capital · P1 HQ with a pad · P2 just inside the pad's sensor · P3 just
 * outside it · P4 50 px left of the torus seam · P5 out of play · P6 inside
 * the HQ radar only */
const field = {
	count: 7,
	planetX: Float64Array.from([100, 1000, 1000 + R_BASE - 1, 1000 + R_BASE + 1, 3150, 1500, 1000]),
	planetY: Float64Array.from([100, 1000, 1000, 1000, 1000, 1000, 1000 + R_RADAR - 5]),
	mask: Uint8Array.from([1, 1, 1, 1, 1, 0, 1]),
	periodic: true, width: 3200, height: 2000
};
const noPad = { catapult: null };
const career = {
	capitalPlanet: 0, at: -1, hq: 1, radar: false,
	pads: [noPad, { catapult: {} }, noPad, noPad, noPad, noPad, noPad]
};
const revealed = ExplorerFog.create();
const shown = () => Array.from(revealed.subarray(0, field.count)).join('');

/* the Capital, the owned pad and the pad's sensor circle */
assert.strictEqual(ExplorerFog.revealCompany(revealed, field, career), 3);
assert.strictEqual(shown(), '1110000', 'Capital, HQ pad and the body just inside its sensor');
assert.strictEqual(ExplorerFog.revealCompany(revealed, field, career), 0, 'a reveal is permanent, not counted twice');
assert.strictEqual(ExplorerFog.unknownCount(revealed, field), 3, 'an out-of-play body is never unknown');

/* the Capital gives every company its own sensor circle, beyond the body */
const capital = ExplorerFog.create();
const capitalCareer = {
	capitalPlanet: 1, at: -1, hq: -1, radar: false,
	pads: [noPad, noPad, noPad, noPad, noPad, noPad, noPad]
};
assert.strictEqual(ExplorerFog.revealCompany(capital, field, capitalCareer), 2,
	'P1 and the body inside its R_BASE circle, no pad anywhere');
assert.strictEqual(capital[2], 1, 'the Capital clears its own neighbourhood');
assert.strictEqual(capital[3], 0, 'a body beyond R_BASE stays hidden at the Capital');

/* an auction lot is market information: its planet and R_BASE circle clear */
const lot = ExplorerFog.create();
assert.strictEqual(ExplorerFog.revealLot(lot, field, 2), 3, 'the listed body and both bodies beside it');
assert.strictEqual(lot[4], 0, 'the lot circle is R_BASE, not more');
assert.strictEqual(ExplorerFog.revealLot(lot, field, 2), 0, 'a lot reveal is permanent too');
assert.strictEqual(ExplorerFog.revealLot(lot, field, 5), 0, 'an out-of-play body never clears');

/* a landed ship reveals its planet */
career.at = 3;
assert.strictEqual(ExplorerFog.revealCompany(revealed, field, career), 1);
assert.strictEqual(revealed[3], 1, 'the landed planet');

/* a ship's sensor circle, widened by its OBS device; the play mask wins */
const stock = { obs: OrbitTech.OBS[1] };
assert.strictEqual(OrbitTech.obsReach(stock), 1);
assert.strictEqual(ExplorerFog.revealShip(revealed, field, 1510, 1000, stock), 0);
assert.strictEqual(revealed[5], 0, 'an out-of-play body stays hidden inside the circle');
const strong = { obs: OrbitTech.obsRecord('OBS-T', 2.5) };
const far = ExplorerFog.create();
assert.strictEqual(ExplorerFog.revealShip(far, field, 1000 + R_BASE * 2.4, 1000, stock), 0,
	'the stock sensor does not reach 2.4 base radii');
assert.strictEqual(ExplorerFog.revealShip(far, field, 1000 + R_BASE * 2.4, 1000, strong), 3,
	'a 2.5× device reaches P1, P2 and P3');

/* the torus: P4 is 150 px from x = 100 across the seam */
const wrapped = ExplorerFog.create();
assert.strictEqual(ExplorerFog.revealCircle(wrapped, field, 100, 1000, R_BASE), 1);
assert.strictEqual(wrapped[4], 1, 'a periodic field reveals across the seam');
const open = ExplorerFog.create();
assert.strictEqual(ExplorerFog.revealCircle(open, { ...field, periodic: false }, 100, 1000, R_BASE), 0,
	'an open field has no seam');

/* the HQ radar facility */
career.radar = true;
assert.strictEqual(ExplorerFog.revealCompany(revealed, field, career), 1, 'the radar circle adds P6');
assert.strictEqual(revealed[6], 1, 'a body inside R_RADAR of the HQ');
assert.strictEqual(revealed[4], 0, 'P4 lies beyond the radar');
assert.strictEqual(ExplorerFog.revealShip(revealed, field, 100, 1000, stock), 1);
assert.strictEqual(ExplorerFog.unknownCount(revealed, field), 0, 'every body in play is known');

/* Page wiring: each career starts with its Capital / landed body revealed. */
const page = loadPage({ search: '?mode=careerAdv&seed=42' });
const game = page.context.GravityScene.game;
for (let i = 0; i < game.galaxy.actors.length; i++) {
	const company = game.galaxy.actors[i];
	assert.strictEqual(company.revealed[company.capitalPlanet], 1, 'company ' + i + ' knows its Capital');
	assert.strictEqual(company.revealed[company.at], 1, 'company ' + i + ' knows its landed body');
}
const player = game.career;
const newlyVisited = Array.from({ length: game.market.planetMask.length }, (_, i) => i)
	.find(p => game.market.planetMask[p] && !player.revealed[p]);
assert.notStrictEqual(newlyVisited, undefined, 'test has an undiscovered body');
player.at = newlyVisited;
page.context.updateExplorerReveals();
assert.strictEqual(player.revealed[newlyVisited], 1, 'page update records a newly landed discovery');

/* the auction board clears for every company: the listed body and the bodies
 * inside its `R_BASE` circle, measured on the live periodic field before the
 * page's own reveal pass runs */
const fogOpen = loadPage({ search: '?mode=careerAdv&seed=42' });
const fogCtx = fogOpen.context;
const fogGame = fogCtx.GravityScene.game;
const company = fogGame.career;
const world = fogCtx.OrbitScene.sim.world;
const live = {
	count: world.planetX.length, planetX: world.planetX,
	planetY: world.planetY, mask: fogGame.market.planetMask,
	periodic: true, width: fogCtx.OrbitScene.sim.worldW, height: fogCtx.OrbitScene.sim.worldH
};
assert.strictEqual(company.revealed[company.capitalPlanet], 1);
const lots = fogGame.galaxy.auction.lots.map(lot => lot.planet);
assert.ok(lots.length > 0);
const cleared = new Uint8Array(live.count);
for (const lotPlanet of lots) {
	cleared[lotPlanet] = 1;
	for (let q = 0; q < live.count; q++) {
		if (!live.mask[q] || q === lotPlanet) continue;
		const dx = fogCtx.worldDeltaX(live.planetX[q] - live.planetX[lotPlanet]);
		const dy = fogCtx.worldDeltaY(live.planetY[q] - live.planetY[lotPlanet]);
		if (Math.hypot(dx, dy) < R_BASE) cleared[q] = 1;
	}
}
for (let c = 0; c < fogGame.galaxy.actors.length; c++) {
	const actor = fogGame.galaxy.actors[c];
	assert.strictEqual(actor.capitalPlanet, company.capitalPlanet, 'every company starts at the Capital');
	for (const lotPlanet of lots) {
		assert.strictEqual(actor.revealed[lotPlanet], 1, 'company ' + c + ' sees lot P' + lotPlanet);
	}
	for (let p = 0; p < live.count; p++) {
		if (!live.mask[p] || p === actor.capitalPlanet || p === actor.at) continue;
		const dx = fogCtx.worldDeltaX(live.planetX[p] - live.planetX[actor.capitalPlanet]);
		const dy = fogCtx.worldDeltaY(live.planetY[p] - live.planetY[actor.capitalPlanet]);
		const expected = Math.hypot(dx, dy) < R_BASE || cleared[p] === 1;
		assert.strictEqual(Boolean(actor.revealed[p]), expected,
			'company ' + c + ': the Capital and lot circles decide P' + p);
	}
}

/* the `fg` flag: careerAdv defaults on, classic career opts in with fg=1, and
 * the share URL writes only the value that differs from the mode default */
{
	const adv = loadPage({ search: '?mode=careerAdv&seed=42' });
	assert.strictEqual(adv.context.GravityScene.game.fog, true, 'careerAdv fog defaults on');
	assert.ok(!adv.context.GravityScene.shareUrl().includes('fg='), 'default fog is not written');

	const advOff = loadPage({ search: '?mode=careerAdv&seed=42&fg=0' });
	assert.strictEqual(advOff.context.GravityScene.game.fog, false, 'fg=0 disables fog in careerAdv');
	assert.ok(advOff.context.GravityScene.shareUrl().includes('fg=0'), 'shareUrl carries fg=0');

	const classic = loadPage({ search: '?mode=career&seed=42' });
	assert.strictEqual(classic.context.GravityScene.game.fog, false, 'classic career fog defaults off');
	const classicOn = loadPage({ search: '?mode=career&seed=42&fg=1' });
	assert.strictEqual(classicOn.context.GravityScene.game.fog, true, 'fg=1 opts classic career in');
	assert.ok(classicOn.context.GravityScene.shareUrl().includes('fg=1'), 'shareUrl carries fg=1');

	const lab = loadPage({ search: '?mode=lab&fg=1' });
	assert.strictEqual(lab.context.GravityScene.game.fog, false, 'fog stays off outside a career');
}

/* fog also lands in classic career when it opts in with fg=1 */
{
	const classic = loadPage({ search: '?mode=career&seed=42&fg=1' });
	const runC = expr => vm.runInContext(expr, classic.context);
	assert.strictEqual(runC('game.fog'), true, 'classic career fg=1 turns fog on');
	classic.runFrames(4, 16.7);
	const careerC = runC('game.career');
	const maskC = runC('planetMask');
	const hiddenC = [];
	for (let p = 0; p < maskC.length; p++) if (maskC[p] && !careerC.revealed[p]) hiddenC.push(p);
	if (hiddenC.length > 0) {
		assert.strictEqual(runC('fogHidden(' + hiddenC[0] + ')'), true,
			'classic career fg=1 hides undiscovered bodies');
		assert.strictEqual(runC('OrbitScene.planetInPlay(' + hiddenC[0] + ')'), false);
		assert.strictEqual(runC('planetAt(tradeSim.planetX[' + hiddenC[0] + '], tradeSim.planetY[' + hiddenC[0] + '])'), -1);
	}
}

/* ── Phase 3 (0.8.21 §4): the zero-leak boundary, the fog-masked prediction
 * field vs true-world flight physics, and the UI toggle, on a live page ── */
{
	const page = loadPage({ search: '?mode=careerAdv&seed=42' });
	const run = expr => vm.runInContext(expr, page.context);
	const career = run('game.career');
	const mask = run('planetMask');
	const px = run('tradeSim.planetX');
	const py = run('tradeSim.planetY');
	const capital = career.capitalPlanet;
	const hidden = [];
	for (let p = 0; p < mask.length; p++) if (mask[p] && !career.revealed[p]) hidden.push(p);
	assert.ok(hidden.length >= 3, 'fog leaves several bodies undiscovered at the start');
	const dist = p => run('Math.hypot(worldDeltaX(tradeSim.planetX[' + p + '] - tradeSim.planetX[' + capital + ']),' +
		' worldDeltaY(tradeSim.planetY[' + p + '] - tradeSim.planetY[' + capital + ']))');
	const near = hidden.slice().sort((a, b) => dist(a) - dist(b))[0];
	const hiddenPortBody = hidden.find(p => run('tradeSim.planetPort[' + p + ']') >= 0);
	const nameRe = p => new RegExp('P' + p + '(?![0-9])');

	page.runFrames(6, 16.7);

	/* 1. zero-leak boundary: view, hit tests, hover, trade layers, shop */
	assert.strictEqual(run('fogHidden(' + near + ')'), true);
	for (const p of hidden) {
		assert.strictEqual(run('planetAt(tradeSim.planetX[' + p + '], tradeSim.planetY[' + p + '])'), -1,
			'planetAt ignores hidden P' + p);
		assert.strictEqual(run('bodyAt(cargoSim.bodyX[' + p + '], cargoSim.bodyY[' + p + '])'), -1,
			'bodyAt ignores hidden P' + p);
		assert.strictEqual(run('OrbitScene.planetInPlay(' + p + ')'), false,
			'the space view hides P' + p);
	}
	if (hiddenPortBody !== undefined) {
		const port = run('tradeSim.planetPort[' + hiddenPortBody + ']');
		assert.ok(port >= 0);
		assert.strictEqual(run('OrbitScene.portInPlay(' + port + ')'), false,
			'a trade port on a hidden body is not drawn (stations/links/routes/ships)');
	}
	/* hovering the hidden body selects and names nothing */
	const sp = page.planetScreen(near);
	page.calls.texts.length = 0;
	page.fireWindow('pointermove', {
		clientX: sp.x, clientY: sp.y, target: page.elements.get('c'), shiftKey: false
	});
	page.runFrames(2, 16.7);
	assert.notStrictEqual(run('hoverBody'), near, 'a hidden body is not hoverable');
	for (const p of hidden) {
		assert.ok(!page.calls.texts.some(t => nameRe(p).test(t)),
			'no painted text names hidden P' + p + ' · got: ' + page.calls.texts.join(' | '));
	}
	/* the shop / launch-book planet picker offers no hidden body */
	const shopHtml = page.elements.get('careerPlanet').innerHTML;
	for (const p of hidden) {
		assert.ok(!shopHtml.includes('value="' + p + '"'), 'the #careerPlanet dropdown hides P' + p);
	}
	assert.ok(shopHtml.includes('value="' + capital + '"'), 'the Capital stays an option');

	/* 2. fog-masked prediction while parked; true field in flight and for bots */
	assert.strictEqual(run('cargoSim.status'), 0, 'the ship starts landed');
	page.runFrames(2, 16.7);
	assert.strictEqual(run('fogPreviewActive()'), true, 'the fog prediction field is swapped in while parked');
	assert.strictEqual(run('cargoSim.strength[' + near + ']'), 0, 'a hidden body carries no gravity in the preview');
	assert.strictEqual(run('cargoSim.planetMask[' + near + ']'), 0, 'a hidden body cannot be visited in the preview');
	assert.notStrictEqual(run('cargoSim.strength[' + capital + ']'), 0, 'a revealed body keeps its gravity');
	run('helperAttachWorld()');
	assert.strictEqual(run('helperProbe.planetMask[' + near + ']'), 0, 'the helper probe is fog-masked');
	assert.strictEqual(run('helperProbe.strength[' + near + ']'), 0);
	assert.notStrictEqual(run('bot.probe.strength[' + near + ']'), 0, 'bots plan on the true world');

	/* the low-accuracy state is visible on every trajectory helper, not only
	 * the readout pills. */
	run('cargoSim.predCount = 2; cargoSim.aimLostBody = ' + near + ';' +
		'cargoSim.predX[0] = tradeSim.planetX[' + near + '];' +
		'cargoSim.predY[0] = tradeSim.planetY[' + near + '];' +
		'cargoSim.predX[1] = tradeSim.planetX[' + near + '];' +
		'cargoSim.predY[1] = tradeSim.planetY[' + near + ']; updateLiveHud()');
	for (const id of ['helperScan', 'helperFocus', 'helperTweak', 'helperProfit',
		'helperEmc', 'helperQuest', 'helperPlanQuest']) {
		assert.strictEqual(page.elements.get(id).classList.contains('lowAccuracy'), true,
			id + ' gets the fog warning border');
	}
	run('cargoSim.predCount = 0; cargoSim.aimLostBody = -1; updateLiveHud()');
	assert.strictEqual(page.elements.get('helperScan').classList.contains('lowAccuracy'), false,
		'the warning clears when there is no predicted path');
	const hiddenStartLogs = run('(() => { const s = new GravitySim(tradeSim.worldW, tradeSim.worldH);' +
		's.setPeriodic(periodicMode, null);' +
		's.setPlanets(tradeSim.planetCount, tradeSim.planetX, tradeSim.planetY, tradeSim.planetR,' +
		' tradeSim.orbitRX, tradeSim.orbitRY, tradeSim.orbitTiltCos, tradeSim.orbitTiltSin, tradeSim.reportScale2);' +
		's.setPlanetMask(planetMask); s.setField(activePlanetExtent(), tradeSim.planetR, planetStrength, fillPlanets, true);' +
		's.aimMask = fogPredMask; s.predict(' + near + ', 0, 1, 400);' +
		'return Array.from(s.predLogPlanet.subarray(0, s.predLogCount)); })()');
	assert.ok(!hiddenStartLogs.includes(near), 'an aim-masked body is not logged even when the trace starts inside it');

	/* aiming straight at a hidden body: the true field lands there, the fog
	 * preview cannot even see it */
	const origin = run('game.career.at');
	const speed = run('speedCeiling(' + origin + ')');
	let direct = -1;
	for (const p of hidden.slice().sort((a, b) => dist(a) - dist(b)).slice(0, 8)) {
		const ang = run('Math.atan2(worldDeltaY(tradeSim.planetY[' + p + '] - tradeSim.planetY[' + origin + ']),' +
			' worldDeltaX(tradeSim.planetX[' + p + '] - tradeSim.planetX[' + origin + ']))');
		run('cargoSim.predict(' + origin + ', ' + ang + ', ' + speed + ', 400)');
		const fogEnd = run('cargoSim.predReason === END_IMPACT ? cargoSim.predBody : -1');
		const trueEnd = run('(() => { const s = new GravitySim(tradeSim.worldW, tradeSim.worldH);' +
			's.setPeriodic(periodicMode, null);' +
			's.setPlanets(tradeSim.planetCount, tradeSim.planetX, tradeSim.planetY, tradeSim.planetR,' +
			' tradeSim.orbitRX, tradeSim.orbitRY, tradeSim.orbitTiltCos, tradeSim.orbitTiltSin, tradeSim.reportScale2);' +
			's.setPlanetMask(planetMask);' +
			's.setField(activePlanetExtent(), tradeSim.planetR, planetStrength, fillPlanets, true);' +
			's.setScales(cargoSim.gravityScale, cargoSim.forceScale);' +
			's.predict(' + origin + ', ' + ang + ', ' + speed + ', 400);' +
			'return s.predReason === END_IMPACT ? s.predBody : -1; })()');
		if (trueEnd === p) {
			direct = p;
			assert.notStrictEqual(fogEnd, p, 'the fog preview does not land on the hidden P' + p);
			assert.strictEqual(run('cargoSim.strength[' + p + ']'), 0);
			break;
		}
	}
	assert.notStrictEqual(direct, -1, 'some direct shot lands on a hidden body in the true field');

	/* in flight the sim keeps the true world: live physics is never masked */
	run('cargoSim.status = 1'); /* STATUS_FLYING */
	run('syncFogPrediction()');
	assert.strictEqual(run('fogPreviewActive()'), false, 'flying restores the true field');
	assert.notStrictEqual(run('cargoSim.strength[' + near + ']'), 0, 'a hidden body pulls the live flight');
	run('cargoSim.status = 0'); /* parked again */
	run('syncFogPrediction()');
	assert.strictEqual(run('fogPreviewActive()'), true);
	assert.strictEqual(run('cargoSim.strength[' + near + ']'), 0);

	/* 2b. the flight preview is cut by the fog, never lengthened (0.8.22):
	 * the aim mask names the bodies the trace may read, and the horizon is
	 * half the flight cap — the outer half of what is left is drawn as a
	 * guess (previewFogSplit), so no line is drawn over unknown ground */
	run('cargoSim.status = 1'); /* STATUS_FLYING */
	run('syncFogPrediction()');
	assert.strictEqual(run('cargoSim.aimMask !== null'), true, 'a flying human sim traces with the fog mask');
	assert.notStrictEqual(run('cargoSim.aimMask[' + capital + ']'), 0, 'the mask lets a revealed body through');
	assert.strictEqual(run('cargoSim.aimMask[' + near + ']'), 0, 'the mask refuses a hidden body');
	assert.ok(run('aimAheadSeconds()') <= run('GravitySim.FLY_HORIZON') * 0.5,
		'a fogged preview never traces past half the flight cap');
	assert.ok(run('aimAheadSeconds()') >= 4, 'and keeps at least one short slice');

	/* A flying preview traces on the separate revealed field, not the true
	 * cargo field. Place the ship near a hidden well and compare both paths. */
	const spoiler = hidden.find(p => run('planetStrength[' + p + '] !== 0')) || near;
	run('cargoSim.cargo.x = GravitySim.wrap(tradeSim.planetX[' + spoiler + '] - tradeSim.planetR[' + spoiler + '] - 100, tradeSim.worldW);' +
		'cargoSim.cargo.y = tradeSim.planetY[' + spoiler + ']; cargoSim.cargo.vx = 0; cargoSim.cargo.vy = 0;' +
		'cargoSim.fieldT = tradeSim.t; cargoSim.flightFieldT = tradeSim.t; cargoSim.liveSteps = 37; cargoSim.stepStale = true;');
	run('predictFoggedFlight(cargoSim, 0, 0, 1e9, false)');
	const fogCount = run('cargoSim.predCount');
	assert.ok(fogCount >= 2, 'fog flight forecast produced a path');
	assert.strictEqual(run('cargoSim.routeStartStep'), 37, 'copied forecast metadata retains the live step offset');
	assert.strictEqual(run('cargoSim.routeStride'), run('fogViewSim.routeStride'), 'path stride metadata is copied');
	assert.strictEqual(run('fogViewSim.planetMask[' + spoiler + ']'), 0, 'the forecast sim excludes hidden bodies');
	assert.strictEqual(run('fogViewSim.strength[' + spoiler + ']'), 0, 'hidden gravity is absent from the forecast');
	assert.strictEqual(run('fogViewSim.atmosR[' + spoiler + ']'), 0, 'hidden gas is absent from the forecast');
	assert.notStrictEqual(run('cargoSim.strength[' + spoiler + ']'), 0, 'the live sim still has the true well');
	const fogEndX = run('cargoSim.predX[' + (fogCount - 1) + ']');
	const fogEndY = run('cargoSim.predY[' + (fogCount - 1) + ']');
	const trueEnd = run('(() => { const s = new GravitySim(tradeSim.worldW, tradeSim.worldH);' +
		's.setPeriodic(periodicMode, null);' +
		's.setPlanets(tradeSim.planetCount, tradeSim.planetX, tradeSim.planetY, tradeSim.planetR,' +
		' tradeSim.orbitRX, tradeSim.orbitRY, tradeSim.orbitTiltCos, tradeSim.orbitTiltSin, tradeSim.reportScale2);' +
		's.setPlanetMask(planetMask); s.setAtmosphere(GravityGame.atmosphereRadii(game.market, tradeSim));' +
		's.setField(activePlanetExtent(), tradeSim.planetR, planetStrength, fillPlanets, true);' +
		's.setScales(cargoSim.gravityScale, cargoSim.forceScale);' +
		's.setCollector(cargoSim.collector, cargoSim.atmosDrag, cargoSim.atmosProfile); s.ship = cargoSim.ship;' +
		's.traceFromCargo(cargoSim, 0, 0, 1e9, true, aimAheadSeconds());' +
		'return { x: s.predX[s.predCount - 1], y: s.predY[s.predCount - 1] }; })()');
	const pathDelta = run('Math.hypot(worldDeltaX(' + fogEndX + ' - ' + trueEnd.x + '),' +
		'worldDeltaY(' + fogEndY + ' - ' + trueEnd.y + '))');
	assert.ok(pathDelta > 1e-4, 'hidden gravity does not bend the flight forecast (Δ ' + pathDelta + ')');
	for (let i = 0; i < run('cargoSim.predLogCount'); i++) {
		assert.notStrictEqual(run('cargoSim.predLogPlanet[' + i + ']'), spoiler,
			'forecast readouts do not list hidden P' + spoiler);
	}

	if (hiddenPortBody !== undefined) {
		let knownPortBody = -1;
		for (let p = 0; p < mask.length; p++) {
			if (mask[p] && career.revealed[p] && run('tradeSim.planetPort[' + p + ']') >= 0) {
				knownPortBody = p;
				break;
			}
		}
		assert.ok(knownPortBody >= 0, 'the fogged port field has a revealed port to retain');
		const hiddenPort = run('tradeSim.planetPort[' + hiddenPortBody + ']');
		const knownPort = run('tradeSim.planetPort[' + knownPortBody + ']');
		run('setSource(MODE_PORTS, false); helperAttachWorld(); predictFoggedFlight(cargoSim, 0, 0, 1e9, false)');
		assert.strictEqual(run('fogViewSim.fillField === fillFogPorts'), true,
			'the flying forecast uses the separate masked port field');
		assert.strictEqual(run('fogViewSim.strength[' + hiddenPort + ']'), 0,
			'a hidden port exerts no forecast gravity');
		assert.notStrictEqual(run('fogViewSim.strength[' + knownPort + ']'), 0,
			'a revealed port remains in the forecast field');
		assert.strictEqual(run('helperProbe.strength[' + hiddenPort + ']'), 0,
			'the helper probe also uses the masked port field');
		assert.notStrictEqual(run('helperProbe.strength[' + knownPort + ']'), 0);
		assert.notStrictEqual(run('cargoSim.strength[' + hiddenPort + ']'), 0,
			'the live flight still uses the true port field');
		run('setSource(MODE_PLANETS, false); helperAttachWorld()');
	}

	run('game.fog = false');
	assert.strictEqual(run('aimAheadSeconds()'), run('GravitySim.FLY_HORIZON'),
		'with the fog off the same call returns the full cap');
	run('game.fog = true');
	/* an unrevealed body in the way ends the trace with the reason the HUD names */
	const cut = run('(() => { const s = new GravitySim(tradeSim.worldW, tradeSim.worldH);' +
		's.setPeriodic(periodicMode, null);' +
		's.setPlanets(tradeSim.planetCount, tradeSim.planetX, tradeSim.planetY, tradeSim.planetR,' +
		' tradeSim.orbitRX, tradeSim.orbitRY, tradeSim.orbitTiltCos, tradeSim.orbitTiltSin, tradeSim.reportScale2);' +
		's.setPlanetMask(planetMask);' +
		's.setField(activePlanetExtent(), tradeSim.planetR, planetStrength, fillPlanets, true);' +
		's.aimMask = fogPredMask;' +
		'const ang = Math.atan2(worldDeltaY(tradeSim.planetY[' + near + '] - tradeSim.planetY[' + origin + ']),' +
		' worldDeltaX(tradeSim.planetX[' + near + '] - tradeSim.planetX[' + origin + ']));' +
		's.predict(' + origin + ', ang, speedCeiling(' + origin + '), 400);' +
		'return { reason: s.predReason, body: s.aimLostBody }; })()');
	assert.strictEqual(cut.reason, run('END_LOST'), 'a shot into the fog ends with END_LOST');
	assert.strictEqual(cut.body, near, 'and names the body the mask withheld');
	/* the HUD/notice wording knows that reason too */
	assert.strictEqual(run('GravityGame.flightOutcomeText({ endReason: END_LOST, endBody: -1 }, game.career)'),
		'no landing · lost in the fog', 'the outcome sentence names the fog cut');
	run('cargoSim.status = 0');
	run('syncFogPrediction()');

	/* the fog grid rebuilds on discovery only, never per frame */
	const solves0 = run('GravityFFT.solves');
	page.runFrames(30, 16.7);
	const solves1 = run('GravityFFT.solves');
	assert.strictEqual(solves1, solves0, 'no FFT rebuild per frame while nothing is discovered');
	career.at = near; /* landing on the body reveals it */
	run('updateExplorerReveals()');
	assert.strictEqual(career.revealed[near], 1, 'landing on a body reveals it');
	page.runFrames(5, 16.7);
	const solves2 = run('GravityFFT.solves');
	assert.ok(solves2 >= solves1, 'a discovery may rebuild the fog field');
	page.runFrames(30, 16.7);
	assert.strictEqual(run('GravityFFT.solves'), solves2, 'after a discovery the grid is stable across frames');
	assert.strictEqual(run('fogHidden(' + near + ')'), false, 'the discovered body is shown now');
	assert.strictEqual(run('OrbitScene.planetInPlay(' + near + ')'), true);
	assert.strictEqual(run('cargoSim.strength[' + near + ']'), run('planetStrength[' + near + ']'),
		'a discovered body pulls the preview too');

	/* the HUD names the fog state */
	page.runFrames(2, 16.7);
	const tagText = page.elements.get('bodyTag').textContent;
	assert.ok(/fog preview · \d+ unknown/.test(tagText), 'the HUD shows the fog preview tag: ' + tagText);

	/* 3. the UI toggle lifts the boundary live, no restart */
	const other = hidden.find(p => p !== near);
	const fogBox = page.elements.get('expFog');
	assert.strictEqual(fogBox.checked, true, 'fog is on by default in careerAdv');
	page.toggle('expFog');
	assert.strictEqual(run('game.fog'), false, 'the toggle flips the flag');
	page.runFrames(3, 16.7);
	assert.strictEqual(run('fogHidden(' + other + ')'), false, 'toggle off shows every body');
	assert.strictEqual(run('OrbitScene.planetInPlay(' + other + ')'), true);
	assert.strictEqual(run('fogPreviewActive()'), false, 'toggle off restores the true prediction field');
	assert.notStrictEqual(run('cargoSim.strength[' + other + ']'), 0);
	assert.ok(page.elements.get('careerPlanet').innerHTML.includes('value="' + other + '"'),
		'toggle off lists the body in the shop dropdown');
	page.toggle('expFog');
	page.runFrames(3, 16.7);
	assert.strictEqual(run('game.fog'), true);
	assert.strictEqual(run('fogHidden(' + other + ')'), true, 'toggle on hides it again');
	assert.strictEqual(run('OrbitScene.planetInPlay(' + other + ')'), false);
	assert.strictEqual(run('fogPreviewActive()'), true);
	assert.strictEqual(run('cargoSim.strength[' + other + ']'), 0);
	assert.ok(!page.elements.get('careerPlanet').innerHTML.includes('value="' + other + '"'),
		'toggle on hides it from the shop dropdown again');
	page.calls.texts.length = 0;
	page.runFrames(3, 16.7);
	assert.ok(!page.calls.texts.some(t => nameRe(other).test(t)), 'no painted text names P' + other + ' again');
}

console.log('EXPLORER FOG TEST OK · R_BASE ' + R_BASE + ' · R_RADAR ' + R_RADAR);
