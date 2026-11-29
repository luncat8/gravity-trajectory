# dom_smoke green again — the 0.4.17 commercial-exit known red

## why it was red

`0.4.17: no landing with a commercial exit from HQ` had been in `KNOWN_RED` since
before `68905ee`. It was a stale fixture, not a game bug. On seed 42 every settled
padless planet reachable from the HQ prices its exit as `build`. A probe over seeds 1,
3, 7 and 42 and every planet found no `commercial` exit anywhere.

- The commercial EMC-1 (1.5 kWh) and a starter EMC-1 + BAT-1 have the same cap
  (91.65 px/s for the dry ship). So `legExitSpeed` returns the same exit speed for
  both.
- The commercial fee is `2.00 + 2.50 × kWh`: 3.43 at the usual 68.7 px/s exit. The
  starter build costs 3.04. `careerDeparture` keeps the cheaper one, so the commercial
  rail only wins when the lowest probed speed (~52 px/s, below the ~59 px/s break-even)
  lands, and on these worlds it never does.

Two more stale blocks were hidden behind the first throw:

- 0.4.25 book-seeded helper: the fixture logged 96 visits to one planet, 30000 steps
  apart. A row at step 0 is a spawn-inside stay, and wear ends the observation device
  at ~11100 steps (`forecastReportUntil`). So the seed priced 0, and a fresh +0.43
  scan won.
- The planet-count block expected the old 13-planet career. The classic career is
  `CLASSIC_CAREER_PLANETS` (16).

## change (tests and notes only)

- `experiments/dom_smoke.js`
  - 0.4.17: accept a padless landing with a starter-tier exit (`commercial`, or a
    `build` of `CATAPULTS[0]`). The fixed predicted gain goes to 5.00 so the net
    clears the exit and the wear. `source` is copied before the next
    `careerDeparture` call overwrites the shared scratch.
  - 0.4.25: spread the visits round the paying planets inside the report window, and
    check the seed prices above 5 before pressing the helper.
  - Planet count: read `OrbitWorld.CLASSIC_CAREER_PLANETS`.
- `run_fast.js`: `dom_smoke.js` removed from `KNOWN_RED`. `experiments/README.md`
  and `findings-pitfalls-skills.md` updated.

## validation

- `node experiments/dom_smoke.js`: `SMOKE OK`, 170 s. The 0.4.17 block reports a
  `build exit` on seed 42.
- A scratch copy with a logging `check` showed no other `CHECKFAIL` before the
  fix of the last two blocks.
