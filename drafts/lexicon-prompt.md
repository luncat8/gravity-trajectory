Create `lexicon.md` in the repository root and add a link to it in `AGENTS.md`.

→ the link goes under `AGENTS.md` `## concepts`, with the duty to update the
lexicon when a term is introduced, redefined or renamed.

`lexicon.md` is the project's glossary of terms. Its purpose is fast lookup and understanding of terms without reading all the code and drafts.

1. **Sources** (review all places where these terms are already used or defined):
   - the main game code, configs, and constants;
   - `drafts/`;
   - plans and the README.

→ verify values by running the code (a node one-liner over the exported
constants), never by trusting prose: docs go stale and the lexicon must say
which one is current.

2. **Compile a glossary** of terms that matter for quickly understanding their meaning, with links to the game files, drafts, and plans that are dedicated to those specific terms, if any exist.

3. **For each term, include:**
   - The term, for example EMC-1.
   - A short definition in one sentence.
   - The unit of measurement, value range, or price, if the project defines them.
   - Where it is defined: the file path and parameter name.
   - Status: defined in code / defined in a draft / mentioned without a definition / conflicts with another definition.

→ one entry per line, grouped by subject, fixed field order (term · definition ·
values · where · status · dedicated docs); give the exact code identifier in
backticks so the entry is a grep target. status is one of the four words above,
tagged `code` / `draft` / `mentioned` / `conflict`.

4. **Separately, list problematic terms that:**
   - are not defined anywhere;
   - have different definitions in different files (state both versions and the files);
   - overlap in meaning.

→ one term per concept: the entry is titled with the canonical word, and a
word list settles every term the sources spell several ways (one word per
concept, the rulings in one place, not scattered). an entry the game does not
know yet lives under `draft-only ideas`; the problem list keeps only what is
still open, a settled term moves to the word list.

- **Scope:** keep it brief and free of repetition. The goal is a reference and search index that helps the agent save context.
- **Exclusion:** do not include anything that is obvious from the name and carries no project-specific meaning.