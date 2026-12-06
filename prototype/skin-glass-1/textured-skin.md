# textured-skin — prototype

Design prototype for the 0.8.20 textured skin: **solid fill + glass panels**
for a space-sim console look.

- `textured-skin.html` — mock of the game screen (top bar, career drawer,
  scoreboard, cargo, flight HUD, bridge display, texture-sheet legend).
- `textured-skin.css` — the skin itself: the two panel families and their
  shared anatomy. This is the file the plan (§5) lands in `style.css`.
- `textured-skin.js` — starfield backdrop + the live solid/glass switch
  (the "switch" button swaps the four panels between the families).
- `textures/` — the four generated tileable textures (512 px): `panel-metal`
  (solid fill), `panel-steel` (solid fill light), `panel-glass` (glass),
  `panel-hazard` (warning strip). Prompts: `photos/prompts-textured-skin.md`.

Open `textured-skin.html` in a browser or serve this folder — no build, no
modules, `file://` friendly.

Design rules it proves:

1. Solid fill = flat base + texture at `soft-light` + bevel gradient; no blur.
2. Glass = translucent fill + frosted texture at `overlay` + ice rim; keeps
   `backdrop-filter`.
3. The hazard strip is the only pattern, and only on critical bars.
4. Both families share one anatomy, so panels are interchangeable — the
   switch button demonstrates that live.
