# lexicon — this repo vs the deepseek draft

`drafts/lexicon/deepseek/` is an independent run of the same task
(`drafts/lexicon-prompt.md`). Kept here as a comparison, not a source: its
`lexicon.md` is not maintained and several of its values are wrong.

## verdict

This repo's `lexicon.md` is the better base by a wide margin, mostly because its
values were read out of running code. The deepseek draft is a plausible reading
of the README, and the README is stale in places, so the draft inherited the
staleness.

## what the deepseek draft gets wrong

| entry | deepseek | code |
|---|---|---|
| globe/universe | 48 active planets, cap 192 | 26 (16 career), 104/64 FFT, cap 192 (`orbit_world.js` `DEFAULT_PLANETS`) |
| gravity | seeded −1…+3.5 | −1…+5, 0.05 grid, stretched tail (`planet_gravity.js` `MAX` 5, `BODY_MAX` 3.5) |
| commercial EMC | 2.00 + 2.50/kWh | 1.22 + 1.01/kWh (`game_network.js` `COMMERCIAL_BASE`/`COMMERCIAL_KWH`) |
| launch-acceleration wear | 8.9–50 % | 10 % at 2.0 m/s² … max 50 % (`game_ship.js` `WEAR_EMC`) |
| rebellion | draft only | in code since 0.5.12 (`game_politics.js`) |
| science hull / merit / RU | draft only | in code (`orbit_science.js` `MERIT`, `createHull`) |
| maxdist strip | — | 4800×1000, 78 planets (`gravity_game.js` `MAXDIST_W/H/PLANETS`) |
| sources | `src/pads.js : EMC_TIERS[0]`, `constants.js`, `index.html` as a code file, `drafts/map.md` for FFT | flat root `orbit_tech.js` `CATAPULTS`; no `src/`, no `constants.js` |
| identifiers | almost none | exact grep targets per entry |

Its "Sources" list is invented (`src/`, `constants.js`, `src/pads.js`), so the
verifiability rule of the prompt is broken at the first step.

## good ideas worth keeping (now in this repo's lexicon)

- **abbreviation table** — EMC/FFT/FT/HOLD/HQ/IMP/OBS/RU/SP expanded in one
  place. Taken as the `## word list` + the acronym spelled out in each entry's
  first line (a separate table duplicated every entry and went stale faster).
- **one canonical term, aliases in parentheses** — deepseek derived it from code
  naming. Taken, made stronger: the entry is *titled* with the canonical word
  and the rulings live in a dedicated `## word list`, so "which word wins" is
  answerable without reading the whole glossary.
- **status must name the file and symbol, else `undefined`** — taken.
- **"update this file when you add or rename a term"** — already in `AGENTS.md`.
- **alphabetical order inside a group** — rejected: the groups are the
  gameplay story (world → planets → clocks → money → pads → ship → science →
  politics → tasks → companies → maps → views) and reading them in order is a
  tour of the project; alphabet kills that and buys nothing with ~100 entries.

## what the deepseek draft does not have at all

the problem list has 7 bullets and no values behind them; the draft has no
`draft-only ideas` shelf, no "which value is current" statement per conflict,
no clocks section (game second, pad second, wait, pace are needed to read any
constant), and no GUI-action vocabulary (scan buttons, presets, cheats).

## the rule both drafts agree on

values come from the code, not prose. The difference between the two documents
is that one followed it.
