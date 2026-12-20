# experiments/

Every check and every measurement script. The page never loads this folder: it is
node only, and each file is a standalone script that exits non-zero on failure.

`node experiments/run_fast.js --list` prints the four tiers with their costs;
`node experiments/run_fast.js` runs the fast one. Nothing here boots a browser
except the two files at the bottom.

## tiers

| tier | flag | cost | when |
|---|---|---|---|
| fast | (default) | ~1 min | selected logic checks while working; full tier for a coherent logic change |
| slow | `--slow` | ~6 min | after a coherent feature: seed sweeps, the seat search, the page tests |
| bench | `--bench` | ~23 min | when a law, a budget or a bot changed: numbers, not pass/fail |
| smoke | `--smoke` | ~2 min | once per plan, or when page boot, script order or wiring changed |

Costs are typical wall time on a two-core box and a busy machine is slower; the
per-file numbers are in `run_fast.js --list` and come from one measured pass. The
runner stops a file at ten times its listed cost (never under a minute) and
reports it as timed out; a red file prints why — the `FAIL` lines it names, or
its error message and where it was thrown.

A career page boot plans the opening seats, and that search is the one slow part
of a page load: ~3 s on a seed link, ~5 s on a seed with no fair opening
(seeds 10, 61, 73, 98 -- the walk stops at `OPENING_EXACT_MISS`; it was 13 s
before 0.7.10, see `logs/0.7.10-seat-search.txt`). A page test whose subject is
not that search boots the saved map of its seed instead:

```js
const { loadPage, mapSearch } = require('./dom_stub.js');
loadPage({ search: mapSearch(42) });                 // was ?rule=career&seed=42&rate=1
loadPage({ search: mapSearch(42) + '&rate=0.5' });   // was ?rule=career&seed=42
```

`mapSearch(seed)` is the `?map=<index>` of the career-default record of that
seed (16 worlds: 13 settled + 3 uninhabited, YOU + 2 normal rivals) and throws when `saved_maps.js` has
none. The map boot is the seed link's run without the search (~0.2 s): the same
seats, opening pay, captured state and `Math.random` stream, which
`saved_map_test.js` asserts. `you=` and `rate=` are read from the address as on
a seed link; a seed link without `rate=` runs the career's default clock, hence
the `&rate=0.5`. Three things differ, and a test that reads them keeps its seed
link: the universe and the roster come from the record (see below), the address
always carries `universe=`, `players=` and `rate=` afterwards, and the notice
line says `loaded <name>`.

A boot writes back what it started: `syncSeedUrl` names the universe
(`universe=`), the career roster (`players=`, only for a career, where
`game.playerCount` is real) and the seed, rule, bot, player, cheat and rate from
the live state, and drops `map=` and every param it does not read. So `?map=3`
becomes `?seed=4&mode=career&universe=26&players=3&rate=1` a moment after it
boots, and reloading that address runs the same map with no search (the plan is
cached per seed/universe/seats). `view=` is the one param left as found. A
record seats its own roster and universe: `?map=` does not take `players=` or
`universe=` from the address, and the next address says what it did use.

Keep `?rule=career&seed=…` when the seat search, the address or the seed itself
is the subject (`career_start_seat_test`, `gravity_seed_test`), and for a seed
with no fair opening: the registry is also the pool `load map` draws from, so
`make_saved_maps.js` refuses those. To add a seed, append it to the last
`CONFIGS` entry there and rerun the script; earlier records keep their index.

## what covers what

`precalc_field_test.js` checks the standalone classic force grid (0.8.10 stage 1):
25,200 independent oracle samples, signed/dense cancellation fields, bounded jobs,
source ownership, cell-centred interpolation, scale, open boundaries and browser
script loading. `precalc_sim_test.js` covers the default-off sim hook: explicit
readiness, invalidation/cancelled jobs, compatible snapshot adoption, sparse
high-index sources, unchanged moving/periodic paths and live/full/fast/sliced/burn
agreement. `precalc_probe_test.js` covers probe propagation and per-law trace
caches. `precalc_persistence_test.js` covers strict link flags, saved-seat/run
isolation, exact headless grid-flight resume, recording law invariance, compact
opening carry and refusal of unsupported browser imports. `precalc_ready_test.js`
covers budgeted readiness: shared-deadline scopes, minimum slices, cancellation,
progress, and the sliced seat search pausing on unready masked grids while seating
the synchronous plan. `precalc_page_test.js` covers the page pump: off is free, on
holds launches until every live grid is built, field changes re-close the gate,
abandoned planning cancels the probe build. The page loads the grid; the checkbox,
settings and URL adoption are the next stage.

`node --expose-gc experiments/precalc_perf_test.js` is a measurement, not a speed
assertion: alternating paired medians, actual prediction/live step counts, cold
opening fixtures separately from cache hits, in-grid field samples, retained
(not peak) opening buffers and a real periodic-FFT context. `precalc_perf_fixture_test.js`
guards those workload fixtures against cache-hit/fallback/frame-count mistakes.

`gpu_engine_test.js` checks the optional classic-grid builder request and exact
CPU fallback for both passes (classic fill and periodic FFT, plus the sim's
per-request snapshot cache); `gpu_fft_math_test.js` (fast tier) transcribes the
FFT shader math headlessly and checks it against `GravityFFT`; `gpu_view_test.js`
(fast tier) drives `GravityGPU`, `GravityField` and `GravityGrid` with recording
mock WebGL2/WebGL1/2D contexts (grow-only `readBuffer`, cached FBO completeness,
attachment detach, `TEXTURE1`/`TEXTURE2` unbind, error draining, snapshot/body/zone
upload discipline, explicit WebGL2→WebGL1/2D crossing with
`UNPACK_PREMULTIPLY_ALPHA_WEBGL`, weather `R32F` caching, failure fallback and
`retainedBytes`); `browser_harness_test.js` (fast tier) and
`python3 -m unittest experiments/test_run_common.py` test the browser smoke
harness helpers and the COOP/COEP evidence server; `gpu_smoke.js` runs loose
finite/symmetry/round-trip readback checks plus one view and weather pass when a
browser WebGL2 context with `EXT_color_buffer_float` exists, otherwise reports
`SKIP` (Node/headless CI is not a GPU contract).

| touched | start with |
|---|---|
| `orbit_world`, `orbit_sim`, `orbit_econ` trade laws | `special_planets_test`, `orbit_clock_test`, `politics_test` |
| the seeded PRNG (`seedRandom`) and world geometry | `gravity_seed_test` (bench tier), `orbit_clock_test` |
| colonization and seeded planet mix | `found_colony_test`, `colony_distribution.js` (measurement, not reachability) |
| classic geometry / direct gravity before FFT | `classic_physics_test` (fixed 47c4288 fingerprints: first 48 worlds, PRNG state, static/moving 240-step arithmetic; no page boot) |
| configurable world dimensions and generated capacity | `world_size_test` (long strip geometry, seed prefixes, reset/topology defaults, FFT grid sizing) |
| max-distance trials | `maxdist_test` (open and periodic distance, live and prediction agreement, return DNF), `maxdist_rules_test` (ranking, replay topology and trial-shot validation), `maxdist_mode_test` (long world, shared start, launch, impulse and rival score UI), `maxdist_cleanup_test` (rebuilt geometry/roster, probe/ship cleanup, topology switches and 78-body raster) |
| career sport races | `competition_test` (both disciplines, variant/return/burn/time gates, mirrors, pool settlement, bot entry and contract forecasts); `harvest_ticks_test` / `two_leg_test` retain farthest in books, run saves and action replays |
| `gravity_sim` tracing, field, predict | `gravity_bench` (parity + budget), `route_bench` (long trace), `bot_gravity_test` (exit/claim decisions on a saved field) |
| `gravity_field` CPU raster and palette | `gravity_bench` (color + budget), `gravity_view_test`; camera-repeat rendering: `camera_view_test` |
| the gravity view lab (`gravity_view_lab.html`: field/potential/magnitude rasters over normal/FFT/endless, the EMC/IMP escape maps and their fan/statistic laws) | `gravity_view_lab_test` (worlds, gear caps, anchor map, colour anchors, both escape calculators, escape raster, page boot and controls in a stub DOM) |
| `gravity_game.js`/`game_*.js` career/economy/laws | the part's row in the `AGENTS.md` pairing table, else `career_wear_test`, `obs_test`, `politics_test`, `balance_changes_test`; speed-scaled hull wear and repair drones: `speed_wear_repair_test` |
| the stay-pay trace price (`estimateProfitLog` dwells) and launch-book `logDwell` | `harvest_ticks_test` (both rules, book round trip, heap), `bot_bench` (both-rule parity) |
| two-leg quest valuation (`careerLegPlan`) and `plan quest` (`#helperPlanQuest`) | `two_leg_test` (heavy/fragile/deadline gates, Capital escrow parity, bot/helper parity, `bookTrace` replay, heap) |
| career opening and the seat search | `seat_search_test` (read-only reports, sliced determinism), `career_start_fairness` (independent exit-safe pay band), `career_start_seat_test`, `make_saved_maps.js --check` (stale records) |
| route visit-log tracking | `route_log_test` (overlap, re-entry, masks, overflow, slice parity), `harvest_ticks_test` (economic parity) |
| `gravity_bot.js`/`bot_*.js` planning/scoring | the part's row in the `AGENTS.md` pairing table, else `bribe_score_test`, `career_bench`, `career_bot_bench` |
| resource-aware career search work profile, staged exploration profile-order vs the 32×5 control across synthetic, legal purchased-network/native-charge, hard-bot normal-play, a naturally funded EMC-2 campaign, a post-play EMC-2/BAT-3 boundary-band upgrade bought from earned funds, and a separate grant-assisted EMC-3 fixture (full/partial charge, clear/boundary bands), plus controlled wall-time repetitions; analytical launch profile vs exact departure | `node experiments/career_search_profile.js`, `node experiments/career_profile_order_matrix.js`, `node experiments/career_profile_order_snapshots.js`, `node experiments/career_profile_order_playthroughs.js`, `node experiments/career_profile_order_walltime.js`, `node experiments/career_launch_profile_test.js` |
| a part boundary of `GravityGame`/`GravityBot`/`CommsCopy`: an import line, a publish list, `PARTS`, a new part | `parts_test` (each core's `PARTS` in `index.html` order, every import published earlier, every `inner.name` published, Node and page assembly give the same keys), then the area test |
| `gravity_gui`/`gui_*.js` page state | the one page test for the area (`politics_gui_test`, `obs_fragile_gui_test`, `career_pause_test`, `profit_monotonic_test`, …); camera follow/zoom: `camera_view_test` |
| saved maps: `saved_map.js`, `gui_maps.js`, the `?map=` boot, the map picker | `saved_map_test` |
| endless chunk hierarchy, converged shell gravity, sliding residency, stable planet ids and compact run saves: `endless_world.js`, `endless_save.js`, `gravity_sim.js`, `gui_world.js` | `endless_world_test` (generator/LOD/shell query), `endless_convergence_test` (live `fieldAtEndless` vs the resumable oracle: budget-independent field, pending queries, load order, cache clears, scaled tolerance), `endless_slide_test` (seam crossing), `endless_save_test` (delta codec and a page save → move across chunks → land → reload round trip asserting the same roster, ship, landing, gravity and deltas through the saved record, pasted text, `esave` link and map picker), `free_fly_page_test` |
| Explorer candidate scan and planet rights auction: `explorer_scan.js`, `game_auction.js`, `gui_auction.js` | `explorer_auction_test` (scan slicing, auction clock, replays) |
| careerAdv auction start paths: `game.auction`/`auctionAdv` defaults and stale-state leaks (`gui_share.js`, `gui_settings.js`, `gui_maps.js`, `gui_career_replay.js`) | `career_adv_auction_start_test` (every entry path starts the auction unless the toggle is off) |
| fog of war reveal model: `explorer_fog.js` | `explorer_fog_test` (not wired into the page yet) |
| practice fog row (0.8.22): object/mask reveal, white-noise hidden view, persistent cleared-mask + prototype re-fog, show-hidden debug, static satellite | `freefly_fog_test`, `freefly_mask_test`; architecture numbers: `fog_mask_bench` (manual, needs `npm install --no-save @napi-rs/canvas`) |
| the white-noise fog tool (`tools/noise-white-settings.html`): square/canvas tiling, sliced settings passes, non-black probability + the 3d density map, fog/view composite | `noise_tool_bench` (manual, needs `npm install --no-save @napi-rs/canvas`): per-resolution median timings plus tile shape, amp-0 ≡ flat, density spread, drift, speed-0 apply, sliced-pass ≡ synchronous and incremental composite ≡ old 5-op pipeline checks |
| gas atmospheres & FC-1 fuel collector (`0.8.22` universal rule): `gravity_sim.js` density-profile drag/scoop law (descending only), `game_market.js` radii (`f(gas amount)`), `orbit_tech.js`/`game_build.js` FC-1 | `explorer_atmos_test` (density profile and the brake integral, ×5 scoop brake, ascending never scoops, escape, fly-through fill, trace/live scoop parity, gas-amount edge, `atmos` flags) |
| lone-star contact, `OBS-dt` continuous observation, the `SAT-1` scout: `game_flight.js` `starBurn`, `game_market.js` `dwellStep`/`dwellRate`, `game_career.js` `launchSatellite`/`stepSatellites`, `gui_game.js` `withTrueWorld` | `explorer_star_obs_sat_test` (flagship burn-up vs fleet write-off, the seeded OBS-dt anchors, trace/live dwell parity, scout launch/reveal/consumption, page: a scout or fleet ship born while parked flies the true world); numbers: `explorer_balance_probe.js [SEEDS=1,2 ANGLES=48]` (OBS-dt per cycle, would-be scout payout, star risk, FC-1 scoop value and drag effect per seed — a tool, not a test; kept runs in `logs/0.8.21-explorer-balance.txt` (constant brake) and `logs/0.8.22-explorer-balance.txt` (density profile, descending scoop)) |
| `planet_gravity.js`, the map-generator helper page (`map_gen.js`, `map_fields.js`) | `map_gen_test` |
| compact career playback and bot history | `career_actions_test`, `career_history_seed_test` (handover), `career_evacuation_test` (reported P8 returns and tow); to investigate a pasted replay, `replay_inspect.js <file> [--at=STEP] [--log]` prints the verdict, every company's state and the bot log (a tool, not a test) |
| full career save, clipboard fallback and H calls | `career_replay_test` |
| remembered view checkboxes: `trails`, `clean render` (`gravity.trails`, `gravity.cleanRender`) | `view_prefs_test` |
| `orbit_weather` natural field and the shared space wind; career weather preview (`gui_weather.js`, `gravity.weatherView`) | `space_weather_field_test` (incl. wind legs, front across the wind), `space_weather_motion_test` (prototype, incl. light vs heavy rebel debris), `space_weather_view_test` (page); `space_weather_view_bench` for rebuild costs |
| debris wear field: `orbit_debris.js`, `orbit_debris_shapes.js`, `game_debris.js`; the prototype lab (`drafts/prototype/debris-wear-*`) | `debris_game_test` (build, flight-area offset and halo scale, batching, wear law, path-mean speed, rebellion levels, persistence, torus field, wear-view source rings), `debris_wear_test` (laws, shared wind, torus seams and ledger, shapes determinism, GLSL mirror constants); GPU compile + GPU-vs-JS probe in the page's checks panel or `debris_wear_browser_check.mjs`; scale look: `debris_scale_still.js [seed] [s] [out.png]` writes the wear view over the interference preview (not a test) |
| OBS report range under interference and jammers: `advanceReportRange` (`game_market.js`), `updateJammer` (`game_politics.js`), `sysScale2` in `gravity_sim.js`, cut areas and jammer discs in `gui_draw_world.js` | `obs_report_range_test` (law/floor, specials, batching, shared table, live/trace visits, landing, drawn radii, save omission; jammer line, rate, seeded repeat, linear stacking fields, save, circle/ring and view raster) |
| OBS strength (slice F): the `OBS` ladder and `obsRecord`/`obsReach` (`orbit_tech.js`), the `CURVE` pricing (`orbit_science.js`), the build-after-research family (`game_science.js`), `setObsReach`/`fitSystems` in `gravity_sim.js`, probe copies, the obs lab curve and shop rows | `obs_strength_test` (prices, research then build, stock OBS-2, reach on visits/entries/cut, periodic index, page shop/lab/drawn ×2) |
| universal settings storage, shareable URL subset, presets, factory reset and `⧉ copy` (`gui_settings.js`) | `settings_presets_test` |
| the cheat panel: `gui_cheat.js`, `installStockUpgrades`, the recorded `cheat`/`credit` actions | `cheat_panel_test` |
| the lite profile: `gui_lite.js`, the still backdrop in `orbit_view.js`, the boot pre-history, sound/postcard gates | `lite_mode_test` |
| the radar reveal: `radarShips`, the `radar` gift + build gate, the `predView`/`trailView` boxes and the `+N s` plate, the bot `careerRadarAvoid`/`careerRadarHot` | `radar_test` (career facility + reveal + memo + bot), `lab_radar_test` (the box outside career) |
| `index.html`, script order, composer | `dom_smoke` once, plus the area test |
| docs, plans, worklogs, test files only | nothing |

Search the folder for the feature name before choosing: a focused test can cover
one side of a change only, and the header of each file says what it asks.

## running and reporting

- Long runs: background them, send output to a file, and never pipe them
  through `tail` (progress and the exit status both vanish). If relevant files
  change during a run, it does not validate the final tree.
- Say what happened: passed, failed, deferred, interrupted, timed out. A
  deferred or timed-out run is never a pass, and an earlier pass does not
  validate later changes.
- Isolate a fixture in a scratch script before rerunning a whole bench, and
  never weaken an assertion to make a tier green; a diagnostic that skips
  assertions is not a passing test.
- Compare failures by name, not by count.

The `route_bench` 60 ms wall-trace and `gravity_bench` 16 ms fallback-raster
limits are actual work/frame targets, not scale factors inferred from the CPU.
0.7.12 kept both limits and reduced the work instead (a 216,000-step empty-space
trace and the field's common LUT path). A slower host can still report a timing
failure; compare old and new code on the *same* host before treating it as a
physics regression. Parity, pixel accuracy and the absolute timings are separate
checks.

## red on a clean main

Three files are exempt in `run_fast.js` `KNOWN_RED`; each carries the named
failure it was reproduced with on a base revision, and a green result means
the note is stale. A new exemption needs a named failure reproduced on the
base revision, not just a count.

- `balance_knobs_test.js` — `default ×1.00 career state has the current
  600-step snapshot` (reproduced at `d5d0238`, 2026-12-11): the pinned
  `e70e68b0…` no longer matches (`1836b943…`). The drift is un-traced; the
  checkout has a single commit, so there is nothing to bisect. The candidate is
  the 0.8.24 gas-escape balance pass (IMP-2/3 thrust and `MERIT.engine` par
  24 → 32 moving the bots' engine buys, plus the ×4 scoop). Re-pin only with
  the cause named — an untraced refresh is what put this file off once already.
- `bot_gravity_test.js` — `P9 insufficient kit budget` (reproduced at
  `ef34246`): the P9 block leaves EMC-2 + BAT-2 as the only buildable site
  and asserts `careerNextPad` refuses the pair when the purse is 0.01 cr
  short of the cost; the bot buys it anyway (`9 !== -1`).
- `career_guidance_test.js` — `seed 1 has no starter-blocked landing for the
  aim-state fixture` on the base. Since 0.7.44 the 16-planet saved seed 1 has
  one (the fixture skips uninhabited worlds) and the file fails later at
  `restored departure rule should recover the green aim state`: the profit
  helper's earlier armed contract shot back onto the HQ prices neutral (−0.36).
- `colony_bench.js` — cleared (2026-12-06): the `rock sites beat ice giants`
  red was never a balance inversion. The bench looped `World.PLANETS` (the
  192-slot array capacity, since 0.8.0) while `World.create` fills only
  `planetCount` classic planets (48); the 144 zero-trait slots default to
  `planetType = 0` (rock, habitat 0, metal 0) and dragged the rock mean to
  0.18–0.28 while ice counted only real giants (0.25–0.35). On the world's
  own `planetCount` the law holds on every drawn seed (rock 0.434–0.527 vs
  ice 0.252–0.355), and on the periodic 192-planet world too (rock
  0.402–0.478 vs ice 0.240–0.309). The bench now iterates `planetCount`
  everywhere and its whole-world tick metric follows the world it builds
  (43 µs for 48 colonies, under the 500 µs guard). Note for runners:
  `gravity_bench.js` pins a prediction wall-time
  budget and fails under machine contention (it passed standalone in the
  same session); give the bench tier an idle box.
- `two_leg_test.js` — was a pre-existing GC-timing flaky retained-heap
  assertion (passed standalone on rerun, failed once on a cold run); it now
  passes in the fast tier, so it is no longer exempt.

Previously fixed:

- `balance_knobs_test.js` (2026-12-06): the old pre-0.7.42 snapshot had
  already been re-pinned for later game changes and differed on current main.
  Its precise drift has not been traced. Replaced it with a full 600-step
  current-state snapshot at `5235aea`, retained gift/radar checks, and ran the
  independent omitted-vs-explicit ×1 comparison. This protects current behavior,
  not identity with the historical game; exemption removed — and taken back on
  2026-12-11, when 0.8.24 drifted the snapshot again (see the list above).

- `career_evacuation_test.js` (2026-12-05): pad the 13-world replay mask to
  `OrbitWorld.PLANETS`, refresh the four changed event balances, and explicitly
  set the tow-only UI case below both repair and commercial-ticket cost. The
  seven-event replay, paid/free quotes, menu and tow-arrival checks all pass;
  exemption removed.

- `dom_smoke.js` (2026-11-29): `SMOKE OK` again, exemption removed. Three
  stale fixtures, none a game bug. (1) `0.4.17: no landing with a commercial
  exit from HQ` assumed a padless landing leaves on the commercial rail. The
  commercial EMC-1 and a starter EMC-1 share one rail and one exit speed, and
  `careerDeparture` takes the cheaper of the two. The commercial fee beats the
  3.04 starter only below ~59 px/s, and no exit that slow lands on seeds 1, 3,
  7 or 42 (every settled padless planet prices `build`). The block now accepts
  either starter-tier exit and pays a fixed 5.00 so the net stays positive.
  (2) The 0.4.25 book-seeded helper fixture logged its visits 30000 steps
  apart. Wear ends the observation device long before that, and a step-0 row
  is a spawn-inside stay, so the seed priced 0. Its visits now go round the
  paying planets inside `forecastReportUntil`. (3) The planet-count block
  expected the old 13-planet career; it now reads `CLASSIC_CAREER_PLANETS`.
  The first red check hid the other two, so all three surfaced only once
  (1) was fixed.
- `career_bot_bench` (2026-11-26): the `padless solvency gate counts this
  flight's launch fee` note (reproduced at `68905ee`, 2026-11-24) is stale —
  green at base `6134d4f` (677 s) and on the tree (680 s); exemption removed.
- `bot_gravity_test`, `career_bench`, `career_bot_bench` (0.7.27): real field
  and ownership for pad choice; separate tourist and freight endpoints, compare
  loaded/dry on the same rail, and count the Capital's coverage and the free HQ.
  See [the replay comparison and checks](../archive/0.7.27-worklog.md).
- `gravity_view_test` — fixed in 0.7.11, no longer red. Its two stale
  expectations were the pre-pinning blue count (seed 61 career now shows 112
  blue px; bar lowered to > 50 with the reason in the test) and the `+0.46`
  card from the cap-3 era (cap 4 since 0.7.7 gives `+0.47`).
- `career_start_fairness` — fixed in 0.7.13 and now in the slow tier. The
  old max-min matcher called seed 4 and 6 unfair because it never lowered the
  best-paid seat; the pinned field was already correct. The independent
  exit-safe pay-window matcher finds a fair distinct assignment on all eight
  default seeds. `REFUSED_SEED=10` also checks the bounded refused walk, and
  `MATRIX=1` measures all `8, 13, 20, 26, 48 × 2..6` rosters on seeds `1-12`
  (`logs/0.6.8-roster-matrix.txt`). The gate covers the default roster only:
  `COUNT=13 SEATS=5 SEEDS=1-4` still reports no distinct buildable site for all
  four *chosen HQ sets* (see the open 0.6.8 plan, which traces the failures to
  max-floor `seatAssignment` and the `seatsWanted <= 4 && count <= 26` cutoff).
- `bot_bench` (0.7.9) — `BOT BENCH OK` at the 0.7.8 commit and after it; the
  "1 known failure" had no name on record.
- `player_growth_test` (0.7.9) — never red, only slow: 8 min at the 0.7.8
  commit, ~45 s now. Its two saved-map boots cost 0.2 s each; the rest is 19
  rival expansions, two restarts at 17 and 8 players (each a seat search no
  saved map covers) and one boot on seed 10, which has no fair opening to save.
- `profit_monotonic_test` (0.7.8) — "helper profit search yields no number at
  seed 520383": the search found a negative winner and the page prints a
  typographic minus, which the test's `[+-]` never matched. Fixed in the test.

## browser only

`webgl-smoke.html` (adapted from `luncat8/gpu-browser-tests.html`, replacing the
old `_run_browser_smoke.py` / `browser-smoke.html`) is the interactive
real-browser WebGL2 harness for `GravityGPU`, `GravityGrid`, `GravityFFT`,
`GravityField` and `OrbitWeather`. Serve it from the repo root with the
stdlib-only runner:

```sh
python3 experiments/run_webgl-smoke.py
# or directly: python3 experiments/run_common.py --page experiments/webgl-smoke.html --query run=all
```

The server binds `127.0.0.1:8000` by default, serves the repo root with
`Cross-Origin-Opener-Policy: same-origin`,
`Cross-Origin-Embedder-Policy: require-corp`, `Cache-Control: no-store` and
`X-Content-Type-Options: nosniff` (no permissive CORS headers), and accepts
same-origin `POST /__evidence` requests from the page's **Send log & frames**
button to write `experiments/logs/<name>-YYYY-MM-DD-HH-MM-SS.log` and
`experiments/logs/<name>-YYYY-MM-DD-HH-MM-SS-frames/NN-<label>.{webp,png}`
files (all existing `experiments/logs/*.txt` files stay untouched; `.gitignore`
does not ignore these logs so real-hardware runs can be committed cleanly).

- **Suites (`?run=all` or comma-separated ids, `?autorun=0` to wait):**
  `capability` (WebGL2 + `EXT_color_buffer_float`, `MAX_TEXTURE_SIZE`, COOP/COEP
  and `performance.now()` quantum, separate WebGL1 canvas check), `classic`
  (128²/256² direct-sum GPU vs CPU parity plus alternating FFT/classic
  `readBuffer` regression), `fft` (64² self-force & DC removal, 256² cold/warm
  kernel cache + per-channel parity, 512² on hardware GPUs), `views` (orientation,
  WebGL2→WebGL1 premultiplied-alpha round-trip, classic direct + precalc field,
  periodic snapshot/body/zone upload discipline across pans/zooms/mode switches,
  tiled `x=0` seam continuity, 26-body classic & 192-body periodic view-cost
  rows, clean toggle back to WebGL1), `weather` (flat-zero
  transparency, interior band RGBA parity, orientation, `fwidth` contour alpha,
  `R32F` key reuse, `OrbitWeather` interference & wear captures).
- **Timestamps & labels (`experiments/harness/env.js`, `webgl.js`):** log lines
  use `HH:MM:SS.mmm` local time; filenames use `YYYY-MM-DD-HH-MM-SS` local time.
  Browser and GPU strings are collapsed to compact labels (e.g. `Chrome 131`,
  `hardware nvidia`, `nvidia/ampere`, `software swiftshader`) — never the raw
  user-agent string or exact GPU model name.
- **Timing separation:** `upload` and `submit` measure CPU main-thread packing
  and GL call submission; `syncReadback` includes main-thread stall, queue wait,
  GPU execution drain and `gl.readPixels` (not pure GPU time); `transfer`
  measures the synchronous WebGL2→WebGL1 `texImage2D`/`texSubImage2D` or
  Canvas2D `drawImage` boundary crossing; `gpuTimer` uses opt-in
  `EXT_disjoint_timer_query_webgl2` around draw calls before readback when
  supported and non-disjoint.
- **Limits & human visual checks:** automated pixel assertions catch NaNs, blank
  frames, vertical flips, wrap seams and large colour/alpha drift, not aesthetic
  sharpness or motion smoothness. Software rasterizers (SwiftShader, llvmpipe)
  only prove shader compilation and wiring — never treat their timings as
  hardware speed. On real hardware, visually inspect the captured frames (and
  live `?fft=1&gpu=1` / `?pg=1&gpu=1` sessions) for field hue direction,
  translucent well edges over the starfield, seamless torus wrapping, crisp
  weather contours without dark fringes, and flicker-free GPU/view toggles.

`gpu-traj-bench.html` (launched via `python3 experiments/run_gpu-traj-bench.py`)
and `gpu_traj_bench.js` (Node CPU profile) are prototype feasibility benchmarks
(not shipped engine code) measuring whether batching trajectory integration onto
WebGL2 is worthwhile for **precalculated** (classic grid & periodic FFT +
`64×64` CSR impact index) and **not-precalculated** (direct N-body sum) gravity.
The Node script reports `predictFast`/`predictFull`/`fieldAt` timing, warp-32/64
early-exit divergence, and `float32` vs `float64` outcome parity; the browser
page measures tiny `RGBA32F` `readPixels` round-trip floor (`1..4096` shots),
chunked 512-step ping-pong GPU integration vs CPU `GravitySim.predictFast`, and
renders an angle×speed outcome basin from the GPU readback (software rasterizers
automatically cap `maxSteps` and batch size).

`field_gl_test.js` (the real GLSL against the CPU reference) and
`sound_browser_test.js` (file:// playback) need a real Chromium:
`CHROME_PATH=/path/to/chrome node experiments/field_gl_test.js`.

`debris_wear_browser_check.mjs` boots `drafts/prototype/debris-wear.html` in the
npm `@sparticuz/chromium` (SwiftShader), prints the page's own checks (shader
compile/link, GPU-vs-JS law probe, readback health) and saves a screenshot:
`CHROMIUM_DIR=/tmp node experiments/debris_wear_browser_check.mjs '?glGrid=200'`
(~20 s). It proves the shaders compile and run, not speed or pixels.

## probes

Ad-hoc scripts, not gates: `career_start_probe.js` (asks the seat planner a
smaller question in seconds), `career_start_affordability.js`,
`career_level_probe.js`, `career_rival_probe.js`, `career_gui_bot_probe.js`,
`career_gui_repro.js`, `hq_gravity_probe.js`, `medic_offer_probe.js`,
`sci_merit_probe.js`, `build_cost_probe.js`, `layout_check.js`,
`money_k_probe.js` (career world at `KMULT × MONEY.k`: high-value planet
count, rot, rebellions, income spread — the 0.8.3 regeneration lever),
`income_cast_ab.js` (pairs the `INCOME=1` rows of `career_gravity_bench` into
per-seed deltas against the control cast — where a persona's purse actually
came from),
`landing_cast_ab.js` (pairs the `LAND=1` probe stream: harvests, harvests per
flight and per landing, against the `--nobribe` flag-matched control),
`cover_cast_ab.js` (pairs one or more `COVER=<cr>` route-coverage arms against a
control run of the same seeds: harvests per flight, harvested income, purse),
`cast_pair_ab.js` (pairs flag-matched cast runs on their saved seed lines;
requires identical seed sets, HQ rosters and per-seed bribe income, and reports
R1 per-seed deltas with paired intervals for purse, profit, visit, quest and
flight outcomes),
`balance_lab_smoke.js`, `sound_generator_test.py` and the `debug_*.js` scratch
files.

`make_saved_maps.js` generates `saved_maps.js`: it plans the seeds in its
`CONFIGS` and writes the records the search accepts (~20 s). With `--check` it
writes nothing and fails on every record that is no longer what the search
returns; that run closes the slow tier.

`periodic_roster_test.js` checks the 192-cell toroidal placement, classic
48-planet tail, deterministic reset and exact sparse opening-mask keys.
