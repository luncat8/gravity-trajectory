## Route-coverage lever + flag-matched precision pass — built, measured, lever off

Follow-up to `20261206-value-at-landing-worklog.md` §Next step 1 and 2: build a
scoring lever that bends route coverage (harvests per flight) and measure it
against the flag-matched `BRIBE=0` control; then run the 40-seed holdout with
flag-matched controls. **Measured — the lever exists and is falsified at every
price tried; the holdout names the emissary's edge but does not clear zero.**

## 1. The lever (`COVER`)

The landing score gets one more term: `careerEval.cover`, priced by
`careerCoverValue` (`CAREER_COVER_VALUE = 0` in `gravity_bot.js`, i.e. off) times
the number of harvest events a trace makes **after its launch pad**. The origin's
own row is not coverage: it is paid before the shot (or joins the prefix in a
burn). Sources, all from the trace already priced:

| path | count | where |
|---|---|---|
| live probe | `predLogCount` rows ≠ origin | `careerScoreFlight` |
| one-burn price (prefix + burn) | joined rows ≠ origin | `careerBurnVisitPay` → `careerBurnPrefix.joinedCount` |
| stored book shot | stored `logCount` rows ≠ origin | `careerScoreStored` |

`careerScoreFacts` takes it as a new trailing `harvests` argument, records
`careerEval.harvests` / `careerEval.cover` and adds `cover` to the returned
score **after** the persona delta, so it is a plain score term: every character
prices it identically, and `raw score + persona delta + cover` reconciles. The
lever is not a persona weight and does not touch cash flow, legality or the
candidate search.

Fixtures (`experiments/career_persona_test.js`, two new cases):
- lever off → `careerEval.cover = 0` and the score is the control sum on every
  persona; `careerEval.harvests` still reports the count (it is a fact, not a
  price);
- 0.5 × three rows after P0 → exactly +1.5 on uniform, builder, emissary,
  rocketeer and racer alike, with `taskPay` and the persona delta unchanged;
- a marginal claim-vs-route pair (claim worth 4 raw against a delivery worth
  0.5 that sweeps one extra system) flips from `claim` at 0 to `route` at 0.75.

Bench knob: `COVER=<cr>` in `career_gravity_bench.js` (absent → `careerCoverValue`
stays 0, default output byte-identical — checked against the stashed tree).

## 2. Cover sweep — 12 seeds × 1200 s, `CHARS=uniform BRIBE=0`, R1

`experiments/cover_cast_ab.js` (new) pairs the `HARVEST`/`LAND`/`INCOME` probes
and the seed lines against the same-seed `COVER=0` run. Logs:
`experiments/logs/0.8.3-cover/0.8.3-cover-uniform-b0-cover{0,0.1,0.25,1}.txt`,
analysis `0.8.3-cover-sweep-ab.txt`.

| arm | harvests/flight | Δharvests/flight | harvest collected | Δvisit | Δpurse (seeds up) |
|---|---|---|---|---|---|
| control (0) | 7.05 | — | 63.37 | — | — |
| 0.1 | 8.13 | **+0.98** | 52.69 | −9.33 | −0.50 (5/12) |
| 0.25 | 8.70 | **+2.01** | 53.59 | −10.07 | −2.25 (1/12) |
| 1 | 7.43 | +0.56 | 52.57 | −13.59 | +0.58 (4/12) |

The lever does what it says to the *count* (harvests per flight up 2.0 at 0.25,
9/12 seeds) and nothing good to the *money*: fewer flights (−2.3 flight at 0.1
and 0.25), fewer landings, and −10 visit income at every price — per-harvest
value falls faster than coverage rises, because the extra systems are the ones
the market already drained (the emissary's route pays 0.44/harvest against the
control's 0.36, a coverage *with* value edge that a flat price cannot buy). The
6-seed pre-run at 0.25 and 1 showed the same direction (Δpurse −2.25 / +0.33,
Δvisit −14.4 / −19.8), so the 12-seed reading is not a seed-pick. **Falsified:
do not ship a flat coverage price; a live term would have to price per-system
accrued value, which the visit walk already does.**

## 3. Precision pass — 40-seed holdout (61–100) × 1200 s, `BRIBE=0`

First holdout run of the career bench. Three flag-matched arms × 40 seeds,
`COVER=0`: `CHARS=uniform` (control, seeded R2), `CHARS=emissary`,
`CHARS=builder`; every rival pinned `BRIBE=0`, R1 rows only, one paired
observation per seed. Logs keep the `seed` and `INCOME` lines only (the
`LAND`/`HARVEST` streams would double a 1.3 MB artefact and are reproducible);
analysis by the new `experiments/cast_pair_ab.js`
(`experiments/logs/0.8.3-holdout40-cast-pairs.txt`).

| R1 (61–100) | purse | profit | visit | quest | flights | pads | race wins | reach |
|---|---|---|---|---|---|---|---|---|
| uniform | 12.10 | 33.3 | 52.9 | 2.43 | 19.4 | 4.22 | 0.35 | 4.5 |
| emissary | **15.39** | **38.9** | **58.7** | **3.58** | 19.7 | 4.33 | 0.33 | 4.4 |
| builder | 10.81 | 32.4 | 50.8 | 2.20 | 20.1 | 4.47 | 0.28 | 4.4 |

- **emissary − uniform**: Δpurse **+3.29**, strict **18W/15T/7L**, sd 16.91, se
  2.67, 95% **−1.95…8.54**; Δprofit +5.58 (18/15/7), Δvisit +5.85, Δquest
  +1.15, Δbribe 0.00 (flag-matched). The sign is right, the sample is not big
  enough to exclude zero, and the 15 ties are the seeds where both companies
  end on the same ladder. This is the same +15 visit the 6-seed pass saw,
  now diluted to +5.9 across forty seeds: the 1–6 seeds were a **lucky
  development sample**, which is exactly why the holdout exists.
- **builder − uniform**: Δpurse **−1.28**, strict **10W/16T/14L**, 95%
  −3.28…0.72 — a small deficit consistent with, but not proof of, the
  mechanism-level routing gap. Not a bribe artefact (Δbribe 0.00).
- Both arms moved quest income the right way for their table row (emissary
  +1.15, builder −0.23) while their bribe lines are flat, so the flag split
  asked for by the previous worklog is closed for this pass.

Also checked: `BRIBE=0` really reaches the run (every INCOME line `bribe 0.00`),
and the seed lines are byte-stable across the runs of the same arm.

## Validation

- `node --check` on the edited parts; `node experiments/run_fast.js` → **all
  checks passed · 219 s** (the two documented `KNOWN_RED` files unchanged).
- `experiments/career_persona_test.js` → green, including the two new coverage
  cases.
- Default bench output byte-identical to the stashed tree (2 seeds × 400 s
  compared verbatim) — both new knobs off by default.
- `bot_gravity_test.js` stays red exactly as documented on clean main
  (`P9 insufficient kit budget`); no new red.

## Next step

1. **The lever is settled: no flat coverage price.** If routing is bent again,
   price it per-system (accrued since last visit), or bend the emissary's
   *route length* through the quest weight's search — not the score.
2. **Precision needs more seeds, not more arms**: the emissary's +3.29 purse
   (95% −1.95…8.54) needs ~(1.96·16.9/1.5)² ≈ 490 paired seeds to resolve at
   1.5 cr, or a lower-variance metric. `Δprofit` has the same spread; the
   free lever is a longer run per seed (1200 s → 2400 s halves flights' noise at
   ~2× CPU) or paired *same-seat rotation* over development seeds, which the
   plan allows.
3. (carried) Rebellion target first, rot rate second; commercial EMC shares +
   rival-rail tax still unmeasured.
