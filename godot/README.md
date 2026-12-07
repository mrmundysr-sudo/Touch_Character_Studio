# Godot: Touch Character addon

`addons/touch_character/` is a reusable, dependency-free GDScript addon (Apache-2.0) that any Mundy Morning Studios game can copy in.

| Class | What it does |
|---|---|
| `TouchCharacterPackage` | `inspect(path)` validates a `.touchcharacter` (format/version, features, five valid PNGs, GLB checksum); `install(path, root)` copies it into `user://touch_characters/<id>/`; `list_installed()` |
| `TouchCharacter` | `load_dir(dir)`, `get_texture(expression)` (480×800), `has_model()`, `instantiate_model()` |
| `TouchCharacterModel` | `Node3D` that loads the GLB at run time (`GLTFDocument`), shows one pose at a time, `set_pose(expr, animate)` with the Studio's squash transition, `visible_aabb()` |

**Game-neutral by design.** The addon knows nothing about chess or any particular game: it handles packages, textures and a posable model. Game-specific glue (placement, camera, fallbacks, settings) belongs in the game: Touch Chess's is `scripts/ui/opponent_3d.gd`. The five expression ids are the only shared vocabulary. Keep the copy inside a game byte-identical to this folder.

Format: `docs/TOUCH_PACKAGE_FORMAT.md`. Touch Chess usage: `docs/TOUCH_CHESS_INTEGRATION.md`.

## Tests (headless Godot 4.4.1; needs a package made by the Studio)

```bash
godot/tests/addon_test/run.sh my.touchcharacter /path/to/godot                 # 30 checks: valid + invalid packages, 2D, 3D, poses, materials
godot/tests/addon_test/render.sh my.touchcharacter out_dir /path/to/godot       # xvfb + software GL screenshots of the five poses and ±30°
godot/tests/touch_chess_compat/run.sh /path/to/Touch_Chess/scripts/core/characters.gd my.touchcharacter /path/to/godot
```

The last test runs Touch Chess's own importer (copied into a temporary directory, never modified).

**Limits.** Tested on Godot 4.4.1 only (Touch Chess uses 4.7.2). No GPU, phone or tablet was involved. Photo characters have one pose and face morphs; the addon shows the single pose and does not drive the morphs yet. No rigging, parts, attachments or actions (reserved, not implemented).
