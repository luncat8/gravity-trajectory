# lexicon worklog (drafts/lexicon-prompt.md)

## review

the repo import (`ea923e2`) left `drafts/lexicon-prompt.md` as the open task:
no `lexicon.md` existed, `AGENTS.md` `## concepts` was empty. no previous agent
step to re-review.

## prompt improvements (kept the human's words, added `→` lines)

- the `AGENTS.md` link goes under `## concepts` with a keep-current duty — the
  empty section is its natural home and a glossary rots fastest without one.
- values must be read out of running code (node one-liners over exported
  constants), not prose. this caught real drift, see below.
- format pinned: one entry per line, grouped by subject, fixed field order
  (term · definition · values · where · status · dedicated docs), exact
  identifiers in backticks as grep targets, status tagged `code` / `draft` /
  `mentioned` / `conflict`.

## what was built

- `lexicon.md` (root): ~90 terms in 11 subject groups (world & flight, clocks,
  economy, pads & gear, ship & wear, science, politics, tasks & sport, players &
  bots, maps & links, views & sound), a `draft-only ideas` group, and the
  required problem list (3 undefined, 5 conflicting, 15 overlapping).
- `AGENTS.md` `## concepts` now links it.

## findings recorded in the lexicon's problem list

- commercial EMC fee: `README.md` + `drafts/career-economy.md` §2.1 quote the
  0.6.2 calibration (2.00 + 2.50/kWh, 2.27 → 4.54); `game_network.js` now
  derives 1.22 + 1.01/kWh (min ≈ 1.33) from `COMMERCIAL_BASE_SHARE` 0.4…0.9 of
  the EMC-1 build — `drafts/new/balance.md` says final calibration is `0.8.3`.
- `BUILD_SHARE`: `README.md` says 10 %, `orbit_science.js` has `0.08`.
- EMC ladder wording EMC-1/2/3 (draft) vs EMC-1…EMC-5 (`orbit_tech.js`);
  OBS-1.5/OBS-2.5 draft ids vs OBS-0/1/2 + researched strengths in code.
- starter purse 6.00 (career `starterGrant`) vs 3.00 (tour/money `MONEY.purse0`)
  — both right for their rule, same words.
- `HELP-1/2` (`orbit_tech.js` `HELPERS`) has no reader anywhere (reserved/dead).
- A.R.F. and H are never expanded anywhere.

## validation

- docs-only change: no tests owed (AGENTS.md test table: "docs, plans, worklogs,
  test files only | nothing").
- every value in `lexicon.md` was read from code, not from docs: node dumps of
  `orbit_tech.js` tables (all gear specs and build costs), `GravityGame.MONEY`,
  `CAREER`, `COMMERCIAL_BASE/KWH`, `commercialMinFee()`, `FRAGILE_SPEED`,
  `CAPITAL_VISIT_PAY`, `starterGrant().purse`; greps for every identifier cited
  (`WEAR_*`, `CORRUPTION_*`, `OPENING_FAIR_RATIO`, `FLEET_COST`, `HQ_GRAVITY_MAX`,
  `STATS_SAMPLES`, `PLAY_SPEEDS`, `buildShareUrl`, `harvestStay`, `GRAVITY_ACTIONS`,
  `EMPTY_MIN`, …). one fix during the pass: dropped a non-existent `EMPTY_MAX`
  cite (the empty draw is `EMPTY_MIN + u·(MAX − EMPTY_MIN)`).

## next step

decide the commercial EMC calibration in `0.8.3` (the code now prices it
cheaper than a delivery's 4.50 cap can absorb — see the conflict entry), then a
small docs pass: fix the stale commercial numbers in `README.md` /
`drafts/career-economy.md`, the `BUILD_SHARE` line and the EMC-1/2/3 wording —
and clear the matching entries in `lexicon.md` §problem terms.

---

# pass 2 (branch `arena/aac5cd75-gravity-trajectory`)

## review of pass 1

the ~90-term, 11-group, values-from-code base held up: every cited file and
almost every identifier still resolved. two real classes of drift were found by
re-checking every citation mechanically (a node script that reads every
`file.js` `IDENT` cite in `lexicon.md` and greps the last segment of each
identifier in that file):

- three ids lived somewhere other than the cite said, or did not exist:
  `careerBurn` is `game_flight.js` (not `game_ship.js`), `careerLandingFacts`
  is `game_contracts.js` (not `gravity_game.js`), `FUEL_BUY_STEP` and
  `QUIET_*` (now `QUIET_MIN` in `game_politics.js` + `QUIET_STRINGS` in
  `gui_tables.js`) were wrong files;
- not wrong but unreadable as grep targets: `TECH_TABLES` was cited on
  `orbit_tech.js` (it lives in `gui_tables.js`, the game reads `TABLES`),
  the seat files were written as `game_seat_*.js`.

re-verified against running code, not prose: `MONEY`, `PURSE_PRESETS`,
`MAXDIST_*`, `CAREER.delivery*/evac*/turret*/maxdistShare`, `COMMERCIAL_*` and
`commercialMinFee()` ≈ 1.326, `BUILD_SHARE` 0.08, `MERIT` pars,
`CORRUPTION_*`/`REBEL_*`/`ARREST_SECONDS`/`PACIFY_CORRUPTION_MAX`,
`REPORT_CUT` 0.9, `JAMMER_*`, `FRAGILE_SPEED` 105.8, `WEAR_*`, `DT`/`SPEED_*`/
`GRIP_MAX`/`WAIT_SEC`/`SUN_SEC_PER_GAME_SEC`, `PLAY_SPEEDS`, the gear tables
(`CATAPULTS`/`PANELS`/`BATTERIES` build costs), `RADAR_COST`, `FLEET_COST`,
`COMPETE_ENTRY`, `TOURIST_*`, `STATS_SAMPLES`, `HEAVY_G`,
`OPENING_FAIR_RATIO`/`OPENING_EXIT_FRACTIONS`.

## the human's `→` notes (1): done

- **canonical word** — the notes repeatedly ask "which word wins", so every
  entry is now *titled* with the canonical word, a dedicated `## word list`
  holds each ruling, and `AGENTS.md` `## concepts` gained the duty to write new
  code/GUI/docs with it.
- **cr** — "use cr": kept, and the `README.md` "credit/credits" prose is named
  as prose, not a second unit.
- **corruption** — "if gui has space — print corruption": recorded as the rule;
  the planet pill stays `rot` (it has no space), the shop line already says
  `corruption N %`.
- **EMC over rail/catapult** — "better use EMC": the EMC entry is now the
  canonical entry and the pad/EMC/rail/catapult overlap became a ruling: pad =
  the planet build, EMC = its launcher, "rail"/"catapult" only where help or
  storyline explains the acronym.
- **contract** — "contract · is good to easy search": the entry is retitled
  `contract`; `task` = unaccepted board row, `quest` = the two-leg plan.
- **sport** — "use sport, race is a kind of sport": done.
- **game clock** — "world clock is confusing": retitled, both names kept in
  the line.
- **space weather** — "jammers add to natural interference, debris rings add to
  the wear field, space weather is the general term": the three entries now say
  exactly that, and the old four-names complaint shrank to the one real cut
  point (`HEAVY_G` 2 vs the start-composition heavy class).
- **heavy / light planet** — the note was right that the old text was a
  misunderstanding, so the entries were rewritten from `game_seat_rank.js`
  `compositionExitSpeed`: heavy/light is the *flight* class (which rail reaches,
  `OPENING_EXIT_FRACTIONS` 0.75/1, notably **no** "EMC-2 cannot" class — an
  EMC-2 escape is still an escape), the potential view's red at `HEAVY_G` 2 is
  the picture of it, and empty worlds are all heavy-marked. **I could not
  confirm the note's "HQ should have ~1" as a pin**: `HQ_GRAVITY_MAX` 1 is a
  seeded *fallback filter* the search relaxes (`pickFairHq` tries shallow first,
  then not), and `README.md` says HQs/A.R.F./Capital *start at* gravity 1 — the
  pinned G=1 idea lives in comments (`game_seat_search.js`), not in a constant.
  The HQ entry says exactly that; correcting it further needs the human.
- **helper / H** — "auto-aim for buttons, radio-helper for the assistant": the
  entries are retitled `aim helper (auto-aim)` and `radio assistant
  (radio-helper, H)`; the GUI already says "open H radio assistant", and the
  scan-button rename is left as a GUI touch-up (recorded in the word list).
- **fair start** — "fair start": one entry, `opening`/`composition` demoted to
  internal names.
- **world map category** — the views group split: gravity (seeded draw, heavy
  planet, empty world, jammers) moved to a new `planets & gravity` group.
- **HQ gravity misunderstanding** — folded into the heavy/light rewrite above.
- **EMC-5** (`it is for easy calculate; shop has no EMC-5 but something like it
  can be researched`) — verified: `game_build.js` `gearKnown` keeps EMC-1/2
  stock and unlocks EMC-3+ when a prototype reaches the rung (since 0.7.44), so
  the "EMC-1/2/3 vs EMC-1…5" conflict is resolved and moved to the word list.

## the comparison (2): `drafts/lexicon/compare.md`

this repo's lexicon wins on every measurable axis: correct universe/gravity/
fee/wear values, all features that the draft calls "draft only" (rebellion,
science hull, merit) are in code, and every entry is a grep target. The draft's
`Sources` list invents `src/`, `constants.js`, `src/pads.js`. Kept from it: the
abbreviation coverage and the canonical-term rule (both taken, stronger here).

## validation

- docs-only change: no tests owed (`AGENTS.md`: "docs, plans, worklogs, test
  files only | nothing").
- citation checker: a throwaway node script (in `/tmp`, not committed) parsed
  every `` `file.js` `IDENT` `` cite; the remaining reported items are the
  families I deliberately cite as `CORRUPTION_*`, `REBEL_*`, the `rule` mode
  names, and the `(seed, planet)` signature — all confirmed present by grep.
- `git diff --stat` covers `lexicon.md`, `AGENTS.md`, `drafts/lexicon-prompt.md`,
  `drafts/lexicon/compare.md`, this worklog.

## next step

the EMC wording sweep is now the only open doc problem the lexicon names: take
one pass over `gui_*.js` launch strings (29 lines use "rail"), moving them to
"EMC" where the word is the launcher and keeping "rail" only in the help copy
that explains the acronym — then rename the scan buttons (`gui_helper.js`) to
the aim-helper wording. Both are text-only; no test tier needed, but the button
labels are in `dom_smoke`'s reach if a label is asserted there.
