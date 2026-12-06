## Review of the previous pass (before touching anything)
- **The builder reading didn't hold**: it doesn't "convert purse into pads" — R1 property is builder 21.7 cr vs control 32.0 (fewer pads too: 23 vs 26), so asset-valued the gap *widens* (34.2 vs 55.4). Its deficit is income-side.
- **The money-k logs predate the persona halving** (fresh `KMULT=1` seed 1: rot 14.4 / purse 125.3 vs recorded 20.2 / 56.3; only the 6-seed TOTAL matches) — so the longer-horizon question had to be re-measured with both laws fresh.

## Next step 2 — quest-reward / pad-payback pricing: **measured, neither lever**
New `INCOME=1` flag on `career_gravity_bench` + `experiments/income_cast_ab.js`, three casts × 6 seeds × 1200 s (PURSE rows reproduce the recorded A/B seed-for-seed; identity closes to 0.000 cr):

| R1 mean (cr) | uniform | emissary | builder |
|---|---|---|---|
| visit (+unsettled) | 58.6 | **+21.0** | −12.9 |
| earned (quest/sport) | 0.56 | +0.17 | −0.56 |
| bribe | 10.17 | −10.2 (flag) | −10.2 (flag) |
| build | 32.0 | −8.7 | −10.3 |
| **purse** | 23.35 | **+15.39** | **−11.21** |

- The emissary's surplus is **landing harvest on its routes** (+21 cr), not quest cash — six seeds produce *one delivery (1.20 cr)* across eighteen R1 runs. Quest-reward pricing moves ~0.2 cr of the +15.4.
- The builder's −11.21 ≈ **the control's seeded bribe income** (uniform's draw took bribes in 4/6 seeds); flag-excluded it's at ≈parity. Pad payback doesn't address a builder that builds less than the control.

## Next step 3 — rot-rerate: **measured, no change**
Both laws fresh, 800 s and 2400 s (`money-k-long-{old,new}-{800,2400}.txt`):

| horizon | law | rebel/seed | mean rot |
|---|---|---|---|
| 800 s | old / shipped | 0.3 / 0.3 | 25.8 / 28.9 |
| 2400 s | old / shipped | **5.0 / 5.3** | 38.7 / 40.1 |

Rebellion climbs with *horizon under both laws* — the plan's trigger («if rebellions rise, lower the rot growth») is **not met**; the regen's +3.1 rot rise at 800 s shrinks to +1.4 and never reaches rebellion counts (while delivering +39 % visit income and a tighter spread, ×1.4 vs ×2.6). README's «0.1/s» text stays. Halving `CORRUPTION_PASSIVE_RATE` is parked behind a *rebellion target* first.

## Validation
- Fast tier **all checks passed · 288 s**. One snag resolved honestly: `two_leg_test` tripped its 60 s hang guard (66–68 s of CPU here, green standalone, unchanged with the tree stashed — not this diff); raised its listing 6 → 70 per the existing `fair_start_gui_test` precedent.
- No game file changed — only `experiments/` tooling, logs, README, and the worklog.

**Next step** (in the worklog): a **value-at-landing probe** — log what each persona actually collects at each landing (and the planet's accrued value at arrival) to name the routing mechanism behind the emissary's +21 before any scoring lever is considered; plus flag-matched controls for the precision pass.