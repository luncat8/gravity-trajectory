# 20261218 — trade/photo tabs, mode caption, HUD fold, pause focus & bot-row hold

Request (user): orbital trade and photo share one fixed-size panel with 2 tabs and an
`auto-switch to photo` checkbox on by default; a collapse button on the HUD; the
`gravity cargo` caption prints the current game mode name; no focus kept on checkboxes
(and other controls) that steal Space from pause; pause must still work when a bot row
is selected; fix and push.

## what changed

- `index.html` — the `#photoCard` aside left the left-HUD stack and became the photo
  pane inside `#tradeHud`: `trade` / `photo` tab buttons + `#photoAutoSwitch`
  (`auto-switch to photo`, checked), `#photoBody`, `#photoEmpty` (empty tab state).
  The cargo panel kicker gained `id="cargoKicker"` (was the literal `gravity cargo`).
  `#flightHud` — the one stack panel without a header button — got `#flightFoldBtn`.
- `style.css` — `#tradeHud:not(.folded)` is one fixed box (`clamp(240px, 44dvh, 340px)`,
  flex column): the tab swap can never resize the column; `.panelTabs`/`.panelTab`/
  `.tabFlag`, the pane styles (image/art flex into the frame, `.photoEmpty` dashed
  frame), the fold rule now hides `.panelTabs` and `#photoCard`, and
  `#flightHud.folded > :not(.panelHead)` collapses the flight body.
- `photo_deck.js` — owns the tabs: `setTab`/`syncEmpty`/`clearContent`, `autoFlipped`
  (the deck put the player on the photo tab and owes the return), `hasContent`.
  `openCard`/`showToast` flip only when the auto-switch box is on and then run the old
  `HIDE_MS`/`TOAST_MS` timer; `hide()` returns to trade and clears the content,
  `dismiss()` (×) additionally drops a queued toast; `toast()` returns early with
  auto-switch off (the ledger already settled the money, nothing is lost — the same
  reasoning as the lite gate). `dismiss` and `setTab` joined the public API; `visible()`
  still reads `!card.hidden`, so the tab state *is* the visibility contract the tests
  already speak.
- `gui_settings.js` — `photoAutoSwitch` (default true, local-only, applied in
  `applyStoredLocalSettings`, reset in `resetAllSettings`, written only by the
  checkbox change so a plain restore still rewrites nothing) and `fold.flightHud`.
- caption: `gui_hud_game.js` `refreshGameUi` sets `#cargoKicker` from
  `RULE_HELP[…].name` — `lab` when no run, `free fly practice` for the practice,
  otherwise the rule's own help name (`career · catapult network`, `tour`, …), the
  same name the help drawer titles the mode with.
- pause focus: `gravity_gui.js` releases a pointer-ticked checkbox/radio/select
  (`pointerdown`/`pointerup` mark the pointer, `change` inside 600 ms blurs; a click
  with `detail` blurs an already-checked radio after activation; a keyboard-driven
  change keeps its focus for tabbing) and `spaceHeldByTarget` narrows the Space-blockers
  to text entry, SELECT, checkbox and radio — a focused range slider no longer eats
  pause. Buttons already fell through to pause and still do.
- bot-row pause: `worldHold` (`gravity_gui.js`, next to `careerPaused`/`slotPaused`)
  is a shared hold `syncCareerPause` reads; `gui_aim.js` `toggleFlightPause` no longer
  refuses a bot seat — from a bot row Space/`P`/the time button holds the world clock,
  and the next press releases it (and any human hold with it); from a human row a
  pending world hold is released by the same press. `refreshCareerClockUi` keeps the
  time button live on a bot row, marks the held state and names it
  (`Release the world clock`). Cleared on `stopGame` and on a fresh career start,
  folded into the auction close, derived back on saved-run/recording restore
  (`careerPaused && no human holds && no auction && not halted`), recorded through
  `careerRecordingMark`/`Capture` like any other hold.

## validation

- `career_pause_test` — extended: bot row holds/releases the world clock on Space/`P`,
  the held clock does not step, the time button stays enabled, and a pointer `change`
  blurs a checkbox while a keyboard one keeps focus. Passes.
- `multiplayer_pause_preview_test`, `multiplayer_impulse_test`, `multiplayer_career_test`,
  `cheat_panel_test`, `settings_presets_test` (plain restore rewrites nothing — the new
  setting is read-only on boot), `lite_mode_test` (postcards still gated), `career_replay_test`,
  `trade_view_dom_test`, `economy_page_test` — pass.
- `run_fast` full tier — all pass (`balance_knobs_test` known red, untouched).
- `dom_smoke` — run once for the page plumbing (index.html, wiring): the photo flow
  now asserts through the tabs (close → trade, `photoTabBtn`/`tradeTabBtn` swap), the
  fold list gained `flightFoldBtn`, and the career boot checks the mode caption.
- `experiments/dom_stub.js` — elements parse their `type` attribute and record `blur()`,
  so the focus handoff is assertable headlessly.
- known red, not ours: `career_evacuation_test` fails with
  `YOU history differs at step 3167` **identically at the base commit** (checked by
  stashing this work).
- `layout_check.js` / `run_webgl-smoke.py` need a browser (no playwright/chrome in this
  sandbox) — not run here.

## next step

- a browser pass over the fixed `#tradeHud` box at narrow widths (`layout_check.js`
  viewports): the tab row wraps the auto-switch label under ~260 px rails and the
  photo frame shrinks with `clamp(240px, 44dvh, 340px)` — worth eyeballing, and the
  browser-only layout suite should run where chrome exists.
- if the postcard's 9 s return feels short now that the photo is a tab, consider
  keeping the content after `hide()` (the empty frame currently follows every return).
