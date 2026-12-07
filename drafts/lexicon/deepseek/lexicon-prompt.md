# Lexicon task

Create `lexicon.md` in the repository root and link it from `AGENTS.md`.
`lexicon.md` is the project’s glossary: a fast lookup for agents and humans
who need to understand a term without reading the whole codebase and drafts.

## 1. Sources

Review every place a term is used or defined:

- main game code, configs, constants (`index.html`, `src/`, `constants.js`, …);
- all of `drafts/` (including subdirectories);
- plans (`archive/*-plan-*.md`, `plans/`, …);
- `README.md`;
- `AGENTS.md`.

When a term appears in several places, record the canonical source and any
divergence.

## 2. Output format

`lexicon.md` must contain:

1. **How to use this glossary** – one short paragraph and a status legend.
2. **Terms**, grouped by category (Core, Modes, Career, Ship, Science,
   Politics, Gravity, UI). Within each category sort terms alphabetically.
   Use a Markdown table:

   | Term | Definition | Unit / range / price | Source (file : symbol) | Status |
   |------|------------|----------------------|------------------------|--------|

   - **Term** – canonical name, common aliases in parentheses.
   - **Definition** – one sentence, ≤ 25 words.
   - **Unit / range / price** – if the project defines them; otherwise `—`.
   - **Source** – `path/to/file.js : PARAM_NAME` or `path/to/draft.md §section`.
     For terms with no single definition, list all relevant paths.
   - **Status** – one of:
     - `code` – defined and used in code;
     - `draft` – defined in a draft but not yet in code;
     - `undefined` – used without a definition anywhere;
     - `conflict` – different definitions in different files (explain in §3).

3. **Abbreviations and acronyms** – a small table mapping each acronym to its
   expansion and the term entry.
4. **Problematic terms** – a separate section listing:
   - undefined terms;
   - conflicting definitions (state both versions and their files);
   - overlapping terms (explain how they differ or should be merged).
5. **Cross‑references** – for each term, add a `See also` column or a footnote
   linking related terms.

## 3. Rules

- **Brevity** – the glossary is a search index, not a manual. One sentence per
  definition; do not repeat the README.
- **Project‑specific only** – exclude words obvious from their name that carry
  no special meaning (e.g. “planet”, “click”, “button”). Include a term only
  if a newcomer could misunderstand it or if it has a project‑specific meaning.
- **Verifiability** – every definition points to a file and symbol. If you
  cannot find one, set status to `undefined`.
- **Consistency** – use the same spelling as the code. Put alternative
  spellings in parentheses.
- **Maintenance** – add a final note: “Update this file when you add or rename
  a term. Run `grep` over the sources before committing.”

## 4. Example entry

| Term | Definition | Unit / range / price | Source | Status |
|------|------------|----------------------|--------|--------|
| EMC‑1 (Electromagnetic Catapult, tier 1) | The cheapest buildable launch rail; claims the planet and fires the ship for a battery charge. | Build cost `3.04`; shot energy varies with load and gravity. | `drafts/career-economy.md §2.1`; `src/pads.js : EMC_TIERS[0]` | code |