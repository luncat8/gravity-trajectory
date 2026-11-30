# debris wear map — prototype

`debris-wear.html` (open from disk, no server). The shared laws and the blob
pool now live in the game as `../../orbit_debris.js` and
`../../orbit_debris_shapes.js` (read by `game_debris.js` for ship wear); this
page keeps the slider lab and the WebGL engine.

## question: are wear and interference one generator?

Yes. `orbit_weather.js` has one kernel, `createField / prepareField / sampleField`.
`WEAR` and `INTERFERENCE` differ only in the seed salt (`0x94e` / `0x785`) and the
palette. Both use the same cloud count, peaks, belt and drift velocity, so the two
maps move the same way and only their placement differs. This prototype is a
separate, stateful source model for wear: debris from planets, not natural weather.

## model (`../../orbit_debris.js`, shared by both engines)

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
- **wind**: `wind` px/s along OrbitWeather's shared space wind (every 1800 s
  it turns to the next seeded compass heading by the shorter arc); the gust
  pattern rides the path it has blown.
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

| | shapes (`../../orbit_debris_shapes.js`) | WebGL (`debris-wear-gl.js`) |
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

## resolved for gameplay (0.8.8 slice D)

- **Density → wear factor:** `wear × (1 + 2·ρ)` with ρ capped at 2 (≈ ×5 in a
  saturated clump), through `careerWearAt` — it adds on top of the constant
  base wear (the natural clouds never became gameplay; they left the wear
  view, which now draws this field).
- **Sources:** a seeded natural draw (30% of heavy wells, 5% of light ones, at
  0.2–0.5 of the peak; Capital, A.R.F. and starting HQs clean) plus the
  rebellion: seize → 1.0, settling to 0.65 over 300 s; pacify → decay 1200 s
  back to the natural level (the ring blows away slowly when a source stops).
- **Persistence:** the shapes engine is the gameplay truth; the blob pool,
  RNG stream and level clocks ride the saved run full-precision at original
  slots (exact continuation), recordings omit the pool. The WebGL grid stays
  prototype-only.
- **Game scale:** the game halo (hold, swirl) spans 1.8 wells (`H = 1.8 ·
  clamp(56 + 9g, 46, 110)`); new blobs have radius `blobR = 0.42 H` and spawn
  on a ring at `spawnU = 0.35 H` (prototype defaults 0.22 / 0.62), so each
  debris cloud envelops its planet at the natural clouds' scale (~180 px
  across) instead of ~40 px rings. A 3.5-well halo with the 0.62 ring put
  the debris 160+ px out, between planets, off its source. The core still
  clears only its own well (`0.5 · well`, supplied apart from H as
  `clearC`). The scene sits in flight-area coordinates (world + pad), grid
  cells 16 px; saved pools carry `format: 2`.
- **Game wind:** 5 px/s with 220 px gust patches (prototype 3 / 150, which
  read slow against the bigger clouds), and each halo's hold is scaled by a
  per-planet `grip = clamp(g / 4, 0.25, 1.1)`: light planets lose clumps to
  ordinary gusts, heavy ones only to strong patches (the prototype layout
  keeps grip 1, which its GLSL assumes).
- **Port exposure (`port ρ`):** deferred with the port/repair economy — the
  game field clears at `portClear = 0`; only ship wear reads ρ.

## still open

- Jammer sources (corruption > 50%) and OBS/report interference — plan
  slices D′/E.
- Periodic (FFT) maps: the field builds on bounded classic maps only; FFT
  careers keep base wear (classic first, torus later).
- Source glyphs on the overlay once they show shared state.
