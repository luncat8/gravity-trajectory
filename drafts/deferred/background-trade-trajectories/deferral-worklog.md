# Background trade deferral — 2026-12-03

- Preserved physical trajectory solver, integrated implementation snapshots,
  ancillary removal patch, old tests/plan/source note, worklog and four screenshots
  here. `README.md` is the inventory; `findings.md` indexes the research.
- Removed arc laws, caches, buffers, tuning, statistics, field-before-history
  setup, URL law handling and arc-specific restore hooks from active code.
- Kept off and port–port line (default) as local presentation choices. Neither
  resets the world or stops the economy. Invalid stored choices use the normal
  enum default. No solver is required by Node or loaded by the page.
- Rewrote the active 0.8.9 plan for visual-only bent-line/flock variants of
  port–planet~planet–port. Updated draft/README indexes and removed physical-trade
  dependencies from the independent precalculated-field and GPU plans. No new
  visual modes or evacuation changes implemented.

## Validation

- `node experiments/run_fast.js --keep-going`: passed with the runner's known
  `balance_knobs_test.js` pre-0.7.42 state-hash mismatch; no new fast-tier failures.
  Includes saved-map capture/restore, periodic physics and route-mask tests.
- `node experiments/settings_presets_test.js`: passed all seven sections.
- `node experiments/trade_view_dom_test.js`: passed six checks. Covers offered
  choices, no solver load/allocation, no reset/state mutation, hidden/visible
  economic parity after frames and large clock jumps on bounded/periodic worlds,
  local persistence, saved-map boot and moving-source behavior.
- `node experiments/dom_smoke.js`: SMOKE OK, including replay and evacuation.
- One-off original-line-law comparison: loaded the preserved original Sim with
  its original solver dependency, then compared every retained current Sim
  field by JSON serialization after advancing both. Seeds 3, 7, 42; bounded and
  periodic; times 0, 420, 421, 600, 1000: all 30 full-state comparisons identical.
  Original-only arc fields were excluded; current economic state, event heap,
  geometry, traits, ships and colony records were compared.
- `git diff --check`: clean.
