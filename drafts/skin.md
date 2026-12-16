prototype/skin-metal/draw-steel-cutwork.html

make prototype gui skin with this metal-bevel textures for 2d space game sim. no need to bake it to images - keep canvas render. think and plan hot to bake it and keep flexible



solid fill and glass panels. good for space sim, not very modern nor business.

design with more filled, or ornamental look, like some space-opera but without meat, without brutal looking.

## variant for fast/GPU

light source for metal shine is partially linked to cursor, or slowly change.
alternate way - bake 3 and blend

→ Implemented as HUD-only material overlays in `style.css` and `assets/ui/`; the gravity/trajectory canvas stays live. The fixed solid/glass mapping ships in `index.html`, and a local `Textured HUD skin` switch in appearance settings restores the classic glass-only style when off. The prototype keeps its live material comparison. Cursor-linked metal lighting and multi-image blending remain deferred. Spec: `../archive/0.8.20-plan-textured-skin.md`.
