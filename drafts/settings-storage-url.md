
generalize and make more universal settings storage and presets list.
→ Unified in `gui_settings.js` (archive/0.8.12-worklog.md): all 46 gameplay and local viewer settings persist in `localStorage` under one declarative registry; essential shareable world/rule parameters sync to the URL (`seed`, `mode`, `universe`, `players`, `start`, `bot`, `you`, `src`, `speed`/`rate`, `fft`, `gs`, `fs`, `ws`, `ps`, `rs`, `ys`, `ht`, `pc`, `af`, `ga`/`gb`/`gh`, `cheat`) while URL links override the current session without overwriting stored defaults.

i think: all to local storage
essential that is worth to share by link - to url

presets = game mode + settings
→ Built-in `#presetPick` `<select>` at the top of `#cargoHud` (`career`, `career-fft`, `career-space`, `career-capital`, `career-gifts`, `career-hard`, `career-casual`, `career-crowded`, `lab`, `lab-fft`, `lab-ports`, `tour`, `tour-fft`, `route`, `money`, `money-heavy`, plus live `custom · <mode>`), keeping the `mode` radios below.

for clear storage and url, revert to default - make as top item in presets
→ Top item in `#presetPick` (`↺ reset default · clear saved`) clears all stored `localStorage` keys, strips URL query/hash overrides back to clean factory lab, and resets gameplay + local UI/sound/fold state; replaces `#periodicDefaultBtn`.
button copy co clipboard current setting. near presets list
→ `#settingsCopyBtn` (`⧉ copy`) beside `#presetPick` copies the current shareable URL (with `#presetLink` manual fallback).


