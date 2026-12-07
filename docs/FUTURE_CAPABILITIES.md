# Future capabilities: how they plug into the format (design only, nothing here is implemented)

Status: **planning document.** Phase Two ships none of these features. What Phase Two *does* ship is the versioned metadata (`docs/CHARACTER_FORMAT.md`), reserved keys, a reader that negotiates features, and an app structure that does not need to be rewritten to add them.

Principles
1. A character made today must keep working in every future app version (reader rule: ignore unknown, never rewrite old files).
2. A character made by a future version must still *render* in today's app and in any generic glTF viewer (base poses stay in the file; new data is additive).
3. Character creation stays independent from the games. Games consume the GLB plus the `touch` metadata (via their own `.touchchar` conversion) and key on stable ids (`poses[].semantic`, joint ids, attachment ids, action ids), never on display text.
4. Quality first: each capability is gated on measured visual quality (see the quality gates in §6), not on a date.

## 1. Independent arm and hand animation

**Problem.** Today each pose is one flat piece of artwork; arms cannot move on their own.

**Approach (artwork → parts).**
* Add a *part separation* stage: split a pose into `torso/head`, `upper arm`, `forearm`, `hand` (L/R) layers. Occluded areas (the body behind an arm) must be completed by inpainting. Candidates: the existing Telea inpaint (fast, mediocre) or an Apache-2.0 ONNX inpainting model (LaMa class; licence must be checked per weights).
* Segmentation needs human control for hand-drawn art. Plan an optional *cut-line editor* in the app (draw a polyline across the arm at shoulder/elbow/wrist), with automatic suggestions from pose keypoints.
* Each part becomes its own relief mesh (same builder as today) with its own depth offset.

**In the file.**
* `parts[]`: `{ "id": "arm_R_upper", "node": "PART_arm_R_upper", "parent": "torso", "pivot": [x, y, z], "depth_offset": 0.01, "rest_pose": "01_Confident_Neutral" }`, with pivots in the shared panel-height frame.
* In glTF terms: part nodes as children of joint nodes (§2), so rotating a joint rotates its part. The un-split full-body pose mesh remains in the file as the fallback; a reader without `parts` support shows it.
* `features.required` gets `"parts"` only if the base pose meshes are *removed*; while they stay, `parts` is merely listed in `features.used`.

## 2. Skeletal rigging

* Use **glTF skins** (`skins[]`, `JOINTS_0`/`WEIGHTS_0`), the standard way every engine already understands. Joints are ordinary nodes.
* Standard humanoid subset `touch-humanoid-v1` (ids stable forever): `hips, spine, chest, neck, head, shoulder.L/R, upper_arm.L/R, lower_arm.L/R, hand.L/R`, optional finger chains.
* Metadata: `rig: { "standard": "touch-humanoid-v1", "skin": 0, "joints": { "hand.R": <node index>, … }, "rest_pose": "01_Confident_Neutral", "dims": "2.5d" }`.
* Rest pose: weights are authored on one named pose; other poses either carry their own skin bound to the same joint ids, or are treated as keyframes (pose → joint transforms).
* Auto-rigging: place joints from body keypoints (candidate: a pose-estimation ONNX model with a permissive licence; not chosen yet), compute weights from distance to bone segments within the part masks, then a manual adjust screen. A 2.5D rig bends relief meshes only a little; large rotations rely on the part split (§1).
* `features.required: ["rig"]` is set only when animations depend on it.

## 3. Object attachment points

* Attachment points are **empty glTF nodes** parented to the joint they follow, named `ATTACH_<id>`, e.g. `ATTACH_hand_R_grip`, `ATTACH_hand_L_grip`, `ATTACH_head_top`, `ATTACH_desk_front`.
* Metadata: `attachments: [ { "id": "hand_R_grip", "node": "ATTACH_hand_R_grip", "joint": "hand.R", "kind": "grip", "axes": { "up": "+Y", "forward": "+Z" }, "accepts": ["card", "die", "chess_piece"] } ]`.
* Games attach their own objects (a card, a die, a chess piece) by node id. The Studio never needs to know about game objects; it only guarantees that standard ids exist.
* Placement: defaults from hand geometry after rigging, user-adjustable in a small attachment editor (drag a dot).

## 4. Standardized reusable actions

* An action is a glTF **animation** named `ACT_<verb>[_<variant>]` driving the standard rig and attachments: `hold_card`, `draw_card`, `discard_card`, `move_piece`, `roll_dice`, …
* Metadata: `actions: [ { "id": "draw_card", "animation": "ACT_draw_card", "requires": ["rig", "attachment:hand_R_grip"], "duration_s": 0.9, "events": [ {"t": 0.35, "name": "grab"}, {"t": 0.8, "name": "release"} ] } ]`. Events let a game spawn/release its object at the right moment.
* **Action library** lives in the repo as declarative data (keyframes in normalized rig space + IK targets), independent of any one character and of any game. At export, the Studio *bakes* the library into per-character glTF animations scaled to that character's bone lengths.
* Because actions depend only on the standard rig and attachment ids, any character that conforms can perform any action, and games add actions without touching characters.

## 5. Side-facing quality (target ±60° or better)

Current: ±35° recommended (measured; inpainted area visible rises 6 % at 30° → 9 % at 45° → 13 % at 60°).

Options, in the order we would try them:
1. **More depth layers.** Replace the two-layer scheme with a layered depth image of 3–4 layers where the art has multiple occlusion levels (hair/arm/torso), with better inpainting for the hidden layers. Pure geometry/texture work, fully local.
2. **Per-character measured limit.** Run the angle sweep at export time and store the character's own `recommended_limit_deg`, so good characters can advertise more than 35° without lowering the safe default for others.
3. **Additional view sets from the artist.** Allow `view_sets: [ { "azimuth_deg": 45, "poses": […] } ]`: extra strips drawn (or generated) at 3/4 and profile. The reader blends/swaps by camera azimuth. Best quality, needs more input art; extend `docs/STRIP_PROMPT.md` accordingly.
4. **Local novel-view synthesis models.** Only if a permissively licensed, runnable-on-device model reaches the quality gate. Heavy; evaluate last.

`view.quality_target_deg` (60) is already in the schema; `recommended_limit_deg` is what we have *proven* and is what the app enforces by default. The advanced mode (up to 80°) exists today for inspecting how a character fails.

## 6. Quality gates (each capability must pass before it ships)

* Round trip: Khronos validator 0 errors; opens in three.js and Babylon.js identically.
* Fidelity: frontal render vs source artwork SSIM ≥ 0.95 per pose; marks preserved.
* Angle sweep: visible inpainted area and artifact review at the claimed limit (human review rubric, plus the metrics already in `prototype/benchmarks/phase1b/`).
* Device gates: processing time, peak memory and frame times measured on physical devices (`docs/DEVICE_TESTING.md`), not just desktop.
* Compatibility: every fixture in `app/tests/fixtures/` (Phase 1, Phase 1B, current) still opens, and files from the new writer open in the previous release.

## 7. What Phase Two prepares

| Prepared now | Where |
|---|---|
| Versioned schema with `version.major/minor`, `features.used/required` | `app/src/core/metadata.js`, `docs/CHARACTER_FORMAT.md` |
| Reserved empty keys `parts`, `rig`, `attachments`, `actions`; `view.quality_target_deg` | metadata writer |
| In-memory upgrade of Phase 1 / 1B files, never rewriting originals | `readMetadata()` + tests |
| Viewer reads pose names, transition timing and view limits from metadata rather than hard-coding | `app/src/viewer.js` |
| Reader warns on unknown required features / newer major version, keeps showing base poses | `readMetadata()`, preview screen |
| Processing split into independent stages (estimate depth → build layers → write GLB) so a part-separation stage can be inserted between depth and meshing | `app/src/core/strip.js` |
| GLB writer already supports multiple meshes, morph targets and per-node extras; skins/animations are additive glTF objects | `app/src/core/glb.js` |
| Device test + report format to gate each new capability on physical devices | `app/src/diag.js` |

Not started, deliberately: part segmentation, rig solving, attachment editor, action library, additional view sets.
