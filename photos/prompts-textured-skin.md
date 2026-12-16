# texture prompts — imperial steel HUD skin

Three local surface swatches support the steel-console HUD: `panel-metal`,
`panel-steel`, and `panel-glass`. Their role is material only. CSS draws the
bevel, inner frame, cutwork-like header line and warning lamp independently, so
those details can change without regenerating texture art.

The current production swatches live in `assets/ui/`. They are used once per
surface as low-opacity underlays; they are not repeated tiles. Metal and steel
are matte, low-contrast and subordinate to small labels. Glass is composited
above a translucent base, never used as an opaque panel background. The old
`panel-hazard.webp` is retained only for the earlier `skin-glass-1` study; the
production HUD uses no hazard-stripe texture.

## settings — image generation

| | |
|---|---|
| Size | 1024 × 1024 square; 512 × 512 is enough for a prototype. |
| Negative | `nsfw, worst quality, watermark, jpeg artifact, text, logo, lettering, border, frame, vignette` |
| Text in image | none — the GUI draws all labels and trim |
| Output | Export selected textures as WebP to `assets/ui/panel-<name>.webp`; keep source renders outside the shipped set. |

## shared rules

1. **Material, not a scene.** No panels, switches, instruments, symbols,
   lettering, or scene elements in the image.
2. **Quiet at HUD scale.** Brushing, noise and sheen remain low-contrast at
   256 px; no essential detail depends on tiny marks.
3. **Even lighting.** Use subtle material sheen only. CSS supplies the bevel
   and fixed key-light impression.
4. **Muted livery.** Blue-charcoal steel and cold dark glass; no bright amber
   in the materials. Warm brass is CSS trim and warning light.
5. **Edges are expendable.** The production renders are non-repeating
   `cover` underlays. Seamless square outputs remain useful for future reuse,
   but are not a runtime requirement.

## swatches

### 1 · panel-metal · structural solid fill → `assets/ui/panel-metal.webp`

> Dark blue-charcoal brushed gunmetal for a spacecraft bridge console, fine
> vertical machining grain, subtle low-contrast micro-noise, matte finish with
> a restrained cool sheen, uniform flat lighting, dark overall, no text, no
> objects, no logo, no border or frame.

### 2 · panel-steel · compact raised controls → `assets/ui/panel-steel.webp`

> Darkened brushed steel for compact spacecraft console hardware, fine
> horizontal aluminum grain, cool graphite-grey tone, subtle machining lines
> and soft restrained sheen, uniform flat lighting, no text, no objects, no
> logo, no border or frame.

### 3 · panel-glass · readout underlay → `assets/ui/panel-glass.webp`

> Deep charcoal-blue frosted glass for a spacecraft readout, very subtle
> horizontal ripple and fine micro-noise, faint cool-cyan reflections, soft
> translucent appearance, uniform flat lighting, nearly black overall, no
> text, no objects, no logo, no border or frame.

## references

- Human design notes: `../drafts/skin.md`
- Steel material and bake study: `../prototype/skin-metal/steel-skin.html`
- Earlier solid/glass prototype: `../prototype/skin-glass-1/textured-skin.html`
- Plan: `../archive/0.8.20-plan-textured-skin.md`
