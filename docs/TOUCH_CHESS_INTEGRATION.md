# Using a Studio character in Touch Chess

Status key: **[verified-desktop]** tested headlessly here, **[unverified]** not run anywhere yet, **[needs device]** can only be confirmed on a phone.

## Route A: works today, no change to Touch Chess

1. Phone: open the Studio (see `README.md` for the URL), create the character (strip or single photo), press **Export for Touch games**. The phone's share sheet (or the browser download) gives a `<name>.touchcharacter` file. **[needs device]**
2. Touch Chess → **Characters → Import package…** → choose the file. **[needs device]**: the file picker and the Android/iOS file access have not been exercised with this file.
3. The character appears in the list (as "custom"); **Play as this character** uses it. Touch Chess shows the five 480×800 frames exactly as it does for characters made with its own editor.

Why this should work: Touch Chess's `Characters.import_package` reads `manifest.json` plus the five PNGs and ignores other names; a Studio package contains exactly those, with 480×800 frames and a v1 manifest. **[verified-desktop]** against the unmodified importer from Touch Chess commit `9007faa` (`godot/tests/touch_chess_compat/run.sh <characters.gd> <package>`), which loads all five textures (480×800, RGBA).

What Route A does **not** give: the 3D model (Touch Chess's game screens are 2D), and for single-photo characters only one distinct picture (the Studio does not invent expressions).

If the share sheet does not offer the package (browser/OS dependent, **[needs device]**), use the download, then pick it from Files in step 2.

## Route B: 3D / reusable component (opt-in, later)

Copy `godot/addons/touch_character/` into a game's `addons/` folder.

```gdscript
var r := TouchCharacterPackage.install(path)          # validates, copies to user://touch_characters/<id>/
if r.ok:
    var c := TouchCharacter.load_dir(r.dir)
    $Portrait.texture = c.get_texture("thinking")      # 2D
    var m := c.instantiate_model()                     # Node3D, or null if the package has no GLB
    if m: add_child(m); m.set_pose("victorious")       # exactly one pose visible, 180 ms squash on change
```

Rules for the model: height 1.0 unit, unlit materials, recommended viewing range ±35° (`m.view_limit_deg`), use a tight camera near/far (layers are ≈0.004 apart). **[verified-desktop]** pose switching, materials and rendering in Godot 4.4.1 (software GL), see `docs/phase2a/godot_runtime_poses_and_side_views.jpg`. **[unverified]** Godot 4.7.2, mobile GPUs, performance.

## Proposed (not applied) Touch Chess changes

Touch Chess is a different repository; **nothing was changed there**. If you want 3D characters in Touch Chess, a reviewer would need to decide on a place for them; the smallest sketch:

1. Add the addon folder to Touch Chess. 
2. In `Characters.import_package`, also copy `touchchar.json` and `character.glb` (add them to `PKG_FILES`; the GLB is ≤ 96 MB, so `import_package`'s 12 MB per-file cap needs a separate limit for it).
3. Add a 3D viewer where a 3D character is wanted.

This sketch is untested.
