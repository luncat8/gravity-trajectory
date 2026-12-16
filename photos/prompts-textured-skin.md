# photo prompts — textured skin (space-sim console)

Four generated material swatches for the solid-fill + glass HUD skin:
`panel-metal`, `panel-steel`, `panel-glass` and `panel-hazard`. The captions are
finished-image descriptions for MOSS-Image and also work with SDXL, Flux and
Krea 2.

The current, compact WebP set lives in `assets/ui/`: metal, glass and hazard
are 1024 × 559 px; steel is 1024 × 1024 px; together they are about 327 KiB.
The images are not relied on as seamless tiles. CSS shows each swatch once per
surface (`cover`, no repeat) and composites it at low opacity, so imperfect
generated edges cannot form visible seams. Future renders can still be square
and tileable for more flexible reuse.

## settings — MOSS-Image

| | |
|---|---|
| Prompt | Use one full paragraph below, verbatim. Turn the prompt upsampler off to keep wording exact. |
| Size | 1024 × 1024 square (512 × 512 is sufficient for a prototype; do not upscale for the game HUD). |
| Sampler | `Euler` · `steps ≥ 50` · `CFG 3.0` (raise toward 6 for short prompts) · `shift 5.0` |
| SLG | skip layer `22` if available |
| Negative | `nsfw, worst quality, bad anatomy, watermark, jpeg artifact, text, logo, lettering, border, frame, vignette` |
| Text in image | none — the skin draws text on top |
| Output | Export the selected four images as WebP to `assets/ui/panel-<name>.webp`. Keep source renders outside the shipped set. |

## rules that hold the set together

1. **Low-contrast material, not a scene.** Texture stays subordinate to text
   and panel anatomy at 256 px HUD size; use `soft-light` for metal and
   `overlay` for glass.
2. **No text, logo, or lettering.** The GUI draws all copy; a letter in the
   texture is a defect.
3. **One material, one job.** Metal is metal, glass is glass, hazard is hazard.
   No holograms, glowing runes, or scene elements.
4. **Even, flat lighting.** No sun, lamp, or dramatic gradient; a texture is
   lit by the panel itself. Material sheen may remain subtle.
5. **Muted palette.** Charcoal/steel bases; amber only in the hazard swatch.
   The game's amber, ice, mint and text colours stay in CSS.
6. **Survives small panels.** Brushing and seams should read softly at 256 px;
   no essential detail depends on a tiny pixel or rivet.
7. **No borders or frames.** The material fills the swatch; CSS draws the panel
   bevel and rim. Seamless edges are useful but not required by the current
   no-repeat rendering.

## the set

Each entry: **asset · role** — file name, then the caption.

### 1 · panel-metal · solid-fill structural panels → `assets/ui/panel-metal.webp`

> Seamless tileable texture of a dark gunmetal spacecraft console surface: fine vertical brushed-metal grain in charcoal grey, subtle low-contrast noise throughout, very faint panel seams and a few tiny rivet marks, matte non-reflective metal finish, dark industrial science-fiction material, perfectly even flat lighting, no text, no watermark, no logo, no border.

### 2 · panel-steel · compact controls and light hardware → `assets/ui/panel-steel.webp`

> Seamless tileable texture of darkened brushed steel for a spacecraft console control: fine horizontal brushed-aluminum grain in cool graphite grey, subtle noise, faint machining lines, matte metallic surface with a soft restrained sheen, industrial science-fiction material, neutral even flat lighting, no text, no watermark, no logo, no border.

### 3 · panel-glass · translucent readout panels → `assets/ui/panel-glass.webp`

> Seamless tileable texture of dark translucent frosted glass for a spacecraft console: deep charcoal-blue glass with soft horizontal ripple distortions, faint cyan highlights, restrained scan-line texture, fine micro-noise, glossy surface with gentle soft reflections, atmospheric but nearly black overall, even flat lighting, no text, no watermark, no logo, no border.

### 4 · panel-hazard · critical and warning strips → `assets/ui/panel-hazard.webp`

> Seamless tileable texture of amber hazard warning stripes painted on dark charcoal metal: diagonal amber and deep charcoal stripes of equal width, lightly weathered painted surface with subtle noise and tiny paint chips, industrial safety markings, perfectly even flat lighting, no text, no watermark, no logo, no border.

## how to run them

The captions are ready to paste into the gravity-trajectory MOSS generator or a
local SDXL/Flux/Krea workflow. The photo queue does not currently register these
as photo-deck slugs: paste one paragraph into the workflow's `##prompt` field
(`18:17`), set a square size, then export the selected render to the matching
`assets/ui/panel-<name>.webp` path. Keep the four production files small; the
runtime uses relative paths and works from `file://`.

## references

- MOSS-Image user guide: <https://github.com/OpenMOSS/MOSS-Image/blob/main/USERGUIDE.md>
- Photo prompt set: `photos/prompts.md`
- Prototype: `prototype/skin-glass-1/textured-skin.html`
- Plan: `archive/0.8.20-plan-textured-skin.md`
