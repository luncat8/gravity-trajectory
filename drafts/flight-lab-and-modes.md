# 1 · flight lab and modes

The trajectory itself. Ballistics, the gravity field the page draws, the seeded
map, and the rules the mode row picks between. Text from `archive/draft.txt`,
grouped and ordered; `→` says where a note stands in the code and `**open**`
marks what is not built.

## 1.1 the first experiment ← `archive/draft.txt`

look at this
https://github.com/luncat8/exec_queue/orbit_trade.html

pick it.
for this experiment we use it as simulation background. by default fast-forward to t+7:00
then set slow time 0.5

→ the trade world is the backdrop (`orbit_sim.js`); a game world opens at `t+07:00`.

our new experiment has separate timer and not related to trade so keep it separate.

→ the flight clock counts game seconds; the orbit rate advances the trade sky
and moving-port gravity together. Playback changes watching speed, not the
physics step. The background panel discloses the moving-gravity effect.

assign all planets gravity force and possible select and change -2...2 , by default 1.

→ seeded `−1…+3.5` in `0.05` steps, editable per body in the lab only.

user send cargo container from planet set direction and initial push like ballistic shot.
before launch - draw calculated trajectory.

→ drag from a planet, release to arm, the trajectory is traced before launch.

press shift cause 20x slow angle and force change to precision change also slider that do adjust values by add or subtract relative portion line -5%...5% relative

→ Shift = 1/20 sensitivity, `±` trim slider on speed, burn Δv or selected gravity.

limit calculated trajectory to some big but reasonable value to not took more then ~10-20ms per calculation. add slider to adjust

→ the `trajectory horizon` slider (`len`, 5…60 s) is that slider: it sets how far
ahead the prediction is traced. `route` hides it, because a plan has no length
limit there; its tracer is cut into `GravitySim.BUDGET_MS = 10` ms slices over
frames instead (`routeBegin` / `routeStep`).

canvas
draw red + and blue - in gravity body centers depends on gravity sign. update when body gravity change

→ sign marks on the canvas, live with the field.

in case of gravity centers movement - update trajectory.

→ the prediction follows moving ports.

properly calculate trajectory in case of movable gravity

→ moving-source integrator in `gravity_sim.js`.

input
press without drag should not delete old trajectory

→ a press without drag leaves the armed shot alone.

GUI
select gravity positions: radio group
- planets
- ports

→ `gravity positions` radio row (`srcPlanets` / `srcPorts`).

show trajectory length and total time to end

→ in the aim line and the HUD.

increase update trajectory in case of gravity-body move or changed and if this is not cause fps drop below 60

→ prediction throttles above a 17.5 ms frame.

add small points as secondary moons around planets and belts as visual design (not affect simulation, no gravity, but keep proper orbital speed depends on planet gravity and ellipsoid orbit. better make all same orbital apocenter, inclination and other so they good look like typical Saturn or Earth system)

→ coplanar moons and belts, Keplerian speed scaled by `sqrt(|g|)`, zero sim
impact — the last bullet of `README.md` under *mechanics & visuals*.

in all:
planets / ports · moving
user launch from planet - for stable launch base

→ that is the source radio, above.

add game goal: visit max planet systems (inside port orbit) and print predicted visit count as orbit change.
keep visited marking, next launch allow from landed body and visually mark this. and visually mark tooltip that is not allow from other with arrow to position of landed location.

→ `tour` rule, visited rings, staged hops, the lock tooltip with the guide arrow.

while fly continue trajectory until landed

→ the prediction runs ahead of the ship every frame.

in help drawer GUI add that game goal is random(tourist, emperor’s emissary) want to fly through each system.
help drawer open on click and pointer over button (in this case hide on out).

→ help drawer: open, pin, press-and-hold preview. The random passenger shipped
with the grand tour in 0.1.3 (`39fd241`) and was dropped two days later
(`4f328e0`); today every rule has one plain goal sentence
(`RULE_HELP[rule].goal`, for `tour` «Enter every planet system.»).
**open (small)**, no plan: put the tourist / emperor’s emissary back as the
`tour` goal line, or is the plain sentence the decision?

make visited orbits a bit more dim.
make current predicted visits as more bright green highlight

→ clean render and visit highlights.

end trajectory out of system warning reddish launch button

→ blocked-launch arrow and the red launch state.

## 1.2 game modes ← `archive/draft.txt`

usually Game modes correspond to same sport competition in career mode: player can play specifically this sport.
if sport has variants - modes combine most variants like m1 & n1 , m2 & n2 (few separate modes) but not m*n modes.

deterministic seed and time only while ship move. after trajectory end - pause until launch. this allow compare players results. button to copy replay as url: with launch parameters.

→ `tour` and `money`: the clock runs only while cargo flies, and `copy replay`
carries the shots.

should be possible to change speed after launch or in replay - to fast forward faster or slower.

→ `play ×N` / replay multiplier; the physics steps never change.

### game mode: max trajectory length

calculate and draw trajectory without length limit (probably need split calculation to avoid freeze).
only single launch.
max trajectory distance until landed or out of map is win. Because win is deterministic, no need actually launch but gradually show current winner. This is more like planner mode: win by make longest trajectory.
disallow to select same start planet in this mode (show tip). can choose other but not currently occupied.

→ `route`: planner, one plan per start planet per slot, the claimed start is
refused with a tip, `use best` restores the exact plan.

### game mode: money per visit

launch cost 1 money, each planet fly-visit give something like 0.1*time from last visit.
need calculate good balance so money is valuable.
show visit profit near planets in this mode and total player's money.

→ `money` (10 launches, purse ranking) and the `+0.24 → +3.00` saturating
payout drawn under every planet. The `0.1 × time` idea became
`MONEY.k = 0.00625/s` saturating at `cap 3` — **open (small)**, no plan: should
the rate be steeper on a small universe than the count scale already in
(`k × 26 / count`)?

### game mode: max distance from start

new game mode and sport competition: max distance from start. in this mode measure not trajectory length but distance from start, same start planet, long map in x direction - add planets until mode end, by default map is periodic in this game mode. land on planet cause finish for this player.  variant of this game mode only EMC | EMC+allow imp1+big  preinstalled fuel tank. variant: need to return back and land on same starting planet so strategy is to reserve at least half of fuel or precalculate all route that probably need to implement planner of imp burn in some future trajectory pos. similar like KSP planner work.

«distance from start» is measured to what point?
Farthest point on the path. but possible competition varian: land far away in single fly
The EMC-only / EMC+IMP-1+big-tank pair and the return-to-start variant — how do they enter the mode row?
in career it is sport rules that randomly generate. in modes - make separate mode. few modes to implement all sport variants without huge modes list:
- EMS & Farthest path point & return
- allow IMP & land far

(deferred) add variant of rule for compatible game modes and sport competition: land on planet cause finish for this player | or can land

→ **done** · `../archive/0.8.1-plan-max-distance-mode.md` (worklogs `0.8.13`–`0.8.18`) — two rows,
`maxdistEmc` (no impulse, farthest path point, must return to the start from
either direction) and `maxdistImp` (IMP-1 + big tank, first landing ends, scores
farthest), placed immediately after `../archive/0.8.0-plan-periodic-fft.md` (`4800×1000`,
78 planets, periodic FFT wrap by default or open strip when `&fft=0`, fitted to
one screen). The KSP planner and the relaunch variant stay deferred; career
`SPORT_MAXDIST` plugs into `../archive/0.7.41-plan-sport-competitions.md` (shipped, rival placement `sportGunStep`).

### game mode: free fly practice

→ **plan** · `../archive/0.8.22-freefly-plan.md` — not a new rule but a
**practice profile** (`&ff=1`) on the `career` rule: one company, `bot: off`, a
seeded random field on either the classic `1600×1000` map or the periodic FFT
torus, an optional pre-calculated gravity grid (`&pg=1`), every economy system
kept (pads, purse, repairs, fuel, launch book, helpers) and every social or
competitive system off (rivals, seat search, specials, auction, politics, tasks,
sport, science, wear, evacuation, end states), gear free to refit from the stock
ladder, a live panel for atmosphere radius/density/friction and the gas-world
count, an `alt`-drag impulse while flying, space = pause, the predicted
trajectory always drawn, a star field, and an HUD that reads speed, fuel, the
rail under the ship and the local gas density. Two economy settings come with it
(§2 of the plan): **negative balance may launch** (`&nb=1` — a red purse never
blocks a purchase, the price going on the tab) and **random
commercial rails** (`&rc=1`, a seeded `EMC-1/2/3` + panel + battery on every
planet). It is the interactive proof of the `0.8.22` atmosphere law, the rail
ladder and the credit rule, and the base for the fog prototype below.

→ **bug report, after 0.8.24 landed in the practice** — three things the green
tiers did not catch: (1) the mode row renders gray and dead inside a practice
flight, so a practice flight cannot be copied to a replay; (2) a flight that
ends without a landing threw the hull back onto a fresh opening coast; (3)
equipment cannot be bought or installed in the practice once the purse is
negative, although `negative balance may launch` is on. All three are fixed:
the row's `flightLock` now excludes the practice (`flightLock && !game.freeFly`),
a practice copy records `ff`/`far`/`fad`/`fgw`/`faa`/`fim`/`ftc`/`fpc` so the
replay reopens *as a practice* (and the atmosphere key is `atm`, not `at`),
`practiceReturn` puts a lost hull back on its home planet through
`game_career.js` `practiceHomeReturn` — home, not a resume in place, which no
draft ever asked for — and with `nb` on a red purse never blocks a purchase at
all: there is one money gate, `canPay`, and it owns the whole credit rule —
every priced build, upgrade, refit and even a worn hull's repair goes through
and the price goes on the tab (a `0` price is always affordable too), and the
shop's `purseTooSmall` is nothing but `!canPay`, so no caller re-derives the
rule. One correction on top: **a career or practice flight has no time cap** — a
hull flies until it lands, burns up, leaves the field or is aborted, and the old
120 s `END_TIME` ending is gone (that horizon survives only as the
preview/scan window so the canvas and the CPU are not overrun). Found while testing: every practice-panel knob restarted
the run (a new seed, a new opening); they are now live
(`practiceGeometryChanged` → `pushWorldAtmosphere`, notice `sky updated`), and a
practice refuses to save a start map (a map save carries no practice flag, so it
would reopen as a plain career — copy the replay instead).

### fog modes: a partly known map

differ in what the *predictor* may read and how it renders on canvas.
- hide objects, so predictions calculation cant use it -> and predict in way such as these hidden bodies does not exist, unless actual fly.
- hide using mask of precalculated gravity field: looks promising - we just skip calculation in masked area. masked are in this mode cleared around planet, ship, sat like round brush. render hidden as diagonal hatching

so the preview is wrong on purpose


## 1.3 the seed, the roster, the map ← `archive/draft.txt`

### url parameters to run specific game mode to fast start visual test

→ `?mode=…&seed=…&view=…`; `#game=…` replays.

### default game mode career. save last used mode

→ `MODE_STORAGE = 'gravity.lastMode'`.

### possible change number of players, planets

add buttons to change number of players
+- near score in top left panel

→ scoreboard `+` / `−`.

add number input to change number of planets
in system visited x / 26
13 is new default for career. 26 - default for other modes.
increase - add random
decrease - remove random without refund, keep 1st HQ of each player

→ `planetCountInput` (4…48, career default 13); removing keeps every HQ.

players count change: should be without limit and just add new random position planet with player.

→ the scoreboard `+` seats one more company on a random free planet, up to the
16 rivals the roster holds. **open (small)**, no plan: "without limit" collides
with the 48-planet cap — a seat needs a planet. Either the roster cap is raised
with a second planet tier, or the sentence should read "up to the planets
available"; the existing `+` behaviour is the second reading and needs only the
cap explained in the help text. Which reading?

## 1.4 balance of the field ← `archive/draft.txt`

### balance plan

task to balance career also against 12 planets
i think speed of grow profit of visit should be faster on smaller planets number. so 13 planets will be 2x more regeneration of profit per time then 26 planets.
and this probably enough to keep balance.

→ `applyMarketUniverse` scales `k` by `26 / count`, so 13 planets regenerate
twice as fast. **open (small)**, no plan: the note says 12, the career default
is 13 — which count is the balance target? Whether `k × 2` is «enough to keep
balance» is read from the profit-per-time plot of
`../archive/0.6.10-plan-map-statistics.md` on both counts.

hard bots need give more search time then easy. probably measure in startup and split available time

→ today a harder level searches more candidates, not longer: `easy` tries 14
launch angles and `hard` 32 (in `route`, `easy` stops after search stage 1 and
`hard` after stage 5), all cut into the same frame slices. Nothing is measured at
startup. **open** → `../0.8.3-plan-bot-balancing.md` — identical seeded fields,
a measured seed/outcome table, no budget change before the table exists.

### random gravity of planets -1...+5
but 1st HQ is 1

→ field is `−1…+5` in `0.05` steps, with a smooth bias toward moderate
positive gravity; HQ, Capital and A.R.F. are pinned to 1.
**done** → `../archive/0.7.43-plan-seeded-map-opening.md` §3: only the heavy
tail from `2.8` is stretched to `+5`, so every lighter world keeps its draw;
the benches were logged as the new baseline.

slider G-field increase max to 9x

→ `EXPERIMENT.gravityMax = 9`.

### career map generator improve

choose seed and/or adjust player's planet start positions to 1st predicted flight be more or less similar profit. and all has in more or less equal ability to land on not heavy planet to build new EMC in 1st fly.
because if some player possible to land on only heavy G>~1.5 planets this cause big score impact from start.

→ shipped. The HQ set is planned together for the whole run
(`prepareCareerStarts`): every company gets its **own** unclaimed first-flight
landing at `G ≤ 1.5` that an `EMC-1 + BAT-1` can leave again, and the map whose
weakest opening is closest to its best one wins (at least `0.55` of it). Every
HQ carries `g 1.00`. `career_start_fairness.js` asserts it on seeds 1–8 (weakest
opening 64 % of the best) and `career_start_seat_test.js` asserts that the page
seats companies exactly that way.

The rivals once seen «stuck on a `g 2.1` HQ» were not this rule failing:
`career_gravity_bench` started careers without the page's seating, and was fixed
to mirror it (`archive/0.5.22-worklog.md` §3).

**partly done** → `../archive/0.7.43-plan-seeded-map-opening.md` §1: every
roster runs the seat search. From 20 planets up every seed is fair except
20 planets / six companies (9 of 12). Cramped universes keep their best
exit-safe set, shared if they must. The misses are
`../archive/0.7.46-plan-fair-start-fallback.md` (superseded by
`../archive/0.7.47-plan-fair-start-modes.md`).

## 1.5 what a career ignores on purpose ← `archive/draft.txt` (deferred)

casual mode - refit at any planet else at HQ

→ the first half is the only behaviour: a refit works on any planet, so every
career is the note's `casual mode`. The `else at HQ` half — a non-casual career
where the ship is rebuilt at the HQ only — is not built. **open**, deferred by
the note itself, no plan: is an HQ-only refit still wanted as a harder career
setting?
