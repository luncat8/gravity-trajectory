# Research findings index

Original measurements and reasoning: `0.8.19-worklog.md`, especially visual
check round 3, economy launches, and steered (flock) ships. Values below describe
that experiment, not current runtime behavior or future acceptance thresholds.

- Ballistic paths followed the sampled game field: second-difference checks
  agreed with acceleration within 0.02 px/min². Lack of visible curvature was
  not necessarily a solver bug.
- Straight port↔planet-ring shuttles accounted for about 35% of path length and
  occupied the area where bending should be strongest. Plummer softening makes
  a very close centre pass bend less than a pass near the pull peak (~42 px).
- Nearest-straight-bearing shooting tends to avoid dramatic flybys; the strong
  planets often have no trade ports. Physically accurate is not automatically
  visually interesting.
- Fixed low launch speed could not escape strong wells. Sampling the line's
  potential climb and using sqrt(spare² + 2·climb) improved connectivity but
  added field samples/searches. Retiming the physical law with TIME_STRETCH
  restored approximate cadence, not economic equality.
- A moving-port arc is tied to its departure time, so it cannot be cached like
  a static planet-pair arc. Planet-pair caching reduced work but needed speed
  classes, signatures, invalidation and straight shuttle composition.
- Reported seed-7 totals over 240 trade minutes: planet arcs 273 departures,
  78% curved, 72 solves, 24 ms wall; port arcs 334 departures, 54% curved,
  334 solves, 302 ms wall. Torus planet case: 489 departures, 79% curved,
  276 solves, 212 ms. Worklog has context; these are not frame guarantees.
- The script-only steered-agent prototype was not retained as source. Its
  findings are preserved: weak engines could not escape wells; gravity-scaled
  engines connected roughly 35–40%, with trapping/local-minimum and collision
  failures. A precision-routing goal would require more planning complexity.
- DOM stub `performance.now` is frozen within a frame: a displayed zero solve
  time in that harness is not evidence of zero browser cost.

## New visual-only experiment is a different objective

Do not carry over the old requirement that an agent reliably delivers actual
cargo or reaches a moving port. Random speeds/bearings, attractive failed
explorers, occasional planet-boundary successes and reusable visual paths are
useful by themselves. Cheap bends, fitted playback and waiting on the destination
planet preserve the independent straight-line trade schedule. No connection-rate
floor or physically exact launch is required.
