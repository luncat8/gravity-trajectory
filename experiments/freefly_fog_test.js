/*
 * Practice fog modes — object fog (0.8.22 plan fog modes): the row and its
 * address codes, the practice's own `known` view source, the prediction swap
 * (preview ≡ true while everything is known, the lie while a body is hidden,
 * the jump at a reveal with its notice line), and a live flight that is
 * bit-identical with fog on and off.
 *
 * Run: node experiments/freefly_fog_test.js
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
const get = (env, expr) => vm.runInContext(expr, env.context);

/* one trace of the law a sim currently carries, from the live ship's state.
 * The true side is traced without the information mask: aimMask belongs to
 * the fog's information boundary, not to the field law under test. */
function traceOn(env, simExpr, ahead) {
	return get(env, `(() => {
		const sim = ${simExpr};
		const savedMask = sim.aimMask;
		if (sim === cargoSim) sim.aimMask = null;
		sim.traceFromCargo(cargoSim, 0, 0, 10000, true, ${ahead});
		if (sim === cargoSim) sim.aimMask = savedMask;
		const n = sim.predCount;
		return { count: n, reason: sim.predReason, body: sim.predBody,
			x: Array.from(sim.predX.slice(0, n)),
			y: Array.from(sim.predY.slice(0, n)) };
	})()`);
}

function sameTrace(a, b) {
	if (a.count !== b.count || a.reason !== b.reason || a.body !== b.body) return false;
	for (let i = 0; i < a.count; i++) {
		if (a.x[i] !== b.x[i] || a.y[i] !== b.y[i]) return false;
	}
	return true;
}

function worstDelta(a, b) {
	const n = Math.min(a.count, b.count);
	let worst = 0;
	for (let i = 0; i < n; i++) {
		worst = Math.max(worst, Math.abs(a.x[i] - b.x[i]), Math.abs(a.y[i] - b.y[i]));
	}
	return worst;
}

/* --- 1. the row --------------------------------------------------------- */

const env = loadPage({ search: '?mode=freefly&seed=7' });
env.runFrames(2, 16);

check('the fog row exists and starts off', () => {
	for (const id of ['ffFogOff', 'ffFogObj', 'ffFogMask', 'ffFogR', 'ffFogBrush', 'ffFogShow']) {
		assert.ok(get(env, `document.getElementById('${id}')`), id + ' exists');
	}
	assert.strictEqual(get(env, 'practiceFogMode'), 'off');
	assert.strictEqual(get(env, 'fogViewCareer()'), null, 'no view source while off');
	assert.strictEqual(get(env, 'fogPredMask'), null, 'no prediction mask while off');
});

check('object fog becomes the one view source and hides the unknown', () => {
	env.choose('ffFogObj');
	env.runFrames(2, 16);
	assert.strictEqual(get(env, 'practiceFogMode'), 'object');
	assert.strictEqual(get(env, 'fogViewCareer() === practiceFogViewObj'), true);
	assert.ok(get(env, 'fogPredMask !== null'), 'prediction mask built');
	assert.ok(get(env, 'fogStrength !== null'), 'prediction strengths built');
	/* the opening coast is clear of every world: the ship has to coast into
	 * its first circle before anything is known */
	for (let i = 0; i < 200 && get(env, `(() => {
			for (let p = 0; p < planetCount; p++) if (practiceFogKnown[p]) return false;
			return true; })()`); i++) {
		env.runFrames(1, 16);
	}
	const counts = get(env, `(() => {
		let known = 0, hidden = 0;
		for (let p = 0; p < planetCount; p++) { if (practiceFogKnown[p]) known++; else hidden++; }
		return { known, hidden }; })()`);
	assert.ok(counts.known >= 1, 'the ship circle reveals: ' + JSON.stringify(counts));
	assert.ok(counts.hidden >= 1, 'something stays hidden: ' + JSON.stringify(counts));
	const hiddenIdx = get(env, `(() => {
		for (let p = 0; p < planetCount; p++) if (!practiceFogKnown[p]) return p;
		return -1; })()`);
	assert.strictEqual(get(env, `fogHidden(${hiddenIdx})`), true, 'hidden from every drawn layer');
	assert.strictEqual(get(env, `fogPredMask[${hiddenIdx}]`), 0, 'no impact for the preview');
	assert.strictEqual(get(env, `fogStrength[${hiddenIdx}]`), 0, 'no gravity for the preview');
	/* the in-flight prediction sim carries the fogged law, not the true one */
	assert.strictEqual(get(env, 'fogViewSim.strength === fogStrength'), true);
	assert.strictEqual(get(env, 'fogViewSim.aimMask === fogPredMask'), true);
});

check('preview ≡ true once every body is known', () => {
	get(env, `(() => {
		practiceFogKnown.fill(1);
		fogRevision++;
		syncFogView(true);
	})()`);
	env.runFrames(1, 16);
	const truth = traceOn(env, 'cargoSim', 60);
	const fogged = traceOn(env, 'fogViewSim', 60);
	assert.ok(truth.count > 100, 'a real trace: ' + truth.count);
	assert.ok(sameTrace(truth, fogged), 'the revealed field is the true field');
});

check('a hidden body makes the preview lie', () => {
	/* hide the body pulling hardest on the ship: the fogged trace must leave
	 * the true one (or be cut short by the information mask) */
	const p = get(env, `(() => {
		let best = -1, bestG = -1;
		for (let i = 0; i < planetCount; i++) {
			if (!planetMask[i]) continue;
			const dx = tradeSim.planetX[i] - cargoSim.cargo.x;
			const dy = tradeSim.planetY[i] - cargoSim.cargo.y;
			const g = planetStrength[i] / (dx * dx + dy * dy + GravitySim.SOFT * GravitySim.SOFT);
			if (g > bestG) { bestG = g; best = i; }
		}
		return best;
	})()`);
	assert.ok(p >= 0, 'a body to hide');
	get(env, `(() => {
		practiceFogKnown[${p}] = 0;
		fogRevision++;
		syncFogView(true);
	})()`);
	/* no clock step here: the ship's brush would re-reveal the body on the
	 * next step, and this check measures the field, not the reveal loop */
	const truth = traceOn(env, 'cargoSim', 60);
	const fogged = traceOn(env, 'fogViewSim', 60);
	assert.ok(!sameTrace(truth, fogged),
		'the preview is wrong on purpose (Δ ' + worstDelta(truth, fogged).toFixed(3) + ' px)');
	/* and the state behind the lie is exactly the known set */
	assert.strictEqual(get(env, `fogStrength[${p}]`), 0);
	assert.strictEqual(get(env, `fogPredMask[${p}]`), 0);
});

check('revealing that body jumps the preview back to the truth', () => {
	/* still hidden from the previous check */
	const hidden = get(env, `(() => {
		for (let i = 0; i < planetCount; i++) if (!practiceFogKnown[i]) return i;
		return -1; })()`);
	assert.ok(hidden >= 0, 'still hidden');
	const before = traceOn(env, 'fogViewSim', 60);
	const revision = get(env, 'fogRevision');
	get(env, `(() => {
		practiceFogKnown[${hidden}] = 1;
		fogRevision++;
		syncFogView(true);
	})()`);
	assert.ok(get(env, 'fogRevision') > revision, 'the reveal re-keys the view');
	assert.strictEqual(get(env, `fogStrength[${hidden}]`), 0 + get(env, `planetStrength[${hidden}]`),
		'the well is back in the preview field');
	const after = traceOn(env, 'fogViewSim', 60);
	assert.ok(!sameTrace(before, after), 'the preview jumped at the reveal');
});

check('the ship coasting past a hidden body logs the reveal', () => {
	/* hide a distant body first — the reveal itself must come from the
	 * brush on the next clock step, not from a test write */
	const fresh = get(env, `(() => {
		let far = -1, farD = -1;
		for (let p = 0; p < planetCount; p++) {
			if (!planetMask[p]) continue;
			const d = Math.hypot(tradeSim.planetX[p] - cargoSim.cargo.x,
				tradeSim.planetY[p] - cargoSim.cargo.y);
			if (d > farD) { farD = d; far = p; }
		}
		return far;
	})()`);
	assert.ok(fresh >= 0, 'a body to approach');
	get(env, `(() => {
		practiceFogKnown[${fresh}] = 0;
		fogRevision++;
		syncFogView(true);
	})()`);
	assert.strictEqual(get(env, `practiceFogKnown[${fresh}]`), 0, 'hidden again');
	const revision = get(env, 'fogRevision');
	/* teleport the live ship next to it: the next clock step's brush reveals
	 * it through the real step path, not a test write */
	get(env, `(() => {
		cargoSim.cargo.x = tradeSim.planetX[${fresh}] + 80;
		cargoSim.cargo.y = tradeSim.planetY[${fresh}];
	})()`);
	for (let i = 0; i < 5 && !get(env, `practiceFogKnown[${fresh}]`); i++) env.runFrames(1, 16);
	assert.strictEqual(get(env, `practiceFogKnown[${fresh}]`), 1, 'the brush revealed it');
	assert.ok(get(env, 'fogRevision') > revision, 'the view re-keyed');
	const notice = get(env, `document.getElementById('careerMsg') ?
		document.getElementById('careerMsg').textContent : ''`);
	assert.ok(/revealed .* · preview changed/.test(notice), 'notice row: ' + JSON.stringify(notice));
});

check('the address carries the fog row and round-trips', () => {
	const url = get(env, '(() => { syncSeedUrl(); return buildShareUrl(false, false); })()');
	assert.ok(url.includes('ffog=object'), 'ffog in ' + url);
	const linked = loadPage({ search: '?mode=freefly&seed=7&ffog=object&ffr=300' });
	linked.runFrames(2, 16);
	assert.strictEqual(get(linked, 'practiceFogMode'), 'object');
	assert.strictEqual(get(linked, 'practiceFogRadius'), 300);
	assert.strictEqual(get(linked, 'practiceFogOn()'), true);
});

check('links that cannot fly the law are refused whole', () => {
	const stray = loadPage({ search: '?mode=freefly&seed=7&ffog=mask' });
	stray.runFrames(2, 16);
	assert.strictEqual(get(stray, 'game.freeFly'), false, 'mask without pg=1 refused');
	const bad = loadPage({ search: '?mode=freefly&seed=7&ffog=telepathy' });
	bad.runFrames(2, 16);
	assert.strictEqual(get(bad, 'game.freeFly'), false, 'unknown mode refused');
});

check('the mask radio waits for the classic precalc grid', () => {
	assert.strictEqual(get(env, `document.getElementById('ffFogMask').disabled`), true,
		'disabled while the field is a direct sum');
	const masked = loadPage({ search: '?mode=freefly&seed=7&ffog=mask&pg=1' });
	masked.runFrames(2, 16);
	assert.strictEqual(get(masked, 'game.freeFly'), true, 'the valid link boots');
	assert.strictEqual(get(masked, 'practiceFogMode'), 'mask');
	assert.strictEqual(get(masked, `document.getElementById('ffFogMask').disabled`), false);
	/* moving ports never expose a static precalc snapshot: the valid shared
	 * link downgrades its mask request to object fog instead of waiting forever */
	const ports = loadPage({ search: '?mode=freefly&seed=7&pg=1&src=ports&ffog=mask' });
	ports.runFrames(2, 16);
	assert.strictEqual(get(ports, 'mode'), get(ports, 'MODE_PORTS'));
	assert.strictEqual(get(ports, 'practiceFogMode'), 'object');
	assert.strictEqual(get(ports, `document.getElementById('ffFogMask').disabled`), true);
	assert.strictEqual(get(ports, 'fogMaskedSnapshot'), null);
});

check('turning the row off hands the world back', () => {
	env.choose('ffFogOff');
	env.runFrames(2, 16);
	assert.strictEqual(get(env, 'practiceFogMode'), 'off');
	assert.strictEqual(get(env, 'fogViewCareer()'), null);
	assert.strictEqual(get(env, 'fogPredMask'), null);
	assert.strictEqual(get(env, `fogHidden(0)`), false, 'bodies visible again');
});

/* --- 2. the live flight never reads the mask ---------------------------- */

check('the live flight is bit-identical with fog on and off', () => {
	const off = loadPage({ search: '?mode=freefly&seed=7' });
	const on = loadPage({ search: '?mode=freefly&seed=7&ffog=object' });
	const state = e => get(e, `JSON.stringify([cargoSim.cargo.x, cargoSim.cargo.y,
		cargoSim.cargo.vx, cargoSim.cargo.vy, cargoSim.status])`);
	/* the opening coast is a live flight too: with the fog stepping its
	 * reveals over the same hull, it must match from the first frame */
	let frames = 0;
	while (get(off, 'cargoSim.status === STATUS_FLYING')) {
		off.runFrames(1, 16);
		on.runFrames(1, 16);
		/* status rides inside state: equal states pin the same phase too */
		assert.strictEqual(state(on), state(off), 'opening diverged at frame ' + frames);
		assert.ok(++frames < 4000, 'the opening ends (bounded ' + frames + ')');
	}
	assert.strictEqual(get(on, 'cargoSim.status === STATUS_FLYING'), false, 'both parked');
	/* the opening impacted a padless world: the practice's own way home puts
	 * the hull back on its rail, and the landing pause is released the way
	 * the clock button does — the same calls in both instances */
	for (const e of [off, on]) {
		get(e, `GravityGame.practiceHomeReturn(playerCareer(), cargoSim);
			setCareerPaused(false)`);
	}
	off.runFrames(3, 16);
	on.runFrames(3, 16);
	assert.strictEqual(state(on), state(off), 'parked state matches');
	for (const e of [off, on]) {
		const fired = get(e, `(() => {
			aimBody = cargoSim.landedBody >= 0 ? cargoSim.landedBody : 0;
			aimAngle = 0.7; aimSpeed = 1.2; armed = true;
			const shots = game.shots.length;
			fire(NO_ABORT);
			return { flying: cargoSim.status === STATUS_FLYING, shots: game.shots.length - shots };
		})()`);
		assert.strictEqual(fired.flying, true, 'the shot launches');
		assert.strictEqual(fired.shots, 1, 'and records once');
	}
	frames = 0;
	for (;;) {
		off.runFrames(1, 16);
		on.runFrames(1, 16);
		assert.strictEqual(state(on), state(off), 'live state diverged at frame ' + frames);
		frames++;
		const flying = get(off, 'cargoSim.status === STATUS_FLYING');
		assert.ok(get(on, 'cargoSim.status === STATUS_FLYING') === flying, 'same phase');
		if (!flying) break;
		assert.ok(frames < 4000, 'the shot ends (bounded ' + frames + ')');
	}
	/* the ended flight agrees to the last recorded fact */
	const facts = e => get(e, `JSON.stringify([cargoSim.endReason, cargoSim.endBody,
		cargoSim.flightLength, cargoSim.liveSteps, cargoSim.visitedCount,
		cargoSim.cargo.x, cargoSim.cargo.y, cargoSim.cargo.vx, cargoSim.cargo.vy])`);
	assert.strictEqual(facts(on), facts(off), 'same landing');
	assert.strictEqual(get(on, 'game.shots.length'), get(off, 'game.shots.length'));
	/* the fog world actually flew its information boundary while the live
	 * state above stayed identical */
	assert.ok(get(on, 'practiceFogKnown !== null') && get(on, 'fogViewCareer() !== null'),
		'the fog was on during the flight');
});

check('mask fog cannot change the live flight (pg=1)', () => {
	const off = loadPage({ search: '?mode=freefly&seed=7&pg=1' });
	const on = loadPage({ search: '?mode=freefly&seed=7&pg=1&ffog=mask' });
	const state = e => get(e, `JSON.stringify([cargoSim.cargo.x, cargoSim.cargo.y,
		cargoSim.cargo.vx, cargoSim.cargo.vy, cargoSim.status])`);
	let frames = 0;
	while (get(off, 'cargoSim.status === STATUS_FLYING')) {
		off.runFrames(1, 16);
		on.runFrames(1, 16);
		assert.strictEqual(state(on), state(off), 'masked opening diverged at frame ' + frames);
		assert.ok(++frames < 4000, 'the opening ends (bounded ' + frames + ')');
	}
	assert.strictEqual(get(on, 'cargoSim.status === STATUS_FLYING'), false, 'both parked');
	/* the tag proves that this was a real mask-mode run, not an unsupported
	 * URL that silently fell back to object fog; only the preview sim may hold
	 * the wrapper — the live ship remains on its own true grid */
	assert.match(get(on, 'practiceFieldTag()'), /mask \d+×\d+/);
	assert.strictEqual(get(on, 'fogViewSim.maskedGrid_ === fogMaskedSnapshot'), true,
		'the masked wrapper is installed on the preview sim');
	assert.strictEqual(get(on, 'cargoSim.maskedGrid_'), null, 'the live sim never carries the wrapper');
	/* parked aim swaps may outlive a field refresh. Invalidate its true field
	 * without a forced sync: the stale base must be dropped, the grid pumped
	 * again, then wrapped at its new revision before the preview swap returns */
	on.runFrames(2, 16);
	assert.strictEqual(get(on, 'fogPredSim === cargoSim'), true, 'parked preview carries its swap');
	const oldRevision = get(on, 'fogMaskBase_.revision');
	get(on, 'planetStrength[0] += 0.5; cargoSim.invalidatePrecalc(false); syncFogView()');
	assert.strictEqual(get(on, 'fogPredSim'), null, 'force drops the parked swap');
	assert.strictEqual(get(on, 'fogMaskBase_'), null, 'and drops its base');
	for (let i = 0; i < 20 && get(on, 'fogMaskedSnapshot === null'); i++) on.runFrames(1, 16);
	assert.notStrictEqual(get(on, 'fogMaskBase_.revision'), oldRevision, 'the refreshed true grid has a new revision');
	assert.strictEqual(get(on, 'fogPredSim === cargoSim'), true, 'the fresh mask is re-swapped when ready');
	assert.strictEqual(get(on, 'cargoSim.maskedGrid_ === fogMaskedSnapshot'), true,
		'the parked sim carries the new wrapper');
});

console.log('FREE FLY FOG TEST OK · ' + passed + ' checks');
