# textured skin — prototype

Self-contained visual study for the solid-fill + glass panel skin. Open
`textured-skin.html` directly or serve the repository root; no build, modules,
or external requests are needed.

- `textured-skin.html` — top bar, structural panels, glass readouts, bridge
  window, texture legend and live material switch.
- `textured-skin.css` — material treatment and shared panel anatomy.
- `textured-skin.js` — starfield, resize handling and the switch that applies
  one family to the interchangeable panels.
- Shared source assets: `../../assets/ui/panel-*.webp`.
- Prompt source: `../../photos/prompts-textured-skin.md`.

The image files are compact swatches, not guaranteed seamless tiles. They are
shown once per surface (`cover`, no repeat) and composited at low opacity so
visible seams never depend on the generated edges. Glass keeps a translucent
base and its blur; the frosted swatch lives on a separate, non-interactive
pseudo-element. Putting an opaque image directly on the glass background would
make the panel opaque and hide the blur.

The texture-sheet legend shows all four materials. The live switch only changes
the four representative panels; the bridge and warning strip remain fixed so
the material roles stay clear. The star list is rebuilt on resize so repeated
resizes do not accumulate extra stars.
