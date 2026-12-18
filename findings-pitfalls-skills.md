# findings, pitfalls, skills

## headless browser in a bare sandbox

`@sparticuz/chromium` + `puppeteer-core` from npm gives a Chromium binary, but
this image lacks `libnss3`, `libnspr4`, `libnssutil3` and has no apt/network for
Debian packages (only npm/pypi/GitHub are reachable). Chromium only imports a
small, fixed set of NSS symbols, so three stub shared objects are enough:

- list the exact imports: `objdump -T /tmp/chromium | grep UND | grep NSS`
	(gives `symbol@NSS_3.x` pairs);
- generate one `void *sym(void) { return 0; }` per symbol, `NSS_VersionCheck`
	returning 1, and a linker version script mapping each symbol to the exact
	version node Chromium requires (`NSS_3.2`, `NSS_3.3`, `NSS_3.4`, `NSS_3.6`,
	`NSS_3.9.2`, `NSS_3.30`, `NSSUTIL_3.12.3`);
- link `libnss3.so` with that script, plus trivial `libnspr4.so` and
	`libnssutil3.so`;
- launch with `env: { ...process.env, LD_LIBRARY_PATH: '<dir>' }`.

TLS is dead with stubbed NSS, but `http://127.0.0.1` screenshots and pointer
automation work. Three extra details matter on Puppeteer v24+:

- pass `headless: chromium.headless` (`'shell'`) and `deviceScaleFactor: 1`
	(a 2x retina framebuffer can exhaust a 64 MB container `/dev/shm`);
- also export unversioned `PR_*` / `PL_*` symbols into `libnspr4.so`;
- implement `PR_Now()` with `clock_gettime(CLOCK_REALTIME, &ts)` in microseconds
	instead of returning `0`, otherwise software-composited screenshots stall
	waiting for a non-zero NSPR clock tick.

Kills the "no visual check possible" dead end.

`@sparticuz/chromium` 153 differences: ESM only (`import chromium from
'@sparticuz/chromium'`; `require` returns no `executablePath`) and
`chromium.headless` is undefined, so pass `'shell'` directly. A `file://` page
works without a server. Costs and traps observed with this page:

- each screenshot of the animating 1440x900 canvas takes ~8 s (JPEG) / ~14 s
	(PNG) with or without a real `PR_Now`; keep captures few;
- rAF timestamps are a synthetic 16.7 ms; measure frame cost with `Date.now()`
	deltas inside `requestAnimationFrame`;
- `waitForFunction` (rAF polling) hung past its timeout; poll with
	`page.evaluate` plus a 250 ms sleep;
- `file://` has no clipboard permission, which conveniently exercises the copy
	fallback.

### shorter route (0.5.21): no stub libraries, sub-second shots

`@sparticuz/chromium` 153 carries the missing libraries itself:
`bin/al2023.tar.br` holds real `libnss3`, `libnspr4`, `libnssutil3` and friends.
The package inflates it only on Lambda, so do it once by hand and point the
loader at it — no gcc, no version script, no `PR_Now` stub:

	import chromium, { inflate } from '@sparticuz/chromium';
	await inflate('node_modules/@sparticuz/chromium/bin/al2023.tar.br'); // -> /tmp/al2023/lib
	puppeteer.launch({ executablePath: await chromium.executablePath(), args: chromium.args,
		headless: 'shell', env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023/lib' } });

Install both packages in `/tmp` (`npm i @sparticuz/chromium puppeteer-core`, 6 s),
never in the repo. Launch takes 0.3 s; the page loads from `file://` in 6 s.

- the animating canvases are what makes a shot slow: set the state through
	`GravityScene`, let ~1 s of frames paint the HUD, then stop the loop with
	`page.evaluate(() => { window.requestAnimationFrame = () => 0; })`. The first
	clipped shot still drains ~20 s of queued frames, every later one takes
	under a second (unfrozen, the second shot took two minutes and the third
	timed out). DOM changes made through `GravityScene` after the freeze still
	render, since `refreshGameUi` writes classes synchronously;
- judge pixels at `deviceScaleFactor: 1` and magnify afterwards: open a second
	page with the PNG as a `data:` URI and `image-rendering: pixelated` at 3×
	(a `file://` image is refused by a `setContent` page);
- a component's CSS variants are compared fastest on a static page that links
	the repo's `style.css` and hand-writes the markup: 2 s per shot.

## a canvas resize is a blank frame, so keep it off the hot path

`canvas.width = …` clears the bitmap even when the value does not change. A
resize therefore blanks the map until the next paint, and a resize driven by a
game event blinks once per event. The endless window showed it clearly: every
chunk-seam crossing called `scene.syncTopology()` (a full `resize()`: backdrop
re-cut, camera re-projection) and `resizeOverlay()` (both canvas bitmaps wiped),
so a ship on a slow eastward coast lost a frame at each 1024-unit seam — the
"map blinks every few seconds, depending on motion" complaint. The raster field
canvas was already re-rendered every frame from the shared camera, so the pair
was pure waste. Rule: a roster/window change marks the paint dirty
(`OrbitScene.markStillDirty`) and invalidates the field raster; only a real
topology or viewport change may resize. Measure it before and after with a
luminance probe rather than by eye:

```js
// opaque pixels of the map canvas after one frame; 0 = the blank frame
small.drawImage(document.getElementById('c'), 0, 0, 320, 200);
const d = sctx.getImageData(0, 0, 320, 200).data;
for (let i = 3; i < d.length; i += 4) if (d[i] > 8) opaque++;
```

At 18 seam crossings the old code blanked 2 frames and 1 other; with the resize
gone, 25 crossings blanked none. A seam still changes more pixels than a steady
frame (the roster slid), which is correct — the test is "no blank frame", not
"no change".

## a per-planet fact in an endless window is keyed by stable id, never a slot

The career market's `empty`, `heavy` and `gas` arrays are index-keyed, and that
is fine for a fixed roster. An endless window moves the indices under them at
every seam (`applyEndlessWorld` rebuilds the 5×5 roster, `remapEndlessIdentities`
re-points the identities that matter). `deriveEndlessGas` was already a hash of
the stable id, but the wild-world slice was not: `deriveEmptyWorlds` had picked
the *tail slots*, so after a crossing the uninhabited verdicts stayed on slots
13–15 and hopped to whichever planets arrived there — and because `hq` moves on
a crossing (the pinned home chunk re-orders the roster), the home sometimes wore
a wild flag. Derive both rosters from the same id hash (`endlessPlanetKey`,
`ENDLESS_WILD_SALT`), keep the home out by index, and re-derive plus
`tradeSim.setEmptyMask(...)` on load *and* inside the remap. Catching it needs an
identity check, not a count: snapshot `{id → flags}` across a dozen crossings and
fail on any retained id whose flags moved.

## a live DOM span must re-read its value, not trust the block that rendered it

`syncPadChargeUi` wrote into `#careerShopCharge` because the node existed. After
an endless seam remapped the shop's pinned planet to an uninhabited world, the
span was still there and the pad under it became `EMPTY_PAD` (battery `null`), so
the offscreen HUD sync threw `Cannot read properties of null (reading
'capacity')` from inside the `requestAnimationFrame` loop — every frame, in the
console, with the panel frozen. Two rules: the setter takes a nullable pad
(`if (!el || !pad || !pad.battery) return`), and the sync asks the live game
whether the readout is still backed (`padChargeShown(career, planet, pad)`) before
writing it; the block rebuilds on the next career event. The stack line
numbers are worth trusting: when a report names `gui_shop.js:959` and the
checkout's `setPadChargeUi` starts on 958, the reviewer is on the same file.

## state marks on a grid row (scoreboard pause hatch)

- give every meaning its own channel: on the scoreboard, colour and the left bar
	say *who* (and some rivals are amber/yellow), the border and tint say
	*selected*, so a paused row is a background **pattern** plus a glyph — a
	yellow border would read as "R3 selected";
- state rules must set `background-color`, never the `background` shorthand: a
	more specific `:hover` / `.isActive` shorthand resets `background-image`
	and silently erases another state's hatch;
- a pseudo-element placed explicitly into an occupied grid cell pushes the
	auto-placed siblings into a new implicit row (the row grew 13 px): give the
	siblings an explicit `grid-area` and the pseudo-element can share a cell;
- `* { box-sizing: border-box }` does not match `::before` / `::after`.

## long suites and the page stub

- `experiments/dom_stub.js` reads `index.html` and every script once, at
	`require` time: a suite already running keeps testing the tree it started
	with. `dom_smoke.js` takes ~2 min of CPU in a 2-core sandbox (~15–25 before
	0.7.9), so start it in the background on a snapshot and keep working:
	`git ls-files -z --cached --others --exclude-standard | xargs -0 -I{} cp --parents {} /tmp/snap/`;
- never `pkill -f experiments/dom_smoke.js` from the agent shell: the pattern
	is in that shell's own command line, so it kills itself first.

## 60 Hz frame-time guards vs VSync timestamp jitter

Browsers coarsen `performance.now()` / `requestAnimationFrame` timestamps for
Spectre mitigation, so a steady 60.00 Hz loop delivers alternating deltas such
as `16.5 ms`, `16.7 ms`, `16.8 ms`. Comparing directly against `1000 / 60`
(`16.667 ms`) falsely classifies half of normal 60 fps frames as drops. Smooth
with an EMA (ignoring background-tab gaps `> 120 ms`) and put the drop threshold
at `17.5 ms` (~57 fps).

## HUD panels over an interactive canvas

Read-only HUD cards sitting in screen corners overlap edge world bodies (`P0`
under top-left, `P1/P15/P21` under top-right at `1280x800`). Give panel
containers `pointer-events: none` and opt interactive children (`button`,
`input`, `label`) back into `pointer-events: auto` so planets behind translucent
HUD text stay selectable and launchable.

### aiming through the panel

A panel that sits over the screen corner where the ship's pad happens to be is
a dead end when the canvas is the only pointer target: the press hits the
panel, nothing happens, and the player has no way to aim at all. Let the press
on the panel **padding** fall through to a world pick, but only when it lands on
a body the ship may launch from and only outside `button, input, select, label`
— then a normal drag starts. Panels are translucent and the pad is the biggest
thing there, so the hit is predictable; `pointer-events: auto` on controls keeps
every real control above it.

### one flat mode row instead of mode + rule

`lab | game` with a `[hidden]` rule group inside is two decisions for one
choice, and a JS-hidden box is a layout the CSS cannot see (the panel reserves
no space for it, `:has()` selectors cannot reach it). Ship one flat radio row
keyed by rule name (`lab` is the "no rule" value) and let the same table drive
labels, the help drawer preview, `?mode=`/`?rule=` parsing and the run restart;
a single `syncModeRadios()` called from the HUD refresh makes the DOM a function
of `game.on ? game.rule : 'lab'`, so links and console calls cannot desync it.

## DOM smoke test without a browser

`experiments/dom_smoke.js` loads the classic scripts in `node:vm` with a stub
`document`/canvas that records `fillText`/`stroke` counts, then dispatches the
real event handlers (`pointerdown`/`move`/`up`, `input`, `change`, `click`,
`resize`) and asserts the HUD text. Cheap regression net for interaction
plumbing that a physics-only benchmark cannot see.

Generated markup is exercised by firing the *panel's* `click` with a
`{ target: { dataset } }` shaped event (the page delegates and reads
`data-act` there) — the stub element has no real `dataset`, `closest` or
`contains`, so helper functions that use them must guard as the page does. Read
the real `data-*` values out of the rendered `innerHTML` instead of hard-coding
tier indices; that is what caught the hold table starting at tier 0.

The stub lives in `experiments/dom_stub.js` (`loadPage({ hash, clipboard })`)
and reads the script list, element ids and initial `disabled` / `hidden` /
`checked` attributes from `index.html`; hand-kept lists broke as soon as a
script was added. Its fake `performance.now()` only moves between frames, so
wall-clock budgets never trip: a flying cargo's continuation traces the full
240 s every frame. Keep vm flights short and do not read vm timings as
browser timings.

The stub's `navigator.clipboard.writeText` records the text synchronously and
then returns a resolved promise. Assert `env.clipboardText` right after the
click; anything done in the `.then()` (a "copied ✓" notice) is a microtask and
is still empty in the same synchronous segment. The no-clipboard fallback path
(notice set directly) is the one to assert synchronously. Also remember a newly
added script must go into `index.html` — a module that only worked under node
(`require`) stays `undefined` in the vm until its tag is added.

## throttled HUD vs pointer feedback

Throttling a whole HUD to ~10 Hz is fine for clocks and stats but hides the
effect of fine-grained input: the aim readout lagged the pointer and made a 1/20
sensitivity look 8x coarser. Split the readout that follows the pointer out of
the throttle instead of lowering the interval.

## precision mode needs delta accumulation, not absolute mapping

Mapping the grip straight to the pointer makes any "precise" mode impossible:
the moment the factor changes, the grip jumps back under the cursor. Accumulate
`grip += (pointer − lastPointer) * factor` instead, in floats (a 0.05 factor
applied to a 10 px event delta must stay 0.5 px, not be rounded), and always
update `lastPointer` on every event, also when no aim is active. Verified with a
real pointer in headless Chromium: 100 px of travel at 1/20 gave ~7 px/s of the
~290 px/s full range.

## deterministic replays over a real-time frame loop

- One time base for everything replayed: integer fixed steps. The secondary
	sim advances to an exact target (`advanceTo(fieldT)`) after each physics call
	instead of accumulating frame deltas; its event queue drains in time order,
	so random chunking reaches the same state (check with a fingerprint that
	includes exact `t`).
- Quantise inputs before anything uses them (angle `2^-20` turn, speed
	`2^-10` px/s) so prediction, flight, link and replay see identical doubles.
- Snapshot mutable inputs at launch (the port roster) and lock edits mid-flight.
- Prove it by replaying one recorded run at different cadences (144 Hz,
	4–45 ms jitter with 120 ms stalls, `×16`, synchronous skip) and comparing
	`String(double)` fingerprints, not rounded readouts.

## cross-engine float determinism

IEEE `+ − × ÷ sqrt` are exactly rounded everywhere; only `Math.sin`/`cos`/…
may differ by an ulp between engines. Measure instead of vendoring trig: nudge
inputs with `nextUp` (a `Float64Array` + `BigInt64Array` view, `i64[0] += 1n`)
and compare live flights. Here: 5 616 flight pairs, 0 outcome flips, max end
drift 1.4e-6 px. Measure on double state (`cargo.x`); the `Float32Array`
prediction buffers round away exactly the differences being measured.

## small pitfalls

- An author `display: flex/grid` rule beats the UA `[hidden] { display: none }`;
	add `[hidden] { display: none !important; }` once.
- `t += DT` drifts: 801 × `1/120` accumulates to `6.6750000000001215` (`6.68`)
	while `801 * DT` is `6.675` (`6.67`). Derive displayed times from step counts
	when they sit next to step-based scores.
- A greedy search with the page's own predictor finds 26 / 26 tours in two long
	shots or eight 20 s hops, so in benches scripted with it, assert that each
	planned shot actually fired: after completion, launches are locked.

## watching a deterministic sim at any speed

- Change the pace, not the steps: keep the fixed `DT` integrator, accumulate
	`dt · multiplier` and feed it in capped slices (`1/60 s`). A replay then stays
	a pure function of its shot list, which is exactly what the verification
	bench proves at ×0.25 and ×16.
- Cap the slices per frame (measured: 128 × 1/60 s is under 4 ms for 26 bodies)
	and clamp the total multiplier (×32) so a stall cannot turn into a catch-up
	spiral. Drain the accumulator when a flight ends, or the next shot starts
	with a burst.
- Keep world-rate and watch-speed separate. The world rate feeds `fieldT` and
	changes the physics; the watch multiplier must not, or a link recorded at one
	rate will not replay at another.

## optional user art without a manifest

- Resolve a picture by trying a candidate chain and advancing on the image's own
	`error` event (variant → plain, jpg → png); a miss costs one failed load and
	nothing else, and the CSS placeholder stays until a `load` fires.
- Remember the last URL that loaded and restore it synchronously: otherwise
	every reopen flashes the placeholder and refetches.
- Keep the fallback visual in the same element with a type class
	(`.photoArt.gas`), so the card's height and the layout maths do not depend on
	whether art exists yet.

### prompt variants and era anchors

- A caption pack can carry several paragraphs per caption; a blank quoted line
	separates variants. The queue writes one file per paragraph (`circus.jpg`,
	`circus-2.jpg`) instead of reseeding one text, and a planet caption still
	cycles its texts under `--variants`.
- Era-loaded nouns ("circus", "cannon", "town", "spyglass", "maritime flags")
	drag image models to the 19th century. Lead with the era ("bright near-future
	spaceport"), describe architecture as materials and geometry ("white
	composite, brushed aluminium, ribbed concrete, lit window bands"), and keep
	the period word only as a modifier ("space-circus"). Put the excluded era in
	the negative field, never in the prompt: a negation inside the prompt still
	activates the tokens it names.
- Make the subject small and the machine large: a big figure makes the model
	spend its capacity on the person and fill the background with a stock town.
- `anime` alone pulls a fantasy-European background; pair it with a hard-surface
	anchor ("2D anime film still, hard-surface science-fiction design") and one
	named light ("hard midday sun from the upper right").

## derived run state that must survive across flights

- When a per-flight log is derived from a run-cumulative mask (the purse from
  `visited`), keep the "already logged" mask run-cumulative too and reset only
  the log array at launch. Resetting both re-logs every previously visited
  system on the flight's first new visit — the money bench caught it as
  cumulative per-flight rows and an inflated purse in one run.
- Derive money (or any score side-state) in one place from integer step counts
  (`Δt = steps · DT`), never from wall time: the purse then replays
  bit-identically at any playback speed, and the link never has to carry it —
  recompute and show it in the verdict instead.
- Deduct a gated cost at the moment of gating (launch), pay the gains at event
  time; a state bit per condition in the launch-button cache keeps the label
  truthful when a flight ends while the button is already disabled.

## lockstep shared-market rivals and sliced search

- Check `liveSteps >= stepLimit` at the **end** of the `N`-th `stepOne()` (as
  well as guarding `stepLimit <= 0` at entry): checking only on entry leaves
  `status === STATUS_FLYING` after step `N` and requires a dummy `(N + 1)`-th
  loop pass during replay, advancing any external lockstep counter (`clockSteps`,
  rivals) one step further on replay than on a live `abort()`.
- Bound background search slices by **both** wall milliseconds (`3 ms`) and
  candidate count (`SLICE_CANDIDATES = 64`): in a real browser the wall budget
  protects `emaFrameMs` (`< 16.7 ms`), while in `dom_stub` (`performance.now()`
  fixed within a frame) the candidate cap prevents draining 1,440 lookahead
  traces in one tick and exercises multi-frame `thinking N %` paths.
- In a 26-planet growing market (`k · Δt` per planet), total map accrual scales
  with `26 · k`: `k >= 0.0125/s` (`0.325/s` across the galaxy) floods 10-shot
  purses past `$30`, whereas `k = 0.00625/s`, `init = +0.25`, `cap = 0.75`,
  `purse0 = 3.00` against a `1.00` launch cost forces players to chain 4+ aged
  planets and steer away from clusters recently harvested by rivals.


## numbers that decide a purchase

- Compute a shop's promise from the same function the engine gates on
	(`OrbitTech.speedLimit` with the *full* battery, the shipped mass and the
	experimental force scale), never from the currently charged pad and never
	from a copy of the formula. The drawer, the canvas plate and the launch
	button then cannot disagree, and a slider move only has to re-render.
- Say what a purchase *changes*: the rail row prints `92 → 119 px/s`, the
	battery row prints the cap it would add (usually nothing while the rail is
	the limit), and the panel row prints `+N kWh · ready in N s` from
	`solarCharge` and full-cap `launchEnergy`. Any action that advances the
	world (`wait · 30 min`) should preview its settled numbers from the exact
	step count and leak/charge/board/market formulas that execute it. A row or
	action without a number is one the player cannot judge.
- Put the deciding number before the gear id in a `<select>`: a narrow picker
	clips the tail, and `P4 · 118 px/s · EMC-2` survives that better than
	`P4 · EMC-2 · 118 px/s`.
- Mass is a purchase too: a heavier part buys nothing a lighter one does not, so
	every ship-part row prints what it adds (`8 → 24 t`, `40 → 90 kg`) **and** the
	pad cap the ship is standing on (`88 → 78 px/s`, from the same `speedLimit`
	the launch button gates on). Without the second number the shop sells a
	downforce the player only discovers when the rail refuses to fire.
- A gate the shop re-derives is a gate that drifts. The pad block used to compare
	`bribeVisitStep[planet] === lastVisitStep[planet]` itself while the law behind
	the button checked the same pair *with a `>= 0` guard added*: two readings of
	one rule, and they disagree on a planet nobody has landed on yet (the ship's
	own start pad), so the button hid while the rulers still owed a bribe and stayed
	open after one had been paid. Export the predicate the law uses
	(`bribeWindowOpen`) and let the view call it; never copy the comparison.
- A sentinel in an `Int32Array` clock must not be able to collide with a real
	stamp. `bribeVisitStep` used `-1` while `lastVisitStep` was filled with
	`-initSteps()` — a number that reaches `-1` as soon as `initSec` is one `DT`,
	an accident waiting one constant change away. Keep the "no visit yet" marker
	far outside the reachable range (`BRIBE_OPEN = -0x7fffffff`) and the equality
	test needs no extra guard.
- A button that says "the state is not met" should not be *hidden*: hide it only
	where the rule has nothing to do at all (the Capital, an A.R.F. world), and
	else print it priced (`+0.00`, dim, explained). A missing control reads as a
	bug; a dim one reads as a rule.
- Make refits reversible in the data, not in the markup: own every bought part
	(`career.owned[id]`), charge only for a part that is not owned, and price the
	starter fit as owned from the first frame — then "buy up" and "fit back down"
	are the same call and cannot drift. Offer the *heaviest owned tier below* the
	fitted one so a three-tier table still has a one-click way back.

## repricing a ladder from a complaint

- "this upgrade is too weak" is a complaint about a **step**, not about a top
	value: the player buys the difference between the rung they own and the next
	one. So express the change as `new = kept + factor × (old − kept)` — the base
	record stays and every step above it scales — which is one formula, keeps the
	ladder monotone and never quietly rebuys the starter gear. The lab's ladder
	card does exactly this for every table, build-only kinds included.
- Judge the result on `step ÷ Δprice`, per rung, not on the new numbers. A rung
	whose ratio falls below the rung under it is a step nobody takes; a mild
	decline is a normal convex ladder, a ratio under half is where it stops
	paying off. Compare the top rung's price against the gear it feeds (a panel
	priced above the rail it charges is dead gear), and remember the price is
	*derived* from the spec here, so ×2 of a gain is not ×2 of a cost.
- Paste specs, never derived prices: `orbit_tech.js` recomputes `buildCost` from
	the table through `priceStock`, so a patch that carried prices would freeze a
	number the fee knobs are supposed to move.

## an armed drag input outlives its range

- When a control re-maps an input (a pad cap re-mapping the drag length), store
	the mapping's parameter (`aimCeiling`) next to the derived input and re-place
	the input whenever that parameter moves — in *both* directions, from *every*
	path that moves the ceiling (slider input, `wait`, build, ship refit, cargo
	load/drop). Clamping only downwards or only from the slider leaves the grip
	dot contradicting the armed shot after a shop or wait edit.

## any finite plan beats no plan

- A controller that returns the best-scoring candidate will happily fly a
	negative-score no-op when nothing scores better — the headless career flew
	"launch and land back on the same pad" 400 times. Score the no-op as
	`-Infinity` so "no plan" wins; the idle policy (wait for charge, upgrade the
	rail) then takes over. Flights that *do* pay on the way round (new systems, a
	sport landing) keep their finite score.
- Guard this with a scaled world, not just the default one: `g ×1.4 · f ×0.6`
	needs a stronger rail to leave the pad, so it is exactly the world where
	min-speed shots fall back home, and it went from "never finishes" to 26 pads
	in 69 flights once the no-op was rejected. The default seeds were
	bit-identical before and after, so only the scaled run could catch it.

## full-screen WebGL backdrop with a 1/4-res 2D fallback

- `gl_FragCoord.y` runs bottom-to-top while CSS/world `y` runs top-to-bottom:
	set `uOrigin.y = (cssH - offY) / scale` and `uStep.y = -(cssH / fbH) / scale`
	so the shader aligns pixel-for-pixel with the 2D canvases above it.
- Create the WebGL context with `{ alpha: false, preserveDrawingBuffer: true }`
	when caching static frames: skipping `drawArrays` on unchanged frames then
	keeps the rendered field intact across compositor frames and screenshots.
- In `dom_stub.js`, `getContext('webgl')` ignores its argument and returns the
	2D paint stub; guard WebGL init with `gl && typeof gl.createShader === 'function'`
	so headless tests exercise the 1/4-resolution 2D fallback cleanly.
- A canvas keeps the **first** context type it was given: `getContext('2d')` on a
	canvas that once had `webgl` returns `null` for the life of the element, so a
	`webglcontextlost` handler cannot "fall back to 2D in place" — the field just
	freezes. Rebuild the program/buffer on `webglcontextrestored`, reset any
	slow-frame resolution divider (`glDiv = 1`), and notify the GUI while keeping
	`viewDesired` separate from the active `viewMode` so the view restores
	automatically instead of stranding the tag on `'space · field lost'`.

## mid-flight burns: partial-tank rocket equation & step-boundary parity

- Burning `b` kg out of `f` kg on board acts on wet mass `m_dry + f`, not
	`m_dry + b`: use `g0 · Isp · ln((m_dry + f) / (m_dry + f - b))` and its
	inverse `f_burn = (m_dry + f) · (1 - exp(-Δv / (g0 · Isp)))`. Sequential
	partial burns then telescope (`Δv_1 + Δv_2 === Δv_full`) instead of quietly
	dropping fuel mass between burns.
- Apply and replay impulses at the integer step boundary (`liveSteps === step`)
	before `stepOne()`, and cap `predictBurn` by the remaining `stepLimit -
	liveSteps` steps (while copying `source.stepX/stepY` into external bot probes
	so moving-field stride alignment is preserved). Live flights, `predictBurn`,
	`predictBurnFast`, and `-b<step>.<angle>.<dv>` replay links then match
	step-for-step.

## convex-hull distance on real, nearly-collinear data

Projected gradient on the simplex is the wrong tool for knowledge-hull distance
(`orbit_science.js`). Real tech tuples are badly scaled and nearly collinear
(engine `(thrust 12..40, mass 1..2.5)`, catapult `(maxForce 15..180,
efficiency 0.62..0.88)`): with step `1/‖P‖_F²` the iterate barely leaves the
uniform start, so provably interior points (midpoints, centroids of the real
tech points) were reported outside with distances up to 0.85 and charged
`k·dist`. A vertex short circuit only hid the symptom for accepted points.

What works:

- **Wolfe's min-norm active set** on the translated vertices `p_i − target`:
  finite, no step size, exact up to rounding. Use the affine min-norm step via
  modified Gram-Schmidt on the vertex offsets, not normal equations: the Gram
  matrix squares the condition number and loses ~10 digits on thin slivers.
- Stop on a **relative** gap `(‖x‖² − min_i x·x_i) ≤ ε‖x‖²`. An absolute
  `ε` on squared distances caps distance resolution at `√ε ≈ 1e-6`, which
  misclassified a genuine sliver interior point at 6e-7 outside.
- Keep only a small absolute floor for exact-zero targets so they end cleanly.
- Verify against an independent oracle, not against the solver's own output:
  brute force in 2-D (triangle containment, else nearest pair segment) and exact
  rational arithmetic on the tech points. In 3-D, check the separating-plane lower
  bound and convex-combination upper bound. The bench keeps a seeded 2-D
  brute-force cross-check.

Make hull state an instance (`createHull()`) from the start: a module-global
point table cannot be reset per career or isolated between two runs in the
same page.

## custom records on a tier ladder

Ladder logic keys everything off `tier` and table identity: `nextTier`,
`lighterTier`, `upgrades` (`cur.tier < item.tier`), and the shop's
`tierIndex` button refs. An off-table record with no numeric tier silently
breaks the ladder (no next rung, no back rung, copy buttons pointing at index
−1). Place custom records *on* the ladder instead: a fractional tier
interpolated from the seeded rungs by the record's defining value
(`interpolate`, `engineRecord`, `catapultRecord`), with isp and build cost
read off that same rung. Keep the tier ≥ 0.5 so the record still outranks
the empty slot. Shop buttons then name a record by table tier or by id
(`data-item`), resolved once by `shopRecord` for both the act and the copy.

## one table, then derive the prose

A feature that ships as "one entry per family" tends to grow a hand-kept list
per consumer: the kind array, the per-family seed loop, the prototype
container, the record-builder ternary, the GUI defaults. Each copy is a place
where a new family silently half-works (empty prototype list, unseeded hull).
Keep one spec table (`SCIENCE_FAMILIES`: ladder table, axis order, record
builder) and derive the rest with a loop; then a bench check can assert
completeness (`every spec has a metric scale, 2-D axes, a frontier row`) so a
half-added family fails the suite instead of the panel.

The same rule applies to text that restates numbers: `1 RU = 10 thrust kN`
was a per-family sentence that says exactly `1 / METRIC_SCALE[family][axis]`.
Deriving it keeps the readout honest after a retune and needs no edit for a new
family, and duplicated prose is the copy nobody updates.

## animating a settlement that must stay exact

`GravityGame.careerAdvance` is not chunk-invariant: `batteryLeak` is
exponential (`charge · e^(−k·minutes)`) while `solarCharge` is linear, so
`careerAdvance(n)` does not equal n calls with `careerAdvance(1)`. When a
fast-forward animates the world in eased chunks but the UI and benches assert
the exact instant-wait result, snapshot the accumulator at the click
(`Float64Array.from(pads, p => p.chargeKwh)`) and recharge from that snapshot
with the cumulative step count each frame; the last call then lands on the
single-call value bit for bit. The trade sim is chunk-invariant
(`advanceTo` drains its event heap to the target), so it can follow arbitrary
eased targets (`startT + 30 · easeInOut(p)`), which is what makes the planets
visibly race.

## CSS grid `minmax(0, 1fr)` on readout tables

A `.stats { display: grid }` block without an explicit track template defaults
to `grid-template-columns: auto` (`minmax(min-content, max-content)`). Putting
`overflow: hidden; text-overflow: ellipsis; white-space: nowrap` on a child
flex item (`#aimReadout`) does not stop the grid track itself from expanding to
`max-content` unless the grid column is `minmax(0, 1fr)` and each `.stat` flex
row has `min-width: 0`. Always pair `text-overflow: ellipsis` inside a grid row
with `grid-template-columns: minmax(0, 1fr)` and `min-width: 0`.

## a solvency gate must count the fee of the action it gates

`careerScoreFlight` refused landings on padless planets unless the purse plus
the flight's cash could pay the next exit — but never subtracted the launch
fee of the very flight being scored, and exempted same-planet bounces entirely
(`body !== origin`). Once commercial launches became a normal bot path (3.00
a flight), a bot at purse 5.00 paid 3.00 to bounce `P2 → P2`, landed with 3.43,
did it again and went broke at 1.52. Gate on the balance *after* the action:
`purse − fee + cash >= exit + reserve + exit·0.5`, bounces included — bouncing
off a padless planet leaves you exactly as stranded as a fresh landing. The
mirror-image mistake was just as bad: reserving exit cash when *building* on
the planet under the ship. After a build here the next exit is free, so the
reserve only pushed bots into bleeding commercial fees instead of claiming the
planet. A gate that imagines the wrong post-action state is worse than none.

## slope-preserving saturation for a shared payout curve

Turning a linear-then-clamp market (`min(age·k, cap)`) into an asymptotic one
with a bigger cap (`cap·(1 − e^(−age·k/cap))`, written `-cap·expm1(...)` for
exact agreement across call sites) keeps the early-game slope — and every
bot weight and bench constant tuned against it — while only the rarely
reached tail grows: 8 s ≈ 0.0496, 80 s ≈ 0.46, 200 s ≈ 1.02, 480 s ≈ 1.90,
2000 s ≈ 2.95. The new money in a run is then bounded by how long rivals
leave planets unvisited, which is exactly the behaviour the rule rewards.

## credit, don't deadline, an eased fast-forward

A fixed wall-clock deadline (`p = (now − start) / 2000`) makes an eased
fast-forward self-destruct under load: fewer frames inside the deadline mean
bigger step chunks per frame, heavier frames, fewer frames — a freeze spiral.
Credit each frame with at most a budget (`min(dt, 20 ms)`, a 50 fps line)
toward the nominal duration instead. A healthy 60 fps run still finishes on
time (16.7 < 20), a slow machine stretches the wall time while every frame
keeps a bounded chunk (≤ budget/2000 of the work), and because the credit is
monotonic and uncapped in total there is no feedback to oscillate — the eased
settlement math at the end stays bit-identical.

## a draft doc outranks a bench that asserts a feature's absence

0.4.20 deleted the career turret queue and `dom_smoke` asserted the deletion
("every rail fires at once: no barrel queue") — but the human design draft
still specified "EMC rotates with planet, 2...5sec/turn; it launch not when
player click", and the user wanted it back. When a test celebrates a removed
behaviour, grep the plan/draft docs for that behaviour first: the test may be
pinning the regression. Tests and docs disagreeing is a review signal, not a
coin flip — resolve it with the author (or the draft) before shipping.

## a price helper that takes records cannot price a flat fee

`careerPrice(career, item)` returns `item.buildCost` and the career bot passed
`CAREER.evacFee` (the number 6) to it. `undefined` compared as "unaffordable"
forever, so a rival that left the map (`at = -1`) or landed on a park it could
not leave never evacuated. `checkEnded` did not mark it broke either, because
the purse still covered the stated exit cost — a perfectly invisible deadlock.
Keep two helpers: one for records, one for numbers, and unit-test the recovery
path with a real purse below the EMC build price (otherwise the idle shop
claims the planet first and hides the bug).

The same review found a rival task board that only aged on landing: an accepted
contract whose target the current rail could not reach rejected every fan shot
and never expired, so the company retried the same impossible plan forever.
Idle loops need the board clock and a bounded "drop the contract" recovery,
exactly as the solo career controller already had.

## diagnosing "the bot is doing nothing"

Put a bounded ring of formatted lines at the *decision sites* (plan, queue,
fire, land, refusal), not in the per-frame loop, and compute the live state at
copy time: planet, purse, rail owner, charge → speed cap, fee, exit cost,
saved shots, active contract, retry time. A `no shot` line that says "cap
28 < 30 px/s", "fee 3.00 > purse 1.20" or "contract wants P12 · 0 fan shots"
answers the user's question without a debugger. The fan only increments
counters; the strings are built on the rare refusal. `file://` has no clipboard
permission, so the copy button must also open a read-only textarea with the
log selected — the panel is the primary path, not a fallback.

## an armed helper shot must preview what the scan traced

Career helper scans trace the rule cap (120 s), while the page preview obeys a
60 s slider and `predict()` caps at `MAX_STEPS` (7350 steps = 61.25 s). A shot
that landed at 70 s was therefore armed with a preview that said "time", and a
smoke test that re-predicted it with `sim.predict` failed about a third of the
time. Raising the global horizon is wrong: `predict()` would hit its step cap
with `END_OPEN` and `routeDrain` spins when a stub clock does not advance. Fix
it at the arming site — `predictFull(aim, scanHorizon)` once, with
`dirty = false` — so the canvas, the launch book and the launch itself agree.

## a disabled button has no tooltip, so print the reason

`title` on a `disabled` button is invisible in Chrome and Safari (no mouse
events reach the element). Any "why can't I press this" text must live in the
row itself: a `flex: 1 1 100%` line under the row, aligned with the label. The
same string should be the refusal the click handler returns, so a forced or
stale DOM state cannot tell a different story than the row — one function
(`railBlock`) returning `'' | 'cap 33 < 61 px/s' | 'fee 3.00 > purse 0.50'`
gives the list, the launch gate and the bot log one vocabulary.

Two consequences for cache keys: a list keyed on "book version + planet + mode"
keeps a stale verdict when the pad charge, the purse or the rail owner moves —
key on the numbers the rows print (charge, purse, tag) or the row will show a
cap it no longer has.

## seed a search with what is already known

A background scan that ignores a saved result can return worse than the list it
sits next to. Price the stored result with the *same* money table the scan
uses (`estimateProfitLog` instead of `estimateProfit` feeds the identical
facts), then put it into the search's `best` slot before the first candidate:
the scan has to beat it, the saved shot costs no trace, and the report names
the source (`launch list` vs `best money shot`). No "good enough" threshold is
needed — the seed is free, so the scan can still run.

## local ComfyUI audio, file:// and loop seams

Stable Audio 3 Medium's official ComfyUI graph uses T5Gemma via a separate
`CLIPLoader` (`stable_audio`), `EmptyLatentAudio` and the distilled LCM/simple,
8-step, CFG 1 settings. It saves under the history output key `audio`, not
`images`; a successful history entry without an audio file is still a failure.
Attach the same `extra_data.extra_pnginfo.workflow` metadata as the photo queue
and persist every accepted prompt before submitting the next one. Treat a
reported server failure or interrupted queue as resumable, never as a finished
file. Small-SFX and `_base` checkpoints are not automatically interchangeable
with Medium's settings; see `sounds/generator/model-research.md`.

For a `file://` game, play selected WAVs directly with an `Audio` element:
Chromium may load a file successfully but output silence when it is routed
through `createMediaElementSource` because the file is cross-origin. Fade its
native volume instead; use Web Audio for the procedural synth only. Create or
resume the audio context from a user gesture and guard old delayed fades with a
playback token so a rapid re-aim does not stop its newly restarted loop. To make a loop from a generated non-looping clip,
play its middle then crossfade its tail into its head; the end now meets the
first middle sample. Keep the raw take and audition the seam—crossfading cannot
repair a bad musical phrase.

## vm.runInContext timings lie about global loads

The white-noise fog tool's hot loop (640k `Math.random` calls, medians of 9 on one
machine) measured 5.94 ms in the host realm, 7.34 ms inside `vm.runInContext` when
`Math` was captured into a local `const` before the loop, and 80.71 ms when the
loop read `Math.random` off the contextified global — 11× the host for identical
work, and the tool's whole `buildNoise` reported 181 ms in vm against 15.78 ms in
the host realm. A vm context's global object is a proxy, and every property read
crosses it; the browser pays none of that, so the number times the harness, not
the page. Extract the inline script with `new Function` (append a `return` of the
state you need) and run it in the host realm instead — `experiments/noise_tool_bench.js`
does this, which is why its Before/After table is trustworthy while the vm probe
that motivated it was not.

## parallel agent branches with unrelated git histories

When an agent works on a copy and pushes a branch with its own `first commit`
(no merge base with main), do not merge with `--allow-unrelated-histories`:
every file becomes an add/add conflict. Find the branch commit whose tree
matches main's pre-divergence content (`git diff --stat main <branch-commit>`
shrinks to only one side's changes), then three-way merge with that tree as the
base and keep both parents, so the branch's history is re-attached instead of
discarded:

	git merge-recursive <matching-tree-commit> -- HEAD <branch-tip>
	# resolve, git add, then
	git commit-tree $(git write-tree) -p HEAD -p <branch-tip> -m "merge …"

`git replace --graft <main-commit> <matching-commit>` sounds simpler, but this
git (2.39) ignores the replacement during `log`/`merge-base` traversal, so the
graft silently fails to relate the histories.

## deterministic smoke runs and what pinning Math.random exposed

The page draws helper aims, roster spawns and new seeds from `Math.random`, so
`dom_smoke.js` was a lottery: rerunning gave different helper finds. Pin
`Math.random` to a seeded LCG inside the vm context (dom_stub.js) and every run
plays the same presses; pick a seed that exercises the retry paths. Pinning
exposed two real fragilities worth the rule:

- A money helper that finds nothing used to arm nothing and stay silent, leaving
  the previous shot armed as a false find. Report the empty result
  (`no EMC-buildable landing`) and let the caller decide.
- `recordLaunch` dedups by rewriting the existing entry object in place. A test
  that grabs `launchBook.entries[i]` and mutates it as a fixture can have its
  values rewritten mid-press by the scan's own traces; snapshot the values it
  asserts against instead of holding the object.

## balance changes invalidate hardcoded bench baselines

Changing a seeded world parameter (planet gravity range −1…5 → −1…3.5) changes
every scripted outcome downstream: `game_bench`'s fixed shot count and greedy
money-tour purse pins went stale, and the scripted tour now completes in fewer
shots, which correctly locks the run. After touching world generation, rerun
every bench, not only the focused tests for the changed feature; a scripted
player should stop at the game's own goal (`game.doneSteps >= 0`), not at a
hardcoded script length.

## numeric localStorage defaults and headless audio checks

`Number(localStorage.getItem(key))` turns an absent key (`null`) into `0`. For a
volume or gain preference that silently mutes a fresh install. Read the raw value
first and only coerce when it is not `null`; keep an explicit `0` valid.

A real `file://` Web Audio check can run from npm's `@sparticuz/chromium` plus
`puppeteer-core` when no system browser is installed. The bundled binary may need
the package's `al2023.tar.br` libraries (NSS/NSPR) extracted and placed on
`LD_LIBRARY_PATH`. Insert an analyser before `context.destination` and assert RMS,
not just `AudioContext.state === 'running'`; a running context with a zero master
gain still looks healthy. Filter expected missing photo-candidate 404s separately
from audio/page errors when a test launches far enough to trigger postcards.

## one early failure masks every later check in a linear smoke file

`dom_smoke.js` throws on the first failed `check`, so an early regression hides
every later expectation — some of those may predate the change that broke the
run and need their own recalibration. After greening the first failure, re-run
to the end of the file before calling the suite green; budget for a chain of
unmasked stale expectations.

## a rescue kit price floor guards the starter-blocked calibration

`career_departure_test` seeds planets the starter rail cannot leave. The cheapest
kit that can leave one (for seed 1 P3: a fresh EMC-2 arriving with its starter
battery) must cost more than the starter purse **plus the arrival profit of the
shot that lands there** — bots and `predictedCareerEconomics` both fund the exit
with `purse + predGain`, so a rescue priced under that turns every blocked
planet into a free detour and erases the trap. Keep the floor as a comment on
the catapult cost table and assert per blocked planet that the starter purse
alone cannot leave (`!departure.ok`), not just the one fixture.

## splitting a flat-scope classic-script monolith without changing behaviour

`gravity_gui.js` (8,419 lines, one IIFE) is now 20 `gui_*.js` files + a 1,025-line
composer, byte-for-byte behaviour-neutral. What made it safe:

- **index before you split.** Insert one `/* ── area · target.js ── contents */` banner per
  area first, in a commit that touches no code. `grep -n "── " gravity_gui.js` then replaces
  reading the file, and every later cut is "banner to next banner" — no hand-picked line
  numbers, so no off-by-one. `experiments/dom_stub.js` reads the `<script>` list out of
  `index.html`, so the harness needed zero edits as files were added.
- **classic scripts share one global scope.** `const` at top level is visible to every later
  script and a duplicate name is a load-time `SyntaxError` — which is why the split needs no
  build and no renames, and why a gate script that checks duplicate top-level declarations
  across the script list, against `window` builtins and against element ids has to run per
  commit (`GATE: PASS`).
- **the only ordering constraint is definition-time reads.** Calls between files resolve at
  call time, so they are free; a *top-level* statement that reads a `const` from a later file
  is a `ReferenceError`. Two such bugs survived `node --check` and were caught only by the
  smoke test. Automate it: after each move, walk the moved file's top-level statements and
  carry any composer `const` they read into that file (transitively).
- **top-level wiring is not movable.** `X.addEventListener(...)` blocks read element refs at
  load, so they stay with the composer that declares those refs, even when the functions they
  call move. An extractor that moves a whole banner region must keep those lines in place.
- **the cap on file size is a smoke alarm, not an order.** A file over ~600 lines means the
  area was cut wrong: `gui_aim.js` at 810 had swallowed the game-clock text (a second reason
  to change) — move that out. But splitting a cluster that writes the *same* mutable state
  just doubles the files every edit touches, so `gui_aim.js` stayed 692 and
  `gui_draw_world.js` 647, on purpose.

## measure state ownership before moving any of it

The plan said "only the owning area writes its own state", which sounds obviously right and
was false here. Inventory first — for every top-level declaration, count the files that read
it and the files that assign it (with comments and strings stripped, or the counts are junk):
of 323 composer declarations **6** had a single consumer, and **100 of 330** had more than one
writing unit (`hudAt` 11, `dirty` 10, `aimSpeed` 8, `armed`/`launchState` 7). There is no owner
to move shared state *to*; relocating it would make cross-file mutation less visible, not more.
So the split moved code only and left all mutable state in the composer. The check that these
writes were original (not artefacts of my cuts): `git show <base>:gravity_gui.js | grep -cF "dirty = true;"`
→ 31. If the answer had been "one owner each", the moves would have been worth it — the
measurement, not the principle, decided the scope.

## byte-identical smoke is the whole test suite for a UI with no tests

For a 315k-char page with no unit tests, the only trustworthy gate is a headless DOM run
whose full stdout must be **byte-identical** to a baseline captured before the split:

	node experiments/dom_smoke.js > /tmp/s.txt; diff -q /tmp/base.txt /tmp/s.txt

It caught every real regression in five stages (a deleted closing brace, a duplicated
declaration, both definition-time errors) and never once let a neutral move through as
ambiguous. Line counts are the wrong invariant — seam normalisation legitimately drops blank
lines — compare non-blank content plus "no name declared in both files". `/tmp` is not durable
across turns in a sandbox, so re-derive the baseline from git per session
(`git show <base>:gravity_gui.js`) rather than assuming the file is still there.

## a bench that never reaches the feature's precondition measures nothing

The 0.5.7 next step said "re-run `career_gravity_bench` to see whether rival pads
and reach improve" after pricing burns into launch plans. On 12 seeds / 400 s the
rivals never buy an impulse engine (instrumented: 0 engine flights, 0 burns),
and `career_bot_bench`'s research careers do have one but call `careerPlan`
directly, bypassing `careerNextShot`. So neither bench could observe the change.
Before measuring an A/B, assert the fixture actually reaches the state the change
acts on; here `ENGINE=1` fits the drive explicitly and the totals print `burns`
and `priced plans` so a zero is visible instead of being read as "no improvement".

### Career bot: a priced rescue is only a plan, not a second burn policy
A dead-end `careerNextShot` must keep the rail chosen by the commercial pass
with `career.commercialPlanet` until the bounded one-burn rescue either wins or
also fails; clearing it first leaves a drained own EMC with no firable rail. The
rescue's prelaunch fan must use the exact same `burnNext = CAREER_BURN_AT`,
`CAREER_BURN_MAX_TRIES` and `careerBurnGain` as `careerFlightBurn`, and must pass
the real launch fee into `careerScoreFacts`. A "rescue gain of -Infinity" only
bypasses the nudge margin on paper while the live flight still refuses to burn.
Capture a finite landing body, not the bound scratch sim's `sim.at`, which is
reset to -1. Benchmarks that call `careerFlightBurn` directly must initialize
`burnNext` to `CAREER_BURN_AT`: the previous 0 made the first live flight burn at
step 0 while its price assumed step 24, so the queued and flown landings diverged.
At `g >= 3` a finite one-burn ring is trapped in every direction, so the A/B
fixture uses `g = 2` (twice `HQ_GRAVITY_MAX`). Avoid `Float64Array.set` across
`PLANETS`-length and `MAX_BODIES`-length arrays.

## a policy that silently sees `undefined` prices everything as NaN
`careerBetweenFlights(career, sim, runStep)` priced pad gear and bribes with the
world step, but the rival landing path (`careerLand`) called it with two
arguments. Nothing threw: `planetProfitAt` returns 0 for a negative age and
`bribeAmount` went `NaN`, so every bribe was refused and every money-per-second
pad comparison was NaN-driven. When a new consumer of the step is added to a
policy function, grep its callers — a missing argument is invisible in a bench
that only looks at totals. It also means an old A/B is no longer bit-identical
(`SPECIAL=0 POLITICS=0` moved 167 → 161 flights at 400 s), which is the fix
showing up, not a regression.

## the vm page stub hides `const`/`let` globals
`dom_stub.loadPage` runs the classic scripts in one context, so top-level
`function` declarations are reachable as `context.refreshCareerPanel`, but
top-level `const`/`let` (`REBEL_TAG`, `planetMask`) are **not** properties of the
context object — they live in the global lexical environment and only the page's
own code can see them. A test must reach them through what the page exports
(`GravityScene`, `GravityGame`) or through ordinary state (`career.planetMask`),
not `context.<name>`.

## a headless career fixture has to start the run the way the page does

Two page-side steps are easy to miss in a node fixture, and both change what a
career bench measures:

- `startCareerRun` calls `prepareCareerStarts(galaxy, world, trade, mask, count,
  1 + bot.count, cargoSim)` *before* anybody joins, so the page plays one jointly
  planned fair HQ set (`galaxy.mapSeats`, taken in join order). Without it every
  company calls `pickHq` alone — different homes for the same seed, and no
  fairness pass over the set.
- the same function then pins `planetBaseStrength[hq] = 1` for *every* career HQ
  and the special worlds. `openingTraceHome` already assumes it: it saves the
  candidate's seeded strength, sets it to 1, traces, and restores. So the picker
  scores a home it will never see, and a fixture that leaves the world seed's
  gravity on the HQ measures a world the page cannot create — 10 of 60
  rival-games opened inside wells up to g 3.1 and never flew (their own starter
  rail could not leave), which is the kind of dead weight that turns a small
  behaviour change into noise.

`career_gravity_bench` now does both (`SEATS=0 HQWELL=0` reproduces the numbers
measured before 0.5.22). Any new script that starts careers has to do the same.
Because the bot's sims share `bot.strength` by reference (`bindSim`), pinning a
strength is a plain write to that array — no `setField` needed.

## a parity test that flakes under CPU load

`career_bench`'s *career in-flight burn* check compares a **time-budgeted**
prediction with a full flight: `predictBurnFast` → `traceFromCargo(…,
FULL_BUDGET_MS, …)` → `routeDrain` → `routeStep`, which breaks out of its loop
when `performance.now() - started > capMs`. Run it while another core-heavy
process is starting and the prediction is cut short, so `predSteps`/`predBody`
parity fails and the bench reports 4 failures instead of its known 3. The failing
name is `career in-flight burn: predictBurn & predictBurnFast match stepOne`.
Re-run the bench alone before believing a change caused it.

## which forceScale is the world's — the sim's, not the career's

`career.forceScale` is set only for **rival** careers (`bot_setup.js` `setScales`
assigns it to `rivals[i].career` but not to the player career); the player's world
multiplier lives on the sims and on the probe/exitProbe/burnShotSims. Any bot helper
that prices a physically possible shot must take the scale from the live sim it is
handed — `sourceSim ? sourceSim.forceScale : career.forceScale` is the house pattern
(`careerDeparture` does this; `careerFuelOffer` did not, and in a `force ×1.5` world
its "keep one full-cap shot firable" reserve was sized for the table rail, so the
fuel conversion drained the pad below the planned speed and `career_bot_bench`'s own
`plan speed … exceeds cap` assert fired. The bench caught it before the page did:
there the pumped-out shot would simply have flown on free energy.) When adding a new
planner/verifier pair, assert against the same sim state the plan was made under, or
pass the snapshot explicitly — "re-read the live value after the executor runs" is
not the same invariant.

## dom_smoke — collect every failure in one run, test a new block alone

`check()` throws on the first failure, so a rule change that moves several labels costs
one full run per label (~2 min each since 0.7.9, ~20 min before). Copy the file next to
itself (it requires `./dom_stub.js`),
swap `check` for one that logs `CHECKFAIL L<line>` from `new Error().stack` and keeps
going, run once, fix the whole list, delete the copy. A new `{ … }` block can be run on
its own in seconds: a scratch file with `loadPage`, `check`, the few top-level helpers it
reads (`CAREER_TEST_SPEED`, `pageSim`, `OrbitTech`, `landingAngle`, `careerLaunch`) and
the block. 0.7.2 found its 4 changed expectations this way.

## a heap-growth check needs --expose-gc and a warmed loop

`career_wear_test`'s "no per-step garbage" group sampled `heapUsed` around
200 000 `careerAdvance` steps and asserted under 512 kB. Without a forced
collection V8's own timer decides the verdict: unchanged code measured 0.6–1.0 MB
on three runs out of three, so the file was red for a reason that had nothing to
do with its subject. Two changes make it a real check: the file re-executes
itself with `--expose-gc` (`if (!global.gc) spawnSync(process.execPath,
['--expose-gc', __filename])`), and the loop is warmed *before* the sample, with
a second `gc()` at the end so only retained memory counts. It then reads 4 kB on
every run and would catch one allocated object per step.

## a map change re-pins every seed-fixture

The 0.7.7 gravity band moved the standalone HQ picker's choice at seed 42 and
turned five bench checks red without touching their subjects: both benches are
written against that seed's geometry. `career_bench`'s "HQ must be sunlit" was
only ever true because the bright seat pool always seated the map — sunlit is a
*preference* (`startCandidatePools` falls back to any valid seat), so the check
now asserts the pad law (`solarCharge` at the home's light) instead. In
`career_bot_bench`, "a shot that lands back on its own pad" assumed angle 0 loops
back — pin `probe.predBody/predLogCount` for the landing rule and keep the plan
search as a second, weaker assertion; the solvency fixture had to add the 0.7.2
mandatory repair and gate on the binding bound (`max(fee, fee + exit − cash)`);
and the open-fan fixture can no longer assert *which* body it lands on, because a
loop that collects visits on the way home is a paying plan. After the repair:
`career_bench` 3, `career_bot_bench` 10.

The probe also copies `sim.visited` (empty before a career's first flight) while
the real launch marks its pad inside, so the first shot's returning leg is priced
about one visit too rich. One planet's worth of 40 s accrual, once per career;
worth pinning with the same flag if a check ever depends on it.

## ship condition has one writer

`career.ledger.reports` is `obs.fitted && condition > 0` and only
`GravityGame.setShipCondition` writes either side (`refitShip` calls it). A test or a
fixture that assigns `career.ship.condition` directly leaves the report flag stale —
call the setter. The benches' known failure counts after 0.7.7: `career_bench` 3
(both ends colonies, a starter cap the delivery needs, the cheat run never
completes), `career_bot_bench` 10 (nine "26 pads from a funded purse" completion
runs and "no plan after repair").

## known red tests and their diagnoses

Four files in `experiments/` were red at `312d0ed` and were not caused by 0.7.7 —
check them at the base commit before blaming a change, and do not "fix" them
inside another plan: `bot_gravity_test` (asserts `careerNextPad` prefers the
lower-G pad, but `careerReach` reads the always-on `exitProbe`, which no test
fixture arms, so every site values `-Infinity` and the pick is −1; needs the
fixture to arm `exitProbe`, not a law change), `gravity_view_test` (fixed in 0.7.11: both red
assertions were stale — the seed-61 blue count predates HQ pinning, the `+0.46`
card predates the cap 3→4 change in 0.7.7; a file that stops at its first red
assertion hides the ones after it, so check the whole file once a stale one is
fixed), `career_start_fairness` (fixed in 0.7.13; the old probe already pinned
the HQs, contrary to the 0.7.10 diagnosis, but its max-min matcher did not
lower the richest seat: seeds 4 and 6 read 52 % and 25 % instead of 82 % and
79 % with an exit-safe pay-window assignment; the new independent matcher and
the game's chosen witness agree that all eight default seeds are fair, and the
probe is in the slow tier), and `career_gui_bot_probe` ("the world clock stopped
after the hand-over"). The benches' own known counts are
separate: `career_bench` 3, `career_bot_bench` 10. `bot_bench` was carried here
with "1" and no name; it prints `BOT BENCH OK` at the 0.7.8 commit and left the
list in 0.7.9 — a known failure without a name cannot be compared, so it hides
any new one.

`profit_monotonic_test` left that list in 0.7.8 and was not a law at all: at seed
520383 the search's first winner is negative and the page prints a typographic
minus (`gui_game.js` signed money: `−0.25`), which the test's `[+-]\d+\.\d+`
never matched, so the failure read "missing profit". The test now folds `−` to
`-` before `Number()`. `experiments/README.md` holds the current list of files
that are red on a clean main and `run_fast.js` carries it in `KNOWN_RED`.

The career fairness probe must check a *window* of exit-safe profits, not only
maximize the weakest payout. Seed 4's pinned field offers `P10 → P5` for 10.89
or `P10 → P9` for 6.20; with the other seats at 5.62 and 6.89, the former
looks unfair (52 %), the latter is fair (82 %). Seed 6's analogous pair is
6.03 vs 1.92 (25 % vs 79 %). The independent test enumerates possible
positive lower bounds and binary-searches the smallest upper bound that admits
a distinct-site matching, then checks the game's chosen sites in the same
pinned rows. Match with `exitOk` **inside** the search: checking only the final
highest-minimum match can call an otherwise valid map a dead end.

## a fixture that names a rail or a price goes stale with the balance

`dom_smoke` sat in `KNOWN_RED` for weeks at `0.4.17: no landing with a commercial
exit from HQ`, and every session re-diagnosed it. The fixture wanted a padless landing
that leaves on the commercial rail. The commercial EMC-1 and a starter EMC-1 share one
rail, so `careerDeparture` picks whichever is cheaper, and with a 3.04 starter the
commercial fee only wins when an exit slower than ~59 px/s lands. On the stock seeds
none does. Check what the law actually prices before you pin a `source` or a sum:
accept the set of answers that are equally valid (here `commercial` or a starter
`build`). Do not wait for a lucky seed. Two more pitfalls from the same pass:

- `bot.careerDeparture(…)` returns the bot's shared scratch. A second call overwrites
  the first result, so copy `source` and `cost` before calling again.
- A hand-built visit log has to sit inside `forecastReportUntil` (wear ends the
  observation device), and a row at step 0 is a spawn-inside stay, not a visit.
  Otherwise the trace prices 0.

When a known-red file is fixed, run a scratch copy whose `check` logs instead of
throwing. The first red check hides every later one, and here it hid two more
stale fixtures.

## time budgets: compare the same workload on the same box

The `route_bench` 60 ms wall and `gravity_bench` 16 ms field raster were red on
this sandbox even at 0.7.10's base, so an absolute number by itself could not
identify a regression. 0.7.12 keeps those real targets and speeds up the work:
`setPlanets` caches one conservative box for both system ellipses and impact
discs, skipping 26 checks per step in empty space; the raster's in-range LUT
row avoids a fallback branch per pixel, and Float64 scratch avoids repeated
Float32 rounding. A same-process, warmed A/B against `git show HEAD:<file>`
in `/tmp` measured 216,000-step wall traces at 62–78 → 16–20 ms and field
rasters at 13–15 → 8–11 ms on the same geometry; route steps/length/points
match and pixel delta is at most 1. This is more meaningful than comparing
one pass on a busy VM against a number written on a different machine.

For raster LUTs, compare a zoomed-out view as well as the normal frame: `r2 >> 6`
wraps to a negative signed-32-bit index above 2³¹, and the old `k < tableSize`
check then read `undefined`, painting false black pixels. Compare the squared
distance to the table's range *before* shifting. For flight broadphases, clearing
`prevInside` when the ship leaves the whole box is essential: otherwise a later
return to the same system never records the entry again.

## every page boot plans the career seats, and a contextified vm global made it 10× worse

`loadPage({ search: '?rule=career…' })` is not a free stub boot: the page plans
its whole fair HQ set at load (`startCareerRun` → `prepareCareerStarts` →
`planHomeSet` → `rankOpeningSetsByPairs`), which traces each candidate home
against every other one. Measured on a 13-planet universe with 3 seats:

- seat plan in the main realm: **2.4–3.5 s** on a seed with a fair opening
	(seed 42 ~2.9 s) and 0 ms on a repeat call with the same world and trade
	time in the same process. A seed where no opening passes the fairness rule
	used to search far longer (a career page boot on seed 10 or 61 was
	**13–15 s**); since 0.7.10 the walk stops at `OPENING_EXACT_MISS` and the
	cost is the same ~5 s (`experiments/logs/0.7.10-seat-search.txt`);
- the same code in a page stub built on `vm.createContext(sandbox)`:
	**28–41 s** for one career boot. That was `dom_stub.js` until 0.7.9, and it
	is what made every page test half a minute and `dom_smoke` a 25-minute run.

The whole penalty is the sandbox object. `vm.createContext(sandbox)`
*contextifies* it: node wraps the realm's global object around `sandbox`, so
every global name the code reads — `Math`, `Float64Array`, `Number`, each
top-level `function` of the page's classic scripts — is answered through that
wrapper's interceptors, which the optimiser can neither cache nor inline. One
loop of `Math.sqrt/sin/hypot`, `Number.isFinite` and a `Float64Array` write,
3e7 times:

| realm | ms |
|---|---|
| main | 1 104 |
| `vm.createContext({ console })` | 25 969 |
| the same, with the three names aliased to `const`s first | 1 486 |
| `vm.createContext()` — it contextifies a fresh empty object | 29 114 |
| `vm.createContext(vm.constants.DONT_CONTEXTIFY)` | 1 349 |

`vm.constants.DONT_CONTEXTIFY` (node ≥ 22.8 or 20.18) gives the realm an
ordinary global object — node's own docs name "emulating a web browser … run
all `<script>` tags together" as the use — and the stub assigns its `document`,
`performance`, … onto it. On an older node the constant is `undefined`, and
`createContext(undefined)` contextifies a fresh object: the old speed, the same
page. It is the same page either way: a career run is equal under both stubs in
captured state, page scalars, the random stream and every element after 900
frames, and `dom_smoke` prints the 67 lines it printed before (one moved with
the registry: 6 → 10 maps). A career boot is ~3 s, `dom_smoke` ~2 min.

This note used to blame "V8's optimising tiers treating functions compiled
inside a context as second-class" and filed the vm under dead ends. The flags it
tried (`--no-concurrent-recompilation`, `--max-lazy`,
`--no-lazy-feedback-allocation`, `--single-threaded`) really do nothing, and
that was the clue, not the verdict: a slowdown no compiler flag moves is not in
the compiler. The experiment that finds this kind of cause takes a minute — one
tight loop in both realms, then the same loop with its globals aliased.

Still true, and worth knowing before tuning a test:

- the seat plan is memoised only *within one context* (`seatPlanCache`) and
	every `loadPage` is a fresh one, so a second load of the same URL plans
	again (0 hits over 3 identical loads, and a cache key without the trade
	clock changed nothing). A test can avoid the plan, not reuse it — which is
	what a saved map is: `loadPage({ search: mapSearch(42) })` boots in 0.2 s the
	run `?rule=career&seed=42&rate=1` plans, and `saved_map_test.js` holds the
	two equal. Keep the seed link when the opening search or the address is the
	subject, and for seeds 10 and 61, which have no fair opening to save.
- a saved map outlives the search that proved it. After any change to the seat
	search, `node experiments/make_saved_maps.js --check` (slow tier) names the
	records the search no longer returns; regenerate with the same script.
- `OrbitScene.setSpeed(n)` in a page test is the orbit rate (the link's
	`rate=`): the sky and its moving gravity sources, so it changes the
	trajectories a run flies. It is not playback (`playFaster`, `playScale()`,
	which feeds more of the same fixed steps per frame) and it shortens nothing:
	`saved_map_test` set it to 8 behind a rate-locked career "to keep the frames
	short", and the bot comes to rest after the same 530 frames without it.
- measuring the seat plan directly is a 4 s experiment:
	`node experiments/career_start_probe.js SEEDS=42`, not a page load.
- the pair ranker is already lean. One career boot traces 180 fans
	(`openingTraceHome`) and 132 of them go through the pair cache
	(`openingTracks`), i.e. 48 exact re-traces; raising
	`OPENING_TRACE_CACHE_MAX` from 512 to 2048 buys nothing measurable.
- `planCareerSeats` returns early when the universe cannot seat the asked-for
	companies (it used to crash with `pools[pool].indexOf` on the null dim pool,
	e.g. 13 seats on a 13-planet universe).

## a paid action must not leave the world in a better state than inaction

The bribe is bought on a landing (the window only opens there), and that same
landing both restarts the planet's value clock and cools its rot by `0.2`. The
passive rot read that clock, so the bribe's own `1 + 0.1 · money` had to outrun
`0.2` **plus** the whole restarted window — measured `−19.67` rot against
simply never flying there on a `240 s`-aged world, and still `−1.29` at
`480 s`. A rule that is paid for must move the state it prices: one clock for
the value (what the next visitor collects, what the bribe pays for) and one for
the rot (`reportStep`), with a bribe restoring the rot clock to the report it
bought back, and a base + one-time increment (`2 + 0.1 · money`) that is at
least the calm a visit gives (`CORRUPTION_VISIT_DECAY = 0.2`). That makes
`rot(bribe) > rot(never)` hold at every horizon and `rot(visit) < rot(never)`
for the plain visit, which is the whole contract; a fixture that hand-stamps a
landing must stamp both clocks, and an unreported landing must set
`reportPrev = reportStep` so a bribe on it does not take back a report nobody
made.

## Tk: a list that blinks is a list that is rebuilt, and a checkbox that loses focus is `configure()`d

`photos/generator/gallery.py` destroyed and recreated every prompt card on each
`rescan` tick, each delete and each checkbox click. Three widget-level rules fix
it, and all three are cheap:

- **split "the set changed" from "a member changed".** `rebuild_cards()` owns the
  visible set (filter, prompt file, column count, view mode); `sync_cards()`
  walks the cards that already exist and calls `card.set_images(files, pending)`,
  which diffs the tuple and touches only the count/pending labels. The worker's
  one-second scan, a finished download, a delete and an undo all take the second
  path, so the scroll offset, the hover and the keyboard focus survive.
- **repainting a mode-0 `Checkbutton` destroys its indicator.** `configure()` on
  a Tk checkbutton regenerates the label parts, so the click that just happened
  loses focus and the list jumps. Put the state in the variable and the
  `text` (the slug) on the widget, keep the indicator colour as the constant
  `selectcolor`/`bg`, and express "off" with a separate small chip. Then a
  toggle is `variable.set` + one `state=` on a button.
- **`bind_all` for the wheel is finer-grained than per-widget binds, if it is
  gated.** A `bind_all` handler that walks `winfo_containing(x_root, y_root)`
  up the `master` chain to the scrolled canvas scrolls the list under the
  pointer while a `Text` (batch log) or a `Toplevel` (viewer) keeps its own
  wheel; binding every label inside every card would need a bind per thumbnail.
  The same walk decides which of two panes (cards, sidebar) gets the event.

Two more, learned the hard way in the same file:

- **a list binding on one widget shadows `bind_all` for that widget's
  children.** A `Toplevel`-bound `<Up>` that does not `return "break"` runs
  *before* the `App`'s `bind_all` `<Up>` and then the list moves too; and an
  `App` handler that returns `"break"` while the pointer is in an `Entry`
  swallows the typed character. Gate on `winfo_class()` and return `None` for
  entries, `"break"` for the rest.
- **write the pan from `canvas.bbox("all")`, not from the last event's size.**
  Scrollregion follows the canvas width as well as the frame height, so a
  window resize with fitted cards fires no widget `<Configure>` at all; bind the
  canvas `<Configure>` for the width/region and the inner frame `<Configure>`
  for the column reflow, and only reflow when the column count (not the pixel
  width) changes.

Rebuilding is not the only transparency trap: a disabled card's caption in
`FAINT` on `CARD_OFF` is about `2.9:1`, so read the contrast as well as the
layout — `DIM` on `CARD_OFF` is `5:1`.

## Tk: `'??'` is truthy, and a scroll pane lies in four more ways

All five found in `photos/generator/gallery.py`:

- **an event field the event does not carry is the string `'??'`, not `None`.**
  `Event._substitute` sets `e.num = getint_event('%b')` and `'%b'` is `'??'` for
  `<MouseWheel>`; `e.delta` is `0` for Button-4/5. So `if getattr(event, "num", None):`
  is true for a wheel event and `event.num == 4` is false - every Windows/macOS
  wheel turn reads as "down", while X11 (which sends real Button-4/5) works. Test
  `num` against 4 and 5 explicitly, then fall back to the sign of `delta`.
- **a canvas window item keeps its own requested width.** `create_window` embeds
  the frame at whatever width its children ask for unless `itemconfigure(win,
  width=…)` forces it, so the content stops at the widest child and the rest of
  the pane is empty. Force the body to `event.width` on the canvas `<Configure>`.
  A `fill="x"` child then spans the pane, and the only insets left are the ones
  written down - a `- 8` fudge next to a `padx=10` is an asymmetric gutter, not a
  margin.
- **a canvas scroll unit defaults to 1/10 of the viewport**, so "scroll 3 units"
  moves twice as far in a maximised window as in a small one. `yscrollincrement`
  pins the unit to pixels but also snaps `yview_moveto`, which makes a drag pan
  steppy; computing the fraction instead (`yview_moveto(top + px / content)`)
  keeps a notch constant and the pan smooth.
- **an empty weighted grid column still eats space.** `columnconfigure(weight=1)`
  on columns a wider layout used is how a grid shrinks into a strip on the left;
  reset the weight on the columns past the new count.
- **`bind` on a parent does not catch a child's events.** A right-drag bound on
  the canvas and the cards frame never fired over a card, because Tk dispatches
  through bindtags, not through the widget tree. `bind_all` plus one containment
  walk (`winfo_containing` up the `master` chain) is the pane-scoped version of
  the same thing, and it keeps a `Text` or a `Toplevel` in the same app free.

## an in-process switch beats a second process — if the module globals are the only state

The gallery's "Switch project…" started a second `gallery.py` process and closed
the first. On Windows that is a new window: it lands where the window manager
decides, without the size, the position and the focus the user had. Nothing about
a project needed a process — a project is a JSON that moves a handful of module
globals — so the window now reloads its own lists instead. Three rules make that
switch honest:

- **one writer for the switch.** `launch.use_project(path)` loads and validates
  the file, and only then assigns `PROJECT_PATH`/`CONFIG`/`BASE`/`OUTPUT_DIR`/
  `STATE_PATH`. A bad file raises before any of them move, so the open project
  survives a failed switch. Every function that reads those globals at call time
  follows for free; anything that *copied* one into a module constant (the
  gallery's `OUTPUT_DIR`, its `.trash`) has to become per-instance state.
- **a default argument is a snapshot.** `load_state(path=STATE_PATH)` bound the
  first project's state file at import, so after a switch the gallery still read
  and wrote it. Defaults that name a mutable global must be `None` and resolved
  inside the call.
- **save before you switch, not after.** The state write belongs to the project
  being left; calling it after the globals moved writes the old checkboxes into
  the new project's file.
- **a worker event can arrive from the project that is already gone.** A background
  scan queued a tick before the switch repaints the new list from the old
  directory. Put the project path in the event and drop the mismatches; capture
  the output directory at the start of a download rather than reading it at the
  moment the file is written.

For the UI, give a one-of-N choice radios even when its neighbours are checkbox
lists: the workflow and prompt-file lists are checkboxes because any number can
be on, and a project list that looks the same but behaves differently is the
thing that confuses. Discovery also belongs to a property of the file (a JSON
with `name`, `prompts`, `workflows`, `output` at the top level) rather than to a
filename pattern — the same directory holds ComfyUI graphs.

## plans name things the code does not have

A plan reviewed from memory can carry names that never existed: 0.7.38's draft
spoke of a `#o` canvas (it is `#c`), a `viewMode === 'trade'` (the modes are
space/field/potential), `gui_sound.js`, `new Image()` probes (the deck sets
`photoImg.src`), a 4-seat `hard` career (`careerCount` is 2) and a 360-minute
pre-history (`START_MINUTES` is 420). Grep every identifier a plan names before
designing around it, and fix the plan in place so the archived copy is true.

## keeping a page test honest about "nothing happened"

To assert that a canvas stops painting or a fast-forward runs once, expose a
plain counter on the scene object (`OrbitScene.paints()`, `fastForwards()`)
instead of wrapping prototypes from the test: the vm realm defines its classes
while the scripts load, so the test cannot patch them first. Inject constructors
the page may call (a counting, throwing `AudioContext`) with
`loadPage({ globals })`, and keep a positive control (a full page does reach
the constructor) so a zero is not the stub's doing.

## `--expose-gc` heap checks vs V8 Maglev / TurboFan tier-up

A hot helper warmed up for only 20–500 calls is still in Ignition or Maglev; V8
compiles it to TurboFan around ~2,000–2,500 invocations and retains ~60–100 kB
of native `Code` / `FeedbackVector` objects that `global.gc()` never collects.
Under parallel CPU load (`run_fast.js`), background compilation lands later and
can fall inside a short measured loop. Warm up ≥ 3,000 calls and run
`global.gc()` twice before sampling `process.memoryUsage().heapUsed`; also make
sure any page helper that passes `bot.careerExitFn` calls
`bot.prepareCareerExitProbe(sim)` first so `bot=off` solo runs never read an
unattached `bot.exitProbe`.

## opening fairness is a pay-ratio problem, not a gravity problem

0.7.43's hard 20/6 seeds are not missing a fair HQ set. With `ALT=1` the
independent oracle (`experiments/career_start_fairness.js`) finds one in the
top 250 unpinned-ranked candidates on all 12 seeds; the two hard seeds rank at
177 and 172. The planner's `OPENING_EXACT_MISS = 48` and the ~0.12 s exact
check are what stop it, not the field.

Physics knobs move the *rank* of the fair set (20/6 seeds 5 / 10, first fair
index): baseline 177 / 172; `FS=1.2` (rail force +20 %) 24 / 26; `INIT_SEC=120`
(first-visit market age) 28 / 26; `INIT_SEC=80` 32 / 246 (seed 10 falls off a
250-candidate budget); `GS=1/1.2` no fair set in 1000 on seed 5; `FS=1/1.44`
(≈ distance +20 %) none in 250. `INIT_SEC=120` with the existing joint search
makes both seeds fair (64 % / 56 %) in 2.9 / 3.3 s. The heavy-world share is
untouched because only the market clock moves; the EMC force +20 % moves it
3.4 → 2.9 of 10, still inside the 2–4 band.

The caveat: `INIT_SEC` breaks 0.7.7's "a quick hop pays what it always paid" —
pay at t=0 rises from 0.24 to 0.68 — so it is an economy decision, not a free
knob. Lower gravity and longer distances both reduce reach inside the 120 s
horizon and made fairness worse in the matrix.

## a split module: copied `let`s, renamed keys, and a fresh instance per fixture

Three traps when one IIFE becomes a core plus parts (`GravityGame`, `GravityBot`,
`CommsCopy`; the wiring is in `AGENTS.md`):

- `const { harvestMode } = inner;` copies the value once, at load. A top-level `let`
  that another part reads goes through an accessor (`harvestModeOf()`); destructuring
  it gives a stale copy that no test notices until the setter runs mid-session.
- the public object maps some keys to differently named functions
  (`harvestMode: harvestModeOf`, `specialPlanets: specialPlanetsOn`). A split that
  republishes them shorthand silently renames public API that the page and tests
  read; keep the `key: name` form in the owner's publish list and compare the exact
  key set against the base. `inner` is the opposite: shorthand only, own names only,
  so an import never resolves through a public alias (`parts_test` refuses renames).
- a test that wants its own module instance (own caches, own fake `performance`)
  cannot re-run one source file in a vm any more: the core would `require` its parts
  from the real module cache. Run the core and its `PARTS` as page scripts in a fresh
  `vm.createContext` with the core's dependencies as globals
  (`experiments/seat_search_test.js` `fixture()`); that also exercises the page path.

## array capacity is not population — per-type statistics over `World.PLANETS` read phantom planets

`World.PLANETS` (192) is the array capacity every world shares; `world.planetCount`
is how many planets the world actually filled (48 classic, 192 periodic). Capacity
slots beyond `planetCount` are zero-filled typed-array defaults, and for traits that
means `planetType = 0` — rock — with habitat 0 and metal 0. Any per-type statistic
that loops `World.PLANETS` therefore drags the rock mean toward rock-zero while
every other type counts only its real members: `colony_bench`'s `rock sites beat
ice giants` failed for months on exactly this (rock 0.18 vs ice 0.25 "on every
drawn seed"), was misdiagnosed in the 0.8.18 worklog as a balance law, and passed
the moment the loop bound became `w.planetCount` (rock 0.434–0.527 vs ice
0.252–0.355; the law holds on the periodic world too). The economy itself always
iterates `world.planetCount` (`Econ.systemFractions`), so a bench that loops the
capacity is not measuring the economy's domain. Same shape as `career_evacuation_test`'s
old 48-char mask vs 192-planet `PLANETS` red: fixtures and loops pinned to the
capacity break or go blind when the world size changes. When a per-type or
per-planet check inverts on *every* seed at once, first print the per-type counts —
a 158/9/4/4/5/9/3 split instead of a healthy roster is the phantom-planet
signature, not an economy inversion.

## a vessel born from the parked sim inherits the fog preview, and a live record on `career` must be skipped by the save walk

Two Phase 5 (0.8.21) leaks that only a page test could see, both fixed in the
same session:

- `careerShipSim(career, trade, sim, ship)` copies `sim.planetMask` and
  `sim.strength` — but while the human is parked under fog of war the frame pump
  has swapped `cargoSim` into the revealed-only prediction field (`fogSwapIn`).
  A scout or a bought fleet ship launched from that sim flew a world with only
  the known bodies: it could not feel a hidden star, could not land on an
  undiscovered world and so revealed a lie. The birth now runs inside
  `withTrueWorld(sim, fn)` (`gui_game.js`): swap the preview out, create, swap
  it back (the pump would redo it next frame anyway). Any future "new sim from
  the live sim" site on the page needs the same wrap; the headless tests never
  trip it because nothing swaps there. The check: the new sim's `planetMask`
  `===` the page's `planetMask` and its `strength` `===` the saved true vector.
- `career.satellite` is a live record holding `career` and its own `sim`. The
  generic `packData` walk of `captureState` recursed through it until the stack
  overflowed — on every scout launch in the browser, because `careerChanged()`
  captures a recording frame. Any live object hung on a career (a sim, a record
  with a back-reference) goes into `CAREER_SKIP` in `saved_map.js` the moment it
  is added, with the restore story written next to it (here: a reload simply
  has no scout flying).

## Endless roster rendering

When rebuilding the endless roster, update both `tradeSim.planetCount` and
`tradeSim.world.planetCount`: the planet renderer and trade limit read the latter.
The prediction path and planet layer must paint with the same roster and camera;
the visual visit mask comes from the trace, not the capped economic log.

## endless sliding windows: move state before deriving slot facts

A sliding roster has two different operations: move persisted mutable arrays
through `oldIds → newIndex`, then derive deterministic facts (gas, wild flags,
light, rails) from the new stable IDs. Doing only the second makes derived
facts look correct while visit clocks, politics state, UI photos or ports still
belong to whichever planet inherited the slot. Conversely, deriving gas/wild
before `applyMarketUniverse` can have newly joined slots cleared again. Keep
the phases explicit: build the new roster, remap slot state with reset defaults
for arrivals, derive the stable-ID facts, then invalidate cached reports,
traces and field geometry. For pathological chunk density, shrink the outer
window ring deterministically before truncating; truncation can silently drop
the pinned home even when the array cap itself is respected.

## endless far-field hold span needs a full local-roster drift check

Do not increase `ENDLESS_FAR_SPAN_TRACE` from a single centroid/field estimate. The
archived 0.8.32 probe suggested 384 units, but the current held-correction fixture
measured ~35 px/s² drift at 95% of that span, while its established 192-unit
check stays under 2 px/s². Keep the smaller validated span unless the test uses
the actual loaded roster, checks held-vs-exact field at the proposed boundary,
and validates trace outcomes as well as raw force error.

## Space-pause dies on the control you just clicked

A page-level hotkey and a focused form control both want Space. Blanket-removing
focus after every interaction is the a11y-losing shortcut (a keyboard user tabs to a
checkbox and it blurs out from under them); instead split by how the focus got there:
mark `pointerdown`/`pointerup`, release only controls changed within a short window
after a pointer mark (plus the already-checked radio case, which fires no `change` —
a `detail > 0` click handler covers it), and keep keyboard-driven changes focused.
On the keydown side, block Space only for text entry, SELECT, checkbox and radio —
not every `INPUT` (a focused range slider then falls through to the hotkey). Also
narrow the blocked keys per game mode: `KeyP` blocked everywhere is right for a
paused replay but steals the pause hotkey from the lab, where `P` never pauses.
