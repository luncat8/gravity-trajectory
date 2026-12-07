# lexicon — project glossary

Fast lookup of project terms without reading all the code and drafts. One line
per term: **canonical term (aliases)** — definition · values/unit · defining
`file` `IDENTIFIER` · status · dedicated docs. Identifiers in `backticks` are
exact grep targets; `*` marks a cited family.

Use the canonical term in new code, GUI and docs; aliases remain search targets.
Acronyms are expanded in their entries. Values describe current code unless the
status says otherwise.

Status: `code` (defined in code) · `draft` (defined only in a design document) ·
`mentioned` (used without a definition) · `conflict` (see [problem terms](#problem-terms)).

[world map & flight](#world-map--flight) · [planets & gravity](#planets--gravity) · [clocks & time](#clocks--time-units) ·
[money & economy](#money--economy) · [pads & gear](#pads--gear) · [ship & wear](#ship--wear) · [science](#science) ·
[politics & special planets](#politics--special-planets) · [tasks & sport](#tasks--sport) · [companies, bots & helpers](#companies-bots--helpers) ·
[maps, links & settings](#maps-links--settings) · [views, weather & sound](#views-weather--sound) ·
[draft-only ideas](#draft-only-ideas) · [problem terms](#problem-terms)

## world map & flight

- **seed** — the world-generation key; the same seed and settings recreate the world · `?seed=` · `planet_gravity.js` `gravity`, `orbit_world.js` `create` · `code`
- **universe** — planet count of the world · defaults 26 (16 in career), 104/64 with periodic FFT, cap 192 · `orbit_world.js` `DEFAULT_PLANETS`, `CLASSIC_CAREER_PLANETS`, `PERIODIC_DEFAULT_PLANETS`, `PERIODIC_CAREER_PLANETS`, `PLANETS` · `code`
- **play area (planet field)** — the 1600×1000 px planet field plus the margin a flight may cross, ending at the 2400×1500 px boundary · `orbit_world.js` `WORLD_W`, `WORLD_H`, `AREA_SCALE` 1.5 · `code`
- **gravity scale (g field)** — system-wide gravity multiplier · ×0…×9, default ×1 · `&gs=` · `gravity_game.js` `EXPERIMENT.gravityMin/gravityMax`, `gravity_sim.js` `setScales` · `code`
- **force scale (catapult ×)** — rail-force multiplier that changes every tier's speed cap and the drag range · ×0.25…×3, default ×1 · `&fs=` · `gravity_game.js` `EXPERIMENT.forceMin/forceMax` · `code`
- **trajectory horizon** — how far ahead a trace is computed · aim slider 5…60 s (default 60), rule caps 120/240/1800 s · `gui_settings.js` `horizon`, `gravity_game.js` `RULES` · `code`
- **DT (delta time)** — one physics step · 1/120 game second · `gravity_sim.js` `DT` · `code`
- **aim snap** — the launch grid · angle 2⁻²⁰ turn, speed 2⁻¹⁰ px/s · `gravity_game.js` `ANGLE_STEPS` 2²⁰, `SPEED_STEPS` 2¹⁰ · `code`
- **launch speed** — the ship's speed when an EMC fires · 30…320 px/s; drag grip 240 px · `gravity_sim.js` `SPEED_MIN`, `SPEED_MAX`, `GRIP_MAX` · `code`
- **port** — a moving station on a planet orbit ellipse; with `src=ports` it is also a gravity source · `gravity_game.js` `SRC_PLANETS`/`SRC_PORTS`, `orbit_sim.js` · `code`
- **system visit** — entering a planet's port-orbit ellipse marks that system visited; visit rings persist across hops · `gravity_sim.js` `markSystemsAt`, `addVisits` · `code`
- **lab** — free-play mode with an editable gravity field and no scoring clock · per-body gravity −2…+5 · `gui_tables.js` `PLAY_LAB`, `gui_view.js` `setBodyStrength`, `index.html` `gravity` · `code`
- **tour** — visit every system before the flight cap · 120 s per shot · `gravity_game.js` `RULES.tour`, `CAP_SECONDS` · `code`
- **route** — deterministic longest-trajectory planner; the ship does not launch · 1800 s cap · `gravity_game.js` `RULES.route`, `ROUTE_SECONDS` · `code`
- **money** — purse-scored mode with a fixed shot budget · 10 shots, 120 s per shot · `gravity_game.js` `RULES.money`, `MONEY_SHOTS` · `code`
- **career** — shared catapult-network mode with companies, ships, science, tasks and a continuous game clock · `gravity_game.js` `RULES.career` · `code`
- **maxdist-emc** — one-shot distance trial that must return to the start planet without impulse help · 4800×1000 px strip, 78 planets, 240 s · `gravity_game.js` `RULES['maxdist-emc']`, `MAXDIST_W/H/PLANETS/SECONDS` · `code`
- **maxdist-imp** — one-shot distance trial with one impulse burn; landing anywhere counts · 4800×1000 px strip, 78 planets, 240 s · `gravity_game.js` `RULES['maxdist-imp']`, `MAXDIST_W/H/PLANETS/SECONDS` · `code`
- **periodic FFT (Fast Fourier Transform)** — borderless 3200×2000 px torus with static gravity solved on a 512×256 radix-2 FFT grid · default roster ×4 (26→104, career 16→64), well strength ×0.50, cap 192; unavailable in `route` · `&fft=1` · `gravity_fft.js` `PERIODIC_STRENGTH`, `gui_settings.js` `periodic` · `code`
- **precalc field** — classic direct-sum force-grid snapshots used to accelerate gravity · default off; readiness gates the clock · `&pg=1` · `gravity_grid.js`, `gravity_sim.js` `GravitySim.preparePrecalc`/`GravitySim.setPrecalc` · `code` · `0.8.10-plan-precalculated-field.md`

## planets & gravity

- **gravity (g)** — a planet's seeded pull; negative values repel · −1…+5 in 0.05 steps, middle-band bias, heavy tail stretched from 3.5 to +5; empty worlds draw +1.5…+5; lab-editable −2…5 · `planet_gravity.js` `MIN`, `MAX`, `STEPS`, `BODY_MAX`, `BIAS_*`, `EMPTY_MIN` · `code`
- **light planet** — a settled, non-special planet from which EMC-1 + BAT-1 can reach another world at no more than 75 % of its speed cap · `game_opening.js` `exitSpeedHasMargin`, `openingStarterCanExit` · `code`
- **heavy class (heavy planet)** — a settled, non-special planet from which EMC-1 + BAT-1 cannot reach another world at all · `game_seat_rank.js` `compositionCounts.heavies` · `code`
- **heavyEmc2 / heavyEmc3** — heavy subclasses where EMC-2 or EMC-3 with its matching battery can reach another world with margin · `game_seat_rank.js` `heavyEmc2`, `heavyEmc3`, `compositionExitSpeed` · `code`
- **heavy-marked planet** — `market.heavy` flag for an empty world's +1.5…+5 gravity draw, retained after founding; not the flight class · `game_market.js` `deriveEmptyWorlds`, `careerGravity` · `code`
- **fair start (opening)** — joint planning of company HQs and first flights · for a planet start, the weakest seat earns ≥ 0.55 of the best's first-flight pay and each company gets an unclaimed starter-exitable landing; composition probes exits at 75 % and 100 % power · `game_opening.js` `OPENING_FAIR_RATIO`, `OPENING_EXIT_FRACTIONS` · `conflict` · `drafts/map-fair-start-modes.md`
- **HQ (headquarters)** — the company's home planet · `HQ_GRAVITY_MAX` 1 is a fallback candidate filter, not a pinned gravity value · `game_opening.js` `HQ_GRAVITY_MAX`, `pickFairHq` · `code`
- **empty world (uninhabited)** — a planet with no payout or rail until founded · ≈20 % of a run, 3 of 16 in standard career; never the Capital or A.R.F.; gravity +1.5…+5 · `game_market.js` `deriveEmptyWorlds`, `planet_gravity.js` `EMPTY_MIN` · `code` · `drafts/colonization-found-land.md`
- **jammer** — a planet device that adds to natural interference and cuts OBS reach · rolled above rot 50 with 10 % chance per 60 s epoch · `game_politics.js` `JAMMER_LINE`, `JAMMER_CHANCE`, `game_market.js` `jammerAt` · `code`

## clocks & time units

- **game second** — the time unit for flights, boards, barrels, arrests, pads and politics · conversions `gameSeconds`/`padSeconds`/`padMinutes`/`tradeMinutes`/`stepsForGameSeconds`/`wallSeconds` · `gravity_sim.js` · `code`
- **pace (play ×N)** — playback speed in game seconds per real second · ×0.25…×32; career opens at ×4 · `gui_tables.js` `PLAY_SPEEDS` · `code`
- **game clock (world clock)** — the career's shared clock; it pauses for player holds and, by default, at each landing · `gui_game.js` `stepCareerGame`, `game_flight.js` `careerAdvance` · `code`
- **orbit rate** — trade minutes per game second; it moves the trade sky and moving ports · 0.125…12, default 0.125; `?rate=` in career/shared links, `?speed=` otherwise · `gravity_game.js` `RATE_MIN`/`RATE_MAX`, `gravity_sim.js` `tradeMinutes`, `gui_settings.js` `tradeSpeed` · `code`
- **pad second** — the solar/recharge clock · 30 pad seconds per game second · `gravity_sim.js` `SUN_SEC_PER_GAME_SEC` · `code`
- **wait** — fast-forward control · 60 game seconds = 1800 pad seconds, eased over a nominal 2 real seconds · `gravity_sim.js` `WAIT_SEC`, `WAIT_PAD_SEC`, `gui_tables.js` `CAREER_WAIT_MS` · `code`
- **colony year** — the colony economy's growth unit · 0.25 colony years per integration step · `orbit_econ.js` `BASE_DT` · `code`

## money & economy

- **cr** — the money unit of purses, prices and rewards; the abbreviation is not expanded · `round2` is the cent-rounding helper; `price` applies the communism cheat · `gravity_game.js` `round2`, `price` · `code`
- **purse** — company cash · base 6.00 cr in career, 3.00 cr in tour/route/money/maxdist; presets 2/3/6 cr · `gravity_game.js` `MONEY.purse0`, `PURSE_PRESETS`, `orbit_tech.js` `starterGrant` · `code`
- **visit profit (harvest, fly-visit payout)** — value accrued by an unvisited system and collected on its first reported encounter · starts ≈0.36 cr after 40 s, initial growth 0.009375 cr/s toward a 4.00 cr asymptote · `gravity_game.js` `MONEY`, `game_market.js` `planetProfit`, `stepHarvest` · `code`
- **stay-pay** — optional collection of visit profit that regrows while the ship remains inside a system · `&ht=1` · `game_market.js` `harvestStay`, `setHarvestMode` · `code`
- **launch fee** — the career cost of firing: own battery charge, guest usage tax or commercial fee; tour/money/maxdist use a flat fee · career varies; other scored launches 1.00 cr · `gravity_game.js` `MONEY.cost`, `game_network.js` `launchFee` · `code`
- **commercial EMC** — the neutral fallback launcher on settled planets; it never claims the planet · 1.22 cr + 1.01 cr per shot kWh, minimum ≈1.33 cr · `game_network.js` `COMMERCIAL_BASE`, `COMMERCIAL_KWH`, `commercialMinFee` · `conflict`
- **usage tax** — a guest's payment to a rival pad owner · 1.00 cr × shot kWh × rail tier · `gravity_game.js` `CAREER.taxPerKwh`, `game_network.js` `launchFee` · `code`
- **exit cost** — cheapest available way off a landed planet, including building a rail or evacuating · `game_network.js` `exitCostAt` · `code`
- **evacuation (evacuate, tow)** — paid transport to the HQ, or the Capital when no HQ exists · fare up to 6.00 cr; 9.6 s at full fare to 192 s free · `gravity_game.js` `CAREER.evacFee`/`evacFullSeconds`/`evacFreeSeconds`, `game_ship.js` `evacTarget` · `code`
- **fuel** — tank propellant for impulse burns · 20 kg per kWh of own unreserved pad charge, or 10 kg purchase steps at 0.08 cr/kg · `game_ship.js` `FUEL_KG_PER_KWH`, `FUEL_PRICE`, `gravity_game.js` `FUEL_BUY_STEP` · `code`
- **balance knobs** — experimental multipliers carried on links · gravity `gs`, force `fs`, space wear `ws`, pads `ps`, rot `rs`, pay `ys` · `gravity_game.js` `EXPERIMENT`, `gui_settings.js` · `code` · `archive/0.7.42-plan-balance-knobs.md`

## pads & gear

- **EMC (electromagnetic catapult; rail, catapult)** — the canonical name for the launch rail; building one claims its planet · EMC-1…EMC-5; `maxForce` 15/90/135/165/180 kN, `efficiency` 0.62…0.88, build 3.04…22.19 cr · `orbit_tech.js` `CATAPULTS`, `KIND_CATAPULT` · `code` · `drafts/career-economy.md` §2.3
- **EMC unlocking** — stock EMC-1/2 start known; EMC-3+ require research, and a prototype at or above a rung unlocks that stock tier · `communism` unlocks all · `game_build.js` `gearKnown`, `career.knownGear` · `code`
- **pad (planet pad)** — a planet's EMC, solar panel and battery; the battery holds charge, and the radar is a separate HQ facility · `game_network.js` `padAt`, `padOwner` · `code`
- **commercial pad** — the neutral EMC-1 + SP-1 + BAT-1 fallback pad · `gravity_game.js` `COMMERCIAL_PAD`, `OWNER_COMMERCIAL` · `code`
- **claim** — ownership of a whole planet gained by building an EMC; the commercial choice never claims · `game_network.js` `claimOwner` · `code`
- **panel (SP, solar panel)** — solar charger SP-1…SP-4 · power 1.0/3.8/8.0/14.0 kW, build 0.40…11.74 cr · `orbit_tech.js` `PANELS`, `solarCharge` · `code`
- **battery (BAT, pad battery)** — pad energy storage BAT-1…BAT-5 · capacity 1.5…16 kWh, leak 0.001…0.0003 per pad minute, build 0.23…9.38 cr · `orbit_tech.js` `BATTERIES`, `batteryLeak` · `code`
- **turret (barrel)** — the pad's rotating aim queue; a queued launch waits for the barrel to line up · one turn every 2…5 game seconds · `gravity_game.js` `CAREER.turretMinSec`/`turretSpanSec`, `game_network.js` `turretPeriod` · `code`
- **pad cap** — fastest shot speed the pad's available charge and rail can fire for the current ship load · px/s · `orbit_tech.js` `speedLimit`, `game_network.js` `padLift` · `code`
- **rail line** — the shared pad-state readout and single launch-block reason used by the page and bot log · `game_network.js` `railText`, `railBlock` · `code`
- **tech tables** — the GUI lookup copy of the game's gear tables · `gui_tables.js` `TECH_TABLES`; authoritative records are in `orbit_tech.js` `TABLES` · `code`
- **helper gear** — HELP-0/1/2 records with no reader in the game, GUI or bots · candidates 0/28/144, horizon 0/60/240 s · `orbit_tech.js` `HELPERS`, `KIND_HELPER` · `code`

## ship & wear

- **condition** — ship health, with 100 % new and 0 % worn out · at 0 % the ship cannot report, launch or burn; evacuation still works · `game_ship.js` `setShipCondition`, `careerShipUsable` · `code`
- **wear** — condition loss from flight and service events · base at 100 strength: 1 %/game s in space, 10 %/landing, 10 % at 2.0 m/s² rail acceleration up to 50 %, 10 %/200 px/s impulse Δv; actual loss scales inversely with hull strength, bought ships ×2 · `game_ship.js` `WEAR_*`, `wearFactor` · `conflict`
- **space wear scale (`ws`)** — multiplier on space ageing only · ×0…×3; launch, landing and impulse wear are unchanged · `&ws=` · `gui_settings.js` `spaceWearScale` · `code`
- **repair** — full service while landed · 2.00 cr per whole condition, so 0.56 cr from 72 %; an unaffordable worn-out ship ends the company · `game_ship.js` `WEAR_REPAIR_COST`, `repairCost`, `repairCareer` · `code`
- **ship parts** — refittable HOLD (cargo hold), IMP (impulse engine) and FT (fuel tank) ladders · HOLD-0/8/24 at 0/8/24 t; IMP-1…3 thrust 12/24/40 kN and `isp` 260/290/330 s; FT-0…3 capacity 0/40/90/160 kg · `orbit_tech.js` `HOLDS`, `ENGINES`, `TANKS`, `refitMass` · `code`
- **impulse burn** — paused-flight Δv burn limited by tank fuel and thrust · rocket-equation Δv in px/s; fuel priced at 0.08 cr/kg · `orbit_tech.js` `impulseDeltaV`, `impulseFuel`, `burnLimit`, `game_flight.js` `careerBurn` · `code`
- **fragile** — light-planet freight that breaks on a fast loaded launch · g ≤ 0.75, load ≤ 8 t, 25 % of eligible offers, pay ×1.4, safe speed ≤ ≈105.8 px/s · `game_contracts.js` `FRAGILE_*`, `gravity_game.js` `FRAGILE_SPEED` · `code`
- **deep freight** — heavy delivery from a deep origin well · load ≥ 16 t and g ≥ 2.2; adds 60 % after the ordinary delivery cap · `game_contracts.js` `DEEP_G`, `DEEP_TONS`, `DEEP_BONUS` · `code`
- **OBS (observation device)** — ship part that enables reports, visit payout and rot cooling · OBS-0/1/2 strength 0/1/2, build 0/0.05/18.00 cr; researched strength up to 2.5; reach is port orbits × strength, cut by interference ×(1 − 0.9·I) · `orbit_tech.js` `OBS`, `obsReach`, `orbit_science.js` `CURVE.obs`, `game_market.js` `REPORT_CUT` · `conflict` · `drafts/observation-device-OBS-1.md`
- **colonization kit** — single-use cargo that founds a colony on an empty world · 12 t, 28 cr, requires HOLD-24; founding opens a port and commercial rail without changing gravity · `orbit_tech.js` `COLONY_KIT` · `code` · `drafts/colonization-found-land.md`
- **fleet (bought ship)** — autonomous company vessel sharing purse, pads, gear and science · `buy ship · 30 cr`; wears ×2 and cannot take contracts, build, research, found or race · `game_career.js` `FLEET_COST`, `game_ship.js` `WEAR_FLEET` · `code`

## science

- **knowledge hull (hull, knowledge volume)** — convex volume of discovered spec vectors · inside pays the base fee; outside adds distance and frontier work · `orbit_science.js` `createHull`, `previewHull`, `acceptHull` · `code`
- **RU (research unit)** — normalized unit for science distance and work · `orbit_science.js` `normalizedParams`, `frontierWork` · `code`
- **frontier** — per-axis researched min/max with directional `below`/`above` difficulty beyond it · `orbit_science.js` `frontierWork`, `FRONTIER` · `code`
- **spec merit** — absolute-difficulty multiplier over the science fee · par ×1.00, ×1.25 per capability doubling, ÷1.5 per waste doubling, clamped ×0.35…×2.50 · `orbit_science.js` `MERIT`, `MERIT_MIN`, `MERIT_MAX` · `code`
- **prototype (R#)** — accepted research point represented by a buildable/refittable record · listed as R1, R2 … per family; reaching a stock rung also unlocks that tier · `orbit_tech.js` `engineRecord`, `catapultRecord`, `tankRecord`, `batteryRecord` · `code`
- **build cost** — shop price of a spec in cr · ordinary specs cost `BUILD_SHARE` 0.08 × research work; curve families use `CURVE.*.build` × fee · `orbit_science.js` `buildCostOf`, `BUILD_SHARE`, `CURVE` · `conflict`
- **balance lab** — standalone science-fee and gear-ladder repricing tool · `balance_lab.html` `buildBlock`, `ladderBlock` · `code` · `drafts/bots-and-tools.md` §8.2

## politics & special planets

- **rot (corruption)** — planet decay from 0…100 % · 5 % traditional floor; passive growth 0…0.1/s as uncollected visit profit passes 1.00…3.00; reporting fly-visit −0.2, landed report −0.02/s; colony growth ×(1 − C/100) · `orbit_econ.js` `CORRUPTION_*`, `game_politics.js` · `code`
- **entrenched corruption** — option that adds 10 % of each rot increase to the floor · `&pc=1`; finishing the medical rebellion resets it · `gui_settings.js` `permanentCorruption` · `code`
- **report** — a visit's stamp on the rot clock · it pays and cools rot; a bribe rewinds it, while go-quiet silences future reports · `game_ship.js` `ledger.reports`, `game_politics.js` `acceptBribe`, `goQuiet` · `code`
- **go quiet** — remove the OBS while landed on a rotten planet · requires rot > 75; the planet reports for no company until quelled, and the device returns to the owned shelf · `game_politics.js` `QUIET_MIN`, `goQuiet`, `quietRefusal` · `code`
- **bribe** — rulers pay for silence and restore the pre-visit rot clock · amount 2 × (collected + regrown) visit value in cr; adds 2 + 0.10 × bribe rot; may cause arrest · `orbit_econ.js` `BRIBE_VALUE_COEF`, `CORRUPTION_BRIBE_*`, `game_politics.js` `acceptBribe` · `code`
- **arrest** — seeded transport to the Capital after a political roll · chance 0 at rot ≤ 50 to 0.5 at 100; 120 s, no fee or reward, medical cargo dropped · `orbit_econ.js` `ARREST_SECONDS`, `game_politics.js` `arrestCareer` · `code`
- **rebellion** — high-rot seizure of every pad into one shared commercial rail · roll each 60 s epoch above rot 50; building is forbidden and payout ramps toward ×4 over 240 s · `orbit_econ.js` `REBEL_*`, `game_politics.js` `seizePlanet` · `code`
- **pacify (patients, medics)** — medical mission that ends a rebellion · 8 patients; half the free hold carries medics, patients pay 2.00 cr each home, the last patient caps rot at 40 · `gravity_game.js` `TASK_MEDIC`, `MEDIC_SLOT`, `game_contracts.js` `medicLoad`, `orbit_econ.js` `MEDIC_PATIENTS`, `MEDIC_REWARD_PER_PATIENT`, `PACIFY_CORRUPTION_MAX` · `code`
- **Capital** — the Empire's special world · entry −3.00 cr, free takeoff on its fixed EMC-3, no building, never rots/bribes/rebels; accepting any board offer there refunds 3.00 cr · `gravity_game.js` `CAPITAL_PAD`, `OWNER_CAPITAL`, `CAPITAL_VISIT_PAY`, `CAPITAL_REFUND` · `code` · `drafts/career-economy.md` §2.4
- **A.R.F.** — the special resort world; its acronym is not expanded · pays 0.00 cr, never rots/bribes/rebels, tourist deliveries weight ×2 · `gui_tables.js` `ARF_TAG`, `gravity_game.js` `TOURIST_WEIGHT` · `code`

## tasks & sport

- **task board** — a company's offer slots for the current planet · 4 delivery slots + 1 sport slot + 1 medic slot · `gravity_game.js` `CAREER.deliverySlots`, `BOARD_SIZE`, `game_contracts.js` · `code`
- **task** — an unaccepted board row · `gravity_game.js` `TASK_OFFERED`, `game_contracts.js` · `code`
- **contract** — an accepted offer and the haul it requires · delivery base 0.5 cr + 0.06 cr/t × (1 + scarcity) × (1 + min(distance, 900 px)/900), capped at 4.50 cr; deep bonus after cap; offer life 240 s · `gravity_game.js` `TASK_ACCEPTED`, `CAREER.delivery*`, `game_contracts.js` · `code`
- **landing leg (cash / credit)** — what a landing completes · cash enters the purse; credit only advances a contract · `gravity_game.js` `LEG_NONE`/`LEG_LOAD`/`LEG_DELIVER`/`LEG_MEDICS`/`LEG_PATIENTS`, `game_contracts.js` `careerLandingFacts` · `code`
- **quest (two-leg)** — pickup → dropoff plan evaluated through post-pickup mass, fragile ceiling, fees, wear and deadline · UI: `quest scan`, `plan quest` · `game_legs.js` `careerLegPlan` · `code`
- **sport (race, competition)** — shared timed event with a prize pool · 0.50 cr entry; length races (`SPORT_LENGTH`) or max-distance (`SPORT_MAXDIST`, 50 % share); `race` names only the length kind · `game_sport.js`, `gravity_game.js` `CAREER.competeSpan`, `game_contracts.js` `COMPETE_ENTRY` · `code`
- **tourist** — delivery drawn with a special Capital/A.R.F. endpoint · 35 % of delivery offers use the draw; each special endpoint weighs ×2 · `game_contracts.js` `TOURIST_CHANCE`, `gravity_game.js` `TOURIST_WEIGHT` · `code`

## companies, bots & helpers

- **company** — one purse, ship, pad network, science hull and task board · YOU plus up to 16 rivals · `gravity_bot.js` `MAX_RIVALS`, `game_career.js` · `code`
- **player row (YOU / R1 …)** — scoreboard row selecting whose career the panels follow · `bot_trace.js` `actorLabel`, `gui_hud_game.js` · `code`
- **bot level** — rival controller skill · `off`/`easy`/`normal`/`hard`; hard uses two rivals and one-ply lookahead · `&bot=` · `gravity_game.js` `BOTS`, `bot_setup.js` `LEVELS` · `code`
- **persona (rival character)** — builder / emissary / rocketeer / racer preferences over legal actions, plus the `uniform` benchmark · `&chars=` · `bot_career_persona.js` `CAREER_CHARACTERS` · `code` · `0.8.2-plan-rival-characters.md`
- **aim helper (auto-aim)** — sliced trajectory scans and two-leg planners · `quick scan` / `auto scan`, `scan here`, `tweak best`, `best profit`, `profit + EMC`, `quest scan`, `plan quest` · `gui_helper.js` `helperRun`, `helperStartPlanQuest` · `code`
- **radio assistant (radio-helper, H)** — the `☏ H` assistant card with launch blockers, tow offers and authored topic copy over frozen facts · `comms_copy.js` `HH_FACTS`, `H_SLOTS`, `comms_facts.js`, `gui_comms.js` · `code` · `0.8.4-plan-helper-dialog.md`, `drafts/helper-dialog/`
- **launch list (launch book, shots tab)** — per-company saved trajectories, deduped by start, landing and visited systems · 10 kept; data in `game_book.js`, tab in `gui_book.js` · `game_book.js` `BOOK_MAX`, `recordLaunch` · `code`
- **map statistics** — scoreboard plots of profit/time, property, science, distance/time, rot and standing value · 256-sample thinning blocks · `gravity_game.js` `STATS_SAMPLES`, `gui_hud_game.js` · `code`

## maps, links & settings

- **seat** — one company's planned start: HQ plus its fair first-flight opening · `game_seat_search.js` `prepareCareerStarts`, `game_seat_rank.js`, `game_seat_walk.js`, `game_seat_stats.js` · `code`
- **start mode** — career start flavour · `planet` / `space` / `capital` · `&start=` · `gravity_game.js` `START_MODES` · `code`
- **start gifts** — per-company random gift budget plus leftover cash · budgets 0…20 cr, 1…3 draws; engine kits, science products or radar; parts are owned, not fitted · `&ga=&gb=&gh=` · `game_science.js` `GIFT`, `GIFT_POOL` · `code` · `drafts/game-options.md`
- **radar** — HQ facility revealing every ship's predicted landing and arrival time · 6.00 cr or a start gift · `game_build.js` `RADAR_COST` · `code` · `drafts/radar.md`
- **saved map** — a record in `saved_maps.js` with kind `start`, `field` or `run`; `?map=` loads it and a start record bypasses the fair-start search · `saved_map.js` `startRecord`, `GravityMaps.arm`, `gui_maps.js` · `code`
- **saved run** — a `kind: 'run'` record capturing a career at rest · `saved_map.js` `runRecord`, `captureState` · `code`
- **designed field** — a `kind: 'field'` record with explicit planet gravity values, kept in `map_fields.js` · `saved_map.js` `applyField`, `planet_gravity.js` `arm` · `code`
- **link codec** — shareable URL parameters for world, mode, players, bots, cheats, scales, map and gift budgets · view settings stay local · `gui_settings.js` `buildShareUrl` · `code`
- **replay / save** — `#game=` shot replay, `GRAVITY_ACTIONS:` compact career replay, `gravity-career:` full save timeline · `gui_share.js`, `career_actions.js` `PREFIX`, `career_replay.js` `PREFIX` · `code`
- **preset** — built-in `mode + settings` combination · 18 presets; reset strips URL overrides and clears saved settings · `gui_settings.js` `PRESETS`, `PRESET_RESET` · `code`
- **lite** — performance profile with saved-map boot, still backdrop, muted sound and no postcards · never changes the run · `&lite=1` · `gui_lite.js` `applyLite` · `code` · `drafts/lite-version.md`
- **settings registry** — `localStorage` persistence for gameplay and viewer settings · a world URL overrides gameplay settings for that session only · `gui_settings.js` `SETTINGS_DEFS` · `code`
- **cheat** — `communism` makes everything free; `endgame` gives top-tier pads and purse 99 cr · cheat runs never complete · `&cheat=` · `gravity_game.js` `CHEATS`, `CAREER.endgamePurse` · `code`

## views, weather & sound

- **view backdrops** — `space`, `field` (pull direction → hue, |g| → lightness) and `potential` (signed φ = −Σμg/r; wells blue, repulsive hills green, heavy paint red from g 2) · `gravity_field.js`, `gui_tables.js` `VIEW_MODES` · `code`
- **weather views** — career-only display overlay · `off`, `wear` (live debris field), `interference` (natural field plus jammers); never feeds the simulation · `gui_weather.js`, `gui_tables.js` `WEATHER_VIEWS` · `code`
- **space weather** — umbrella term for debris wear and OBS interference · `orbit_weather.js` `createField`, `orbit_debris.js` `create`, `gui_weather.js` `WEATHER_EFFECTS` · `code` · `drafts/prototype/space-weather.md`
- **debris field (wear field)** — noisy rings that increase space wear in flight · ×(1 + 2·ρ), density capped at 2; source planets fill it, holds fade it, planets clear around them · `orbit_debris.js`, `game_debris.js` `debrisWearAt`, `game_ship.js` `WEAR_DEBRIS_GAIN`/`WEAR_DEBRIS_RHO_CAP` · `code`
- **interference** — weather factor cutting OBS reach · ×(1 − 0.9·I), floored by the landing disc; jammers add to the natural field · `orbit_weather.js` `INTERFERENCE`, `game_market.js` `interferenceAt`, `REPORT_CUT` · `code`
- **background trade** — decorative trade sky · `off` / `port–port line` / `bent` / `flock`; visual only, economy continues when hidden · `trade_visuals.js` `setMode`, `setPace` · `code` · `0.8.9-plan-trade-trajectories.md`
- **postcards** — photo popup on first system entry and landing, with CSS fallback art · `photo_deck.js` `showCareer` · `code`
- **sound generators** — selectable sound backends · `voronoi` (default), `trajectory`, `samples`, `fallback` · `gravity_sound.js` `ENGINES` · `code` · `drafts/sound-and-photos.md`

## draft-only ideas

Terms defined only in design documents; nothing below is implemented.

- **explorer career** — 32-planet career with FFT wrap, half-empty worlds, gas atmosphere, auction and hidden map · `drafts/new/adv-explorer-career.md` · `draft`
- **fuel collector** — gas-atmosphere fuel collection in flight · 20–30 cr, 20 % FT-1 fill per fly-through · `drafts/fuel-collector.md` · `draft`
- **ship battery** — ship battery at 10× less capacity than a pad battery, with solar and transfer variants · `drafts/new/battery-on-ship.md` · `draft`
- **OBS-0.5 satellite** — half-power observation satellite · `drafts/new/observation-satellite.md` · `draft`
- **keyboard aiming** — proposed coarse/normal/vernier keyboard steps and acoustic A/B memory; no adopted control scheme · `drafts/accessibility-sound.md` §LLM suggestions · `draft`
- **player-set pad tax** — owner-set per-pad usage rate with `now / next` display · `drafts/career-economy.md` §2.2 · `draft`
- **manual takeover** — hand-flying a bought fleet ship · `drafts/career-economy-buy-ships.md` · `draft`
- **science hull as cells** — replace the convex knowledge hull with cells · `drafts/science-and-ship.md` §4.1 · `draft`
- **per-axis merit** — re-derive science merit separately for each axis · `drafts/science-and-ship.md` §4.2 · `draft`
- **ship/pad tier alignment** — reconcile three ship tiers with five pad tiers · `drafts/science-and-ship.md` §4.6 · `draft`
- **max-visits competition** — sport variation scored by visited systems · `drafts/rivals-sport-competitions.md` §5.2 · `draft`
- **antigravity-landing competition** — sport variation requiring a landing on a negative-gravity planet · `drafts/rivals-sport-competitions.md` §5.2 · `draft`
- **Capital-only start** — career start with every company at the Capital · `drafts/rivals-sport-competitions.md` §5.2 · `draft`
- **start splash** — storyline splash shown while seats and precalc grids prepare · `drafts/new/start-splash.md` → `0.8.19-plan-start-splash.md` · `draft`
- **skin** — visual panel skins prototyped under `prototype/` · `drafts/skin.md` · `draft`

## problem terms

### conflicting definitions

- **commercial EMC** — `README.md` and `drafts/career-economy.md` §2.1 give 2.00 cr + 2.50 cr/kWh; `game_network.js` computes 1.22 cr + 1.01 cr/kWh from shares of the EMC-1 build cost. The code value is current; `drafts/new/balance.md` leaves final calibration to `0.8.3`.
- **build cost (`BUILD_SHARE`)** — `README.md` gives 10 % of research work; `orbit_science.js` `BUILD_SHARE = 0.08` gives 8 %. The code value is current.
- **OBS ids** — `drafts/observation-device-OBS-1.md` names OBS-1.5/OBS-2.5 devices; `orbit_tech.js` keeps OBS-0/1/2 and `orbit_science.js` `CURVE.obs` expresses stronger devices as researched strengths up to 2.5. The code ids are current.
- **wear reduction** — `README.md` and `drafts/wear-ship-maintenance-cost.md` say every accepted research point cuts wear by 2 %, down to half; `game_ship.js` has no research wear modifier. Hull strength changes condition loss, and bought ships wear ×2. The code law is current.
- **fair-start thresholds** — `README.md` describes a starter-exitable landing at G ≤ 1.5 and HQs at gravity 1; `game_opening.js` tests trajectory exits at 75 %/100 % power and treats `HQ_GRAVITY_MAX` 1 as a fallback filter, not a pin. The code contract is current.

### overlapping meaning

- **heavy planet** — code and copy use “heavy” for the EMC-1 flight class, the g ≥ 2 potential/debris threshold, and the `market.heavy` empty-world flag. Use **heavy class**, **painted heavy** and **heavy-marked** until those names are separated in code and UI.
