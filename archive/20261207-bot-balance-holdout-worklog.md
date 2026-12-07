# 0.8.3 — fresh 40-seed persona holdout; recovery debt is legal

Date: 2026-12-07
Plan: `0.8.3-plan-bot-balancing.md` — continued from
`archive/20261207-cover-lever-precision-worklog.md`.

## Review of the previous task

The prior report's main conclusion still holds: the flat `COVER` score term is
falsified as a money lever and remains zero by default. This follow-up did not
change bot scoring, persona weights, or game rules.

The review did find a stale guard in `career_gravity_bench.js`: it treated a
negative purse as an invariant violation. That contradicts the shipped career
law: `checkEnded` starts the recovery window when a purse is negative, and
`career_bench.js` explicitly tests this state. In the first fresh-sample attempt,
seed 123 reached R1 purse −0.432 and seed 121 reached R2 purse −0.0834; both are
valid insolvency/recovery states, not a broken tank or invalid simulation. The
bench now checks only the actual fuel bounds and continues to retain its pad
charge reservation check. No game-law assertion was relaxed.

## Measurement

A second, disjoint 40-seed block checks whether the emissary's positive purse
signal recurs, with the same horizon and controls as the first holdout:

```text
SEEDS=101-140 SECONDS=1200 CHARS=uniform  BRIBE=0 PAIRED=1 INCOME=1 LOG=0
SEEDS=101-140 SECONDS=1200 CHARS=emissary BRIBE=0 PAIRED=1 INCOME=1 LOG=0
```

Logs: `experiments/logs/0.8.3-holdout40b-uniform-b0.txt` and
`experiments/logs/0.8.3-holdout40b-emissary-b0.txt`.

| R1 mean (1200 s) | uniform control | emissary |
|---|---:|---:|
| purse | 11.83 | 15.89 |
| profit | 30.2 | 33.9 |
| visit income | 48.8 | 52.8 |
| quest income | 1.80 | 4.15 |
| flights | 18.4 | 17.3 |
| pads | 3.83 | 3.77 |
| race wins | 0.30 | 0.17 |

Paired emissary − uniform deltas (40 seeds, R1; approximate normal 95% interval):

| metric | mean Δ | paired SD | SE | 95% interval | W/T/L |
|---|---:|---:|---:|---:|---:|
| purse | +4.07 | 16.47 | 2.60 | −1.04…+9.17 | 12/15/13 |
| profit | +3.74 | 21.85 | 3.46 | −3.03…+10.52 | 13/15/12 |
| visit | +3.95 | 19.88 | 3.14 | −2.21…+10.12 | 14/15/11 |
| quest | +2.35 | 9.47 | 1.50 | −0.59…+5.28 | 7/28/5 |

The sign repeats the previous 61–100 block's +3.29 purse difference, but this
fresh block's interval also crosses zero. Many paired outcomes tie; neither
40-seed block resolves a small persona edge. Bribe income is exactly matched at
0.00 per paired seed. The cast-pair checker also verified identical seed sets,
HQ rosters and R1 character labels, so this is a same-seed, same-seat comparison.
No tuning or parameter selection used either holdout.

Do not combine the two sequentially inspected blocks into a nominal 95% claim:
the second block was commissioned after inspecting the first. Report them as two
independent replications. The second block alone still does not establish an
emissary advantage.

## Changes

- `experiments/career_gravity_bench.js`: negative purse is no longer rejected;
  fuel bounds remain asserted. This matches the explicit insolvency/recovery
  contract in `game_career.js` and `career_bench.js`.
- `experiments/cast_pair_ab.js`: rejects duplicate or non-identical seed sets,
  checks per-seed HQ roster and R1 cast identity, requires paired bribe income
  to match, and reports paired intervals/W-T-L for purse, profit, visit, quest,
  flights, pads and wins instead of only purse.
- `experiments/README.md`: documents those checks and the expanded report.
- Two raw 40-seed logs preserve the commands and row-level outcomes.

## Validation

- Both complete 40-seed benches (1200 s per run, BRIBE=0) exited successfully;
  fuel bounds and reserved pad charge checks remained active.
- `node experiments/cast_pair_ab.js` on the fresh pair: accepted all 40 exact
  seed/HQ pairs and emitted the table above; every paired bribe delta was zero.
- The parser's HQ guard was challenged with a deliberately altered roster and
  rejected it at seed 61.
- A 1-seed/400 s `BRIBE=0` bench output compared byte-for-byte with the base
  script; normal output is unchanged.
- `node --check` on both changed scripts and `git diff --check` passed.
- No game, bot or GUI source changed, so no gameplay test tier was required.

## Next step

Keep the emissary edge provisional and do not turn `COVER` on. To resolve a
~1.5 cr purse effect at the observed paired spread, the plan's rough power
estimate still calls for about 460–490 independent paired seeds, or an
independently justified lower-variance primary metric. Otherwise continue the
0.8.3 balance queue with the rebellion-target measurement, then rot rate; the
commercial EMC shares and rival-rail tax are still unmeasured.
