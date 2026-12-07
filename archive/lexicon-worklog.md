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
