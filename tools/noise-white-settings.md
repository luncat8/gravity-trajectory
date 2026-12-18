for of war white noise texture for hidden area.
brush to uncover

## sliders animation speed. 0 is still.

- probability of non black pixels
- resolution tiled from 8*8 to whole
-  cell size
- % of pixels update each step, so we save cpu without redraw all
- speed of noising cleared area, similar to % of pixels update each step but for cleared area. non persistent clear: allow noise it again.  #### TODO
	checkbox link to use united % of pixels update but not separate #### TODO

## checkbox

- rgb noise. 

### Non-black pixels probability

- checkbox : Non-black pixels probability defined by 3d noise (good without blocky, seed input) smooth map: some region dense, some rare | same flat probability.
- slider Non-black pixels probability amplitude mul
- slider 3d noise scale
- sliders 3d noise animation speed xyz - 0 is off. should not cause move all or rebuild. it only change probability of new

## presets

default
Animation speed 36%
Non-black probability 31%
Pixels updated per step 12% 
Resolution 256×256
cell size 1

button copy settings to clipboard. js obj format, not json. add presets. use case: i copy settings and paste to chat, then llm add it to presets