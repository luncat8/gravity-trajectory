# Deferred: true gravitational potential (φ) view

Deferred 2026-12-15. The `0.8.34` plan
(`../../0.8.34-plan-magnitude-view-and-far-border.md`) adds pull magnitude as a
separate `magnitude` backdrop and leaves the existing `potential` backdrop
(its signed zone sum and the periodic φ tags) untouched. A map that colours the
true gravitational potential φ stays here as an idea, not as a planned
feature. Nothing in this file is loaded by the game or a test tier.

## What was settled

- **Bounded law** — a Plummer sum `φ = −Σ μg/√(r² + SOFT²)` over the same
  bodies as the field, with a **fixed zero and scale** (no per-screen
  normalisation), so the same world point reads the same colour from any
  camera.
- **Torus** — the mean-zero FFT `φ` channel the periodic snapshot already
  computes (`GravityFFT`, `samplePhi`); a torus has no boundary, so the mean has
  to be subtracted. The static periodic `potential` tag `periodic φ · FFT`
  already names this source.
- **Endless** — deferred. The hierarchy answers force only
  (`createFieldQuery` returns `fieldX`, `fieldY`); a converged potential would
  need a new shell summation and a zero reference, and no measurement exists.
- **Mode plumbing** — if built, a separate mode `phi` with `?view=phi` and a
  palette distinct from the zone ramp (`ZONE_NEGATIVE` / `ZONE_POSITIVE`), not
  a reuse of `potential`.

## What a future plan must still decide

1. The fixed reference: which radius/energy is zero (e.g. φ = −A_REF·SOFT at a
   `g = 1` centre is the body's own well depth), and how deep wells are
   compressed so the map stays readable without flattening distant ground.
2. The scale and palette: whether negative wells keep blue or a separate
   sequential ramp is used, and where the legend ticks sit.
3. Whether φ replaces the existing `potential` zone map (breaking its tests and
   the `periodic φ` tags) or joins as the fifth backdrop beside `magnitude`.
4. The cost: a direct φ is one more `inv = 1/√(r² + SOFT²)` per body per sample,
   so it can ride the existing magnitude cell grid as a fourth channel if the
   grid's cell size is acceptable for the smoother potential; the bounded
   Poisson solve would only be needed for a higher-fidelity map.
