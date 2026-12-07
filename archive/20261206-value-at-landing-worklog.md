## Value-at-landing probe — the emissary's +21 named, flag-matched controls in place

Next step of `20261206-balance-quest-reward-rot-report.md`: log what each
persona actually collects at each landing (and the planet's accrued value at
arrival) to name the routing mechanism behind the emissary's +21 before any
scoring lever is considered; plus flag-matched controls for the precision
pass. **Measured — the mechanism is named; no scoring lever touched.**

## The probe

- `career_gravity_bench.js` gains `LAND=1` (off by default, so the default
  output stays byte-identical). It installs two record streams over the
  rivals' flights:
  - `HARVEST` — one record per visit harvest: every planet a flight *enters*
    (the entry harvest) plus the impact-step harvest of the landing planet,
    with the planet's accrued visit value at harvest and what was actually
    collected (0 when the report fails). The harvest runs inside
    `stepHarvest`, whose internal `harvestPlanet` binding cannot be wrapped
    from the bench, so the wrapper diffs the ledger's inside-set and the
    market's visit clock around the call to recover exactly the harvested
    planets (`planetProfitAt` against the pre-harvest clock).
  - `LAND` — one record per landing: the landing planet's accrued value at
    arrival (read before the impact step harvests it), what the landing
    itself collected, the flight's visit income (`shotGain`) and the quest
    the flight served (`careerLand` fills the flight-level facts).
- `BRIBE=0|1` pins every rival's bribe flag (off by default). The emissary
  and builder rows never take bribes (`bribes: false`); the uniform
  control's seeded roll is the confound the precision pass has to remove.
- `experiments/landing_cast_ab.js` parses the probe lines, checks the
  per-flight identity (Σ flight visits = the INCOME visit line) and prints
  per-cast R1 means plus the paired per-seed Δ against the control.
  `--nobribe` pairs the casts against the `BRIBE=0` control.

Four flag-matched casts × 6 seeds × 1200 s, same flags as the recorded A/B
plus `LAND=1` — `experiments/logs/0.8.3-landing-{uniform,emissary,builder,
uniform-nobribe}.txt`; analyses in `0.8.3-landing-cast-ab{-nobribe}.txt`.
The seed lines are byte-identical to the recorded A/B (the probe reads only),
and the identity closes (Σ flight = INCOME visit, gap ≤ 0.21 cr, the log's
2-decimal rounding).

## Findings

**1. The visit income is entry-harvest along the flight route — the landing
itself collects nothing.** `landing collected` is 0.00 in every cast: the
impact step enters the landing planet's system and harvests it there, so the
planet's accrued value at arrival is only the small regrow since that entry
(`landing accrued` 0.70–2.70 mean). "Landing harvest on its routes" (the
previous report's wording) is the harvest along the flight that ends in the
landing — per-flight visit income, collected at system entries.

**2. The emissary's +21 is a routing effect: more harvests per flight, not
more per-harvest value.** R1 means (cr / 1200 s):

| | uniform | uniform BRIBE=0 | emissary | builder |
|---|---|---|---|---|
| landings | 18.17 | 19.83 | **15.50** | 18.50 |
| harvests | 161.5 | 176.8 | **181.8** | 154.8 |
| harvests / landing | 8.9 | 8.9 | **11.7** | 8.4 |
| per-harvest accrued | 0.364 | 0.363 | **0.440** | 0.300 |
| accrued / landing | 3.26 | 3.24 | **5.19** | 2.51 |
| flight visit | 58.49 | 61.92 | **77.52** | 45.26 |
| visit (INCOME) | 58.49 | 61.91 | 77.32 | 45.26 |

The emissary makes **fewer** landings (15.5 vs 18.2/19.8) but each flight
crosses **more** planet systems (11.7 entry harvests vs 8.9) at a slightly
higher per-harvest value (0.44 vs 0.36), collecting 5.19 cr per landing
against 3.24/3.26. Paired Δflight vs the seeded control **+19.03** (5/6
seeds positive), vs the flag-matched control **+15.60** — the visit surplus
the income A/B recorded (+18.8/+15.4) is this routing difference. The quest
bias re-ranks the shot scoring toward longer, multi-system routes; it is
**not** quest completions (quest landings 0.2–0.7 per company; the earlier
one-delivery-across-eighteen-runs finding holds).

**3. The builder's deficit is not the bribe flag.** Flag-matched, the
builder still trails by **Δvisit −16.64** (seeded control: −13.23): it makes
about the same number of landings (18.5) but harvests fewer planets per
flight (8.4 vs 8.9) at a lower per-harvest value (0.30 vs 0.36), collecting
2.51 per landing. The deficit is mechanism-level routing/harvest, not the
seeded bribe income — the previous report's "flag-excluded ≈ parity" reading
was the control's bribe draw, not the builder's routing.

**4. Flag-matched controls change the control itself.** The uniform control's
seeded bribe roll confounds routing, not just income: with `BRIBE=0` its
visit income is 61.91 against the seeded control's 58.49 (bribe-taking
changes the routes). The precision pass must run `BRIBE=0` controls (or
report the flag split) before anyone reprices pads or scoring.

## Validation

- `node --check` on the edited bench and the new analysis script.
- Default bench output byte-identical (both new flags off); the probe reads
  only — the seed lines of all four casts reproduce the recorded A/B exactly.
- The per-flight identity closes on every cast (Σ flight visits = INCOME
  visit, gap ≤ 0.21 cr from the 2-decimal log lines).
- No game file changed — only `experiments/` tooling, logs, README, and the
  worklog.

## Next step

1. **Scoring-lever pass, now with the mechanism named**: the emissary's edge
   is route coverage (harvests per flight), so a scoring lever would bend
   route length/coverage — measure a route-coverage term (or the quest
   weight's effect on harvests-per-flight) against the flag-matched
   `BRIBE=0` control before touching weights. The builder's deficit is the
   same lever in the opposite direction.
2. **Flag-matched precision pass**: 40-seed holdout with `BRIBE=0` controls
   and the flag split reported per cast — the seeded-control numbers above
   must not be reused for precision claims.
3. (carried) Rebellion target first, rot rate second; commercial EMC shares
   + rival-rail tax still unmeasured.
