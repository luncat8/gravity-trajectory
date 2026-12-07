# Gravity Trajectory lexicon

Fast lookup for project terms. **Status legend:** `code` = defined in code;
`draft` = defined in a draft only; `undefined` = used without a definition;
`conflict` = competing definitions (see §4).

## 1. Core

| Term | Definition | Unit / range / price | Source | Status |
|------|------------|----------------------|--------|--------|
| Δv (delta‑v) | Change in velocity a ship can produce by burning fuel or an impulse engine. | px/s; `IMP-1` ≈ …; `IMP-2` ≈ …; `IMP-3` ≈ … | `README.md` “impulse Δv”; `drafts/science-and-ship.md` | code |
| EMC (Electromagnetic Catapult) | A ground‑based launch rail that fires a ship for a battery charge; claims the planet. | Tiers `EMC‑1`, `EMC‑2`, …; build cost from `3.04`; shot energy in kWh | `README.md` “EMC network”; `drafts/career-economy.md §2.1` | code |
| FFT (periodic FFT gravity) | A wrapped‑torus gravity mode where static planets solve via a 512×256 radix‑2 FFT grid. | `&fft=1`; world becomes 3200×2000 torus; planet cap 192 | `README.md` “periodic · FFT”; `drafts/map.md` | code |
| Gravity assist | A fly‑by near a moving port that bends the trajectory without burning fuel. | — | `README.md` first paragraph | code |
| Port orbit | The orbit of a moving port around its parent planet; ports are gravity sources that move. | — | `README.md` “sweep inside planets’ port orbits”; `drafts/flight-lab-and-modes.md §1.1` | code |
| Radar (facility) | An HQ upgrade that reveals every ship’s predicted landing and time‑to‑landing. | Cost `6.00` at HQ; also a start‑gift option | `README.md` “radar”; `drafts/radar.md` | code |
| Trajectory horizon | The time window for which the prediction is traced before launch. | `len, 5…60 s`; hidden in `route` mode | `README.md` “trajectory horizon”; `drafts/flight-lab-and-modes.md §1.1` | code |

## 2. Modes

| Term | Definition | Unit / range / price | Source | Status |
|------|------------|----------------------|--------|--------|
| career | Shared‑galaxy mode with pads, batteries, rivals, contracts and a live clock. | Continuous clock; auto‑pause on landing | `README.md` “career”; `drafts/career-economy.md` | code |
| lab | Free‑play mode with an editable gravity field and no scoring clock. | Gravity editable per body `−2…+5` (seeded `−1…+3.5`) | `README.md` “lab”; `drafts/flight-lab-and-modes.md §1.1` | code |
| maxdist‑emc | Max‑distance trial where the ship must return to the start planet using only EMC launches. | Flight cap 240 s; one launch on a 4800×1000 strip; DNF if not returned | `README.md` “maxdist‑emc” | code |
| maxdist‑imp | Max‑distance trial with one EMC launch plus one impulse burn; landing anywhere counts. | Flight cap 240 s; one launch + one impulse | `README.md` “maxdist‑imp” | code |
| money (money for visit) | Mode scored by purse earned from visits; clock runs only while cargo flies. | 120 s flight cap; score purse → systems → shots → time | `README.md` “money for visit” | code |
| route (route length) | Deterministic planner that finds the longest possible trajectory without launching. | 120 s cap; sliced tracing (`GravitySim.BUDGET_MS = 10 ms`) | `README.md` “route length”; `drafts/flight-lab-and-modes.md §1.1` | code |
| tour (visit all tour) | Mode scored by the number of planet systems visited. | 120 s flight cap; score systems → shots | `README.md` “visit all tour” | code |

## 3. Career economy

| Term | Definition | Unit / range / price | Source | Status |
|------|------------|----------------------|--------|--------|
| Battery (pad battery) | Stores kWh charge for EMC launches; upgraded separately from the rail. | Capacity in kWh; `storage` is bought, not energy | `README.md` “battery bought or upgraded”; `drafts/career-economy.md` | code |
| Catapult network | The set of pads a company builds across planets to enable profitable hops. | — | `README.md` “shared‑galaxy catapult network”; `drafts/career-economy.md §2.1` | code |
| Commercial EMC | A fallback launch rail available on every planet at a fixed fee; never claims the planet. | `2.00 + 2.50` per kWh; min `2.27`, max `4.54` | `README.md` “commercial EMC‑1”; `drafts/career-economy.md` | code |
| Corruption (rot) | A planet‑level value that rises with neglect and bribes; affects rebellion and arrest risk. | `CORRUPTION_VISIT_DECAY 0.2`; passive rate `0.1/s` at profit ≥ `3.00` | `drafts/politics-quests.md §3.1`; `README.md` “rot ×” | code |
| Evacuation | A paid rescue from a planet with no affordable launch; returns the ship to HQ. | Full fare `6.00`; slower trip `9.6–192 s` for less | `README.md` “evacuation”; `drafts/career-economy.md` | code |
| Fair‑start | The starting‑planet composition rule that gives every company at least one unclaimed, starter‑exitable landing. | `G ≤ 1.5` per company; 75 % exit margin | `drafts/map-fair-start-modes.md`; `README.md` | draft |
| HQ (headquarters) | The company’s home planet; holds the initial pad and can host the radar. | Start ship lands here; `buy ship · 30` requires flagship landed at HQ | `README.md` “HQ”; `drafts/career-economy.md` | code |
| Pad | A planet‑side facility that hosts a rail, battery and panel; built by EMC‑1. | `EMC‑1 3.04`; pad clock `×0.25…×4` via `&ps=` | `README.md` “pad”; `drafts/career-economy.md` | code |
| Rail (R1, R2, …) | The launch tier of a pad; determines max speed and guest tax. | `R1`, `R2`; rail‑force multiplier `×0.25…×3` via `catapult` slider | `README.md` “rail”; `drafts/career-economy.md` | code |
| Start gift | A career‑start bonus: engine kit, science product or radar; gifted parts are owned, not fitted. | Budget `0…20` cr; gifts cost `3`/`6`/`10` cr | `README.md` “start gifts”; `drafts/game-options.md` | code |

## 4. Ship & equipment

| Term | Definition | Unit / range / price | Source | Status |
|------|------------|----------------------|--------|--------|
| Condition | Ship health; 100 % is new. Wears in space, on landing, at launch and with impulse burns. | `1 %`/game s in space; `10 %`/landing; `8.9–50 %` at launch; `10 %`/200 px/s impulse | `README.md` “condition”; `drafts/science-and-ship.md` | code |
| FT‑1 / FT‑2 / FT‑3 | Fuel‑tank tiers; store kg of fuel for impulse burns. | `FT‑1` = 40 kg; full `FT‑1` costs `3.20` | `README.md` “FT‑1”; `drafts/science-and-ship.md` | code |
| HOLD‑8 / HOLD‑24 | Cargo‑hold tiers; determine how many tons a contract can carry. | `HOLD‑8` ≈ 8 t; `HOLD‑24` ≈ 24 t | `README.md` “HOLD‑24”; `drafts/career-economy.md` | code |
| IMP‑1 / IMP‑2 / IMP‑3 | Impulse‑engine tiers; provide Δv for a mid‑flight burn. | Δv per tier; fuel priced at `FUEL_PRICE × kg` | `README.md` “IMP‑1”; `drafts/science-and-ship.md` | code |
| OBS‑1 / OBS‑0.5 | Observation‑device tiers; enable visit profit and condition reporting. | `OBS‑1` default; `OBS‑0.5` is a half‑power satellite | `README.md` “OBS‑1”; `drafts/observation-device-OBS-1.md` | code |
| SP‑1 / SP‑2 | Solar‑panel tiers; recharge the pad battery from sunlight. | `SP‑2` adds `+1.90 kWh` at full sun | `README.md` “SP‑2”; `drafts/career-economy.md` | code |

## 5. Science & research

| Term | Definition | Unit / range / price | Source | Status |
|------|------------|----------------------|--------|--------|
| Convex hull (science) | The accepted research points form a convex hull; inside pays base fee, outside pays extra. | Fee = base + `k·(dist + frontier)` in RU | `drafts/science-and-ship.md §4.1` | draft |
| Knowledge volume | The N‑dimensional space of researched parameters; inside is cheap, outside is expensive. | Normalised RU | `drafts/science-and-ship.md §4.1` | draft |
| Merit | A per‑axis multiplier that makes worse parts cheaper (e.g. leaky battery is cheaper). | Divides fee by `1.5` per doubling of waste | `drafts/science-and-ship.md §4.2` | draft |
| RU (research unit) | The abstract currency for science costs. | Normalised; displayed in the science tab | `drafts/science-and-ship.md §4.1` | draft |

## 6. Politics & quests

| Term | Definition | Unit / range / price | Source | Status |
|------|------------|----------------------|--------|--------|
| A.R.F. | A special faction planet exempt from corruption and some fees. | — | `drafts/politics-quests.md §3.1`; `README.md` | code |
| Bribe | A payment to a planet’s rulers that raises corruption and silences the visit report. | `bribeValue = visit value × 2`; rot added `2 + 0.1 · money` | `drafts/politics-quests.md §3.1` | code |
| Capital | The central planet; visit costs `3.00` and quest/sport acceptance refunds it. | Visit `3.00`; refund on accept | `drafts/politics-quests.md` | code |
| Contract | A task (delivery, medical, etc.) accepted from the task board; pays cash or credit. | Pays `0.74…4.50` depending on hold and distance | `README.md` “task board”; `drafts/career-economy.md` | code |
| Quest | A multi‑leg mission (pickup → dropoff) planned by `plan quest`. | Two legs; `quest shot` scans 34 aims | `README.md` “quest scan / plan quest” | code |
| Rebellion | A late‑game event triggered by high corruption; cleans rot but disrupts the planet. | — | `drafts/politics-quests.md §3.1` | draft |

## 7. Gravity & simulation

| Term | Definition | Unit / range / price | Source | Status |
|------|------------|----------------------|--------|--------|
| Field view | Backdrop that maps pull direction to hue and potential gradient. | `?view=field`; key `f` | `README.md` “field” | code |
| Lite profile | A performance mode for slow devices: saved‑map boot, quiet background, no sound/photos. | `?lite=1`; never changes the run | `README.md` “lite”; `drafts/lite-version.md` | code |
| Moving port | A gravity source that orbits its parent planet; updates the prediction continuously. | Gravity follows seeded planet value; editable in lab | `README.md` “ports · moving”; `drafts/flight-lab-and-modes.md §1.1` | code |
| Potential view | Backdrop that shows the scalar potential field. | `?view=potential` | `README.md` “potential” | code |
| Seeded gravity | Planet gravity values derived from the world seed; in lab they are editable. | Seeded `−1…+3.5`; lab editable `−2…+5` | `drafts/flight-lab-and-modes.md §1.1` | code |
| Weather (wear / interference) | Career‑only overlay showing debris wear or OBS interference; display only. | Toggle in view bar; four contour levels `0–1` | `README.md` “weather” | code |

## 8. UI & actions

| Term | Definition | Unit / range / price | Source | Status |
|------|------------|----------------------|--------|--------|
| Best profit | Scans 34 aims from the ship’s planet and ranks by cash net of EMC fee and wear. | 34 aims; 120 s cap | `README.md` “best profit” | code |
| Launch list | The list of saved traces; each entry can be re‑armed or used as a plan. | — | `README.md` “launch list” | code |
| Plan quest | Sliced two‑leg search on an accepted contract; saves both legs and arms leg 1. | Two legs; `bookTrace` replay actions | `README.md` “plan quest” | code |
| Preset | A built‑in `mode + settings` combination selected from the top dropdown. | 16 presets; `career`, `lab`, `tour`, `route`, `money`, etc. | `README.md` “preset” | code |
| Quest scan | Runs the same 34 aims as `best profit` but validates contract legs and refuses infeasible pickups. | 34 aims; reports both legs | `README.md` “quest scan” | code |
| Tweak best | Starts a local search from the selected player’s armed shot or saved best. | — | `README.md` “tweak best” | code |
| Use best | Restores the longest finished plan for the current start planet in `route` mode. | Exact snapped angle and speed | `README.md` “use best” | code |

## 9. Abbreviations and acronyms

| Acronym | Expansion | Entry |
|---------|-----------|-------|
| A.R.F. | — (proper name) | §6 |
| EMC | Electromagnetic Catapult | §1 |
| FFT | Fast Fourier Transform (periodic gravity) | §1 |
| FT | Fuel Tank | §4 |
| HOLD | Cargo Hold | §4 |
| HQ | Headquarters | §3 |
| IMP | Impulse engine | §4 |
| OBS | Observation device | §4 |
| RU | Research Unit | §5 |
| SP | Solar Panel | §4 |

## 10. Problematic terms

### Undefined
- **“port orbit”** – used in the README and drafts but never given a formal definition or parameter name.
- **“gravity assist”** – described in prose but no constant or function name.

### Conflicting / overlapping
- **EMC** – sometimes means the *catapult* (the rail) and sometimes the *commercial fallback*. The README distinguishes “commercial EMC‑1” but the bare “EMC” is ambiguous.  
  *Suggestion:* reserve “EMC” for the rail and always qualify “commercial EMC” when referring to the fallback.
- **pad / rail / catapult** – these overlap. A “pad” is the whole facility, a “rail” is the launch tier, and “catapult” is the network or the action.  
  *Suggestion:* use “pad” for the facility, “rail” for the launch hardware, “catapult network” for the collection.
- **route** – the mode name (`route length`) and a generic path. In code `route` is the deterministic planner.  
  *Suggestion:* always write “route mode” or “route planner” when meaning the mode.
- **visit / fly‑by / landing** – “visit” can mean entering a system, landing, or the profit event.  
  *Suggestion:* use “fly‑by” for passing through without landing, “landing” for touching down, and “visit” for the scored encounter.
- **condition / health** – only “condition” is used in the project; “health” appears nowhere but is a natural synonym.  
  *Suggestion:* standardise on “condition”.
- **rot / corruption** – used interchangeably in drafts; the code uses `CORRUPTION_*` constants.  
  *Suggestion:* use “corruption” in code‑facing text and “rot” only in player‑facing UI where it already appears.

---

*Update this file when you add or rename a term. Run `grep -r "<term>"` over `index.html`, `drafts/`, and `archive/` before committing.*