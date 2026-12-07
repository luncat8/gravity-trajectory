# Project lexicon task

Create or update [GLOSSARY_PATH] (default: lexicon.md). Write it in [LANGUAGE]
(default: the language the project's docs use). If the repository has an agent
guide, link the glossary there and add a duty to update it when a term is
introduced, renamed or redefined.

The glossary is a fast lookup of project terms without reading the whole codebase
and design history. It is not a manual, plan, backlog or changelog. Keep it to at
most [MAX_TERMS] entries (default: 80). If there are more candidates, keep the
ones most needed to understand the code and rules.

## Method

1. Inventory the repository: agent guide, README, code and configs, constants,
   schemas, tests, design notes, drafts, plans, user-facing labels and help text.
   Search each candidate term across all of them. A mention is not a definition;
   trace each definition to its owning file and exact identifier or section.
2. Decide authority. Executable code and tests define current behavior. Drafts and
   plans define proposals. Prose may explain intent but never overrides code.
3. Verify numeric values by running the project's code on a minimal example where
   feasible. Otherwise cite the literal definition and state that it was not
   executed.
4. If the project has no code, say so and treat the design documents as the
   authority.
5. Choose one canonical entry per concept. Take the canonical name from code
   identifiers and user-facing labels; if they differ, say which to use where.

## Entry format

One line per term, grouped by subject, with this field order:

**canonical term** (aliases) — one-sentence definition · values, units, range or
price, or — · `file` and exact `IDENTIFIER` or document section · status · tags ·
dedicated doc, if any

- Status says where the term is defined: `code`, `draft` (design document only),
  or `mentioned` (used without a definition).
- Tags are independent flags and may combine:
  - `conflict` — competing definitions; detailed under Problem terms;
  - `overlap` — the boundary with another term is unclear;
  - `unresolved` — an open question remains.
  Example: a term may be `draft` and `conflict`.
- Aliases and alternate spellings belong in the canonical entry as search targets,
  not as duplicate entries.
- Put exact identifiers in `backticks`. A family may be written as `PREFIX_*`.
- Keep the definition to one sentence, about 25 words before the values.
- Link a dedicated design or plan document only when it adds context beyond the
  definition.

## Sections

- Terms grouped by subject.
- `Draft-only ideas`: terms that exist only in design documents, kept apart from
  the shipped vocabulary.
- `Problem terms`: terms used without a definition; conflicts, with both versions
  and their sources, and the current behavior taken from the code; overlapping
  terms with an unclear distinction. When a ruling settles an item, fold it into
  the canonical entry and remove it from this section. Do not leave empty headings.

## Rules

- Do not invent definitions. Write "not defined" when a value or meaning is absent.
- Do not record history, decisions, version notes or repeated rulings. The
  glossary should read the same whether it is new or long-maintained.
- Do not change source files. Write only the glossary and, if applicable, the
  agent guide link.

## Before finishing

Check that every cited path and identifier exists in the cited file, that every
value matches its source, that statuses and tags match the evidence, and that
every conflict appears under Problem terms. Then report in chat the number of
entries by status and the most important problems.