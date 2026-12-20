#!/usr/bin/env node
/* Self-test for gravity-view.html: loads the page script with minimal DOM/canvas
   stubs, exposes the physics internals, and checks launch/escape formulas.
   Run: node prototype/gravity-view/selftest.js */
'use strict';
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, 'gravity-view.html'), 'utf8');
const src = html.match(/<script>([\s\S]*)<\/script>/)[1];

/* ---- minimal DOM / canvas stubs ---- */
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
function makeEl() {
  return {
    width: 900, height: 560, value: '1', textContent: '', innerHTML: '',
    dataset: {}, style: {}, classList: { toggle() {}, add() {}, remove() {} },
    getContext: () => makeCtx(),
    addEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 900, height: 560 }),
  };
}
const els = new Map();
const rafQueue = [];
global.document = {
  getElementById(id) { if (!els.has(id)) els.set(id, makeEl()); return els.get(id); },
  createElement() { return makeEl(); },
  querySelectorAll() { return []; },
};
global.requestAnimationFrame = (fn) => { rafQueue.push(fn); return rafQueue.length; };

/* ---- load the page script, then expose internals for testing ---- */
const hook = 'globalThis.__gv={bodies:function(){return bodies;},setBodies:function(b){bodies=b;},'
  + 'state:function(){return {dv:dv,L:L,startMode:startMode,mode:mode,simMode:simMode,ed:ed};},'
  + 'setMode:function(m){mode=m;},setStart:function(s){startMode=s;},setSim:function(s){simMode=s;},'
  + 'setDv:function(v){dv=v;},setL:function(v){L=v;},setEd:function(v){ed=v;},'
  + 'escapeClearance:escapeClearance,analyticReachAt:analyticReachAt,'
  + 'launchContext:launchContext,simTick:simTick,invalidateSim:invalidateSim,'
  + 'simulatePath:simulatePath,render:render,simNext:function(){return simNext;},'
  + 'simRunning:function(){return simRunning;},'
  + 'ESC_GW:ESC_GW,ESC_GH:ESC_GH,W:W,H:H};';
if (!src.includes('render();\n})();') && !/render\(\);\s*\}\)\(\);?\s*$/.test(src)) {
  console.error('unexpected script tail — hook may not apply'); process.exit(1);
}
const hooked = src.replace(/render\(\);\s*\}\)\(\);?\s*$/, 'render();' + hook + '})();');
new Function(hooked)();
const gv = globalThis.__gv;

/* ---- test helpers ---- */
let failed = 0;
function check(name, cond, detail) {
  if (cond) console.log('  ok  ' + name);
  else { failed++; console.log('FAIL  ' + name + (detail !== undefined ? '  → ' + detail : '')); }
}
function near(a, b, tol, name) {
  check(name, Math.abs(a - b) <= tol, 'got ' + a + ', want ' + b + ' ±' + tol);
}

/* Physics constants used below: L=50 (mu = m·L²), SOFT=1 */
const L = 50;

/* 1. analytic, from rest: radial reach = 2a = -2mu/E */
gv.setStart('rest'); gv.setDv(4); gv.setL(L);
gv.setBodies([{ x: 0, y: 0, m: 2 }]);
{
  const mu = 2 * L * L, r = 100, E = 0.5 * 16 - mu / r;      // -42
  const want = -mu / E;                                        // 2a = 119.05 (v=0 far point)
  near(gv.analyticReachAt(100, 0), want, 1, 'analytic rest reach = 2a');
  gv.setDv(10);
  check('analytic rest escape when E≥0', gv.analyticReachAt(100, 0) === Infinity,
    gv.analyticReachAt(100, 0));
}

/* 2. analytic, orbit: prograde burn apogee via vis-viva */
gv.setStart('orbit'); gv.setDv(2);
{
  const mu = 2 * L * L, r = 100, vc = Math.sqrt(mu / r), vt = vc + 2;
  const E = 0.5 * vt * vt - mu / r, a = -mu / (2 * E), h = r * vt;
  const e = Math.sqrt(1 + 2 * E * h * h / (mu * mu));
  near(gv.analyticReachAt(100, 0), a * (1 + e), 0.5, 'analytic orbit apogee');
  gv.setDv(4);
  check('analytic orbit escape with big burn', gv.analyticReachAt(100, 0) === Infinity,
    gv.analyticReachAt(100, 0));
  gv.setDv(0); // pure circular orbit → reach = r
  near(gv.analyticReachAt(100, 0), Math.sqrt(100 * 100 + 1), 2, 'orbit, Δv=0 stays at r');
}

/* 3. no / only-negative bodies → free flight in both modes and both starts */
gv.setBodies([]); gv.setDv(10);
for (const s of ['rest', 'orbit']) {
  gv.setStart(s);
  check('empty field, ' + s + ': analytic ∞', gv.analyticReachAt(400, 300) === Infinity);
}
gv.setBodies([{ x: 300, y: 200, m: -1 }]);
gv.setStart('rest');
{
  const bx = [300], by = [200], mu = [-1 * L * L], rad = [7];
  check('negative-only field: sim clearance ∞',
    gv.escapeClearance(100, 100, bx, by, mu, rad) === Infinity);
  gv.setStart('orbit');
  check('negative-only field: analytic orbit ∞', gv.analyticReachAt(100, 100) === Infinity);
}

/* 4. simulated from-rest reach ≈ analytic 2a for a lone planet (k=0 ray is radial-away) */
gv.setStart('rest'); gv.setDv(4); gv.setL(L);
gv.setBodies([{ x: 0, y: 0, m: 2 }]);
{
  const bx = [0], by = [0], mu = [2 * L * L], rad = [9];
  const sim = gv.escapeClearance(100, 0, bx, by, mu, rad);
  const ana = gv.analyticReachAt(100, 0);
  check('sim ≈ analytic (rest, radial)', Math.abs(sim - ana) / ana < 0.08,
    'sim ' + sim.toFixed(1) + ' vs ana ' + ana.toFixed(1));
  check('sim reach > start radius', sim > 100, sim);
}

/* 5. simulated orbit reach ≈ analytic apogee, and > rest reach */
gv.setStart('orbit'); gv.setDv(2);
{
  const bx = [0], by = [0], mu = [2 * L * L], rad = [9];
  const sim = gv.escapeClearance(100, 0, bx, by, mu, rad);
  const ana = gv.analyticReachAt(100, 0);
  check('sim ≈ analytic (orbit burn)', Math.abs(sim - ana) / ana < 0.10,
    'sim ' + sim.toFixed(1) + ' vs ana ' + ana.toFixed(1));
  gv.setStart('rest'); gv.setDv(2);
  const simRest = gv.escapeClearance(100, 0, bx, by, mu, rad);
  check('orbit reach > rest reach at same Δv', sim > simRest * 1.5,
    'orbit ' + sim.toFixed(0) + ' vs rest ' + simRest.toFixed(0));
}

/* 6. started inside the planet → tiny clearance (red band), not a freeze */
gv.setStart('rest'); gv.setDv(10);
{
  const c = gv.escapeClearance(3, 0, [0], [0], [2 * L * L], [9]);
  check('inside planet → clearance < radius', c < 9, c);
}

/* 7. starting far away → ≥ ESC_LIMIT early exit, no long integration */
{
  const t0 = performance.now();
  const c = gv.escapeClearance(4000, 0, [0], [0], [2 * L * L], [9]);
  check('far start early-exits', c >= 800 && performance.now() - t0 < 5,
    c + ' in ' + (performance.now() - t0).toFixed(2) + 'ms');
}

/* 8. progressive sweep: invalidate + pump rAF slices until the grid fills */
gv.setBodies([{ x: 270, y: 280, m: 2 }, { x: 620, y: 170, m: -1 }, { x: 630, y: 420, m: 1.5 }]);
gv.setMode('escape'); gv.setSim('simulated'); gv.setStart('rest'); gv.setDv(10);
gv.invalidateSim();
gv.render(); // schedules the first simTick slice
{
  let pumps = 0;
  const total = gv.ESC_GW * gv.ESC_GH;
  const t0 = Date.now();
  while (gv.simNext() < total && pumps < 10000) {
    const fn = rafQueue.shift();
    if (!fn) break;
    fn(); pumps++;
  }
  check('progressive sweep completes', gv.simNext() === total, gv.simNext() + '/' + total + ' in ' + pumps + ' frames');
  check('sweep needed >1 frame (chunked)', pumps > 1, pumps + ' frames');
  console.log('  [info] full sweep: ' + total + ' cells in ' + pumps + ' slices, ' + (Date.now() - t0) + 'ms total');
}

/* 9. hover preview + render run without throwing in both sim modes */
gv.setSim('simulated'); gv.render();
gv.setSim('analytic'); gv.render();
check('render() runs in both sim modes', true);

/* 10. launch directions: k=0 is exactly away (rest) / prograde (orbit) */
gv.setBodies([{ x: 0, y: 0, m: 2 }]); gv.setStart('rest'); gv.setDv(10);
{
  const p = gv.simulatePath(100, 0, 0).points;
  const dx = p[1][0] - p[0][0], dy = p[1][1] - p[0][1];
  check('rest k=0 launches directly away (+x)', dx > 0 && Math.abs(dy) < Math.abs(dx) * 0.2,
    'd=(' + dx.toFixed(2) + ',' + dy.toFixed(2) + ')');
  gv.setStart('orbit');
  const q = gv.simulatePath(100, 0, 0).points;
  const qx = q[1][0] - q[0][0], qy = q[1][1] - q[0][1];
  check('orbit k=0 launches prograde (tangent, +y here)', qy > 0 && Math.abs(qx) < Math.abs(qy) * 0.3,
    'd=(' + qx.toFixed(2) + ',' + qy.toFixed(2) + ')');
}

console.log(failed ? '\n' + failed + ' test(s) FAILED' : '\nall tests passed');
process.exit(failed ? 1 : 0);
