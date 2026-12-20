#!/usr/bin/env node
/* Benchmark for prototype/gravity-view/gravity-view.html vs HEAD's baseline
   (`git show HEAD:prototype/gravity-view/gravity-view.html`). Runs in ~20 s in Node.

   1. Wall time of full unblocked 14,100-cell sweeps (old semi-implicit Euler, 8 rays, linear scan
      vs new kick-drift-kick Velocity-Verlet), plus full analytic grid (3 px, 55,800 points).
   2. Band accuracy vs converged RK4 truth (sScale=0.05, verified 100% band-equal to sScale=0.025
      on all 900 sample points) on 150 fixed points per scene (ed=50 → bands 100/150/200 px).
   3. Progressive stream via simTick (8 ms budget): when the coarse estimate covers the whole map,
      band match with the final map during streaming (uncomputed ST_UNK pixels are drawn
      transparent on screen, so they are scored as transparent band), slices to 100% exact, and
      cell-by-cell equality with escapeClearance after PH_DONE.

   Run: node prototype/gravity-view/bench.js */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

function makeCtx() {
  return {
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    putImageData() {}, drawImage() {}, clearRect() {}, fillRect() {},
    beginPath() {}, arc() {}, fill() {}, stroke() {}, moveTo() {}, lineTo() {},
    save() {}, restore() {}, fillText() {},
    set imageSmoothingEnabled(v) {}, set imageSmoothingQuality(v) {},
    set font(v) {}, set textBaseline(v) {}, set fillStyle(v) {}, set strokeStyle(v) {},
    set lineWidth(v) {}, set globalAlpha(v) {},
  };
}
const sharedEls = new Map();
function makeEl() {
  const ctx = makeCtx();
  return {
    width: 900, height: 560, value: '1', textContent: '', innerHTML: '',
    dataset: {}, style: {}, classList: { toggle() {}, add() {}, remove() {} },
    getContext() { return ctx; },
    addEventListener() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 900, height: 560 }; },
  };
}
global.document = {
  getElementById(id) { if (!sharedEls.has(id)) sharedEls.set(id, makeEl()); return sharedEls.get(id); },
  createElement() { return makeEl(); },
  querySelectorAll() { return []; },
};
global.requestAnimationFrame = () => 1;

function loadPage(html, progressive) {
  const src = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const hook = `globalThis.__benchPage={
    setup:function(bs, st, dvV, lV, edV){
      bodies=bs; startMode=st; simMode='simulated'; dv=dvV; L=lV; ed=edV; mode='escape';
      ${progressive ? 'invalidateSim();' : ''}
    },
    ${progressive ? `
    simTick:simTick, simPhase:function(){return simPhase;}, PH_DONE:PH_DONE,
    simClearance:simClearance, simState:simState, ST_UNK:ST_UNK,
    simExactN:function(){return simExact;}, simCoarseIdx:function(){return simCoarseIdx;},
    COARSE_N:COARSE_N, ANA_N:ANA_GW*ANA_GH,
    timeAna:function(){ anaDirty=true; var t0=performance.now(); ensureAna(); return performance.now()-t0; },` : ''}
    escapeClearance:escapeClearance, ESC_GW:ESC_GW, ESC_GH:ESC_GH, ESC_S:ESC_S
  };`;
  new Function(src.replace(/render\(\);\s*\}\)\(\);?\s*$/, 'render();' + hook + '})();'))();
  return globalThis.__benchPage;
}

const root = path.join(__dirname, '..', '..');
const newHtml = fs.readFileSync(path.join(__dirname, 'gravity-view.html'), 'utf8');
let oldHtml = null;
try {
  oldHtml = execFileSync('git', ['show', 'HEAD:prototype/gravity-view/gravity-view.html'], { cwd: root, encoding: 'utf8' });
} catch (e) { /* git history unavailable — run new-only benchmark */ }

const oldB = oldHtml ? loadPage(oldHtml, false) : null;
const B = loadPage(newHtml, true);
const GW = B.ESC_GW, GH = B.ESC_GH, S = B.ESC_S, N = GW * GH;

const b3 = [{ x: 270, y: 280, m: 2 }, { x: 620, y: 170, m: -1 }, { x: 630, y: 420, m: 1.5 }];
const b12 = [];
let seed = 42;
function rnd() { seed = (seed * 1103515245 + 12345) >>> 0; return (seed >>> 8) / 16777216; }
for (let i = 0; i < 12; i++) b12.push({ x: 80 + rnd() * 740, y: 60 + rnd() * 440, m: i < 3 ? -1 - rnd() : 1 + rnd() * 3 });

const scenes = [
  ['3b rest dv=10', b3, 'rest', 10],
  ['3b orbit dv=2', b3, 'orbit', 2],
  ['3b orbit dv=10', b3, 'orbit', 10],
  ['12b rest dv=10', b12, 'rest', 10],
  ['12b orbit dv=2', b12, 'orbit', 2],
  ['12b orbit dv=10', b12, 'orbit', 10],
];

function bodyArrays(bodies, L) {
  return {
    bx: bodies.map(b => b.x), by: bodies.map(b => b.y),
    mu: bodies.map(b => b.m * L * L), rad: bodies.map(b => 5 + Math.min(Math.abs(b.m), 3) * 2),
  };
}
function directSweep(P, bodies, L) {
  const { bx, by, mu, rad } = bodyArrays(bodies, L);
  const out = new Float32Array(N);
  const t0 = performance.now();
  for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++)
    out[gy * GW + gx] = P.escapeClearance(gx * S + S / 2, gy * S + S / 2, bx, by, mu, rad);
  return { ms: performance.now() - t0, out };
}

function bandIdx(c, ed) { const r = c / ed; return r < 2 ? 0 : r < 3 ? 1 : r < 4 ? 2 : 3; }

// --- Converged RK4 reference (allocation-free acceleration via tAx/tAy) ---
let tAx = 0, tAy = 0;
const tbX = new Float64Array(64), tbY = new Float64Array(64), tMu = new Float64Array(64), tRad = new Float64Array(64);
function accel(px, py, n) {
  let ax = 0, ay = 0;
  for (let j = 0; j < n; j++) {
    const dx = tbX[j] - px, dy = tbY[j] - py, r2 = dx * dx + dy * dy + 1, r = Math.sqrt(r2);
    const inv = tMu[j] / (r2 * r);
    ax += inv * dx; ay += inv * dy;
  }
  tAx = ax; tAy = ay;
}
function rk4Ray(x0, y0, vx0, vy0, n, sScale) {
  let px = x0, py = y0, vx = vx0, vy = vy0, t = 0, maxC = 0;
  for (let j = 0; j < n; j++) if (tMu[j] > 0) {
    const r = Math.sqrt((tbX[j] - px) * (tbX[j] - px) + (tbY[j] - py) * (tbY[j] - py) + 1);
    if (maxC === 0 || r < maxC) maxC = r;
  }
  for (let step = 0; step < 300000 && t < 300; step++) {
    let dm = Infinity;
    for (let j = 0; j < n; j++) {
      const r = Math.sqrt((tbX[j] - px) * (tbX[j] - px) + (tbY[j] - py) * (tbY[j] - py) + 1);
      if (r < dm) dm = r;
    }
    const sp = Math.sqrt(vx * vx + vy * vy);
    accel(px, py, n);
    const aMag = Math.sqrt(tAx * tAx + tAy * tAy);
    let h = 0.2 * dm / (sp > 1 ? sp : 1) * sScale;
    if (aMag > 0) { const hT = 0.15 * sp / aMag * sScale; if (hT < h) h = hT; }
    if (h > 2.5 * sScale) h = 2.5 * sScale; else if (h < 0.002 * sScale) h = 0.002 * sScale;
    if (t + h > 300) h = 300 - t;

    const a0x = tAx, a0y = tAy;
    const v2x = vx + 0.5 * h * a0x, v2y = vy + 0.5 * h * a0y;
    accel(px + 0.5 * h * vx, py + 0.5 * h * vy, n);
    const a2x = tAx, a2y = tAy;
    const v3x = vx + 0.5 * h * a2x, v3y = vy + 0.5 * h * a2y;
    accel(px + 0.5 * h * v2x, py + 0.5 * h * v2y, n);
    const a3x = tAx, a3y = tAy;
    const v4x = vx + h * a3x, v4y = vy + h * a3y;
    accel(px + h * v3x, py + h * v3y, n);
    const a4x = tAx, a4y = tAy;

    px += (h / 6) * (vx + 2 * v2x + 2 * v3x + v4x);
    py += (h / 6) * (vy + 2 * v2y + 2 * v3y + v4y);
    vx += (h / 6) * (a0x + 2 * a2x + 2 * a3x + a4x);
    vy += (h / 6) * (a0y + 2 * a2y + 2 * a3y + a4y);
    t += h;

    let dmP = Infinity, crash = false;
    for (let j = 0; j < n; j++) if (tMu[j] > 0) {
      const dx = tbX[j] - px, dy = tbY[j] - py, r = Math.sqrt(dx * dx + dy * dy + 1);
      if (r < dmP) dmP = r;
      if (r < tRad[j]) crash = true;
    }
    if (crash) break;
    if (dmP > maxC) maxC = dmP;
    if (px < -4000 || px > 4900 || py < -4000 || py > 4560) break;
  }
  return maxC;
}
const CK = [1, 0.7071067811865476, 0, -0.7071067811865476, -1, -0.7071067811865476, 0, 0.7071067811865476];
const SK = [0, 0.7071067811865476, 1, 0.7071067811865476, 0, -0.7071067811865476, -1, -0.7071067811865476];
function truthAt(x, y, bodies, start, dv, L) {
  const n = bodies.length, sScale = 0.05;
  let p = -1, d0sq = Infinity;
  for (let i = 0; i < n; i++) {
    tbX[i] = bodies[i].x; tbY[i] = bodies[i].y; tMu[i] = bodies[i].m * L * L;
    tRad[i] = 5 + Math.min(Math.abs(bodies[i].m), 3) * 2;
    if (tMu[i] > 0) { const dx = tbX[i] - x, dy = tbY[i] - y, d2 = dx * dx + dy * dy; if (d2 < d0sq) { d0sq = d2; p = i; } }
  }
  if (p < 0) return Infinity;
  const d0 = Math.sqrt(d0sq);
  if (d0 >= 800 || d0 < tRad[p]) return d0;
  const ux = (x - tbX[p]) / d0, uy = (y - tbY[p]) / d0, tx = -uy, ty = ux;
  const vc = start === 'orbit' ? Math.sqrt(tMu[p] / d0) : 0;
  const b0x = start === 'orbit' ? tx : ux, b0y = start === 'orbit' ? ty : uy;
  let best = d0;
  for (let k = 0; k < 8; k++) {
    const bdx = b0x * CK[k] - b0y * SK[k], bdy = b0x * SK[k] + b0y * CK[k];
    const mc = rk4Ray(x, y, vc * tx + dv * bdx, vc * ty + dv * bdy, n, sScale);
    if (mc > best) best = mc;
    if (best >= 800) return best;
  }
  return best;
}
const samplePts = [];
for (let i = 0; i < 150; i++) samplePts.push([((i * 37) % GW) * S + 3, ((i * 53 + ((i / 15) | 0) * 7) % GH) * S + 3]);

// --- 1 & 2: sweeps + RK4 truth ---
console.log('grid ' + GW + '×' + GH + ' = ' + N + ' cells (6 px spacing); progressive budget = 8 ms sim work per rAF slice\n');
console.log('1+2. Full unblocked sweeps, analytic map cost, and band accuracy vs converged RK4 (ed=50):');
console.log('scene          | old Euler 14,100 sweep | new Verlet 14,100 sweep | sweep speedup | old vs RK4 (150 pts) | new vs RK4 (150 pts) | analytic 3px map (55,800 pts)');
console.log('-'.repeat(158));
let sumOld = 0, sumDir = 0, sumHitOld = 0, sumHitNew = 0, sumAna = 0;
const results = [];
for (const [name, bodies, start, dv] of scenes) {
  const L = 50, ed = 50;
  let oldMs = NaN, hitOld = NaN;
  const { bx, by, mu, rad } = bodyArrays(bodies, L);
  const truth = samplePts.map(([x, y]) => truthAt(x, y, bodies, start, dv, L));
  if (oldB) {
    oldB.setup(bodies, start, dv, L, ed);
    const dOld = directSweep(oldB, bodies, L);
    oldMs = dOld.ms;
    hitOld = samplePts.reduce((acc, [x, y], k) =>
      acc + (bandIdx(oldB.escapeClearance(x, y, bx, by, mu, rad), ed) === bandIdx(truth[k], ed) ? 1 : 0), 0);
  }
  B.setup(bodies, start, dv, L, ed);
  const dir = directSweep(B, bodies, L);
  const hitNew = samplePts.reduce((acc, [x, y], k) =>
    acc + (bandIdx(dir.out[sampleIdx(x, y)], ed) === bandIdx(truth[k], ed) ? 1 : 0), 0);
  const anaMs = B.timeAna();
  sumOld += isFinite(oldMs) ? oldMs : 0; sumDir += dir.ms; sumAna += anaMs;
  if (isFinite(hitOld)) sumHitOld += hitOld; sumHitNew += hitNew;
  results.push({ name, bodies, start, dv, L, ed, final: dir.out });
  console.log(name.padEnd(14) + ' | ' + (isFinite(oldMs) ? (oldMs.toFixed(0) + ' ms').padStart(22) : 'n/a'.padStart(22)) +
    ' | ' + (dir.ms.toFixed(0) + ' ms').padStart(23) +
    ' | ' + (isFinite(oldMs) ? ((oldMs / dir.ms).toFixed(2) + '×').padStart(13) : 'n/a') +
    ' | ' + (isFinite(hitOld) ? ((100 * hitOld / 150).toFixed(1) + '%').padStart(20) : 'n/a'.padStart(20)) +
    ' | ' + ((100 * hitNew / 150).toFixed(1) + '%').padStart(21) +
    ' | ' + (anaMs.toFixed(1) + ' ms').padStart(29));
}
function sampleIdx(x, y) { return Math.floor(y / S) * GW + Math.floor(x / S); }
console.log('-'.repeat(158));
console.log('SUM old sweep = ' + sumOld.toFixed(0) + ' ms | SUM new direct sweep = ' + sumDir.toFixed(0) +
  ' ms (' + (sumOld / sumDir).toFixed(2) + '× faster)');
console.log('Accuracy on 900 sample pts vs RK4 truth: old Euler ' + (sumHitOld / 9).toFixed(2) +
  '% vs new Verlet ' + (sumHitNew / 9).toFixed(2) + '%; mean analytic 3px full recompute = ' + (sumAna / scenes.length).toFixed(1) + ' ms\n');

// --- 3: progressive stream ---
console.log('3. Progressive stream via real simTick (8 ms budget; match = share of 14,100 pixels showing the final band,');
console.log('   counting not-yet-computed ST_UNK cells as transparent just as paintSim draws them):');
console.log('scene          | coarse map ready @slice | match @coarse | @10 slices | @30 slices (~0.5s) | @60 slices (~1s) | slices to 100% exact | simExact @end | simTick ms sum | cells ≠ direct @end');
console.log('-'.repeat(170));
let sumSimMs = 0, totalEndMismatch = 0;
for (const r of results) {
  B.setup(r.bodies, r.start, r.dv, r.L, r.ed);
  let slices = 0, coarseSlices = 0, mCoarse = '', m10 = '', m30 = '', m60 = '', sumMs = 0;
  function screenMatch() {
    const cur = B.simClearance, st = B.simState;
    let nOk = 0;
    for (let i = 0; i < N; i++) {
      const bNow = st[i] === B.ST_UNK ? 3 : bandIdx(cur[i], r.ed);
      if (bNow === bandIdx(r.final[i], r.ed)) nOk++;
    }
    return (100 * nOk / N).toFixed(1) + '%';
  }
  while (B.simPhase() !== B.PH_DONE && slices < 50000) {
    const t0 = performance.now();
    B.simTick();
    sumMs += performance.now() - t0;
    slices++;
    if (slices === 10) m10 = screenMatch();
    if (slices === 30) m30 = screenMatch();
    if (slices === 60) m60 = screenMatch();
    if (coarseSlices === 0 && B.simCoarseIdx() >= B.COARSE_N) {
      coarseSlices = slices;
      mCoarse = screenMatch();
    }
  }
  if (!mCoarse) mCoarse = 'in 1st slice';
  if (!m10) m10 = 'done earlier';
  if (!m30) m30 = 'done earlier';
  if (!m60) m60 = 'done earlier';
  const { bx, by, mu, rad } = bodyArrays(r.bodies, r.L);
  let mism = 0;
  for (let i = 0; i < N; i++) {
    const gx = i % GW, gy = (i / GW) | 0;
    const ex = B.escapeClearance(gx * S + S / 2, gy * S + S / 2, bx, by, mu, rad);
    if (Math.abs(B.simClearance[i] - ex) > 1e-3) mism++;
  }
  sumSimMs += sumMs; totalEndMismatch += mism;
  console.log(r.name.padEnd(14) + ' | ' + String(coarseSlices || 1).padStart(23) +
    ' | ' + mCoarse.padStart(13) +
    ' | ' + m10.padStart(10) +
    ' | ' + m30.padStart(18) +
    ' | ' + m60.padStart(16) +
    ' | ' + String(slices).padStart(20) +
    ' | ' + String(B.simExactN()).padStart(13) +
    ' | ' + (sumMs.toFixed(0) + ' ms').padStart(14) +
    ' | ' + mism);
}
console.log('-'.repeat(170));
console.log('SUM progressive simTick wall = ' + sumSimMs.toFixed(0) + ' ms (includes recolouring 14,100 cells per slice); ' +
  'cells differing from direct escapeClearance after convergence = ' + totalEndMismatch);
