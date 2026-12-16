# Steel skin — brushed-steel cutwork console (prototype)

> Alternate prototype for the textured-skin stage (`../../archive/0.8.20-plan-textured-skin.md`): the same
> two panel families (solid fill + glass) and the same game palette, but the metal
> is the procedural recipe from `draw-steel-cutwork.html` — anisotropic brushed
> grain, seam grooves, cutwork heightfield, polish rings on chamfers, key-light
> spec — rendered once into 2D tiles instead of raymarched per frame. No image
> assets ship with the prototype; the bake lab exports the same tiles as PNGs.

Run it: open `steel-skin.html` in a browser (or serve the repo root). No build,
no modules, `file://` works. Files: `steel-skin.html` (mock screen),
`steel-skin.css` (skin), `steel-skin.js` (texture factory + demo UI).

## 1. design language

**Mood:** imperial bridge console — deco geometry, brass and lamp amber on deep
blue-steel, ceremonial but calm. Filled and ornamental, never brutal: rounded
bevels, soft key light, no spikes, no hazard stripes, no organic/meat forms.
Not modern (no pill radii, no flat minimalism) and not business (no dashboard
cards): letterspaced caps, double-rule frames, corner screws, a cutwork frieze
under every panel head, rosettes and a sunburst medallion.

**Panel anatomy (both families):** outer brass rule + inner hairline frame,
four corner screws, header with rosette + title + tag, cutwork frieze strip,
then the body. Ornament is a separate layer (SVG/CSS) over the metal tile, so
the two change independently — see §4.

| surface | family | why |
|---|---|---|
| top bar, career drawer, scoreboard, lab | solid fill (dark tile) | structural — you operate them |
| cargo, flight HUD, bridge window | glass (frost tile + blur) | readouts — you look through them |
| buttons, active tabs | solid fill (light tile) | raised plates |
| primary button, lamp strip, frieze | brass tile / amber | the one warm accent |
| warning states (later) | CSS filter on the same tile | no re-bake needed |

**Readability bar:** text contrast is the game's (`--text`/`--dim` on the same
dark base); the tile sits under a `soft-light`/`overlay` blend at reduced
contrast, so panels stay readable at 256 px. Ornament never touches text —
it lives in the frame, the frieze and the headers.

## 2. where the metal comes from

`draw-steel-cutwork.html` raymarches a heightfield with a full PBR-ish shader.
A GUI skin needs none of that per frame — the plate is flat, the light is fixed,
and the texture repeats. So the factory (`steel-skin.js`) keeps the shader's
*recipe* and drops the raymarcher:

| shader piece | 2D factory equivalent |
|---|---|
| quintic value noise `vnoise` | same quintic fade, integer hash |
| brushed grain `b0…b3` + gouge | same four octaves, stretched ~15:1 along the grain (the shader's 24:1, tamed for tile scale) |
| `seamDepth` grid grooves | cosine-profile grooves on a plate heightfield |
| cutwork carving (brush stamps) | procedural lattice heightfield: round holes + corner diamonds, smooth chamfer edge |
| polish rings on slopes (`wallGrain`) | `sin(height·55 + wobble)` gated by slope, brightens chamfers |
| anisotropic key spec (`keySpec`) | Ward-style lobe, wide along the grain, tight across it; polished (narrow) on chamfers, brushed (wide) on flats |
| recess AO / env occlusion | `0.72 + 0.28·height`, holes darken and roughen |
| LOD fade (`lodW`, no shimmer) | not needed: a static tile cannot shimmer; fine octaves are baked into the tile |
| dither | 1/255 hash dither, same as the shader |

Shading is a single pass over a heightfield: normal from central differences,
diffuse + Fresnel + spec with a fixed key light (azimuth/elevation sliders).
All five tiles generate in ~130 ms at 256 px (~0.5 s at 512 px), once, at load.

## 3. tile catalogue

| tile | height type | role | seam / lattice |
|---|---|---|---|
| `dark` | plate | solid fill, structural panels | 3×3 plate seams |
| `light` | plate | buttons, active tabs | 4×4 seams |
| `brass` | plate | trim, primary button, lamps | 6×6 fine seams |
| `cutwork` | lattice | header frieze, inset medallions | 4×4 holes + corner diamonds |
| `glass` | frost | glass panels, display windows | fine fBm speckle, no seams |

Tiles wrap seamlessly (mirror-blend feather on the outer 24 px), so any
`background-size` works. The seam/lattice counts are per-tile, which gives the
plate hierarchy (coarse structure, fine trim) for free.

## 4. how baking works (and what stays flexible)

**Stage 1 — now (live canvas).** The factory shades each tile into a canvas,
and the skin reads it through CSS variables:

```css
:root { --texel-dark: url(data:image/png;base64,…); … }
.panel-solid { background-image: …, var(--texel-dark); }
```

Zero assets, `file://` safe, and every material axis is a slider (grain angle,
light azimuth, roughness, seam depth, cutwork density, tile size, livery).
This is the art-direction stage: change one axis, see all panels at once.

**Stage 2 — bake (static build).** The lab's **bake PNGs** button downloads the
exact canvases the CSS variables point at (`steel-dark-256.png`, …). Save them
into `textures/` and swap the five variable values for file URLs — the snippet
is shown in the lab and copied by **copy CSS**. Nothing else changes: same
tiles, same blends, same layout. Bake at 512 px for the shipped skin (256 px
is enough for the prototype; the tile is a background, not a hero image).

**Stage 3 — ship.** Ship the PNGs, drop the factory from the critical path
(keep it as a dev tool next to the skin). Dynamic states (warning tint, hover
glow) become CSS `filter`/overlays on the static tile — no re-bake.

**Flexibility axes, and their cost:**

| axis | how | cost |
|---|---|---|
| tint / livery | albedo multiply in the factory; 3 presets now | regen (free, instant) |
| grain angle, light dir, roughness | factory params | regen; baked tiles freeze these |
| seam depth, cutwork density | heightfield params | regen; baked tiles freeze these |
| ornament (frames, screws, rosettes, frieze placement) | SVG/CSS layer, independent of tiles | edit CSS, no regen, no re-bake |
| solid ↔ glass | class swap over the same anatomy | free, live (lab switch) |
| tile size / quality | factory param | regen at 512/1024 for the bake |

The rule: **metal is baked, ornament is not.** Anything that should change
without re-baking (frames, badges, states) stays in CSS/SVG; anything that
defines the material (grain, light, seams) is frozen at bake time.

## 5. landing in the game (sketch)

1. `style.css`: add the five `--texel-*` variables + `panel-solid` /
   `panel-glass` / `panel-steel` classes next to `.panel` (the 0.8.20 sketch,
   with these tiles). Keep `.panel` as the shared anatomy (padding, head,
   fold button) — the 26 `gui_*.js` files read state, not paint, so no JS
   changes.
2. Per-area assignment: top bar / scoreboard / career drawer → solid;
   cargo / flight / comms / help → glass; bridge windows → glass + scanlines.
   One class per element in `index.html`.
3. `backdrop-filter` only on the glass family; solid fill stays cheap (it is
   the majority surface). The factory never runs per frame — at most once at
   boot if the live stage is kept.
4. The main game now exposes a local `Textured HUD skin` switch under
   Appearance settings, between the shipped material mapping and the classic
   glass-only treatment. This prototype's live/baked/plain bake-mode selector
   remains a lab-only design idea.

## 6. open questions

1. **Livery:** imperial blue (default), graphite, or patina green as the ship
   default? The lab switches live.
2. **Frieze density:** cutwork under every header (now), only on structural
   panels, or only on the top bar?
3. **Warning idiom:** restrained amber lamp + tint shift (no hazard stripes),
   or keep one chevron strip for critical bars?
4. **Bake size:** 512 px tiles for ship, or 1024 px for large drawers?
