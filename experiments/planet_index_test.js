/*
 * planet_index_test.js — validate the classic & periodic planet proximity index.
 *
 * The 0.8.0+ spatial index in gravity_sim.js replaces the per-step O(K) loops
 * in impact/stepInsideAt/markSystemsAt with a bucket lookup for periodic rosters
 * (K>48). This test proves the index is byte-identical to the brute-force loop
 * (the same code the periodic sim falls back to when planetIndexValid is false)
 * across planet counts, and measures the per-candidate prediction speed-up.
 *
 * Run: node --expose-gc experiments/planet_index_test.js
 */
'use strict';
const GravitySim = require('../gravity_sim.js');

function buildSim(K, W, H) {
  const sim = new GravitySim(W, H);
  const px = new Float64Array(192), py = new Float64Array(192), pr = new Float64Array(192);
  const rx = new Float64Array(192), ry = new Float64Array(192), cos = new Float64Array(192), sin = new Float64Array(192);
  for (let i = 0; i < K; i++) {
    px[i] = 110 + Math.random() * (W - 220);
    py[i] = 90 + Math.random() * (H - 180);
    const r = 22 + Math.random() * 40;
    pr[i] = r;
    rx[i] = r * (1.4 + Math.random() * 0.6);
    ry[i] = r * (1.4 + Math.random() * 0.6);
    const t = Math.random() * Math.PI;
    cos[i] = Math.cos(t); sin[i] = Math.sin(t);
  }
  sim.setPlanets(K, px, py, pr, rx, ry, cos, sin);
  sim.setWorldSize(W, H);
  sim.setPeriodic(true, null);
  for (let i = 0; i < K; i++) { sim.bodyX[i] = px[i]; sim.bodyY[i] = py[i]; }
  sim.bodyCount = K;
  sim.strength = new Float64Array(192).fill(1);
  sim.fieldStatic = true;
  sim.fillField = (t, x, y, n) => { for (let i = 0; i < n; i++) { x[i] = px[i]; y[i] = py[i]; } };
  sim.ensurePeriodicGrid();
  return sim;
}

function points(W, H, n) {
  const out = [];
  let s = 1234567;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  for (let i = 0; i < n; i++) out.push([rnd() * W, rnd() * H]);
  return out;
}

const W = 3200, H = 2000;
let failures = 0;

for (const K of [16, 26, 48, 64, 104, 192]) {
  const sim = buildSim(K, W, H);
  const indexedActive = sim.planetIndexValid; // true only when K > 48
  const pts = points(W, H, 8000);

  let impactDiff = 0, insideDiff = 0, markDiff = 0;
  const insideI = new Uint8Array(192), insideB = new Uint8Array(192);
  const maskI = new Uint8Array(192), maskB = new Uint8Array(192);

  if (indexedActive) {
    // indexed pass
    for (const [x, y] of pts) {
      sim.planetIndexValid = true;
      insideI.fill(0); maskI.fill(0);
      const ii = sim.impact(x, y);
      sim.stepInsideAt(x, y, insideI, new Int32Array(192));
      const mi = sim.markSystemsAt(x, y, maskI);
      // brute pass (same sim, index off)
      sim.planetIndexValid = false;
      insideB.fill(0); maskB.fill(0);
      const ib = sim.impact(x, y);
      sim.stepInsideAt(x, y, insideB, new Int32Array(192));
      const mb = sim.markSystemsAt(x, y, maskB);
      if (ii !== ib) impactDiff++;
      for (let p = 0; p < K; p++) if (insideI[p] !== insideB[p]) { insideDiff++; break; }
      if (mi !== mb) markDiff++;
      for (let p = 0; p < K; p++) if (maskI[p] !== maskB[p]) { markDiff++; break; }
    }
  }

  // full prediction: identical end state, time both (only meaningful when index active)
  let idxMs = 0, bruteMs = 0, stepsMatch = true, bodyMatch = true, lenMatch = true;
  const N = 60;
  const cands = [];
  for (let c = 0; c < N; c++) cands.push([Math.random() * Math.PI * 2, 80 + Math.random() * 160]);
  if (indexedActive) {
    for (const [ang, sp] of cands) {
      sim.planetIndexValid = true;
      sim.routeBegin(0, ang, sp, 120);
      let t0 = process.hrtime.bigint(); sim.routeDrain(1e9); let t1 = process.hrtime.bigint();
      idxMs += Number(t1 - t0) / 1e6;
      const idxSteps = sim.routeSteps, idxBody = sim.predBody, idxLen = sim.routeLength;
      sim.planetIndexValid = false;
      sim.routeBegin(0, ang, sp, 120);
      t0 = process.hrtime.bigint(); sim.routeDrain(1e9); t1 = process.hrtime.bigint();
      bruteMs += Number(t1 - t0) / 1e6;
      if (sim.routeSteps !== idxSteps) stepsMatch = false;
      if (sim.predBody !== idxBody) bodyMatch = false;
      if (Math.abs(sim.routeLength - idxLen) > 1e-6) lenMatch = false;
    }
  }

  const consistent = (indexedActive ? (impactDiff === 0 && insideDiff === 0 && markDiff === 0 &&
    stepsMatch && bodyMatch && lenMatch) : true);
  if (!consistent) failures++;
  const speedup = bruteMs > 0 ? (bruteMs / idxMs) : 0;
  console.log(
    `K=${String(K).padStart(3)} index=${indexedActive ? 'on ' : 'off'} ` +
    (indexedActive
      ? `impactDiff=${impactDiff} insideDiff=${insideDiff} markDiff=${markDiff} stepsMatch=${stepsMatch} bodyMatch=${bodyMatch} lenMatch=${lenMatch} ` +
        `brute=${bruteMs.toFixed(1)}ms idx=${idxMs.toFixed(1)}ms speedup=${speedup.toFixed(2)}x `
      : `(brute only, no regression) `) +
    (consistent ? 'OK' : 'FAIL')
  );
  if (global.gc) global.gc();
}

console.log(failures === 0 ? '\nPLANET INDEX (periodic) OK — byte-identical to brute force' : `\n${failures} PERIODIC CONFIG(S) FAILED`);

/* Classic (non-periodic, clamped AABB) CSR vs brute-force:
 * covers standard counts, long-strip maxdist (4800×1000, 78), overlapping
 * discs, masks, atmospheres (including atmosR > orbit major), off-screen
 * planets, continuous & jumped stepInsideAt walks, NaN, and setEndless toggle. */
function buildClassicSim(K, W, H, opts = {}) {
  const sim = new GravitySim(W, H);
  let s = (K * 7919 + (opts.seed || 17)) & 0x7fffffff;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const px = new Float64Array(192), py = new Float64Array(192), pr = new Float64Array(192);
  const rx = new Float64Array(192), ry = new Float64Array(192), cos = new Float64Array(192), sin = new Float64Array(192);
  for (let i = 0; i < K; i++) {
    px[i] = opts.offscreen && i === 0 ? -180 : (opts.offscreen && i === 1 ? W + 160 : rnd() * W);
    py[i] = opts.offscreen && i === 0 ? -120 : (opts.offscreen && i === 1 ? H + 90 : rnd() * H);
    const r = 18 + rnd() * 34;
    pr[i] = r;
    rx[i] = opts.zeroOrbit && i === 2 ? 0 : r * (1.2 + rnd() * 0.9);
    ry[i] = opts.zeroOrbit && i === 2 ? 0 : r * (1.2 + rnd() * 0.9);
    const t = rnd() * Math.PI;
    cos[i] = Math.cos(t); sin[i] = Math.sin(t);
  }
  if (opts.overlap && K >= 4) {
    px[2] = px[0] + 5; py[2] = py[0] + 3;
    px[3] = px[0] - 4; py[3] = py[0] + 2;
  }
  sim.setPlanets(K, px, py, pr, rx, ry, cos, sin);
  const mask = new Uint8Array(192);
  for (let i = 0; i < K; i++) mask[i] = (opts.masked && i % 3 === 1) ? 0 : 1;
  sim.setPlanetMask(mask);
  if (opts.atmos) {
    const ar = new Float64Array(192);
    for (let i = 0; i < K; i++) if (i % 4 === 0) ar[i] = pr[i] * 5 + 90;
    sim.setAtmosphere(ar);
  }
  sim.setField(K, pr, new Float64Array(192).fill(1), (t, x, y, n) => {
    for (let i = 0; i < n; i++) { x[i] = px[i]; y[i] = py[i]; }
  }, true);
  return { sim, px, py, pr, mask };
}

for (const cfg of [
  { K: 16, W: 1600, H: 1000 },
  { K: 26, W: 1600, H: 1000, atmos: true, masked: true },
  { K: 48, W: 1600, H: 1000, atmos: true, overlap: true, offscreen: true, zeroOrbit: true },
  { K: 78, W: 4800, H: 1000, atmos: true },
]) {
  const { sim, px, py, pr } = buildClassicSim(cfg.K, cfg.W, cfg.H, cfg);
  if (!sim.planetIndexValid) { failures++; console.log(`classic K=${cfg.K} index unexpectedly off`); continue; }
  const pts = [];
  let s = 424242 + cfg.K;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  for (let i = 0; i < 6000; i++) pts.push([(rnd() * 1.6 - 0.3) * cfg.W, (rnd() * 1.6 - 0.3) * cfg.H]);
  for (let i = 0; i < cfg.K; i++) {
    const r = pr[i] + GravitySim.CARGO_R;
    pts.push([px[i], py[i]], [px[i] + r, py[i]], [px[i] - r, py[i]], [px[i], py[i] + r], [px[i], py[i] - r]);
  }
  pts.push([NaN, 100], [100, NaN], [Infinity, 0], [-Infinity, 0]);
  let impactDiff = 0, insideDiff = 0, markDiff = 0, atmosDiff = 0;
  const insideI = new Uint8Array(192), insideB = new Uint8Array(192);
  const entI = new Int32Array(192), entB = new Int32Array(192);
  const maskI = new Uint8Array(192), maskB = new Uint8Array(192);
  for (const [x, y] of pts) {
    sim.planetIndexValid = true;
    maskI.fill(0);
    const ii = sim.impact(x, y);
    const ei = sim.stepInsideAt(x, y, insideI, entI);
    const mi = sim.markSystemsAt(x, y, maskI);
    const ai = sim.atmosphereDensity(x, y, 40, -30, false);
    const bi = sim._gasBody, wi = sim._gasInward;
    sim.planetIndexValid = false;
    maskB.fill(0);
    const ib = sim.impact(x, y);
    const eb = sim.stepInsideAt(x, y, insideB, entB);
    const mb = sim.markSystemsAt(x, y, maskB);
    const ab = sim.atmosphereDensity(x, y, 40, -30, false);
    if (ii !== ib) impactDiff++;
    if (ei !== eb) insideDiff++;
    else {
      for (let e = 0; e < ei; e++) if (entI[e] !== entB[e]) { insideDiff++; break; }
      for (let p = 0; p < cfg.K; p++) if (insideI[p] !== insideB[p]) { insideDiff++; break; }
    }
    if (mi !== mb) markDiff++;
    for (let p = 0; p < cfg.K; p++) if (maskI[p] !== maskB[p]) { markDiff++; break; }
    if (!Object.is(ai, ab) || bi !== sim._gasBody || !Object.is(wi, sim._gasInward)) atmosDiff++;
  }
  // Full 120s trajectories (including atmosphere braking & predLog order)
  let trajDiff = 0;
  const from = 0;
  for (let c = 0; c < 40; c++) {
    const ang = (c / 40) * Math.PI * 2 + 0.13;
    const sp = 90 + (c % 5) * 45;
    sim.planetIndexValid = true;
    sim.predictFast(from, ang, sp, 120);
    const a = [sim.routeReason, sim.routeHit, sim.routeSteps, sim.routeLength, sim.predLogCount,
      Array.from(sim.predLogPlanet.subarray(0, sim.predLogCount)),
      Array.from(sim.predLogStep.subarray(0, sim.predLogCount)),
      Array.from(sim.predLogDwell.subarray(0, sim.predLogCount))];
    sim.planetIndexValid = false;
    sim.predictFast(from, ang, sp, 120);
    const b = [sim.routeReason, sim.routeHit, sim.routeSteps, sim.routeLength, sim.predLogCount,
      Array.from(sim.predLogPlanet.subarray(0, sim.predLogCount)),
      Array.from(sim.predLogStep.subarray(0, sim.predLogCount)),
      Array.from(sim.predLogDwell.subarray(0, sim.predLogCount))];
    if (JSON.stringify(a) !== JSON.stringify(b)) trajDiff++;
  }
  // Mask flip & endless toggle must keep planetIndexValid accurate
  sim.setPlanetMask(new Uint8Array(192)); // all masked out -> invalid (no active discs)
  if (sim.planetIndexValid) failures++;
  sim.setPlanetMask(null);
  if (!sim.planetIndexValid) failures++;
  sim.setEndless(true, 1);
  if (sim.planetIndexValid) failures++;
  sim.setEndless(false, 0);
  if (!sim.planetIndexValid) failures++;
  const ok = impactDiff === 0 && insideDiff === 0 && markDiff === 0 && atmosDiff === 0 && trajDiff === 0;
  if (!ok) failures++;
  console.log(`classic K=${String(cfg.K).padStart(2)} ${cfg.W}x${cfg.H} impactDiff=${impactDiff} insideDiff=${insideDiff} markDiff=${markDiff} atmosDiff=${atmosDiff} trajDiff=${trajDiff} ${ok ? 'OK' : 'FAIL'}`);
}

console.log(failures === 0 ? '\nPLANET INDEX OK — periodic & classic byte-identical to brute force' : `\n${failures} CONFIG(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
