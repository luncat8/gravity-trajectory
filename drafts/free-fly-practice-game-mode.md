## free fly practice game mode 

- no corruption, no quest, etc, think what we need to just fly and test this in normal and FFT map.
- spawn planets randomly, pre-calculate gravity field
easy access panel to :
- slider to set atmosphere distance, density, friction
- slider to adjust IMP-e2 and IMP-e3 power and FT-x capacity
- mouse drag - set ship impulse in any point
- space - pause
- do not forget to show predicted trajectory
- stars
- ship use IMP-e2 IMP-e3, FT-e2 FT-e3 as equipment for this game mode
- HUD show speed, fuel
- checkbox to toggle fag: i want to also test for in this plan.
- start in space
- installed gas collector, IMP-e2 (hard mode) or IMP-e3, FT-e2 FT-e3
- FT-e2, FT-e3 add 400 hull strength points
- checkbox enabled in this mode: render and simulate friction of all planets atmospheres (not only fuel-gas). 
- allow negative money balance to launch from planets.
- spawn random commercial: EMC, bat, sol on planets


think what is good for it and what should be disable.

→ **implemented; endurance extension** · the existing `&ff=1` career-shaped
practice is shipped. `../0.8.28-plan-speed-wear-repair-gear.md` adds the optional
speed-wear switch (`fwear=1`), removes the artificial career launch/impulse
320 px/s clamp while keeping real rail/fuel ceilings, and supplies endless-only
FT-e2/e3 reinforced tanks plus the RD-1/2/3 fuel-powered repair drones. Endless
practice starts on FT-e3 + RD-3; speed wear remains opt-in outside its endurance
preset. The original endless-map proposal is `../0.8.25-plan-endless-map.md`.