# Gravity Trajectory lexicon

A compact reference for project-specific terms. Values reflect the current implementation unless marked `conflict`; links point to supporting source files and identifiers or document sections. Canonical names come first, with useful aliases in parentheses.

**Status:** `implemented` = present in the current implementation · `proposed` = defined in a plan or draft only · `mentioned` = used without an authoritative definition · `conflict` = sources disagree (details under [Source conflicts](#source-conflicts)).

[World and flight](#world-and-flight) · [Modes](#modes) · [Planets and starts](#planets-and-starts) · [Time](#time) · [Economy](#economy) · [Pads and equipment](#pads-and-equipment) · [Ship](#ship) · [Science](#science) · [Politics](#politics) · [Tasks and sport](#tasks-and-sport) · [Companies and data](#companies-and-data) · [Environment](#environment) · [Source conflicts](#source-conflicts)

## World and flight

- **aim snap** — Dragged aims snap to 2²⁰ angle steps per turn and 1/1024 px/s speed steps. · [gravity_game.js](gravity_game.js) `ANGLE_STEPS`, `SPEED_STEPS` · `implemented`
- **force scale (catapult ×)** — Multiplies the EMC force cap, not launch energy; range ×0.25–×3, default ×1 (`&fs=`). · [gravity_game.js](gravity_game.js) `EXPERIMENT.forceMin`, `EXPERIMENT.forceMax` · `implemented`
- **gravity** — Seeded planet value from −1 to +5 in 0.05 steps; negative values repel, and the lab can edit from −2 to +5. · [planet_gravity.js](planet_gravity.js) `MIN`, `MAX`, `STEPS` · [gravity_sim.js](gravity_sim.js) `STRENGTH_MIN`, `STRENGTH_MAX` · `implemented`
- **gravity assist** — A close pass by a gravity source bends the ship's path without an engine burn; moving ports can act as sources when enabled. · [gravity_sim.js](gravity_sim.js) `fieldAt`, `stepOne` · `implemented`
- **gravity scale (global gravity multiplier)** — System-wide gravity multiplier ×0–×9, default ×1 (`&gs=`). · [gravity_game.js](gravity_game.js) `EXPERIMENT.gravityMin`, `EXPERIMENT.gravityMax` · `implemented`
- **periodic FFT (fast Fourier transform)** — Wraps the world on a 3200×2000 torus, halves well strength, and solves static gravity on a 512×256 radix-2 grid; unavailable in `route`. · [orbit_world.js](orbit_world.js) `PERIODIC_WORLD_W`, `PERIODIC_WORLD_H` · [gravity_fft.js](gravity_fft.js) `PERIODIC_STRENGTH`, `gridFor` · `implemented`
- **physics step (DT)** — One simulation step is 1/120 game second. · [gravity_sim.js](gravity_sim.js) `DT` · `implemented`
- **planet field** — The 1600×1000 area in which planets are placed. · [orbit_world.js](orbit_world.js) `WORLD_W`, `WORLD_H` · `implemented`
- **play area** — Flight continues beyond the planet field to a boundary 1.5× its width and height (2400×1500). · [orbit_world.js](orbit_world.js) `AREA_SCALE`, `AREA_W`, `AREA_H` · `implemented`
- **port orbit** — The moving station's elliptical path around a planet; ports can also be selected as gravity sources (`src=ports`). · [orbit_world.js](orbit_world.js) `planetXAt`, `planetYAt` · [gravity_game.js](gravity_game.js) `SRC_PORTS` · `implemented`
- **precalculated field** — Optional cached gravity grid, off by default; when enabled, simulation waits for the grid to be ready (`&pg=1`). · [gravity_sim.js](gravity_sim.js) `preparePrecalc`, `setPrecalc` · [0.8.10-plan-precalculated-field.md](0.8.10-plan-precalculated-field.md) · `implemented`
- **seed** — Reproducible key for generated world layout and traits; the gravity field is also derived from it. · [orbit_world.js](orbit_world.js) `seedRandom`, `create` · [planet_gravity.js](planet_gravity.js) `gravity` · `implemented`
- **speed range** — Launch speed spans 30–320 px/s; the aim grip maps across 240 px. · [gravity_sim.js](gravity_sim.js) `SPEED_MIN`, `SPEED_MAX`, `GRIP_MAX` · `implemented`
- **system visit** — A flight enters the planet's port-orbit ellipse; fitted OBS scales its reach, and career interference can shrink it. Landing is not required. · [gravity_sim.js](gravity_sim.js) `setObsReach`, `markSystemsAt` · [game_market.js](game_market.js) `REPORT_CUT`, `advanceReportRange` · `implemented`
- **preview horizon** — Preview duration ranges from 5–60 s; mode-specific flight limits are listed with each mode. · [gui_settings.js](gui_settings.js) `horizon` · `implemented`
- **universe** — Active planet counts: 26 by default (16 in career), 104/64 with periodic FFT; maximum 192. · [orbit_world.js](orbit_world.js) `DEFAULT_PLANETS`, `CLASSIC_CAREER_PLANETS`, `PERIODIC_DEFAULT_PLANETS`, `PERIODIC_CAREER_PLANETS`, `PLANETS` · `implemented`

## Modes

- **career** — Shared-world economy and EMC network with a continuous game clock and 120 s flight cap. · [gravity_game.js](gravity_game.js) `RULE_CAREER`, `RULES`, `CAP_SECONDS` · `implemented`
- **lab** — Free-flight mode with editable gravity and no scoring rule. · [gui_tables.js](gui_tables.js) `PLAY_LAB` · [gravity_sim.js](gravity_sim.js) `STRENGTH_MIN`, `STRENGTH_MAX` · `implemented`
- **maxdist-emc** — One EMC launch on a 4800×1000, 78-planet field; score the farthest point and return to the start within 240 s. · [gravity_game.js](gravity_game.js) `RULE_MAXDIST_EMC`, `MAXDIST_W`, `MAXDIST_H`, `MAXDIST_PLANETS`, `MAXDIST_SECONDS`, `RULES` · `implemented`
- **maxdist-imp** — Max-distance trial with one launch and impulse allowed; land anywhere, scoring the farthest point within 240 s. · [gravity_game.js](gravity_game.js) `RULE_MAXDIST_IMP`, `MAXDIST_SECONDS`, `RULES` · `implemented`
- **money** — Standalone mode scored by purse, with a 120 s flight cap and up to 10 launches. · [gravity_game.js](gravity_game.js) `RULE_MONEY`, `MONEY_SHOTS`, `CAP_SECONDS` · `implemented`
- **route** — Deterministic longest-trajectory planner; no ship flies, with an 1800 s trace horizon. · [gravity_game.js](gravity_game.js) `RULE_ROUTE`, `ROUTE_SECONDS` · `implemented`
- **tour** — Standalone mode scored by visited systems; ends when all active systems are visited or the 120 s flight cap is reached. · [gravity_game.js](gravity_game.js) `RULE_TOUR`, `CAP_SECONDS` · `implemented`

## Planets and starts

- **A.R.F. resort** — Seeded special world with no visit payout or corruption; tourist deliveries can target it. · [orbit_world.js](orbit_world.js) `KIND_ARF` · [game_market.js](game_market.js) `planetProfit` · [gravity_game.js](gravity_game.js) `TOURIST_WEIGHT` · `implemented`
- **Capital** — Empire world with a fixed EMC-3, no player building, −3 cr per flyby, and +3 cr for accepting a contract or sport there. · [gravity_game.js](gravity_game.js) `CAPITAL_PAD`, `CAPITAL_VISIT_PAY`, `CAPITAL_REFUND` · [game_contracts.js](game_contracts.js) `grantCapitalRefund` · `implemented`
- **empty world (uninhabited world)** — Starts without payout or launch infrastructure; about 20% of settled worlds are reserved for colonization (3 of 16 total in a standard run), with gravity 1.5–5. · [game_market.js](game_market.js) `emptyCountFor`, `deriveEmptyWorlds` · [planet_gravity.js](planet_gravity.js) `EMPTY_MIN`, `emptyGravity` · [drafts/colonization-found-land.md](drafts/colonization-found-land.md) · `implemented`
- **fair start** — Career opening search targets first-flight pay of at least 55% of the best seat and one unclaimed, starter-exitable landing per company. · [game_opening.js](game_opening.js) `OPENING_FAIR_RATIO`, `OPENING_EXIT_FRACTIONS` · [drafts/map-fair-start-modes.md](drafts/map-fair-start-modes.md) · `implemented`
- **heavy planet** — Start-composition category for a settled world the starter EMC cannot exit; separate from the potential view's red threshold at g≥2. · [game_seat_rank.js](game_seat_rank.js) `compositionCounts` · [gravity_field.js](gravity_field.js) `HEAVY_G` · `implemented`
- **HQ (headquarters)** — A company's home planet; candidate search prefers seeded gravity g≤1 but relaxes this filter when needed. · [game_opening.js](game_opening.js) `HQ_GRAVITY_MAX`, `pickFairHq` · `implemented`
- **jammer** — A seeded interference source can appear above 50% corruption; it reduces observation reach. · [game_politics.js](game_politics.js) `JAMMER_LINE`, `JAMMER_CHANCE` · [game_market.js](game_market.js) `jammerAt`, `interferenceAt` · `implemented`
- **light planet** — For career starts, a planet the starter EMC can leave at no more than 75% of its speed cap; this is an exit test, not a fixed gravity threshold. · [game_seat_rank.js](game_seat_rank.js) `openingSiteLight` · [game_opening.js](game_opening.js) `openingStarterCanExit` · `implemented`

## Time

- **game clock (world clock)** — The shared career clock; pausing or landing (by default) holds it, independent of playback pace. · [gui_game.js](gui_game.js) `advanceCareerOneStep`, `stepCareerGame` · [gui_tables.js](gui_tables.js) `PLAY_SPEEDS` · `implemented`
- **game second** — Base unit of simulation and career time, distinct from real-time playback. · [gravity_sim.js](gravity_sim.js) `gameSeconds` · `implemented`
- **orbit rate** — Trade minutes advanced per game second, from 0.125 to 12; career uses a shared locked rate. · [gravity_game.js](gravity_game.js) `RATE_MIN`, `RATE_MAX` · [gravity_sim.js](gravity_sim.js) `tradeMinutes` · `implemented`
- **pace (play ×N)** — Playback speed in game seconds per real second, ×0.25–×32; career opens at ×4. · [gui_tables.js](gui_tables.js) `PLAY_SPEEDS`, `PLAY_INDEX_CAREER` · `implemented`
- **pad second** — Pad charging time; 30 pad seconds pass per game second. · [gravity_sim.js](gravity_sim.js) `SUN_SEC_PER_GAME_SEC` · `implemented`
- **wait** — Fast-forward action that advances 60 game seconds (1800 pad seconds). · [gravity_sim.js](gravity_sim.js) `WAIT_SEC`, `WAIT_PAD_SEC` · `implemented`

## Economy

- **commercial EMC** — Neutral, non-claiming fallback EMC-1 on settled planets; code price is 1.22 cr + 1.01 cr per kWh (minimum about 1.33 cr). · [game_network.js](game_network.js) `COMMERCIAL_BASE`, `COMMERCIAL_KWH`, `commercialMinFee` · `conflict`
- **cr (credits)** — Currency unit used for prices and company purses. · [gui_shop.js](gui_shop.js) `careerCost` · [gravity_game.js](gravity_game.js) `price` · `implemented`
- **evacuation (tow)** — Tow to the Capital costs up to 6 cr and takes 9.6 s at full fare or 192 s free (at ×1 pace). · [gravity_game.js](gravity_game.js) `CAREER.evacFee`, `CAREER.evacFullSeconds`, `CAREER.evacFreeSeconds` · [game_ship.js](game_ship.js) `evacuationCost`, `evacuationSeconds` · `implemented`
- **exit cost** — Least cash needed to leave via a usable rail, building an EMC, or evacuation; uninhabited worlds require a tow. · [game_network.js](game_network.js) `exitCostAt` · `implemented`
- **fuel** — Impulse-engine propellant; convert 20 kg per kWh from your own pad or buy it in 10 kg steps at 0.08 cr/kg. · [game_ship.js](game_ship.js) `FUEL_KG_PER_KWH`, `FUEL_PRICE` · [gravity_game.js](gravity_game.js) `FUEL_BUY_STEP` · `implemented`
- **launch fee** — Tour and money shots cost 1 cr; in career, own rails use battery charge, the Capital is free, guest rails charge usage tax, and commercial rails charge the fallback fee. · [gravity_game.js](gravity_game.js) `MONEY.cost`, `CAPITAL_PAD` · [game_network.js](game_network.js) `launchFee` · `implemented`
- **purse** — Company's available funds; standalone default is 3 cr (presets 2/3/6); planet-start career has a 6 cr base, with +15/+10 cr for space/Capital starts. · [gravity_game.js](gravity_game.js) `MONEY.purse0`, `PURSE_PRESETS` · [orbit_tech.js](orbit_tech.js) `starterGrant` · [game_career.js](game_career.js) `SPACE_START_BONUS`, `CAPITAL_START_BONUS` · `implemented`
- **usage tax** — Guest EMC launch charge paid to the owner: 1 cr × shot energy in kWh × rail tier. · [gravity_game.js](gravity_game.js) `CAREER.taxPerKwh` · [game_network.js](game_network.js) `launchFee` · `implemented`
- **visit profit (harvest)** — Unvisited planets accrue payout from an initial ≈0.36 cr toward a 4 cr asymptote; a system visit collects it. · [gravity_game.js](gravity_game.js) `MONEY` · [game_market.js](game_market.js) `planetProfit`, `stepHarvest` · `implemented`

## Pads and equipment

- **battery** — Pad energy storage, BAT-1 through BAT-5; capacities range from 1.5 to 16 kWh. · [orbit_tech.js](orbit_tech.js) `BATTERIES` · `implemented`
- **EMC (electromagnetic catapult)** — Planetary launcher, tiers EMC-1 through EMC-5; EMC-1/2 are stock, higher tiers require research. · [orbit_tech.js](orbit_tech.js) `CATAPULTS` · [game_build.js](game_build.js) `gearKnown` · [drafts/career-economy.md](drafts/career-economy.md) · `implemented`
- **pad** — Company-built planetary infrastructure comprising an EMC, panel, and battery; building an EMC claims the planet. · [game_network.js](game_network.js) `padAt`, `claimOwner` · `implemented`
- **panel (solar panel)** — Pad charger SP-1 through SP-4; power ranges from 1 to 14 kW. · [orbit_tech.js](orbit_tech.js) `PANELS` · `implemented`
- **turret (barrel)** — Career EMC aim queue; each barrel turns every 2–5 game seconds, and a queued shot fires when it aligns. · [gravity_game.js](gravity_game.js) `CAREER.turretMinSec`, `CAREER.turretSpanSec` · [game_network.js](game_network.js) `turretPeriod` · `implemented`

## Ship

- **cargo hold (HOLD)** — Ship cargo capacity; stock options hold 0, 8, or 24 t. · [orbit_tech.js](orbit_tech.js) `HOLDS` · `implemented`
- **colonization kit** — Single-use 12 t cargo, priced at 28 cr, that founds a colony on an uninhabited world. · [orbit_tech.js](orbit_tech.js) `COLONY_KIT` · [game_market.js](game_market.js) `emptyWorld` · `implemented`
- **condition** — Ship integrity from 0–100%; at 0, normal reporting, EMC launches, and impulse burns are disabled, but evacuation still works. · [game_ship.js](game_ship.js) `setShipCondition`, `careerShipUsable` · `implemented`
- **deep freight** — Delivery of at least 16 t from gravity g≥2.2; it earns a 60% reward bonus. · [game_contracts.js](game_contracts.js) `DEEP_G`, `DEEP_TONS`, `DEEP_BONUS` · `implemented`
- **fleet ship (bought ship)** — A 30 cr automatic ship sharing its company's purse, pads, equipment, and science; it does not take contracts or research. · [game_career.js](game_career.js) `FLEET_COST`, `buyFleetShip` · [bot_career_loop.js](bot_career_loop.js) `attachFleet`, `stepFleet` · `implemented`
- **fragile freight** — Fragile delivery offer from a light world (g≤0.75): cargo up to 8 t uses a 1.4× reward multiplier and breaks above about 105.8 px/s launch speed. · [game_contracts.js](game_contracts.js) `FRAGILE_G`, `FRAGILE_TONS`, `FRAGILE_PAY` · [gravity_game.js](gravity_game.js) `FRAGILE_SPEED` · `implemented`
- **fuel tank (FT)** — Ship fuel capacity; FT-0 through FT-3 hold 0–160 kg. · [orbit_tech.js](orbit_tech.js) `TANKS` · `implemented`
- **impulse burn (Δv burn)** — Mid-flight velocity change using an impulse engine and tank fuel; the burn is fuel-priced and thrust-limited. · [orbit_tech.js](orbit_tech.js) `impulseDeltaV`, `impulseFuel`, `burnLimit` · [game_flight.js](game_flight.js) `careerBurn` · `implemented`
- **impulse engine (IMP)** — Ship engine for mid-flight burns; IMP-1 through IMP-3 provide 12–40 kN thrust. · [orbit_tech.js](orbit_tech.js) `ENGINES` · `implemented`
- **observation device (OBS)** — Ship part enabling reports; OBS-0 reports nothing, OBS-1/2 provide 1×/2× port-orbit reach, and research raises strength to 2.5×. · [orbit_tech.js](orbit_tech.js) `OBS`, `obsReach` · [orbit_science.js](orbit_science.js) `CURVE.obs` · `conflict`
- **repair** — Full repair costs 2 cr; a ship at 72% condition costs 0.56 cr to restore. · [game_ship.js](game_ship.js) `WEAR_REPAIR_COST`, `repairCost` · `implemented`
- **wear** — Base loss is 1% per game second in flight, 10% per landing, up to 50% from launch acceleration, and 10% per 200 px/s of impulse Δv; hull strength reduces the share, while `&ws=` scales flight wear only. · [game_ship.js](game_ship.js) `WEAR_SPACE`, `WEAR_LANDING`, `WEAR_EMC`, `WEAR_IMP`, `WEAR_IMP_DV`, `WEAR_HULL_REF`, `setSpaceWearScale` · `implemented`

## Science

- **build cost** — Shop price for a researched specification; code uses 8% of research work from the origin. · [orbit_science.js](orbit_science.js) `BUILD_SHARE`, `buildCostOf` · [drafts/science-and-ship.md](drafts/science-and-ship.md) · `conflict`
- **frontier** — Extra research work for moving beyond the known minimum or maximum on an individual design axis. · [orbit_science.js](orbit_science.js) `frontierWork`, `CURVE` · `implemented`
- **knowledge hull (hull)** — Convex region of researched designs; designs inside pay the base fee, while outside designs add distance and frontier costs. · [orbit_science.js](orbit_science.js) `createHull`, `previewHull`, `acceptHull` · `implemented`
- **prototype (R#)** — Accepted design recorded as a buildable gear specification; it can also unlock stock tiers at or below its rung. · [game_science.js](game_science.js) `researchPoint`, `unlockPrototype` · `implemented`
- **research unit (RU)** — Normalized unit used to measure research distance and work. · [orbit_science.js](orbit_science.js) `METRIC_SCALE`, `frontierWork`, `normalizedParams` · [drafts/science-and-ship.md](drafts/science-and-ship.md) · `implemented`
- **spec merit** — Multiplier for the absolute difficulty of a design, clamped to ×0.35–×2.50. · [orbit_science.js](orbit_science.js) `MERIT`, `MERIT_MIN`, `MERIT_MAX` · `implemented`

## Politics

- **arrest** — Seeded risk rises from 0 at corruption≤50% to 50% at 100%; arrest sends the company to the Capital for 120 s. · [orbit_econ.js](orbit_econ.js) `arrestChance`, `ARREST_SECONDS` · [game_politics.js](game_politics.js) `arrestCareer` · `implemented`
- **bribe** — Rulers pay 2× the collected-plus-regrown visit value for silence; taking it raises corruption and may trigger arrest. · [orbit_econ.js](orbit_econ.js) `BRIBE_VALUE_COEF`, `bribeCorruption` · [game_politics.js](game_politics.js) `bribeAmount`, `acceptBribe` · `implemented`
- **corruption (rot in the UI)** — Planet rot is 0–100%; ordinary settled worlds have a 5% tradition floor, neglected profit raises it, and reporting reduces it by 0.2 per visit or 0.02/s while landed. · [orbit_econ.js](orbit_econ.js) `CORRUPTION_MAX`, `CORRUPTION_TRADITION`, `CORRUPTION_VISIT_DECAY`, `CORRUPTION_REPORT_RATE`, `CORRUPTION_PASSIVE_RATE` · `implemented`
- **entrenched corruption** — Optional setting that adds 10% of each corruption increase to the permanent floor; completing the medical mission resets the floor to 5%. · [gui_settings.js](gui_settings.js) `permanentCorruption` · [game_politics.js](game_politics.js) `raiseCorruption`, `pacifyPlanet` · `implemented`
- **go quiet** — Above 75% corruption, removes the fitted OBS and silences the planet for every company until pacification clears the quiet state. · [game_politics.js](game_politics.js) `QUIET_MIN`, `goQuiet`, `quietRefusal`, `pacifyPlanet` · `implemented`
- **medical mission (medics and patients)** — Carry medics from the Capital to a rebel planet and ferry patients back; each patient pays 2 cr on delivery, and the last pacifies the planet. · [gravity_game.js](gravity_game.js) `TASK_MEDIC` · [game_contracts.js](game_contracts.js) `medicLoad` · [orbit_econ.js](orbit_econ.js) `MEDIC_REWARD_PER_PATIENT` · [game_politics.js](game_politics.js) `pacifyPlanet` · `implemented`
- **rebellion** — Above 50% corruption, a seeded roll can seize every pad and bar construction; rebel flyby payouts ramp up to 4× over 240 s. · [orbit_econ.js](orbit_econ.js) `REBEL_START`, `FLYBY_MAX`, `FLYBY_RAMP_SECONDS` · [game_politics.js](game_politics.js) `seizePlanet` · `implemented`

## Tasks and sport

- **contract** — An accepted board offer, such as a delivery or medical mission; an unaccepted offer is a task-board entry. · [game_contracts.js](game_contracts.js) `acceptTask`, `careerLandingFacts` · `implemented`
- **two-leg quest plan (quest route)** — Route plan prices travel to a task pickup and onward to delivery, including cargo, fees, wear, fragile limits, and deadline. · [game_legs.js](game_legs.js) `careerLegPlan` · `implemented`
- **sport (race, competition)** — Shared timed event with length-race and max-distance types; entrants stake 0.50 cr and the first qualifying arrival wins the pool. · [gravity_game.js](gravity_game.js) `SPORT_LENGTH`, `SPORT_MAXDIST` · [game_contracts.js](game_contracts.js) `COMPETE_ENTRY` · [game_sport.js](game_sport.js) `settleSport` · `implemented`
- **task board** — Planet offers with four delivery slots, one sport slot, and one medical-mission slot. · [gravity_game.js](gravity_game.js) `CAREER.deliverySlots`, `BOARD_SIZE`, `COMPETE_SLOT`, `MEDIC_SLOT` · `implemented`
- **tourist delivery** — Migrant delivery to A.R.F. or the Capital, or from the Capital; a 35% draw enables these offers, with special endpoints weighted 2×. · [gravity_game.js](gravity_game.js) `TOURIST_WEIGHT` · [game_contracts.js](game_contracts.js) `TOURIST_CHANCE`, `makeTouristDelivery` · `implemented`

## Companies and data

- **bot level** — Rival preset `off`/`easy`/`normal`/`hard`; hard fields two rivals, with one-ply lookahead in standalone rules. · [gravity_game.js](gravity_game.js) `BOTS` · [bot_setup.js](bot_setup.js) `LEVELS` · [bot_rivals.js](bot_rivals.js) `lookahead` · `implemented`
- **company** — One career participant with its own purse, ship, pads, research, and task board in the shared world. · [game_career.js](game_career.js) `createCareer` · `implemented`
- **designed field** — Custom gravity values stored in `map_fields.js` and applied as a gravity override; distinct from a saved career map. · [map_fields.js](map_fields.js) `FIELDS` · [planet_gravity.js](planet_gravity.js) `arm` · [saved_map.js](saved_map.js) `GravityMaps.applyField` · `implemented`
- **launch list (launch book)** — Per-company list of saved launch trajectories; the UI shows the entries and `game_book.js` stores their visit traces. · [game_book.js](game_book.js) `recordLaunch` · [gui_book.js](gui_book.js) · `implemented`
- **radar** — HQ facility costing 6 cr (or granted as a start gift) that reveals ships' predicted landings and arrival times. · [game_build.js](game_build.js) `RADAR_COST`, `buildRadar` · `implemented`
- **replay and save** — Shot replay uses a `#game=` link; career-action replays and full saves use separate text formats. · [gravity_game.js](gravity_game.js) `encodeShot` · [career_actions.js](career_actions.js) `PREFIX` · [career_replay.js](career_replay.js) `PREFIX` · `implemented`
- **saved map** — Record of a planned career opening or captured run, loadable with `?map=`; distinct from a designed gravity field. · [saved_maps.js](saved_maps.js) `MAPS` · [saved_map.js](saved_map.js) `GravityMaps.applySeats`, `GravityMaps.applyState` · [gui_maps.js](gui_maps.js) · `implemented`
- **start gift** — Career-start budget from 0–20 cr that draws up to three gifts; gifted equipment is owned but not fitted. · [game_science.js](game_science.js) `GIFT`, `GIFT_POOL` · `implemented`
- **start mode** — Career start choice: `planet`, `space`, or `capital`. · [gravity_game.js](gravity_game.js) `START_MODES` · `implemented`

## Environment

- **debris field (wear field)** — Spatial field around planets that increases in-flight space wear; local density can raise that wear to five times its base rate. · [orbit_debris.js](orbit_debris.js) `create`, `prepare` · [game_debris.js](game_debris.js) `debrisWearAt` · [game_ship.js](game_ship.js) `WEAR_DEBRIS_GAIN`, `WEAR_DEBRIS_RHO_CAP` · `implemented`
- **interference** — Natural weather and jammers cut observation reach by up to 90% but do not change flight paths. · [orbit_weather.js](orbit_weather.js) `INTERFERENCE` · [game_market.js](game_market.js) `REPORT_CUT`, `interferenceAt` · [orbit_tech.js](orbit_tech.js) `obsReach` · `implemented`
- **space weather** — Career environment effects comprising debris wear and observation interference. · [orbit_weather.js](orbit_weather.js) `INTERFERENCE` · [orbit_debris.js](orbit_debris.js) `create` · [drafts/prototype/space-weather.md](drafts/prototype/space-weather.md) · `implemented`

## Source conflicts

- **Commercial EMC pricing:** [game_network.js](game_network.js) `COMMERCIAL_BASE_SHARE`, `COMMERCIAL_FULL_SHARE` set base/full-battery shares to 40%/90%; the career row in [README.md](README.md) and §2.3 of [drafts/career-economy.md](drafts/career-economy.md) retain 2.00 + 2.50 cr/kWh. Code governs; current prices are in the commercial EMC entry.
- **Build-cost share:** [README.md](README.md) §files retains 10%; [orbit_science.js](orbit_science.js) `BUILD_SHARE` is authoritative (the build cost entry gives its current rate).
- **OBS labels:** [drafts/observation-device-OBS-1.md](drafts/observation-device-OBS-1.md) uses `OBS-1.5` and `OBS-2.5` for researched strengths; [orbit_tech.js](orbit_tech.js) `OBS` defines stock IDs OBS-0/1/2. Decimal labels are strengths, not stock tiers.
