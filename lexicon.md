# lexicon — project glossary

Fast lookup of project terms without reading the whole code and drafts. One line
per term: **canonical term (aliases)** — definition · values/unit · defining
`file` `IDENTIFIER` · status · dedicated docs. Identifiers in `backticks` are
exact grep targets; `*` marks a whole cited family. Values describe the current
code unless the status says otherwise.

Use the canonical term in new code, GUI and docs; aliases stay search targets.
Acronyms are expanded in their entry. Settled naming rulings live in the
canonical entries, not in a second word list.

Status: `code` (defined in the current code) · `draft` (defined only in a design
document) · `mentioned` (used without a definition) · `conflict` (sources
disagree; see [problem terms](#problem-terms)).

[world map & flight](#world-map--flight) · [planets & gravity](#planets--gravity) · [clocks](#clocks) ·
[money](#money) · [pads & gear](#pads--gear) · [ship & wear](#ship--wear) · [science](#science) ·
[politics & special planets](#politics--special-planets) · [tasks & sport](#tasks--sport) ·
[companies & bots](#companies--bots) · [helpers](#helpers) · [maps, links & settings](#maps-links--settings) ·
[views, weather & sound](#views-weather--sound) · [draft-only ideas](#draft-only-ideas) · [problem terms](#problem-terms)

## world map & flight

- **seed** — the world-generation key; the same seed and settings recreate the world · `?seed=` · `planet_gravity.js` `gravity`, `orbit_world.js` `create`, `seedRandom` · `code`
- **universe** — the planet roster of a world · default 26 (16 in career), 104/64 with periodic FFT, cap 192 · `orbit_world.js` `DEFAULT_PLANETS`, `CLASSIC_CAREER_PLANETS`, `PERIODIC_DEFAULT_PLANETS`, `PERIODIC_CAREER_PLANETS`, `PLANETS` · `code`
- **planet field** — the 1600×1000 px area the planets are placed in · `orbit_world.js` `WORLD_W`, `WORLD_H` · `code`
- **play area** — the planet field plus the margin a flight may cross, ending at the 1.5× boundary · 2400×1500 px · `orbit_world.js` `AREA_SCALE` · `code`
- **gravity scale (g field)** — system-wide gravity multiplier · ×0…×9, default ×1 · `&gs=` · `gravity_game.js` `EXPERIMENT.gravityMin`/`gravityMax`, `gravity_sim.js` `setScales` · `code`
- **force scale (catapult ×)** — rail-force multiplier; it scales every tier's speed cap and the drag range · ×0.25…×3, default ×1 · `&fs=` · `gravity_game.js` `EXPERIMENT.forceMin`/`forceMax` · `code`
- **trajectory horizon** — how far ahead a trace is computed · aim slider 5…60 s (default 60); `FLY_HORIZON` 240 caps a flight trace, rule caps 120/240/1800 s · `gravity_sim.js` `HORIZON`, `FLY_HORIZON`, `gui_settings.js` `horizon`, `gravity_game.js` `RULES` · `code`
- **DT (physics step)** — one simulation step · 1/120 game second · `gravity_sim.js` `DT` · `code`
- **aim snap** — the launch grid a dragged aim snaps to · angle 2⁻²⁰ turn, speed 2⁻¹⁰ px/s · `gravity_game.js` `ANGLE_STEPS` 2²⁰, `SPEED_STEPS` 2¹⁰, `angleUnits` · `code`
- **launch speed** — the ship's speed when an EMC fires · minimum 30 px/s; career drag maps to the actual pad cap (no artificial global maximum), while non-career controls use 320 px/s · drag grip 240 px · `gravity_sim.js` `SPEED_MIN`, `SPEED_MAX`, `GRIP_MAX` · `code`
- **port** — a moving station on a planet's orbit ellipse; with `src=ports` it is also a gravity source · `gravity_game.js` `SRC_PLANETS`/`SRC_PORTS`, `orbit_sim.js` `planetXAt` · `code`
- **system visit** — entering a planet's port-orbit ellipse marks that system visited; visit rings persist across hops · fitted OBS widens the ellipse and interference shrinks it · `gravity_sim.js` `markSystemsAt`, `addVisits`, `setObsReach`, `game_market.js` `advanceReportRange`, `REPORT_CUT` · `code`
- **gravity assist** — a close pass by a gravity source bends the path with no engine burn; moving ports can bend it too when `src=ports` · `gravity_sim.js` `fieldAt`, `stepOne` · `code`
- **periodic FFT (Fast Fourier Transform)** — borderless 3200×2000 px torus whose static gravity is solved on a 512×256 radix-2 FFT grid · default roster ×4 (26→104, career 16→64), well strength ×0.50, cap 192; unavailable in `route` · `&fft=1` · `orbit_world.js` `PERIODIC_WORLD_W`/`PERIODIC_WORLD_H`, `gravity_fft.js` `PERIODIC_STRENGTH`, `gridFor`, `gui_settings.js` `periodic` · `code`
- **endless topology** — unbounded 1024-unit chunk lattice; each 16×16-chunk root region has a stable seed-derived mass hierarchy and a fixed uniform-background reference density · deterministic generation, converged density-contrast gravity, a visible/flyable roster that slides across chunk seams, held far-field live gravity, stable index-to-id remapping and compact run saves are in the free-fly practice; endless careers/economy and long-distance rebasing remain open · `endless_world.js` `root`, `chunk`, `node`, `REFERENCE_DENSITY`, `rootField`, `createFieldQuery`; `gravity_sim.js` `fieldAtEndless`, `ENDLESS_GRAVITY_SCALE`; `gui_world.js` `applyEndlessWorld`, `buildEndlessPlanets`, `remapEndlessIdentities`; `gui_practice.js` `onPracticeEndlessChange` · `code` · `0.8.25-plan-endless-map.md`
- **precalc field (precalculated gravity field)** — classic direct-sum force-grid snapshots that accelerate gravity at fixed planet positions · default off; while it builds, the clock and every launch block · `&pg=1` · `gravity_grid.js`, `gravity_sim.js` `preparePrecalc`, `setPrecalc`, `tryReadyPrecalc`, `gui_frame.js` `pumpPrecalc` · `code` · `0.8.10-plan-precalculated-field.md`
- **lab** — free-play mode with an editable gravity field and no scoring clock · per-body gravity −2…+5 · `gui_tables.js` `PLAY_LAB`, `gui_view.js` `setBodyStrength` · `code`
- **tour** — standalone mode: visit every system before the flight cap · 120 s per shot · `gravity_game.js` `RULE_TOUR`, `CAP_SECONDS` · `code`
- **route** — standalone mode: deterministic longest-trajectory planner, the ship does not launch · 1800 s cap · `gravity_game.js` `RULE_ROUTE`, `ROUTE_SECONDS` · `code`
- **money** — standalone mode scored by purse with a fixed shot budget · 10 shots, 120 s per shot · `gravity_game.js` `RULE_MONEY`, `MONEY_SHOTS` · `code`
- **career** — the shared catapult-network mode: companies, ships, science, tasks and a continuous game clock · **no flight time cap**: a hull flies until it lands, burns up, leaves the field or is aborted (the 120 s `CAP_SECONDS` is only the preview horizon) · `gravity_game.js` `RULE_CAREER`, `RULES` · `code`
- **Explorer career (careerAdv)** — explorer career mode on a 32-body periodic FFT torus with ~10 % 5g lone stars (`STAR_GRAVITY`), ~50 % uninhabited empty worlds, ~10 % gas-atmosphere worlds, natural planet gravity, and a Capital auction opening (`hq = -1`, `9.12` cr = `3 × EMC-1`) · `&er=1` toggles the explorer roster inside classic `career` · `gravity_game.js` `RULE_CAREER_ADV`, `OWNER_STAR`, `explorer_roster.js` `derive`, `BODY_COUNT` · `code` · `0.8.21-plan-explorer-career.md`
- **maxdist-emc** — one-shot distance trial that must return to the start planet without impulse help · 4800×1000 px strip, 78 planets, 240 s · `gravity_game.js` `RULE_MAXDIST_EMC`, `MAXDIST_W`, `MAXDIST_H`, `MAXDIST_PLANETS`, `MAXDIST_SECONDS` · `code`
- **maxdist-imp** — one-shot distance trial with one impulse burn; landing anywhere counts · same strip and 240 s cap · `gravity_game.js` `RULE_MAXDIST_IMP`, `MAXDIST_SECONDS` · `code`

## planets & gravity

- **gravity (g)** — a planet's seeded pull; negative values repel · −1…+5 in 0.05 steps, middle-band bias, heavy tail stretched from 3.5 to +5; empty worlds draw +1.5…+5; lab-editable −2…5 · `planet_gravity.js` `MIN`, `MAX`, `STEPS`, `BODY_MAX`, `EMPTY_MIN` · `code`
- **light planet** — a settled, non-special planet from which EMC-1 + BAT-1 can reach another world at no more than 75 % of its speed cap · `game_opening.js` `openingStarterCanExit`, `exitSpeedHasMargin`, `game_seat_rank.js` `compositionExitSpeed` · `code`
- **heavy class (heavy planet)** — a settled, non-special planet from which EMC-1 + BAT-1 cannot reach another world at all · `game_seat_rank.js` `compositionCounts` · `code`
- **heavyEmc2 / heavyEmc3** — heavy subclasses a stronger pad can still leave: EMC-2, or EMC-3, with its matching battery reaches another world with margin · `game_seat_rank.js` `compositionExitSpeed` · `code`
- **heavy-marked planet** — the `market.heavy` flag kept on an empty world's +1.5…+5 gravity draw, even after founding · not a flight class · `game_market.js` `deriveEmptyWorlds`, `careerGravity` · `code`
- **fair start (opening)** — joint planning of company HQs and first flights · weakest seat earns ≥ 0.55 of the best's first-flight pay and each company gets an unclaimed starter-exitable landing; composition probes exits at 75 % and 100 % power · `game_opening.js` `OPENING_FAIR_RATIO`, `OPENING_EXIT_FRACTIONS`, `game_seat_search.js` `prepareCareerStarts` · `conflict` · `drafts/map-fair-start-modes.md`
- **HQ (headquarters)** — a company's home planet · `HQ_GRAVITY_MAX` 1 is a fallback candidate filter the search relaxes, not a pinned gravity value · `game_opening.js` `HQ_GRAVITY_MAX`, `pickFairHq` · `code`
- **empty world (uninhabited world)** — a planet with no payout and no rail until a colony kit founds one · ≈20 % of a run, 3 of 16 in standard career; never the Capital or A.R.F.; gravity +1.5…+5 · `game_market.js` `deriveEmptyWorlds`, `emptyCountFor`, `planet_gravity.js` `EMPTY_MIN` · `code` · `drafts/colonization-found-land.md`
- **jammer** — a planet device that adds to natural interference and cuts OBS reach · rolled each 60 s while rot > 50, `JAMMER_CHANCE` 0.10 · `game_politics.js` `JAMMER_LINE`, `JAMMER_CHANCE`, `game_market.js` `jammerAt`, `interferenceAt` · `code`

## clocks

- **game second** — the time unit for flights, boards, barrels, arrests, pads and politics · `gravity_sim.js` `gameSeconds`, `padSeconds`, `padMinutes`, `tradeMinutes`, `stepsForGameSeconds`, `wallSeconds` · `code`
- **pace (play ×N)** — playback speed in game seconds per real second · ×0.25…×32; career opens at ×4 · `gui_tables.js` `PLAY_SPEEDS`, `PLAY_INDEX_CAREER` · `code`
- **game clock (world clock)** — the career's shared clock; it pauses for player holds and, by default, at each landing · `gui_game.js` `stepCareerGame`, `game_flight.js` `careerAdvance` · `code`
- **orbit rate** — trade minutes per game second; it moves the trade sky and the moving ports · 0.125…12; `?rate=` in career/shared links, `?speed=` otherwise · `gravity_game.js` `RATE_MIN`/`RATE_MAX`, `gravity_sim.js` `tradeMinutes`, `gui_settings.js` `tradeSpeed` · `code`
- **pad second** — the solar recharge clock · 30 pad seconds per game second · `gravity_sim.js` `SUN_SEC_PER_GAME_SEC` · `code`
- **wait** — fast-forward control · 60 game seconds = 1800 pad seconds, eased over a nominal 2 real seconds; while the auction opening holds it fast-forwards the **auction** clock to the next lot event instead (`wait · auction`, career clock stays 0) · `gravity_sim.js` `WAIT_SEC`, `WAIT_PAD_SEC`, `gui_tables.js` `CAREER_WAIT_MS`, `gui_auction.js` `auctionWait` · `code` · `0.8.21-plan-explorer-career.md` §3
- **colony year** — the colony economy's growth unit · 0.25 colony years per integration step · `orbit_econ.js` `BASE_DT` · `code`
- **auction clock (auction tick)** — the planet rights auction's integer time · 480 ticks per auction second: real seconds during the opening (career clock held at 0), one tick per career step after it (60 s = 240 game s) · `game_auction.js` `AUCTION_TICKS_PER_SEC`, `stepAuction`, `clockTicks`, `auctionNextEventTicks`; `gui_game.js` `advanceCareerWorld`; `gui_auction.js` `auctionWait` · `code` · `0.8.21-plan-explorer-career.md` §3

## money

- **cr (credits)** — the money unit of purses, prices and rewards; the abbreviation is not expanded · `round2` is the cent-rounding helper and `price` applies the communism cheat · `gravity_game.js` `round2`, `price` · `code`
- **purse** — a company's cash · standalone base 3.00 cr (presets 2/3/6), career planet start 6.00 cr with +15/+10 cr for space/Capital starts · `gravity_game.js` `MONEY.purse0`, `PURSE_PRESETS`, `game_career.js` `SPACE_START_BONUS`, `CAPITAL_START_BONUS`, `orbit_tech.js` `starterGrant` · `code`
- **visit profit (harvest, fly-visit payout)** — value an unvisited system accrues and its first reported encounter collects · after 40 s (`initSec`) it grows at 0.009375 cr/s toward a 4.00 cr cap; the Capital pays 3.00 cr, A.R.F. 0 · `gravity_game.js` `MONEY`, `game_market.js` `planetProfit`, `stepHarvest` · `code`
- **stay-pay** — optional collection of visit profit that keeps regrowing while the ship stays inside a system · `&ht=1` · `game_market.js` `harvestStay`, `setHarvestMode` · `code`
- **launch fee** — the career cost of firing: own battery charge, guest usage tax or the commercial fee (the Capital is free); tour/money/maxdist charge a flat 1.00 cr · `gravity_game.js` `MONEY.cost`, `game_network.js` `launchFee` · `code`
- **commercial EMC** — the neutral fallback rail on a settled planet; it never claims the planet · stock `EMC-1 + SP-1 + BAT-1`: 1.22 cr + 1.01 cr per shot kWh, minimum ≈1.33 cr · `game_network.js` `COMMERCIAL_BASE`, `COMMERCIAL_KWH`, `commercialMinFee` · `conflict`
- **random commercial rails (`rc`)** — a game setting that rolls every planet's commercial rail from the seed: stock `EMC-1/2/3` + `SP-x` + `BAT-x`, fully charged, rented at `0.4 × build + 0.5 × build / capacity × kWh`, capped at `0.9 × build` · default off, on in `career · free-fly practice`; `&rc=1` · `game_network.js` `commercialPadRecord`, `commercialPrice`, `setRandomCommercial`, `galaxy.commercialPads` · `code`
- **credit mode (`nb`)** — a game setting: with it on, money never blocks a purchase, fee, repair, auction bid, fuel buy or evacuation; costs are charged to the purse even when that makes it negative. `canPay` (`gravity_game.js`) is the shared purchase gate; projected cash checks in contracts and route planning also defer affordability to credit mode. Physical and ship-state limits remain (for example, a worn hull still needs repair before it can fly) · default off, on in `career · free-fly practice`; `&nb=1` · `game_network.js` `setNegativeBalanceLaunch` · `code`
- **endless explorer** — eastbound pilot for the YOU bot in endless free fly; forecasts gas gain, drag, core clearance and exit speed before each impulse · IMP-3 default or IMP-2 hard, FC-1, half an FT-2; fuel-world slider 0…20% by stable planet ID · `gui_settings.js` `ENDLESS_EXPLORER`; `gui_practice.js` `explorerBurn`; `gui_world.js` `deriveEndlessGas` · `code` · `experiments/endless_explorer_test.js`
- **free fly practice** — a `career` profile with one company, no rivals, no tasks, politics, research or end state, free refits, and the ordinary flight law; the hull always comes home, so a practice never strands or ends · optional speed-scaled wear (`fwear=1`) in the practice panel; endless practice starts with IMP-e2/e3, FT-e3, FC-1 and RD-3 · `gravity_game.js` `setFreeFly`/`freeFlyOn`, `game_career.js` `startFreeFly`, `gui_settings.js` `PRESETS`, `gui_practice.js` (`#freeflyPanel`) · `code` · bounded practice retains its half-full FT-2 fit; endless opens full on the reinforced FT-e3 · `archive/0.8.22-freefly-plan.md` · `0.8.28-plan-speed-wear-repair-gear.md`
- **practice panel (`#freeflyPanel`)** — its own panel at the top of the left HUD stack (foldable, fold remembered), above the career drawer: the knobs are in front of the player instead of below the fold of a folded right drawer. The sky knobs (`far` radius ×, `fad` density ×, `fgw` gas worlds, `faa` all atmospheres, `fst` stars) are all live: a radius or gas-world edit re-derives the gas roster and pushes both disc sets into every sim, so the field changes around the flight in progress and a knob never restarts the run · `gui_practice.js` `practiceGeometryChanged`, `gui_world.js` `pushWorldAtmosphere`, `game_market.js` `derivePracticeGas` · `code`
- **practice IMP/FT scalars (`fim`, `ftc`)** — the draft's *"slider to adjust IMP-x power and FT-x capacity"*: `ffImpPower` ×0.2…2 scales the fitted engine's thrust and exhaust speed, `ffTankCap` ×0.2…4 scales the fitted tank's capacity and its own empty mass, both applied to the hull the flight and the prediction read. The stock part is kept as `base` beside the tuned copy, so a second edit re-tunes from the ladder value instead of compounding; leaving the profile restores the stock ladder · `gui_practice.js` `applyPracticeScalars`, `game_career.js` `applyPracticeFit` · `code`
- **practice precalc switch (`fpc`)** — the practice's own *"pre-calculate gravity field"* checkbox: it installs `GravitySim.setPrecalc` on the practice's live sim and drains the build once at the switch, so the next frame is not gated. The torus has no grid anywhere, so the box is dim there and a career start drops the grid with the rest of the profile · `gui_practice.js` `applyPracticePrecalc` · `code`
- **practice return** — a practice flight that ends without a landing comes home: the hull is put back on the home planet (`career.at = career.hq`), sound, landed and on the practice ration (half a tank), with the collector kept; there is no resume-in-place and no stay-where-it-stopped — a practice return is the same home return an evacuation gives a career, and nothing else · `game_flight.js` `practiceReturn`, `game_career.js` `practiceHomeReturn` · `code`
- **usage tax** — a guest's payment to the pad owner · 1.00 cr × shot kWh × rail tier · `gravity_game.js` `CAREER.taxPerKwh`, `game_network.js` `launchFee` · `code`
- **exit cost** — the least cash needed to leave a planet: a usable rail, building one, or evacuation · an empty world needs the tow · `game_network.js` `exitCostAt` · `code`
- **evacuation (evacuate, tow)** — paid transport to the HQ, or to the Capital when there is no HQ · fare up to 6.00 cr over 9.6 s at full fare down to 192 s free, in game seconds · `gravity_game.js` `CAREER.evacFee`/`evacFullSeconds`/`evacFreeSeconds`, `game_ship.js` `evacTarget`, `evacuationCost`/`evacuationSeconds` · `code`
- **fuel** — tank propellant for impulse burns · 20 kg per kWh drawn from your own unreserved pad charge, or 10 kg purchase steps at 0.08 cr/kg · `game_ship.js` `FUEL_KG_PER_KWH`, `FUEL_PRICE`, `produceFuel`, `gravity_game.js` `FUEL_BUY_STEP` · `code`
- **balance knobs** — experimental multipliers carried on links · gravity `gs`, force `fs`, space wear `ws`, pads `ps`, rot `rs`, pay `ys` · `gravity_game.js` `EXPERIMENT`, `game_ship.js` `setPadScale`, `setRotScale`, `setPayScale` · `code` · `archive/0.7.42-plan-balance-knobs.md`

## pads & gear

- **EMC (electromagnetic catapult; rail, catapult)** — the launch rail, and the canonical name for it; building one claims its planet · EMC-1…EMC-5, `maxForce` 15/90/135/165/180 kN, `efficiency` 0.62…0.88, build 3.04…22.19 cr · `orbit_tech.js` `CATAPULTS`, `KIND_CATAPULT`, `game_network.js` `claimOwner` · `code` · `drafts/career-economy.md` §2.3
- **pad (planet pad)** — a planet's EMC, solar panel and battery; the battery holds the charge and the radar is a separate HQ facility · `game_network.js` `padAt`, `padOwner` · `code`
- **commercial pad** — the neutral EMC-1 + SP-1 + BAT-1 fallback pad · `gravity_game.js` `COMMERCIAL_PAD`, `OWNER_COMMERCIAL` · `code`
- **claim** — ownership of a whole planet, gained by building an EMC; the commercial choice never claims · `game_network.js` `claimOwner` · `code`
- **EMC unlocking** — stock EMC-1/2 start known; EMC-3 and up need research, and a prototype at or above a rung unlocks that stock tier · `communism` unlocks all · `game_build.js` `gearKnown` · `code`
- **panel (SP, solar panel)** — solar charger SP-1…SP-4 · power 1.0/3.8/8.0/14.0 kW, build 0.40…11.74 cr · `orbit_tech.js` `PANELS`, `solarCharge` · `code`
- **battery (BAT, pad battery)** — pad energy storage BAT-1…BAT-5 · capacity 1.5…16 kWh, leak 0.001…0.0003 per pad minute, build 0.23…9.38 cr · `orbit_tech.js` `BATTERIES`, `batteryLeak` · `code`
- **turret (barrel)** — the pad's rotating aim queue; a queued launch waits for the barrel to line up · one turn every 2…5 game seconds · `gravity_game.js` `CAREER.turretMinSec`/`turretSpanSec`, `game_network.js` `turretPeriod` · `code`
- **pad cap** — the fastest shot speed the pad's available charge and rail can fire for the current ship load · px/s; career launch aims use this physical ceiling without the former 320 px/s world clamp, while non-career input retains its 320 px/s range · `orbit_tech.js` `speedLimit`, `game_network.js` `padLift`, `gravity_sim.js` `speedLimit` · `code`
- **rail line** — the shared pad-state readout and single launch-block reason used by the page and the bot log · `game_network.js` `railText`, `railBlock`, `launchBlock` · `code`
- **tech tables** — the GUI lookup copy of the game's gear tables; the authoritative records are `orbit_tech.js` `TABLES` · `gui_tables.js` `TECH_TABLES` · `code`

## ship & wear

- **condition** — ship health, 100 % new and 0 % worn out · at 0 % the ship cannot report, launch or burn; evacuation still works · `game_ship.js` `setShipCondition`, `careerShipUsable` · `code`
- **wear** — condition loss from flight and service · ordinary career: 1 %/game s in space, 10 %/landing, up to 50 % at 2.0 m/s² rail acceleration, 10 %/200 px/s impulse Δv; loss scales inversely with hull strength and bought ships wear ×2 · free-fly speed wear is opt-in and multiplies space damage by `1 + (v / 50)^4`; launch, impulse and landing costs keep their existing laws · `game_ship.js` `WEAR_SPACE`, `WEAR_LANDING`, `WEAR_EMC`, `WEAR_EMC_MAX`, `WEAR_IMP`, `WEAR_IMP_DV`, `WEAR_FLEET`, `WEAR_HULL_REF`, `speedWearMultiplier`, `wearFactor` · `code` · `0.8.28-plan-speed-wear-repair-gear.md`
- **repair drone (RD-1/2/3)** — fitted ship equipment: repairs 2/4/4 hull-strength points per flight second, consumes fuel only for repair applied, RD-3 uses half the fuel per point of RD-2 · 10/20/30 cr; free in free-fly refits · `orbit_tech.js` `REPAIR_DRONES`; `game_build.js` `fitRepairDrone`; `game_ship.js` `repairDroneAdvance` · `code` · `drafts/ship-equipment.md`
- **reinforced endless tank (FT-e2/e3)** — free-fly-endless-only FT records with FT-2/FT-3 capacity and mass and +400 hull strength points · `orbit_tech.js` `ENDLESS_TANKS`; enabled only in the endless practice tank row · `code` · `0.8.28-plan-speed-wear-repair-gear.md`
- **space wear scale (`ws`)** — multiplier on space ageing only · ×0…×3; launch, landing and impulse wear are unchanged · `&ws=` · `game_ship.js` `setSpaceWearScale`, `gravity_game.js` `EXPERIMENT.spaceWearMin`/`spaceWearMax` · `code`
- **repair** — full service while landed · 2.00 cr per whole condition, so 0.56 cr from 72 %; an unaffordable worn-out ship ends the company · `game_ship.js` `WEAR_REPAIR_COST`, `repairCost`, `repairCareer` · `code`
- **ship parts** — refittable HOLD (cargo hold), IMP (impulse engine) and FT (fuel tank) ladders · HOLD-0/8/24 hold 0/8/24 t, build 0/0.76/3.08 cr; IMP-1…3 thrust 12/32/48 kN with `isp` 260/1200/2000 s; FT-0…3 hold 0/40/90/160 kg; endless practice additionally offers IMP-e2/e3 and reinforced FT-e2/e3 · `orbit_tech.js` `HOLDS`, `ENGINES`, `ENDLESS_ENGINES`, `TANKS`, `ENDLESS_TANKS`, `refitMass` · `code`
- **impulse burn (Δv burn)** — a paused-flight velocity change limited by tank fuel and thrust · rocket-equation Δv in px/s; fuel priced at 0.08 cr/kg · `orbit_tech.js` `impulseDeltaV`, `impulseFuel`, `burnLimit`, `game_flight.js` `careerBurn` · `code`
- **fragile (fragile freight)** — light-planet freight that breaks on a fast loaded launch · g ≤ 0.75, load ≤ 8 t, `FRAGILE_CHANCE` 0.25 of eligible offers, pay ×1.4, safe speed ≈105.8 px/s · `game_contracts.js` `FRAGILE_G`, `FRAGILE_TONS`, `FRAGILE_PAY`, `FRAGILE_CHANCE`, `gravity_game.js` `FRAGILE_SPEED` · `code`
- **deep freight** — a heavy delivery from a deep origin well · load ≥ 16 t and g ≥ 2.2; adds 60 % after the ordinary delivery cap · `game_contracts.js` `DEEP_G`, `DEEP_TONS`, `DEEP_BONUS` · `code`
- **OBS (observation device)** — the ship part that enables reports, visit payout and rot cooling · OBS-0/1/2 strength 0/1/2, build 0/0.05/18.00 cr; researched strength reaches 2.5; reach is port orbits × strength, cut by interference ×(1 − 0.9·I) · `orbit_tech.js` `OBS`, `obsReach`, `orbit_science.js` `CURVE.obs`, `game_market.js` `REPORT_CUT` · `conflict` · `drafts/observation-device-OBS-1.md`
- **colonization kit** — single-use cargo that founds a colony on an empty world · 12 t, 28 cr, needs HOLD-24; founding opens a port and a commercial rail without changing gravity · `orbit_tech.js` `COLONY_KIT`, `game_build.js` `buyColonyKit`, `foundColony` · `code` · `drafts/colonization-found-land.md`
- **fleet (bought ship, fleet ship)** — an autonomous company vessel sharing purse, pads, gear and science · 30 cr; wears ×2 and cannot take contracts, build, research, found or race · `game_career.js` `FLEET_COST`, `buyFleetShip`, `bot_career_loop.js` `attachFleet`, `game_ship.js` `WEAR_FLEET` · `code`

## science

- **knowledge hull (hull, knowledge volume)** — the convex volume of discovered design vectors · inside pays the base fee; outside adds distance and frontier work · `orbit_science.js` `createHull`, `previewHull`, `acceptHull`, `BASE_PRICE`, `TIER_SCALE` · `code`
- **RU (research unit)** — the normalized unit for science distance and work · `orbit_science.js` `METRIC_SCALE`, `normalizedParams`, `frontierWork` · `code`
- **frontier** — per-axis researched min/max with a directional `below`/`above` difficulty beyond it · `orbit_science.js` `frontierWork`, `FRONTIER` · `code`
- **spec merit** — absolute-difficulty multiplier over the science fee · par ×1.00, ×1.25 per capability doubling, ÷1.5 per waste doubling, clamped ×0.35…×2.50 · `orbit_science.js` `MERIT`, `MERIT_MIN`, `MERIT_MAX` · `code`
- **prototype (R#)** — an accepted research point recorded as a buildable, refittable spec · listed R1, R2 … per family; reaching a stock rung also unlocks that tier · `game_science.js` `researchPoint`, `unlockPrototype`, `orbit_tech.js` `TABLES` · `code`
- **build cost** — the shop price of a spec in cr · ordinary specs cost `BUILD_SHARE` 0.08 × research work; the OBS curve uses `CURVE.obs` × fee · `orbit_science.js` `buildCostOf`, `BUILD_SHARE`, `CURVE`, `curveFee` · `conflict`
- **balance lab** — the standalone science-fee and gear-ladder repricing tool · `balance_lab.html` `buildBlock`, `ladderBlock` · `code` · `drafts/bots-and-tools.md` §8.2

## politics & special planets

- **rot (corruption)** — planet decay from 0…100 % · 5 % traditional floor; passive growth 0…0.1/s as uncollected visit profit passes 1.00…3.00 cr; a reporting fly-visit cools −0.2, a landed report −0.02/s; colony growth ×(1 − C/100) · `orbit_econ.js` `CORRUPTION_MAX`, `CORRUPTION_TRADITION`, `CORRUPTION_PASSIVE_RATE`, `CORRUPTION_PROFIT_START`, `CORRUPTION_VISIT_DECAY`, `CORRUPTION_REPORT_RATE`, `game_politics.js` · `code`
- **entrenched corruption** — option that adds 10 % of each rot increase to the permanent floor · `&pc=1`; finishing the medical mission resets the floor to 5 % · `gui_settings.js` `permanentCorruption`, `game_politics.js` `raiseCorruption`, `pacifyPlanet` · `code`
- **report** — a visit's stamp on the rot clock: it pays and cools rot, a bribe rewinds it, and go-quiet silences future reports · `game_ship.js` `ledger.reports`, `game_market.js` `stampReport`, `game_politics.js` `acceptBribe`, `goQuiet` · `code`
- **go quiet** — removing the fitted OBS while landed on a rotten planet · needs rot > 75 (`QUIET_MIN`); the planet reports for no company until quelled, and the device returns to the owned shelf · `game_politics.js` `goQuiet`, `quietRefusal` · `code`
- **bribe** — rulers pay for silence and restore the pre-visit rot clock · 2 × (collected + regrown) visit value, minimum 1.00 cr; adds 1 + 0.10 × bribe rot; may cause arrest · `orbit_econ.js` `BRIBE_VALUE_COEF`, `BRIBE_MIN`, `CORRUPTION_BRIBE_BASE`, `CORRUPTION_BRIBE_SCALE`, `game_politics.js` `bribeAmount`, `acceptBribe` · `code`
- **arrest** — seeded transport to the Capital on a political roll · chance 0 at rot ≤ 50 rising to 0.5 at 100; 120 s, no fee or reward, medical cargo dropped · `orbit_econ.js` `ARREST_SECONDS`, `game_politics.js` `arrestCareer` · `code`
- **rebellion** — high-rot seizure of every pad into one shared commercial rail · rolled each 60 s above rot 50; building is barred and the payout ramps toward ×4 over 240 s · `orbit_econ.js` `REBEL_START`, `REBEL_CHECK_SECONDS`, `FLYBY_MAX`, `FLYBY_RAMP_SECONDS`, `game_politics.js` `seizePlanet` · `code`
- **pacify (medical mission, patients, medics)** — the medical mission that ends a rebellion · 8 patients; half the free hold carries medics, each patient pays 2.00 cr on the way home, and the last caps rot at 40 · `gravity_game.js` `TASK_MEDIC`, `MEDIC_SLOT`, `game_contracts.js` `medicLoad`, `orbit_econ.js` `MEDIC_PATIENTS`, `MEDIC_REWARD_PER_PATIENT`, `PACIFY_CORRUPTION_MAX` · `code`
- **Capital** — the Empire's special world · entry −3.00 cr, free takeoff on its fixed EMC-3, no building, never rots, bribes or rebels; accepting any board offer there refunds 3.00 cr · `gravity_game.js` `CAPITAL_PAD`, `OWNER_CAPITAL`, `CAPITAL_VISIT_PAY`, `CAPITAL_REFUND`, `game_contracts.js` `grantCapitalRefund` · `code` · `drafts/career-economy.md` §2.4
- **A.R.F.** — the special resort world; its acronym is not expanded · pays 0.00 cr, never rots, bribes or rebels, and tourist deliveries to it weigh ×2 · `gui_tables.js` `ARF_TAG`, `orbit_world.js` `KIND_ARF`, `gravity_game.js` `TOURIST_WEIGHT` · `code`

## tasks & sport

- **task board** — a company's offer slots for the current planet · 4 delivery slots + 1 sport slot + 1 medic slot · `gravity_game.js` `CAREER.deliverySlots`, `BOARD_SIZE`, `COMPETE_SLOT`, `MEDIC_SLOT` · `code`
- **task (offer)** — an unaccepted board row · `gravity_game.js` `TASK_OFFERED`, `game_contracts.js` · `code`
- **contract** — an accepted offer and the haul it requires · delivery 0.5 cr + 0.06 cr/t × (1 + scarcity) × (1 + min(distance, 900 px)/900), capped at 4.50 cr; the deep bonus comes after the cap; offers live 240 s · `gravity_game.js` `TASK_ACCEPTED`, `CAREER.deliveryBase`/`deliveryPerTon`/`deliveryDistPx`/`deliveryMax`/`deliverySec`, `game_contracts.js` · `code`
- **landing leg (cash / credit)** — what a landing completes · cash enters the purse, credit only advances a contract · `gravity_game.js` `LEG_NONE`, `LEG_LOAD`, `LEG_DELIVER`, `LEG_MEDICS`, `LEG_PATIENTS`, `LEG_CREDIT`, `game_contracts.js` `careerLandingFacts` · `code`
- **quest (two-leg)** — a pickup → dropoff plan evaluated through post-pickup mass, fragile ceiling, fees, wear and deadline · UI: `quest scan`, `plan quest` · `game_legs.js` `careerLegPlan` · `code`
- **sport (race, competition)** — a shared timed event with a prize pool · 0.50 cr entry; length races (`SPORT_LENGTH`) or max-distance (`SPORT_MAXDIST`, 50 % share); `race` names only the length kind · `game_sport.js`, `gravity_game.js` `SPORT_LENGTH`/`SPORT_MAXDIST`, `CAREER.competeSpan`, `game_contracts.js` `COMPETE_ENTRY` · `code`
- **tourist (tourist delivery)** — a delivery drawn with a special Capital/A.R.F. endpoint · 35 % of delivery offers use the draw, each special endpoint weighing ×2 · `game_contracts.js` `TOURIST_CHANCE`, `gravity_game.js` `TOURIST_WEIGHT` · `code`

## companies & bots

- **company** — one purse, ship, pad network, science hull and task board · YOU plus up to 16 rivals (`MAX_RIVALS`) · `gravity_bot.js` `MAX_RIVALS`, `game_career.js` `createCareer` · `code`
- **player row (YOU / R1 …)** — the scoreboard row selecting whose career the panels follow · `bot_trace.js` `actorLabel`, `gui_hud_game.js` · `code`
- **bot level** — rival controller skill · `off`, `easy`, `normal`, `hard`; hard fields two rivals and adds one-ply lookahead · `&bot=` · `gravity_game.js` `BOTS`, `bot_setup.js` `LEVELS` · `code`
- **persona (rival character)** — builder / emissary / rocketeer / racer preferences over legal actions, plus the `uniform` benchmark · `&chars=` · `bot_career_persona.js` `CAREER_CHARACTERS` · `code` · `0.8.2-plan-rival-characters.md`
- **launch list (launch book, shots tab)** — a company's saved trajectories, deduped by start, landing and visited systems · 10 kept; data in `game_book.js`, tab in `gui_book.js` · `game_book.js` `BOOK_MAX`, `recordLaunch` · `code`
- **aim intent** — proposed compact objective, landing/correction policy and resource guard that determine a bot search's scoring and stopping rule · `0.8.33-plan-resource-aware-aim.md` · `planned`
- **launch-cost profile (launch profile)** — advisory estimate of a launch: exact rail energy/cap facts plus a conservative exit band over the summed softened wells; never a legality result · band `clear`/`boundary`/`captured`, `CAREER_EXIT_UNCERTAINTY` 0.15; cached cost interpolation still planned · `bot_career_assets.js` `careerLaunchProfile`, `exitWellDepth` · `code` · `0.8.33-plan-resource-aware-aim.md`
- **map statistics** — scoreboard plots of profit/time, property, science, distance/time, rot and standing value · 256-sample thinning blocks · `game_career.js` `STATS_SAMPLES`, `gui_hud_game.js` · `code`

## helpers

- **aim helper (auto-aim)** — sliced trajectory scans and two-leg planners behind the scan buttons · `quick scan`, `auto scan`, `scan here`, `tweak best`, `best profit`, `profit + EMC`, `quest scan`, `plan quest` · `gui_helper.js` `helperRun`, `helperStartPlanQuest` · `code`
- **radio assistant (radio-helper, H)** — the `☏ H` assistant card with launch blockers, tow offers and authored topic copy over frozen facts · `comms_copy.js` `HH_FACTS`, `H_SLOTS`, `comms_facts.js`, `gui_comms.js` · `code` · `0.8.4-plan-helper-dialog.md`, `drafts/helper-dialog/`
- **helper gear** — HELP-0/1/2 records with no reader in game, GUI or bots · candidates 0/28/144, horizon 0/60/240 s · `orbit_tech.js` `HELPERS`, `KIND_HELPER` · `code`

## maps, links & settings

- **seat** — one company's planned start: HQ plus its fair first-flight opening · `game_seat_search.js` `prepareCareerStarts`, `game_seat_rank.js`, `game_seat_walk.js`, `game_seat_stats.js` · `code`
- **start mode** — career start flavour · `planet`, `space`, `capital` · `&start=` · `gravity_game.js` `START_MODES` · `code`
- **start gifts** — a per-company random gift budget plus leftover cash · 0…20 cr, 1…3 draws of engine kits, science products or the radar; parts are owned, not fitted · `&ga=&gb=&gh=` · `game_science.js` `GIFT`, `GIFT_POOL` · `code` · `drafts/game-options.md`
- **radar** — HQ facility revealing every ship's predicted landing and arrival time · 6.00 cr or a start gift · `game_build.js` `RADAR_COST`, `buildRadar` · `code` · `drafts/radar.md`
- **saved map** — a `start`, `field`, `run` or `endless-run` record in `saved_maps.js`; `?map=` loads it and a start record bypasses the fair-start search · `saved_map.js` `GravityMaps.arm`, `startRecord`, `gui_maps.js` `startMapRecord`, `saveEndlessRunState` · `code`
- **saved run** — a `kind: 'run'` record capturing a career at rest · `saved_map.js` `runRecord`, `captureState` · `code`
- **designed field** — a `kind: 'field'` record with explicit planet gravity values, kept in `map_fields.js` · `planet_gravity.js` `arm`, `saved_map.js` `GravityMaps.applyField` · `code`
- **wild world** — the endless slice's uninhabited world: a stable planet id whose seeded hash (`ENDLESS_WILD_SALT`) falls under `ENDLESS_EMPTY_SHARE`, so the verdict follows its planet across a seam, never the slot; the pinned home is never wild · `gui_world.js` `deriveEndlessWild`, `endlessPlanetKey`, `endlessHomePlanet` · `code` · `0.8.25-plan-endless-map.md`
- **endless delta** — mutable per-planet state keyed by the stable planet id, not a roster index · `visited`, `revealed`, `developed` (boolean), `owner` (string), `stock`, `price`, `harvested` (number); captured and reapplied on every chunk slide and save · `endless_world.js` `planetDelta`, `setPlanetDelta`, `captureDeltas`, `restoreDeltas`, `planetChunk`, `gui_world.js` `captureEndlessDeltas`, `applyEndlessDeltas` · `code` · `0.8.25-plan-endless-map.md`
- **endless run save** — a compact `kind: 'endless-run'` record holding the root seed, absolute ship state, active chunk center, practice knobs and endless deltas; the world is regenerated, never serialized · `gravity-endless:` text or `#game=1&...&esave=` link, `?map=` saved record · `endless_save.js` `EndlessSave.create`, `encode`, `decode`, `gui_world.js` `endlessRunRecord`, `startEndlessRunRecord`, `gui_career_replay.js` `copyEndlessSave` · `code` · `0.8.25-plan-endless-map.md`
- **shell convergence query** — the endless far-field boundary condition: deterministic Chebyshev root shells with per-root LOD blend and reference-sheet compensation, stopped only when the eight-shell tail estimate and two consecutive four-shell change checks pass; a pending query never contributes a truncated field · `endless_world.js` `createFieldQuery`, `DEFAULT_TAIL_TOLERANCE`, `FIELD_ROOT_CACHE_MAX`, `gravity_sim.js` `fieldAtEndless` · `code` · `0.8.25-plan-endless-map.md`
- **source budget** — roots evaluated per resumable query step; it defers work without choosing a shell cutoff or changing the converged field, so live flight, traces and replays read one law at any budget · `gravity_sim.js` `ENDLESS_SOURCE_BUDGET`, `fieldAtEndless(x, y, out, rootBudget)`, `experiments/endless_convergence_test.js` · `code` · `0.8.25-plan-endless-map.md`
- **link codec** — shareable URL parameters for world, mode, players, bots, cheats, scales, map and gift budgets; view settings stay local · `gui_settings.js` `buildShareUrl`, `gravity_game.js` `encodeLink`, `decodeLink` · `code`
- **replay / save** — `#game=` shot replay, `GRAVITY_ACTIONS:` compact career replay (FORMAT 5: opening, timed human inputs, every company's observed events), `gravity-career:` full save timeline, `gravity-endless:` / `&esave=` compact endless run save · `gui_share.js`, `career_actions.js` `PREFIX`, `FORMAT`, `career_replay.js` `PREFIX`, `endless_save.js` `PREFIX`, `gravity_game.js` `encodeShot`; investigate with `experiments/replay_inspect.js` · `code`
- **observed events (history rows, world row)** — the compact replay's verification record: `[step, row, decision, detail…]`, one row per company plus the world row (−1: auction listings, the opening's close); a FORMAT 5 replay checks every row and names the first divergence, FORMAT 3/4 only `watch` · `gui_career_replay.js` `CAREER_WORLD_SLOT`, `careerReplayVerdict`, `career_actions.js` `observesAll` · `code`
- **preset** — a built-in `mode + settings` combination · 16 presets; reset strips URL overrides and clears saved settings · `gui_settings.js` `PRESETS`, `PRESET_RESET` · `code`
- **lite** — a performance profile with saved-map boot, still backdrop, muted sound and no postcards; it never changes the run · `&lite=1` · `gui_lite.js` `applyLite` · `code` · `drafts/lite-version.md`
- **settings registry** — `localStorage` persistence for gameplay and viewer settings; a world URL overrides gameplay settings for that session only · `gui_settings.js` `SETTINGS_DEFS` · `code`
- **cheat** — `communism` makes everything free, `endgame` gives top-tier pads and a 99 cr purse; cheat runs never complete · `&cheat=` · `gravity_game.js` `CHEATS`, `CAREER.endgamePurse` · `code`

## views, weather & sound

- **view backdrops** — `space`, `field` (pull direction → hue, |g| → lightness) and `potential` (signed zone sum `Z = Σ g·(1 + d²/90²)^−2`: blue where Z < 0, green → amber → red from g 2; a static torus paints the mean-zero FFT φ instead) · `gravity_field.js`, `gui_tables.js` `VIEW_MODES` · `code`
- **weather views** — career-only display overlay · `off`, `wear` (live debris field), `interference` (natural field plus jammers); it never feeds the simulation · `gui_weather.js`, `gui_tables.js` `WEATHER_VIEWS` · `code`
- **space weather** — umbrella term for debris wear plus OBS interference · `orbit_weather.js` `createField`, `orbit_debris.js` `create`, `gui_weather.js` `WEATHER_EFFECTS` · `code` · `drafts/prototype/space-weather.md`
- **debris field (wear field)** — noisy rings that raise space wear in flight · ×(1 + 2·ρ), density capped at 2; source planets fill it, holds fade it, planets clear around them · `orbit_debris.js` `create`, `game_debris.js` `debrisWearAt`, `game_ship.js` `WEAR_DEBRIS_GAIN`, `WEAR_DEBRIS_RHO_CAP` · `code`
- **interference** — the weather factor cutting OBS reach · ×(1 − 0.9·I) floored by the landing disc; jammers add to the natural field · `orbit_weather.js` `INTERFERENCE`, `game_market.js` `interferenceAt`, `REPORT_CUT` · `code`
- **background trade** — the decorative trade sky · `off`, `port–port line`, `bent` or `flock`; visual only, the economy runs when it is hidden · `trade_visuals.js` `setMode`, `setPace` · `code` · `0.8.9-plan-trade-trajectories.md`
- **postcards** — photo popup on the first system entry and landing, with CSS fallback art · `photo_deck.js` `showCareer` · `code`
- **sound generators** — selectable sound backends · `voronoi` (default), `trajectory`, `samples`, `fallback` · `gravity_sound.js` `ENGINES` · `code` · `drafts/sound-and-photos.md`

## draft-only ideas

Terms defined only in design documents; nothing below is implemented.

- **careerAdv** — a 32-planet career with FFT wrap, half-empty worlds, gas atmosphere, an auction and a hidden map · `drafts/adv-explorer-career.md` · `0.8.21-plan-explorer-career.md` · `planned`
- **fog of war (reveal, revealed bodies)** — a company's permanent knowledge of bodies for the human view: the Capital (+its `R_BASE` sensor circle), its pads, its landed planet, ship circles (`R_BASE × obsReach`) and the HQ radar (`R_RADAR`); while the auction runs every open lot clears its planet and `R_BASE` circle too; physics never reads it — a parked human ship predicts on the revealed field (`fogSwapIn`), and any vessel born from that sim (scout, bought fleet ship) is created inside `withTrueWorld` so it flies the true world · `R_BASE` 260 px, `R_RADAR` 750 px · `explorer_fog.js` `revealCompany`, `revealShip`, `revealLot`, `gui_game.js` `syncFogPrediction`/`withTrueWorld` · `code` · `0.8.21-plan-explorer-career.md` §4
- **fuel collector (FC-1, gas atmosphere)** — heavy endgame ship equipment (10 t, 24 cr) that scoops tank fuel while the ship flies inside a gas world's atmosphere disc and **descends** (closing on the planet; ascending switches it off) — so a launch cannot refuel itself and an IMP can climb out after a fill; the same disc brakes every body inside it by the local gas density (`ATMOS_DRAG` × Σd, 1 at the core → 0 at the edge, ×`ATMOS_SCOOP_DRAG_MUL` while scooping, clamped never to reverse), on by default in `careerAdv` (`&at=` / `atmosAdv`) · `FUEL_COLLECT_KG_PER_SEC` 56 kg/s × density ≈ 26 kg (two thirds of an FT-1) per graze, a full FT-2 per dive · `gravity_sim.js` `atmosphereDensity`/`scoopFuel`/`routeFuelKg`, `game_market.js` `atmosphereRadii`, `orbit_tech.js` `FUEL_COLLECTOR` · `code` · `drafts/fuel-collector.md` · `0.8.21-plan-explorer-career.md` §5

- **gas amount / atmosphere edge** — the seeded 0…1 share (`ExplorerRoster.gasAmount`) that sets a gas world's atmosphere radius to 0.35…1.0 × its mean port-orbit disc (`GAS_RADIUS_MIN`/`GAS_RADIUS_SPAN`), never inside its core; a thin sky needs a close pass, a giant reaches the drawn orbit · `game_market.js` `gasAtmosphereRadius` · `code` · `drafts/fuel-collector.md`
- **friction scale** — the experimental `ATMOS_DRAG` multiplier (×0…×4, default ×1, 0 = no friction but a collector still scoops) written by the settings slider and by free-fly mode · `&`-less localStorage `gravity.atmosDrag` · `gui_view.js` `atmosDrag`, `gravity_sim.js` `setCollector` · `code`
- **ship battery** — a ship battery at 10× less capacity than a pad battery, with solar and transfer variants · `drafts/new/battery-on-ship.md` · `draft`
- **scout (SAT-1, OBS-0.5)** — a single-use observation satellite: bought and launched in one act from the rail the ship stands on (`2.00` cr + a mass-priced fee, `1.0 t` = 0.1 × dry mass, `0.2×` hull, `OBS-0.5` half-power half-reach device), it reveals the fog along its whole path and its impact circle, claims no pad, flies on the world clock as its own `GravitySim`, and is consumed by any flight end; one aloft at a time, never saved (`CAREER_SKIP`), earns 0 cr (measured ≤ 0.15 cr would-be income per launch, `experiments/logs/0.8.21-explorer-balance.txt`) · on by default with OBS-dt · `orbit_tech.js` `SATELLITE`/`SAT_OBS`/`satelliteShip`, `game_career.js` `satelliteRefusal`/`launchSatellite`/`stepSatellites`, `gui_draw_econ.js` `drawCareerSatellite` · `code` · `drafts/observation-satellite.md` · `0.8.21-plan-explorer-career.md` §7
- **OBS-dt (continuous observation)** — the `careerAdv`-default income law: instead of a lump sum on entry, a fitted device earns `OBS_DT_SHARE · strength · V` per game second spent inside a world's report ellipse (a `dwell step`) and drains `OBS_DT_DRAIN` of it from that world's accrued value for everyone; rot cools continuously; a quiet, empty, star, Capital or A.R.F. world never dwells; the planet pill prints the live `cr/s` · `OBS_DT_SHARE` 0.055, `OBS_DT_DRAIN` 0.5, `&od=` / `obsDtAdv` · `game_market.js` `obsDtRule`/`dwellStep`/`dwellRate`/`walkDwellLog` · `code` · `drafts/observation-device-OBS-dt-1-careerAdv.md` · `0.8.21-plan-explorer-career.md` §7
- **star burn-up (lone star contact)** — any vessel that touches a lone star is gone: a fleet ship or scout is written off with a trace line and the company flies on, the flagship carries the crew and ends the career `CAREER_STAR_BURN` (`burned up`), with no landing settlement, no pad claim and no salvage · `game_flight.js` `starBurn`, `game_career.js` `careerEndedTag`, `bot_career_loop.js` `careerFleetBurn` · `code` · `0.8.21-plan-explorer-career.md` §6
- **keyboard aiming** — proposed coarse/normal/vernier keyboard steps and acoustic A/B memory; no control scheme adopted · `drafts/accessibility-sound.md` §LLM suggestions · `draft`
- **player-set pad tax** — an owner-set per-pad usage rate with a `now / next` display · `drafts/career-economy.md` §2.2 · `draft`
- **manual takeover** — hand-flying a bought fleet ship · `drafts/career-economy-buy-ships.md` · `draft`
- **science hull as cells** — replacing the convex knowledge hull with cells · `drafts/science-and-ship.md` §4.1 · `draft`
- **per-axis merit** — re-deriving science merit separately for each axis · `drafts/science-and-ship.md` §4.2 · `draft`
- **ship/pad tier alignment** — reconciling three ship tiers with five pad tiers · `drafts/science-and-ship.md` §4.6 · `draft`
- **max-visits competition** — a sport variation scored by visited systems · `drafts/rivals-sport-competitions.md` §5.2 · `draft`
- **antigravity-landing competition** — a sport variation requiring a landing on a negative-gravity planet · `drafts/rivals-sport-competitions.md` §5.2 · `draft`
- **Capital-only start** — a career start with every company at the Capital · `drafts/rivals-sport-competitions.md` §5.2 · `draft`
- **fog modes (object fog, mask fog)** — planned free-fly test toggles that differ in what the *predictor* reads: object fog drops hidden bodies from the trace field; mask fog skips masked cells of a pre-calculated gravity grid (round-brush reveal around planets, ship, satellite) · live flight keeps the true field, so the preview is wrong on purpose · `draft` · `0.8.22-plan-fog-modes.md`

- **potential magnitude view** — the planned `potential` backdrop: colour from the log-compressed true acceleration `|a|` (`m = |a|/A_REF`, `z = 2·ln(1 + m/0.5)/ln 3`, green → amber → red), alpha from a signed zone sum so only repulsion is blue · `0.8.34-plan-potential-view-and-far-border.md` · `planned`
- **adaptive zone radius (R, zone scale)** — planned spread radius of the potential view's zone sum: `R0 = 90·clamp(√((A_world/vis)/1e5), 1, 3.3)` over bodies visible in the viewport, times the local `zoneScale` slider ×0.5–×2 (default ×1.25) in the radius popover · `0.8.34-plan-potential-view-and-far-border.md` · `planned`
- **potential cell grid** — planned coarse `Z`/`(ax, ay)` grid (1/8 css px cells bounded and periodic, 1/16 endless) filled in one body pass and bilinearly gathered to the 1/4 output; a ready classic precalc snapshot or the periodic FFT `sample` supplies `|a|` when present · `0.8.34-plan-potential-view-and-far-border.md` · `planned`
- **far-gravity border** — planned 5 % edge strips in the potential view whose stations sample the field beyond the window (bounded direct; endless via a sliced converged `createFieldQuery` at tolerance ×16, rows `d = 1024·32^t` for t 0.25 and 0.75); absolute warm pull tone, never blue, hidden under fog · `0.8.34-plan-potential-view-and-far-border.md` · `planned`

- **start splash** — the storyline splash shown while seats and precalc grids prepare · `drafts/start-splash.md` → `0.8.19-plan-start-splash.md` · `planned`
- **skin** — visual panel skins, prototyped under `prototype/` · `drafts/skin.md` · `draft`

## problem terms

### conflicting definitions

- **commercial EMC** — `README.md` and `drafts/career-economy.md` §2.1 give 2.00 cr + 2.50 cr/kWh; `game_network.js` derives 1.22 cr + 1.01 cr/kWh from the `COMMERCIAL_BASE_SHARE`/`COMMERCIAL_FULL_SHARE` 0.4/0.9 shares of the EMC-1 build. The code value is current; `drafts/balance-economy.md` leaves the final calibration to `0.8.3`.
- **build cost (`BUILD_SHARE`)** — `README.md` gives 10 % of research work; `orbit_science.js` `BUILD_SHARE` 0.08 gives 8 %. The code value is current.
- **OBS ids** — `drafts/observation-device-OBS-1.md` names OBS-1.5/OBS-2.5 devices; `orbit_tech.js` keeps OBS-0/1/2 and `orbit_science.js` `CURVE.obs` expresses stronger devices as researched strengths up to 2.5. The code ids are current.
- **wear reduction** — `README.md` and `drafts/wear-ship-maintenance-cost.md` say every accepted research point cuts wear by 2 %, down to half; `game_ship.js` has no research wear modifier. Hull strength changes condition loss and bought ships wear ×2. The code law is current.
- **fair-start thresholds** — `README.md` describes a starter-exitable landing at g ≤ 1.5 and HQs at gravity 1; `game_opening.js` tests trajectory exits at 75 %/100 % power and treats `HQ_GRAVITY_MAX` 1 as a fallback filter, not a pin. The code contract is current.

### overlapping meaning

- **heavy planet** — code and copy use “heavy” for three things: the EMC-1 flight class, the g ≥ 2 potential/debris threshold (`gravity_field.js` `HEAVY_G`, `game_debris.js` `HEAVY_G`), and the `market.heavy` empty-world flag. Use **heavy class**, **painted heavy** and **heavy-marked planet** until the names are separated in code and UI.

