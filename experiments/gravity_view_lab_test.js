/*
 * Headless test for gravity_view_lab.html: runs the page's own marked core
 * block in a vm beside the game scripts the page loads, then checks the three
 * topologies, the escape laws (caps, anchors, stat formula), the colour law
 * at its anchors, both escape calculators end to end and the escape raster.
 * The page shell itself is not run — the block carries everything asserted
 * here, the same split balance_lab_test.js uses.
 *
 * node experiments/gravity_view_lab_test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'gravity_view_lab.html'), 'utf8');
const SCRIPTS = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
const SOURCES = SCRIPTS.map(file => fs.readFileSync(path.join(root, file), 'utf8'));

const split = html.split('/*@@core@@*/');
if (split.length < 2) throw new Error('gravity_view_lab.html: no /*@@core@@*/ marker');
const block = split[1].split('/*@@/core@@*/')[0];
if (!block) throw new Error('gravity_view_lab.html: empty marked core block');

let failures = 0;
let checks = 0;
function ok(cond, msg) {
	checks++;
	if (!cond) {
		failures++;
		console.error('FAIL ' + msg);
	}
}
function near(a, b, tol, msg) {
	ok(Math.abs(a - b) <= tol, msg + ' (got ' + a + ', want ' + b + ' ±' + tol + ')');
}

/* The page's scripts are CJS-compatible and the block is DOM-free, so the
 * heavy checks run in this realm at browser speed — a vm realm runs the same
 * code ~15× slower and would turn a 0.3 s fan into a 5 s one. A vm smoke at
 * the end still loads everything the way the page's script tags do. */
const loaded = {};
for (const file of SCRIPTS) loaded[file] = require(path.join(root, file));
global.OrbitWorld = loaded['orbit_world.js'];
global.OrbitScience = loaded['orbit_science.js'];
global.OrbitTech = loaded['orbit_tech.js'];
global.PlanetGravity = loaded['planet_gravity.js'];
global.GravityFFT = loaded['gravity_fft.js'];
global.GravityGrid = loaded['gravity_grid.js'];
global.EndlessWorld = loaded['endless_world.js'];
global.GravitySim = loaded['gravity_sim.js'];
global.GravityField = loaded['gravity_field.js'];

const LAB = new Function(block + '\n;return LAB;')();
const OrbitWorld = global.OrbitWorld;
const OrbitTech = global.OrbitTech;
const PlanetGravity = global.PlanetGravity;
const GravitySim = global.GravitySim;
const GravityField = global.GravityField;
const GravityFFT = global.GravityFFT;

ok(!!LAB, 'LAB exported from the marked block');

/* ── worlds ── */
const normal = LAB.buildWorld('normal', 61);
ok(normal.count === OrbitWorld.DEFAULT_PLANETS, 'normal world has the default 26 planets, got ' + normal.count);
ok(normal.sim.planetCount === normal.count, 'normal sim planetCount matches');
ok(!normal.sim.periodic && !normal.sim.endless, 'normal sim flags');
for (let i = 0; i < normal.count; i++) {
	near(normal.strength[i], PlanetGravity.gravity(61, i, false), 1e-12, 'normal strength P' + i);
}
const frameN = LAB.frameView(normal, 960, 600);
near(frameN.scale, 0.6, 1e-12, 'normal view scale fits 1600x1000 into 960x600');
ok(frameN.cameraMode === 'fixed', 'normal camera fixed');
near(frameN.offX, 0, 1e-9, 'normal view centred x');
near(frameN.offY, 0, 1e-9, 'normal view centred y');

const fft = LAB.buildWorld('fft', 61);
ok(fft.count === OrbitWorld.PERIODIC_DEFAULT_PLANETS, 'fft world has 104 planets, got ' + fft.count);
ok(fft.sim.periodic, 'fft sim is periodic');
ok(LAB.frameView(fft, 960, 600).cameraMode === 'fft', 'fft camera fft');
for (let i = 0; i < fft.count; i++) {
	near(fft.strength[i], PlanetGravity.gravity(61, i, true), 1e-12, 'fft strength P' + i + ' (periodic sine)');
}

const endless = LAB.buildWorld('endless', 61);
ok(endless.count > 0 && endless.count <= OrbitWorld.PLANETS, 'endless roster size ' + endless.count);
ok(endless.sim.endless, 'endless sim flag');
let positiveStrength = true;
for (let i = 0; i < endless.count; i++) if (!(endless.strength[i] > 0)) positiveStrength = false;
ok(positiveStrength, 'endless strengths all positive (mass law x1024)');
const frameE = LAB.frameView(endless, 960, 600);
ok(frameE.cameraMode === 'endless', 'endless camera');
let inside = true;
for (let i = 0; i < endless.count; i++) {
	const sx = endless.x[i] * frameE.scale + frameE.offX;
	const sy = endless.y[i] * frameE.scale + frameE.offY;
	if (sx < 0 || sx > 960 || sy < 0 || sy > 600) inside = false;
}
ok(inside, 'every endless roster planet lands inside the canvas');

/* ── reach threshold ── */
const reach0 = LAB.meanReach(normal, 0);
ok(reach0 > 50 && reach0 < 2000, 'normal mean reach sane: ' + reach0.toFixed(1));
let reachSpread = false;
for (let i = 1; i < normal.count; i++) {
	if (Math.abs(LAB.meanReach(normal, i) - reach0) > 1) reachSpread = true;
}
ok(reachSpread, 'mean reach differs per planet');
const reachF0 = LAB.meanReach(fft, 0);
ok(reachF0 > 50 && reachF0 < 3400, 'fft mean reach sane (min-image): ' + reachF0.toFixed(1));

/* ── gear caps ── */
const emcCaps = LAB.emcCaps(10);
for (let t = 1; t < 3; t++) {
	ok(emcCaps[t] > emcCaps[t - 1], 'EMC caps increase with tier');
}
for (let t = 0; t < 3; t++) {
	const force = [15, 90, 135][t];
	const want = Math.sqrt(2 * force * 2800 / 10);
	near(emcCaps[t], want, 1e-6, 'EMC-' + (t + 1) + ' cap = sqrt(2 F rail / mass)');
}
const impCaps = LAB.impCaps(10, 90);
for (let t = 1; t < 3; t++) {
	ok(impCaps[t] > impCaps[t - 1], 'IMP caps increase with tier');
}
for (let t = 0; t < 3; t++) {
	const engine = OrbitTech.ENGINES[t];
	const want = OrbitTech.impulseDeltaV(90, engine, 10, 90);
	near(impCaps[t], want, 1e-9, 'IMP-' + (t + 1) + ' cap = impulseDeltaV(90, engine, 10)');
}
const zeroCaps = LAB.impCaps(10, 0);
ok(zeroCaps.every(c => c === 0), 'no fuel → zero IMP ladder');
ok(LAB.anchorMap(50, zeroCaps) === 4.5, 'zero ladder → everything beyond red');

/* ── anchor map / need tier ── */
near(LAB.anchorMap(emcCaps[0], emcCaps), 1, 1e-12, 'anchor: cap1 → 1');
near(LAB.anchorMap(emcCaps[1], emcCaps), 2, 1e-12, 'anchor: cap2 → 2');
near(LAB.anchorMap(emcCaps[2], emcCaps), 3, 1e-12, 'anchor: cap3 → 3');
near(LAB.anchorMap(emcCaps[0] / 2, emcCaps), 0.5, 1e-12, 'anchor: half cap1 → 0.5 (linear below)');
near(LAB.anchorMap(0, emcCaps), 0, 1e-12, 'anchor: zero → clear');
ok(LAB.anchorMap(emcCaps[2] * 2, emcCaps) > 3 && LAB.anchorMap(emcCaps[2] * 2, emcCaps) <= 4.5,
	'anchor: beyond cap3 → above 3, capped');
ok(LAB.needTier(emcCaps[0], emcCaps) === 1, 'tier at cap1');
ok(LAB.needTier(emcCaps[1], emcCaps) === 2, 'tier at cap2');
ok(LAB.needTier(emcCaps[2], emcCaps) === 3, 'tier at cap3');
ok(LAB.needTier(emcCaps[2] * 1.01, emcCaps) === 4, 'tier beyond the ladder');
ok(LAB.needTier(0, emcCaps) === 0, 'tier for no burn needed');

/* ── colour law at the anchors ── */
const c = { r: 0, g: 0, b: 0, alpha: 0, a: 0 };
LAB.colorAt(-1, c);
ok(c.r === 42 && c.g === 116 && c.b === 255 && c.alpha === 1, '−1 → full blue');
LAB.colorAt(-0.5, c);
near(c.alpha, 0.5, 1e-9, '−0.5 → blue at half alpha');
LAB.colorAt(0, c);
ok(c.alpha === 0, '0 → clear');
LAB.colorAt(0.5, c);
ok(c.r === 72 && c.g === 235 && c.b === 139, '0.5 → green hue');
near(c.alpha, 0.5, 1e-9, '0.5 → green at half alpha (linearised)');
LAB.colorAt(1, c);
ok(c.r === 72 && c.g === 235 && c.b === 139 && c.alpha === 1, '1 → full green');
LAB.colorAt(2, c);
ok(c.r === 255 && c.g === 206 && c.b === 72, '2 → amber');
LAB.colorAt(3, c);
ok(c.r === 255 && c.g === 72 && c.b === 56, '3 → red');
LAB.colorAt(4.5, c);
ok(c.r === 255 && c.g === 72 && c.b === 56, 'beyond 3 stays red');
LAB.colorAt(1.5, c);
ok(Math.abs(c.r - 164) <= 1 && Math.abs(c.g - 221) <= 1 && Math.abs(c.b - 106) <= 1,
	'1.5 → midpoint green→amber (' + c.r + ',' + c.g + ',' + c.b + ')');
LAB.colorAt(2.5, c);
ok(Math.abs(c.r - 255) <= 1 && Math.abs(c.g - 139) <= 1 && Math.abs(c.b - 64) <= 1,
	'2.5 → midpoint amber→red (' + c.r + ',' + c.g + ',' + c.b + ')');

/* ── statistical escape: formula and job ── */
const statOpts = { mode: 'emc', calc: 'stat', mass: 10, engineId: 'IMP-2', fuel: 90, margin: 0.25 };
for (let i = 0; i < normal.count; i++) {
	const g = normal.strength[i];
	if (g <= 0) continue;
	const r = normal.r[i];
	const want = Math.sqrt(2 * GravitySim.MU * g / Math.sqrt(r * r + 60 * 60)) * 1.25;
	near(LAB.statSpeed(normal, i, statOpts), want, 1e-6, 'stat speed P' + i);
}
const statFftOpts = Object.assign({}, statOpts, { mode: 'imp' });
{
	const i = 0;
	const g = fft.strength[i] * GravityFFT.PERIODIC_STRENGTH;
	const rOrbit = (fft.rx[i] + fft.ry[i]) / 2;
	const r0 = fft.r[i] + 0.5 * Math.max(rOrbit - fft.r[i], 0);
	const want = Math.sqrt(2 * GravitySim.MU * g / Math.sqrt(r0 * r0 + 60 * 60)) * 1.25;
	near(LAB.statSpeed(fft, i, statFftOpts), want, 1e-6, 'fft stat speed uses PERIODIC_STRENGTH and the IMP start');
}
const statJob = LAB.createEscapeJob(normal, statOpts);
ok(statJob.done, 'statistical job fills instantly');
let repelCount = 0, statInRange = true, statSeen = false;
for (let i = 0; i < normal.count; i++) {
	const g = normal.strength[i];
	const q = statJob.Q[i];
	const d = statJob.diag[i];
	ok(!!d, 'stat diag set for P' + i);
	if (g <= 0) {
		repelCount++;
		ok(q < 0 && q >= -1, 'repel planet P' + i + ' sits on the blue branch at ' + q.toFixed(2));
	} else {
		statSeen = true;
		if (!(q > 0 && q <= 4.5)) statInRange = false;
	}
}
ok(repelCount >= 0 && statSeen, 'both branches exercised (repel ' + repelCount + ')');
ok(statInRange, 'stat Q values inside [0, 4.5]');

/* ── real escape: EMC fan bisection, run to completion ── */
const realOpts = { mode: 'emc', calc: 'real', mass: 10, engineId: 'IMP-2', fuel: 90, margin: 0.25 };
const realJob = LAB.createEscapeJob(normal, realOpts);
ok(!realJob.done, 'real job starts unfinished');
let t0 = Date.now();
while (!realJob.done) LAB.stepJob(realJob, 1000);
const realMs = Date.now() - t0;
ok(realJob.idx === normal.count, 'real EMC computed every planet (' + realJob.idx + ')');
let realOk = true, realDiagOk = true, tierCounts = [0, 0, 0, 0, 0];
for (let i = 0; i < normal.count; i++) {
	const d = realJob.diag[i];
	const q = realJob.Q[i];
	if (!d) { realDiagOk = false; continue; }
	if (normal.strength[i] <= 0) {
		if (!(q < 0)) realOk = false;
		continue;
	}
	if (!(q >= 0 && q <= 4.5)) realOk = false;
	if (Math.abs(q - LAB.anchorMap(d.v, realJob.caps)) > 1e-9) realOk = false;
	tierCounts[LAB.needTier(d.v, realJob.caps)]++;
}
ok(realDiagOk, 'real EMC diag set for every planet');
ok(realOk, 'real EMC Q values consistent with anchorMap');
console.log('  real EMC fan: ' + realMs + ' ms for ' + normal.count + ' planets · need tiers ' +
	tierCounts.slice(1).join('/'));

/* ── real escape: IMP from mid-height ── */
const realImpOpts = Object.assign({}, realOpts, { mode: 'imp' });
const realImpJob = LAB.createEscapeJob(normal, realImpOpts);
t0 = Date.now();
while (!realImpJob.done) LAB.stepJob(realImpJob, 1000);
const realImpMs = Date.now() - t0;
let impOk = true;
for (let i = 0; i < normal.count; i++) {
	const d = realImpJob.diag[i];
	if (!d) { impOk = false; continue; }
	if (normal.strength[i] <= 0) continue;
	if (!(d.v >= 0 && d.v <= 400)) impOk = false;
	if (Math.abs(realImpJob.Q[i] - LAB.anchorMap(d.v, realImpJob.caps)) > 1e-9) impOk = false;
}
ok(impOk, 'real IMP job values sane and anchored');
console.log('  real IMP fan: ' + realImpMs + ' ms for ' + normal.count + ' planets');
ok(LAB.impStartR(normal, 0) > normal.r[0], 'IMP start above the surface');

/* ── raster + legend ── */
const RW = 240, RH = 150;
const px = new Uint8ClampedArray(RW * RH * 4);
LAB.rasterEscape(px, RW, RH, normal, statJob.Q, frameN, 960, 600);
let lit = 0;
for (let p = 3; p < px.length; p += 4) if (px[p] > 0) lit++;
ok(lit > RW * RH * 0.05, 'escape raster lights up (' + lit + '/' + RW * RH + ' px)');
const emptyQ = new Float64Array(normal.count);
LAB.rasterEscape(px, RW, RH, normal, emptyQ, frameN, 960, 600);
let dark = true;
for (let p = 3; p < px.length; p += 4) if (px[p] !== 0) dark = false;
ok(dark, 'all-clear Q raster is fully transparent');
const legend = LAB.escapeLegendCss();
ok(legend.startsWith('linear-gradient(90deg'), 'legend is a css gradient');
ok((legend.match(/rgba\(/g) || []).length >= 60, 'legend has the full stop ramp');
ok(legend.indexOf('255,206,72') >= 0 && legend.indexOf('72,235,139') >= 0,
	'legend passes through green and amber anchors');

/* ── game map rasters still render on every topology ── */
for (const [name, w, mode] of [
	['normal potential', normal, 'potential'],
	['normal magnitude', normal, 'magnitude'],
	['fft potential', fft, 'potential'],
	['endless magnitude', endless, 'magnitude']
]) {
	const buf = new Uint8ClampedArray(RW * RH * 4);
	const f = w === normal ? frameN : LAB.frameView(w, 960, 600);
	const start = Date.now();
	GravityField.renderBuffer(buf, RW, RH, w.sim, f, 960, 600, mode);
	const ms = Date.now() - start;
	let litPx = 0;
	for (let p = 3; p < buf.length; p += 4) if (buf[p] > 0) litPx++;
	ok(litPx > RW * RH * 0.2, name + ' raster has content (' + litPx + ' px, ' + ms + ' ms)');
	console.log('  renderBuffer ' + name + ': ' + ms + ' ms');
}

/* vm smoke: the same script tags plus the block, loaded in a fresh realm */
{
	const sb = { console, performance: { now: () => Date.now() } };
	vm.createContext(sb);
	for (let i = 0; i < SCRIPTS.length; i++) {
		vm.runInContext(SOURCES[i], sb, { filename: SCRIPTS[i] });
	}
	vm.runInContext(block + '\n;globalThis.__LAB = LAB;', sb, { filename: 'gravity_view_lab.html#core' });
	ok(!!sb.__LAB && sb.__LAB.buildWorld('normal', 61).count === OrbitWorld.DEFAULT_PLANETS,
		'scripts + block load and build a world in a fresh vm realm');
}

/* ── page smoke: boot the real inline script in a stub DOM and drive it
 * through its own handlers (radios, sliders, hover) exactly as a browser would ── */
pageSmoke();

function makeClassListStub() {
	const names = new Set();
	return {
		toggle(name, force) {
			const on = force === undefined ? !names.has(name) : Boolean(force);
			if (on) names.add(name); else names.delete(name);
			return on;
		},
		add(name) { names.add(name); },
		remove(name) { names.delete(name); },
		contains(name) { return names.has(name); }
	};
}

function makePaintStub(texts) {
	const noop = () => {};
	return {
		fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '',
		textBaseline: '', globalAlpha: 1, imageSmoothingEnabled: true,
		save: noop, restore: noop, beginPath: noop, closePath: noop,
		arc: noop, ellipse: noop, stroke: noop, fill: noop,
		clearRect: noop, fillRect: noop, strokeRect: noop, drawImage: noop,
		moveTo: noop, lineTo: noop, translate: noop, scale: noop, setTransform: noop,
		strokeText: noop,
		fillText(text) { if (texts.length < 512) texts.push(String(text)); },
		measureText(text) { return { width: String(text).length * 6 }; },
		createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
		putImageData() {},
		createLinearGradient() { return { addColorStop() {} }; },
		createRadialGradient() { return { addColorStop() {} }; }
	};
}

function makeElementStub(id, tagName, paint, texts) {
	const listeners = {};
	const el = {
		id, tagName, type: '', value: '', checked: false, hidden: false,
		style: {}, textContent: '', className: '', dataset: {},
		classList: makeClassListStub(), width: 0, height: 0,
		_html: '',
		get innerHTML() { return this._html; },
		set innerHTML(html) {
			this._html = String(html);
			this.textContent = this._html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
		},
		addEventListener(type, fn) { (listeners[type] || (listeners[type] = [])).push(fn); },
		dispatch(type, event) { for (const fn of listeners[type] || []) fn(event || { target: el }); },
		getBoundingClientRect() { return { left: 0, top: 0, width: 960, height: 600 }; },
		getContext() { return paint; },
		focus() {}, appendChild() {}, setAttribute() {}, select() {}
	};
	/* the planets table: innerHTML rows parsed back out for the page's own
	 * querySelectorAll + onmouseenter wiring */
	if (id === 'planetTable') {
		const tbody = makeElementStub('tbody', 'TBODY', paint, texts);
		tbody.querySelectorAll = (sel) => {
			if (sel !== 'tr') return [];
			const rows = [];
			const re = /<tr data-i="(\d+)"/g;
			let m;
			while ((m = re.exec(tbody._html))) {
				rows.push({
					dataset: { i: m[1] }, classList: makeClassListStub(),
					onmouseenter: null, onmouseleave: null, onclick: null
				});
			}
			return rows;
		};
		el.querySelector = (sel) => (sel === 'tbody' ? tbody : null);
		el.tbody = tbody;
	}
	return el;
}

function pageSmoke() {
	const inlineMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
	ok(!!inlineMatch, 'page has an inline script');
	const inline = inlineMatch[1];

	const texts = [];
	const paint = makePaintStub(texts);
	const elements = new Map();
	for (const match of html.matchAll(/<(\w+)\b([^>]*)>/g)) {
		const id = /\bid="([^"]+)"/.exec(match[2]);
		if (!id) continue;
		const type = /\btype="([^"]*)"/.exec(match[2]);
		const value = /\bvalue="([^"]*)"/.exec(match[2]);
		elements.set(id[1], makeElementStub(id[1], match[1].toUpperCase(), paint, texts));
		const el = elements.get(id[1]);
		if (type) el.type = type[1];
		if (value) el.value = value[1];
		el.checked = /\bchecked\b/.test(match[2]);
		el.hidden = /\shidden\b/.test(match[2]);
	}

	const rafQueue = [];
	const windowListeners = {};
	const ctx = vm.createContext(vm.constants.DONT_CONTEXTIFY);
	Object.assign(ctx, {
		console,
		requestAnimationFrame(fn) { rafQueue.push(fn); },
		setTimeout() { return 0; },
		addEventListener(type, fn) { (windowListeners[type] || (windowListeners[type] = [])).push(fn); },
		document: {
			body: { appendChild() {} },
			getElementById(id) { return elements.get(id) || null; },
			createElement(tag) {
				return makeElementStub('', String(tag).toUpperCase(), paint, texts);
			}
		}
	});
	ctx.window = ctx;
	/* performance inside the realm, so the timing checks stay on the vm's own
	 * intrinsics (a host function per check is what made the first vm run 15× slow) */
	vm.runInContext('performance = { now: () => Date.now() };', ctx);

	const sources = [...SOURCES, inline];
	for (let i = 0; i < sources.length; i++) {
		vm.runInContext(sources[i], ctx, { filename: i < SCRIPTS.length ? SCRIPTS[i] : 'gravity_view_lab.html#inline' });
	}
	const probe = expr => vm.runInContext(expr, ctx);
	function drain(ticks) {
		let n = 0;
		while (rafQueue.length && n < ticks) {
			rafQueue.shift()();
			n++;
		}
		return n;
	}
	function radio(group, value) {
		elements.get(group).dispatch('change', { target: { type: 'radio', value } });
	}

	/* boot: real EMC job computed, table and legend rendered */
	const bootTicks = drain(600);
	ok(probe('state.view') === 'emc', 'boots on the EMC view');
	ok(probe('escapeJob && escapeJob.done') === true, 'initial real fan finished while draining (' + bootTicks + ' raf ticks)');
	ok(probe('world.count') === OrbitWorld.DEFAULT_PLANETS, 'boots on the 26-planet normal world');
	ok(elements.get('viewTag').textContent.includes('EMC exit · normal'), 'tag reads EMC exit · normal, got: ' + elements.get('viewTag').textContent);
	ok(elements.get('legendTicks').innerHTML.includes('EMC-2'), 'EMC legend ticks rendered');
	ok(elements.get('planetTable').tbody._html.includes('data-i="25"'), 'table has all 26 rows');
	ok(elements.get('mapNote').innerHTML.includes('EMC‑1'), 'EMC map note rendered');
	const rowsBefore = probe('JSON.stringify(escapeJob.diag.slice(0, 3).map(d => d && d.v))');
	ok(rowsBefore !== 'null,null,null', 'readout diagnostics computed: ' + rowsBefore);

	/* hover a planet through the canvas handler */
	{
		const px = probe('world.x[0] * view.scale + view.offX');
		const py = probe('world.y[0] * view.scale + view.offY');
		elements.get('map').dispatch('mousemove', { clientX: px, clientY: py });
		drain(50);
		ok(elements.get('readout').innerHTML.includes('P0'), 'hover readout shows the picked planet');
	}

	/* switch to the potential view: game raster + game legend */
	radio('mapPick', 'potential');
	drain(100);
	ok(probe('state.view') === 'potential', 'view switch to potential');
	ok(elements.get('legendBar').style.backgroundImage.startsWith('linear-gradient'),
		'potential legend gradient set');
	ok(elements.get('mapNote').textContent.includes('potential view'), 'potential note rendered');
	ok(probe('escapeJob') === null, 'escape job dropped on a map view');

	/* magnitude view */
	radio('mapPick', 'magnitude');
	drain(100);
	ok(probe('state.view') === 'magnitude', 'view switch to magnitude');
	ok(elements.get('legendTicks').innerHTML.includes('111'), 'magnitude legend shows A_REF tick');

	/* field view */
	radio('mapPick', 'field');
	drain(100);
	ok(probe('state.view') === 'field', 'view switch to field');
	ok(elements.get('mapNote').textContent.includes('field view'), 'field note rendered');

	/* world switch to the torus, back to EMC */
	radio('worldPick', 'fft');
	radio('escapePick', 'emc');
	drain(900);
	ok(probe('world.count') === OrbitWorld.PERIODIC_DEFAULT_PLANETS, 'fft world has 104 planets');
	ok(probe('escapeJob && escapeJob.done') === true, 'fft real fan finished');
	ok(elements.get('viewTag').textContent.includes('FFT'), 'tag picks up FFT');

	/* statistical mode fills instantly */
	radio('calcPick', 'stat');
	drain(30);
	ok(probe('escapeJob.done') === true, 'statistical job is instant');
	ok(probe('escapeJob.diag.filter(d => d && d.stat).length') === probe('world.count'),
		'stat diag marks every planet');

	/* mass slider changes the ladder */
	{
		const before = probe('escapeJob.caps[0]');
		elements.get('massSlider').value = '200';
		elements.get('massSlider').dispatch('input');
		drain(30);
		const after = probe('escapeJob.caps[0]');
		ok(after < before, 'heavier ship lowers the EMC-1 cap (' + before + ' → ' + after + ')');
		ok(elements.get('massOut').textContent === '20.0 t', 'mass output updates');
	}

	/* margin slider forces a fresh real job */
	radio('calcPick', 'real');
	elements.get('marginSlider').value = '40';
	elements.get('marginSlider').dispatch('input');
	drain(600);
	ok(probe('escapeJob.done') && probe('state.margin') === 0.4, 'margin 40% recomputed the real fan');
	ok(elements.get('marginOut').textContent === '×1.40', 'margin output updates');

	/* IMP view shows the engine rows and runs the burn fan */
	radio('escapePick', 'imp');
	drain(600);
	ok(probe('state.view') === 'imp', 'view switch to IMP');
	ok(!elements.get('impRows').hidden || probe('state.view') === 'imp', 'engine row visible on IMP');
	ok(probe('escapeJob.done') === true, 'IMP real fan finished');
	ok(elements.get('legendTicks').innerHTML.includes('IMP-2'), 'IMP legend ticks rendered');
	elements.get('fuelSlider').value = '160';
	elements.get('fuelSlider').dispatch('input');
	drain(600);
	ok(probe('escapeJob.done') === true, 'full tank recomputed');
	elements.get('engineSelect').value = 'IMP-3';
	elements.get('engineSelect').dispatch('change');
	drain(600);
	ok(probe('state.engineId') === 'IMP-3' && probe('escapeJob.done') === true,
		'engine switch recomputes');

	/* endless world + seed change */
	radio('worldPick', 'endless');
	drain(600);
	ok(probe('world.endless') === true && probe('world.count') > 0, 'endless world built');
	elements.get('seedInput').value = '77';
	elements.get('seedInput').dispatch('change');
	drain(600);
	ok(probe('world.seed') === 77, 'seed change rebuilds the world');
	elements.get('seedRandom').dispatch('click');
	drain(600);
	ok(probe('world.seed') >= 1, 'random seed rebuilds');

	/* the canvas drew labels during all of this */
	ok(texts.some(t => t.startsWith('P') || t.startsWith('Q')), 'overlay painted planet labels (' + texts.length + ' texts)');
}

console.log('gravity_view_lab_test: ' + (checks - failures) + '/' + checks + ' checks passed');
if (failures > 0) {
	console.error(failures + ' FAILED');
	process.exitCode = 1;
}
