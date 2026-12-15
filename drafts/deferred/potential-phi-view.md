# Deferred: true gravitational potential (φ) view

Deferred 2026-12-15. The `potential` backdrop moves to pull magnitude
(`0.8.34-plan-potential-view-and-far-border.md`): colour from the
log-compressed actual acceleration `|a|`, alpha from a signed zone sum. A map
that colours true gravitational potential is kept here as an idea, not as a
planned feature. Nothing in this file is loaded by the game or a test tier.

## What was on the table

- **Plummer potential** — `φ = −Σ μM / √(r² + SOFT²)` evaluated with the same
  bodies as the field. Signed wells and hills, unbounded far from every body, so
  a colour scale needs a reference point or compression. On a bounded map the
  zero of φ is arbitrary; on a torus the mean has to be subtracted.
- **Poisson solve** — the torus already solves a mean-zero φ channel in the FFT
  snapshot (`GravityFFT` `phi`, `samplePhi`); a bounded Poisson solve would be a
  new solver with boundary conditions, not a resample of an existing grid.
- **Endless φ** — the hierarchy answers force only (`createFieldQuery` returns
  `fieldX`, `fieldY`). A converged potential would need a new shell summation
  and a zero reference; no measurement exists.

## Why it is deferred

- The view's question is where gravity pulls hard and which way, which `|a|`
  answers directly and with anchors that already exist (`A_REF = MU/SOFT²`).
- φ's visual meaning depends on an arbitrary zero and a scale, and none has
  been chosen by a human note.
- The periodic `potential` view currently shows φ, which is why its tag says
  `periodic φ`; `0.8.34` unifies it with the magnitude law. The FFT `phi`
  snapshot and `samplePhi` remain for the visual-only trade lines.

## Questions a future plan must answer first

1. Which law: softened direct φ, a bounded Poisson solve, or only the mean-zero
   torus grid?
2. What zero and scale make the colours readable across seeds — a fixed
   reference, the screen's own range, or a signed palette like `ZONE_NEGATIVE`
   / `ZONE_POSITIVE`?
3. Does the periodic torus keep a distinct φ rendering, or does φ become an
   optional second layer behind the magnitude map?
