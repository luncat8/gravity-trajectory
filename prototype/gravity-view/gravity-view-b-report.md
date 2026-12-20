## Status (implemented in gravity-view.html)

Implemented from this draft:
- [x] Gradient mode: potential | magnitude, signed color ramp (blue −1 → transparent 0 → green +1 → yellow +2 → red +3+), dead zone −0.1…0.5, L slider (default 50 px).
- [x] Escape mode: `ed` slider (default 50 px), Δv slider, red/yellow/green/transparent bands at 2·ed / 3·ed / 4·ed.
- [x] 8 launch directions per cell, signed N-body Verlet integration with adaptive dt, crash + early-exit at 4·ed.
- [x] `simDirty` invalidation: bodies / L / Δv changes trigger a fresh escape pass; `ed` only recolors the cached map (no recompute).
- [x] **upd2 — progressive, non-blocking escape map**: three streaming bands (step 12 → 6 → 3) computed inside a `requestAnimationFrame` loop with an **8 ms per-frame budget checked after every cell**, so a slow cell can't stall a frame. Each band paints its cells as they finish (coarse appears first, then refines).
- [x] **upd2 — cursor refinement**: on `mousemove` in escape mode, the 16×16 cell block under the cursor is recomputed at full step-3 precision (fixed start/end indices so it terminates).
- [x] Analytic mode (radial, positive-body-only) as a fast optimistic estimate; simulated mode for the final answer.
- [x] Hover readouts + 8-trajectory preview overlay in escape mode.
- [x] Log slider (signed log₂ compression, preserves ±1 anchor).

Open / not done:
- [ ] GPU (WebGL2 float render-to-texture) interpolation — needs a browser to validate; CPU path is already well under budget.
- [ ] Log-scale: implemented as an optional slider rather than a default; left off by default per "now it looks ok".

Benchmarks (node, 900×560, 3 bodies):
- gradient sweep (300×186): ~0.6 ms → fast enough to stay synchronous.
- escape sweep (14 100 cells × 8 sims): ~15 ms at dv=10, but 99.9 % of sims early-exit; the interesting low-Δv cells are the expensive ones → hence the streaming design.
- verified: stream terminates cleanly (≈42–61 frames), no runaway rAF loop.