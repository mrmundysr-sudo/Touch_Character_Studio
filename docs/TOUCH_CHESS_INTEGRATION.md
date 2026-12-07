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

## Applied in Phase 2B (Touch Chess `main`, commit `54a7733`)

Approved by the owner on 2026-12-07 and implemented in the Touch Chess repository; details in its `docs/CHARACTERS_3D.md`.

* `Characters.import_package` keeps `character.glb` and `touchchar.json` when the GLB has the glTF header and matches the checksum; otherwise the 2D character still imports.
* `scripts/ui/opponent_3d.gd` (Touch Chess glue) renders the model with the vendored addon into a 480×800 transparent SubViewport; the texture replaces the opponent's 2D frame, so the existing placement, scaling, squash, parallax and Adjust View code is unchanged. The opponent turns a little with the view rotation (±30° → ±18°).
* Automatic 2D fallback: setting off, no/invalid model, load failure, or a crash marker from a previous unfinished 3D start.
* Export presets no longer exclude the addon (`addons/*` had excluded all addons); CI runs `test_character3d` and `test_character3d_game` on Godot 4.7.2 with a virtual display and software GL (passed in CI run 47755525467: 25 + 8 checks).
* Not changed: 2D characters, "my portrait" avatar, gameplay, engine, networking.

Still **unverified on a device**: GPU cost, memory, the turn direction, share-sheet/file-picker behaviour. See `PHYSICAL_DEVICE_RUNBOOK.md`.
