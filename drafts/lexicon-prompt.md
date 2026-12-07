# Reusable lexicon task

Create or refresh a concise project glossary at `lexicon.md` in the repository root, unless the project already has an established glossary path. Link it from the repository's agent or contributor guidance when that exists.

The glossary is a fast reference for project-specific vocabulary, not a manual, plan, backlog, diary, or worklog.

## Review the sources

- First discover the repository's actual structure and conventions;
- Review relevant implementation and data sources (source code, configuration, schemas, constants, tests), plus the README, user documentation, plans, drafts, and agent/contributor instructions. Search subdirectories where appropriate.
- Identify the authoritative source for each definition. Verify computed values against the implementation or a focused existing test/command when practical; use the repository's normal workflow. Do not trust stale prose, invent paths or identifiers, or report an unverified value as current.
- When sources disagree, record the competing statements and their locations, and say which source governs current behavior. Do not silently turn a disagreement into a settled terminology decision.

## Scope and terminology

- Include only terms that are project-specific, easy to misunderstand, or useful for navigating the implementation. Exclude ordinary words whose names explain them.
- Use one canonical entry per concept. Put useful aliases and alternate spellings in parentheses on that entry; use separate entries only when the meanings differ.
- Group entries by useful subject and sort terms alphabetically within a group when that helps lookup. Avoid forcing categories that do not fit the project.
- Expand an acronym in its entry when the expansion is known. Do not create a second acronym or synonym list that repeats the glossary.

## Entry format

Use one compact line per term, with fields in this order:

```text
- **Canonical term (aliases)** — one-sentence definition (aim for 25 words or fewer) · relevant value, unit, range, or price · [linked source file] `SYMBOL` or document section · `implemented`
```

Use a local Markdown link for each source path where possible, and cite the exact symbol or section that supports the entry. Omit fields that do not apply; do not pad entries with empty values.

Use these status labels:

- `implemented` — present in the current product or implementation;
- `proposed` — defined in a plan or draft but not implemented;
- `mentioned` — appears in project sources without an authoritative definition;
- `conflict` — project sources give materially different definitions or values.

Add a **Source conflicts** section only when material source disagreements affect interpretation. Explain each once, briefly, and identify the source that governs current behavior. Put aliases and settled naming choices in the canonical entry, not in a separate word list. Do not add empty issue headings, duplicate cross-reference lists, or a catalog of every draft idea.

## Final check

Check that definitions are concise, values are verified, source links and identifiers exist, aliases are not duplicated as separate entries, and the glossary contains no task chronology, implementation history, or next-step notes. Update the repository guidance link or maintenance instruction if needed; keep process notes outside the glossary.
