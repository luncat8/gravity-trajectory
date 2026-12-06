# photo prompts — textured skin (space-sim console)

Four tileable **material textures** for the 0.8.20 textured skin: solid fill
(`panel-metal`, `panel-steel`), glass (`panel-glass`) and the amber hazard
strip (`panel-hazard`). Each caption is written as a **finished-image
description** for MOSS-Image (caption-trained), the project's recommended
renderer; the same paragraph works for SDXL / Flux / Krea 2 with the generic
settings below.

The textures are already generated and proven in the prototype
(`prototype/textures/panel-*.jpg`, 512 px). These prompts are the
regeneration source: same wording, 1024–1536 px, when the skin ships.

## settings — MOSS-Image

| | |
|---|---|
| Prompt | The full paragraph below, verbatim. Turn the prompt **upsampler OFF** if you want wording kept exactly. |
| Size | **1024 × 1024** (square, tileable; 1536 × 1536 when shipping) |
| Sampler | `Euler` · `steps ≥ 50` · `CFG 3.0` (raise toward 6 for short prompts) · `shift 5.0` |
| SLG | skip layer `22` if available |
| Negative | `nsfw, worst quality, bad anatomy, watermark, jpeg artifact, text, logo, lettering, border, frame, vignette` |
| Text in image | none — the skin draws text on top |
| Output | `prototype/textures/panel-<name>.jpg` (512 px tiles for the prototype, 1024+ px when shipping) |

## rules that hold the set together

1. **Seamless and tileable.** Every caption asks for a seamless tileable
   texture; edges must match so the panel can repeat at 340 px without
   visible seams.
2. **No text, no logo, no lettering.** The GUI draws all copy; a letter in
   the texture is a defect.
3. **One material, one job.** Metal is metal (no holograms, no glowing
   runes), glass is glass (no neon signs), hazard is hazard (stripes only).
   The material must read as a *surface*, not as a scene.
4. **Even, flat lighting.** No sun, no lamp, no dramatic gradient — a
   texture is lit by the panel itself. Any light in the image must be the
   material's own sheen.
5. **Muted, dark palette.** Charcoal/steel bases; amber only where the
   hazard strip lives. The game's amber accent and ice cyan stay on top in
   CSS — the textures stay neutral.
6. **Texture must survive 256 px.** Fine grain and panel seams must still
   read at small HUD sizes; nothing depends on a detail smaller than that.
7. **No borders, no frame.** The texture fills the whole square; the panel
   bevel is drawn in CSS.

## the set

Each entry: **asset · role** — file name, then the caption.

### 1 · panel-metal · solid fill (structural panels) → `prototype/textures/panel-metal.jpg`

> Seamless tileable texture of a dark gunmetal spacecraft console panel: fine vertical brushed-metal grain in charcoal grey, subtle low-contrast noise throughout, faint horizontal panel seam lines, small rivet dots along the seams, matte non-reflective metal finish, dark industrial sci-fi material, perfectly even flat lighting, no text, no watermark, no logo, no border.

### 2 · panel-steel · solid fill (light, buttons) → `prototype/textures/panel-steel.jpg`

> Seamless tileable texture of brushed steel metal panel: fine horizontal brushed-aluminum grain in cool silver grey, subtle noise, faint panel bevel lines and edge seams, matte metallic surface with a very soft sheen, industrial sci-fi material, neutral even flat lighting, no text, no watermark, no logo, no border.

### 3 · panel-glass · glass panels and display windows → `prototype/textures/panel-glass.jpg`

> Seamless tileable texture of dark translucent frosted glass for a sci-fi spacecraft console: deep charcoal-black glass with soft horizontal ripple distortions, faint cyan tint glow, subtle scan-line texture, fine micro-noise, glossy dark surface with gentle soft highlights, atmospheric dark mood, even flat lighting, no text, no watermark, no logo, no border.

### 4 · panel-hazard · warning strip on critical bars → `prototype/textures/panel-hazard.jpg`

> Seamless tileable texture of amber hazard warning stripes painted on dark charcoal metal: diagonal amber and deep charcoal stripes of equal width, slightly weathered painted surface with subtle noise and tiny paint chips, industrial safety markings, perfectly even flat lighting, no text, no watermark, no logo, no border.

### 5 · panel-glass-warm · optional: warning glass → `prototype/textures/panel-glass-warm.jpg`

> Seamless tileable texture of dark translucent warm-tinted glass for a sci-fi spacecraft warning panel: deep charcoal-black glass with soft horizontal ripple distortions, faint warm amber tint glow, subtle scan-line texture, fine micro-noise, glossy dark surface with gentle soft highlights, even flat lighting, no text, no watermark, no logo, no border.

## how to run them

The captions are ready to feed straight to the gravity-trajectory MOSS
generator, the same queue as the photo deck. Adapt the call to however
arc-steam wires its photo deck — the captions themselves are model-ready
either way.

```sh
# one texture, deterministic seed
python3 photos/generator/comfy_queue.py --no-refine --workflow moss \
  --splash panel-metal --seed 42 --wait
```

`comfy_queue.py` finds the prompt by `--splash` slugs if you add them to its
caption table; otherwise paste the paragraph into the workflow's `##prompt`
field (`18:17`) directly and patch the size on node `19`. The negative
prompt lives on node `18:5`; SLG flips on with `18:24.switch=true`.

## references

- MOSS-Image user guide: <https://github.com/OpenMOSS/MOSS-Image/blob/main/USERGUIDE.md>
  (caption-style prompts, CFG 3.0, Euler ≥ 50 steps, shift 5.0, SLG skip 22)
- photo prompt set (same conventions): `photos/prompts.md`
- prototype that proves the textures: `prototype/textured-skin.html`,
  `prototype/textures/`
- plan: `0.8.20-plan-textured-skin.md`
