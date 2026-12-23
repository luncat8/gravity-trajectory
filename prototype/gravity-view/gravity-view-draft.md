minimal html js

click to draw random points with mass from -1 (negative mass cause negative gravity) to 4

view mode draw gravity : potential | magnitude


add selector : default gradient | escape distance

### default gradient

in each point calculate and visualize gravity as color to form gradient
-1 B
0 transparent
1 green
2 Y
3 R
on the distance of L px (slider). default is 50px.

so single body with mass 2 create Y color on the default distance from this mass, (at closer distance -> red, ta more distance ...-> green, then transparent)

maybe need some correction to full transparent -0.1...0.5 and gradient outside this range.

notes:
- negative magnitude ..blue to better visual. so negative gradient is not module but stay negative from transparent to blue
- magnitude should be zero between 2 same mass

### escape distance: farthest distance the rocket reaches using available Δv from point x,y

escape distance (ed) colors mean fly out Red<2*ed, Y<3*ed,  G <4*ed from planet, transparent >4*ed. it is ok to use for test few (8) directions without whole brute force trajectory search if there is no faster approach.
upd:
to simplify task better use/understand escape distance (ed) as max distance from nearest planet that we can get using available Δv

slider for ed , default 50px.

So in this modes colors show what rocket is sufficient for what situation and avoid heavy planets or black holes

optimize, use pre-calculated gravity field, as we already calculated them

checkboxes to select trajectory calculation fan:
[] normal direction
[x] Tangential, clockwise, default checked
[] Tangential, ccw
[] other 4 directions (donts need vertically down)


###

prototype/gravity-view/gravity-view.html

draw circle of L and ed

fix colors according to mode. choose some good default Δv. andjust paramers in was planet with mass 1 escape distance will be Green from surface  3*ed...4*ed



### new calculation mode:

- start calculation with finding points of interest: where it become Red<2*ed, where it become Y, G. this is like find equipotential figures.
- you can start with just 1 trajectory per point, cache points and gradually calculate more (without freezing page js), make image more precise and then filing other areas that has lower importance.
- if user move cursor over canvas - it is useful calculate these points with better precision (more samples)


think can GPU help in this task. at least we can interpolate result on gpu.

open questions:
i dont know do we need log scale to linearize high gravity to fit display color range. now it looks ok, but may be better.

---

status (2026-12-20, second pass) — implemented in gravity-view.html, checked by selftest.js and measured by bench.js:

- log scale → done (Log slider, signed compression anchored at ±1; default 1 = off, kept optional per
  "now it looks ok").
- pre-calculated field / caches → done (gradient 3px grid, escape 6px grid of 150×94 = 14,100 cells,
  analytic 3px grid). Only bodies / L / dv / startMode invalidate simulated and analytic caches.
  Dragging ed only recolours cached clearances — and that recolour is exact for every slider ed
  (10…200 px) because simulated rays early-exit once maxC ≥ 800 px = 4·max(ed).
- L slider → shared by both modes and now visible in escape mode too (μ = m·L² and orbit v_c = √(μ/r) use L).
- escape distance mode → two starts: "From rest" (k=0 ray aimed directly away from the nearest positive
  planet) and "Orbit + burn" (prograde circular v_c = √(μ/r), then Δv across 8 rays; analytic uses
  vis-viva apogee around the nearest positive planet).
- negative masses → repel only and are never crashed into. Crash, clearance (min over positive planets of
  distance, maximised over flight) and orbit v_c use positive bodies only; the dt safety distance also
  accounts for repulsors so steps shrink near strong repulsion.
- gradual calc without freezing page → done: 8 ms simulation budget per rAF slice (checked after every
  cell / coarse block), pauses in gradient or analytic mode, meta line shows "computing… X%" where X is
  the % of cells simulated exactly so far.
- points of interest / equipotential-first ordering → done, three stages on one clearance cache:
  1) coarse overview: one 8-ray sample per 4×4-cell (24 px) block (912 samples), splatted only onto
     not-yet-exact cells in that block → whole map shows a rough estimate in 1–10 rAF slices;
  2) band contours: cells of the coarse map touching a red/yellow/green/transparent boundary go first;
  3) interiors: every remaining cell follows, until PH_DONE simulates all 14,100 cells exactly
     (simExact = 14,100; every cached cell equals direct escapeClearance at its own coordinates).
- hover precision and cursor compute → moving the cursor queues a 9×9 box of escape-grid cells
  (row/column bounds-checked, never a wrapping linear span) simulated ahead of background work while
  the map is converging (already exact once PH_DONE). Hover readout in simulated mode is an exact
  8-path simulation at the exact cursor point (not the 6px cache) drawn with all 8 paths on overlay,
  best path highlighted.
- physics / integrator → kick-drift-kick Velocity-Verlet (one force evaluation per body per step,
  signed μ so negative masses repel), step size bounded by travel (C_TRAV·dmin/v) and turn angle
  (C_TURN·v/a), dt in [0.01, 2.5], t < 300, far-field exit at canvas ±4000 px (not ±80 px like B).
- analytic mode → fast radial (rest) or vis-viva (orbit) estimate for smooth dragging: full 3px map
  (55,800 points) recomputes in ~2–10 ms in Node.
- GPU interpolation → not needed yet; canvas upscales the 6px simulated grid and smoothed 3px analytic grid.

measured (Node v22.22.3 in sandbox — no browser installed, canvas draw calls are stubs in selftest/bench):
- selftest.js: 44 checks, all pass (~2 s). Checks gradient ramp anchors at r≈L (m=2 yellow, negative blue,
  dead zone −0.1…0.5, magnitude 0 between two equal masses), click mass range [−1, 4), positive-only
  clearance/crash with negative-mass repulsion, rest/orbit analytic vs sim, exact final cache for all
  14,100 cells, ed-only recolour without recompute, contour-first queue order, cursor priority and
  non-wrapping box near corners, shared exact-length body buffers after 45→5 body count changes, and
  real DOM ids/button groups against the HTML markup.
- bench.js (6 scenes: 3 and 12 bodies × rest dv=10, orbit dv=2, orbit dv=10):
  - unblocked 14,100-cell sweep total: old Euler 8,271 ms → new Verlet 2,231 ms (3.71× faster overall,
    3.3–6.8× per scene).
  - band match vs converged RK4 truth (900 points, ed=50): old Euler 95.8% → new Verlet 97.0%
    (12-body orbit dv=2 improves 86.0% → 92.7%).
  - progressive sweep: coarse map covers whole canvas after 1–10 slices; 100% exact after
    3–151 slices (≈0.05–2.5 s of frames at 60 fps): 3-body scenes 3–46 slices, 12-body scenes 63–151
    slices. Band match with final map at 30 slices (~0.5 s): 89.1–99.9% on scenes not already finished
    (and 98–100% on those).
  - analytic 3px full pass averages 4.7 ms; gradient full redraw is ~0.9/1.5 ms (potential/magnitude)
    for 3 bodies and ~2.6/4.6 ms for 12 bodies; hover 8-path overlay update ≈0.06–0.15 ms mean per move.

still open:
- GPU / WebGL2 compute — deferred, CPU already meets budget with margin.
