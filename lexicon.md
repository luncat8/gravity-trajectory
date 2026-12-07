# lexicon — project glossary

Fast lookup of project terms without reading all the code and drafts. One line
per term: **term** — definition · values/unit · `file.js` `IDENTIFIER` · status ·
dedicated docs. Identifiers in `backticks` are exact grep targets; a slash joins
names that always live together (`turretMinSec/turretSpanSec` → grep the first);
a `*` or `…` marks a cited family (`CORRUPTION_*`).

status: `code` (defined in code) · `draft` (defined only in a draft) ·
`mentioned` (used without a definition) · `conflict` (see [problem terms](#problem-terms)).
Values are the shipped numbers; computed ones were read out of the running code.

**Canonical word.** Where a thing has several names, the entry is titled with the
one to use in code, GUI and docs; the other names stay in the line as grep
targets. The ruling on each is in the [word list](#word-list).

[world map & flight](#world-map--flight) · [planets & gravity](#planets--gravity) · [clocks & time](#clocks--time-units) ·
[money & economy](#money--economy) · [pads & gear](#pads--gear) · [ship & wear](#ship--wear) · [science](#science) ·
[politics](#politics--special-planets) · [tasks & sport](#tasks--sport) · [companies](#companies-bots--helpers) · [maps & links](#maps-links--settings) ·
[views, weather & sound](#views-weather--sound) · [draft-only ideas](#draft-only-ideas) · [problem terms](#problem-terms)

## world map & flight

- **seed** — the world key; `(seed, rate, rule, bot, shots)` locks determinism, restarting it recreates every value · `?seed=` · `planet_gravity.js` `gravity` · `code`
- **universe** — planet count of the world · defaults 26 (16 in career), 104/64 with periodic FFT, cap 192 · `orbit_world.js` `DEFAULT_PLANETS`, `CLASSIC_CAREER_PLANETS`, `PERIODIC_DEFAULT_PLANETS`, `PERIODIC_CAREER_PLANETS`, `PLANETS` · `code`
- **planet field / play area** — the 1600×1000 map a flight may leave; the flight ends only at the 2400×1500 area edge · `orbit_world.js` `WORLD_W`, `WORLD_H`, `AREA_SCALE` 1.5 · `code`
- **g field** — system-wide gravity multiplier ×0…×9 (default ×1) · `&gs=` · `gravity_game.js` `EXPERIMENT.gravityMin/gravityMax`, `gravity_sim.js` `setScales` · `code`
- **catapult × (force scale)** — rail-force multiplier ×0.25…×3 (default ×1): moves every tier's `maxSpeed`, the pad cap and the drag range · `&fs=` · `gravity_game.js` `EXPERIMENT.forceMin/forceMax` · `code`
- **trajectory horizon** — how far ahead the aim preview traces a shot · slider 5…60 s (`gravity.horizon`, default 60), seed presets 120 s (`CAP_SECONDS`), `route` 1800 s (`ROUTE_SECONDS`), max-dist 240 s · `gui_settings.js` `horizon`, `gravity_game.js` `RULES` · `code`
- **DT** — the physics step = 1/120 game second · `gravity_sim.js` `DT` · `code`
- **aim snap** — the drag grid: angle to 2⁻²⁰ turn, speed to 2⁻¹⁰ px/s · `gravity_game.js` `ANGLE_STEPS` 2²⁰, `SPEED_STEPS` 2¹⁰ · `code`
- **speed range** — launch speeds · min 30 (the rail line's `min 30`), max 320 px/s, drag grip 240 px · `gravity_sim.js` `SPEED_MIN`, `SPEED_MAX`, `GRIP_MAX` · `code`
- **port** — a moving station on an orbit ellipse; with gravity positions `ports` (`src=ports`) ports are gravity sources, so the orbit rate changes trajectories · `gravity_game.js` `SRC_PLANETS`/`SRC_PORTS`, `orbit_sim.js` · `code`
- **system / visit** — entering inside a planet's port-orbit ellipse marks that system visited ("grand tour"); `visited` rings persist across hops · `gravity_sim.js` planet-system visits · `code`
- **rule (mode)** — one row of the mode line · `gravity_game.js` `RULES`: **lab** free clock; **tour** 120 s cap, visit all systems; **route** 1800 s deterministic planner, no launch; **money** 10 shots (`MONEY_SHOTS`), score purse; **career** shared catapult network; **maxdist-emc** / **maxdist-imp** one shot on the 4800×1000, 78-planet strip (`MAXDIST_W/H/PLANETS`, `MAXDIST_SECONDS` 240), scored on the farthest path point — EMC return must land back on the start planet, IMP may burn once and land anywhere · `code`
- **periodic · FFT** — the world wrapped into a 3200×2000 torus: roster ×4, per-well strength ×0.50 (`gravity_fft.js` `PERIODIC_STRENGTH`), static gravity solved on a 512×256 radix-2 FFT grid, `route` mode unavailable · `&fft=1` · `gravity_fft.js`, `gui_settings.js` `periodic` · `code`
- **precalc field** — 0.8.10 classic force-grid snapshots for fast gravity; default off, readiness gates the clock · `&pg=1` · `gravity_grid.js`, `gravity_sim.js` `GravitySim.preparePrecalc`/`GravitySim.setPrecalc` · `code` · `0.8.10-plan-precalculated-field.md`

## planets & gravity

- **gravity (g)** — a planet's seeded pull · −1…+5 in 0.05 steps (`MIN`/`MAX`), middle-band bias (`BIAS_START/END/STRENGTH` 0.6/2.8/0.3), heavy tail stretched from `BODY_MAX` 3.5 to +5; empty worlds draw `EMPTY_MIN` 1.5…+5 (`PlanetGravity.emptyGravity`); negative repels; lab-editable per body −2…5 · `planet_gravity.js` · `code`
- **heavy planet** — a planet the flight design cannot leave on the rail it has: *designed* (a light planet is one a full-force EMC-1 + BAT-1 can leave with margin; everything else is heavy — `game_seat_rank.js` `compositionExitSpeed`, `OPENING_EXIT_FRACTIONS` 0.75/1, no "EMC-2 cannot" class) and *shown* (the potential view paints red from `HEAVY_G` 2, the debris field feeds heavy wells; empty worlds are all heavy-marked) · `gravity_field.js` `HEAVY_G`, `game_market.js` `market.heavy` · `code` · `drafts/map-fair-start-modes.md`
- **light planet** — the intended first-landing class: a planet a full-force EMC-1 + BAT-1 can leave with margin (its exit orbit passes through another planet's); the fair start needs one per company · `game_seat_rank.js` `exitSpeedHasMargin` · `code` · `drafts/map-fair-start-modes.md`
- **EMC-1 reachable / EMC-2 reachable** — the far end of `speedLimit` from a world's own gravity, ranked in the start-composition gate: EMC-1 fail, EMC-2 fail (the true heavy heart), EMC-3 fail · `game_seat_rank.js` `heavyEmc2`, `heavyEmc3` · `code`
- **fair start (opening)** — the map plans the HQ set together: weakest seat earns ≥ 0.55 of the best's first-flight pay (`OPENING_FAIR_RATIO`) and every company has an unclaimed starter-exitable landing, the exit probed at 75 % and 100 % of EMC power (`OPENING_EXIT_FRACTIONS`) · `game_opening.js` · `code` · `drafts/map-fair-start-modes.md`
- **HQ** — the company home: a planet inside the seeded band `g ≤ 1` (`HQ_GRAVITY_MAX`, a *fallback* filter the search relaxes, not a pin), selected by the fair start; note it is not the `G ≤ 1.5`-style landing band of the class above · `game_opening.js` `HQ_GRAVITY_MAX`, `pickFairHq` · `code`
- **empty world (uninhabited)** — a planet with no payout or EMC (≈20 % of a run, 3 of 16 in a standard career, never the Capital or A.R.F.), gravity drawn +1.5…+5 and marked heavy; a landed colonization kit founds one · `game_market.js` `deriveEmptyWorlds`, `planet_gravity.js` `EMPTY_MIN` · `code` · `drafts/colonization-found-land.md`
- **jammer** — a planet device rolled above the rot line (`JAMMER_LINE` 50, `JAMMER_CHANCE` 0.1) that adds to the natural interference and so cuts OBS reach; the interference view draws it · `game_politics.js` `JAMMER_LINE`, `game_market.js` `jammerAt` · `code`

## clocks & time units

- **game second** — the unit of the whole game; flights, boards, barrels, arrests, pads and politics use it · conversions `gameSeconds`/`padSeconds`/`padMinutes`/`tradeMinutes`/`stepsForGameSeconds`/`wallSeconds` · `gravity_sim.js` · `code`
- **pace (`play ×N`)** — watching speed, game seconds per real second · ladder ×0.25…×32 (`PLAY_SPEEDS`), career opens ×4 (its balanced pace) · `gui_tables.js` · `code`
- **game clock (world clock)** — the career's continuous shared clock; pauses per player hold and (by default) at every landing · `gravity_game.js` career step · `code`
- **orbit rate** — the trade sky's speed · slider ×1…×96 of raw 0.125 trade minutes per game second (`RATE_MIN` 0.125 … `RATE_MAX` 12); locked in career and shared runs · `&rate=` · `gravity_game.js`, `gravity_sim.js` `tradeMinutes` · `code`
- **pad second** — the pads' sun/recharge clock · 30 pad seconds per game second · `gravity_sim.js` `SUN_SEC_PER_GAME_SEC` · `code`
- **wait** — the fast-forward button: 60 game seconds (= `WAIT_PAD_SEC` 1800 pad seconds) over 2 real seconds · `gravity_sim.js` `WAIT_SEC`, `gui_tables.js` `CAREER_WAIT_MS`, `WAIT_FRAME_MS` · `code`
- **colony year** — the colony economy's own time unit (its growth law is per year) · `orbit_econ.js` · `code`

## money & economy

- **cr** — the money unit of purse and prices (rounded to cents by `price`); the abbreviation is never expanded, the GUI also shows the word `credits` · `gravity_game.js` `price` · `mentioned`
- **purse** — company cash · tour/route/money start at 3.00 (`MONEY.purse0`, presets `PURSE_PRESETS` 2/3/6); career starts at 6.00 (`starterGrant().purse`) · `gravity_game.js`, `orbit_tech.js` `starterGrant` · `code`
- **visit profit (harvest, fly-visit payout)** — each planet accrues value while unvisited: starts ≈ +0.36 (`MONEY.initSec` 40 s of age), initial growth `MONEY.k` 0.009375/s saturating to `MONEY.cap` +4.00 (reached only at infinity); collected on the first encounter with the system · `gravity_game.js` `MONEY`, `game_market.js` `planetProfit`, `stepHarvest` · `code`
- **stay-pay** — with `ht=1`, every step the ship stays inside a system also collects what regrew during that step · `&ht=1` · `game_market.js` `harvestStay`, `setHarvestMode` (`HARVEST_TICK`) · `code`
- **launch fee** — what firing costs the shot's company: career = the pad's battery charge (own pad), the usage tax (guest) or the commercial fee; tour/money = flat 1.00 per shot, refused below (`MONEY.cost`) · `gravity_game.js` `MONEY.cost`, `game_network.js` `launchFee` · `code`
- **commercial EMC** — the standing tier-1 fallback rail on every planet (never claims): 1.22 + 1.01 per kWh of the shot (min ≈ 1.33 at the slowest dry hop) · `game_network.js` `COMMERCIAL_BASE_SHARE` 0.4…`COMMERCIAL_FULL_SHARE` 0.9 of the EMC-1 build → `COMMERCIAL_BASE`, `COMMERCIAL_KWH`, `commercialMinFee` · `conflict`
- **usage tax** — a guest on a rival's rail pays 1.00 × the shot's energy (kWh) × the rail's tier into the pad owner's purse · `gravity_game.js` `CAREER.taxPerKwh`, `game_network.js` `launchFee` · `code`
- **exit cost (departure cost)** — the cheapest physically viable way off the landed planet (a firable rail shot or a pad build) · `game_network.js` `exitCostAt` · `code`
- **evacuation (evacuate, tow)** — the ride home when stranded: fare up to 6.00, 9.6 s at full fare stretching to 192 s free · `gravity_game.js` `CAREER.evacFee`/`evacFullSeconds`/`evacFreeSeconds` · `code`
- **fuel** — tank propellant in kg · convert 20 kg per kWh of your own pad's unreserved charge, or buy 10 kg steps at 0.08/kg · `game_ship.js` `FUEL_KG_PER_KWH`, `FUEL_PRICE`, `gravity_game.js` `FUEL_BUY_STEP` · `code`
- **balance knobs** — the experimental multipliers carried on links: g field `gs`, catapult `fs`, space wear `ws`, pads `ps`, rot `rs`, pay `ys` · `gravity_game.js` `EXPERIMENT`, `gui_settings.js` · `code` · `archive/0.7.42-plan-balance-knobs.md`

## pads & gear

- **EMC** — electromagnetic catapult: the rail that launches the ship; the word for the whole launch rail in code, GUI and docs (`KIND_CATAPULT`, gear kind `catapult`, tiers EMC-1…EMC-5) · `maxForce` 15/90/135/165/180, `efficiency` 0.62…0.88, build 3.04…22.19 cr · `orbit_tech.js` `CATAPULTS` · `code` · `drafts/career-economy.md` §2.3
- **EMC tier (stock vs prototype)** — EMC-1/2 ship with starter tech, EMC-3+ are unlocked by science, and since 0.7.44 an accepted prototype at or above a rung proves the rung and the stock tier joins the shop too; `communism` unlocks every tier · `game_build.js` `gearKnown`, `career.knownGear` · `code`
- **pad (planet pad)** — everything a player or the commercial default has built on one planet — EMC + panel + battery, each with its own charge; the radar is *not* a pad but an HQ facility. Building an EMC claims the planet · `game_network.js` `padAt`, `padOwner` · `code`
- **commercial pad** — the standing EMC-1 + SP-1 + BAT-1 pad every planet offers · `gravity_game.js` `COMMERCIAL_PAD`, `OWNER_COMMERCIAL` · `code`
- **claim** — building an EMC claims the whole planet (ring in the owner's colour; the commercial choice never claims) · `game_network.js` `claimOwner` · `code`
- **panel** — solar charger SP-1…SP-4, kWh per pad second × light · `power` 1.0/3.8/8.0/14.0, build 0.40…11.74 cr · `orbit_tech.js` `PANELS`, `solarCharge` · `code`
- **battery** — pad storage BAT-1…BAT-5 · `capacity` 1.5…16 kWh, `leak` 0.001…0.0003 per pad minute (a bought/upgraded battery keeps its charge, clamped), build 0.23…9.38 cr · `orbit_tech.js` `BATTERIES`, `batteryLeak` · `code`
- **turret (barrel)** — the pad's aim queue: one turn every 2…5 s of game time; a clicked launch waits (`gun · N s`) until the barrel lines up with the aim · `gravity_game.js` `CAREER.turretMinSec/turretSpanSec`, `game_network.js` `turretPeriod` · `code`
- **pad cap (full-battery cap)** — the fastest shot (px/s) the pad's charge and rail can fire for the ship as loaded now · `orbit_tech.js` `speedLimit`, `game_network.js` `padLift` · `code`
- **rail line** — one live line shared by the page and the bot log: pad state, kWh, cap, fee, purse, exit — and the single reason a shot cannot leave (`railText`/`railBlock`) · `game_network.js` · `code`
- **good to know** — `gui_tables.js` `TECH_TABLES` is the GUI's lookup copy; the game reads `orbit_tech.js` `TABLES` · `gui_tables.js` `TECH_TABLES`, `orbit_tech.js` `TABLES` · `code`
- **helper gear** — HELP-1/HELP-2 tech records (`candidates` 28/144, `horizon` 60/240 s) with no reader in the game, GUI or bots — reserved or dead · `orbit_tech.js` `HELPERS`, `KIND_HELPER` · `code`

## ship & wear

- **condition** — the ship's health, 100 % = new; at 0 % nothing reports, no EMC fires and the impulse engine is dead (evacuation still works) · `game_ship.js` `setShipCondition` · `code`
- **wear** — the ageing law · 1 % per game second in space (`WEAR_SPACE`), 10 % per landing (`WEAR_LANDING`), up to 50 % with rail acceleration (`WEAR_EMC` 10 % at `WEAR_EMC_REF` 2.0 m/s², `WEAR_EMC_MAX` 0.5), 10 % per 200 px/s of impulse Δv (`WEAR_IMP`/`WEAR_IMP_DV`); every accepted research point cuts all of it 2 % down to half; bought fleet ships wear ×2 (`WEAR_FLEET`) · `game_ship.js` · `code`
- **space wear (`ws`)** — ×0…×3 multiplier on space ageing only (launch/landing/impulse unchanged) · `&ws=` · `gui_settings.js` `spaceWearScale` · `code`
- **repair** — 2.00 per whole condition (0.56 from 72 %) on any landed planet; a worn-out ship with no funds ends the company `broke`; rivals service at 70 % · `game_ship.js` `WEAR_REPAIR_COST`, `repairCost` · `code`
- **ship parts** — refittable ladders: hold HOLD-0/8/24 (0/8/24 t), engine IMP-1…IMP-3 (`thrust` 12/24/40, `isp` 260/290/330), tank FT-0…FT-3 (`fuelCap` 0/40/90/160 kg); `back` refits to owned lower tiers for free · `orbit_tech.js` `HOLDS`, `ENGINES`, `TANKS`, `refitMass` · `code`
- **impulse burn** — a paused-flight Δv burn from tank fuel: thrust-capped rocket equation, priced at `FUEL_PRICE × kg` · `orbit_tech.js` `impulseDeltaV`, `impulseFuel`, `burnLimit`, `game_flight.js` `careerBurn` · `code`
- **fragile** — light-planet freight (g ≤ 0.75, ≤ 8 t, 25 % draw) paying ×1.4 that breaks when launched above ≈ 105 px/s · `game_contracts.js` `FRAGILE_G/FRAGILE_TONS/FRAGILE_PAY/FRAGILE_CHANCE`, `gravity_game.js` `FRAGILE_ACCEL` 2.0, `FRAGILE_SPEED` √(2·a·RAIL_M) ≈ 105.8 · `code`
- **deep** — deep-origin freight: ≥ 16 t from a well of g ≥ 2.2, pays +0.6 (×1.6), needs an EMC-3+ rail at its origin · `game_contracts.js` `DEEP_G/DEEP_TONS/DEEP_BONUS` · `code`
- **OBS (observation device)** — the ship part that makes visits report (pay and clear rot); visit/report reach = port orbits × strength (OBS-0 reports nothing, OBS-1 ×1 sells for 0.05, OBS-2 ×2 sells for 18.00), researched 1.5×/2.5× on `CURVE.obs`, cut by interference `×(1 − 0.9·I)` (`REPORT_CUT`), silenced at 0 % condition and by a go-quiet · `orbit_tech.js` `OBS`, `obsReach`, `orbit_science.js` `CURVE`, `game_market.js` `REPORT_CUT` · `code` · `drafts/observation-device-OBS-1.md`
- **colonization kit** — single-use founding cargo: 12 t, 28 cr, needs a larger hold; **found colony** opens a trade port and commercial rail (gravity unchanged, the rail may be too weak to leave) · `orbit_tech.js` `COLONY_KIT` · `code` · `drafts/colonization-found-land.md`
- **fleet (bought ship)** — `buy ship · 30` adds an automatic vessel to the company: shared purse/pads/gear/science, flies itself, ×2 wear, no contracts or research; lost ships are decommissioned, never a company end · `game_career.js` `FLEET_COST` · `code`

## science

- **knowledge hull (hull)** — the convex volume of discovered spec vectors; a point inside pays the base fee, outside pays base + `k·(dist + frontier)` · `orbit_science.js` `createHull`, `previewHull`, `acceptHull` · `code`
- **RU** — normalized research units, the fee's distance unit · `orbit_science.js` · `code`
- **frontier** — the per-axis min/max of the researched range with its own `below`/`above` difficulty weights beyond it (a light engine or leak-tight battery is dearer than the reverse) · `orbit_science.js` `frontierWork`, `CURVE` · `code`
- **spec merit** — absolute-difficulty multiplier over the fee: par ×1.00 at the middle rung (IMP-2, EMC-3, FT-2, BAT-3), ×1.25 per doubling of capability, ÷1.5 per doubling of waste; clamped ×0.35…×2.50 · `orbit_science.js` `MERIT`, `MERIT_MIN`, `MERIT_MAX` · `code`
- **prototype (R#)** — an accepted research point, unlocked as a buildable/refittable record and listed as R1, R2 … per family; at or above a stock rung it also unlocks that stock tier (`career.knownGear`) · `orbit_tech.js` `engineRecord`, `catapultRecord`, `tankRecord`, `batteryRecord` · `code`
- **build cost** — the shop price of a spec: `BUILD_SHARE` (0.08 in code) × the research work from the origin, in cents · `orbit_science.js` `buildCostOf`, `BUILD_SHARE` · `conflict`
- **balance lab** — `balance_lab.html`: the science fee surface with stock ladders plotted, frontier/merit/k sliders and a ladder-gain repricer (`copy table patch`) · `code` · `drafts/bots-and-tools.md` §8.2

## politics & special planets

- **rot (corruption)** — one 0…100 % planet decay (`CORRUPTION_MAX`): 5 % traditional floor (`CORRUPTION_TRADITION`), passive growth 0…0.1/s while uncollected visit profit exceeds 1.00 (full at 3.00, `CORRUPTION_PASSIVE_RATE`), −0.2 per reporting fly-visit (`CORRUPTION_VISIT_DECAY`) and −0.02/s while a reporting ship is landed (`CORRUPTION_REPORT_RATE`); throttles colony growth ×(1 − C/100) · `orbit_econ.js` `CORRUPTION_*`, `game_politics.js` · `code`
- **entrenched corruption** — option adding 10 % of each rot increase to the floor; finishing the medical rebellion resets it · `&pc=1` · `gui_settings.js` `permanentCorruption` · `code`
- **report** — a visit's stamp on the rot clock (`reportStep`): it pays and cools rot, and a bribe or go-quiet removes it ("quiet"); OBS-0 pays nothing and clears nothing · `game_ship.js` report flag, `game_politics.js` `QUIET_MIN`, `gui_tables.js` `QUIET_STRINGS` · `code`
- **go quiet** — take the observation device off while landed on a rotten planet (rot above `QUIET_MIN` 75): that planet reports for no company until its rot is quelled; the device returns to the owned shelf · `game_politics.js` `goQuiet`, `quietRefusal` · `code`
- **bribe** — the rulers pay 2 × the visit's value (collected + regrown) for silence, then rot passes on as if the ship never came, plus 1 + 0.1 × money corruption; the 1.00 floor is a bot's policy · `orbit_econ.js` `BRIBE_VALUE_COEF`, `CORRUPTION_BRIBE_BASE`/`CORRUPTION_BRIBE_SCALE`, `game_politics.js` · `code`
- **arrest** — a seeded roll from 0 (rot ≤ 50) to 0.5 (rot 100) ships the company to the Capital for 120 s with no fee, no reward and medical cargo dropped · `orbit_econ.js` `ARREST_SECONDS`, `game_politics.js` · `code`
- **rebellion** — above `REBEL_START` rot 50, one seeded roll per 60 s epoch (`REBEL_CHECK_SECONDS`) seizes every pad into one shared commercial rail, forbids building, counts as covered for the catapult win and raises the planet's payout towards 4× over 240 s · `orbit_econ.js` `REBEL_*`, `game_politics.js` · `code`
- **pacify (patients, medics)** — a rebellion seeds 8 patients at the Capital's medical slot: half a hold ferries medics out and patients home for 1.0 each; the last patient pacifies the planet (rot → 40, `PACIFY_CORRUPTION_MAX`) · `game_contracts.js` `TASK_MEDIC`, `MEDIC_SLOT` · `code`
- **Capital** — the Empire's special world: −3.00 per entry (`CAPITAL_VISIT_PAY`), free takeoff on its fixed EMC-3, no building, never rots/bribes/rebels; accepting any quest or sport there refunds +3.00 (`CAPITAL_REFUND`) · `gravity_game.js` `CAPITAL_PAD`, `OWNER_CAPITAL` · `code` · `drafts/career-economy.md` §2.4
- **A.R.F.** — the special resort world: pays 0.00, never rots/bribes/rebels, tourist deliveries weight ×2; the acronym is never expanded anywhere, use "the A.R.F. resort" · `gui_tables.js` `ARF_TAG`, `gravity_game.js` `TOURIST_WEIGHT` · `mentioned`

## tasks & sport

- **task board** — the list of offers at a planet: 4 delivery slots + the sport slot + the medic slot · `gravity_game.js` `CAREER.deliverySlots`, `BOARD_SIZE`, `game_contracts.js` · `code`
- **contract** — one accepted offer and the haul it asks for (delivery, patients/medics, sport entry): delivery pays `deliveryBase` 0.5 + `deliveryPerTon` 0.06 · t · (1 + scarcity) · (1 + dist/900), capped at `deliveryMax` 4.50 (the deep +0.6 rides after the cap), offered with `deliverySec` 240 s of life · `gravity_game.js` `CAREER.delivery*`, `game_contracts.js` · `code`
- **leg / cash / credit** — what a landing completes: cash is the money the purse takes (harvest, a delivery reward, patients home), credit only advances a contract (loading, boarding medics) · `gravity_game.js` `LEG_NONE`/`LEG_LOAD`/`LEG_DELIVER`/`LEG_MEDICS`/`LEG_PATIENTS`, `game_contracts.js` `careerLandingFacts` · `code`
- **quest (two-leg)** — a pickup → dropoff plan evaluated through `careerLegPlan` (post-pickup mass, fragile ceiling, fees, wear, deadline); UI: `quest scan`, `plan quest` · `game_legs.js` · `code`
- **sport (race, competition)** — the shared timed event: announce → 0.50 stake (`COMPETE_ENTRY`) into the pool → the gun releases the held barrels → the first qualifying landing takes the pool (a drop or expiry forfeits the stake); length races (`SPORT_LENGTH`) vs max-distance (`SPORT_MAXDIST`, `maxdistShare` 0.5, `EMC · return` or `IMP allowed`); `race` is the name of one kind · `game_sport.js`, `gravity_game.js` `CAREER.competeSpan` · `code`
- **tourist** — a delivery endpoint at the Capital or A.R.F., drawn at 2× weight in 35 % of offers · `game_contracts.js` `TOURIST_WEIGHT`, `TOURIST_CHANCE` · `code`

## companies, bots & helpers

- **company** — one purse, ship, pad network, science hull and task board; YOU plus up to 16 rivals (`+`/`−` add or remove one) · `gui_hud_game.js`, `game_career.js` · `code`
- **YOU / R1 …** — the player rows (mint, violet, rose …); clicking a row selects whose career the panels follow · `gui_hud_game.js` · `code`
- **bot level** — the rival controllers' skill: `off`/`easy`/`normal`/`hard` (hard = 2 rivals + 1-ply lookahead); a live switch keeps the run and changes only the next decision · `&bot=` · `gravity_game.js` `BOTS` · `code`
- **persona (rival character)** — the four rival characters builder / emissary / rocketeer / racer plus the `uniform` benchmark control; they re-rank legal actions only · `&chars=` · `bot_career_persona.js` · `code` · `0.8.2-plan-rival-characters.md`
- **aim helper (`auto-aim`)** — the aim scan buttons: `quick scan` / `scan here` / `tweak best` / `best profit` / `profit + EMC` / `quest scan` / `plan quest`: sliced 34-aim searches priced by the landing factor table, saved into the launch list · `gui_helper.js` · `code`
- **radio assistant (radio-helper, H)** — the in-game assistant card behind `☏ H` (the call button says "open H radio assistant"): launch blockers, a tow offer after two returns to the same planet, authored topic copy over one frozen fact snapshot · `comms_copy.js` `HH_FACTS`, `H_SLOTS`, `comms_facts.js`, `gui_comms.js` · `code` · `0.8.4-plan-helper-dialog.md`, `drafts/helper-dialog/`
- **launch list (launch book, shots tab)** — per-company saved trajectories (auto-saved finished traces, deduped by start + landing + visited systems, 10 kept); the data lives in `game_book.js`, the tab that lists them in `gui_book.js` · `game_book.js` `recordLaunch`, `gui_book.js` · `code`
- **map statistics** — the scoreboard fold plotting profit/time, property, science, distance/time, rot and standing value per company · `gravity_game.js` `STATS_SAMPLES` 256, `gui_hud_game.js` · `code`

## maps, links & settings

- **seat** — one company's planned start: its HQ plus the fair first-flight opening around it · `game_seat_search.js` `prepareCareerStarts`, `game_seat_rank.js`, `game_seat_walk.js`, `game_seat_stats.js` · `code`
- **start mode** — career start flavour: `planet` / `space` / `capital` · `&start=` · `gravity_game.js` `START_MODES` · `code`
- **start gifts** — per-company gift budgets (all / bots / humans, 0…20 cr) drawing 1…3 gifts — engine kits (IMP-1+FT-1 …), science products, the radar — plus the rest as cash; gifted parts are owned, not fitted · `&ga=&gb=&gh=` · `game_science.js` `GIFT`, `GIFT_POOL` · `code` · `drafts/game-options.md`
- **radar** — the HQ facility (6.00, or a start gift) revealing every ship's predicted landing and time to landing; radar bots race those landings · `game_build.js` `RADAR_COST` · `code` · `drafts/radar.md`
- **saved map (saved run, designed field)** — the registries beside the page: `saved_maps.js` (pre-planned openings and captured runs, `?map=` boots one without the fair-start search), `map_fields.js` (designed gravity fields from `map-generator-helper.htm`) · `saved_map.js` `GravityMaps` (`applyField`, `applySeats`), `gui_maps.js` · `code`
- **link codec** — the shareable URL: `seed`, `mode`, `universe`, `players`, `start`, `you`, `bot`, `cheat`, `chars`, `lite`, `src`, `fft`, `pg`, `gs`, `fs`, `ws`, `ps`, `rs`, `ys`, `ht`, `pc`, `af`, `rate`, `speed`, `map`, gift budgets; the view is local-only, not in the URL · `gui_settings.js` `buildShareUrl` · `code`
- **replay / save** — `#game=` shot replay link (re-flown and verified), `GRAVITY_ACTIONS:` compact career replay text, `gravity-career:` full save timeline · `gui_share.js`, `career_actions.js`, `career_replay.js` `PREFIX` · `code`
- **preset** — one of 16 built-in `mode + settings` combinations; the top item `↺ reset default · clear saved` strips URL overrides and clears `localStorage` · `gui_settings.js` · `code`
- **lite** — the lite profile: saved-map boot (no fair-start search), one still backdrop frame, sound and postcards off; never changes the run · `&lite=1` · `gui_lite.js` · `code` · `drafts/lite-version.md`
- **settings registry** — `localStorage` persistence for all viewer/gameplay settings; a URL that names a world overrides gameplay settings for that session only · `gui_settings.js` · `code`
- **cheat** — `communism` (everything free) / `endgame` (all pads top tier, purse 99); cheat runs never complete · `&cheat=` · `gravity_game.js` `CHEATS`, `CAREER.endgamePurse` · `code`

## views, weather & sound

- **view backdrops** — `space` / `field` (pull direction → hue, |g| → lightness) / `potential` (signed φ = −Σμg/r: wells blue, repulsive hills green; a red wash marks a heavy planet's spread) · `gravity_field.js`, `gui_tables.js` `VIEW_MODES` · `code`
- **weather views** — career-only overlay select: `off` / `wear` (the live debris field) / `interference` (the natural field plus jammers cutting OBS reach); display only, never feeds the simulation · `gui_weather.js`, `gui_tables.js` `WEATHER_VIEWS` · `code`
- **space weather** — the general name for the wear and interference effects and their two views · `orbit_weather.js`, `orbit_debris.js`, `gui_weather.js` · `code` · `drafts/prototype/space-weather.md`
- **debris field (wear field)** — a noisy ring field that ages ships in flight: ×(1 + 2·ρ) space wear capped at ρ 2; source planets fill it, holds fade, planets clear around them · `orbit_debris.js` profile, `game_debris.js` `debrisWearAt`, `game_ship.js` `WEAR_DEBRIS_GAIN`/`WEAR_DEBRIS_RHO_CAP` · `code`
- **interference** — the weather factor cutting OBS reach, ×(1 − 0.9·I) (`REPORT_CUT`) down to the landing disc; jammers add on top of the natural field · `orbit_weather.js` `INTERFERENCE`, `game_market.js` `interferenceAt`, `orbit_tech.js` `obsReach` · `code`
- **background trade** — the decorative trade sky: `off` / `port–port line` / `bent` / `flock` (visual only, 0.8.9); the economy keeps running when hidden · `trade_visuals.js` · `code` · `0.8.9-plan-trade-trajectories.md`
- **postcards** — the photo popup on first system entry and on landing (planet type, career scenes) with CSS fallback art · `photo_deck.js` · `code`
- **sound generators** — the four selectable sound engines: **voronoi** (default; point tones / distance pitch presets, distance scale ×0.75), **trajectory synth**, **selected samples**, **classic synths** · `gravity_sound.js`, `gravity_voronoi_sound.js`, `gravity_trajectory_sound.js` · `code` · `drafts/sound-and-photos.md`

## draft-only ideas

Terms defined only in drafts — read their note for meaning; nothing in the game yet.

- **explorer career** — 32-planet career with FFT wrap, half empty worlds, gas atmosphere, auction and hidden map · `drafts/new/adv-explorer-career.md` · `draft`
- **fuel collector** — gas-atmosphere fuel collection in flight, 20–30 cr, 20 % FT-1 fill per fly-through · `drafts/fuel-collector.md` · `draft`
- **ship battery** — a 10× smaller ship battery with a solar variant and an energy-transfer slider · `drafts/new/battery-on-ship.md` · `draft`
- **OBS-0.5 satellite** — a half-power observation satellite · `drafts/new/observation-satellite.md` · `draft`
- **keyboard aim** — a control scheme nobody has specified yet · `drafts/README.md` open list · `draft`
- **player-set pad tax** — a per-pad usage rate the owner sets, with `now / next` shown · `drafts/career-economy.md` §2.2 · `draft`
- **manual takeover** — hand-flying a bought fleet ship · `drafts/career-economy-buy-ships.md` · `draft`
- **science hull as cells** — replacing the convex hull with cells; also per-axis merit re-derivation, three ship tiers vs five pad tiers · `drafts/science-and-ship.md` §4.1 · `draft`
- **competition variations** — `max visits`, `land on an antigravity planet`, the Capital-only start and friends · `drafts/rivals-sport-competitions.md` §5.2 · `draft`
- **start splash** — a storyline splash over the page while seats and precalc grids prepare · `drafts/new/start-splash.md` → `0.8.19-plan-start-splash.md` · `draft`
- **skin** — the visual panel skins prototyped under `prototype/` · `drafts/skin.md` · `draft`

## word list

The rulings behind "canonical word". Each line is a decision to keep, not an
open question — an entry above is titled with the winner.

- **cr** — one abbreviation, never expanded. `README.md`'s stray "credit/credits" is prose, not a second unit.
- **starter purse** — two rules, one word: career 6.00 (`starterGrant`) and tour/money/route 3.00 (`MONEY.purse0`). Keep both, always name the rule.
- **BUILD_SHARE** — 8 % (`orbit_science.js`) is current; `README.md`'s 10 % is stale.
- **EMC ladder** — EMC-1…EMC-5 in the table, EMC-1/2 stock and EMC-3+ researched (a prototype at a rung unlocks the stock tier); drafts that say "EMC-1/2/3" mean the stock/shop tiers. Shop shows no EMC-5 label but a researched rail can go beyond EMC-4.
- **commercial EMC** — always qualify it; bare "EMC" is the rail in general. The code prices it at 1.22 + 1.01/kWh against README/draft 2.00 + 2.50 — code is current.
- **pad / EMC / rail / catapult** — the planet build is the **pad**; its launcher is the **EMC** (use EMC in code, GUI and docs, keep "rail"/"catapult" only where the storyline or help needs to explain the acronym). The radar is an HQ facility, not a pad.
- **HQ vs heavy/light planet** — HQ gravity is the company's *home* band (`HQ_GRAVITY_MAX` 1, the seeded fallback filter, not a pin — HQs, A.R.F. and the Capital start at gravity 1); heavy/light is the *flight* class (can the rail leave with margin; EMC-1/EMC-2/EMC-3 reach) and depends on the near planets' field too, so give it as the class, never as a bare number.
- **launch fee** — bare "launch fee" means the career cost; say "tour fee" for the flat 1.00.
- **exit cost** — one number (`exitCostAt`), one word: exit cost.
- **visit profit** — one accrual (`planetProfit`, `stepHarvest`); stay-pay is only its per-step mode.
- **contract** — the accepted offer and its haul; `task` is the unaccepted board row, `quest` a two-leg plan. Use `contract` for searchability, `quest` only for the two-leg UI.
- **sport** — one event; `race` names only the length-race kind, `competition` is the umbrella in drafts.
- **launch list** — the tab and the saved shots; `launch book` stays as the data's name (`game_book.js`).
- **game clock** — the career clock; "world clock" is confusing next to the trade sky and the animation, so use game clock.
- **rot / corruption** — one decay; UI says `rot`, code says `corruption`. Keep `rot` on the planet pill, print `corruption` wherever the GUI has room.
- **system / planet** — a "system visit" is entering one planet's port orbit; `P#` numbers are planets.
- **space weather** — the general term; `wear`/`debris field` is one effect (jammers add to the natural interference, debris rings add to the wear field).
- **helper** — three different things: the float scans are the **aim helper** (scan buttons), the unused `HELP-*` table is **helper gear**, and the assistant is the **radio assistant (H)**. Rename scan buttons to `auto-aim` when they are next touched.
- **H** — H (shortcut) for *helper*- `radio assistant` in any new copy, keep `☏ H` as the button glyph and `H_SLOTS`/`HH_FACTS` as code names.
- **fair start** — one `game_opening.js` feature; `opening` is its internal name, `composition` the seat statistics in `game_seat_rank.js` `compositionCounts`/`startComposition`.
- **saved map** — the registry of planned starts and captured runs (`saved_maps.js`): one entry is a `saved map`, a captured career inside it a `saved run`, a gravity field from `map_fields.js` a `designed field`. Never `start map`.

## storyline terms

non related to gameplay, no need to explain unless storyline

## problem terms

### not defined anywhere

### conflicting definitions

- **commercial EMC fee** — `README.md` and `drafts/career-economy.md` §2.1 say 2.00 + 2.50 per kWh (2.27 slowest → 4.54 full); `game_network.js` computes 1.22 + 1.01 per kWh (min ≈ 1.33) as `COMMERCIAL_BASE_SHARE` 0.4…0.9 of the EMC-1 build cost. `drafts/new/balance.md` says the calibration is pending in `0.8.3` — treat the code value as current.
- **BUILD_SHARE** — `README.md` says 10 % of the research work; `orbit_science.js` `BUILD_SHARE = 0.08` (8 %).
- **OBS ids** — `drafts/observation-device-OBS-1.md` prices "OBS-1.5 / OBS-2.5" devices; `orbit_tech.js` `OBS` keeps ids OBS-0/1/2 and expresses those strengths as researched values (1.5×/2.5× via `orbit_science.js` `CURVE.obs`).

### overlapping meaning

- **pad / EMC / rail / catapult** — the planet build (pad), its launcher (rail/EMC), the gear kind (`KIND_CATAPULT`) and its ids (EMC-*): settled in the word list, sweep leftover copy as files are touched.
- **heavy planet (design) vs heavy (view) vs empty world** — `market.heavy` marks the *drawn* wells, which is every empty world; the start composition's heavy class is the EMC-1-can't-leave test; the potential view's red starts at `HEAVY_G` 2. Three uses of one word, keep the qualifier in the sentence ("heavy-marked", "heavy class", "painted heavy").
- **trajectory horizon** — one word for the aim preview slider (5…60 s) and for each rule's trace cap (120/240/1800 s): always say "the horizon slider" or name the rule.
- **helper scans / helper gear / H** — see the word list.
- **fair start / opening / seat search / composition** — one feature, three internal names; "fair start" is the word for all of it.
- **saved map / start map / saved run / designed field** — `saved_maps.js` and `map_fields.js` records; see the word list for which word fits which record.
