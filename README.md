# gravity cargo

A ballistic grand-tour game and gravity lab on top of the `orbit_trade`
visualisation from `luncat8/exec_queue`. Launch from a planet, sweep inside
planets' port orbits using gravity assists, land cleanly, and stage the next
hop from where you landed. The `route` rule instead plans one longest possible
trajectory without launching it.

Game modes double as the sport competitions of career mode: any mode can be
played as a standalone sport, and career itself runs timed races — pay the
0.50 entry stake into the pool, hold the barrel at the event planet until the
gun, and land a qualifying flight before the deadline to take the pool. Races
measure either trajectory length or the farthest point from the event planet;
max-distance races require an unassisted EMC return or allow an impulse-assisted
landing elsewhere, fire one shot per entrant, and place every entrant's ship on
the start planet at the gun. The board names the distance and variant.

One flat mode row: **lab** (free clock, editable gravity) and six seeded rules
— **visit all tour**, **route length**, **money for visit**, **career** (a
shared-galaxy catapult network) and two **max distance** time trials. Under
`tour` and `money` the clock runs only while cargo flies, `route` stays a
deterministic planner, and `career` runs on a continuous live clock with
optional auto-pause on player landing; the **max distance** rows run one seeded
launch each on a long 4800 × 1000, 78-planet strip (wrapped FFT by default, the
open strip with `&fft=0`) scored on the farthest path point from a shared
left-edge start planet — `max distance · EMC · return` must land back on the
start planet, `max distance · IMP · land far` spends one impulse burn and banks
the farthest wherever the ship ends. Links stay shareable. The career/game clock
is gameplay time; background trade/orbit settings
live in the orbital-trade panel. During a running game, orbit motion follows the
game clock so the animated map stays in sync with physics.

## run

Open `index.html`. A seedless startup
draws a fresh random world; the address then carries the current world seed,
mode and essential gameplay settings, for example `?seed=42&mode=career&universe=16&players=3&start=planet`.
A career link may pin the rival cast with `&chars=builder,emissary,rocketeer,racer`
(1–16 known IDs, one per rival seat; absent slots use the seeded draw).
Use `⧉ copy` beside the top **preset** selector to copy the shareable URL, or
`new seed` to roll another world. All gameplay and local viewer settings (view
mode, zoom frame, trails/clean/predicted, lite, horizon, pause at landing,
auto-repair, background layers, sound and panel folds) persist in
`localStorage` and restore on a plain open; opening a URL with parameters
overrides gameplay settings for that session only while keeping stored defaults
intact. Selecting a preset applies a built-in `mode + settings` combination, and
selecting the top item (`↺ reset default · clear saved`) clears `localStorage`,
strips URL overrides and reverts to factory `lab`. A copied replay adds a
`#game=…` hash that takes priority over the query; starting a new run removes
the old replay hash. Per-body lab gravity edits stay local to the tab.

The **saved maps** group keeps career openings in `saved_maps.js` and designed
fields in `map_fields.js`, next to the page. `save map` appends the current
opening and `save run` the exact run (while every ship is on the ground); either
downloads the regenerated file, and dropping it over the page's copy makes the
map permanent. The picker beside the load buttons names one record (`0 · seed 1 ·
13 planets · 3 seats`, or `f0 · <name> · field` from `map_fields.js`), and
`load map` / `load run` then boot that map; left on `random` they draw from the
saved entries. `?map=<index|name>` boots a saved map directly: a start map is the
run its seed link plans without the seconds of opening search (`FIELDS=1 node
experiments/make_saved_maps.js` pre-plans seats into `map_fields.js`, and an
unseated field plans its opening on load); `you=` and `rate=` still apply.

Sound has four selectable generators in the cargo panel's collapsible **sound**
settings. The default **voronoi** combines trajectory aim cues with a polyphonic
flight sound adapted from [experiment-sound-voronoi](https://github.com/luncat8/experiment-sound-voronoi).
Its default **point tones** preset gives each planet a musical note; the alternate
**distance pitch** preset changes pitch with distance. Both use distance-based
volume and pulsing with stereo relative to the ship's heading. The persistent
**distance scale** slider tunes the world-to-experiment distance conversion
(default ×0.75; lower sounds closer). **Trajectory synth** keeps the previous
pentatonic and instrument flight mappings. **Selected samples** and **classic
synths** preserve the older manual launch cues. See [sounds/README.md](sounds/README.md).
The sound button, generator/preset/mapping choices and volume are persistent;
audio starts only after a user gesture and never changes physics or replays.

## Endless free fly

Choose **free fly · endless explorer · IMP-3** or open `?mode=freefly&endless=1&seed=7`.
The **bot** checkbox on YOU starts checked. The explorer steers east, skimming
gas on the way in and looking for a clear exit before committing to a pass.
Uncheck it to take over mid-flight. If you land, use **new field** to retry the
same seed. **IMP-2 hard** (`&fengine=2`) uses the same starting coast, FC-1 and
half-full FT-2, but has less thrust and less range per kg.

In endless practice the **fuel worlds** slider sets a seeded share (0–20%),
not a fixed count in the current window. Both presets use 20%, gravity ×0.05,
gas radius ×2, density ×0.8 and friction ×0.2. Only fuel worlds have air.
The wider, lighter atmospheres give the collector more time to work on a
shallow pass without changing the fuel law in other modes.

Run `node experiments/endless_explorer_test.js --balance` to compare both
engines on ten seeds for 900 simulated seconds each. A pass requires remaining
in flight, collecting gas and advancing at least 9,000 units east.

## controls

The scoreboard supports up to 16 rivals and 48 active planets (up to 192 with
`periodic · FFT` on). Each player `+`
activates one randomly chosen planet and starts the new rival there without
resetting the run; `−` removes the newest rival and leaves its planet in play.
Career HQs, A.R.F. and the Capital start at gravity 1. The usual presets remain
26 planets (16 in career; 104 / 64 with `periodic · FFT`) with their normal rival counts.

| input | action |
| --- | --- |
| preset dropdown (`#presetPick`) + `⧉ copy` (`#settingsCopyBtn`) | top of the right panel: pick one of 16 built-in `mode + settings` presets (`career`, `career-fft`, `career-space`, `career-capital`, `career-gifts`, `career-hard`, `career-casual`, `career-crowded`, `lab`, `lab-fft`, `lab-ports`, `tour`, `tour-fft`, `route`, `money`, `money-heavy`), or pick the top item `↺ reset default · clear saved` to clear `localStorage`, strip URL query/hash overrides and revert to factory `lab`; `⧉ copy` copies the current shareable URL to the clipboard |
| drag from a planet | aim; direction is planet → grip, push grows with drag length · in career the whole range ends at the pad's live cap, so a full drag is always a shot the rail can fire |
| `sound on` / `sound off` | mute or enable all sound; playback starts after a user gesture and the choice is remembered |
| `sound` settings | choose **voronoi** (default), **trajectory synth**, **selected samples** or **classic synths**; choose aim mapping for the first two, flight mapping for trajectory synth, preset and distance scale for Voronoi, and master volume |
| hold shift while dragging | aim at 1/20 sensitivity |
| click a body | select a planet or moving port to tune its gravity in the lab (`-2…5`); keeps the armed shot · ports start with their parent planet’s seeded value and can be edited independently |
| `g` slider | gravity of the selected body; negative values repel · red `+` / blue `−` updates at once |
| `experimental` · `g field` slider | system-wide gravity multiplier (`×0…×9`, default `×1`) applied to every body's pull, every rival and every prediction |
| `experimental` · `catapult` slider | catapult rail-force multiplier (`×0.25…×3`, default `×1`): moves every tier's `maxSpeed`, the career pad cap and the drag range · both sliders stay live in lab and career, and lock at the recorded values while a replay runs (and outside career once a shot is recorded) · replay links carry `&gs=`/`&fs=` only when a scale is not `×1` |
| `experimental` · `space wear` slider | career only · multiplies space ageing for every ship (`×0…×3`, default `×1`); launch, landing and impulse wear stay unchanged. It can be adjusted during a run; copied career links carry a non-default setting as `&ws=` |
| `experimental` · `pads ×` slider | career only · multiplies the pad clock (`×0.25…×4`, default `×1`): solar recharge and battery leak move together, and `wait` kWh previews and rival pad-gear payback scale with it (`&ps=`) |
| `experimental` · `rot ×` slider | career only · multiplies passive corruption growth and reporting decay (`×0…×3`, default `×1`; `×0` freezes passive rot while bribe corruption and 60 s rebellion rolls remain live, `&rs=`) |
| `experimental` · `credit · allow any spend` | career only · credit mode (`&nb=1`) means money never blocks a purchase, fee, repair, fuel buy, auction bid or evacuation; costs are charged to the company purse even below zero. Physical and ship-state limits still apply (a worn hull must be repaired before flight, and a rail still enforces its speed cap). Default off, on in the `career · free-fly practice` preset |
| `experimental` · `random commercial rails` | career only · every planet's neutral commercial rail is rolled from the run seed (`&rc=1`) instead of the one flat `EMC-1 + SP-1 + BAT-1`: a stock `EMC-1`, `EMC-2` or `EMC-3` with its matching panel and battery (BAT-1/2/3), kept fully charged, that rents at its own rung price — `0.4` of that rail's build price plus `0.5 × build / capacity` per kWh, capped at `0.9` of the build price, so renting a rail always costs less than building that rail yourself. There is still exactly one commercial rail per planet, never a second; it never claims the planet and never blocks a build. Restarts the run (the rails are seeded with the world); default off, on in the `career · free-fly practice` preset |
| `presets` · `career · free-fly practice` | a career with both economy settings on and `bot: off`: a random seeded world of rolled commercial rails and debt-financed flight, for practising launches, escape shots and the rail ladder without rivals — the same address is `?mode=freefly&nb=1&rc=1&bot=off` (the practice is its own mode, so the address and the remembered `mode` name it rather than the career rule under it) |
| `experimental` · `pay ×` slider | career only · multiplies planetary visit payouts including rebel fly-by harvest (`×0.25…×3`, default `×1`, `&ys=`); Capital `−3.00` and A.R.F. `0.00` stay fixed, and passive neglect rot continues to read the unscaled curve |
| `experimental` · `stay-pay · per tick` | career only (the box is dark in every other mode) · the visit profit is always collected on the **first** encounter with a system — everything it accrued since the last one, paid the step the ship enters it — so a long flight that crosses the same system again later collects what regrew in between; with this on, every step the ship *stays* inside a system also collects what regrew during that step, so a slow or looping pass earns more than a fly-by and one system can pay a flight several times. Predictions, the launch list and the rival plans record each pass's dwell steps and price the exact stay-pay trail (cutting off at `reportUntil` if the observation device wears out mid-pass). Links and URLs carry `ht=1` |
| `experimental` · `periodic · FFT` | wraps the world into a borderless 3200×2000 torus (twice the classic field per axis): ships, trajectories and gravity cross edges seamlessly with no map exit, the planet roster expands 4× (defaults 104, or 64 in career; cap 192), per-well strength halves (`×0.50`), static planet gravity solves once per field change via radix-2 FFT on a 512×256 grid while moving ports use minimum-image direct force, `full view` hides, and `route` is unavailable (`&fft=1`); remembered in `localStorage` for plain opens (any address that names a world boots its own topology instead) and cleared by `↺ reset default · clear saved` at the top of the preset picker |
| `experimental` · `precalc field` / `GPU grid builder` | classic open maps only (precalc is dark under `periodic · FFT`, `endless` and max-distance trials) · caches static planet gravity on a direct-sum force grid (`gravity_grid.js`, bilinear interpolation) instead of summing every body per step; the clock and launches pause briefly while the grid builds in slices. Default off (cold career opening is ~2× slower due to masked probe grids while prediction and `fieldAt` speed up once built). The optional GPU toggle selects the WebGL2 engine (`gravity_gpu.js`) for the classic grid while `precalc field` is on, for the periodic FFT solve while `periodic · FFT` is on, and for the `field`/`potential`/`magnitude` view passes (on a separate offscreen WebGL2 canvas, copying into the visible canvas synchronously with zero frame-loop `readPixels` and uploading each snapshot once per revision) plus the `0.8.8` career space-weather overlay pass (smooth bilinear band fills and `fwidth`-antialiased contours); `&gpu=1` is only carried with `&pg=1` or `&fft=1`, and requested builder identity is carried through links, career replays/action recordings and saved maps. Remembered in `localStorage` (`gravity.precalc`, `gravity.gpu`) and independent of free-fly practice's `&fpc=1`. Missing WebGL2/float-target support and runtime GL errors fall back to CPU/WebGL1, with the requested identity retained and the HUD reporting CPU fallback; `expTag` carries `· gpu` when enabled. The GPU engine stays opt-in (default off); verified on real NVIDIA WebGL2 hardware via `python3 experiments/run_webgl-smoke.py` (see `archive/0.8.11-gpu-worklog.md` for build, view, readback and retained-memory numbers). |
| `experimental` · `start gifts` | career only · three whole-cr budgets (`0…20`, default `0`): **for all**, **+ bots** and **+ humans**. At the next start every company draws from its own budget (all + bots, or all + humans) `1…3` gifts — an engine kit (`IMP-1 + FT-1`, `IMP-2 + FT-2`, `IMP-3 + FT-3`, priced at the shop's build cost), a science product (one free invention of `3`, `6` or `10` cr beyond the starter hull) or the radar (`radar at HQ` — the facility flag granted even before an HQ exists, spendable once one settles) — and keeps the rest as cash. Gifted parts are **owned, not fitted**, so the start ship (and the fair-start seating) is unchanged and a refit to them is free; the shop block names the gift (`start gift 14 cr · IMP-1 + FT-1 · R1 catapult · cash 0.23`). The draw comes from each company's seed: a run replays its gifts, a new seed re-rolls. A slider moved mid-run waits for the next start; `👀 example` previews a sample draw that is never a competitor's real one. The address, career links and saved records carry `ga=`/`gb=`/`gh=` (omitted at 0) |
| `±` trim slider | relative nudge (`-5%…+5%`) of the aim speed, of an armed in-flight `burn Δv`, or of selected gravity when no shot is armed |
| release drag | arms the shot/plan (or in-flight impulse burn) and draws the predicted net career outcome after the launch fee, a repair if the main button will repair first, estimated flight wear and a physically viable departure cost; green means profit, neutral means a loss, and red means there is no affordable way off the destination · a warning marks predicted 0% condition and whether reports stop in flight, or whether only the launch-without-repair option would wear out · it also shows gross income per time of flight (`+0.25/s`), time of flight (`13.0 s`) and system visits · aiming at an accepted delivery pickup (`loads <N> t → <to>`) previews the post-pickup ship mass |
| enter / launch (bottom-right panel) | fires the vessel under `tour`/`money`, or burns an armed impulse during a `career` flight when fitted with an impulse engine and fuel; in career a click queues the shot — the button turns into `gun · N s` while the EMC barrel (one turn every `2…5 s` of flight time) winds to the aim, then the shot leaves by itself (`click` or `Esc` cancels; re-aiming or a trim cancels it too); the career lives on the world clock, which the game pauses for you at every landing so you can aim in peace (launch or the game-bar `▶ time` button unpauses; wait explicitly fast-forwards 60 s of the clock even when paused; the `pause at landing` checkbox in the game bar turns auto-pause off; the `auto-repair` checkbox in the pad block beside `buy EMC-1`, while the ship sits on a planet, services it on touchdown while the purse covers the repair and keeps one cheap way off any planet, at 0 % condition the whole purse may serve) and which holds the barrels, pads and animations still while paused; the armed career launch labels itself with what the shot spends — `launch, 1.23 kWh` of your own pad battery, or the price of the fallback rail, e.g. `launch, 2.27`; while the ship sits on a planet, `buy EMC-1` sits in the pad block above the action row and the `commercial EMC-1` is one entry of the `▾` menu beside `launch` (it prices the standing rail, but is shadowed when the pad's own rail is ready); the commercial choice never claims the planet or blocks building; a career ship below 100 % condition turns the button into `repair & launch · <total>` (the full repair, then the armed shot — one credit sum on a fee rail, `repair & launch · 0.56, 1.23 kWh` on your own pad; if the repair cannot be paid nothing is queued) or, with no firable shot armed, `repair · 0.56`, and `▾` offers the two halves on their own: `repair · 0.56` and `launch` (fly worn); at 0 % the plain `launch` is off (`ship worn out — repair before launch`) and `Esc` closes an open menu before it cancels an aim or a queued shot; disabled for a `route` plan or bot-controlled YOU |
| flight hud (bottom-right panel) | one panel for the ship and its flight, in reading order: a state tag (`landed P#`, `coasting`, `flight paused`, `burn armed`, `scanning i/n`), the ship facts — `speed` (live in flight, the armed aim speed on a pad), `flight time`, `engine` with the fitted Δv, the observation device with the ship's condition (`OBS-1 · cond 72 %`, `· visits pay 0` once it is worn out), and in career a `fuel` gauge with a `refuel +N · <cost>` top-up: one step of fuel, paid from the pad's unreserved charge first and from the purse for the rest, so it reads `· free` when the charge covers it — then the `work` rows (the open contract's next stop and the competition planet; pointing at a row draws the guide arrow to that planet), the context action (`launch` … / `gun · N s` / the armed `burn · Δv N px/s`), and the scans · on short screens, scroll the panel to reach all controls; opening the repair menu brings its choices into view |
| auto helpers (bottom-right panel) | `quick scan`, `scan here` and `tweak best` sit in the separate bottom-right flight panel below the action row; every career helper rejects destinations with no affordable, physically sampled departure across available EMC/battery gear and prices each landing with the rule’s one factor table — the **cash** it puts in the purse (harvest plus every taken contract leg: a delivery reward, patients home from a medical trip) and the **credit** of a leg that only advances a contract (loading cargo, boarding medics), with two-leg intermediate stops (`at → pickup → dropoff` or `Capital → rebel → Capital`) evaluated through `careerLegPlan` across post-pickup mass, fragile ceiling, fees, wear and deadline; even untargeted scans account for fees, the wear the shot adds and any repair it makes mandatory, and stop counting a visit's pay at the step the ship's condition reaches 0 and the observation device goes silent — so the aim readout, the launch list, the scans and the rivals agree on those costs; a rival with the bribe-taking persona also prices the rulers' offer into a rotten landing, the helpers never do; `tweak best` works on the shot the selected player has armed in every rule (in `route` it starts from the slot's saved best); `best profit` and `profit + EMC` scan from the planet under the ship (34 aims, sliced over frames, a 120 s scan window) and rank by cash net of the EMC fee, the wear the shot adds and the exit cost (a pre-flight repair is the launch control's action, priced there, not netted into the scan), the latter requiring a safe pad-build option; `quest scan` runs the same gate and the same 34 aims, refuses pickups whose second leg is infeasible and reports both legs when a two-leg route verifies (`quest shot · P7 (+0.45) → deliver P9 (+2.80) · net +3.25`); `plan quest` runs a sliced two-leg search on the accepted contract (or on open deliverable board offers when none is accepted yet), saves both legs (`at → stop1` and `stop1 → goal2`) into the launch list with `bookTrace` replay actions, and arms leg 1 so leg 2 is live and top-ranked upon landing at `stop1`; every scan and the armed shot belong to the player that started them, and the buttons follow the selected player at once when a `bot` box is flipped; saved shots are priced by the same rule before each scan (no trace spent) and seed the search on the button’s own goal, so a press keeps the saved shot when no fresh aim pays more (`launch list · P7 · +1.24`) or reports the fresh find otherwise (`best money shot · …`); a scan that finds nothing at all says so (`no EMC-buildable landing`, `no paying shot found`, `no quest shot found`, `no quest route found`); every finished trace joins the launch list |
| esc | closes help, cancels an armed burn / resumes a paused flight, or cancels the aim/plan |
| clear / clear plan | in the lab, resets the vessel; in `route`, removes the current plan while keeping the saved best · flights in game modes run to their natural end |
| `use best` (route) | restores the longest finished plan for the current start planet, with its exact snapped angle and speed |
| `view` line over the canvas · `space` / `gravity field` / `potential` / `magnitude` (`f`, `?view=field`, `?view=potential`, `?view=magnitude`) | `f` cycles the four backdrops. **field** maps pull direction to hue and pull magnitude (`|\mathbf{g}|`) to lightness. **potential** maps the signed zone sum `Z = Σ g·(1 + d²/90²)⁻²` to colour: negative blue (repels), near zero transparent with alpha `|Z|`, positive green (pulls), amber, red from `g ≥ +2` (a heavy body) and lighter red toward `+5`; a static periodic torus paints the mean-zero FFT potential `φ` instead (`periodic φ · FFT`). **magnitude** (`0.8.34-plan-magnitude-view-and-far-border.md`) colours each pixel from the log-compressed true acceleration `|a|` (green → amber → red, red from `|a| = 111 px/s²`, the centre pull of a `g = 1` body, at every base and span) with alpha riding the same tone so faint pulls stay visible, plus repulsion blue from the signed zone sum; its view popover sets the log base (1–2, default 2), the log span (each view its own: |a| default 100, zone g default 20), the two red anchors and the far-gravity border, a 5 % screen-edge strip sampling the pull beyond the window in both `magnitude` and `potential`. The magnitude raster runs a coarse cell grid (1/8 css px cells bounded and periodic, 1/16 endless) gathered to the 1/4 output and reads a ready precalc or FFT snapshot for `|a|`. All views use a WebGL shader when available (dropping 4× in resolution if slow) or a 1/4-resolution 2D raster fallback; a lost WebGL context falls back to the starfield (`space · field lost`) and restores automatically on `webglcontextrestored` |
| `view` line · `full view` (`z`) | the same line over the canvas carries the backdrop radios, `full view`, the two trajectory checkboxes and `clean render`, so one row switches everything about the picture; `full view` zooms the camera out to the whole 2400×1500 flight area (the field plus a quarter of it on every side), so a ship that left the framed canvas is still on screen, and unchecking it frames the 1600×1000 planet field exactly as before. The switch only moves the camera — the play area, the predictions and the replays are the same in either frame |
| `view` line · `trails` + `predicted` (every mode) | two checkboxes after `full view` that own the other players' layers in every mode. **trails** (on) draws each rival's past-flight trail — rival companies in career, rival ships in the lab; the own trail is clean render's job. `trails` and `clean render` are remembered in the browser between visits. **predicted** draws every other ship's predicted trajectory as a thin dashed line in its owner's colour with a ghost chevron at the predicted landing and a `+N s` plate on that landing point (overlapping `+N s` plates on the same landing planet stack in arrival order; `landed` floats above a ship at rest), the whole map, no range limit — career alone locks the box until the company's HQ holds the radar facility (`6.00` at the HQ, or the start-gift kind), and building or starting with the radar also ticks the box so the ghosts start drawing at once; hovering or pressing a rival ship reveals that one ship's path even with the box off, and the hovered ghost rings the planet it will land on (display only; bots still read the radar for their own aiming) |
| `view` line · `lite` (`?lite=1`, `?lite=0`) | lite profile for slow devices, battery and test sessions: a career whose seed is not pinned starts on a saved opening from `saved_maps.js` (no seat search; `new seed` cycles them, Shift+click rolls any world), the backdrop holds one still frame over static planets (moving ports stay live), sound and postcards stay off. The box stores the choice; `?lite=` sets it for the tab only. Never changes the run |
| `view` line · `weather` (career) | a career-only select in the top view bar — **off** (default), **wear** or **interference** — drawing a read-only overlay under the world layers from the same sampled state the gameplay reads. **wear** shows the live debris field the ship wears on the shared world clock (it pauses with the clock; warm rings mark the planets feeding the field); **interference** shows the seeded natural weather plus the planet jammers that cut each OBS report range (the cut areas are drawn at the flown ship's OBS strength, never below the landing disc). Four contour levels of a 0–1 intensity, brighter meaning stronger. Display only: the toggle never changes gameplay, the clock or the save, and the choice is remembered in the browser |
| gravity positions | radio group `planets` (static) / `ports` (`ports · moving`); launch base is always a static planet |
| `? help` / `h` | toggles the help drawer: shared controls first, followed by the selected mode’s goal, score and specific details |
| `−` / `+` panel header button | collapses or expands any HUD panel (`game scoreboard`, `career`, `orbital trade · background`, `flight hud`, and the right-hand settings panel, whose caption names the mode in play); panels in the left HUD column push each other from top to down, and the whole column scrolls vertically when panels extend past the viewport |
| space / `p` | in career, toggles the selected player's hold on the gameplay clock like the game-bar time button, in flight or while landed (with several human players the clock runs once every one of them has released; the scoreboard hatches the rows still holding); from a selected bot row — which holds no pause of its own — the same key holds and releases the whole world clock instead; a pointer-clicked checkbox, radio or select releases its focus so Space keeps reaching pause (a keyboard-focused one still toggles with it); resuming cancels an armed burn; in lab, `Space` pauses/resumes background trade animation |
| drag from the paused ship (career) | aims an impulse burn up to `min(fuel Δv, thrust Δv)`; `Enter` or `#launch` burns tank fuel and resumes along the continuation path; the aim line and predicted net price the burn at `FUEL_PRICE × kg` · the burn belongs to the selected player's own ship, hand-flown rivals included: another player's coasting ship never takes over the launch row and cannot be burned from this seat, and a bot-flown ship burns only on its controller's schedule |
| mode `career` / `lab` / `visit all tour` / `route length` / `money for visit` / `maxdist-emc` / `maxdist-imp` | one radio row: `lab` is the free lab, every other choice starts its seeded run at once (rebuilds the world at `t+07:00` with seeded planet gravity); switching restarts the seed, `lab` stops the run |
| `tour` | 120 s flight cap, score systems → shots → time |
| `route` | 1 800 s wall, score trajectory length, no launch |
| `money` | 10 shots, score purse → systems → shots → time |
| `maxdist-emc` | 240 s flight cap, one launch from a shared start planet on a 4800 × 1000 strip, no impulse; score the farthest point, but only if the ship lands back on the start planet (otherwise DNF) |
| `maxdist-imp` | 240 s flight cap, one launch plus one impulse burn on the same strip; score the farthest point, landing anywhere (or flying off the edge) still counts |
| career | EMC network on a shared map: the map plans the starting HQ set together for comparable first-flight pay and at least one unclaimed, starter-exitable landing site at G ≤ 1.5 per company; the vessel starts on a sunlit HQ with its only EMC, and two rival companies fly their own careers beside you (own purses, ships, pads, task boards, science hulls) · everyone launches whenever they like — the world clock runs continuously, auto-pausing for you at each landing by default · every planet offers a commercial tier‑1 EMC (`2.00` + `2.50` per kWh of the shot — `2.27` for the slowest dry hop to `4.54` at full force, above a `HOLD-24` delivery's `4.50` cap so a loaded commercial hop never pays for itself without a pad) beside your own rail if you built one, so a landing is never a dead end; your own EMC fires free, any EMC pad spends the battery charge of its shot (a guest launch drains the host battery; the first to queue a launch reserves that energy), a battery bought or upgraded keeps the charge the pad already holds (clamped to the new capacity: storage is what you buy, not energy — only a freshly claimed pad arrives charged), and a guest on a rival's rail pays a usage tax of the shot's energy × the rail's tier into that company's purse (a stronger rail earns more per guest) · building an EMC claims the whole planet, drawn as a ring in the owner's colour with a barrel turning once per `2…5 s`, on which your launch waits until it lines up with the aim · career bots favour unclaimed low-gravity landings: they price sunlight, reachable neighbours and the whole EMC/battery kit needed to leave. They claim before optional repairs, avoid buying another bot’s announced destination and will buy a stronger first rail if they can afford it · a company whose HQ holds the **radar** (`6.00` at the HQ, or the start-gift kind) reads every ship's predicted landing and its time to landing: its bot races that landing — it concedes a quarter of a landing's value when another ship reaches the planet first, gains the same quarter when its own shot lands there first, and always concedes a planet a ship sits on or a rail another company owns; bots without radar score exactly as before · standing on its own pad a bot also sizes the gear there: the next panel, battery or rail is bought only when the money that pad's last launch made, per pad second of its launch cycle, pays the price back inside `2400 s` of pad time, a rail is priced together with the battery that can fill it, and no buy may eat the launch reserve (the cheapest commercial shot) · pads cost `EMC-1 3.04`; evacuation's full fare is `6.00`, with a slower 9.6–192 s trip at ×1 when paying less · the ship has one **condition** (100 % = new): it wears `1 %` per game second in space (never on a pad, in a wait or under a held clock, and at the same rate at any playback pace or orbit rate), `10 %` per landing, with the rail's acceleration at launch (`8.9 %` at 100 px/s, `35.7 %` at 200 px/s, at most `50 %`) and with impulse Δv (`10 %` per 200 px/s); every accepted research point cuts all of it by `2 %`, down to half · at 0 % the observation device reports nothing (ordinary visits pay 0, mid-flight included; the Capital and A.R.F. still apply), no EMC launches the ship and the impulse engine is dead — evacuation still works · a full repair costs `2.00` per whole condition (`0.56` from 72 %) on any planet the ship stands on, rivals service at 70 % when the claim and launch budget allow, and a worn-out ship whose purse cannot pay the repair starts the recovery window and ends `broke` only when credit mode is off · with **allow automatic ships** on (`experimental` panel), the career drawer's `buy ship · 30` buys another vessel for the company while the flagship is landed on the HQ: it shares the purse, pads, owned gear and science (no research replay, the start-gift draw and the colonization kit stay per-ship), flies itself from the shared network exactly like a rival (own sim, turret queue and condition, wearing ×2), earns for the company and never takes contracts, builds, researches, founds or races; a ship lost with no way home is decommissioned with a notice, never a company end; turning the box off parks new buys only — flying ships keep flying · `&cheat=communism` (everything free) / `&cheat=endgame` (all pads at top tier, purse 99) · ends `complete` with a catapult on every active planet or `broke` |
| career drawer · upgrades tab · planet select | picks the planet the shop builds on; it follows the ship until you pick another · every entry states that pad's full-battery cap with the ship as loaded now (`P4 · 118 px/s · EMC-2 · R1`), `commercial`, `YOU` / `R1` / `R2`, or `cannot lift` |
| career drawer · upgrades tab · shop | one button per gear kind buys the next buildable record on that planet (`EMC-2 · 7.83`); rows are hidden where ownership makes them unavailable (a foreign base keeps only its rail/ownership explanation, a catapult-less planet hides panel/battery upgrades, and the ship refit block follows the vessel instead of the picked planet), `all N · …` applies it to every built pad of that kind and shows the total first; the rail and battery rows print the cap they would buy (`92 → 119 px/s`), and the panel row prints `+N kWh · ready in N s` from `light × power` and the pad's full-cap shot energy (`SP-2 · +1.90 kWh` at full sun); below, ship parts (`hold`/`tank`/`engine`) are refitted wherever the ship stands — any planet is a yard, only a vessel in flight cannot be — and print the stat they change and the cap the rail under the ship affords (`8 → 24 t · 88 → 78 px/s`), with a free `back` button to the heaviest **owned** tier below the fitted one and `back no engine` to strip the engine (`Δv` of the whole fit is stated on the pad line and in every refit tooltip) · a price the purse cannot cover stays readable in red, while state gates (in flight, cargo too big, no catapult) stay dim |
| career drawer · upgrades tab · condition | `condition 72 % · repair 0.56` with a `repair` button above the fuel block: the same full repair as the launch control's, for the selected player's ship (a bot-flown YOU included, while landed). Free under `&cheat=communism`; counted as a running cost in the statistics strip |
| career drawer · upgrades tab · fuel | `fuel current/cap kg` with a gauge, the kWh/money price of one 10 kg step, `charge → fuel` and `buy fuel`. A new career starts dry; launches, landings, refits, pad builds and evacuation never refill it. Conversion spends only your own pad's unreserved charge (`20 kg/kWh`); purchase works on any planet at `0.08/kg`; in credit mode it can overdraw the purse. Both need a fitted engine and tank. A full FT-1 (40 kg) costs 3.20, above the slowest commercial EMC launch (2.27), so fuel is the expensive detour/rescue option rather than the default hop |
| career drawer · upgrades tab · task board | delivery offers show `from → to`, good, tons, pay and time left with `accept` (needs a big enough hold and no other contract) / `drop`; a deep-origin offer (16 t or more from a well of g ≥ 2.2) carries a `deep` tag, names the `EMC-3+` rail that lifts it and pays `+60%`; the sport slot is the shared race — the row shows the pool (`pool +3.00`), `starts in N s` before the gun or `live N s left` after it, `accept` pays the `−0.50` stake into the pool (drop/expiry forfeits it) and landing a qualifying flight from the event planet before the deadline takes the pool; length races show `land ≥ N px`, max-distance races show `farthest ≥ N px` plus `EMC · return to start` (no burn) or `IMP allowed · land anywhere` |
| career drawer · shots tab · launch list | the drawer has three tabs — `upgrades` (pad, task board, shop), `shots` (this list) and `science` — and the list holds every saved trajectory of the company the page is pointed at (switching players swaps the list, never leaves the previous company's rows behind), fireable rows first, best live money first (`loop` returns to the same pad, `EMC` lands where no own EMC stands, `pad` lands on your own). The tab opens with the live rail line the bot log prints (`P4 · own EMC-2 · 8.20/9.00 kWh → 62 px/s (min 30) · fee 0.00 · purse 4.20 · exit 0.00`), then a count (`7 saved · 3 fireable here`), then one row per shot: destination, flight time and the predicted money after fees, exit, repair and wear (`P7 · 12.4 s · +1.80`). A row that cannot fire now is dim, keeps its `use` button disabled and prints the reason on its own line — `cap 48 < 61 px/s`, `fee 2.27 > purse 0.50`, `shot leaves from P6`, `no rail under the ship`, `ship in space`, `moving field`, `a shot is already queued` — so a disabled button never needs a tooltip; a `use` click is refused with the same words. While the gravity positions are `ports` the list is paused (rows listed, all blocked) and nothing is dropped; a changed field (`g ×`, `catapult ×`, body gravity) makes the saved paths stale — the tab says `stale · N saved in another field` and offers `clear`, which drops them now instead of on the next save. Every finished trace is saved automatically (an armed preview that lands, and each candidate a helper scan finishes), same start planet + landing + visited systems keep the higher-scoring trace (the faster arrival breaks ties), and the weakest of ten rows leaves first; a new seed or a restarted career starts a clean list |
| career drawer · `copy` (upgrades and science) | every shop row has a `copy` button (the tier on offer, or the fitted one at max tier) that copies a paste-ready `tech: KIND ID { … }` balance line to the clipboard; on pages without clipboard access (`file://`) the line is shown in the drawer notice instead, and it stays enabled after the career ends |
| career drawer · science tab | Research panel over the convex knowledge hull: `engine` `(thrust, mass)`, `catapult` `(maxForce, efficiency)`, `tank` `(fuelCap, emptyMass)` and `battery` `(capacity, leak)` sliders, seeded from the tech tables (`FT-1..FT-3` for tanks, `BAT-1..BAT-5` for batteries), with a cost-surface plot (dashed box = per-axis researched range) and a live preview (inside the hull pays the base fee, outside pays base + `k·(dist + frontier)` in normalized RU, before the spec merit). Beyond the researched range each axis has its own `below`/`above` difficulty (`frontier ↓×… ↑×…`), so a light engine or composite ultralight tank is far dearer than a heavy one, high efficiency or large fuel capacity dearer than low, and a leak-tight battery dearer than a leaky one. The directional distance ignores performance reductions, so making any one attribute worse never raises the fee. The whole fee is then multiplied by the spec merit — how demanding the target is in absolute terms, one power curve per axis (`spec · thrust ×… · mass ×… → ×…`): par is the middle rung of the tech table (IMP-2, EMC-3, FT-2, BAT-3) and costs ×1.00, doubling a capability costs ×1.25, and doubling a waste — mass, leak, or the catapult's own losses `1 − efficiency` — divides the fee by 1.5, so a leakier battery or a lossier rail is genuinely cheaper to invent, not merely not dearer. The product of the axes is clamped to ×0.35–×2.50: the lab is never free and a corner is never priced out of the game. `copy knobs` copies the family's `frontier: … { below, above }` balance line (or shows it in the drawer notice on `file://`). `research` accepts the point into the hull (available anywhere, purse-gated, free under `communism`); the accepted point is unlocked as a prototype: an engine or tank joins the refit block (`fit`, free wherever the ship stands, with free `back` refit to owned ladder parts including on the same integer rung), a catapult or battery joins the pad rows (`build` on the selected planet or `all N` for the whole network under the tech tables' upgrade rule, priced by its rung); hull points and `R#` inventions are listed per family, and `copy` gives every prototype its balance line |
| `wait · 60 s` (career, game bar) | fast-forwards the clock `GravitySim.WAIT_SEC` = **60 game seconds** — the sunlight every pad sees over that span is `WAIT_PAD_SEC` = 1800 pad seconds — over 2 s of real time with a cubic ease-in-out while your ship is idle (the trade sky races and rivals can still fly and draw shared pad charge); the button names the game seconds the press buys, its live line what those seconds bring (pad kWh, board ageing / rotating offers or the `drops contract!` warning, galaxy visit-profit growth), and its tooltip the other clock — `fast-forward 2 s of real time: the clock runs 60 s (15 s to watch at ×4)`, since 2 s is the only time the player spends and the game seconds are what the press moves; while it runs the button shows the % and its line the elapsed real seconds and the clock gained; the 2 s is nominal — each frame credits at most 20 ms (a 50 fps budget), so below ~50 fps the run stretches past 2 s instead of freezing the view · while the planet rights auction's opening holds the career clock at 0 the same button reads `wait · auction` and fast-forwards the **auction** clock to the next lot event (the earliest lot close, or the next listing), so an idle `300 s` lot window costs one press instead of five real minutes; its line reads `auction · N %` and nothing is recorded as input |
| `evacuate` (career) | available in the launch `▾` whenever the ship is idle away from HQ, including when lost in space or on a working EMC. It becomes the main button when launch, repair, build and commercial launch are unavailable. It spends cash on hand up to the `6.00` fare; less money means a longer tow, from 9.6 s at full fare to 192 s for free at ×1. The button shows the quote at the current pace. |
| `☏ H assistant` (career) | in addition to launch blockers, H offers a tow once per visit after two consecutive flights land back on the same non-HQ planet. The call shows the current fare and time; you can answer or dismiss it. A predicted route does not count as a flight. |
| rivals `off` / `easy` / `normal` / `hard` | deterministic shared-market rivals in `tour`, `route` and `money` (`normal` default; `hard` fields 2 rivals with 1-ply lookahead) · a level is the controllers' skill, so switching it keeps a live run — its seed, clock, purses, pads and companies — and only the next decision is planned at the new level; outside a career the level also fields its rival count on the spot (and the scoreboard's `+`/`-` still sets a count it then keeps), while a career keeps its companies and only changes their skill; `off` is the one roster reset, so it starts the level's empty field · in `career` the same setting fields the rival companies, and ticking `bot` on your own row hands your company to the same controller: it shops between flights, prices a fuel top-up only for a launch it will actually fly, and fires through the normal turret queue, so the clock, HUD and flight end are unchanged; when the ship carries an impulse engine and fuel it also burns by itself — one early nudge when the modeled landing gain is clear, and a rescue whenever the coast would leave the area, time out or miss the active contract — and the burn is written into the shot so a replay re-flies it at the same step · when a drive is fitted the company also prices each queued launch by that same one-burn landing (fee, battery wait and tank fuel included), so the shot it chooses is the one its impulse can actually reach; when every ballistic pass finds nothing, it prices one bounded ring of launch angles by their one-burn landings before giving up the turn |
| scoreboard (upper-left, game only) | compares `YOU`, `R1` and `R2` under the active rule’s score (mint, violet, rose) · every player row has its own `bot` checkbox (`user` ↔ `bot`, live at all times: outside career it restarts the run, in career it hands the company over on the spot) and clicking any row — bot rows included — selects the player the panels, pads and shop follow; unticking a bot box gives that player the keyboard · in `career` an amber-hatched row with pause bars (`❚❚`) is a human player whose pause still holds the shared clock: time runs only while no row is hatched, each player releases only their own hold, and a bot row never holds · in `career` a `map statistics` fold under the rows plots profit/time, property, science, distance/time, rot and standing value per company over the game clock (closed by default, remembered, rebuilt only when a sample lands) · bought fleet ships list as compact mint rows under `YOU`: condition, location, status and cumulative net profit (purchase and running costs included); click a row to inspect its shots/fuel, use its `bot` checkbox to park/resume automatic flying, and `log` to copy its recent decisions; hover or press its row or flying marker to reveal only that ship's predicted path, even without radar; the flagship stays the hand-flown ship, and purchases count as company `property` |
| purse & planet profits (game) | starts at `3.00`; each launch costs `1.00` (refused below `1.00`); each planet's fly-visit payout grows with unvisited game time (`+0.36` initial, resets to `+0.00` when visited by you or a rival, `+0.009375/s` at first and saturating asymptotically towards `+4.00`, reached only at infinity) and is drawn as a live pill under every planet · the payout is collected on the **first** encounter with a system and the pill lights while the ship is inside it, going dark again the step it leaves, so the money and the highlight land together |
| `restart` / `new seed` | same seed fresh start / random world; the current seed is written to the URL |
| `copy replay` / `copy rival` | outside career: copies your replay link (with `&rule=` and `&bot=` when active) or Rival 1's solo trajectory link |
| `copy career replay` (career) | copies compact `GRAVITY_ACTIONS:` text: the exact opening map and settings, the timed human inputs that affect the shared run, and every company’s observed moves and decisions (auction listings included). Paste into `open a copied replay` to re-fly the run and check every company’s history at the recorded step; a divergence names the first company and event that differ. Playback ends on the row you had selected, pauses there and reports a match or a divergence; press `▶ time` to continue. Wait for any fast-forward to finish. A run restored without its opening history needs `copy full save` |
| `copy bot log` | in career, copies readable actions and reasons from the opening for the rows whose `bot` boxes are checked **when you copy**, including their earlier human turns. Check only the rows you want. Outside career it copies recent decisions for checked bots. This is a diagnostic, not a replay format; text appears on the page only if manual copy is needed |
| `copy full save` (career, secondary) | copies the large recorded world timeline as a link or `gravity-career:` text for playback in `open a copied replay`; it contains snapshots rather than a compact input history |
| `play ×N` `−` / `reset` / `+` (game bar) | game speed, one ladder in every mode: ×0.25 … ×32 **game seconds per real second**, where ×1 is real time. `career` opens on ×4 — the pace its economy is balanced at — and the lab on ×1; a mode switch lands on that mode's default. Shot replays and full career saves add a replay multiplier on top, with the product capped at 32. Compact career playback uses the main pace control. Only the watching speed changes, never the physics steps or the recorded shots — this is the one multiplier a player sets, and the `game` slider that used to multiply it a second time is gone |
| `×1 / ×4 / ×16`, `skip` | replay multiplier / re-simulate the rest of a replay instantly |
| orbital trade · background → orbits · gravity | pause/resume and set the shared orbit clock, `rate ×1…×96` (×1 = raw speed 0.125 trade minutes per real second in the idle lab, or per game second in flight). **Moving ports are gravity sources:** rate and pause change the gravity a flight encounters and its prediction, not the bodies' gravity strength. Static planets do not depend on this rate; pads, politics and profit use game time. The panel says so visibly and in the control tooltips. Career, route contests and shared/flown runs lock the rate and explain why; career flights, idle time and waits use that same locked rate. Orbit, moon, link and route checkboxes only toggle layers. These controls stay out of the footer |

## mechanics & visuals

- **Play area**: the planet field is 1 600 × 1 000; a flight may run out to
  1.5× that in each direction (2 400 × 1 500, centred on the field) and ends only
  at the area's own edge, so a shot can leave the framed canvas and still land.
  The ratio is one constant in `orbit_world.js` (`AREA_SCALE`), and the sim, every
  prediction, every rival probe and the `full area` zoom derive from it.
- **Seeded gravity**: each planet draws a deterministic value from `−1…+5`
  in `0.05` steps, independent of its position and other planets. A smooth
  middle-range bias makes `0.9…1.5` worlds more common and `1.8…2.5` less
  common while retaining the low and high extremes; the heavy tail from `2.8`
  is stretched to `+5`, so worlds below it draw what they drew under the old
  `+3.5` ceiling. A new page
  without a URL seed picks a random seed; `restart` keeps it, `new seed` redraws it. A career
  map plans the full HQ set together for comparable first-flight profits, preferring sunlit
  homes when enough seats are available. Each HQ is pinned to base strength 1, then the set is
  validated in the final field: every company must have an unclaimed first-flight landing at
  G ≤ 1.5 that an EMC-1 + BAT-1 can physically leave. `HQ_GRAVITY_MAX = 1` is the conservative
  gravity band for standalone/fallback HQ selection, not the landing-site threshold. Restarting
  or reloading the same seed recreates the values. Inactive planets exert no pull and keep their
  values if added back. The G-field multiplier applies to these values; gravity can be edited
  per body only in the lab.
  In a standard career, 3 of the 16 planets start uninhabited. Their gravity
  is drawn separately from `+1.5…+5` (moderate to heavy; the potential view
  calls `g ≥ 2` heavy). They still affect trajectories, but have no visit
  payout or EMC. A 12 t, 28-credit single-use colonization kit requires a
  larger hold; land and use **found colony** to open a trade port and commercial
  rail. Founding does not change gravity (a later HQ still pins it to 1), and
  the rail may be too weak to leave.
  Without a kit, impulse or evacuation is needed to depart. Designed gravity
  fields currently start with no uninhabited planets.
- **Grand tour**: entering inside any planet's port-orbit ellipse marks that
  planet system as visited (`visited` rings persist across hops). Predicted
  visit count (`sys · +new`) updates live as your shot or moving orbits change.
- **Staged hops**: once landed on a planet, the next launch is only allowed from
  that landed body (marked on canvas); hovering or dragging elsewhere shows a
  lock tooltip with a directional arrow pointing to the landed location.
- **Continuous flight & 60 fps cadence**: while flying, the predicted trajectory
  continues ahead of the vessel until it lands. When centres move or change,
  prediction updates every frame while `>= 60 fps` and throttles automatically if
  frame time rises above `17.5 ms`.
- **Route rule**: `route` is a deterministic planner (no ship flies). While
  dragging, the resumable tracer (`GravitySim.routeBegin/routeStep`) runs its
  first 4 ms slice immediately and continues across frames when needed, so
  finished plans are captured even during continuous drags. Each human player
  slot remembers its longest finished manual plan for the current start planet,
  and the canvas traces only the selected player's plan — another human player's
  line leaves the map with the selection (its saved best waits for its turn),
  while the bot rivals' plans stay visible; `use best` stays pinned in the
  sticky Cargo HUD footer, highlights in gold
  whenever the current trajectory is shorter than the saved peak, and restores
  its exact snapped angle and speed (even after `clear plan`). Saved bests reset
  on start-planet change, restart, new seed, rule/player/field change, or return
  to lab.
- **Game mode, planet-profit market & rivals**: the world is rebuilt from a seed
  and advances only with fixed physics steps (`DT = 1/120 s`, field time
  `+= DT · rate`), so aiming takes any amount of real time. Aim snaps to
  `2^-20` turn and `2^-10` px/s, locking determinism to `(seed, rate, rule, bot,
  shots)`. Three rules share a `3.00` starting purse, `1.00` launch fee, and a
  shared 26-planet market where each planet's fly-visit payout grows while
  unvisited (`+0.36` at start, `+0.009375/s` at first and saturating towards
  `+4.00`, drawn beneath every planet on a two-line card with its gravity `g`
  and highlighted in green along your predicted trajectory; a claimed planet's
  card border uses the EMC owner's colour, neutral cards keep the profit palette): `tour` (26 systems, 120 s cap), `route` (1 800 s wall,
  ranked by trajectory length), and `money` (10 shots, ranked by final purse).
  `career` swaps the launch fee and market ranking for a shared EMC network:
  every planet needs its own catapult, panel and battery, the battery pays each
  shot (a guest launch drains the host battery too), any planet can also fire
  its commercial rail at `2.00` plus `2.50` per kWh on demand, and rival companies fly their
  own careers on the same map — their pads charge usage tax when you fire from
  them, yours does the same to them, and a claimed planet keeps its owner's
  colour on the map. A timed race runs on the same shared map: the board
  announces an event planet with a minimum flight length, every company can
  enter for a `0.50` stake that joins the pool, a queued barrel at the event
  planet holds until the gun (`armed · race gun in N s`), and the first
  qualifying landing before the deadline takes the pool — a drop or an expired
  race forfeits the stake; a max-distance race instead places every entrant on
  its start planet at the gun and judges the one shot that entrant fires from
  there. Optional deterministic
  competitors (`easy`, `normal`, `hard` with 2 rivals + 1-ply lookahead) fly in
  integer-step lockstep and compete for the same growing planet values without
  dropping 60 fps (`3 ms` / 64-candidate background slices). In the upper-left
  scoreboard, every player row (`YOU`, `R1`, `R2`) carries its own live `bot`
  checkbox to hand that player to the bot or back to the keyboard, and clicking
  any row (bot rows too) selects the player whose career, pads, purse and shop
  the panels show; a career keeps its map and money across that switch. Shot
  replay links (`#game=1&seed=…&rate=…[&rule=…][&bot=…]&shots=…&end=…`) verify
  the re-flown run (`verified ✓ · purse …`). Compact career playback re-flies
  the shared world and compares the selected player’s history at the copied
  step. These replays depend on the simulation rules used to record them.
- **Politics in career**: normal planets start with a 5% traditional corruption floor. Corruption
  throttles colony growth (`× 1 − C/100`), stays flat while uncollected visit
  profit is at or below `+1.00`, then rises linearly with visit profit from `0/s`
  at `+1.00` to `0.1/s` at `+3.00` (linked directly to the planet card's profit
  colour: mint at `≤ +1.00` safe, amber/gold in `(+1.00…+2.00)` slow rot, coral
  at `≥ +2.00` fast rot), and falls `0.2` per reporting fly-visit and `0.02/s`
  while a reporting ship is landed, never below the floor. The optional **entrenched corruption**
  setting (selected before starting a run) adds 10% of each actual increase to
  the floor; finishing the medical rebellion quest resets it to 5%. The rulers of a
  non-rebellious planet pay a bribe worth twice that visit's value — what the
  landing collected plus whatever regrew since. Rot determines the arrest risk,
  not the offer's multiplier. Visit value regrows at half speed while any ship is
  landed, even with its observation device fitted; a long sit on a rotten world is a parking income, priced by the
  arrest roll. A bribe buys that visit's silence, so it takes the report back:
  the landing's stamp is removed from the rot clock (a separate `reportStep`
  the passive growth reads, so the value clock and the bribe price keep moving)
  and the world rots on as if the ship had never come, plus `2 + 0.1 · money`
  corruption — the rulers' own one-time increment on top of the money they were
  handed. A bribed world therefore always ends up more rotten than the same
  world never visited, never cleaner; an arrest roll that is `0` at `C ≤ 50`
  and `0.5` at `C = 100` follows, and an arrest ships the company to the
  Capital for 120 s with no fee, no reward and its medical cargo dropped.
  Past `50` rot a planet can rebel once per 60 s epoch (deterministic from the run seed); the rebellion
  seizes every pad there into one shared commercial rail, keeps its tiers and
  charge, forbids any further building, counts as covered for the catapult win
  and raises that planet's fly-visit payout towards `4×` over 240 s. The
  Capital and the A.R.F. world never rot, never bribe and never rebel. A
  rebellion seeds `8` patients at the Capital's medical slot: half a standard
  hold ferries medics out and patients home for `1.0` each, and the last
  patient pacifies the planet (rot clamped to `40`, its rail commercial for
  good). The pad block carries the bribe button from the moment the ship lands until this visit has paid one — it stays on the pad block, priced `+0.00` and dim until value accrues, because the offer is a state of the visit rather than a price, and any bribe the rulers actually pay is the player's to take (the `1.00` floor is a bot's policy, told in the tooltip) and a rival with the bribe-taking persona prices that offer into the landing it plans, so a rotten world it means to silence is worth a longer shot, while the helpers never price one; a new visit to that planet reopens it. The same block shows rot and the arrest countdown;
  a rebellion also draws a `REBELLION` pill and its rail in the rival colour.
- **Rival characters in career**: every rival company acts by one of four personas over the
  same career controller — **builder** (property ×1.3, quests ×0.9, races ×0.75, never
  bribes), **emissary** (quests ×1.4, property ×0.85), **rocketeer** (nudges at 0.7× the
  burn hurdle, takes bribes, fits a useful engine with a tank and affordable fuel when the
  shared safety floor allows), **racer** (races ×1.5, quests and property ×0.85, buys a drive
  only for a live IMP event, takes bribes) — plus a fifth `uniform` benchmark control (all
  weights 1, the seeded bribe roll) that YOU and every human-facing helper always use; the
  helpers price through the objective landing table, never through a persona. A persona
  re-ranks legal actions only: it weights the raw ownership/network benefit of a claim, the
  task-specific quest utility (never the landing's visit cash, a sport prize or any money
  term), scales the burn improvement hurdle, and prices a live qualifying race attempt
  against the ordinary plan (the plan's own surplus divided by the race weight, plus a
  fixed attempt utility) — and may enter a race whose share clears the stake by the
  persona's appetite. Cash, fees, wear, deadlines, legality and the shared search budgets
  are untouched, and every bot score carries the persona delta as a separate term so raw
  score + delta reconciles in the log. IDs draw from the seat's rival seed with a dedicated
  salt in the fixed order builder → emissary → rocketeer → racer; `?chars=` pins 1–16 slots
  (an unknown name rejects the whole link, never shifts slots; a preset application or
  reset clears the session override). The override and the opening assigned cast ride
  share URLs, saved runs and career replays (and actions, FORMAT 4), so an imported run
  replays its own cast whatever the importing page's URL says; the scoreboard names each
  row (`R1 · emissary`) and the company's first bot-log line prints the ID and resolved
  weights. Per-company counters (own pads built, race entries, attempts, pool wins) feed
  the career bench, whose `CHARS=` knob pins the cast for paired A/B runs.
- **Game time and orbit time.** One physics step is `DT = 1/120` of a **game
  second**. Flights, board deadlines, contracts, barrels, arrests, pad refills,
  political rates and epochs use that unit. **Pace** (`play ×N`) only changes
  watching speed: game seconds per real second, ×4 in career at the default,
  ×1 in the lab. The separate **orbit rate** advances the trade sky and its
  moving ports together; those ports are gravity sources, so changing it changes
  trajectories without changing gravity strength. `tradeMinutes(gameSec, rate)`
  is the shared orbit-clock conversion for flights, idle time and waits.
  `careerAdvance` and politics read `gameSeconds(steps)` without the orbit rate.
  A panel sees `SUN_SEC_PER_GAME_SEC = 30` pad seconds of sunlight per game
  second: a balance price, not an animation multiplier. The colony economy
  retains its own year. `gameSeconds` / `padSeconds` / `padMinutes` /
  `tradeMinutes` / `stepsForGameSeconds` / `wallSeconds` are the conversions.
  A `1 h` goal is `3600` game s, `360` real s at ×10.
- **Playback**: the flight is watched, not simulated, faster — one multiplier
  scales the wall-clock slice fed to the fixed `DT = 1/120 s` steps, so ×0.25
  and ×8 produce the same step sequence and the same replay. The tag is game seconds per real second in every mode; career defaults to ×4.
  Playback scales both flight and orbit motion together. The orbit `rate`
  changes moving-port gravity and is locked in career and shared/flown runs.
- **Planet photos**: the background trade and the planet photography share one
  fixed-size panel in the left rail behind two tabs — `trade` and `photo` — so a
  postcard never resizes the column. Entering a system for the first time shows
  a postcard of that world from space; landing shows the surface, and a gas
  giant gets an air platform. The `auto-switch to photo` box (on by default,
  remembered) flips the panel to the photo tab for the postcard's moment and
  back to trade after it; off, a postcard waits in its tab until opened.
  Art is optional — `photos/space|landed/<type>[-n].jpg|png`, see
  `photos/README.md` and the Krea 2 / MOSS-Image captions in
  `photos/prompts.md`; without a file a CSS postcard of the same planet type is
  drawn. One card per planet and per landing, per run. Career adds three
  optional scene cards (`photos/career/catapult|delivery|sport.jpg|png`), shown
  once per run on the first launch, delivery and race win.
- **Secondary moons & belts**: coplanar moons and Saturn/rubble belts share each
  planet's orbital inclination, apocenter axis and spin direction, following
  Keplerian orbital speed scaled by planet gravity (`sqrt(|g|) · a^(-3/2)`) with
  front/back limb occlusion and zero simulation impact.

## files

- `index.html`, `style.css` — page, HUD panels and slide-out help drawer
- `drafts/` — human design notes grouped by subject, one file per big subject, indexed by
  `drafts/README.md`; the human's own wording plus a `→` line saying where each note stands
  in the code; `drafts/README.md` also maps each `0.6.x` plan to the open notes it answers
- `balance_lab.html` — standalone single-screen balance lab: the sci fee surface of engine/catapult/tank/battery with the stock ladder tiers plotted and labelled (id · primary stat · build cost), the draft's fee/build/force callout, a vertical force line and the suggested rung, plus the live build cost of the ladder and the current draft, and balance sliders (frontier weights, metric scales, merit curves, k, base price, tier scale, merit band, build share) that re-draw the plot and the costs on every move; a **ladder gain** card reprices a whole tech table — pick a kind (the build-only panel and hold ladders included), keep one rung as the base, scale every step above it and read what each rung then buys in the player's unit (kWh per wait, px/s rail cap, kWh, t, Δv), the value-per-money curve with a `!` on any flat rung and `↓` on a thinning one, and the derived build cost against the shipped table, `copy table patch` handing back the ready `const PANELS = […]`-style block (specs only, since the game prices them); a collapsible help at the top explains the blocks and walks one such repricing end to end; copy-paste final settings for a balance chat; loads `orbit_science.js`/`orbit_tech.js`, file:// friendly, checked by `experiments/balance_lab_test.js` and `experiments/balance_lab_smoke.js`
- `map-generator-helper.htm`, `map_gen.js`, `map_fields.js` — the gravity map generator's design tool: a roster of planet groups (gravity, ± margin, how many worlds) drawn on the field's line with a configurable ship mass, each group coloured by the rail its well needs, the concrete draw from that roster on the game's 0.05 grid as a histogram against the generator's own distribution and the real field of any saved map (`saved_maps.js` is loaded and its records are read through `planetGravity`, never a copy), an original-seed-map panel (planet count + seed + `Generate`) that puts the game's own `gravity(seed, p)` draw for that seed onto the line as hollow dots — the main generator read against the roster — and the design saved as a `map_fields.js` data script beside the page; loads `orbit_world.js`, `planet_gravity.js`, `orbit_science.js`, `orbit_tech.js`, `gravity_sim.js`, `map_gen.js`, `saved_maps.js` and `map_fields.js`, file:// friendly, checked by `experiments/map_gen_test.js`
- `exec_queue.js` — binary min-heap event queue (vendored)
- `planet_gravity.js` — the seeded planet gravity field alone (`gravity(seed, planet)` on the -1 … 5 range in 0.05 steps, the middle-band bias and stretched heavy tail, `snap`, plus seed-keyed `arm`/`disarm`/`armed`/`fieldTag` for playable designed fields): the one draw the career rules re-export, the helper page designs against and the benches measure, so none of them can disagree
- `orbit_world.js` — planet geometry (the 1600×1000 field and the 1.5× `AREA_SCALE` play area every sim derives its bounds from), stations on their ellipses, natural traits
- `orbit_econ.js` — colony economy laws: goods, resource map, growth
- `orbit_sim.js` — orbital trade & colony simulation; trade always uses straight port-to-port rendezvous
- Background trade display: `off` or `port–port line` (default), local presentation only; the economy keeps running when hidden. Visual-only bent-line/flock plan: `0.8.9-plan-trade-trajectories.md`. Deferred physical trajectory research: `drafts/deferred/background-trade-trajectories/`.
- `orbit_view.js` — trade renderer, coplanar Kepler moons & belts, camera `OrbitScene` with the `main` / `full area` frames (`setFrame`)
- `orbit_tech.js` — career tech tables (catapults, panels, batteries, holds, engines, tanks, helpers), research prototype records (`engineRecord`, `catapultRecord`, `tankRecord`, `batteryRecord`) priced from their spec, with `tier` as the shop ordinal (`interpolate`), and the launch & propulsion models: rail energy / force speed caps (with the optional experimental `forceScale`), ship mass with any slot refitted (`refitMass`), partial-tank rocket-equation `impulseDeltaV`/`impulseFuel`, thrust-capped single-burn `burnLimit`, the rail acceleration of a launch (`launchAccel`, the unit of the fragile limit and of EMC wear), solar charge per pad second, battery leak per pad minute, bulk upgrade cost
- `orbit_science.js` — knowledge hull (convex volume of discovered parameter vectors; cheap inside, `k·dist` outside, distance solved exactly by Wolfe's min-norm active set) plus the directional frontier: per-axis min/max of discovered points and `below`/`above` difficulty weights add `k·frontier` beyond the researched range; the spec merit (`MERIT`: par on the middle rung of the tech table, `per2` per doubling of merit, `lower` axes and `mirror`ed bounded axes such as efficiency, clamped to `MERIT_MIN`–`MERIT_MAX`) multiplies the whole fee; build cost `buildCostOf` (`BUILD_SHARE` = 10 % of the research work from the origin, cents); per-career hull instances (`createHull`/`previewHull`/`acceptHull`/`statsHull`/`pointsHull`/`rangeHull`/`frontierWork`, `meritFactor`/`axisMerit`) and a family-only default-hull API; backs the career science panel and the node benches
- `gravity_gpu.js` — optional WebGL2 snapshot builders (`EXT_color_buffer_float`, one float-target pass/readback each): the classic direct-sum fill and the periodic FFT solve. Capability/context failures fall back to the CPU builders (`gravity_grid.js`, `gravity_fft.js`). Cached uniform locations avoid per-build hash lookups; `bindState` disables depth/blend/cull/stencil for isolation from any host context state; transient GL errors (up to three) do not permanently disable the engine. `fillFFT` runs a fragment-pass radix-2 transform (bit-reversal + log₂ butterfly stages per axis, packed complex lanes, per-geometry kernel-spectrum cache, kernel DC removed at the multiply, one packed readback of Ax/Ay/φ) behind `GravityFFT.solve(…, 'gpu')`, falling through to the CPU reference on any refusal. `status()` reports `buildCount`/`lastBuildMs` and `fftBuildCount`/`lastFFTBuildMs`. Checks: `experiments/gpu_engine_test.js` (request + exact fallback, headless), `experiments/gpu_fft_math_test.js` (shader math transcribed and compared to `GravityFFT`, fast tier), `experiments/gpu_smoke.js` (skips cleanly without a browser GPU context).
- `gravity_sim.js` — gravity field bounded by the play area (`OrbitWorld.AREA_SCALE`), planet-system visits, per-pass prediction log, headless `predictFast`/`predictBurnFast`, live `stepOne` flight & continuation (`predictFlight`/`predictBurn`, `burn`), career launch & burn gates (`setLaunchNetwork`, `canFire`, `speedLimit`, `canBurn`, `burnLimit`, `relocate`), the `speedAt`/`gripLength` drag map with optional ceiling and floor, the experimental `setScales` multipliers, and the clock contract every reader converts through (`gameSeconds`, `padSeconds`, `padMinutes`, `tradeMinutes`, `stepsForGameSeconds`, `wallSeconds`, `WAIT_SEC`, `WAIT_PAD_SEC`, `SUN_SEC_PER_GAME_SEC`; `tradeMinutes` takes the orbit rate explicitly)
- `gravity_game.js` + 18 `game_*.js` parts (load order and one line per part: `PARTS` in `gravity_game.js`) — game rules (`tour`, `route`, `money`, `career`), seeded planet gravity, aim grid, the EMC network (`createGalaxy`, seeded turret periods & phases, `turretPeriod`/`turretAngle`, `padAt`/`padOwner`/`claimOwner`, `setCommercial`, `launchFee`, `exitCostAt`, `padLift`, `railText`/`railBlock`/`railOwnerText` — the live rail line and the one reason a shot cannot leave, shared by the page list and the bot decision log —, commercial pad, rival seeds), replay link codec (`rule`, `bot`, `cheat`, `gs`, `fs`, career `ws`, and `-b<step>.<angle>.<dv>` mid-flight burn suffixes), shared planet-profit market (`MONEY`, `createMarket`, `planetProfit`, `stepHarvest`, the experimental stay-pay `harvestStay`/`setHarvestMode`, `estimateProfit`, `compareScores`), career state (pads, finite ship fuel with `produceFuel`/`buyFuel`, `careerBurn`, ship condition — the `WEAR_*` law in `careerAdvance`/`careerBeginFlight`/`careerEndFlight`/`careerBurn`, the one writer `setShipCondition` that keeps the report flag in step, `careerShipUsable`, `repairCost`/`repairCareer`, `repairLaunchBlock`, the space-wear multiplier and the condition/report/repair-cost forecasts, and the identity space-weather hook `careerWearAt`/`careerWeatherWear` —, task board from the colony economy, the shared timed sport competition (`galaxy.sport`: announce → entries at `0.50` into the pool → gun → settle, mirrored into every board's sport slot by `syncSportMirrors`, with `sportStateOf`/`sportHoldStep`/`sportMirrorStale`; a solo career keeps its own record on `career.sport`), one landing factor table (`careerLandingFacts`: cash the purse takes plus the credit of a contract leg, and `careerGoalBodies`: the planets any open contract or competition wants next — read by the aim readout, the launch list, the helper scans and the rivals), hull + directional frontier science research, evacuation, end condition), and the launch book (`createLaunchBook`, `recordLaunch`, `launchBookTag`/`bookReady`, `estimateProfitLog` — saved career trajectories with their visit logs, deduped by start planet + landing + visited systems on score, then faster arrival)
- `gravity_bot.js` + 12 `bot_*.js` parts (`PARTS` in `gravity_bot.js`) — deterministic shared-market rivals for all game rules (`off`, `easy`, `normal`, `hard` with 2 rivals + 1-ply lookahead, sliced search, `rivalLink`), the flying career rivals (`startCareers`/`stepCareer`: each runs a whole career with its own purse, pads, EMC claims and tax income, and is refinanced at its HQ after going broke), plus the synchronous headless career controller (`careerPlan`, the contract-preserving mid-flight impulse policy — `careerBurnPlan` two-stage search, `careerFlightBurn` one early nudge plus rescues, `careerBurnGain`, `careerPriceBurn` shortlist re-pricing and `careerRescueBurn` dead-end ring, committed-launch fuel forecasting (`careerPrepareFuel`/`careerCommitFuel`) with own-battery conversion first and purchase second, cached physical departure checks, dead-end pad repair, task/pad/energy-wait scoring with predicted wear and report failure, between-flight shopping and `careerPadGear` — panel/battery/rail buys priced as money per pad second against the pad's own launch book, a rail always with the battery that fills it), with `setScales` fanning the experimental multipliers into every rival and probe sim · the human company's bought fleet (`attachFleet`/`stepFleet`: each ship is a record inside the company career — one shared purse, pads, gear and science — stepped after `stepCareer` under a per-step context swap, flying and shopping through the same controller with a reduced repair-and-fuel shop, ×2 wear and no contracts, research, pads, colonies or races)
- `bot_career_persona.js` — rival characters (0.8.2): the frozen persona table (builder, emissary, rocketeer, racer + the `uniform` control), the seeded cast draw over `rivalSeed` with a dedicated salt, the one cast override parser shared by the page URL and the benches (`parseCharacterCast`/`validCharacterCast`), the persona-aware bribe coherence (`careerApplyCharacter`), the shared race-evaluation scratch and gun-timing helpers (`careerRace`, `careerRaceLive`, `careerRaceLandAt`), the persona drive block (`careerEngineShop` — the engine + tank a rocketeer or racer fits inside the shared safety floor), and the race appetite constant (`CAREER_RACE_UTILITY`); where each weight applies lives in `bot_career_{score,shop,burn,shot}.js`, assignment in `bot_career_loop.js`
- `comms_copy.js` + `comms_facts.js`, `comms_topics.js`, `comms_render.js` — H's pure facts (one frozen snapshot per check, `HH_FACTS`, `H_SLOTS`), authored topic copy (`H_TOPICS`, `H_ACTIONS`, `H_STEPS`, `H_LOOKAHEAD`) and the render/lint engine (`renderTopic`, `validateCopy`); `gui_comms.js` owns the card
- `saved_maps.js`, `map_fields.js` — the saved-map and designed-field registries: plain scripts on the page and `require`s under node; `saved_map.js` — `GravityMaps`: start/field records, designed-field arming (`applyField`), seat-plan injection (`applySeats`), exact run state capture and restore, the registry file text; `gui_maps.js` — the saved-maps picker, buttons and `?map=` boot
- `archive/0.8.22-freefly-plan.md`, `archive/0.8.22-plan-fog-modes.md` — free fly practice is built: **free fly practice** is a career practice profile — the `free fly practice` radio in the mode row, `mode=freefly` on the address and in the remembered `mode` (so a plain open comes back on the practice; `&ff=1` alone still boots it), the `career · free-fly practice` preset — with one company on a random field, no rivals, no seat search, no tasks, politics, sport, research, wear, fleet or end state, free ship parts, the ordinary pads, purses and flight law, and the hull always coming home (`free_fly_laws_test`, `free_fly_page_test`); its two economy settings ship as settings of their own — **credit mode** (`&nb=1`, prices never block an action and go on the tab) and **random commercial rails** (`&rc=1`), both in the `experimental` panel (`economy_laws_test`, `economy_page_test`); the practice panel (`#freeflyPanel`, its own foldable panel at the top of the left HUD stack: atmosphere radius/density, IMP power ×, FT capacity ×, gas worlds, all-atmospheres, precalc grid, fog, stars, `↺` reseed, carried on the link as `far`/`fad`/`fim`/`ftc`/`fgw`/`faa`/`fpc`/`fg`/`fst`, every knob resyncing the address as it moves), the practice's own gas-world roster (`derivePracticeGas` — the plain career field has no gas at all), the flight HUD's `gas` row, the `alt`-drag impulse gesture and the panel's field tag (gas count · grid/direct/torus) are in code; every panel knob is **live** — a radius or gas-world edit re-derives the roster, repaints both disc sets and tells the flight (`sky updated`) without restarting the run — the mode row stays clickable in a practice flight (only a plain career flight locks it) so a practice flight copies to a replay that reopens *as a practice*, a practice flight that ends without a landing **comes home** — the hull is put back on its home planet, sound, on the practice ration (`practiceHomeReturn`), which is the only return a practice has and the same one an evacuation gives a career, and a practice refuses to save a start map (a map save has no practice flag, so it would come back as a plain career; copy the replay instead); the two fog test modes (object fog vs a masked pre-calculated field with a round-brush reveal) are built — the fog row (`ffog`/`ffr`/`ffbr`/`ffhs`/`ffsat` on the link) with its white-noise texture over the hidden area, the `show-hidden` debug paint and the static satellite sensor point (`freefly_fog_test`, `freefly_mask_test`)
- the gas economy (0.8.24): the collector scoops `FUEL_COLLECT_KG_PER_SEC` 56 kg/s × the local density (4× the 0.8.22 rate), descending only, so a graze of a 300 px disc fills ≈26 kg and a dive a whole FT-2; the IMP ladder is the escape ladder — IMP-1 stays the 260 s space nudge (`maxdist-imp`'s single burn), IMP-2 is 32 kN / 1200 s and IMP-3 48 kN / 2000 s, so a full FT-2 on IMP-2 clears the practice giants from ~0.75 of their disc radius and a full FT-3 on IMP-3 from deep inside, while a full FT-1 on IMP-2 still cannot (`atmos_escape_test` measures the shipped practice field); a practice flight opens on **half an FT-2** (`practiceFuelKg`), so the first dive leaves the ~0.85 R rim and stalls at 0.8 — the scoop, not a bigger tank, is what buys a deeper start
- `explorer_roster.js`, `explorer_scan.js`, `explorer_fog.js`, `game_auction.js` + `gui_auction.js` — the Explorer systems (`0.8.21`, `mode=careerAdv` and composable career toggles `er`/`au`/`fg`/`at`/`od`): the seeded 32-body roster of lone stars, empty and gas worlds; the sliced starter-kit candidate scan; the per-company fog-of-war reveal state; the planet rights auction. Gas drag and the `FC-1` scoop live in `gravity_sim.js`, the star burn-up in `game_flight.js`, `OBS-dt` dwell pay in `game_market.js`, the `SAT-1` scout in `game_career.js`
- `photo_deck.js` — postcard tab of the trade panel: the two tabs and the `auto-switch to photo` box, planet type and career scene → file candidates, captions, CSS fallback art, compact layout, purse toast
- `gravity_sound.js` — sound controller plus the classic gesture-unlocked launch stages, procedural fallbacks and optional local selected audio
- `gravity_voronoi_sound.js` — polyphonic Voronoi presets and neighborhood selection; `gravity_voronoi_tones.js` — experiment point-tuning algorithm
- `gravity_trajectory_sound.js` — data-driven sonification: deterministic `get_tone_pentatonic` / `get_instrument` planet identities, aim profit/length/EMC and visit fly-through mappings, heading-relative flight bearings, reusable Web Audio voices and no media files
- `gravity_field.js` — gravity backdrop renderer: field (direction → hue, pull magnitude → lightness), the signed zone map (negative blue, positive green, amber, red over the spread of a heavy body from `g ≥ 2`, lightening toward `g 5`; `zoneAt`/`sampleZone` reference helpers) and magnitude (log-compressed true acceleration `|a|` colour and tone-driven alpha on a coarse cell grid: 1/8 bounded and periodic, 1/16 endless; ready precalc/FFT snapshots supply `|a|` where available); the view popover controls the shared log base · span tone scale and the two red anchors, and the 5 % far-gravity border samples beyond the screen (`0.8.34-plan-magnitude-view-and-far-border.md`); WebGL 1 shader with slow-frame 1/4 fallback, automatic context-restore notification, and zero-alloc LUT 1/4-resolution 2D fallback
- `gravity_gui.js` — overlay renderer, planet-profit pills & rival ships, aiming, hop lock & arrow, adaptive 60 fps HUD, game scoreboard, the flat mode row, career drawer in three tabs (`upgrades`: pad plate, task board, shop; `shots`: the launch list; `science`: the research hull), the profit helpers seeded by the launch book, the EMC claim rings & turning barrels with the queued launch, the continuous career clock & landing auto-pause, the experimental gravity/force/space-wear/stay-pay panel and replays
- `experiments/` — node benchmarks (`gravity_bench.js`, `colony_bench.js`,
  `game_bench.js`, `route_bench.js`, `bot_bench.js`, `career_bench.js`,
  `career_bot_bench.js`, the seeded-gravity career bench
  `career_gravity_bench.js` with its `SPECIAL=0` / `POLITICS=0` A/B switches,
  `WEAR=0…3`, `LOG=0` to keep prior logs intact, the `STATS=1` economy table,
  the `INCOME=1` per-company income split, the `LAND=1` value-at-landing probe
  (per-harvest and per-landing records) and the `BRIBE=0|1` flag-matched
  control),
  the balance and forecast regressions (`balance_changes_test.js`, `wear_flight_test.js`,
  `wear_forecast_gui_test.js`), the bribe a bot prices against the money a landing
  really offers (`bribe_score_test.js`), the ship-wear test (`career_wear_test.js` — the wear law per game second, landing,
  launch and impulse, the gates at 0, repair pricing, the rival's service
  rule), the career statistics test
  (`career_stats_test.js` — purse identity, per-transaction isolation, the
  thinning stats sampler),
  headless DOM smoke suite (`dom_smoke.js`), the special-planet and politics
  benches (`special_planets_test.js`, `politics_test.js`, and the page-side
  `politics_gui_test.js` on the same stub), focused seed/URL/help tests
  (`gravity_seed_test.js`), the shared orbit/gravity clock regression
  (`orbit_clock_test.js` — moving-port trajectories, pause, URL units, locks
  and independent game-time economy),
  potential-view/card tests (`gravity_view_test.js`), the independent career
  opening fairness check (`career_start_fairness.js` — exit-safe profit-window
  matching in the pinned field) and first-flight probe (`career_start_probe.js`),
  the page-side start-seat and standard-HQ-well check
  (`career_start_seat_test.js`), actual first-flight/EMC-1
  affordability regression (`career_start_affordability.js`), career
  departure/guidance regressions (`career_departure_test.js`, `career_guidance_test.js`) and
  the two-player helper/level switch (`multiplayer_career_test.js`,
  `helper_multiplayer_test.js`), the career clock with its per-player holds,
  scoreboard pause marks and per-player impulse loop (`career_pause_test.js`,
  `multiplayer_pause_preview_test.js`, `multiplayer_impulse_test.js`) and the
  mid-flight career skill switch
  (`career_level_probe.js`) on the shared vm page stub (`dom_stub.js`), and a
  real-browser HUD layout check
  (`layout_check.js`, needs `CHROME_PATH` and `puppeteer-core`) covering the
  action row, help drawer and seeded URL reload across viewport sizes; plus
  the balance lab checks (`balance_lab_test.js` — the page's pricing mirror
  against `orbit_science.js`, `balance_lab_smoke.js` — the page's UI in a
  minimal DOM stub), the science fee probes (`sci_merit_probe.js`,
  `build_cost_probe.js`) and career rival probes (`career_rival_probe.js`); the
  saved-map contract (`saved_map_test.js`) with the registry generator and its
  staleness check (`make_saved_maps.js`, `--check`); `run_fast.js` runs the tiers
  and `experiments/README.md` says which file covers what
- `photos/` — user art (`space/`, `landed/`, `career/`), `README.md` (file
  spec), `prompts.md` (17 captions for Krea 2 / MOSS-Image: 14 planet views and
  3 career scenes) and `generator/` (`comfy_queue.py` queues the captions into
  ComfyUI and downloads the renders; `--situation career` writes the scene
  cards)
- `sounds/` — launch sound specifications, Stable Audio 3 ComfyUI workflows,
  prompt variations, queue/collector and offline selection instructions
- `archive/` — standalone plans, worklogs and reference page
