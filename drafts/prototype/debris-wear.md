# debris wear map — prototype

`debris-wear.html` (open from disk, no server). This is a prototype only: no game rule reads it.

## question: are wear and interference one generator?

Yes. `orbit_weather.js` has one kernel, `createField / prepareField / sampleField`.
`WEAR` and `INTERFERENCE` differ only in the seed salt (`0x94e` / `0x785`) and the
palette. Both use the same cloud count, peaks, belt and drift velocity, so the two
maps move the same way and only their placement differs. This prototype is a
separate, stateful source model for wear: debris from planets, not natural weather.

## model (`debris-wear-scene.js`, shared by both engines)

- **planets with orbital ports**: seeded layout of non-overlapping halos with
  radius `H` (the gravity field). Each port rides a circle at `0.4 H` with a
  240–480 s period.
- **sources** (`D`): the debris relaxes toward a local target
  `cap · ring(r/H) · pulse` on a ring at `0.62 H ± 0.2 H`,
  `dρ/dt = produce · max(0, target − ρ)`. That makes it renewable: it refills as
  wind or ports take debris away. `pulse` is value noise around the ring that
  moves with time, which keeps the ring clumpy.
- **gravity hold is a threshold**: debris moves with the wind only by the part
  of the gust that exceeds the hold, `wind · max(0, gust − hold · Σ g)`. `g = 1`
  over the whole ring (up to `0.85 H`) and fades to 0 at `H · holdR`. Gusts are
  a value-noise field carried by the wind (frozen turbulence), with patches of
  `gustScale` px that live about `gustLife` s. A strong patch strips a clump off the
  ring, and weak air in free space breaks streams apart. An earlier version
  damped the wind instead (`wind · (1 − hold · g)`). It leaked a steady plume
  rather than separate blobs.
- **swirl**: tangential motion inside each halo, so debris orbits its planet.
- **clearing** (every planet): `clear · (1 − (r/C)²)²` within `C = 0.5 H · clearR`,
  plus `portClear ×` that around the moving port (22 px), plus natural `decay`
  everywhere. Free blobs that drift into another planet's halo slow down and are
  cleared there.
- **wind**: `wind` px/s with a slow sway of `±windTurn°` over `windPeriod`.
- Fixed `DT = 1` simulation-second steps and a seeded stream. Speed multiplies
  the simulation clock (1× = one game second per real second) and only changes
  how many steps run per frame. The step cap adapts to frame cost, and the
  clock shows the speed actually achieved.
- **view blend**: drawing never waits for the next step. Both engines keep the
  state one step back (a blob snapshot / a copied GL texture) and the view
  mixes the two by the fraction of the next second already accrued, so at 1×
  the picture animates every frame while metrics, samples and checks always
  read exact states. `splat(e, f)` with f = 0 / 1 reproduces the previous /
  current grid exactly (tested).

## engines

| | shapes (`debris-wear-shapes.js`) | WebGL (`debris-wear-gl.js`) |
|---|---|---|
| debris | pool of 600 polar-noise blobs: mass, radius, age | R16F density grid (200/400/800 wide), ping-pong |
| source | mass budget `produce · (cap · ringArea − halo mass)`; the clumpiest of 6 ring angles gets the next blob | per-cell relaxation toward the noisy target |
| transport | midpoint step with the flow averaged over the blob footprint (centre + 4 points at r/2) | semi-Lagrangian back-trace, clamped Catmull-Rom (monotone) |
| spread | kernel radius² += 16 · D · dt (variance r²/8) | 5-tap Laplacian + residual numerical diffusion |
| view | cell fill by contour level + marching-squares lines (current approach) | 4-tap B-spline upsample, smooth bands, `fwidth` lines |
| determinism | exact (checksum check) | GPU float, not bit-exact across devices |

Both use the approved contours `0.16 / 0.30 / 0.47 / 0.66` and the wear palette
from `OrbitWeather`. The GLSL mirrors `noise3 / flowAt / sourceAt / clearAt`
line for line, using the same integer hash with `uint` math. The page probes
GPU against JS at 32×20 points (|Δ| ~1e-5 on SwiftShader).

Known difference: the grid keeps more low-density debris (~3× the mass at
900 s with defaults). Mostly that is the thin outflow sheet that blobs do not
represent. Blobs give crisper clumps; the grid gives continuous tongues.

## page

- Defaults: engine `shapes`, speed `1×`, GL grid `200×125` (chosen by eye;
  the density grid is not the view, so larger grids change little but cost
  step time on the GPU readback sync).
- `shapes / WebGL / both` side by side on one clock. In "both" mode, series rows
  are taken at the same simulation times (every 20 s).
- Sliders for every law (`DebrisScene.PARAMS`; the layout keys rebuild the map).
  `copy settings` gives the parameters as JSON; `copy link` gives a URL with
  non-default values (`?seed=7&gust=1.2&engine=both&speed=60&glGrid=400`).
- **perf counter** next to the clock: display fps and frame ms (0.5 s
  exponential window), steps run in the last frame and the adaptive cap.
- `+600 s` runs 600 steps now and records the wall time per engine in
  `costs.warm600_*`.
- Hovering a map shows position, density per engine (WebGL: at its last
  sample), flow, source target and clearing rate.
- **checks**: shapes determinism and mass ledger; WebGL2 context,
  `EXT_color_buffer_float`, compile and link of each shader (with the info log
  on failure), framebuffer, the GPU-vs-JS law probe, readback health and the
  renderer string.
- **copy data**: JSON with params, planets, checks, costs and per engine:
  the last metrics, the shapes ledger, GL info, the series (`columns` + `rows`:
  t, mass, max, cover per contour, produceRate, clearRate, port ρ per planet,
  halo mass per planet, blobs) and an 80×50 density thumbnail.
  On `file://` the clipboard may be refused. The JSON is also written to the
  text box under the page.

## open before gameplay

- Density → wear factor (and whether it adds to the natural wear field or
  replaces it there).
- Which planets become sources, how often and for how long (rebel status?).
  When a source stops, does its ring decay or blow away?
- Persistence: blob pool or grid state must be saved with a run, because seed
  and time alone do not rebuild it (unlike the natural field). A GPU grid is not
  bit-exact, so it cannot be the gameplay truth. The shapes engine or a CPU grid
  would have to be.
- Port exposure (`port ρ`) is the number a port/repair economy would read.
