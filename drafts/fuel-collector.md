
## fuel collector

→ **in code** · `orbit_tech.js` `FUEL_COLLECTOR` (`FC-1`: 24 cr, 10 t), `gravity_sim.js` `ATMOS_DRAG` 6 px/s² × the local density (`atmosphereDensity`: 1 at the core → 0 at the edge, ×5 while scooping), `FUEL_COLLECT_KG_PER_SEC` 56 kg/s **descending only** · `../0.8.21-plan-explorer-career.md` §5, universal rule `0.8.22` · measured (`../experiments/logs/0.8.22-explorer-balance.txt`): a crossing scoops 3–5 kg median (40 kg at best = a full FT-1), worth 0.2–0.4 cr at the fuel price, so the collector is range gear, not income; the drag changes the end of 53–75 % of crossing flights and captures 12–31 %; the atmosphere edge is `f(gas amount)` (`ExplorerRoster.gasAmount`), 0.35–1.0 × the port-orbit disc.

**Balance pass (2026-12-11, gas escape):** the reported defect — a scooped tank could not climb back out of a gas world — was two things at once. `FUEL_COLLECT_KG_PER_SEC` is now **56** (×4 the 14 above), so a graze of a 300 px disc fills ≈26 kg and a dive a whole FT-2; and the IMP ladder became an *escape* ladder: IMP-1 keeps 260 s (the space nudge, unchanged so `maxdist-imp` is untouched), IMP-2 goes to 32 kN / 1200 s and IMP-3 to 48 kN / 2000 s with the same masses. Measured on the shipped practice field (seed 21250, `experiments/atmos_escape_test.js`): the escape Δv of a gas disc is 3 px/s at 0.95 of its radius, ~14 at 0.9, ~31 at 0.8, ~50 at 0.7 and 88–116 at 0.4 — so a full FT-1 on IMP-2 (≈22 px/s) still cannot leave, the practice fit (IMP-2 + FT-2 + FC-1, ≈48) clears 0.75 R, IMP-3 + FT-2 (≈77) 0.5–0.6 R and IMP-3 + FT-3 (≈133) the deepest start. Fuel, not thrust, is the binding constraint per tank; the per-burn cap (thrust × `BURN_SEC` / wet mass) sets how many burns a climb takes.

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






