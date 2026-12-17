# drafts — index

Human design notes, reordered by topic. The wording is theirs and is kept as it
stood; only runs of spaces were collapsed. Section titles were added where a
numbered run needed a name, and a `→` line follows the notes it answers, saying
where they stand in the code today. An open note is marked `**open**`: it names
its plan (`→ 0.8.x / 0.9.x-plan-….md`) when it has one and otherwise ends with the one
question a plan must answer first. Every file is one big subject, and the subject
order below is also the order the notes should be read.

Every section title names its source after `←` (`archive/draft.txt` or
`0.4-draft-career.md`); a section without `←` is an agent's index, not a note.
Both originals were removed once their text was placed, and
`git show 423a494:<path>` brings either back.

| # | file | big subject |
|---|---|---|
| 1 | `flight-lab-and-modes.md` | the trajectory itself: prediction, gravity sources, bodies, maps and the rule row |
| 2 | `career-economy.md` | the catapult network: pads, batteries, refits, money, colonies, quests, the Capital |
| 3 | `politics-quests.md` | rot, bribes, arrest, rebellion, the medical mission, the observation device |
| 4 | `science-and-ship.md` | research hull, prototypes, balance knobs, cheats, the ship |
| 5 | `rivals-sport-competitions.md` | rival characters, sport competitions, map statistics plots, the bot competitor |
| 6 | `hud-input-and-help.md` | panels, drawers, controls, selections, landing gates, camera |
| 7 | `sound-and-photos.md` | the music of flight, the postcards, the image prompts |
| 8 | `bots-and-tools.md` | a bot that competes, the balance lab, test harnesses |
| 9 | `map.md` · `prototype/space-weather.md` | periodic FFT gravity, space weather & visual prototypes · endless map proposal → `../0.8.25-plan-endless-map.md` (plan written; implementation open) · new notes, not from the split |
| 10 | `colonization-found-land.md` | empty heavy planets without EMC (`13 → 16`) and single-use colonization equipment |
| 11 | `lite-version.md` | lite profile (`?lite=1`): saved-map boot, quiet non-gameplay background, mute sound & photos |
| 12 | `map-fair-start-modes.md` | the fair-start contract: composition rule, 75 % exit margin, background search, space & capital starts |
| 13 | `game-options.md` | the start-gift budget: sliders, a per-company random draw + the rest as cash |
| 14 | `radar.md` | a global ship-trajectory + landing-time reveal, and bot avoidance |
| 15 | `adv-explorer-career.md` · `observation-satellite.md` | Explorer mode (`careerAdv`) composed from shared career systems: 32 bodies, current FFT map scale, half-empty worlds, gas atmospheres, auction, fog, stars and a disposable scout · archived (`../archive/0.8.21-plan-explorer-career.md`) |
| 16 | `fuel-collector.md` | gas-atmosphere fuel collection: heavy endgame ship equipment · in code (`FC-1`, `../archive/0.8.21-plan-explorer-career.md` §5) |
| 17 | `new/battery-on-ship.md` | ship battery: 10× smaller than planetary, solar variant, energy-transfer slider |
| 18 | `observation-device-OBS-1.md` · `observation-device-OBS-dt-1-careerAdv.md` | OBS-1 visit profit, uninstall on rotten planets, careerAdv time-based observation profit |
| 19 | `GUI.md` · `balance.md` · `save.md` · `other.md` · `time-scale-units.md` | small notes: bot-log copy, preview diff, URL vs storage, visit-profit/bribe rebalance, replay/save, endgame, time units |
| 20 | `gravity-precalculate-trade-trajectories.md` | background trade off/port–port line + planned visual-only bent-line/flock variants, the precalculated classic field grid, the GPU engine |
| 21 | `balance-economy.md` | commercial EMC cheaper than building EMC-1 (→ partial: price linked to the EMC-1 build in `game_network.js`, calibration in `0.8.3`), visit-profit regeneration speed |
| 22 | `start-splash.md` | start splash: storyline while the page prepares, settings stay live · `0.8.19` plan open |
| 23 | `../archive/0.8.22-freefly-plan.md` · `../0.8.22-plan-fog-modes.md` · `../archive/0.8.28-plan-speed-wear-repair-gear.md` · `ship-equipment.md` | **free fly practice** — the career-shaped `&ff=1` profile, credit mode and random commercial rails are in code; the practice panel carries its live sky/engine/tank settings, optional speed wear (`fwear=1`) and optional uncapped speed (`fcap=1`). Career launches and impulse burns keep the 320 px/s ceiling by default unless `fcap=1` is enabled in free-fly practice. Endless practice starts with IMP-e2/e3, FT-e3 (+400 hull strength), FC-1 and RD-3; the endless presets enable speed wear. RD-1/2/3 repair hull in flight by spending fuel. Fog test modes (object fog vs masked pre-calculated field, round-brush reveal) remain planned from `flight-lab-and-modes.md` §1.2 |
| 24 | `bot-aim.md` | resource-aware launch-cost estimates, intent-aware early acceptance and sport endpoint policies → `../0.8.33-plan-resource-aware-aim.md` (plan written; implementation open) |
| 25 | `hud-input-and-help.md` §6.6 · `gravity-precalculate-trade-trajectories.md` | new `magnitude` backdrop beside an unchanged `potential`: log-compressed `|a|` colour whose range auto-fits the on-screen pull at run start/settings change only (p90 red anchor, real-value legend ticks 1/2/5), one log-parameter slider (1.5–200, default 3) in the view popover, signed zone alpha from the fixed `ZONE_R` law, coarse cell-grid raster (1/8 bounded and periodic, 1/16 endless), precalc/FFT snapshot `|a|`, four-level log-scaled far-gravity border in `magnitude` and `potential`; true φ deferred in `deferred/potential-phi-view.md` → `../0.8.34-plan-magnitude-view-and-far-border.md` (feature implemented; 0.8.34 user fixes: flicker-free fit, log parameter replaces the zone-radius setting, 4 border levels) |
| 26 | `skin.md` | HUD-only solid-fill, brushed-steel and glass materials; generated swatches decorate panels, not the live scene canvas → `../archive/0.8.20-plan-textured-skin.md` (fixed mapping and local Textured HUD switch implemented; cursor-linked lighting and multi-image blending remain deferred) |

What is *not* here:

- `../0.2.0-draft-economy-compare.md` — a measured comparison with
  `galaxy-flythrough@31c6d5a`, decisions signed off. Kept at the root because
  the economy plan cites it as a reference, not as a wish list.
- one line of `archive/draft.txt` (L232) that was an instruction rather than a
  note — *"make plans 0.5.x and start to implement"*. The plans below are what it
  asked for; it is not carried as text.

## where every original heading went

Search this table for a heading as it was written.

### `archive/draft.txt`

| line | original heading | now |
|---|---|---|
| 1 | *(no heading: the first experiment, the deterministic mode, the photo popup)* | `flight-lab-and-modes.md` §1.1, §1.2 · `sound-and-photos.md` §7.3 |
| 77 | `### game mode: max trajectory length` | `flight-lab-and-modes.md` §1.2 |
| 83 | `### game mode: money per visit` | `flight-lab-and-modes.md` §1.2 |
| 89 | `## bot competitor` | `rivals-sport-competitions.md` §5.4 |
| 93 | `## auto helper tools` | `hud-input-and-help.md` §6.3 |
| 105 | `## url parameters to run specific game mode to fast start visual test` | `flight-lab-and-modes.md` §1.3 |
| 109 | `## default game mode career. save last used mode` | `flight-lab-and-modes.md` §1.3 |
| 111 | `## possible change number of players, planets` | `flight-lab-and-modes.md` §1.3 |
| 123 | `## balance plan` | `flight-lab-and-modes.md` §1.4 |
| 132 | `## random gravity of planets -1...+5` | `flight-lab-and-modes.md` §1.4 |
| 137 | `## HTML GUI` | `hud-input-and-help.md` §6.1, §6.2 |
| 157 | `## science research` | `science-and-ship.md` §4.2 |
| 164 | `## sound` | `sound-and-photos.md` §7.1 |
| 183 | `## balance and GUI` | `career-economy.md` §2.6, §2.7 |
| 195 | `### balance_lab.html` | `bots-and-tools.md` §8.2 |
| 211 | `### price` | `science-and-ship.md` §4.3 |
| 215 | `## ui` | `hud-input-and-help.md` §6.6 |
| 222 | `### gravity potential view map` | `hud-input-and-help.md` §6.6 |
| 234 | `## fuel` | `career-economy.md` §2.8 |
| 241 | `## Special planets` | `career-economy.md` §2.4 · `flight-lab-and-modes.md` §1.3 (`players count change…`) |
| 254 | `## Corruption (numbers are subject to balance)` | `politics-quests.md` §3.1 |
| 277 | `## bribe` | `politics-quests.md` §3.2 |
| 284 | `## helpers` | `politics-quests.md` §3.5 |
| 290 | `## map statistics plots` | `rivals-sport-competitions.md` §5.3 → `../archive/0.6.10-plan-map-statistics.md` |
| 299 | `## implement bot character that prefer` | `rivals-sport-competitions.md` §5.1 |
| 305 | `## implement competitions:` | `rivals-sport-competitions.md` §5.2 |
| 311 | `### competitions` | `rivals-sport-competitions.md` §5.2 |
| 319 | `#### competition variations:` | `rivals-sport-competitions.md` §5.2 |
| 323 | `#### think about new competitions or variations if found really interesting` | `rivals-sport-competitions.md` §5.2 |
| 326 | `## impulse engine fly and flight HUD panel` | `hud-input-and-help.md` §6.5 |
| 338 | `## auto pause and pause in game modes that allow pause. useful to avoid players waste game time` | `hud-input-and-help.md` §6.5 · `career-economy.md` §2.8 (`while landed show refuel button…`) |
| 349 | `## refactoring time` | `career-economy.md` §2.9 |
| 355 | `## career map generator improve` | `flight-lab-and-modes.md` §1.4 |
| 359 | `### flight HUD panel.` | `hud-input-and-help.md` §6.4 |
| 372 | `## observation device` | `politics-quests.md` §3.4 |
| 379 | `## bribe button` | `politics-quests.md` §3.3 |
| 383 | `## EMC catapult` | `career-economy.md` §2.10 |
| 386 | `##` *(empty)* | `career-economy.md` §2.11 |
| 389 | `## add quest` | `career-economy.md` §2.4 |
| 393 | `## deferred` | `flight-lab-and-modes.md` §1.5 |

### `0.4-draft-career.md`

| line | original heading | now |
|---|---|---|
| 1 | `## plan career mode :` | `career-economy.md` §2.1 · `bots-and-tools.md` §8.1 (`update bot to be compete.`) · `science-and-ship.md` §4.6 (`tech tree:`) |
| 30 | `### economy` | `career-economy.md` §2.2 |
| 46 | `## EMC` | `career-economy.md` §2.3 |
| 51 | `### how science work:` | `science-and-ship.md` §4.1 |
| 62 | `### ballance` | `science-and-ship.md` §4.4 |
| 65 | `### cheat test modes:` | `science-and-ship.md` §4.5 |
| 68 | `### more images` | `sound-and-photos.md` §7.2 |

The two specs written from `0.4-draft-career.md` are
`../archive/0.4.0-plan-career-a.md` and `-b.md`.

## the open plans, split into `0.7.*` (prior to FFT) and `0.8.*` (FFT and later)

Plans continue `0.7.*` for all classic bounded-map work prior to Periodic
FFT, and use `0.8.*` starting at Periodic FFT. Plan numbers are not version
sequence (`AGENTS.md`): `0.7.3`, `0.7.44`, `0.7.47`–`0.7.49`, `0.7.51`–`0.7.52`,
the `0.7.45` automatic fleet, and `0.8.0`, `0.8.1`, `0.8.7`, `0.8.8`, `0.8.12`
shipped while `0.8.2`–`0.8.6` and `0.8.9`–`0.8.11` are still open, so the
bounded-map fleet specification and the remaining plans are written against the shipped `0.7.44` empty
worlds, the `0.7.47`–`0.7.49` composition / space & capital starts / gifts /
radar and the `0.7.51`–`0.7.52` view rework, not against the `0.7.43` world
they were first drafted on.

1. **Pre-FFT (`0.7.45`, archived) — automatic company fleet.** It builds on the shipped `0.7.44` empty worlds and the `0.7.47` seat search and composition rule; it does not change `MAX_PLAYERS` or the fair-start contract.
2. **FFT & gameplay completion (`0.8.2`, `0.8.3`, `0.8.9`, `0.8.10`) — Rival Characters, visual-only background trade (`0.8.9`, not a rules/calibration dependency), the classic precalculated field grid (`0.8.10`), and the single final bot/economy calibration pass.** The Periodic FFT torus (`0.8.0`), Max-Distance modes & `SPORT_MAXDIST` (`0.8.1`) and career space weather (`0.8.8`) are archived. `0.8.3` lands last in this group, after `0.8.2` and `0.8.10` have settled the rules it calibrates; it also carries the bot items those archived plans left open (hull research, OBS for bots, fleet reach, max-distance rival strategy).
3. **Final UX, readout & sound polish (`0.8.4`–`0.8.6`, after all rules settle) — Helper Dialog (`H` M3/M4), Accessibility Live Readout (`#srStatus`), and Sound Improvements (Voronoi neighbor-scale consonance across 13–192 bodies/FFT, aim-channel cues).** `0.8.4` M0–M2 (`launchReasons`, `comms_copy.js`, `gui_comms.js`) are already live; only M3/M4 remain.
4. **Engine (`0.8.11`, no rule changes) — the GPU engine: WebGL build of the precalculated field and FFT snapshots plus field/potential/weather view rasters, CPU always the complete game and the test contract.**
5. **Exploration (`0.8.21`, gameplay features) — Explorer career as a preset composing reusable world, auction, fog-of-war, atmosphere, star and observation systems; it reuses the shipped periodic FFT scale, colonization and career rules.**

| plan | group | draft sections it answers |
|---|---|---|
| `../archive/0.7.45-plan-buy-ships.md` | `0.7` pre-FFT · archived | `career-economy-buy-ships.md` (manual takeover remains open) |
| `../archive/0.8.0-plan-periodic-fft.md` (done) | `0.8` FFT+ | `map.md` §gravity (`&fft=1`, `PLANETS = 192`, 256²/512×256 Plummer FFT) |
| `../archive/0.8.1-plan-max-distance-mode.md` (done) | `0.8` FFT+ | `flight-lab-and-modes.md` §1.2 (`max distance from start`); `rivals-sport-competitions.md` §5.2 (`SPORT_MAXDIST`) |
| `../0.8.2-plan-rival-characters.md` | `0.8` FFT+ | `rivals-sport-competitions.md` §5.1, `bots-and-tools.md` §8.1, `politics-quests.md` §3.1 (`the bot’s personality`) |
| `../0.8.3-plan-bot-balancing.md` | `0.8` FFT+ | `flight-lab-and-modes.md` §1.4 (`hard bots…`), `bots-and-tools.md` §8.1 |
| `../0.8.4-plan-helper-dialog.md` | `0.8` after all | `helper-dialog-draft.md` / `helper-dialog/` (remaining M3 topic browser/art/delta & M4 non-career/rival-intent) |
| `../0.8.5-plan-accessibility-readout.md` | `0.8` after all | `sound-and-photos.md` §7.1 (`#srStatus` & HUD landmarks) |
| `../0.8.6-plan-improve-sound.md` | `0.8` after all | `sound-and-photos.md` §7.1 (Voronoi neighbor-scale consonance, toroidal/192-body adjacency, aim/arrival/block cues) |
| `../archive/0.8.8-plan-space-weather.md` (done) | `0.8` | `map.md` §add space weather, `prototype/space-weather.md`, `observation-device-OBS-1.md` (debris wear, jammers, interference, OBS strength & advanced OBS; port ρ deferred) |
| `../archive/0.7.3-plan-hull-strength.md` (done) | `0.7` | `wear-ship-maintenance-cost.md` §hull strength, `observation-device-OBS-1.md` (fragile OBS) |
| `../archive/0.8.12-plan-settings-presets.md` (done) | `0.8` | `settings-storage-url.md`, `GUI.md` (settings presets, storage vs URL) |
| `../0.8.9-plan-trade-trajectories.md` | `0.8` FFT+ | `gravity-precalculate-trade-trajectories.md` §trade trajectories (off/port–port line; planned visual-only port–planet~planet–port bent-line and flock modes) |
| `../archive/0.8.10-plan-precalculated-field.md` (done) | `0.8` FFT+ | `gravity-precalculate-trade-trajectories.md` §precalculate gravity (classic direct-sum force grid, bilinear sampling, default off) |
| `../archive/0.8.11-plan-gpu-engine.md` (done) | `0.8` engine | `gravity-precalculate-trade-trajectories.md` §GPU engine (WebGL2 snapshot build + FFT, field/potential/magnitude/weather rasters, CPU-only physics tests, default off) |
| `../0.8.34-plan-magnitude-view-and-far-border.md` | `0.8` engine/UX | `GUI.md` §canvas gravity view modes & §far out of map bodies, `hud-input-and-help.md` §6.6, `gravity-precalculate-trade-trajectories.md` (new `magnitude` backdrop from true `|a|` on a coarse cell grid, view popover, far-gravity border; φ deferred) |
| `../0.8.19-plan-start-splash.md` | `0.8` after 0.8.10 browser stage | `start-splash.md` (responsive start: storyline splash over the live page while seats and precalc grids prepare in budgeted slices; story text slots empty until written) |
| `../archive/0.8.21-plan-explorer-career.md` (done) | `0.8` exploration features | `adv-explorer-career.md`, `observation-device-OBS-dt-1-careerAdv.md`, `observation-satellite.md` (`careerAdv` mode + composable career systems; auction on by default; current FFT scale) |
| `../archive/0.7.44-plan-founding-colony.md` (done) | — | `found-colony-land.md`, `career-economy.md` §2.5 (empty heavy worlds `13 → 16`, single-use colonization kit, founding turns an empty world into a settled colony) |
| `../archive/0.7.46-plan-fair-start-fallback.md` (superseded) | — | `flight-lab-and-modes.md` §1.4 — **superseded by `../archive/0.7.47-plan-fair-start-modes.md`**; options 2 (repair the map), 4 (`MONEY.initSec`) and 5 (cheaper exact check) stay open, see below |
| `../archive/0.7.47-plan-fair-start-modes.md` (done) | — | `map-fair-start-modes.md` (composition rule, exit margin, background search, space & capital starts) |
| `../archive/0.7.48-plan-start-gifts.md` (done) | — | `game-options.md` (start-gift budget: three sliders, per-company random draw + rest cash) |
| `../archive/0.7.49-plan-radar.md` (done) | — | `radar.md` (radar HQ facility: global ship-trajectory reveal, bot avoidance) |
| `../archive/0.7.42-plan-balance-knobs.md` (done) | — | `career-economy.md` §2.9 / `time-scale-units.md` (`pads ×`, `rot ×`, `pay ×` alongside shipped `wear ×`) |
| `../archive/0.7.41-plan-sport-competitions.md` (done) | — | `rivals-sport-competitions.md` §5.2 (`galaxy.sport` countdown, pool, barrel hold) |
| `../archive/0.7.40-plan-two-leg-quests.md` (done) | — | `politics-quests.md` §3.5 (`careerLegPlan`, `plan quest`) |
| `../archive/0.7.39-plan-harvest-ticks.md` (done) | — | `career-economy.md` §2.11 (stay-pay forecast & book parity) |
| `../archive/0.7.38-plan-lite-profile.md` (done) | — | `lite-version.md` (saved-map boot, still non-gameplay background, mute sound & photos) |
| `../archive/0.7.35-plan-playable-fields.md` (done) | — | playable `map_fields.js` designed gravity fields from `map-generator-helper.htm` |
| `../archive/0.7.16-plan-bribe-rot.md` (done) | — | `politics-quests.md` §3.1–3.2 (bribe rot & quiet restoration) |
| `../archive/0.7.2-plan-ship-wear.md` (done) | — | `career-economy.md` §ship maintenance cost; `map.md` §add space weather (the wear hook) |
| `../archive/0.5.23-plan-medic-capital.md` (done) | — | `politics-quests.md` §3.1 (the medical mission), `career-economy.md` §2.4 (Capital accept refund) |

The landed visit-growth half-rate (`politics-quests.md` §3.2) and the
2-minute warning / 10-minute company liquidation (`other.md`) are implemented.

Open in the drafts and still without a plan of their own, and why:

- **player-set pad tax** (`career-economy.md` §2.2) — deferred by the draft itself,
  and it needs `0.6.2`'s derived fee as the number it would slide.
- **the science hull as cells, not a convex hull** (`science-and-ship.md` §4.1),
  the **per-axis merit re-derivation** (§4.2) and the **three ship tiers against
  five pad tiers** (§4.6) — balance work with one home (`balance_lab.html`), not
  features; plan them together now that `0.6.2` has shipped.
- **competition game modes and variations** (`rivals-sport-competitions.md` §5.2) —
  deliberately out of `0.7.41`; each is the career rule with the board replaced.
  The max-distance pair is `0.8.1`; “max visits”, “land on an antigravity
  planet”, the Capital-only start and the other variations still have no plan.
- **keyboard aim** — deferred until a human draft defines it; no control
  scheme is specified in `0.8.5`.
- **HQ-only refit** outside a casual mode (`flight-lab-and-modes.md` §1.5) —
  deferred by the note itself (Voronoi scale & aim-channel tuning now have
  `0.8.6-plan-improve-sound.md`).
- **the evacuation trip** (`career-economy.md` §evacuation) — shipped
  (`../archive/0.7.5-worklog.md`): a visible career-ship ride on
  the world clock whose wait falls linearly from `12 s` at the full `6.00` to
  `240 s` free.
- **Explorer career** (`adv-explorer-career.md`) — built by `../archive/0.8.21-plan-explorer-career.md` as a preset composed from reusable universe, auction, fog, atmosphere, star and observation systems. The approved defaults are auction-on and the existing FFT map scale; the satellite payout was measured negligible (`../experiments/logs/0.8.21-explorer-balance.txt`) and stays 0.
- **fuel collector** (`fuel-collector.md`) — gas-atmosphere fuel collection,
  20–30 cr, 20 % FT-1 fill per fly-through. Covered as an independent equipment
  capability by `../archive/0.8.21-plan-explorer-career.md` §5 (`FC-1`, 24 cr, 10 t);
  measured in `../experiments/logs/0.8.21-explorer-balance.txt` as range gear
  (a crossing scoops ≈ 20 % of an FT-1, under 1 cr of fuel). Atmosphere rendering stays within that plan.
- **battery on ship** (`new/battery-on-ship.md`) — ship BAT-1 at 10× less
  capacity, solar variant, energy-transfer slider. Deferred by the draft
  itself (bot choice at launch). The draft suggests a fuel-cell alternative; no plan until that is decided.
- **`0.7.46` options 2, 4, 5** (`../archive/0.7.46-plan-fair-start-fallback.md`) —
  repair the map (add a good planet for the weakest seat), `MONEY.initSec`
  40 → 120–200, and a cheaper exact check. `0.7.47` shipped options 1 and 3
  (say so + symmetric start) and the tiered ladder rescues the `20/6` cell;
  whether 2/4/5 are still wanted is undecided.
- small checks, each one question in its section: the tourist / emissary line in
  the help drawer and the money rule's rate on a small universe
  (`flight-lab-and-modes.md` §1.1, §1.2), the player cap in the help text and 12
  against 13 planets (§1.3, §1.4), the economy block of the balance lab and the
  seven unreferenced `debug_*.js` (`bots-and-tools.md` §8.2, §8.3), the missing
  pictures and the lander wording of the captions (`sound-and-photos.md` §7.2,
  §7.4).

## review folders

Some subjects are first a **review**: several proposals answering one human note,
then a merge, then a plan. The human's note stays untouched and carries the `→`
status line; the folder holds the proposals as written.

| folder | note | merged concept |
|---|---|---|
| `helper-dialog/` | `helper-dialog-draft.md` — the captain's-base assistant H | `concept-helper-dialog-merged.md` (over `concept-helper-dialog-by-arena.md`, `suggestion-by-ERNIE55f.md`, `concept-helper-dialog-by-GLM53f-en.md`) |

## deferred background trade research

`deferred/background-trade-trajectories/README.md` indexes the physical arc solver,
integrated code snapshots, tests, screenshots, findings, old plan and worklog.
It is not loaded by the page or the active test tiers. Physical evacuation-tow
routing remains deferred there; `../0.8.9-plan-trade-trajectories.md` is presentation only.
