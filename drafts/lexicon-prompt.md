Create `lexicon.md` in the repository root and add a link to it in `AGENTS.md`.

`lexicon.md` is the project's glossary of terms. Its purpose is fast lookup and understanding of terms without reading all the code and drafts.

1. **Sources** (review all places where these terms are already used or defined):
   - the main game code, configs, and constants;
   - `drafts/`;
   - plans and the README.

2. **Compile a glossary** of terms that matter for quickly understanding their meaning, with links to the game files, drafts, and plans that are dedicated to those specific terms, if any exist.

3. **For each term, include:**
   - The term, for example EMC-1.
   - A short definition in one sentence.
   - The unit of measurement, value range, or price, if the project defines them.
   - Where it is defined: the file path and parameter name.
   - Status: defined in code / defined in a draft / mentioned without a definition / conflicts with another definition.

4. **Separately, list problematic terms that:**
   - are not defined anywhere;
   - have different definitions in different files (state both versions and the files);
   - overlap in meaning.

- **Scope:** keep it brief and free of repetition. The goal is a reference and search index that helps the agent save context.
- **Exclusion:** do not include anything that is obvious from the name and carries no project-specific meaning.