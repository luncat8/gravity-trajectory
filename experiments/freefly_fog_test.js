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
	for (const id of ['ffFogOff', 'ffFogObj', 'ffFogMask', 'ffFogR', 'ffFogBrush', 'ffFogShow', 'ffFogRefog']) {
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
	/* the prototype re-fog rides the address with the rest of the row */
	env.choose('ffFogRefog');
	const url2 = get(env, '(() => { syncSeedUrl(); return buildShareUrl(false, false); })()');
	assert.ok(url2.includes('ffrf=1'), 'ffrf in ' + url2);
	const linked = loadPage({ search: '?mode=freefly&seed=7&ffog=object&ffr=300&ffrf=1' });
	linked.runFrames(2, 16);
	assert.strictEqual(get(linked, 'practiceFogMode'), 'object');
	assert.strictEqual(get(linked, 'practiceFogRadius'), 300);
	assert.strictEqual(get(linked, 'practiceFogOn()'), true);
	assert.strictEqual(get(linked, 'fogRefogOn'), true, 'the link sets re-fog');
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

check('endless fog keeps a short human preview beyond the finite window edge', () => {
	const endless = loadPage({ search: '?mode=freefly&seed=7&endless=1&ffog=object' });
	endless.runFrames(3, 16);
	assert.strictEqual(get(endless, 'slotIsBot(0)'), true, 'free-fly starts with the explorer bot');
	endless.toggle('playerBot');
	assert.strictEqual(get(endless, 'slotIsBot(0)'), false, 'unchecking bot hands the ship to the player');
	endless.runFrames(1, 16);
	const open = get(endless, `({ known: practiceFogKnown.reduce((a, b) => a + b, 0),
		count: cargoSim.predCount, time: cargoSim.predTime })`);
	assert.strictEqual(open.known, 0, 'the opening view has no visible gravity sources');
	assert.ok(open.count >= 2, 'the player still gets a path with no visible sources');
	assert.ok(open.time >= 4, 'the no-source forecast shows a few seconds: ' + open.time);
	/* The ship travels beyond the old finite sim's 800-unit edge padding.
	 * A fog preview must keep tracing a few seconds instead of ending there. */
	endless.runFrames(320, 16);
	const trace = get(endless, `({ known: practiceFogKnown.reduce((a, b) => a + b, 0),
		endless: fogViewSim.endless, seed: fogViewSim.endlessSeed,
		count: cargoSim.predCount, time: cargoSim.predTime, reason: cargoSim.predReason })`);
	assert.ok(trace.known < get(endless, 'planetCount'), 'some gravity sources remain hidden');
	assert.strictEqual(trace.endless, true, 'fog sim follows the endless topology');
	assert.strictEqual(trace.seed, get(endless, 'tradeSim.seed'), 'fog sim uses the run seed');
	assert.ok(trace.count >= 2, 'a visible path remains: ' + trace.count);
	assert.ok(trace.time >= 4, 'the fogged path covers a few seconds: ' + trace.time);
	assert.notStrictEqual(trace.reason, get(endless, 'END_EXIT'), 'endless space has no fake map edge');
});

check('a fog-hidden well suppresses an untrustworthy leaves-map burn warning', () => {
	const fog = loadPage({ search: '?mode=freefly&seed=7&endless=1&ffog=object&you=user' });
	fog.runFrames(2, 16);
	assert.ok(get(fog, 'fogPredMask.reduce((a, b) => a + b, 0) < planetCount'),
		'a source is hidden by fog');
	get(fog, `cargoSim.predCount = 2;
		cargoSim.predReason = END_EXIT;
		burnArmed = true;
		burnDv = 25;
		updateLiveHud();`);
	assert.doesNotMatch(fog.elements.get('launch').textContent, /leaves map/,
		'a masked forecast cannot claim the burn leaves the map');
	assert.strictEqual(fog.elements.get('launch').classList.contains('exitWarning'), false,
		'the unreliable warning style is also suppressed');

	const clear = loadPage({ search: '?mode=freefly&seed=7&you=user' });
	clear.runFrames(2, 16);
	get(clear, `cargoSim.predCount = 2;
		cargoSim.predReason = END_EXIT;
		burnArmed = true;
		burnDv = 25;
		updateLiveHud();`);
	assert.match(clear.elements.get('launch').textContent, /leaves map/,
		'a clear trajectory still warns about a real map exit');
	assert.strictEqual(clear.elements.get('launch').classList.contains('exitWarning'), true);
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

/* --- 3. the hidden area's noise view (0.8.22 §8) ------------------------ */

const noise = loadPage({ search: '?mode=freefly&seed=7&ffog=object' });
noise.runFrames(3, 16);

check('the fog row paints the white-noise texture over the hidden area', () => {
	const plain = loadPage({ search: '?mode=freefly&seed=7' });
	plain.runFrames(3, 16);
	assert.strictEqual(get(plain, 'fogNoiseDraws'), 0, 'no noise with the row off');
	assert.strictEqual(plain.calls.putImageData, 0, 'no noise tile either');
	assert.ok(get(noise, 'fogNoiseDraws') >= 3, 'the texture blits every frame: ' +
		get(noise, 'fogNoiseDraws'));
	assert.ok(noise.calls.putImageData >= 2, 'the tile bakes and takes its churn steps: ' +
		noise.calls.putImageData);
	const image = noise.calls.lastImageData;
	assert.strictEqual(image.width, 256, 'preset resolution 256×256');
	assert.strictEqual(image.height, 256);
	let lit = 0;
	for (let i = 0; i < image.data.length; i += 4) if (image.data[i] > 0) lit++;
	const fraction = lit / (256 * 256);
	assert.ok(fraction > 0.27 && fraction < 0.35, 'about 31 % lit: ' + fraction);
	/* the cleared discs are punched out of the texture, then the composite
	 * goes back to source-over for the world layers */
	assert.ok(noise.calls.gComposite.includes('destination-out'), 'the discs are punched');
	assert.strictEqual(noise.calls.gComposite[noise.calls.gComposite.length - 1],
		'source-over', 'composite restored for the layers above');
	/* the GPU engine animates the noise; with no WebGL2 headless the static
	 * CPU texture keeps the view alive through the same call */
	const draws = get(noise, 'fogNoiseDraws');
	get(noise, 'gpuEngineMode = true');
	noise.runFrames(2, 16);
	assert.ok(get(noise, 'fogNoiseDraws') > draws, 'the CPU texture is the fallback');
	get(noise, 'gpuEngineMode = false');
});

check('the cleared mask retains stamps: re-fog is off by default', () => {
	/* the re-architected punch (0.8.22 follow-up): the brush discs stamp
	 * into a world-space chunk mask every frame, so the traveled path is
	 * retained instead of re-fogging behind it until cache pressure */
	assert.strictEqual(get(noise, 'fogRefogOn'), false, 're-fog defaults off');
	const stamped = get(noise, 'fogMaskStamps');
	assert.ok(stamped >= 8, 'the discs stamp into the mask: ' + stamped);
	assert.ok(get(noise, 'fogMaskChunks.size') >= 1, 'a mask chunk exists');
	noise.runFrames(4, 16);
	assert.ok(get(noise, 'fogMaskStamps') > stamped,
		'stamps keep accumulating — the trail is retained: ' +
		stamped + ' → ' + get(noise, 'fogMaskStamps'));
	/* the composite still erases the noise with its own paint */
	assert.ok(noise.calls.gComposite.includes('destination-out'), 'the mask is punched');
	assert.strictEqual(noise.calls.gComposite[noise.calls.gComposite.length - 1],
		'source-over', 'composite restored for the layers above');
	/* prototype re-fog: enabled, the fade runs — the stamps right after it
	 * keep the planets and the ship's current disc at full alpha */
	get(noise, 'fogRefogOn = true; fogMaskNextFadeAt = 0;');
	noise.runFrames(1, 16);
	assert.ok(get(noise, 'fogMaskFades') >= 1, 'the fade runs when enabled: ' +
		get(noise, 'fogMaskFades'));
	get(noise, 'fogRefogOn = false');
});

check('show hidden draws the brush discs and the hidden systems', () => {
	const before = noise.calls.gArc;
	noise.choose('ffFogShow');
	noise.runFrames(1, 16);
	assert.strictEqual(get(noise, 'practiceFogShow'), true, 'the checkbox reaches the state');
	assert.ok(noise.calls.gArc - before >= 2, 'a circle per cleared and hidden disc: +' +
		(noise.calls.gArc - before));
	assert.ok(get(noise, 'fogHiddenCount') >= 1, 'something stays hidden to draw');
});

check('the static satellite point rides the fog row', () => {
	const sat = loadPage({ search: '?mode=freefly&seed=7&ffog=object&ffsat=1' });
	sat.runFrames(2, 16);
	assert.strictEqual(get(sat, 'practiceFogSat'), true, 'the link sets the satellite');
	const disc = get(sat, `(() => {
		collectPracticeFogDiscs(fogPredMask);
		const i = (fogClearedCount - 1) * 3;
		return { n: fogClearedCount, x: fogDiscCleared[i], y: fogDiscCleared[i + 1],
			r: fogDiscCleared[i + 2] };
	})()`);
	assert.strictEqual(disc.x, get(sat, 'tradeSim.worldW * 0.5'), 'at the world centre');
	assert.strictEqual(disc.y, get(sat, 'tradeSim.worldH * 0.5'));
	assert.strictEqual(disc.r, get(sat, 'practiceFogRadius * 0.7'), '0.7 × reveal radius');
	/* every body inside its circle is known from the start */
	assert.strictEqual(get(sat, `(() => {
		const cx = tradeSim.worldW * 0.5, cy = tradeSim.worldH * 0.5;
		const r = practiceFogRadius * 0.7;
		for (let p = 0; p < planetCount; p++) {
			const dx = tradeSim.planetX[p] - cx, dy = tradeSim.planetY[p] - cy;
			if (dx * dx + dy * dy <= r * r && !practiceFogKnown[p]) return false;
		}
		return true;
	})()`), true, 'the circle revealed its bodies');
	/* and the address carries it both ways */
	const url = get(sat, '(() => { syncSeedUrl(); return buildShareUrl(false, false); })()');
	assert.ok(url.includes('ffsat=1'), 'ffsat in ' + url);
	const back = loadPage({ search: '?mode=freefly&seed=7&ffog=object&ffsat=1&ffr=300' });
	back.runFrames(1, 16);
	assert.strictEqual(get(back, 'practiceFogSat'), true, 'round-trip keeps it on');
	assert.strictEqual(get(back, 'practiceFogRadius'), 300);
});

check('the texture follows the fog into every view mode', () => {
	const before = get(noise, 'fogNoiseDraws');
	get(noise, "viewMode = 'potential'; viewDesired = 'potential';");
	noise.runFrames(2, 16);
	assert.ok(get(noise, 'fogNoiseDraws') > before, 'field views keep the texture: ' +
		get(noise, 'fogNoiseDraws') + ' > ' + before);
	get(noise, "viewMode = 'space'; viewDesired = 'space';");
	noise.runFrames(1, 16);
	assert.ok(get(noise, 'fogNoiseDraws') > before, 'and back in space view');
});

check('career fog punches its own reveal geometry', () => {
	const discs = get(noise, `(() => {
		let first = -1;
		for (let p = 0; p < PLANETS; p++) if (planetMask[p]) { first = p; break; }
		const fake = { revealed: new Uint8Array(PLANETS), hq: -1, fleet: [], ship: null, sim: null };
		fake.revealed[first] = 1;
		collectCareerFogDiscs(fake);
		return { first, n: fogClearedCount, hidden: fogHiddenCount,
			x: fogDiscCleared[0], y: fogDiscCleared[1], r: fogDiscCleared[2] };
	})()`);
	assert.strictEqual(discs.n, 1, 'one revealed body, no flying ship');
	assert.strictEqual(discs.hidden, 0, 'the hidden list stays empty outside the practice row');
	assert.strictEqual(discs.r, get(noise, 'ExplorerFog.R_BASE'), 'R_BASE around the body');
	assert.strictEqual(discs.x, get(noise, 'tradeSim.planetX[' + discs.first + ']'),
		'punched at the body itself');
	assert.strictEqual(discs.y, get(noise, 'tradeSim.planetY[' + discs.first + ']'));
});

check('a career with the Explorer fog gets the texture too', () => {
	const careerPage = loadPage({ search: '?mode=career&seed=7&fg=1' });
	careerPage.runFrames(3, 16);
	assert.strictEqual(get(careerPage, 'Boolean(fogViewCareer())'), true,
		'the career fog boundary is on');
	const draws = get(careerPage, 'fogNoiseDraws');
	assert.ok(draws >= 2, 'the texture draws on the career page: ' + draws);
	const revealed = get(careerPage,
		'fogViewCareer().revealed.reduce((a, b) => a + b, 0)');
	assert.ok(revealed >= 1, 'something is revealed to punch: ' + revealed);
	const discs = get(careerPage,
		'(() => { collectCareerFogDiscs(fogViewCareer()); return fogClearedCount; })()');
	assert.ok(discs >= 1, 'the punched discs match the reveal: ' + discs);
});

check('periodic fog masks repeat across the torus seam', () => {
	const wrapped = loadPage({ search: '?mode=freefly&seed=7&fft=1&ffog=object' });
	wrapped.runFrames(1, 16);
	const result = get(wrapped, `(() => {
		fogMaskReset();
		fogMaskStamp(100, 500, 100);
		view.dpr = 1;
		canvas.width = 1000;
		canvas.height = 500;
		view.scale = 0.1;
		view.offX = 0;
		view.offY = 0;
		view.cameraX = 100;
		view.cameraY = 500;
		view.cameraMode = 'fft';
		window.__fogDraws = [];
		const original = ctx.drawImage;
		ctx.drawImage = function () {
			if (arguments.length === 5) window.__fogDraws.push(Array.from(arguments).slice(1));
			return original.apply(this, arguments);
		};
		fogMaskComposite();
		ctx.drawImage = original;
		return { chunks: fogMaskChunks.size, draws: window.__fogDraws.length,
			repeat: window.__fogDraws.some(draw => draw[0] === 320) };
	})()`);
	assert.ok(result.draws > result.chunks,
		'a zoomed-out torus view draws repeated chunk images: ' + result.draws + ' > ' + result.chunks);
	assert.strictEqual(result.repeat, true, 'a repeated image is present at the next world width');
});

check('the fog mask cache evicts old chunks but protects a current reveal', () => {
	const cached = loadPage({ search: '?mode=freefly&seed=7&ffog=object' });
	cached.runFrames(1, 16);
	const result = get(cached, `(() => {
		fogMaskReset();
		fogMaskFrame = 0;
		for (let i = 0; i < FOG_MASK_CHUNK_CAP + 40; i++) fogMaskChunk(i, 0, false);
		fogMaskTrim();
		const capped = fogMaskChunks.size;
		fogMaskFrame++;
		fogMaskStamp(128, 128, 100, true);
		fogMaskTrim();
		return { capped, cap: FOG_MASK_CHUNK_CAP, current: fogMaskChunks.has('0,0') };
	})()`);
	assert.strictEqual(result.capped, result.cap, 'old offscreen chunks are bounded');
	assert.strictEqual(result.current, true, 'the current reveal survives the trim');
});

check('visible trail yields before an active reveal under cache pressure', () => {
	const stressed = loadPage({ search: '?mode=freefly&seed=7&ffog=object' });
	stressed.runFrames(1, 16);
	const result = get(stressed, `(() => {
		fogMaskReset();
		fogMaskFrame = 1;
		for (let i = 0; i < FOG_MASK_CHUNK_CAP + 40; i++) {
			const chunk = fogMaskChunk(i, 0, false);
			chunk.frame = fogMaskFrame;
		}
		fogMaskStamp(128, 128, 100, true);
		fogMaskTrim();
		return { size: fogMaskChunks.size, cap: FOG_MASK_CHUNK_CAP,
			current: fogMaskChunks.has('0,0') };
	})()`);
	assert.strictEqual(result.size, result.cap, 'visible history is bounded by the cache cap');
	assert.strictEqual(result.current, true, 'the active reveal survives visible-history eviction');
});

check('a long flight keeps history beyond the old 256-chunk failure point', () => {
	const long = loadPage({ search: '?mode=freefly&seed=7&ffog=object' });
	long.runFrames(1, 16);
	const result = get(long, `(() => {
		fogMaskReset();
		fogMaskFrame = 1;
		for (let i = 0; i < 300; i++) fogMaskStamp(i * FOG_MASK_CHUNK + 100, 100, 60, false);
		fogMaskTrim();
		const first = fogMaskChunks.get('0,0');
		return { size: fogMaskChunks.size, first: Boolean(first), last: fogMaskChunks.has('299,0'),
			side: first.canvas.width, cap: FOG_MASK_CHUNK_CAP,
			bytes: FOG_MASK_CHUNK_CAP * FOG_MASK_SIDE * FOG_MASK_SIDE * 4 };
	})()`);
	assert.strictEqual(result.size, 300, 'the old 256-entry LRU would have truncated this flight');
	assert.strictEqual(result.first, true, 'the beginning of the trajectory is still present');
	assert.strictEqual(result.last, true, 'the end of the trajectory is present too');
	assert.strictEqual(result.side, 50, 'each 200-unit page stores 4-unit mask pixels');
	assert.strictEqual(result.bytes, 256 * 200 * 200 * 4,
		'16× the history uses the same raw RGBA budget');
});

check('brush stamping does not allocate empty corner chunks', () => {
	const corner = loadPage({ search: '?mode=freefly&seed=7&ffog=object' });
	corner.runFrames(1, 16);
	const keys = get(corner, `(() => {
		fogMaskReset();
		fogMaskStamp(175, 175, 30, false);
		return Array.from(fogMaskChunks.keys()).sort();
	})()`);
	assert.strictEqual(keys.join(','), '0,0,0,1,1,0');
});

check('a moving brush sweeps the whole frame segment without gaps', () => {
	const swept = loadPage({ search: '?mode=freefly&seed=7&ffog=object' });
	swept.runFrames(1, 16);
	const result = get(swept, `(() => {
		fogMaskReset();
		fogMaskFrame = 1;
		fogClearedCount = 1;
		fogDiscMoving[0] = 7; fogDiscSteps[0] = 1;
		fogDiscCleared[0] = 100; fogDiscCleared[1] = 100; fogDiscCleared[2] = 40;
		fogMaskStampCurrent();
		fogMaskFrame++;
		fogDiscSteps[0] = 2; fogDiscCleared[0] = 1100;
		fogMaskStampCurrent();
		return { middle: fogMaskChunks.has('2,0'), end: fogMaskChunks.has('5,0'),
			id: fogMaskPreviousMoving[0], count: fogMaskPreviousMovingCount };
	})()`);
	assert.strictEqual(result.middle, true, 'the midpoint is cleared, not just the two frame endpoints');
	assert.strictEqual(result.end, true, 'the new endpoint is cleared');
	assert.strictEqual(result.id, 7, 'the moving source identity survives');
	assert.strictEqual(result.count, 1);
});

check('a reset flight counter does not join a new spawn to the old flight', () => {
	const spawned = loadPage({ search: '?mode=freefly&seed=7&ffog=object&ffr=60' });
	spawned.runFrames(1, 16);
	const result = get(spawned, `(() => {
		practiceFogSat = false;
		cargoSim.status = STATUS_FLYING; cargoSim.liveSteps = 10;
		cargoSim.cargo.x = -9900; cargoSim.cargo.y = -9900;
		collectPracticeFogDiscs(null);
		fogMaskReset(); fogMaskFrame = 1; fogMaskStampCurrent();
		/* openSpaceStartFlight can replace the absolute position and reset the
		 * counter without an intervening rendered idle frame. */
		cargoSim.liveSteps = 0; cargoSim.cargo.x = -4900;
		fogMaskFrame++; collectPracticeFogDiscs(null); fogMaskStampCurrent();
		return { middle: fogMaskChunks.has('-38,-50'), end: fogMaskChunks.has('-25,-50'),
			steps: fogDiscSteps[0], moving: fogDiscMoving[0] };
	})()`);
	assert.strictEqual(result.middle, false, 'a new spawn is not joined to the previous flight');
	assert.strictEqual(result.end, true, 'the new spawn disc is cleared');
	assert.strictEqual(result.steps, 0, 'the collector supplies the reset counter');
	assert.strictEqual(result.moving, 0, 'the new spawn is still a flying source');
});

check('a same-step relocation stamps the endpoint without a corridor', () => {
	const sought = loadPage({ search: '?mode=freefly&seed=7&ffog=object' });
	sought.runFrames(1, 16);
	const result = get(sought, `(() => {
		fogMaskReset();
		fogMaskFrame = 1;
		fogClearedCount = 1;
		fogDiscMoving[0] = 4; fogDiscSteps[0] = 10;
		fogDiscCleared[0] = 100; fogDiscCleared[1] = 100; fogDiscCleared[2] = 40;
		fogMaskStampCurrent();
		fogMaskFrame++;
		/* A seek/placement can change x while liveSteps stays exactly equal. */
		fogDiscCleared[0] = 5000;
		fogMaskStampCurrent();
		return { middle: fogMaskChunks.has('12,0'), end: fogMaskChunks.has('25,0'),
			steps: fogMaskPreviousMoving[4] };
	})()`);
	assert.strictEqual(result.middle, false, 'a same-step jump is not a flown segment');
	assert.strictEqual(result.end, true, 'the sought endpoint is still cleared');
	assert.strictEqual(result.steps, 10, 'the new sample becomes the next boundary');
});

check('a periodic seam sweep follows the short wrapped segment', () => {
	const wrapped = loadPage({ search: '?mode=freefly&seed=7&fft=1&ffog=object' });
	wrapped.runFrames(1, 16);
	const result = get(wrapped, `(() => {
		fogMaskReset();
		fogMaskFrame = 1;
		fogClearedCount = 1;
		fogDiscMoving[0] = 9; fogDiscSteps[0] = 1;
		fogDiscCleared[0] = tradeSim.worldW - 20; fogDiscCleared[1] = 500; fogDiscCleared[2] = 40;
		fogMaskStampCurrent();
		fogMaskFrame++;
		fogDiscSteps[0] = 2; fogDiscCleared[0] = 20;
		fogMaskStampCurrent();
		return { middle: fogMaskChunks.has('8,2'), left: fogMaskChunks.has('15,2'),
			right: fogMaskChunks.has('0,2') };
	})()`);
	assert.strictEqual(result.middle, false, 'the seam does not paint across the world');
	assert.strictEqual(result.left, true, 'the left seam image is cleared');
	assert.strictEqual(result.right, true, 'the right seam image is cleared');
});

check('scripted evacuation does not invent a straight flown corridor', () => {
	const evac = loadPage({ search: '?mode=freefly&seed=7&ffog=object&ffr=60' });
	evac.runFrames(1, 16);
	const result = get(evac, `(() => {
		practiceFogSat = false;
		cargoSim.status = GravitySim.STATUS_IDLE;
		cargoSim.evacuationTrip = {};
		cargoSim.cargo.x = -9900; cargoSim.cargo.y = -9900;
		collectPracticeFogDiscs(fogPredMask);
		const ship = fogClearedCount - 1;
		const fixed = fogDiscMoving[ship];
		fogMaskReset(); fogMaskFrame = 1; fogMaskStampCurrent();
		cargoSim.cargo.x = -4900;
		fogMaskFrame++;
		collectPracticeFogDiscs(fogPredMask);
		fogMaskStampCurrent();
		return { fixed, middle: fogMaskChunks.has('-38,-50'),
			end: fogMaskChunks.has('-25,-50'), moving: fogMaskPreviousMovingCount };
	})()`);
	assert.strictEqual(result.fixed, -1, 'the tow is sampled as fixed geometry');
	assert.strictEqual(result.middle, false, 'a bent tow/placement is not replaced by a chord');
	assert.strictEqual(result.end, true, 'the current tow position is still cleared');
	assert.strictEqual(result.moving, 0, 'no flight sweep remains during evacuation');
});

check('landing and home-return placement do not paint a flown corridor', () => {
	const landed = loadPage({ search: '?mode=freefly&seed=7&ffog=object&ffr=60' });
	landed.runFrames(1, 16);
	const result = get(landed, `(() => {
		practiceFogRadius = 60;
		fogMaskReset();
		fogMaskFrame = 1;
		cargoSim.cargo.x = -9900; cargoSim.cargo.y = -9900;
		cargoSim.status = STATUS_FLYING;
		collectPracticeFogDiscs(fogPredMask);
		fogMaskStampCurrent();
		const before = fogMaskChunks.size;
		cargoSim.cargo.x = -4900; cargoSim.cargo.y = -9900;
		cargoSim.status = GravitySim.STATUS_IDLE;
		collectPracticeFogDiscs(fogPredMask);
		fogMaskFrame++;
		fogMaskStampCurrent();
		return { added: fogMaskChunks.size - before, middle: fogMaskChunks.has('-38,-50'),
			end: fogMaskChunks.has('-25,-50'), moving: fogMaskPreviousMovingCount,
			fixed: fogDiscMoving[fogClearedCount - 1] };
	})()`);
	assert.strictEqual(result.added, 1, 'only the landed disc adds a page');
	assert.strictEqual(result.middle, false, 'the placement jump leaves no corridor');
	assert.strictEqual(result.end, true, 'the landed position is still cleared');
	assert.strictEqual(result.moving, 0, 'no moving source remains while landed');
	assert.strictEqual(result.fixed, -1, 'the collector marks the landed disc as fixed');
});

check('fog-off and reordered ship ids cannot invent trajectory corridors', () => {
	const ids = loadPage({ search: '?mode=freefly&seed=7&ffog=object' });
	ids.runFrames(1, 16);
	const result = get(ids, `(() => {
		fogMaskReset();
		fogMaskFrame = 1;
		fogClearedCount = 2;
		fogDiscMoving[0] = 1; fogDiscMoving[1] = 2;
		fogDiscSteps[0] = 1; fogDiscSteps[1] = 1;
		fogDiscCleared[0] = 100; fogDiscCleared[1] = 100; fogDiscCleared[2] = 40;
		fogDiscCleared[3] = 1000; fogDiscCleared[4] = 100; fogDiscCleared[5] = 40;
		fogMaskStampCurrent();
		/* The roster order changes. Id 2 moves 1000→1100 and id 1 moves
		 * 100→200; matching by list position would paint the empty midpoint. */
		fogMaskFrame++;
		fogDiscMoving[0] = 2; fogDiscMoving[1] = 1;
		fogDiscSteps[0] = 2; fogDiscSteps[1] = 2;
		fogDiscCleared[0] = 1100; fogDiscCleared[1] = 100; fogDiscCleared[2] = 40;
		fogDiscCleared[3] = 200; fogDiscCleared[4] = 100; fogDiscCleared[5] = 40;
		fogMaskStampCurrent();
		const reorderedMiddle = fogMaskChunks.has('2,0');
		fogMaskSuspend();
		fogMaskFrame++;
		fogClearedCount = 1;
		fogDiscMoving[0] = 1; fogDiscSteps[0] = 3;
		fogDiscCleared[0] = 5000; fogDiscCleared[1] = 100; fogDiscCleared[2] = 40;
		fogMaskStampCurrent();
		return { reorderedMiddle, suspendedMiddle: fogMaskChunks.has('12,0'),
			suspendedEnd: fogMaskChunks.has('25,0') };
	})()`);
	assert.strictEqual(result.reorderedMiddle, false, 'ship identity, not list order, joins discs');
	assert.strictEqual(result.suspendedMiddle, false, 'no sweep crosses a fog-off gap');
	assert.strictEqual(result.suspendedEnd, true, 'the first disc after re-enabling is still stamped');
});

check('periodic seam images share one canonical mask history', () => {
	const wrapped = loadPage({ search: '?mode=freefly&seed=7&fft=1&ffog=object' });
	wrapped.runFrames(1, 16);
	const result = get(wrapped, `(() => {
		fogMaskReset();
		fogMaskStamp(-100, 500, 150, false);
		const before = fogMaskChunks.size;
		const keys = Array.from(fogMaskChunks.keys());
		fogMaskStamp(tradeSim.worldW - 100, 500, 150, false);
		return { before, after: fogMaskChunks.size, keys,
			columns: tradeSim.worldW / FOG_MASK_CHUNK };
	})()`);
	assert.ok(result.before > 1, 'the seam brush covers several pages');
	assert.strictEqual(result.after, result.before, 'the wrapped image adds no duplicate pages');
	for (const key of result.keys) {
		const cx = Number(key.split(',')[0]);
		assert.ok(cx >= 0 && cx < result.columns, 'canonical page key ' + key);
	}
});

check('resetting practice reveals starts a fresh noise mask', () => {
	const reset = loadPage({ search: '?mode=freefly&seed=7&ffog=object' });
	reset.runFrames(1, 16);
	const result = get(reset, `(() => {
		fogMaskChunk(50, 50, false);
		const owner = practiceFogKnown;
		resetPracticeFog();
		syncFogView(true);
		drawFogNoise(1000);
		return { freshArray: practiceFogKnown !== owner,
			ownerTracked: fogMaskRevealOwner === practiceFogKnown,
			oldChunk: fogMaskChunks.has('50,50') };
	})()`);
	assert.strictEqual(result.freshArray, true, 'the reset replaces the reveal array');
	assert.strictEqual(result.ownerTracked, true, 'the noise mask tracks the replacement array');
	assert.strictEqual(result.oldChunk, false, 'the previous painted history is not reused');
});

check('fog mask replacement and in-place reveals invalidate the scene', () => {
	const masked = loadPage({ search: '?mode=freefly&seed=7' });
	masked.runFrames(1, 16);
	const result = get(masked, `(() => {
		const first = new Uint8Array(PLANETS);
		const second = new Uint8Array(PLANETS);
		first[0] = 1;
		second[0] = 1;
		scene.setFogMask(first);
		scene.setFogMask(second);
		second[0] = 0;
		second[1] = 1;
		const replaced = [OrbitScene.planetInPlay(0), OrbitScene.planetInPlay(1)];
		scene.setStill(true);
		scene.paintFrame(1000);
		const before = scene.paints();
		second[0] = 1;
		scene.setFogMask(second);
		scene.paintFrame(1016);
		return { replaced, repainted: scene.paints() > before };
	})()`);
	assert.strictEqual(result.replaced[0], false, 'the replacement hides its first body');
	assert.strictEqual(result.replaced[1], true, 'the scene reads the replacement array');
	assert.strictEqual(result.repainted, true, 'an in-place reveal repaints a still frame');
});

check('the fog row remembers its state across a plain reload', () => {
	const shared = {};
	const first = loadPage({ search: '?mode=freefly&seed=7', storage: shared });
	first.runFrames(1, 16);
	first.choose('ffFogObj');
	first.choose('ffFogSat');
	first.choose('ffFogRefog');
	first.runFrames(1, 16);
	assert.strictEqual(get(first, 'practiceFogMode'), 'object', 'the toggle took');
	assert.strictEqual(get(first, 'practiceFogSat'), true, 'the satellite took');
	assert.strictEqual(get(first, 'fogRefogOn'), true, 'the re-fog took');
	const again = loadPage({ search: '?mode=freefly&seed=7', storage: shared });
	again.runFrames(2, 16);
	assert.strictEqual(get(again, 'practiceFogMode'), 'object', 'mode restored from storage');
	assert.strictEqual(get(again, 'practiceFogSat'), true, 'satellite restored from storage');
	assert.strictEqual(get(again, 'fogRefogOn'), true, 're-fog restored from storage');
	assert.strictEqual(get(again, 'practiceFogRadius'), get(first, 'practiceFogRadius'),
		'radius restored too');
});

console.log('FREE FLY FOG TEST OK · ' + passed + ' checks');
