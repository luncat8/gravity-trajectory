# Worklog — escape stream, Verlet integrator and B review (2026-12-20)

## 1. Review of previous task (`2026-12-20-report.md` + `gravity-view.html` at HEAD) and B side

Files read: `archive/2026-12-20-report.md`, `gravity-view-draft.md`, `gravity-view-b-report.md`, `gravity-view.html` (HEAD), `selftest.js` (HEAD).

What HEAD's `gravity-view.html` already did well (kept unchanged):
- Gradient contract: `valueAt` potential `Σ m·L / √(r²+1)`, signed magnitude with `(net/absSum)` sign (`0` between two equal masses), `transform` signed compression, ramp with blue `< −0.1`, transparent dead zone `−0.1…0.5`, green → yellow → red up to `+3`. Only `**2`/`Math.hypot` were swapped for `x*x`/`sqrt`.
- Orbit + burn (`v_c = √(μ/r)`, rays anchored prograde so k=0 is prograde, k=4 retrograde) and rest launch (k=0 away from nearest **positive** planet); positive-only clearance and crash with negative masses repelling; vis-viva apogee for analytic orbit; `startMode`/`orbit` UI.

Issues found in HEAD (and in previous report):
- Previous report's perf line ("12-body orbit scene ≈ 3s across ~380 slices") understates sweep cost on slow cells: on fixed scenes full unblocked sweeps in Node summed to **8,271 ms** (3b orbit dv=2 took **1,616 ms** for 14,100 cells; 12b orbit dv=2 took **2,580 ms**). Cost came from semi-implicit Euler with small steps (`dt` capped at `0.30`, `dtMin=0.05`, travel factor `0.25`), `Math.hypot` in inner loops and re-computing setup per step.
- Simulated sweep was linear (`simNext++`): band boundaries (red/yellow/green edges — draft's points of interest) filled strictly last to first row, so important edges appeared late; no coarse overview of the whole canvas.
- Draft's `upd2` items still open at HEAD: band-boundary-first ordering and computing more samples near cursor (`upd2` hover only ran exact 8-path readout; it did not compute neighbouring grid cells).
- `L` controls `μ = m·L²` in escape mode too, yet `input#L` sat inside `#gradientTools`, hidden in escape mode while `updateMeta` still printed `L` in escape mode.
- `gravity-view-draft.md` `status` block said hover exact 8-path and no points-of-interest ordering — now updated.

## 2. Where B really lives and what B's code actually contains

`gravity-view-b.html` in `HEAD` (and local working tree) is **byte-identical** to `gravity-view.html` at HEAD (`git hash-object` = `53963e904e49a1fe472181b633e957780c3539c8`, 26,068 B). Real implementation B is only on GitHub branch `old-5` (blob `e6050f6d6b81aca35f32c6cc3fdd9a7a8811a390`, 27,143 B; also draft from `old-5` read). B was fetched to `/tmp` for reading only; local `gravity-view-b.html` and `gravity-view-b-report.md` are left untouched.

Key finding: `gravity-view-b-report.md` overstates what B's code does on almost every bullet:

| B report claim | B code on `old-5` (verified by reading and by running B in Node stubs) |
|---|---|
| "signed N-body Verlet integration" | Semi-implicit Euler (`vx += ax*dt; px += vx*dt`); `dt` clamped to `0.05…0.30`. |
| "three streaming bands (step 12 → 6 → 3)" refine coarse pixels | `escCell(gx,gy)` writes **only** cells with `gx%step===0 && gy%step===0` (steps `12`, `6`, `3` in 6px-grid texels → `104`, `400`, `1,600` grid indices). No neighbouring pixel is ever filled or interpolated. Measured `simState > 0` after stream ends = **1,600 of 14,100 cells (11.35%)**; the other `12,500` pixels (`88.65%`) stay initial `rgba(0,0,0,0)` — which looks similar to the transparent free-flight band, masking missing data. Count `simState > 0`, never `alpha > 0`, for coverage. |
| "recomputed 16×16 cell block under the cursor at full step 3" | `s = gy*ESC_GW + gx`, `e = s + 16*ESC_GW` (`+2,400` linear indices!) and loop `k2 = cb.s … e` visits every index → **2,400 cells = 16 full 150-cell rows** (the whole canvas width × 96 px), not `16×16 = 256`. Also runs only in the `else` branch after `escBand` reaches `ESC_BANDS.length` (not ahead of background bands), and `mousemove` overwrites `escCursor` each move. |
| Hover readouts in simulated mode | `mousemove` sets `#hover` from `simGrid[gy*ESC_GW+gx]` (`Float32Array` initialised to `0`, written only on the `step=3` lattice of 1,600 cells). So on **88.65% of pixels** simulated hover says `clearance ≈ 0 px` ("red · trapped") instead of simulating the point (`drawTrajectories` computed paths separately but its `maxClear` is not used in `#hover`). |
| `ed` "repaint only" implies recolour | `escCell` bakes `bandColor(cl/ed)` into `escPixels` once; `bindRange('ed', v => { ed=v; render(); })` calls `paintEscape()` which just copies `escPixels` → dragging `ed` leaves simulated colours stale. (`anaReach` analytic branch does recolour.) |
| Launch/orbit conventions | Older base: no `startMode` (only rest), `ang = k·π/4` fixed inertial angles sorted by alignment to `away` direction and `dirs.sort()` allocated per point — **the sort has zero effect on `max` over all 8 directions**. |

More B physics bugs vs draft/HEAD:
- Nearest body `nearest` chosen over **all** masses (`if(d<d0)` with no `mu>0` check) → `d0`, `awayX/Y` and early exit `d0 < rad[nearest]` anchor to negative repulsors; `crash` checks `if(dd < rad[j])` over **all** `j` (rocket crashes into repulsors); `maxC` tracks `dmin` (min distance over all bodies, negatives included).
- Cutoffs `t < 80` (hover `t < 80`, `step < 500`) and canvas box `-80…W+80`, `-80…H+80` (`px<-80||px>W+80||...`): off-canvas flight stops 80 px past screen edge, so max distance from planet caps near `~1,000` or much less in edge launches — undercuts `ESC_LIMIT=800` and 4·ed bands for `ed=200` (HEAD had already fixed `±80` → `±4000` and `t<300`).

## 3. B ideas worth taking (and how they were implemented cleanly)

Three ideas in B's *design intent* were genuinely good and were adopted, without B's code:
1. **Whole-map rough estimate first, then refine in place (better than A's linear wipe and B's sparse dots):**
   - Stage `PH_COARSE` simulates 1 point (all 8 rays, so coarse and final measure the *same* 8-ray quantity) per `4×4` cell block (`COARSE_S=4`, block = `24×24 px`, `COARSE_W = ceil(150/4) = 38`, `912` blocks) and copies that clearance onto non-exact cells in the block (`ST_COARSE`). All `912` sample cells themselves are exact (`ST_EXACT`). Whole canvas covered in **1–10 slices**.
   - Tested `COARSE_S=2` (3,525 blocks, 12 px blocks) and `COARSE_S=3` (1,600 blocks, 18 px) in `/tmp` before keeping `4`: smaller coarse blocks pushed `12b` coarse phase to 16–41 slices and produced a visible row-by-row sweep front while coarse filled linearly; `COARSE_S=4` gave the whole map fastest and roughly the fewest total slices to 100% (`3–151` vs `14–159`).
2. **Points of interest = band boundaries first (`draft upd2` equipotential contours):**
   - At end of coarse, `buildSimOrder()` queues in Pass 1 every `ST_COARSE` cell that has a 4-neighbour in a different band (`bandIndex(simClearance/ed)` for `<2`, `<3`, `<4`, `≥4`), then Pass 2 all remaining `ST_COARSE` interiors. States marked `ST_QUEUED` so each cell is queued once.
   - Refine computes exact `escapeClearance` for each queued cell (`simClearance[idx]` stored as raw float; `simState = ST_EXACT`) until `PH_DONE` — **all `14,100` cells become exact** (`simExact = 14,100`). Verified in selftest by order prefix count (`expectContourCount`) and end-of-run 14,100-cell equality with direct `escapeClearance`, and in `bench.js` on 6 scenes (`0` differing cells out of `6 × 14,100`).
3. **Cursor-prioritized local compute while streaming (fixing B's broken 2,400-texel stripe and "after bands only" placement):**
   - `mousemove` in escape+simulated queues `CUR_W×CUR_W` = `9×9` = `81` escape-grid indices around the cursor into `curOrder` with explicit `tx`/`ty` bounds checks (no linear wrap to other rows).
   - `simTick` processes `curOrder` **first each slice**, before coarse/refine background work, so cursor precision happens immediately — even while coarse map is still filling (unlike B). Already exact cells are skipped; `coarseBlock` also skips `ST_EXACT` cells so cursor results aren't clobbered by a block splat. When `simPhase === PH_DONE` the map is already exact so `queueCursorCells` is a no-op.
   - Hover readout keeps HEAD's exact 8-path simulation at the exact mouse point (never a cache lookup like B's `simGrid` read) and draws all 8 trajectories on `#overlay` with best highlighted, using the **same** `prepLaunch`/`runRay` code as the map.

## 4. Integrator and performance changes in `gravity-view.html`

- **`runRay` + `prepLaunch` — one shared kick-drift-kick Velocity-Verlet core** for both `escapeClearance` (map) and hover:
  - Kick half-step `v += a·dt/2` → drift `p += v·dt` → single new force evaluation at new `p` → kick second half. Static bodies → `F` depends on position only, so one force evaluation per step (vs 2+ for RK4 or leapfrog variants that recompute). Initial acceleration `ax0/ay0` and `dmin` precomputed once per point in `prepLaunch` (`LC` plain scratch object, reused).
  - Signed force `inv = mu[j]/(r²·r)` with `mu = m·L²` (negative `m` → negative `mu` → repulsion away from negative body); `dmin` over all bodies used for travel step size (conservative near strong repulsors); `crash` and `maxC` (`dmP`) over `mu[j] > 0` only; distance measured with softened `r = √(dx²+dy²+SOFT)` in force, unsoftened `d0` for initial clearance so `d0` matches pixel start geometry consistently.
  - `dt = clamp(C_TRAV·dmin/max(sp,1), C_TURN·sp/aMag, DT_MIN=0.01, DT_MAX=2.5)` — travel term `0.2` (`C_TRAV`) and turn term `0.16` (`C_TURN`). Compared `DT_MAX=2.5, C_TURN=0.16` vs `2.0/0.15` on 900 RK4-truth points: **both scored 97.0%** overall, so `2.5/0.16` (fewer steps) was kept.
  - Stops: `t < T_MAX (300)` with `MAX_STEPS = ceil(300/0.01)+1 = 30,001` safety cap (so `dtMin` can never truncate `t` early); far-field exit at `canvas ± 4000 px` (way beyond `ESC_LIMIT=800` so off-screen flights still reach full apogee); early exit of `runRay` and of the 8-ray loop as soon as `maxC >= stopAt` (`stopAt = ESC_LIMIT = 800` on map, `Infinity` for hover paths).
  - `LC` constant rotation table `COS8/SIN8` (`k=0` = away from planet for rest, prograde tangent for orbit) — no per-cell `{ang}` arrays, no `.sort()`, no trig per ray.
- **Preallocated typed arrays, no allocations in hot loops:**
  - `sBX, sBY, sMu, sRad` synced once per slice by `syncSimBodies()` and resized **to exact `bodies.length`** (initially `Float64Array(0)`).
    - Important bug caught by benchmarking: an earlier draft allocated `sBX = Float64Array(32)` while loops iterated `n = bx.length`. That made `bx.length === 32` → inner force loops ran over 32 slots (zeros for `j ≥ bodies.length`, pulling `dmin` toward `(0,0)` via `dm` loop over all `j`!). Fixed by allocating exact `n` whenever `sBX.length !== n` (reallocates on both growth and shrink), and `escapeClearance(x,y)` with default arrays calls `syncSimBodies()` itself so `sBX` can never be stale or wrong length. `bench.js` and `selftest.js` now cross-check cached values against explicit plain `bx,by,mu,rad` arrays and test a 45→5 body-count change.
  - Zero `{}/[]` allocations per cell, per ray or per step in `prepLaunch`, `runRay`, `exactCell`, `coarseBlock`, `recolorSim`.
  - `ed` recolouring (`recolorSim()`) maps raw `simClearance[i]/ed` to RGBA each paint (or on `ed` input via `render()`); because map early-exit is `800 = 4·200` and slider max `ed` is `200`, an early-exited cached value (`[800, ~815)`) is guaranteed in the transparent `≥4ed` band for every possible `ed` — recolouring without recompute is exact. `selftest.js` verifies `simClearance` (and `simExact`) untouched across `ed` slider `input` events while `escImg` pixels change bands.
- **Paint path kept matching HEAD:** simulated `escBuf` upscaled crisp (`imageSmoothingEnabled=false`) on 150×94 grid, analytic `anaBuf` smoothed on 300×186 grid; gradient 3px grid untouched (`imageSmoothingEnabled=false`).
- **UI polish:**
  - `L` slider moved out of `#gradientTools` into `.toolbar` so it stays visible in escape mode (it defines `μ = m·L²` and circular orbit speed in escape too). Kept `id="L"` and `id="Lv"` and range `10…200` default `50`.
  - `TRACE_CAP = MAX_STEPS` (`30,001` points per ray in preallocated `traceStore` Float32Array, ~1.9 MB allocated once) → hover trace buffer can hold the maximum possible number of integrator points (`traceCount` never exceeds `TRACE_CAP`). `strokePath` strides long traces to ≤2,400 segments and always connects the true final point so hover path drawing cost is bounded even on 30k-step bound orbits.
  - Hover simulated readout shows exact `bestClear` from full `T_MAX=300` paths (no fake `800` ceiling text since hover rays use `stopAt = Infinity`) plus `bandFor(bestClear/ed)`.
  - Legend gradient bar stops fixed to line up with actual pixel values on axis `−1…+3` (dead zone transparent `22.5%…37.5%`, yellow `#ffdc50` matching `(255,220,80)`, red `#ff3c28` matching `(255,60,40)`).
  - Force note: `force` comment and `updateLegend`/`updateMeta` copy updated to describe coarse → band contours → interiors and cursor priority accurately.

## 5. Validation

Environment: Node `v22.22.3` in Linux sandbox. **No browser binary and no Playwright are installed**, so there are **no real browser screenshots or browser frame-rate measurements**. Tests run against minimal DOM + Canvas2D stubs (`putImageData`, `drawImage`, path ops are no-op stubs that record `lineTo` counts or state); timings measure CPU physics/JS loops (`recolorSim()` loop over 14,100 pixels is included in `simTick` wall time, actual canvas blit/compositing is not).

### `prototype/gravity-view/selftest.js` (rewritten for new architecture)
Run: `node prototype/gravity-view/selftest.js` → **44 checks, all pass (~2 s)**.
- Stubs hardened so tests catch real browser crashes that the original selftest hid:
  - `els` built only from `id="..."` present in actual HTML; `getElementById` **throws** on missing ids (tested explicitly); static check that all 16 literal `getElementById` / `bindRange` target ids (`L`, `Lv`, `logS`, `logSv`, `ed`, `edv`, `dv`, `dvv`, etc.) exist in HTML.
  - `querySelectorAll('#x button')` resolves via a balanced `<div>` scanner (`divBlockById`) so nested divs like `gradientTools`/`fieldSeg` parse correctly regardless of attribute order, and throws if a selector matches no button group in HTML.
  - Budget-sensitive progressive tests inject a deterministic fake `performance.now` (+4 ms per read inside `simTick`) and restore real `performance` in `finally`.
- Coverage of 44 checks (all pass): DOM/id/button wiring, `L` outside `#gradientTools`, potential anchor at `r≈L` (`m=2` → `≈2` yellow, `m=−1` → `≈−1` blue, `m=0.25` in dead zone `−0.1…0.5`), magnitude `= 0` midway between two equal masses, click mass `∈ [−1, 4)` with mocked `Math.random` (`0 → −1`, `0.5 → 1.5`, `0.999999 → ~4` but `<4`); analytic rest `-mu/E` and `E≥0 → ∞`, vis-viva orbit apogee and Δv=0 circle; empty and negative-only fields (`analytic` and `sim` `∞`), negative masses penetrable (`minNegDist < negRad` without crashing); lone-body sim vs analytic `<2%` rest / `<5%` orbit; orbit reach > rest reach at same `Δv`; `orbit Δv=0` radius stable `<3%` over ~5 orbits; inside-planet start below radius; far start `≥ ESC_LIMIT` early exit; real UI clicks for mode/field/sim/start buttons toggling `.active`, `gradientTools`/`escapeTools` visibility; `invalidateSim` reset to `PH_COARSE` and all `ST_UNK`; first slice only coarse work (`simState` only `ST_UNK`/`ST_EXACT` outside cursor, `simExact` = blocks done, no refine before coarse done); coarse spans multiple slices; `simOrder` contains every non-exact coarse cell once after `buildSimOrder`; termination at `PH_DONE` with `simExact = 14,100` and all `ST_EXACT`; all 14,100 cached cells equal direct `escapeClearance` (within Float32 `1e-3`) using explicit arrays; `ed` slider recolours pixels with `simExact` and `simClearance` unchanged; contour cells (`expectContourCount`) all appear at start of `simOrder` before interiors; pausing sim in gradient mode and clean termination without leftover `rAF` callbacks after done; cursor box near `(0,0)` corner wraps to no other rows/cols; `mousemove` queues 9×9 and those cells become `ST_EXACT` before further background refine; hover simulated readout populated (`clearance ...`) and strokes on `overlay`; `dv` slider and `startSeg` click invalidate cache and restart coarse; analytic hover shows `R = ...`; `45 → 5` body count change keeps `sBX` exact-length with correct cached values.

### `prototype/gravity-view/bench.js` (new reproducible benchmark — runs in ~18 s)
Run: `node prototype/gravity-view/bench.js`
Compares HEAD's `gravity-view.html` (via `git show HEAD:...`) with current `gravity-view.html` on six scenes:
`3b` = `(270,280,m=2), (620,170,m=−1), (630,420,m=1.5)` and `12b` = LCG(seed 42) 12 bodies (3 negative with `m ∈ [−2,−1)`, 9 positive with `m ∈ [1,4)`), starts `rest dv=10`, `orbit dv=2`, `orbit dv=10` (`L=50, ed=50`).

**1. Unblocked full 14,100-cell sweeps (all 8 rays per cell):**

| Scene | Old Euler sweep | New Verlet direct sweep | Speedup |
|---|---:|---:|---:|
| 3b rest dv=10 | 409 ms | 99 ms | 4.12× |
| 3b orbit dv=2 | 1,616 ms | 359 ms | 4.50× |
| 3b orbit dv=10 | 117 ms | 17 ms | 6.79× |
| 12b rest dv=10 | 2,189 ms | 630 ms | 3.47× |
| 12b orbit dv=2 | 2,580 ms | 786 ms | 3.28× |
| 12b orbit dv=10 | 1,359 ms | 340 ms | 4.00× |
| **Sum** | **8,271 ms** | **2,231 ms** | **3.71× faster** |

**2. Band accuracy vs converged RK4 reference** (allocation-free RK4 using the same `dt` law at `sScale=0.05`; `sScale=0.05` vs `0.025` agreed on **900/900** sample points — run in `/tmp/conv2.js`, 6.8 s). 150 fixed grid positions per scene (`900` points total), `ed=50` bands `<2ed` (`<100 px`), `<3ed` (`<150`), `<4ed` (`<200`), `≥4ed`:

| Scene | Old Euler vs RK4 | New Verlet vs RK4 |
|---|---:|---:|
| 3b rest dv=10 | 99.3% | 99.3% |
| 3b orbit dv=2 | 99.3% | 100.0% |
| 3b orbit dv=10 | 100.0% | 100.0% |
| 12b rest dv=10 | 95.3% | 93.3% |
| 12b orbit dv=2 | 86.0% | 92.7% |
| 12b orbit dv=10 | 94.7% | 96.7% |
| **Overall (900 pts)** | **95.78%** | **97.00%** |

Honest note: `12b rest dv=10` on this 150-point sample went `95.3% → 93.3%` (−2 points out of 150), while the hard bound-orbit scene `12b orbit dv=2` improved `86.0% → 92.7%` (+10 points). Both Verlet configs `2.5/0.16` and `2.0/0.15` scored `873/900` (`97.0%`).

**3. Progressive stream through `simTick` (real 8 ms budget, real `performance.now`):**
Match metric = fraction of the 14,100 pixels whose *displayed* band (`ST_UNK` → transparent, just as `recolorSim` paints alpha=0) equals the final converged map's band.

| Scene | Coarse covers whole map @slice | Match @coarse | @10 slices | @30 slices (~0.5 s @60fps) | @60 slices (~1 s) | Slices to 100% exact | simExact at end | simTick ms sum | Cells ≠ direct escapeClearance at end |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 3b rest dv=10 | 2 | 98.2% | 99.8% | done earlier (14 slices) | — | 14 | 14,100 | 110 ms | 0 |
| 3b orbit dv=2 | 4 | 98.3% | 99.5% | 99.9% | done earlier (46 slices) | 46 | 14,100 | 375 ms | 0 |
| 3b orbit dv=10 | 1 | 99.9% | done earlier | — | — | 3 | 14,100 | 21 ms | 0 |
| 12b rest dv=10 | 8 | 88.3% | 89.2% | 96.0% | 98.0% | 111 | 14,100 | 904 ms | 0 |
| 12b orbit dv=2 | 10 | 81.8% | 81.8% | 89.1% | 93.7% | 151 | 14,100 | 1,230 ms | 0 |
| 12b orbit dv=10 | 4 | 92.6% | 95.4% | 98.9% | 100.0% | 63 | 14,100 | 503 ms | 0 |

Mean `simTick` wall per slice over the whole run ≈ `3,143 ms` over total slices `14+46+3+111+151+63 = 388` → **`8.1 ms` per rAF slice** (8 ms sim budget plus one work item that finishes after budget check plus `recolorSim` JS loop over 14,100 cells; in a browser actual `putImageData`/`drawImage` adds paint time on top). At 60 Hz, `3`–`151` slices ≈ `0.05`–`2.5 s` wall clock until the entire map is 100% simulated exact.

Compare to B on its default scene: B reported ~61 slices (~0.5 s) at termination — because B stopped simulating after **1,600** of 14,100 cells (11.35%) and left `12,500` pixels at `(0,0,0,0)`; our sweep finishes simulating **all 14,100** cells.

**4. Other measured timings** (`/tmp/grad-hover-bench*.js` scratch scripts on same Node stubs, averaged over multiple runs/positions):
- Gradient full 3px redraw (`300×186` = `55,800` points + `drawBodies`/vignette calls): 3 bodies `0.89 ms` potential / `1.50 ms` magnitude; 12 bodies `2.61 ms` potential / `4.61 ms` magnitude. Synchronous gradient rendering stays cheap.
- Analytic full 3px grid (`ensureAna`, `55,800` closed-form points) inside `bench.js`: per scene `1.6–9.8 ms` (mean `4.7 ms`) — well under a 16.7 ms frame budget for slider drags in analytic mode.
- Hover simulated `drawTrajectories` (8 full `runRay` paths to `t=300` or crash/far-field + `strokePath` strokes): mean `0.06–0.15 ms`, p95 `≤0.75 ms`, max `≤1 ms` across ~400 random positions in 3b/12b scenes. Typical total trace points across all 8 rays ~400–935 points.

## 6. Scope / known limitations

- Timings were measured in Node only. Canvas2D `putImageData`/`drawImage`/compositing cost in a real browser and high-DPI display behavior were not measured (no browser in sandbox).
- Coarse splat block size is `24×24 px` during `PH_COARSE` (sharp squares on the simulated 6px grid since `smoothing=false`), then refined in place from band boundaries outward. Visually 3-body maps are 89–99.9% band-correct at slice 30 (`~0.5 s`); the hardest 12-body low-Δv orbit scene (`12b orbit dv=2`) is ~82% at coarse, ~89% at slice 30, ~94% at slice 60 and 100% by slice ~151.
- Coarse band-contour queue order is computed once at coarse→refine transition from coarse `ed` values; moving `ed` slider mid-refine recolours already cached values and keeps the current queue order (recompute not needed — queue order only affects which exact cell runs earlier, never its final stored value).
- Analytic mode remains a radial / vis-viva closed-form estimate (ignores multi-body perturbations and bound-orbit precession), as designed.

## Next step suggestion

Open `prototype/gravity-view/gravity-view.html` in a real browser once available and check:
1. Visual feel of the 24px coarse blocks vs finer coarse blocks (`COARSE_S=2` or a sparse interleaved 12px lattice with center-out block order so coarse fills non-row-linearly — easy to try by comparing screenshots / feel).
2. Measure real frame times during mousemove + `ed` slider drag in escape mode (especially 12 bodies) to confirm browser `putImageData` + `drawImage` + hover path stroking keep frames near 16 ms alongside the 8 ms sim budget; if tight, paint only once per rAF via a `dirtyPaint` flag instead of inside `simTick` directly.
