
## trade trajectories

current trade trajectories calculation not worth performance loss and complexity.
keep modes: off, port-port line.

port-planet~planet-port — only for visual; real trade simulation moving is by lines:
- start with line and just visually bend it according to gravity as some transformation.
  if gravity map not available, move with constant speed to match travel time;
  if available, move speed according to gravity change across pass. do not need
  to be precise; wait remaining time on the planet to keep trade unchanged.
- continue flock experiment planet~planet: send agents with different speed and
  direction, check if one reaches target planet, cache it to reuse. visually good
  random small trade ships; can flash highlight successful trajectories a second
  after established.

→ **planned** · `../0.8.9-plan-trade-trajectories.md` (visual-only bent-line and
flock variants). Off and port-port line are active; physical trajectory code,
findings and the old tow proposal are in `../deferred/background-trade-trajectories/`.
Question for implementation: what bounded deformation and agent budget looks good
without changing trade timing?

## precalculate gravity

checkbox pre-calculate gravity field or mass field or force field then move all incl ships and background trade by this field. 
use interpolation between cells.
think or measure is it better performance during game.
background trade anyway use cached trajectories.


## GPU engine

plan to implement WebGL engine - if available then:
precalculated field and FFT can do on GPU if these modes selected. and better resolution.
also view modes and space weather.

→ **done** · `../archive/0.8.10-plan-precalculated-field.md` (classic force-grid checkbox `#expPrecalc`, `&pg=1`, default off)
and **done** · `../archive/0.8.11-plan-gpu-engine.md` (WebGL2 snapshot build + FFT + view/weather rasters, default off).
These field/engine plans are independent of background trade visuals.
