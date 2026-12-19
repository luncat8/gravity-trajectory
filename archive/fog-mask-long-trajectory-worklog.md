# Fog-mask long-trajectory investigation

Branch `arena/b7b5a297-gravity-trajectory`, based on `3c97a770a4f33985d4030a2922c046c68419240f`.
Scope: the reported CPU-mode, fog-enabled, endless-mode long flight. The earlier
`archive/endless-fog-trajectory-worklog.md`, `archive/fog-mask-repair-worklog.md`,
`archive/0.8.22-fog-review-worklog.md`, and `archive/0.8.22-fog-noise-worklog.md`
were read first. They are historical evidence, not validation of this checkout.

## What the evidence showed

- The old mask retained only 256 lazy 200×200-world-unit pages. Once a trajectory
  exceeded that LRU, old paint was deleted and rectangular fog could return.
  Bounding-box stamping also allocated empty corner pages, consuming that cap.
- Periodic stamps used unwrapped page keys, so two images at a torus seam could
  acquire independent histories. A raw previous→current sweep could likewise
  turn a short seam crossing into a world-long corridor.
- A moving-brush sweep needs a continuity boundary. Roster order, a fog-off gap,
  a new spawn/reset counter, a same-step seek, landing/home return, scripted
  evacuation, and an absolute save restore must not be treated as one flown
  segment. Endless positions themselves are absolute and do not wrap.
- The chunk/mesh-like structure is not, by itself, a demonstrated cause. The
  concrete defects above are lifetime, coordinate, and discontinuity bugs in
  that structure. No real-browser reproduction was available to prove which one
  produced the user's exact frame.

The implementation does not solve the mask by writing every screen pixel in JS:
the useful state is sparse, persistent world-space history on an effectively
unbounded endless map. Visited pages are stamped incrementally and only visible
pages are composited through Canvas2D `destination-out`; a direct full-screen
solve would resample/rebuild that view at every camera change and upload a
full-screen image. This is an architecture choice, not a claimed measured
browser speedup.

## Changes

- `gui_draw_world.js`: 200-world-unit pages now use 50×50 canvases (4 world
  units per mask pixel), with a 4096-page cap. Thus
  `4096 × 50 × 50 × 4 = 40,960,000` raw RGBA bytes, the same raw budget as
  `256 × 200 × 200 × 4`, while retaining 16× as many world pages. This accounting
  excludes browser canvas/object overhead and is not a hard total-memory cap:
  protected active discs can exceed the ordinary-page limit. Empty corner pages
  are no longer allocated. Periodic keys are canonical; moving discs are matched
  by source id and swept only when `liveSteps` advances. Periodic sweeps use the
  minimum-image delta; endless sweeps retain absolute deltas. Fog suspension and
  restore break the previous sample without deleting old paint.
- `gui_practice.js`: pooled moving-id/step metadata distinguishes flying ships
  from fixed geometry. Landed/home-return and scripted evacuation samples are
  fixed stamps, not invented straight corridors. Career collectors use the same
  metadata and stable fleet-record ids rather than roster positions.
- `gui_world.js`: endless absolute-state restoration calls `fogMaskSuspend()`
  before applying the restored world.
- `experiments/fog_mask_bench.js`: now executes the extracted production mask
  source with real `@napi-rs/canvas` rasterization. It checks retention, swept
  alpha, same-step seeks, periodic seams/canonical storage, and re-fog/current
  discs. Composite timings include a 1×1 readback flush per frame, medians, and
  alternating A/B order. `experiments/logs/fog-mask-pixels.txt` was regenerated;
  its earlier unflushed timings are not evidence.
- Focused regressions were added to `freefly_fog_test.js`, `endless_save_test.js`,
  and the actual circle/page intersection check in `endless_slide_test.js`.
  `lexicon.md` now describes the current resolution, bounded history, and
  evidence limits.

Nearest-neighbor compact-page compositing was faster in a synthetic probe, but
showed stair-stepped edges and was not adopted. Device-pixel snapping and an
adaptive coarsening idea were also not integrated: neither had browser or
visual-equivalence evidence. Smooth compositing remains enabled.

## Flushed measurements

Latest manual Skia CPU fixture (1920×1080 CSS, 150 visible plus 300 offscreen
pages; not a real-game frame measurement), from `experiments/logs/fog-mask-pixels.txt`:

| case | DPR 1 median | DPR 2 median |
| --- | ---: | ---: |
| 200×200 source pages, smooth | 14.523 ms | 64.309 ms |
| 50×50 source pages, smooth | 15.068 ms | 65.816 ms |

The compact smooth pages are not consistently faster. These numbers do not
validate the earlier speedup claim and must not be extrapolated to Chromium or
to the exact endless workload. The PIXELS lines in that log isolate write/upload
costs; they are not a complete direct-pixel mask-solve comparison.

## Validation

- `node experiments/freefly_fog_test.js` — **37 checks passed**.
- `node experiments/endless_save_test.js` — **19 checks passed**, including the
  explicit restore-suspension/no-corridor regression.
- `node experiments/endless_slide_test.js` — **17 checks passed**.
- `node experiments/freefly_mask_test.js` — **6 checks passed**.
- `node experiments/camera_view_test.js` — passed.
- `node experiments/career_fleet_test.js` — passed after the stable fleet-id
  collector change.
- `node experiments/fog_mask_bench.js` — all raster assertions passed; log
  regenerated as above.
- `node --check` on touched JavaScript and `git diff --check` — passed.
- `node experiments/periodic_gui_test.js` — fails at the pre-existing
  `interior circle blits 1 copy` assertion (`2 !== 1`). The clean archived base
  at `3c97a77` fails identically; it was not changed or hidden.

## Limits and next step

No Chromium, Playwright, or Puppeteer executable was available. DOM stubs are
not browser pixel tests, and Skia CPU raster is not the browser's Canvas2D
implementation. The cap is still finite: an arbitrarily long flight can
eventually evict old history, and 4-unit mask pixels soften edges at deep zoom.
The exact reported endless CPU glitch therefore remains unconfirmed in a real
browser despite the concrete fixes above.

Next step: run a real-browser CPU-mode endless flight with fog enabled, record a
long trajectory plus frame times and screenshots at the old 256-page boundary,
a periodic seam (where applicable), deep zoom, and save/restore. If rectangular
history loss remains, capture the trajectory length and visible page keys before
considering a hierarchical/coarsened archive; do not respond by merely raising
the cap again or by adopting nearest pixels without a visual comparison.
