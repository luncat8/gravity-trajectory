# Deferred: physical background trade trajectories

Deferred 2026-12-03: the trajectory calculation is not worth its performance
cost and complexity. Nothing in this directory is loaded by the game or the
active experiment runner. Keep it as research, not as a runtime fallback.

Active background trade choices are **off** and **port–port line**. The economy
always uses straight rendezvous lines. The independent future visual-only
bent-line/flock plan is `../../../0.8.9-plan-trade-trajectories.md`.

## Inventory

| artifact | contents |
|---|---|
| `code/trade_arcs.js` | original leapfrog shooter, secant/bracket search, economy launch-speed calculation and time-stretch constants |
| `code/orbit_sim.js` | original integrated port-arc and cached planet-arc laws, field signature/cache, diagnostics and per-ship paths, alongside their economy context |
| `code/orbit_view.js` | original arc interpolation/rendering and pre-history field hook, alongside renderer context |
| `code/gui_world.js` | original four-mode UI, law switching/restarts, field preparation and pull/spare tuning |
| `integration-removal.patch` | removal diff preserving ancillary wiring in HTML, CSS, composer, settings, sharing, map loading, HUD and save/restore; reverse direction recovers that wiring |
| `experiments/trade_arcs_test.js` | original solver, closure, cadence, field-consistency, cache and torus checks |
| `experiments/trade_view_dom_test.js` | original arc-mode page/URL/tuning/pre-history checks |
| `0.8.9-plan-trade-trajectories.md` | deferred physical trade/tow specification and historical status |
| `original-source-note.md` | source note before the visual-only decision; includes the independent field/GPU ideas for context |
| `0.8.19-worklog.md` | measurements, visual diagnosis, decisions and unlanded steered-agent findings |
| `0.8.19-curves-*.png` | four diagnostic/preview screenshots referenced by that worklog |
| `findings.md` | short research index and distinction between old and new flock goals |

Integrated files are **original snapshots**, not standalone replacement modules.
Their unrelated surrounding code is retained so the deferred paths are readable
and recoverable without inventing missing context. Historical paths in the old
plan/worklog/scripts name their original locations; use this inventory to find
moved files. Do not run the archived tests directly against the active line-only
runtime, and do not add them back to the normal test tiers.

## Reproduce or revisit

The complete original experiment is commit
`7c913832a69dfcfe84ce69d29f1b3e117fff56b0`. A separate research checkout of that
revision has the original paths/load order and can run:

```sh
node experiments/trade_arcs_test.js
node experiments/trade_view_dom_test.js
```

Alternatively, in a separate research copy, restore the snapshots to their
original root names, put the archived experiments back under `experiments/`,
and reverse-apply `integration-removal.patch`. The patch is an exact record of
this deferral, not a promise to apply after future refactors. The original
commit is the reproducibility baseline.

The physical evacuation hop-chain/tow proposal was not implemented; it remains
in the deferred plan. Do not make visual work depend on it or silently alter
the existing evacuation fare/time rules.
