/*
 * tools/noise-white-settings.html benchmark + checks: runs the page's own
 * script in the host realm (the same JIT path a browser uses) on
 * @napi-rs/canvas (skia, CPU rasterizer — no GPU) and reports the per-step
 * cost of every resolution, plus the correctness of the Whole-resolution
 * fixes and of the 3d-density probability feature:
 *
 *   pass      one settings change re-roll: total ms and how many builds it
 *             takes (sliced across builds so a slider drag never blocks a frame)
 *   churn     one steady animation step (upd % re-roll + tile put + re-tile)
 *   churn3d   the same with probability by 3d noise on
 *   composite fog rebuild + view blit
 *
 * Checks: flat lit fraction per resolution, Whole = canvas-shaped tile,
 * amp 0 ≡ flat (byte-identical field), dense vs rare regions of the 3d map,
 * drift speeds never set settingsDirty and only move the upd share of pixels,
 * settings apply at speed 0, a sliced pass ≡ one synchronous pass, the row
 * re-tile ≡ the old per-tile loop, the incremental composite ≡ the old 5-op
 * pipeline over a random event sequence, and non-persistent re-fog.
 *
 * Do not measure page scripts inside vm.runInContext: a global load through
 * the contextified sandbox (Math.random in a loop) costs ~11x the same code
 * in the host realm — see findings-pitfalls-skills.md.
 *
 * Run: node experiments/noise_tool_bench.js   (needs: npm install --no-save @napi-rs/canvas)
 */
'use strict';

const fs = require('fs');
const path = require('path');

let createCanvas;
try {
	({ createCanvas } = require('@napi-rs/canvas'));
} catch (err) {
	console.error('noise_tool_bench needs @napi-rs/canvas (prebuilt skia rasterizer):');
	console.error('  npm install --no-save @napi-rs/canvas');
	process.exit(1);
}

const HTML = fs.readFileSync(path.join(__dirname, '..', 'tools', 'noise-white-settings.html'), 'utf8');
const SCRIPT = /<script>([\s\S]*)<\/script>/.exec(HTML)[1];

function makeElement(tag, attrs) {
	if (tag === 'canvas') {
		const canvas = createCanvas(attrs.width || 300, attrs.height || 150);
		/* the page binds pointer handlers on the view canvas */
		const events = {};
		canvas.addEventListener = (type, fn) => { (events[type] = events[type] || []).push(fn); };
		canvas.removeEventListener = () => {};
		canvas.fire = (type, ev) => (events[type] || []).forEach(fn => fn(ev));
		canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 500 });
		canvas.style = {};
		return canvas;
	}
	const events = {};
	const el = {
		tagName: tag,
		textContent: '',
		innerHTML: '',
		children: [],
		_value: attrs.value || '',
		checked: Boolean(attrs.checked),
		disabled: false,
		style: {},
		classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
		appendChild(child) { this.children.push(child); return child; },
		insertAdjacentHTML() {},
		addEventListener(type, fn) { (events[type] = events[type] || []).push(fn); },
		removeEventListener() {},
		fire(type, ev) { (events[type] || []).forEach(fn => fn(ev)); },
		setAttribute() {},
		select() {}
	};
	Object.defineProperty(el, 'value', {
		get() { return this._value; },
		set(v) { this._value = String(v); }
	});
	return el;
}

/* the page script, run once per page in the host realm; the trailing return
 * hands the bench the script's own state (no second copy of the logic) */
const API = `
;return {
	buildNoise, composite, frame, stamp, resetMask,
	speedEl, probEl, updEl, resEl, cellEl, rgbEl, nonPersistEl,
	noise3dEl, seedEl, ampEl, scaleEl, spdXEl, spdYEl, spdZEl,
	presetSel, window,
	W, H,
	get tile() { return tile; },
	get nctx() { return nctx; },
	get fctx() { return fctx; },
	get vctx() { return vctx; },
	get mctx() { return mctx; },
	get scene() { return scene; },
	get mask() { return mask; },
	get noise() { return noise; },
	get fog() { return fog; },
	get settingsDirty() { return settingsDirty; },
	set settingsDirty(v) { settingsDirty = v; },
	get rolling() { return rolling; },
	get fogDirty() { return fogDirty; },
	set fogDirty(v) { fogDirty = v; },
	get n3ox() { return n3ox; },
	get n3oy() { return n3oy; },
	get n3oz() { return n3oz; },
	set fresh(v) { tileFresh = v; },
	set lastNoise(v) { lastNoiseTime = v; }
};`;

function loadPage() {
	const byId = new Map();
	for (const match of HTML.matchAll(/<(\w+)\b([^>]*)>/g)) {
		const attrs = match[2];
		const id = /\bid="([^"]+)"/.exec(attrs);
		if (!id) continue;
		const value = /\bvalue="([^"]*)"/.exec(attrs);
		const width = /\bwidth="(\d+)"/.exec(attrs);
		const height = /\bheight="(\d+)"/.exec(attrs);
		byId.set(id[1], makeElement(match[1], {
			value: value ? value[1] : '',
			checked: /\bchecked\b/.test(attrs),
			width: width ? Number(width[1]) : undefined,
			height: height ? Number(height[1]) : undefined
		}));
	}
	const events = {};
	const document = {
		getElementById(id) { return byId.get(id) || null; },
		createElement(tag) { return makeElement(tag, {}); },
		addEventListener(type, fn) { (events[type] = events[type] || []).push(fn); },
		removeEventListener() {},
		fire(type, ev) { (events[type] || []).forEach(fn => fn(ev)); },
		body: { appendChild() {}, removeChild() {} },
		execCommand() { return false; }
	};
	const window = {
		addEventListener(type, fn) { (events['window:' + type] = events['window:' + type] || []).push(fn); },
		removeEventListener() {},
		fire(type, ev) { (events['window:' + type] || []).forEach(fn => fn(ev)); },
		requestAnimationFrame() { return 1; },
		cancelAnimationFrame() {}
	};
	const navigator = { clipboard: { writeText() { return Promise.resolve(); } } };
	const build = new Function('document', 'window', 'navigator', 'requestAnimationFrame',
		'cancelAnimationFrame', 'setTimeout', 'clearTimeout', SCRIPT + API);
	return build(document, window, navigator, window.requestAnimationFrame,
		window.cancelAnimationFrame, setTimeout, clearTimeout);
}

function med(fn, reps = 40) {
	for (let i = 0; i < 10; i++) fn();
	const samples = [];
	for (let i = 0; i < reps; i++) {
		const t0 = process.hrtime.bigint();
		fn();
		samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
	}
	samples.sort((a, b) => a - b);
	return samples[samples.length >> 1];
}

const LABELS = ['8×8', '16×16', '32×32', '64×64', '128×128', '256×256', '512×512', 'Whole'];

// ---------------------------------------------------------------- timings

const page = loadPage();

function settingsPass() {
	page.settingsDirty = true;
	let builds = 0;
	do { page.buildNoise(); builds++; } while (page.rolling);
	return builds;
}

console.log('tools/noise-white-settings.html — cost by resolution (host realm, skia CPU, median ms)');
console.log('res       pass-total  builds     churn   churn3d  composite');
for (let res = 0; res < LABELS.length; res++) {
	page.resEl.value = String(res);
	settingsPass();                       // settle the re-cut tile first
	const runs = res >= 6 ? 8 : 20;
	let passMs = 0, builds = 0;
	const samples = [];
	for (let i = 0; i < runs; i++) {
		const t0 = process.hrtime.bigint();
		builds = settingsPass();
		samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
	}
	samples.sort((a, b) => a - b);
	passMs = samples[samples.length >> 1];
	const churn = med(() => page.buildNoise());
	page.noise3dEl.checked = true;
	page.ampEl.value = '100';
	settingsPass();
	const churn3d = med(() => page.buildNoise());
	page.noise3dEl.checked = false;
	settingsPass();
	const composite = med(() => { page.fogDirty = true; page.composite(); });
	console.log(
		LABELS[res].padEnd(11) +
		passMs.toFixed(2).padStart(10) +
		String(builds).padStart(9) +
		churn.toFixed(2).padStart(9) +
		churn3d.toFixed(2).padStart(9) +
		composite.toFixed(2).padStart(11)
	);
}

// ---------------------------------------------------------------- checks

let failed = 0;
function check(name, ok, detail) {
	console.log((ok ? '  ok   ' : '  FAIL ') + name + (detail ? '  — ' + detail : ''));
	if (!ok) failed++;
}
function litFraction(p) {
	const d = p.tile.img.data;
	let lit = 0;
	for (let i = 0; i < d.length; i += 4) if (d[i] > 0) lit++;
	return lit / (d.length / 4);
}
function fullPass(p) {
	p.settingsDirty = true;
	do { p.buildNoise(); } while (p.rolling);
}
function firstDiff(a, b) {
	if (a.length !== b.length) return -2;
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return i;
	return -1;
}
/* deterministic Math.random for reproducible field comparisons */
const realRandom = Math.random;
let lcg = 1;
function seedRandom(seed) {
	lcg = seed >>> 0 || 1;
	Math.random = () => {
		lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0;
		return lcg / 4294967296;
	};
}
function unseedRandom() { Math.random = realRandom; }

console.log('\nchecks:');

/* flat lit fraction and tile shape */
for (const res of [0, 3, 5, 7]) {
	seedRandom(1000 + res);
	const p = loadPage();
	p.resEl.value = String(res);
	fullPass(p);
	const frac = litFraction(p);
	/* small tiles are a small sample: allow 3 sigma around the target */
	const n = p.tile.w * p.tile.h;
	const tol = Math.max(0.01, 3 * Math.sqrt(0.31 * 0.69 / n));
	check('flat lit fraction ~ 31% at ' + LABELS[res], Math.abs(frac - 0.31) < tol,
		(frac * 100).toFixed(1) + '% (tol ±' + (tol * 100).toFixed(1) + ')');
	const whole = res === 7;
	check(LABELS[res] + ' tile ' + (whole ? 'is canvas-shaped 800×500' : 'is square'),
		whole ? (p.tile.w === 800 && p.tile.h === 500)
			: (p.tile.w === p.tile.h && p.tile.w === [8, 16, 32, 64, 128, 256, 512][res]),
		p.tile.w + '×' + p.tile.h);
	unseedRandom();
}

/* amp 0 with the 3d map on must reproduce the flat field byte for byte */
seedRandom(77);
{
	const flat = loadPage();
	fullPass(flat);
	const flatField = Uint8ClampedArray.from(flat.tile.img.data);
	seedRandom(77);
	const n3 = loadPage();
	n3.noise3dEl.checked = true;
	n3.ampEl.value = '0';
	fullPass(n3);
	check('amp 0 ≡ flat probability (byte-identical field)',
		firstDiff(flatField, n3.tile.img.data) === -1);
	unseedRandom();
}

/* the 3d map really makes dense and rare regions, around the base chance */
seedRandom(78);
{
	const p = loadPage();
	p.noise3dEl.checked = true;
	p.ampEl.value = '100';
	fullPass(p);
	const w = p.tile.w, h = p.tile.h, d = p.tile.img.data;
	const blocks = [];
	for (let by = 0; by < 5; by++) {
		for (let bx = 0; bx < 8; bx++) {
			let lit = 0, n = 0;
			for (let y = (by * h / 5) | 0; y < (((by + 1) * h / 5) | 0); y++) {
				for (let x = (bx * w / 8) | 0; x < (((bx + 1) * w / 8) | 0); x++) {
					if (d[(y * w + x) * 4] > 0) lit++;
					n++;
				}
			}
			blocks.push(lit / n);
		}
	}
	blocks.sort((a, b) => a - b);
	const mean = blocks.reduce((s, v) => s + v, 0) / blocks.length;
	const spread = blocks[39] - blocks[0];
	check('3d map: dense vs rare regions (spread > 15 points)', spread > 0.15,
		(blocks[0] * 100).toFixed(1) + '% … ' + (blocks[39] * 100).toFixed(1) + '%');
	check('3d map: mean near the flat chance', Math.abs(mean - 0.31) < 0.05,
		(mean * 100).toFixed(1) + '%');
	unseedRandom();
}

/* input wiring: drift speeds must not mark the field dirty, probability settings must */
seedRandom(79);
{
	const p = loadPage();
	p.noise3dEl.checked = true;
	fullPass(p);
	p.settingsDirty = false;
	p.spdXEl.fire('input');
	p.spdYEl.fire('input');
	p.spdZEl.fire('input');
	check('drift speed inputs never set settingsDirty', p.settingsDirty === false);
	p.probEl.fire('input');
	check('probability input sets settingsDirty', p.settingsDirty === true);
	p.settingsDirty = false;
	p.seedEl.fire('input');
	p.ampEl.fire('input');
	p.scaleEl.fire('input');
	check('seed/amp/scale inputs set settingsDirty', p.settingsDirty === true);

	/* one churn step with the drift on: offsets move, only the upd share changes */
	p.settingsDirty = false;
	const before = Uint8ClampedArray.from(p.tile.img.data);
	const oxBefore = p.n3ox;
	p.spdXEl.value = '50';
	p.buildNoise();
	check('drift advances the density map', p.n3ox !== oxBefore, 'ox ' + oxBefore + ' → ' + p.n3ox);
	let changed = 0;
	const after = p.tile.img.data;
	for (let i = 0; i < after.length; i += 4) if (after[i] !== before[i]) changed++;
	const updates = Math.floor(p.tile.w * p.tile.h * (p.updEl.value / 100));
	check('a churn step touches only the upd share, not the whole field',
		changed > 0 && changed <= updates * 1.2, changed + ' changed, budget ' + updates);
	unseedRandom();
}

/* speed 0: a settings change still re-rolls (the old loop ignored it) */
seedRandom(80);
{
	const p = loadPage();
	p.speedEl.value = '0';
	p.lastNoise = 1e6;   // the animation interval never elapses from here
	fullPass(p);
	p.probEl.value = '80';
	p.probEl.fire('input');   // sets settingsDirty through the real listener
	p.frame(2e6);            // one frame at speed 0
	const consumed = p.settingsDirty === false;
	for (let i = 0; i < 20 && p.rolling; i++) p.frame(2e6 + (i + 1) * 16);
	const frac = litFraction(p);
	check('settings apply at speed 0 (forced build)', consumed && Math.abs(frac - 0.8) < 0.02,
		(consumed ? 'built, ' : 'NOT built, ') + (frac * 100).toFixed(1) + '% after prob → 80');
	unseedRandom();
}

/* R key still re-fogs through the real keydown wiring */
seedRandom(81);
{
	const p = loadPage();
	p.stamp(400, 250);
	p.composite();
	p.window.fire('keydown', { key: 'r' });
	check('R keydown re-fogs (fogDirty set)', p.fogDirty === true);
	unseedRandom();
}

/* a sliced settings pass must equal the same pass done in one build.
 * Math.random is global, so every paired operation re-seeds first: both pages
 * must consume the same stream segment or the comparison is meaningless. */
for (const res of [5, 7]) {
	seedRandom(900 + res);
	const a = loadPage();
	seedRandom(900 + res);
	const b = loadPage();
	a.resEl.value = String(res);
	seedRandom(950 + res);
	fullPass(a);
	b.resEl.value = String(res);
	seedRandom(950 + res);
	fullPass(b);
	check('pages in lockstep before the pass at ' + LABELS[res],
		firstDiff(a.tile.img.data, b.tile.img.data) === -1);
	a.probEl.value = '44';
	seedRandom(960 + res);
	a.settingsDirty = true;
	let builds = 0;
	do { a.buildNoise(); builds++; } while (a.rolling);
	b.probEl.value = '44';
	seedRandom(960 + res);
	b.settingsDirty = true;
	b.fresh = true;
	b.buildNoise();
	check('sliced pass ≡ synchronous pass at ' + LABELS[res] + ' (' + builds + ' builds)',
		firstDiff(a.tile.img.data, b.tile.img.data) === -1);
	unseedRandom();
}

/* the row re-tile must equal the old per-tile loop */
for (const res of [0, 3, 5, 7]) {
	for (const cell of [1, 4]) {
		const p = loadPage();
		p.resEl.value = String(res);
		p.cellEl.value = String(cell);
		fullPass(p);
		const stepX = p.tile.w * cell, stepY = p.tile.h * cell;
		const ref = createCanvas(p.W, p.H);
		const rctx = ref.getContext('2d');
		rctx.imageSmoothingEnabled = false;
		for (let y = 0; y < p.H; y += stepY) {
			for (let x = 0; x < p.W; x += stepX) rctx.drawImage(p.tile.canvas, x, y, stepX, stepY);
		}
		const got = p.nctx.getImageData(0, 0, p.W, p.H).data;
		const want = rctx.getImageData(0, 0, p.W, p.H).data;
		check('re-tile ≡ old loop at ' + LABELS[res] + ' cell ' + cell,
			firstDiff(got, want) === -1);
	}
}

/* incremental composite ≡ the old 5-op pipeline, over a random event sequence.
 * Both pages share the one global Math.random, so every paired action re-seeds
 * to the same segment first — otherwise the second page rolls different noise. */
{
	const freshPage = () => { seedRandom(4242); return loadPage(); };
	const neu = freshPage();
	const ref = freshPage();
	const refComposite = p => {
		const f = p.fctx;
		f.globalCompositeOperation = 'source-over';
		f.clearRect(0, 0, p.W, p.H);
		f.drawImage(p.noise, 0, 0);
		f.globalCompositeOperation = 'destination-out';
		f.drawImage(p.mask, 0, 0);
		f.globalCompositeOperation = 'source-over';
		p.vctx.drawImage(p.scene, 0, 0);
		p.vctx.drawImage(p.fog, 0, 0);
	};
	neu.composite();
	refComposite(ref);
	let mismatch = -1, step = 0;
	for (let i = 0; i < 60 && mismatch < 0; i++) {
		step = i;
		seedRandom(5000 + i * 17);
		const roll = Math.random();
		const x = 40 + Math.random() * 720, y = 40 + Math.random() * 420;
		const run = p => {
			if (roll < 0.45) p.buildNoise();
			else if (roll < 0.7) p.stamp(x, y);
			else if (roll < 0.8) p.resetMask();
			else if (roll < 0.9) {
				p.nonPersistEl.checked = true;
				p.buildNoise();
				p.nonPersistEl.checked = false;
			} else {
				p.noise3dEl.checked = true;
				fullPass(p);
			}
		};
		seedRandom(6000 + i * 17);
		run(neu);
		seedRandom(6000 + i * 17);
		run(ref);
		neu.composite();
		refComposite(ref);
		const a = neu.vctx.getImageData(0, 0, neu.W, neu.H).data;
		const b = ref.vctx.getImageData(0, 0, ref.W, ref.H).data;
		mismatch = firstDiff(a, b);
	}
	check('incremental composite ≡ old 5-op pipeline over ' + (step + 1) + ' random events',
		mismatch === -1, mismatch < 0 ? '' : 'first divergence at byte ' + mismatch);
	unseedRandom();
}

/* a runtime resolution change re-cuts the tile and must land in one build
 * (a fresh blank tile must never reach the screen) */
{
	seedRandom(314);
	const p = loadPage();
	fullPass(p);
	p.resEl.value = '7';
	p.buildNoise();
	check('runtime res change finishes in one build (blank tile never shows)',
		!p.rolling && p.tile.w === 800 && p.tile.h === 500,
		'rolling=' + p.rolling + ' tile=' + p.tile.w + '×' + p.tile.h);
	const lit = litFraction(p);
	check('runtime res change → ~31% lit at Whole', lit > 0.28 && lit < 0.34,
		(lit * 100).toFixed(1) + '%');
	p.resEl.value = '0';
	fullPass(p);
	check('runtime res change → 8×8 tile', p.tile.w === 8 && p.tile.h === 8);
	unseedRandom();
}

/* non-persistent clear still re-fogs through the new flag path */
seedRandom(51);
{
	const p = loadPage();
	p.nonPersistEl.checked = true;
	fullPass(p);
	p.stamp(400, 250);
	p.composite();
	const before = p.mctx.getImageData(340, 190, 120, 120).data;
	p.buildNoise();
	const dirty = p.fogDirty === true;
	p.composite();
	const after = p.mctx.getImageData(340, 190, 120, 120).data;
	let lost = 0;
	for (let i = 3; i < after.length; i += 4) if (after[i] < before[i]) lost++;
	check('non-persistent clear re-fogs the stamped area', dirty && lost > 0,
		lost + ' mask pixels re-fogged');
	unseedRandom();
}

console.log(failed === 0 ? '\nall checks passed' : '\n' + failed + ' CHECK(S) FAILED');
process.exit(failed === 0 ? 0 : 1);
