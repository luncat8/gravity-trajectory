prototype/skin-metal/draw-steel-cutwork.html

make prototype gui skin with this metal-bevel textures for 2d space game sim. no need to bake it to images - keep canvas render. think and plan hot to bake it and keep flexible



solid fill and glass panels. good for space sim, not very modern nor business.

design with more filled, or ornamental look, like some space-opera but without meat, without brutal looking.

## variant for fast/GPU

light source for metal shine is partially linked to cursor, or slowly change.
alternate way - bake 3 and blend

→ Implemented in `style.css` as an imperial steel-console HUD: layered brushed-metal solids, frosted-glass readouts, restrained brass bevels and CSS cutwork trim. The gravity/trajectory canvas stays live. The fixed solid/glass mapping ships in `index.html`; the local `Textured HUD skin` switch restores the classic glass-only style when off. `prototype/skin-metal/` is the material study; its canvas texture factory remains a bake lab, not a runtime dependency. Cursor-linked lighting and multi-image blending remain deferred. Spec: `../archive/0.8.20-plan-textured-skin.md`.
