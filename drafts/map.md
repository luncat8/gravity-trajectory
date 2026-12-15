
## FFT gravity solver

Add option for periodic FFT-based gravity solver. When enabled:
- Use xy-wrapping (toroidal) periodic map topology
- Increase default and max planet count by 4x, without 'full area' space around map
- (maybe good) Apply approximately 2x weaker gravity per body

planet placement in fft mode should be similar (random) to other career (not grid or other strange placement), partial overlap orbits are ok. and increase scale (zoom out) of map. so more distance on the screen and between planets

→ **done** · `../archive/0.8.0-plan-periodic-fft.md` — `&fft=1` checkbox, FFT of the shipped Plummer kernel on the torus, 104 / 64 / 192 planets, half well, no `full area` margin.

## add space weather

- high-ship-wear zones (x,y offset += change )
- zones where observation device report range is reduced or disabled; update area observation device render. (z+= change)
- view option to show weather overlay.
- high level observation device: endgame high cost, reduce weather (jammer) effect. 

- corrupted planet (>50% corruption level) : has chance to install jammer reducing observation report range 4×. act similar to space weather so we can add it to same field as just another source of weather.
- rebel planet: has chance to add high-ship-wear field to weather map every N frames: and it fly from planet with space wind. (storyline - it may be space debris)

→ **done** · `../archive/0.8.8-plan-space-weather.md` slices D–F: `../orbit_debris.js` + `../orbit_debris_shapes.js` wired by `../game_debris.js` drive ship wear (`×(1+2ρ)` capped, via `careerWearAt`); sources are the seeded natural draw plus the rebellion spike/settle/decay on `market.rebel`; jammer fields (corruption >50 %) and the interference report cut (`×(1−0.9·I)`) are live; the field runs on periodic maps too. Deferred by the plan: port ρ / port exposure (ports clear at 0).

some type of zones are - slowly move 2d noise x,y offset += change
some change like 3d noise z+= change
what type of zone will be looks better with what type of movement - open question.


## prototype/space-weather-shape.html
round polar noise - make it more smooth shape. without weird sin or similar artificial feel. it is hard to explain but it should looks natural.

add another band that will consist from 20-40 of smaller noise-rounds (instead of lines) so outer bands of these small rounds will form band as metaball surface or something like this.

add adjust to choose number of bands, and some other characteristics and button to copy settings, to i can paste it to chat and ask use it as next default


→ **done** · `../archive/0.8.8-plan-space-weather.md`: the drift + evolution visual prototype is approved (sparse clouds, curved distance-field belt with 12 accents); `../orbit_weather.js` supplies the shared natural intensity field and the shared space wind; wear, jammer/debris and OBS rules are live (see above).

## generate

if took more then 2sec then continue in background and show helper's live report

## endless-map mode (settings near FFT).

endless map has no size limit; spawn and load it by chunks.
Do not pre-calculate gravity map (because it will be huge).
far planets Store their mass in a sparse grid, or combine them, and apply gravity from each region as a single body.
stable seed: When the player approaches, gravity precision increases, but the total mass of a region must stay the same at every level of detail. Example: at LOD L2, a distant region is one body of mass 123 units. At L4, the same region resolves into a few concentrations of 10–20 units each, whose sum is 123. At the top level, every planet is shown individually, and the sums still match the parent level.

#### negative gravity bodies in endless mode

agent suggest:
The invariant-preserving route is to sign only the *last* split: keep positive budgets down to chunk level, then within a chunk assign signed planet masses that still sum to the chunk budget (capping the negative share, say ≤20% of budget, so the signed COM shift stays bounded). Root masses, the reference sheet, and shell convergence are unchanged; only leaf-level first moments move. Two downstream spots assume positivity and would need a guard: planet radius `sqrt(mass)` at `gui_world.js:590` (NaN for negative) and the orbit-radius formula at line 806. Signing at every level, or drawing planets independently like bounded mode, would break invariants 1–3 above and isn't worth it.


→ **planned** · `../0.8.25-plan-endless-map.md` specifies the chunked topology, seeded mass hierarchy, on-demand gravity LOD, persistence and acceptance tests; implementation remains open.

