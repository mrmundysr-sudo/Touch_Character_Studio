# Touch character GLB format and metadata (schema `touch-character`, v2.0)

Touch Character Studio exports **plain glTF 2.0 binary (`.glb`)**. The character is fully usable without any Touch software: every pose is an ordinary node/mesh with a texture. The Touch-specific information lives in one JSON object, `asset.extras.touch`, which a generic viewer simply ignores.

This page is the contract between the Studio (writer), the individual Touch games/apps (readers that convert to `.touchchar`), and future versions of both.

## 1. What a v2.0 file contains

```
scene
 ├─ node "01_Confident_Neutral"  → mesh [ behind primitive (optional), front primitive ]
 ├─ node "02_Thinking"           → …
 ├─ node "03_Surprised"          → …
 ├─ node "04_Victorious"         → …
 └─ node "05_Frustrated"         → …
```

* **Strip characters:** five pose nodes (names fixed, see `poses[]`). Exactly one is shown at a time; switching poses = toggling node visibility. All poses share one coordinate frame so switching never shifts the character.
* **Photo characters:** one node `TouchCharacter` with morph targets named like the poses (brows/eyelids only).
* **Each pose mesh** has up to two primitives, in this order:
  1. `*_behind` – inpainted layer behind depth cliffs, `alphaMode: MASK` (cutoff 0.5), drawn first, writes depth.
  2. front layer – the artwork relief, `alphaMode: BLEND`.
  Why: blended layers are not depth-sorted per triangle by any engine; alpha-tested geometry is drawn first and writes depth, so the result is identical in three.js, Babylon.js and others. Use a tight camera near/far (about 0.5–12); the layers are ~0.004 apart.
* **Materials** use `KHR_materials_unlit` (the only extension used, listed in `extensionsUsed`, never `extensionsRequired`). Textures are lossless PNG, colour bled under transparent pixels so filtering never produces halos.
* **Units:** 1.0 = one panel height. +Y up, +Z toward the viewer. Origin at the panel centre.
* Orbiting more than `view.recommended_limit_deg` (35°) starts to reveal inpainted areas; the data is a 2.5D relief, not a full 3D model (see `docs/PHASE1B_REPORT.md`).

## 2. `asset.extras.touch`

```jsonc
{
  "schema": "touch-character",
  "version": { "major": 2, "minor": 0 },
  "generator": { "app": "Touch Character Studio", "app_version": "0.2.0", "pipeline": "strip-relief/2",
                 "models": { "depth": { "file": "depth_small_fp32.onnx", "sha256": "…" } },
                 "texture_scale": 2.7, "tile_px": [400, 667], "torso_depth_ref": 1.39 },
  "source":   { "kind": "strip" },                  // or "photo"
  "poses":    [ { "id": "01_Confident_Neutral", "node": "01_Confident_Neutral", "label": "Confident", "semantic": "neutral" }, … ],
  "frame":    { "unit": "panel_height", "up": "+Y", "forward": "+Z" },
  "layers":   { "per_pose": ["behind (MASK, first, optional)", "front (BLEND)"] },
  "render":   { "unlit": true, "camera_hint": { "near": 0.5, "far": 12 } },
  "view":     { "recommended_limit_deg": 35, "advanced_limit_deg": 80, "quality_target_deg": 60 },
  "transition": { "style": "hold_swap_with_squash", "ms": 180 },
  "features": { "used": ["poses", "layered_relief"], "required": [] },

  // reserved, empty in v2.0 (see docs/FUTURE_CAPABILITIES.md)
  "parts": [], "rig": null, "attachments": [], "actions": []
}
```

`poses[].semantic` is the stable, language-independent meaning (`neutral | thinking | surprised | victorious | frustrated`). Games should key on `semantic`, never on the display label.

## 3. Versioning and compatibility rules

1. **Readers ignore unknown fields.** Always.
2. **Minor version** (2.0 → 2.1): additive only. A reader built for 2.0 must still show a 2.1 file correctly.
3. **Major version** (2 → 3): a breaking change. A reader that sees a higher major shows the base poses (the GLB still renders anywhere) and tells the user the file needs a newer app.
4. **`features.required`** lists capabilities needed to animate the character *correctly* (for example `rig`). A reader that does not know one of them falls back to the static poses and warns. `features.used` is informational.
5. **Old files are never rewritten.** Files without `schema` are *legacy* and are upgraded **in memory** by `readMetadata()` (`app/src/core/metadata.js`):
   * **Phase 1B** (`asset.extras.touch` with `kind: "expression_poses"`, no `schema`) → mapped to v2 with `view.recommended_limit_deg` and `camera_hint`/`transition_hint` carried over.
   * **Phase 1** (no extras; pose nodes named `NN_*`, or one mesh with morph targets) → structure-detected.
   Re-exporting writes the current version.
6. **New data goes in new keys or new glTF objects**, not into existing arrays' shapes. The writer must keep every key a reader of the same major relies on.

## 4. Checking a file

* Khronos glTF-Validator: `node app/tools/validate_glb.js file.glb` (0 errors / 0 warnings expected; `IMAGE_NPOT_DIMENSIONS` infos are normal).
* In the Studio: Library → *Open a GLB file* shows its format version and any compatibility warnings.
