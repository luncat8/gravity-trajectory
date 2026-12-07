# Project lexicon task

Create or update `[GLOSSARY_PATH]` (default: `lexicon.md`). If the repository has
an agent guide, link the glossary there and add the duty to update it when a
term is introduced, renamed or redefined.

The glossary is a fast lookup for project terms without reading the whole
codebase and design history. Replace bracketed paths with the repository's real
paths;

## 1. Discover the sources

Inventory the repository first, then review every relevant:

- agent guide and README;
- implementation, configuration, constants and tests;
- design notes, drafts and plans;
- user-facing labels and help text.

Search for each candidate term across all of them. Trace a definition to its
owning file and exact symbol or section; a mention is not a definition.

## 2. Decide what is authoritative

- Executable code and tests define current behavior and contracts.
- Drafts and plans define proposed behavior, not shipped behavior.
- Prose may explain intent, but must not override code.
- Verify numeric values by running the code when feasible; otherwise cite the
  literal definition and say it was not executed.
- When code and a design document disagree, record both. Use the code value for
  current behavior, mark the affected term `conflict`, and keep a proposal-only
  term `draft`; do not silently rewrite either source.

## 3. Choose the terms

Include terms needed to understand the domain, architecture, rules, units,
controls and ambiguous names. Exclude generic words, obvious implementation
details and one-off notes.

Use one canonical entry per concept. Put aliases and alternative spellings in
that entry as grep targets, not in duplicate entries. Choose the canonical word
from code identifiers and user-facing labels; if those contexts need different
words, say which to use where.

## 4. Write each entry

Use one compact line or table row per term, grouped by subject, with a fixed
field order:

**canonical term (aliases)** — one-sentence definition · values, unit, range or
price (or `—`) · defining `file` and exact `IDENTIFIER` or section · status ·
dedicated docs, if any.

- Keep the definition to one sentence and the whole entry brief.
- Put exact identifiers in `backticks` so the entry is a grep target.
- Expand an acronym in its entry. Add a separate acronym or word list only when
  it contains information not already in the entries; never duplicate rulings,
  values or history there.
- Link dedicated design or plan documents only when they add context beyond the
  definition.

Status is one of:

- `code` — defined in current code;
- `draft` — defined only in a design document;
- `mentioned` — used without a definition;
- `conflict` — competing definitions, explained in the problem list.

## 5. Separate proposals and problems

Put terms that exist only in design documents in a `draft-only ideas` section.
Keep a `problem terms` section for unresolved items only:

- terms used without a definition;
- conflicting definitions, with both versions and their sources;
- overlapping terms whose distinction is still unclear.

For a conflict, name the authoritative source for current behavior. Once a
naming question is settled, fold the ruling into the canonical entry and remove
it from the problem list. Do not leave empty headings.

## 6. Keep it a reference, not a history

Do not record implementation steps, version announcements, previous-agent
decisions or “what changed” notes. Do not repeat the same value or naming ruling
in several sections. The glossary should read the same whether it is new or
maintained for years.

## 7. Validate before finishing

- Every cited path exists.
- Every cited identifier appears in the cited file.
- Every numeric value matches its source; executed checks are distinguished
  from static reads.
- Statuses match the evidence and every conflict appears in `problem terms`.
- Aliases point to one canonical entry; there are no duplicate concepts, empty
  sections, broken links or worklog-style notes.
