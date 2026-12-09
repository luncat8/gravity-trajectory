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

console.log('EXPLORER FOG TEST OK · R_BASE ' + R_BASE + ' · R_RADAR ' + R_RADAR);
