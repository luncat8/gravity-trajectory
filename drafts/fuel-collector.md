
## fuel collector

→ **in code** · `orbit_tech.js` `FUEL_COLLECTOR` (`FC-1`: 24 cr, 10 t), `gravity_sim.js` `FUEL_COLLECT_KG_PER_SEC` 4 kg/s inside `atmosR`, `ATMOS_DRAG` 1.5 px/s² · `../0.8.21-plan-explorer-career.md` §5 · measured (`../experiments/logs/0.8.21-explorer-balance.txt`): a crossing scoops 8–13 kg median (≈ 20 % of an FT-1, 40 kg at best), worth under 1 cr at the fuel price, so the collector is range gear, not income; the drag changes the end of 40–69 % of crossing flights and captures 7–28 %.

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






