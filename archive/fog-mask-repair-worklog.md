# Fog-mask and endless-reveal repair worklog

## Diagnosis

- Endless roster slides re-indexed `practiceFogKnown`, but the stable-ID delta store did not capture or restore `practiceRevealed`. A revealed planet could therefore return under a different slot with the wrong visibility.
- Restoring an endless save replaced the reveal arrays after the fresh run's initial fog synchronization. The saved flags were present, but `fogPredMask` and the scene mask could still describe the old roster until an unrelated fog event.
- `OrbitScene.setFogMask` ignored an equal-content replacement array and did not mark same-reference, in-place reveal changes dirty. `resetPracticeFog` also replaced its array without advancing the fog revision.
- The persistent noise mask retained every painted chunk and scanned the whole map. Its periodic compositor drew only one image per chunk, missing repeated torus images at zoomed-out views. A 256px paint grid also does not divide the periodic world dimensions, so wrapping individual chunks could mix tilings at an edge.

## Changes

- Added `practiceRevealed` to the validated endless delta types and capture/apply paths in `endless_world.js` and `gui_world.js`; the existing compact codec serializes it without a format change.
- Re-pushed the scene planet mask on endless roster rebuilds and forced fog-view/prediction synchronization after endless attach and save restore. `resetPracticeFog` now invalidates the fog revision when it replaces the reveal array; the noise-mask owner also tracks that array's identity so a reset cannot inherit old paint.
- Made `OrbitScene.setFogMask` adopt replacement arrays and repaint same-array, non-null updates.
- Kept the persistent chunk-mask design, but changed its paint chunks to 200px (a divisor of the 3200×2000 and 4800×1000 periodic worlds), enumerated every visible periodic image, and added post-paint LRU trimming. Active reveal discs are protected from eviction; old visible trail yields under pressure, and active reveal geometry is stamped again on subsequent frames.
- Added focused regressions for stable-ID reveals across slides and save restore, renderer mask replacement/in-place updates, periodic repeated images, cache trimming, and current-disc mask retention after an endless seam.

## Requested branch audit

- `154913702b047f1f193522f812d8f9496cc48c7a` is not an ancestor of `origin/main`, but its tree is identical to main's `38a7ea1e49612b1f4644937c72055f23963397b7` except for six deleted binary WebP smoke-test frames. Its GPU/classic-CSR implementation is already integrated by content; there is no unique code implementation worth restoring from this branch.
- `9c734379bdced386deec80c68350fbe2441ecb8e` is also not an ancestor of `origin/main`. Its `gravity_gpu.js` is identical to main's `dbb4e97d754a1c25d8412f8f25812752cbb905c4`, and its satellite/noise features are present on main. Its direct per-frame punch was superseded by the newer persistent chunk mask. Restoring old-3 wholesale would remove later behavior and is not recommended.
- Neither requested commit is an ancestor of `origin/main`; the distinction is ancestry versus content already integrated through later main commits. Branch deletion remains the user's action.

## Validation

- `node experiments/freefly_fog_test.js` — passed, 25 checks, including visible-history pressure and practice-reset invalidation.
- `node experiments/endless_slide_test.js` — passed, 17 checks.
- `node experiments/endless_save_test.js` — passed, 18 checks, including compact `practiceRevealed` serialization and restored renderer masks.
- `node experiments/explorer_fog_test.js` — passed (`R_BASE 260`, `R_RADAR 750`).
- `node experiments/free_fly_page_test.js` — passed, 51 checks.
- `node experiments/periodic_gui_test.js` — passed.
- `node experiments/camera_view_test.js` — passed.
- A repeated-slide stable-ID probe for seed `193847` — passed, 914 surviving-ID checks across prediction and scene masks.
- A 12-slide cache-pressure probe — no missing current reveal chunks; the active roster can exceed the old-history cap.
- `node --check` on touched JavaScript and `git diff --check` — passed.

No full experiment-folder run or DOM smoke was performed; the changes do not alter `index.html`, script order, or the composer. Validation uses the Node page/canvas stubs, not a real-browser pixel or WebGL smoke test.

## Limits and next step

The trim bounds old history, not the number of chunks needed by the active reveal roster; that active footprint is intentionally preserved and re-stamped. The next useful check is a real-browser visual pass over a periodic seam and a sustained endless flight, including the optional GPU noise path. No old branch needs to be restored for that check.
