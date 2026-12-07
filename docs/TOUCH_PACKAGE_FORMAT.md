# Touch Character package format (`.touchcharacter`), version 1.0

**Status: the official Mundy Morning Studios character interchange format (owner decision, 2026-12-07).** The extension is `.touchcharacter`. Backward compatibility: every package keeps the Touch Chess v1 files, readers must ignore unknown files/keys, and `touchchar.json` carries a `version` with feature negotiation. The GLB stays the standard exchange format for tools outside our ecosystem (the Studio keeps *Export GLB*, and the GLB inside a package is a normal, unmodified GLB).

The package is the **internal storage and sharing format** for characters across Mundy Morning Studios applications. The GLB remains the standard interchange format; the package wraps a GLB plus ready-to-use 2D frames so that any game, 2D or 3D, can use the same file.

## 1. Design rules

1. **A superset of the existing Touch Chess package.** Touch Chess already imports `.touchcharacter` ZIPs (`manifest.json` v1 + five PNGs). A Studio package contains those exact files, so Touch Chess accepts it today **without any change** (verified, see §6). Newer readers use the extra files.
2. **Versioned with feature negotiation**, same rules as the GLB metadata (`CHARACTER_FORMAT.md` §4): additive changes bump *minor*; a reader refuses a higher *major* and any `features.required` entry it does not know.
3. **Inert content only.** PNG, JSON and GLB. No scripts. Readers read known file names only, bound every size and ignore everything else.
4. **Local and account-free.** The file is the character; nothing is registered anywhere.

## 2. Layout (ZIP, stored/deflate, UTF-8 names, flat)

| File | Required | Purpose |
|---|---|---|
| `manifest.json` | yes (for Touch Chess ≤ today) | Touch Chess v1 manifest: `version:1, id, name, description, frame_size:[480,800], expressions{expr:file}, offsets, scales` |
| `touchchar.json` | yes for v1.0 readers | The versioned Touch Character manifest (§3) |
| `confident.png`, `thinking.png`, `surprised.png`, `victorious.png`, `frustrated.png` | yes | 480×800 RGBA frames, bottom-centred; one scale for all five so head size never jumps between expressions |
| `character.glb` | optional | The standard GLB (`CHARACTER_FORMAT.md`). Absent = 2D-only character |

Expression ids are the Touch Chess ids. Mapping from the GLB's pose names: `01_Confident_Neutral → confident`, `02_Thinking → thinking`, `03_Surprised → surprised`, `04_Victorious → victorious`, `05_Frustrated → frustrated`.

Limits used by readers: each PNG ≤ 12 MB (Touch Chess's limit), `touchchar.json` ≤ 256 KB, `character.glb` ≤ 96 MB.

## 3. `touchchar.json`

```json
{
  "format": "touch-character-package",
  "version": { "major": 1, "minor": 0 },
  "id": "studio-test-mxcsk3tv",
  "name": "Studio Test",
  "created": "2026-12-07T10:00:00.000Z",
  "generator": { "app": "Touch Character Studio", "app_version": "0.2.0", "character_schema": "touch-character/2.0" },
  "expressions": ["confident", "thinking", "surprised", "victorious", "frustrated"],
  "frames": { "size": [480, 800], "anchor": "bottom_center", "files": { "confident": "confident.png", "...": "..." }, "distinct_per_expression": true },
  "model": { "file": "character.glb", "format": "glTF 2.0 binary", "sha256": "…", "bytes": 33185252, "view_limit_deg": 35,
             "pose_nodes": [ { "expression": "confident", "node": "01_Confident_Neutral" } ] },
  "features": { "used": ["poses", "layered_relief"], "required": [] },
  "reserved": { "parts": [], "rig": null, "attachments": [], "actions": [] }
}
```

* `frames.distinct_per_expression` is `false` for single-photo characters: the Studio's photo path makes one image with face morphs, so all five 2D frames are the same picture (no invented expressions). Games should treat such a character as having one 2D expression.
* `model.sha256` lets readers reject a damaged GLB. `view_limit_deg` is the recommended horizontal viewing range (35°).
* `reserved` repeats the GLB's reserved keys; nothing is implemented yet (no rigging, parts, attachments or actions in this phase).

## 4. Versioning and compatibility

| Change | Version | Old readers |
|---|---|---|
| Add optional file/key | minor | ignore it |
| Add something old readers must understand | list it in `features.required` | refuse with a clear message |
| Incompatible change | major | refuse |

The v1 manifest (`manifest.json`) stays in every package as long as Touch Chess depends on it.

## 5. Who writes and reads it

* **Writer:** Studio *Export for Touch games* (`app/src/core/touchpkg.js`). Works on any GLB the app can open, including Phase 1/1B files.
* **Readers:** Touch Chess's existing importer (2D, unchanged) and the Godot addon `godot/addons/touch_character/` (2D + 3D, validation, install).

## 6. What has been verified (desktop only)

* The package produced from the Phase 1B sample was imported by Touch Chess's **real** `Characters.import_package` (file copied unmodified from Touch Chess commit `9007faa`, run in headless Godot 4.4.1 with minimal stand-ins for `Store`/`Settings`): five 480×800 RGBA textures loaded. Script: `godot/tests/touch_chess_compat/run.sh`.
* The addon's tests (`godot/tests/addon_test/`) install and load the package, instantiate the GLB, switch poses, check material modes and reject bad packages.
* **Not verified:** the full Touch Chess application on a device, the Android/iOS file picker choosing the file, Godot 4.7.2 (Touch Chess's version; tests ran on 4.4.1).

## 7. Naming (decided)

The extension `.touchcharacter` is kept because Touch Chess already uses it and its file picker filters on it. A different name (for example `.touchchar`) would break that without a Touch Chess change. Decision: `.touchcharacter` is official.

## 8. Storage and offline use

A reader copies the files into the host app's private storage (Touch Chess: `user://characters/<id>/`; addon default: `user://touch_characters/<id>/`). Nothing refers back to the Studio or a URL, so installed characters work without the Studio and without a network connection.

## 9. Optional model (2D-only packages)

A package may omit `character.glb` (the Studio's *2D-only (small)* export): `touchchar.json.model` is `{}`; readers treat it as a 2D character. Touch Chess then ignores `touchchar.json`.
