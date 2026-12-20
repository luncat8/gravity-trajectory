#!/usr/bin/env node
/* Self-test for gravity-view.html: loads the page script with DOM/canvas stubs and
   exercises physics (analytic vs Velocity-Verlet sim), progressive coarse → contour →
   interior refinement, cursor priority, pause/resume, ed recolour and hover preview.
   Run: node prototype/gravity-view/selftest.js */
'use strict';
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, 'gravity-view.html'), 'utf8');
const src = html.match(/<script>([\s\S]*?)<\/script>/)[1];

/* ---- minimal DOM / canvas stubs (button groups parsed from real HTML) ---- */
const rafQueue = [];
function makeCtx() {
  const calls = { putImageData: 0, drawImage: 0, stroke: 0, lineTo: 0 };
  return {
    calls,
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    putImageData() { calls.putImageData++; },
    drawImage() { calls.drawImage++; },
    clearRect() {}, fillRect() {},
    beginPath() {}, arc() {}, fill() {},
    stroke() { calls.stroke++; },
    moveTo() {}, lineTo() { calls.lineTo++; },
    save() {}, restore() {}, fillText() {},
    set imageSmoothingEnabled(v) {}, set imageSmoothingQuality(v) {},
    set font(v) {}, set textBaseline(v) {}, set fillStyle(v) {}, set strokeStyle(v) {},
    set lineWidth(v) {}, set globalAlpha(v) {},
  };
}
function makeEl(tag) {
  const listeners = {};
  const classes = new Set();
  const ctx = makeCtx();
  return {
    tag: tag || 'div',
    width: 900, height: 560, value: '1', textContent: '', innerHTML: '',
    dataset: {}, style: {},
    classList: {
      toggle(cls, force) {
        const on = force === undefined ? !classes.has(cls) : !!force;
        if (on) classes.add(cls); else classes.delete(cls);
        return on;
      },
      add(cls) { classes.add(cls); },
      remove(cls) { classes.delete(cls); },
      contains(cls) { return classes.has(cls); },
    },
    getContext() { return ctx; },
    addEventListener(ev, fn) { (listeners[ev] || (listeners[ev] = [])).push(fn); },
    dispatch(ev, data) {
      const list = listeners[ev] || [];
      for (const fn of list) fn(data || { clientX: 0, clientY: 0 });
    },
    getBoundingClientRect() { return { left: 0, top: 0, width: this.width, height: this.height }; },
  };
}

const els = new Map();
for (const m of html.matchAll(/<([a-z]+)\b[^>]*\bid="([^"]+)"[^>]*>/g)) {
  els.set(m[2], makeEl(m[1]));
}
function divBlockById(id) {
  const idPos = html.indexOf('id="' + id + '"');
  if (idPos < 0) return null;
  const openStart = html.lastIndexOf('<div', idPos);
  const re = /<(\/?)div\b[^>]*>/g;
  re.lastIndex = openStart;
  let depth = 0, m, openEnd = 0;
  while ((m = re.exec(html))) {
    if (m[1]) depth--; else { depth++; if (!openEnd) openEnd = re.lastIndex; }
    if (depth === 0) return html.slice(openEnd, m.index);
  }
  return null;
}
const groups = {};
for (const id of [...els.keys()]) {
  const inner = divBlockById(id);
  if (inner === null) continue;
  const btns = [];
  for (const bm of inner.matchAll(/<button\b([^>]*)>/g)) {
    const btn = makeEl('button');
    for (const dm of bm[1].matchAll(/data-([a-z]+)="([^"]*)"/g)) btn.dataset[dm[1]] = dm[2];
    const cm = bm[1].match(/class="([^"]*)"/);
    if (cm) for (const cls of cm[1].split(/\s+/)) if (cls) btn.classList.add(cls);
    btns.push(btn);
  }
  if (btns.length) groups[id] = btns;
}

global.document = {
  getElementById(id) {
    if (!els.has(id)) throw new Error('DOM error in test: getElementById(\'' + id + '\') has no matching id attribute in HTML');
    return els.get(id);
  },
  createElement(tag) { return makeEl(tag); },
  querySelectorAll(sel) {
    const m = sel.match(/^#(\w+) button$/);
    if (!m || !groups[m[1]]) throw new Error('DOM error in test: selector ' + sel + ' matches no button group in HTML');
    return groups[m[1]].slice();
  },
};
global.requestAnimationFrame = (fn) => { rafQueue.push(fn); return rafQueue.length; };
function pumpRaf(maxFrames) {
  let frames = 0;
  const cap = maxFrames || 10000;
  while (rafQueue.length && frames < cap) {
    const batch = rafQueue.splice(0, rafQueue.length);
    for (const fn of batch) fn();
    frames++;
  }
  return frames;
}
const overlayCtx = els.get('overlay').getContext();

/* ---- load page script + expose internals for tests ---- */
const hook = `globalThis.__gv={
  bodies:function(){return bodies;}, setBodies:function(b){bodies=b;},
  state:function(){return {dv:dv,L:L,startMode:startMode,mode:mode,simMode:simMode,ed:ed,field:field};},
  setMode:function(m){mode=m;}, setStart:function(s){startMode=s;}, setSim:function(s){simMode=s;}, setField:function(f){field=f;}, valueAt:valueAt,
  setDv:function(v){dv=v;}, setL:function(v){L=v;}, setEd:function(v){ed=v;},
  escapeClearance:escapeClearance, analyticReachAt:analyticReachAt, simulatePath:simulatePath,
  simTick:simTick, invalidateSim:invalidateSim, render:render, drawTrajectories:drawTrajectories,
  queueCursorCells:queueCursorCells, coarseBlock:coarseBlock, buildSimOrder:buildSimOrder,
  simPhase:function(){return simPhase;}, simExact:function(){return simExact;},
  simCoarseIdx:function(){return simCoarseIdx;}, simOrderLen:function(){return simOrderLen;},
  simPos:function(){return simPos;}, simRunning:function(){return simRunning;},
  simOrder:simOrder, simClearance:simClearance, simState:simState, escImgData:function(){return escImg.data;},
  curOrder:curOrder, curInfo:function(){return {len:curLen,pos:curPos};},
  ESC_GW:ESC_GW, ESC_GH:ESC_GH, ESC_S:ESC_S, ESC_N:ESC_N, ESC_LIMIT:ESC_LIMIT, COARSE_N:COARSE_N, COARSE_S:COARSE_S,
  PH_COARSE:PH_COARSE, PH_REFINE:PH_REFINE, PH_DONE:PH_DONE, ST_UNK:ST_UNK, ST_EXACT:ST_EXACT,
  CUR_W:CUR_W, CUR_R:CUR_R, W:W, H:H
};`;
if (!/render\(\);\s*\}\)\(\);?\s*$/.test(src)) {
  console.error('unexpected script tail — hook may not apply');
  process.exit(1);
}
new Function(src.replace(/render\(\);\s*\}\)\(\);?\s*$/, 'render();' + hook + '})();'))();
const gv = globalThis.__gv;

let failed = 0;
function check(name, cond, detail) {
  if (cond) console.log('  ok  ' + name);
  else { failed++; console.log('FAIL  ' + name + (detail !== undefined ? '  → ' + detail : '')); }
}
function near(a, b, tol, name) {
  check(name, Math.abs(a - b) <= tol, 'got ' + a + ', want ' + b + ' ±' + tol);
}
function clickGroup(gid, dataKey, val) {
  const btn = groups[gid].find(b => b.dataset[dataKey] === val);
  if (!btn) throw new Error('missing button ' + gid + ' ' + val);
  btn.dispatch('click');
  return btn;
}
function radiusOf(m) { return 5 + Math.min(Math.abs(m), 3) * 2; }

/* ---- 1. analytic formulas ---- */
const L = 50;
/* ---- 0. HTML / DOM / gradient & click contract checks (strict stubs, no auto-created ids) ---- */
check('all button groups parsed from real HTML (modeSeg, fieldSeg, simSeg, startSeg)',
  ['modeSeg', 'fieldSeg', 'simSeg', 'startSeg'].every(id => Array.isArray(groups[id]) && groups[id].length >= 2));
check('strict getElementById throws on an id absent from HTML', (() => {
  try { document.getElementById('__definitely_missing__'); return false; } catch (e) { return /getElementById/.test(e.message); }
})());
{
  const literalIds = new Set();
  for (const m of src.matchAll(/getElementById\('([^']+)'\)/g)) literalIds.add(m[1]);
  for (const r of ['L', 'logS', 'ed', 'dv']) { literalIds.add(r); literalIds.add(r + 'v'); }
  for (const m of src.matchAll(/bindRange\('([^']+)'/g)) { literalIds.add(m[1]); literalIds.add(m[1] + 'v'); }
  const missing = [...literalIds].filter(id => !els.has(id));
  check('every getElementById / bindRange id in script exists in HTML (+' + (literalIds.size) + ' ids)',
    missing.length === 0, missing.join(','));
}
check('L slider lives outside #gradientTools so it is visible in escape mode too (mu = m·L²)',
  !/id="L"/.test(divBlockById('gradientTools') || '') && /id="L"/.test(html) && /id="Lv"/.test(html));

// Draft gradient contract: single m=2 at r≈L is yellow (v≈2), m=-1 is blue (v≈-1), dead zone (-0.1..0.5) transparent
gv.setL(50);
gv.setField('potential');
gv.setBodies([{ x: 100, y: 100, m: 2 }]);
const vPot2 = gv.valueAt(150, 100); // r = sqrt(50²+1) ≈ 50.01 px from body
gv.setBodies([{ x: 100, y: 100, m: -1 }]);
const vPotNeg = gv.valueAt(150, 100);
gv.setBodies([{ x: 100, y: 100, m: 0.25 }]);
const vPotDead = gv.valueAt(150, 100);
check('potential value at r≈L is m (mass 2 ≈ yellow, negative ≈ blue −1)',
  vPot2 > 1.98 && vPot2 <= 2.0 && vPotNeg < -0.99 && vPotNeg > -1.01,
  'v(m=2)=' + vPot2.toFixed(3) + ', v(m=-1)=' + vPotNeg.toFixed(3));
check('dead zone (-0.1..0.5) covers small potential (m=0.25 at L → ~0.25)',
  vPotDead > -0.1 && vPotDead < 0.5, vPotDead);
gv.setField('magnitude');
gv.setBodies([{ x: 200, y: 200, m: 2 }, { x: 400, y: 200, m: 2 }]);
check('magnitude is zero halfway between two equal masses (draft rule)', Math.abs(gv.valueAt(300, 200)) < 1e-9, gv.valueAt(300, 200));
gv.setField('potential');

// Click adds random body with mass in [-1, 4) and click position
{
  gv.setMode('escape');
  gv.setBodies([]);
  const savedRand = Math.random;
  const samples = [0, 0.5, 0.999999];
  try {
    for (const r of samples) {
      Math.random = () => r;
      els.get('c').dispatch('click', { clientX: 120 + r * 100, clientY: 140 });
    }
  } finally { Math.random = savedRand; }
  const bs = gv.bodies();
  check('click adds bodies with mass in [-1, 4) at clicked canvas coords',
    bs.length === 3 && bs[0].m === -1 && Math.abs(bs[1].m - 1.5) < 1e-9 && bs[2].m >= 3.99 && bs[2].m < 4 && bs[0].x === 120 && bs[0].y === 140,
    JSON.stringify(bs.map(b => b.m)));
}

gv.setStart('rest'); gv.setDv(4); gv.setL(L);
gv.setBodies([{ x: 0, y: 0, m: 2 }]);
{
  const mu = 2 * L * L, Ea = 0.5 * 16 - mu / Math.sqrt(100 * 100 + 1);
  near(gv.analyticReachAt(100, 0), -mu / Ea, 0.01, 'analytic rest reach = -mu/E (2a radial)');
  gv.setDv(10);
  check('analytic rest escape when E≥0', gv.analyticReachAt(100, 0) === Infinity);
}
gv.setStart('orbit'); gv.setDv(2);
{
  const mu = 2 * L * L, r = Math.sqrt(100 * 100 + 1), vc = Math.sqrt(mu / r), vt = vc + 2;
  const E = 0.5 * vt * vt - mu / r, a = -mu / (2 * E), h = r * vt, e = Math.sqrt(1 + 2 * E * h * h / (mu * mu));
  near(gv.analyticReachAt(100, 0), a * (1 + e), 1e-6, 'analytic orbit apogee (vis-viva)');
  gv.setDv(4);
  check('analytic orbit escape with big burn', gv.analyticReachAt(100, 0) === Infinity);
  gv.setDv(0);
  near(gv.analyticReachAt(100, 0), Math.sqrt(100 * 100 + 1), 2, 'analytic orbit Δv=0 stays at r');
}

/* ---- 2. empty / negative-only fields ---- */
gv.setBodies([]); gv.setDv(10);
for (const s of ['rest', 'orbit']) {
  gv.setStart(s);
  check('empty field, ' + s + ': analytic & sim ∞',
    gv.analyticReachAt(400, 300) === Infinity &&
    gv.escapeClearance(400, 300, [], [], [], []) === Infinity);
}
gv.setBodies([{ x: 300, y: 200, m: -1 }]);
gv.setStart('rest');
{
  const bx = [300], by = [200], mu = [-L * L];
  check('negative-only field: sim clearance ∞ from rest', gv.escapeClearance(100, 100, bx, by, mu, [11]) === Infinity);
  gv.setStart('orbit');
  check('negative-only field: inside negative radius still ∞ (no trap/no crash)',
    gv.escapeClearance(302, 201, bx, by, mu, [11]) === Infinity &&
    gv.analyticReachAt(100, 100) === Infinity);
}

/* ---- 3. sim vs analytic on lone planet (Velocity-Verlet) ---- */
gv.setStart('rest'); gv.setDv(4); gv.setL(L);
gv.setBodies([{ x: 0, y: 0, m: 2 }]);
{
  const bx = [0], by = [0], mu = [2 * L * L], rad = [9];
  const sim = gv.escapeClearance(100, 0, bx, by, mu, rad), ana = gv.analyticReachAt(100, 0);
  check('sim ≈ analytic (rest radial, <2% err)', Math.abs(sim - ana) / ana < 0.02,
    'sim ' + sim.toFixed(2) + ' vs ana ' + ana.toFixed(2));
  check('sim reach > start radius', sim > 100);
}
gv.setStart('orbit'); gv.setDv(2);
{
  const bx = [0], by = [0], mu = [2 * L * L], rad = [9];
  const sim = gv.escapeClearance(100, 0, bx, by, mu, rad), ana = gv.analyticReachAt(100, 0);
  check('sim ≈ analytic (orbit burn apogee, <5% err)', Math.abs(sim - ana) / ana < 0.05,
    'sim ' + sim.toFixed(2) + ' vs ana ' + ana.toFixed(2));
  gv.setStart('rest');
  const simRest = gv.escapeClearance(100, 0, bx, by, mu, rad);
  check('orbit reach > rest reach at same Δv', sim > simRest * 1.5, 'orbit ' + sim.toFixed(0) + ' vs rest ' + simRest.toFixed(0));
  gv.setStart('orbit'); gv.setDv(0);
  const circ = gv.escapeClearance(100, 0, bx, by, mu, rad);
  check('orbit Δv=0 stays near circular radius (<3% over ~5 orbits)', Math.abs(circ - 100) < 3, circ.toFixed(3));
}

/* ---- 4. crash / clearance semantics ---- */
gv.setStart('rest'); gv.setDv(10);
{
  check('inside positive planet → clearance < radius', gv.escapeClearance(3, 0, [0], [0], [2 * L * L], [9]) < 9);
  const t0 = performance.now();
  const far = gv.escapeClearance(4000, 0, [0], [0], [2 * L * L], [9]);
  check('far start early-exits ≥ ESC_LIMIT fast', far >= gv.ESC_LIMIT && performance.now() - t0 < 10, String(far));
}
gv.setDv(25);
gv.setBodies([{ x: 320, y: 10, m: 0.2 }, { x: 100, y: 10, m: -0.4 }]);
{
  const negRad = radiusOf(-0.4);
  let minNegDist = Infinity;
  for (let k = 0; k < 8; k++) {
    const p = gv.simulatePath(55, 10, k);
    for (let i = 0; i < p.count; i++) {
      const dx = p.pts[2 * i] - 100, dy = p.pts[2 * i + 1] - 10;
      minNegDist = Math.min(minNegDist, Math.sqrt(dx * dx + dy * dy));
    }
  }
  check('rocket penetrates negative-body radius without crashing', minNegDist < negRad,
    'minNegDist=' + minNegDist.toFixed(2) + ', negRad=' + negRad.toFixed(2));
}
check('launch sanity: rest k=0 away, orbit k=0 prograde tangent', (() => {
  gv.setBodies([{ x: 0, y: 0, m: 2 }]); gv.setDv(10); gv.setStart('rest');
  const r = gv.simulatePath(100, 0, 0);
  const dx = r.pts[2] - r.pts[0], dy = r.pts[3] - r.pts[1];
  gv.setStart('orbit');
  const q = gv.simulatePath(100, 0, 0);
  const qx = q.pts[2] - q.pts[0], qy = q.pts[3] - q.pts[1];
  return dx > 0 && Math.abs(dy) < Math.abs(dx) * 0.2 && qy > 0 && Math.abs(qx) < Math.abs(qy) * 0.3;
})());



/* ---- 5–9. UI wiring + progressive pipeline under deterministic clock ---- */
const realPerf = globalThis.performance;
let fakeNow = 0;
// each performance.now() advances 4ms; SIM_BUDGET=8ms → budget trips after 2 work items per slice
globalThis.performance = { now() { const t = fakeNow; fakeNow += 4; return t; } };

try {
  gv.setBodies([{ x: 270, y: 280, m: 2 }, { x: 620, y: 170, m: -1 }, { x: 630, y: 420, m: 1.5 }]);
  clickGroup('modeSeg', 'mode', 'escape');
  clickGroup('simSeg', 'sim', 'simulated');
  clickGroup('startSeg', 'start', 'rest');
  gv.setL(50); gv.setDv(10); gv.setEd(50);
  rafQueue.length = 0;

  check('UI buttons toggle mode visibility', !els.get('escapeTools').classList.contains('hidden') &&
    els.get('gradientTools').classList.contains('hidden'));

  gv.invalidateSim();
  check('invalidate resets to PH_COARSE and ST_UNK everywhere',
    gv.simPhase() === gv.PH_COARSE && gv.simExact() === 0 &&
    Array.from(gv.simState).every(v => v === gv.ST_UNK));

  gv.simTick();
  const firstCoarse = gv.simCoarseIdx();
  check('first slice does coarse blocks only and one exact sample per block',
    gv.simPhase() === gv.PH_COARSE && firstCoarse > 0 && firstCoarse < gv.COARSE_N &&
    gv.simPos() === 0 && gv.simExact() === firstCoarse);

  let coarseSlices = 1, guard = 0;
  while (gv.simPhase() === gv.PH_COARSE && guard++ < 5000) { gv.simTick(); coarseSlices++; }
  check('coarse pass is time-sliced across multiple rAF slices', coarseSlices > 1 && guard < 5000, coarseSlices + ' slices');

  const orderLenAtBuild = gv.simOrderLen();
  const seen = new Uint8Array(gv.ESC_N);
  let dups = 0;
  for (let i = 0; i < orderLenAtBuild; i++) {
    const idx = gv.simOrder[i];
    if (idx < 0 || idx >= gv.ESC_N || seen[idx]) dups++;
    seen[idx] = 1;
  }
  check('refine queue has every non-lattice cell exactly once (no dup/missing at build)',
    dups === 0 && orderLenAtBuild === gv.ESC_N - gv.COARSE_N,
    'orderLen=' + orderLenAtBuild + ', expected=' + (gv.ESC_N - gv.COARSE_N) + ', dups=' + dups);

  guard = 0;
  while (gv.simPhase() !== gv.PH_DONE && guard++ < 50000) gv.simTick();
  check('sweep terminates at PH_DONE with 100% simExact (all ST_EXACT)',
    gv.simPhase() === gv.PH_DONE && gv.simExact() === gv.ESC_N &&
    Array.from(gv.simState).every(v => v === gv.ST_EXACT));
  let mismatched = 0;
  const bs = gv.bodies(), Lc = gv.state().L;
  const bx = bs.map(b => b.x), by = bs.map(b => b.y);
  const mu = bs.map(b => b.m * Lc * Lc), rad = bs.map(b => 5 + Math.min(Math.abs(b.m), 3) * 2);
  for (let i = 0; i < gv.ESC_N; i++) {
    const gx = i % gv.ESC_GW, gy = (i / gv.ESC_GW) | 0;
    // explicit plain arrays → also catches sBX length/capacity bugs (bx.length used as loop count!)
    const exact = gv.escapeClearance(gx * gv.ESC_S + gv.ESC_S / 2, gy * gv.ESC_S + gv.ESC_S / 2, bx, by, mu, rad);
    if (Math.abs(gv.simClearance[i] - exact) > 1e-3) mismatched++; // simClearance stored in Float32Array
  }
  check('every cached cell equals exact escapeClearance at its own coordinates', mismatched === 0, mismatched);

  // ed slider recolours without recompute
  const edEl = els.get('ed');
  edEl.value = '90';
  edEl.dispatch('input');
  let colorOk = gv.simPhase() === gv.PH_DONE && gv.simExact() === gv.ESC_N;
  const dPix = gv.escImgData();
  for (let i = 0; i < gv.ESC_N; i += 7) {
    const expectA = (gv.simClearance[i] / 90) >= 4 ? 0 : 255;
    if (dPix[i * 4 + 3] !== expectA) { colorOk = false; break; }
  }
  check('ed slider recolours cached map without recompute', colorOk);
  edEl.value = '50'; edEl.dispatch('input');

  // band-contour priority: run coarse blocks cleanly, snapshot coarse map, call buildSimOrder before any refine
  gv.invalidateSim();
  for (let bi = 0; bi < gv.COARSE_N; bi++) gv.coarseBlock(bi);
  const snap = Float32Array.from(gv.simClearance);
  gv.buildSimOrder(); // leaves sample cells ST_EXACT and all queued cells ST_QUEUED
  const bIdx = (r) => (r < 2 ? 0 : r < 3 ? 1 : r < 4 ? 2 : 3);
  let expectContourCount = 0;
  const expectedBoundary = new Uint8Array(gv.ESC_N);
  for (let gy = 0; gy < gv.ESC_GH; gy++) for (let gx = 0; gx < gv.ESC_GW; gx++) {
    const idx = gy * gv.ESC_GW + gx;
    if (gv.simState[idx] === gv.ST_EXACT) continue; // coarse sample cell — not queued
    const b = bIdx(snap[idx] / gv.state().ed);
    const diff = (gx > 0 && bIdx(snap[idx - 1] / gv.state().ed) !== b) ||
      (gx < gv.ESC_GW - 1 && bIdx(snap[idx + 1] / gv.state().ed) !== b) ||
      (gy > 0 && bIdx(snap[idx - gv.ESC_GW] / gv.state().ed) !== b) ||
      (gy < gv.ESC_GH - 1 && bIdx(snap[idx + gv.ESC_GW] / gv.state().ed) !== b);
    if (diff) { expectedBoundary[idx] = 1; expectContourCount++; }
  }
  let prefixOk = true;
  for (let i = 0; i < expectContourCount; i++) if (!expectedBoundary[gv.simOrder[i]]) prefixOk = false;
  check('band-contour cells (upd2 points of interest) are queued first',
    expectContourCount > 50 && prefixOk, 'contourCells=' + expectContourCount);

  // pause in gradient, resume in escape via real rAF loop (also verifies no runaway rAF)
  gv.invalidateSim();
  rafQueue.length = 0;
  gv.simTick();
  const frozenIdx = gv.simCoarseIdx();
  clickGroup('modeSeg', 'mode', 'gradient');
  rafQueue.length = 0;
  for (let i = 0; i < 20; i++) gv.simTick();
  check('simulation pauses in gradient mode', gv.simCoarseIdx() === frozenIdx);
  clickGroup('modeSeg', 'mode', 'escape');
  const rafFrames = pumpRaf(20000);
  check('resumes in escape mode and terminates cleanly (no runaway rAF)',
    gv.simPhase() === gv.PH_DONE && !gv.simRunning() && rafQueue.length === 0, 'rafFrames=' + rafFrames);

  // cursor priority
  gv.invalidateSim();
  gv.queueCursorCells(3, 3);
  let cornerOk = gv.curInfo().len > 0;
  for (let i = 0; i < gv.curInfo().len; i++) {
    const gx = gv.curOrder[i] % gv.ESC_GW, gy = (gv.curOrder[i] / gv.ESC_GW) | 0;
    if (gx > gv.CUR_R || gy > gv.CUR_R || gx < 0 || gy < 0) cornerOk = false;
  }
  check('cursor patch near corner never wraps to far side of canvas', cornerOk);

  gv.invalidateSim();
  els.get('c').dispatch('mousemove', { clientX: 452, clientY: 284 });
  rafQueue.length = 0;
  const curInfo0 = gv.curInfo();
  let guardC = 0;
  while (gv.curInfo().pos < curInfo0.len && guardC++ < 1000) gv.simTick();
  let allCurExact = true;
  for (let i = 0; i < curInfo0.len; i++) if (gv.simState[gv.curOrder[i]] !== gv.ST_EXACT) allCurExact = false;
  check('mousemove queues 9×9 cursor box and it is simulated exactly before background cells',
    curInfo0.len === gv.CUR_W * gv.CUR_W && allCurExact && gv.simExact() < gv.ESC_N);

  gv.drawTrajectories();
  check('hover simulated readout filled and trajectories stroked on overlay',
    els.get('hover').textContent.indexOf('clearance') === 0 && overlayCtx.calls.stroke > 0,
    els.get('hover').textContent);

  // dv slider invalidates via real input event
  const dvEl = els.get('dv');
  dvEl.value = '3.5'; dvEl.dispatch('input');
  check('dv slider input invalidates simulated cache and restarts coarse',
    gv.state().dv === 3.5 && gv.simPhase() === gv.PH_COARSE && gv.simExact() === 0);

  // startMode via real segmented button
  clickGroup('startSeg', 'start', 'orbit');
  check('Orbit + burn button switches startMode, active class and invalidates',
    gv.state().startMode === 'orbit' && gv.simPhase() === gv.PH_COARSE);

  // analytic hover
  clickGroup('simSeg', 'sim', 'analytic');
  els.get('c').dispatch('mousemove', { clientX: 380, clientY: 260 });
  pumpRaf(50);
  check('analytic mode hover shows analytic R readout',
    els.get('hover').textContent.indexOf('R = ') === 0, els.get('hover').textContent);
  // shared sim body buffers must track bodies.length both when growing above capacity and shrinking back
  gv.setBodies([]);
  for (let i = 0; i < 45; i++) gv.bodies().push({ x: 60 + (i * 73) % 780, y: 50 + (i * 41) % 460, m: i % 4 === 0 ? -1.5 : 1.8 });
  gv.bodies().length = 5;
  gv.bodies()[0] = { x: 450, y: 280, m: 2 };
  gv.bodies()[4] = { x: 610, y: 300, m: -2 };
  gv.setMode('escape'); gv.setSim('simulated');
  gv.invalidateSim();
  { let g5 = 0; while (gv.simPhase() !== gv.PH_DONE && g5++ < 50000) gv.simTick(); }
  const sb5 = gv.bodies(), L5 = gv.state().L;
  const e5bx = sb5.map(b => b.x), e5by = sb5.map(b => b.y);
  const e5mu = sb5.map(b => b.m * L5 * L5), e5rad = sb5.map(b => 5 + Math.min(Math.abs(b.m), 3) * 2);
  let mm5 = 0;
  for (let i = 0; i < gv.ESC_N; i += 5) {
    const gx = i % gv.ESC_GW, gy = (i / gv.ESC_GW) | 0;
    const ref5 = gv.escapeClearance(gx * gv.ESC_S + gv.ESC_S / 2, gy * gv.ESC_S + gv.ESC_S / 2, e5bx, e5by, e5mu, e5rad);
    if (Math.abs(gv.simClearance[i] - ref5) > 1e-3) mm5++;
  }
  check('shared sBX/sBY buffers stay exact-length across 45→5 body count change', mm5 === 0, mm5);

} finally {
  globalThis.performance = realPerf;
}

console.log(failed ? '\n' + failed + ' test(s) FAILED' : '\nall tests passed');
process.exit(failed ? 1 : 0);
