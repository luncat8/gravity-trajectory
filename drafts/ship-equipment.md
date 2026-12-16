
- repair drone RD1: use fuel repair hull, 10cr; RD2 2x speed above RD1, 20cr; RD3 is RD2 with 2x efficiency, 30cr;

→ **implemented** · RD-1/2/3 repair at 2/4/4 hull-strength points per flight
second and spend fuel only for repair applied; RD-3 uses half the fuel per point
of RD-2. Career prices are 10/20/30 cr and free-fly refits are free.
`../archive/0.8.28-plan-speed-wear-repair-gear.md` · `orbit_tech.js` `REPAIR_DRONES`,
`game_build.js` `fitRepairDrone`, `game_ship.js` `repairDroneAdvance`.
