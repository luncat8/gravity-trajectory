
## fuel collector

→ **in code** · `orbit_tech.js` `FUEL_COLLECTOR` (`FC-1`: 24 cr, 10 t), `gravity_sim.js` `ATMOS_DRAG` 6 px/s² × the local density (`atmosphereDensity`: 1 at the core → 0 at the edge, ×5 while scooping), `FUEL_COLLECT_KG_PER_SEC` 14 kg/s **descending only** · `../archive/0.8.21-plan-explorer-career.md` §5, universal rule `0.8.22` · measured (`../experiments/logs/0.8.22-explorer-balance.txt`): a crossing scoops 3–5 kg median (40 kg at best = a full FT-1), worth 0.2–0.4 cr at the fuel price, so the collector is range gear, not income; the drag changes the end of 53–75 % of crossing flights and captures 12–31 %; the atmosphere edge is `f(gas amount)` (`ExplorerRoster.gasAmount`), 0.35–1.0 × the port-orbit disc.

**Balance pass (2026-12-11, gas escape):** the reported defect — a scooped tank could not climb back out of a gas world — was two things at once. `FUEL_COLLECT_KG_PER_SEC` is now **56** (×4 the 14 above), so a graze of a 300 px disc fills ≈26 kg and a dive a whole FT-2; and the IMP ladder became an *escape* ladder: IMP-1 keeps 260 s (the space nudge, unchanged so `maxdist-imp` is untouched), IMP-2 goes to 32 kN / 1200 s and IMP-3 to 48 kN / 2000 s with the same masses. Measured on the shipped practice field (seed 21250, `experiments/atmos_escape_test.js`): the escape Δv of a gas disc is 3 px/s at 0.95 of its radius, ~14 at 0.9, ~31 at 0.8, ~50 at 0.7 and 88–116 at 0.4 — so a full FT-1 on IMP-2 (≈22 px/s) still cannot leave, the practice fit (IMP-2 + FT-2 + FC-1, ≈48) clears 0.75 R, IMP-3 + FT-2 (≈77) 0.5–0.6 R and IMP-3 + FT-3 (≈133) the deepest start. Fuel, not thrust, is the binding constraint per tank; the per-burn cap (thrust × `BURN_SEC` / wet mass) sets how many burns a climb takes.

**Balance pass (2026-12-13, endless ×1):** the scoop law went back to **14 kg/s** — the endless explorer at career gravity (`gravityScale 1`) makes every disc a braking/scooping event, and 56 kg/s turned hangs into the only winning move. The law is unchanged for bounded practice; the anchors that quoted 56 now scale with the rate instead of hard-coding it: a 300 px graze fills ≈6.5 kg (`explorer_atmos_test` band `20·RATE/56 … 35·RATE/56`), and `atmos_escape_test`/`free_fly_page_test` read `GravitySim.FUEL_COLLECT_KG_PER_SEC` for their floors and labels. The endless balance (`endless_explorer_test --balance`) passes at 8/10 e3 / 1/10 e2 with IMP-e3 isp 36000 and IMP-e2 isp 18000 — the efficiency, not the scoop rate, is what pays for the ×1 field's avoidance burning.

→ **decisions (2026-12-11, asked after the practice repair)** — three answers,
kept as given:

- *"IMP-2 + 50% FT-2,"* — the practice fit is IMP-2 with a **half-full FT-2**, so a
  dive is for fuel: `PRACTICE_FUEL_FRAC` 0.5 and `practiceFuelKg` in
  `game_career.js`, used by `openPracticeFlight` and by `practiceReturn`. Measured
  (`atmos_escape_test`, new check): ~24 px/s of Δv leaves from 0.85 R and stalls
  at 0.8 R, where a full FT-2 (~48) clears 0.75 — the scoop is what buys a deeper
  start.
- *"draft said - random commercial facilities. so build random level comercial EMC
  with bat and soler"* — already shipped as `random commercial rails` (`&rc=1`):
  `commercialPadRecord` rolls one tier per planet and returns that tier's EMC with
  its matching solar panel, battery and full charge, so nothing to change. The
  practice's free pad *gear* is not a problem to solve: the practice is the
  sandbox, the rolled rails belong to the seeded world.
- *"there are no limits. remove if some low quality LLM hallucinate such. we made
  proposed collection speed and draft said quick panel in this mode to adjust this
  and other settings as draft said"* — no artificial dive-yield ceiling: one dive
  may fill a whole FT-2 (≈26 kg at ×4 the old rate). The `#freeflyPanel` knobs
  (radius/density/gas worlds/all-atmospheres/stars, all live since 0.8.24) are the
  way to tune the gas economy, not a cap on a dive.

**Universal rule (2026-12-11):** the collector only scoops while the ship's distance to the planet *decreases* — ascending switches it off, so a launch cannot refuel itself and an `IMP` pair can climb out of a gas world after a fill. The scoop rate doubled (4 → 14 kg/s) and became density-weighted, so the fly-through anchor (≈8 kg, 20 % of an FT-1) still holds on a graze while a deep dive fills a whole FT-1. `ATMOS_DRAG` is now the *whole-disc* brake, not a flat constant: a rim graze barely brakes, a deep pass pays the whole number, ×5 more while the ram scoop works. Friction scale slider (`atmosDrag`, 0…4×) and prediction-parity fuel (`routeFuelKg`) are page-side.

heavy endgame career ship's equipment. 

feel free to choose good numbers. i suggest :
mass 100% of initial ship
price 20...30cr, more then EMC-3
typical fuel tank ft-1 20% fill during 1 fly in gas atmosphere by parabola or 50% during cycle orbit. 
collection speed constant under atmosphere altitude.

### movement in atmosphere gas

no friction for now. in base career ship just landing on planet if fly too close. in explorer-mode adv career we will implement atmosphere brake depends on density.

landing possible

### map generation

gas planet's atmosphere size (max distance altitude from planet) = f(gas amount, G)
probability = f(G), G<2.5 is rare to have fuel
gas amount = random

big gas amount -> atmosphere level is up to drawn orbit distance.
low amount - need fly very close to collect fuel.

i expect 1..2 gas planets per 13


### render draw atmosphere






