for of war white noise texture for hidden area.
brush to uncover

## sliders animation speed. 0 is still.

- probability of non black pixels
- resolution tiled from 8*8 to whole
-  cell size
- % of pixels update each step, so we save cpu without redraw all
- speed of noising cleared area, similar to % of pixels update each step but for cleared area. non persistent clear: allow noise it again.  #### TODO
	checkbox link to use united % of pixels update but not separate #### TODO
	→ status: implemented — each step regenerates the upd% share; the regenerated pixels are marked and re-fogged over the whole tile. the united-checkbox link stays TODO.

## checkbox

- rgb noise. 

### Non-black pixels probability

- checkbox : Non-black pixels probability defined by 3d noise (good without blocky, seed input) smooth map: some region dense, some rare | same flat probability.
- slider Non-black pixels probability amplitude mul
- slider 3d noise scale
- sliders 3d noise animation speed xyz - 0 is off. should not cause move all or rebuild. it only change probability of new
	→ status: implemented — checkbox + seed, amplitude, scale and xyz speed sliders, dependent controls disabled while the checkbox is off. the density map is a seeded quintic value-noise lattice (seamless across the tile, wrap on z), amp 0 is byte-identical to the flat probability, and the speeds never set settingsDirty: they only advance the drift offset inside churn builds, so 0 is off and nothing moves or rebuilds.

## presets

default
Animation speed 36%
Non-black probability 31%
Pixels updated per step 12% 
Resolution 256×256
cell size 1

button copy settings to clipboard. js obj format, not json. add presets. use case: i copy settings and paste to chat, then llm add it to presets

## status (2026-12-18)

- resolution "Whole" slow: fixed. the tile is canvas-shaped (800×500) instead of 800×800 (37.5 % of its pixels were never shown), a settings pass is sliced at 65536 pixels per build and lands whole at the end, and multi-tile layers precompose one row (8×8: 6300 draws → 163). the fog composite drops the redundant clear (the noise layer is opaque) and rebuilds fog = noise − mask only when something changed. measured by `experiments/noise_tool_bench.js` (host realm, medians): settings pass 15.78 ms blocking → 9.75 ms over 7 builds (≈1.4 ms/frame), churn 5.03 → 2.93 ms, composite 1.36 → 0.76 ms at Whole; 8×8 churn 18.35 → 0.88 ms. all 44 checks pass.
- non-black pixels probability: implemented, see the section above.
- non-persistent clear: implemented, see its status line above; the united-checkbox link stays TODO.