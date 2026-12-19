
bot log - should copy logs of players checked as bot. useful to select specific players (set he as bot before copy).
→ `copy bot log` filters the checked rows at copy time, including earlier human turns. No log panel; compact replay and full save are separate copies.

### shop

instead of 40 kg → 90 kg · 89 → 88 px/s
print preview diff on mouse hover and eye button to preview on press for devices without cursor.
in this example i expect 
40 kg · 89 px/s
40 kg + 50 kg · 89 -1 px/s
reserve width to not change. use dif color similar for all items with changed characteristics

replace copy with ⧉

### settings

url is for easy share and presets. think what settings should be saved to local storage (maybe view settings) to not overcrowd url. 
→ `periodic · FFT` stores its choice in localStorage (`gravity.periodic`): a plain open of index.html reboots the remembered topology before the last mode auto-starts; any address that names a world (`&fft=1`, a game hash, `?map=`) boots its own topology and never rewrites the stored default; the experimental panel's `clear default` button forgets it.
→ Generalized in `gui_settings.js` (archive/0.8.12-worklog.md): all 46 settings save to `localStorage`, essential gameplay settings sync to URL (session-only override on load), `#presetPick` at the top of `#cargoHud` provides 16 `mode + settings` presets with `↺ reset default · clear saved` as its top option, and `#settingsCopyBtn` (`⧉ copy`) copies the shareable URL.

### cheat panel

btn:
[+10cr]

cb:
[] Communism mode: all free or unlimited money (implement what is better and cleaner approach. for gameplay it looks same)
[] Test mode: install all stock upgrades

i recommend place panel under HUD right bottom.

### canvas gravity view modes

separate view modes:
- Field magnitude |a|
- True potential φ
log amplitude color scale - setting to range in the Small popover/context menu over radio button of select mode
adjust log or exponent factor to scale big gravity change to visible good looking range. 


Without precalc (and in endless), how should the potential view compute its smooth zones?
Low-res cell grid + bilinear interpolation. 1/8 seems ok for cpu but for endless map may be need 1/16 or disable if it will be slow.
gpu acceleration in corresponding plan, fallback to CPU

#### far out of map bodies

draw far gravity field as compressed border around map that represent distant gravity. use 5% min (canvas w h) border of canvas to draw distant gravity as compressed distance scale.
The far-gravity border's palette potential view show Absolute value as map - same colors.

→ **implemented** · `../0.8.34-plan-magnitude-view-and-far-border.md`: a new `magnitude` backdrop beside an unchanged `potential` (pull magnitude `|a|` and its alpha on the shared log base · span tone scale — log base slider 1…2, per-view log span (|a| 100, g 20), two red anchors — in a view popover; signed zone alpha for `potential`, coarse cell grid 1/8 bounded and periodic, 1/16 endless, precalc/FFT snapshot `|a|`, WebGL in `0.8.11`) and the far-gravity border in both `magnitude` and `potential` (5 % strips, 128 px stations, endless via a sliced converged `createFieldQuery` at tolerance ×16). The law is prototyped against the game's numbers in `../tone_lab.html` (log base · span won over the first three-law picker whose 1…2 slider was near-linear). True φ is deferred in `deferred/potential-phi-view.md` (Plummer with fixed zero/scale, torus mean-zero FFT, endless open).

## save

save canvas image in browser should save what i see. add context menu on canvas with composition image

agent suggest:

/* composite the three canvases into one PNG — no DOM, no CSS effects */
function saveCombinedPng() {
	const world = document.getElementById('c');   // OrbitScene does not export its canvas
	const out = document.createElement('canvas');
	out.width = canvas.width;                     // #g bitmap size (innerWidth * min(2, dpr))
	out.height = canvas.height;
	const c = out.getContext('2d');
	c.fillStyle = '#02060c';                      // the CSS body colour, not in any bitmap
	c.fillRect(0, 0, out.width, out.height);
	if (!fieldCanvas.hidden) c.drawImage(fieldCanvas, 0, 0, out.width, out.height);
	c.drawImage(world, 0, 0, out.width, out.height);
	c.drawImage(canvas, 0, 0, out.width, out.height);
	out.toBlob(blob => {
		if (!blob) return;
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = 'gravity-cargo.png';
		a.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}, 'image/png');
}
