/*
 * Max-distance mode-switch cleanup (0.8.1 §3): stopping a maxdist run must
 * return every sim to the topology's own dimensions, clear the maxDist /
 * returnToStart stamps and the mode ships, and resync the camera. Also
 * covers the field renderer's body cap (the 78-planet strip) and the
 * dynamic area box.
 */
'use strict';

const { loadPage } = require('./dom_stub.js');

let failures = 0;
function check(name, cond, detail) {
	if (cond) {
		console.log('ok - ' + name);
	} else {
		failures += 1;
		console.log('FAIL - ' + name + (detail ? ' :: ' + detail : ''));
	}
}

/* the ordinary world sizes each topology defaults to */
const CLASSIC_W = 1600, CLASSIC_H = 1000;
const PERIODIC_W = 3200, PERIODIC_H = 2000;
const STRIP_W = 4800, STRIP_H = 1000;

function simStamps(env) {
	const ctx = env.context;
	const trade = ctx.OrbitScene.sim;
	const cargo = ctx.GravityScene.sim;
	const bot = ctx.GravityScene.bot;
	return {
		trade: { w: trade.worldW, h: trade.worldH, maxDist: trade.maxDist, ret: trade.returnToStart },
		cargo: { w: cargo.worldW, h: cargo.worldH, maxDist: cargo.maxDist, ret: cargo.returnToStart, ship: cargo.ship },
		probe: { w: bot.probe.worldW, maxDist: bot.probe.maxDist, ret: bot.probe.returnToStart },
		exit: { w: bot.exitProbe.worldW, maxDist: bot.exitProbe.maxDist, ret: bot.exitProbe.returnToStart },
		burn: { w: bot.burnShotSim.worldW, maxDist: bot.burnShotSim.maxDist, ret: bot.burnShotSim.returnToStart },
		rival0: bot.rivals[0] && bot.rivals[0].sim
			? { w: bot.rivals[0].sim.worldW, maxDist: bot.rivals[0].sim.maxDist, ret: bot.rivals[0].sim.returnToStart, ship: bot.rivals[0].sim.ship }
			: null
	};
}

function allClean(s, w, h) {
	if (s.trade.w !== w || s.trade.h !== h) return 'trade ' + s.trade.w + 'x' + s.trade.h;
	if (s.cargo.w !== w || s.cargo.h !== h) return 'cargo ' + s.cargo.w + 'x' + s.cargo.h;
	if (s.probe.w !== w) return 'probe ' + s.probe.w;
	if (s.exit.w !== w) return 'exit ' + s.exit.w;
	if (s.burn.w !== w) return 'burn ' + s.burn.w;
	if (s.rival0 && (s.rival0.w !== w || s.rival0.maxDist || s.rival0.ret || s.rival0.ship)) {
		return 'rival0 ' + JSON.stringify(s.rival0);
	}
	for (const k of ['trade', 'cargo', 'probe', 'exit', 'burn']) {
		if (s[k].maxDist || s[k].ret) return k + ' flags';
	}
	if (s.cargo.ship) return 'cargo.ship';
	return null;
}

/* ── 1. maxdist (periodic default) → lab: full cleanup ── */
{
	const env = loadPage({ search: '?mode=maxdist-emc&seed=7' });
	env.runFrames(4);
	const ctx = env.context;
	const s0 = simStamps(env);
	check('maxdist boot: trade is the 4800x1000 strip',
		s0.trade.w === STRIP_W && s0.trade.h === STRIP_H, JSON.stringify(s0.trade));
	check('maxdist boot: cargo carries maxDist/returnToStart',
		s0.cargo.maxDist === true && s0.cargo.ret === true, JSON.stringify(s0.cargo));

	ctx.GravityScene.stopGame();
	env.runFrames(2);
	const s1 = simStamps(env);
	/* maxdist defaults to periodic, so the reset returns to the torus default */
	const bad = allClean(s1, PERIODIC_W, PERIODIC_H);
	check('stopGame from maxdist: every sim back to 3200x2000 with no maxDist stamp',
		bad === null, bad || JSON.stringify(s1));
	check('stopGame from maxdist: cargo.ship cleared', s1.cargo.ship === null);
	check('stopGame from maxdist: game.rule back to tour',
		ctx.GravityScene.rule() === 'tour', 'rule ' + ctx.GravityScene.rule());
	const view = ctx.OrbitScene.view;
	check('stopGame from maxdist: view scale reframes the 1600x1000 world',
		view.scale > 0 && view.scale < 1, 'scale ' + view.scale);
}

/* ── 2. maxdist → tour: cleanup on a rule switch ── */
{
	const env = loadPage({ search: '?mode=maxdist-emc&seed=7' });
	env.runFrames(4);
	env.context.GravityScene.setPlayMode('tour');
	env.runFrames(4);
	const s = simStamps(env);
	/* the topology checkbox survives the switch: periodic stays, so the tour
	 * world is the 3200x2000 torus, not classic */
	const bad = allClean(s, PERIODIC_W, PERIODIC_H);
	check('maxdist → tour: sims back to 3200x2000 with no maxDist stamp',
		bad === null, bad || JSON.stringify(s));
	check('maxdist → tour: cargo.ship cleared', s.cargo.ship === null);
}

/* ── 3. periodic maxdist → lab keeps periodic dimensions ── */
{
	const env = loadPage({ search: '?mode=maxdist-emc&seed=7&fft=1' });
	env.runFrames(4);
	const s0 = simStamps(env);
	check('maxdist periodic boot: 4800x1000 strip', s0.trade.w === STRIP_W && s0.trade.h === STRIP_H,
		JSON.stringify(s0.trade));
	env.context.GravityScene.stopGame();
	env.runFrames(2);
	const s1 = simStamps(env);
	const bad = allClean(s1, PERIODIC_W, PERIODIC_H);
	check('maxdist periodic → lab: sims back to 3200x2000 torus with no maxDist stamp',
		bad === null, bad || JSON.stringify(s1));
}

/* ── 4. open-strip maxdist → lab keeps open dimensions ── */
{
	const env = loadPage({ search: '?mode=maxdist-emc&seed=7&fft=0' });
	env.runFrames(4);
	const s0 = simStamps(env);
	check('maxdist open boot: 4800x1000 strip, not periodic',
		s0.trade.w === STRIP_W && s0.trade.h === STRIP_H && s0.trade.maxDist === true,
		JSON.stringify(s0.trade));
	env.context.GravityScene.stopGame();
	env.runFrames(2);
	const s1 = simStamps(env);
	const bad = allClean(s1, CLASSIC_W, CLASSIC_H);
	check('maxdist open → lab: sims back to 1600x1000 with no maxDist stamp',
		bad === null, bad || JSON.stringify(s1));
}

/* ── 5. field renderer caps: the 78-planet strip renders fully ── */
{
	/* MAX_BODIES must cover MAXDIST_PLANETS (78) on the classic/2D path */
	const fs = require('fs');
	const src = fs.readFileSync(require('path').join(__dirname, '..', 'gravity_field.js'), 'utf8');
	const m = /const MAX_BODIES = (\d+)/.exec(src);
	check('gravity_field MAX_BODIES covers the 78-planet strip',
		m && Number(m[1]) >= 78, 'MAX_BODIES=' + (m && m[1]));
}

/* ── 6. area box follows the live world size ── */
{
	const fs = require('fs');
	const src = fs.readFileSync(require('path').join(__dirname, '..', 'orbit_view.js'), 'utf8');
	check('orbit_view: static AREA_BOX replaced by a live areaBox()',
		!/const AREA_BOX = \{/.test(src) && /function areaBox\(\)/.test(src));
}

/* ── 7. full-area checkbox hidden in maxdist mode ── */
{
	const fs = require('fs');
	const src = fs.readFileSync(require('path').join(__dirname, '..', 'gui_view.js'), 'utf8');
	check('gui_view: refreshViewUi hides full area under maxDistRule()',
		/maxDistRule\(\)/.test(src) && /fullHidden/.test(src));
}

console.log(failures === 0 ? 'CLEANUP OK · mode-switch cleanup, field cap, area box, full-area gating'
	: failures + ' cleanup check(s) failed');
process.exit(failures === 0 ? 0 : 1);
