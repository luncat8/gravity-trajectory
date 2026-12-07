# Project lexicon task

Create or update `[GLOSSARY_PATH]` (default: `lexicon.md`). If the repository has
an agent guide, link the glossary there and add the duty to update it when a
term is introduced, renamed or redefined.

The glossary is a fast lookup of project terms without reading the whole
codebase and design history. It is not a manual, plan, backlog, diary or
worklog. Replace bracketed paths with the repository's real paths.

## 1. Discover the sources

Inventory the repository first, then review every relevant:

- agent guide and README;
- implementation, configuration, constants, schemas and tests;
- design notes, drafts and plans;
- user-facing labels and help text.

Search each candidate term across all of them. Trace a definition to its owning
file and exact symbol or section; a mention is not a definition.

## 2. Decide what is authoritative

- Executable code and tests define current behavior and contracts.
- Drafts and plans define proposed behavior, not shipped behavior.
- Prose may explain intent, but it must not override code.
- Verify numeric values by running the code where feasible (a node one-liner
  over the exported constants beats re-reading the literal); otherwise cite the
  literal definition and say it was not executed.
- When code and a design document disagree, record both. Current behavior is the
  code value, the term is marked `conflict`, and a proposal-only term stays
  `draft`; do not silently rewrite either source.

## 3. Choose the terms

Include the terms needed to understand the domain, architecture, rules, units,
controls and ambiguous names. Exclude generic words, obvious implementation
details and one-off notes.

Use one canonical entry per concept. Put aliases and alternate spellings in that
entry as search targets, not in duplicate entries. Choose the canonical word
from code identifiers and user-facing labels; where those need different words,
say which to use where.

## 4. Write each entry

Use one compact line per term, grouped by subject, with a fixed field order:

**canonical term (aliases)** — one-sentence definition · values, units, range or
price (or `—`) · defining `file` and exact `IDENTIFIER` or document section ·
status · dedicated docs, if any.

- Keep the definition to one sentence and the whole entry brief; aim for 25
  words before the values.
- Put exact identifiers in `backticks` so the entry is a grep target; a family
  may be cited as `PREFIX_*`.
- Expand an acronym in its entry. Add a separate acronym or word list only when
  it carries information the entries do not; never duplicate rulings, values or
  history there.
- Link a dedicated design or plan document only when it adds context beyond the
  definition. Use a Markdown link for the file path when practical.

Status is one of:

- `code` — defined in current code;
- `draft` — defined only in a design document;
- `mentioned` — used without a definition;
- `conflict` — competing definitions, explained in the problem list.

## 5. Separate proposals and problems

Put terms that exist only in design documents in a `draft-only ideas` section,
isolated from the shipped vocabulary.

Keep a `problem terms` section for unresolved items only:

- terms used without a definition;
- conflicting definitions, with both versions and their sources;
- overlapping terms whose distinction is still unclear.

For a conflict, name the authoritative source for current behavior. Once a
naming question is settled, fold the ruling into the canonical entry and remove
it from the problem list. Do not leave empty headings.

## 6. Keep it a reference, not a history

Do not record implementation steps, version announcements, previous decisions or
“what changed” notes. Do not repeat the same value or naming ruling in several
sections. The glossary should read the same whether it is new or has been
maintained for years.

## 7. Validate before finishing

- Every cited path exists.
- Every cited identifier appears in the cited file.
- Every numeric value matches its source; executed checks are distinguished from
  static reads.
- Statuses match the evidence and every conflict appears in `problem terms`.
- Aliases point to one canonical entry; there are no duplicate concepts, empty
  sections, broken links or worklog-style notes.
