# Phase 2A report: deployment, device-validation preparation, Touch ecosystem integration

**Read this first.** Everything verified in this phase was verified on a **desktop/container** (headless Chromium, headless Godot 4.4.1, software GL). **No physical phone or tablet, no emulator, no iOS, and no live GitHub Pages site were involved.** The immediate goal (create a character on a physical phone and use it in Touch Chess) is therefore **prepared, not achieved**; the checklist for achieving it is in `DEVICE_TESTING.md` §7.

## 1. Status by request item

| Item | State | Evidence / what is missing |
|---|---|---|
| GitHub Pages with HTTPS | **Workflow written, not yet running** | `.github/workflows/pages.yml` (build and deploy as separate jobs; hosts only licence-cleared models, SHA-256 pinned). The Pages API is blocked from this environment, so the **owner must set Settings → Pages → Source: GitHub Actions**. The URL `https://mrmundysr-sudo.github.io/Touch_Character_Studio/` is **unconfirmed** until a run succeeds. YAML parses; the workflow itself has never executed. |
| Direct application URL | Documented, unconfirmed | README, `DEVICE_TESTING.md` §7.1 |
| Android / iOS test preparation | Done (documents + tooling) | `DEVICE_TESTING.md` §7: Android and iOS steps, careful mode, pass/fail table. `android_measure.sh` still never run on a device. |
| Memory stability over speed | **Partly** | Already: lazy model sessions, no arena, worker restart per run (Phase 2). New: *careful memory mode* (phones ≤ 4 GB / iOS): the preview skips the all-texture GPU prewarm. Effect **unmeasured**; no resolution or style reduction. Re-measurement on desktop was not repeated for this change. The strip path still needs about +0.9 GB on desktop; whether phones survive it is the main open question. |
| Model licensing audit | Done, with open owner decisions | `MODEL_LICENSING.md`. Depth Anything V2 **Small** and MediaPipe face: Apache-2.0, cleared to host. U²-Net human-seg and IS-Net weights: **provenance unconfirmed**; no longer hosted/auto-downloaded for IS-Net; U²-Net only user-initiated from third-party mirrors. Photo path = "user-supplied models" until resolved. Not legal advice. |
| Standard GLB import/export | Preserved | Unchanged GLB writer; e2e validator pass (0 errors). |
| Versioned Touch Character format | Defined and implemented | `TOUCH_PACKAGE_FORMAT.md`, `app/src/core/touchpkg.js` (v1.0, superset of Touch Chess v1) |
| Reusable Godot importer | Implemented | `godot/addons/touch_character/` (package validate/install, 2D textures, runtime GLB model with pose switching); 30 headless checks pass |
| Touch Chess first integration | Route A works with no Touch Chess change (**desktop-verified** with its real importer); 3D is a proposal | `TOUCH_CHESS_INTEGRATION.md`. Touch Chess repo untouched. |
| Single-photo as long-term primary path | Recorded as direction | `PRODUCT_DIRECTION.md` (not built) |
| Illustrated, not photorealistic | Unchanged | no pipeline change |
| No rigging / extra animation | Respected | reserved keys only |

## 2. What was built (all on `main`)

* **Export for Touch games** (Studio button): from any character GLB it extracts each pose's front texture, fits it to 480×800 (one scale for all five, bottom-centred, Lanczos-3 on premultiplied alpha so no halos), writes a ZIP (`manifest.json` v1, `touchchar.json`, 5 PNGs, `character.glb`). Uses the share sheet when the browser offers file sharing, else a download. The single-photo path yields five identical frames (flagged `distinct_per_expression:false`) because it makes one picture, not five expressions.
* **Godot addon** and tests (see `godot/README.md`).
* **Pages workflow**, **licence audit**, **NOTICE** update, **format spec**, **integration guide**, **product direction**.

## 3. Verified results (desktop only)

| Check | Result |
|---|---|
| `node app/tests/unit.mjs` | all pass (adds CRC-32 standard value, frame fit/alpha/centering, GLB texture extraction, ZIP validity read back by Python `zipfile`) |
| `node app/tests/e2e.mjs` | see §5 for the final count; adds: package download is a valid `.touchcharacter` |
| Package from the Phase 1B sample (≈36.6 MB; frames ≈0.7 MB each; 2.8 s in Node) imported by Touch Chess's real `Characters.import_package` (commit `9007faa`, Godot 4.4.1) | accepted; 5 textures 480×800 RGBA |
| Godot addon tests (30 checks) | valid package, unique ids on re-install, 2D/3D loading, one visible pose per expression, character ≈1 unit tall with shallow relief, behind layer = alpha-scissor, front = alpha with depth pre-pass, unshaded; rejects: newer major, unknown required feature, missing frame, corrupt PNG, GLB checksum mismatch, no manifest, non-ZIP; accepts Touch Chess v1-only package as 2D-only |
| Godot render (xvfb + software OpenGL) | `docs/phase2a/godot_runtime_poses_and_side_views.jpg`: five poses and ±30° look correct (feet anchored, no pose jumps). Screenshots only; no timing was taken. |

## 4. Not verified / known gaps

* Pages deployment, HTTPS URL, service worker over HTTPS in a real phone browser.
* Any physical-device measurement; iOS Safari at all.
* Android/iOS file pickers and the share sheet with a ≈36 MB `.touchcharacter`; Touch Chess's picker and import on a device.
* Godot 4.7.2 (tests used 4.4.1); Godot on mobile GPUs.
* The package is large because it embeds the 30 MB GLB. If sharing fails on a phone, a 2D-only package (`character.glb` omitted, ≈3.5 MB) is a trivial option to add; not built because it has not been shown to be needed.
* The 3D model is not used by Touch Chess (needs a Touch Chess change; proposal only).
* The photo path remains limited (one pose; `MODEL_LICENSING.md` for its models).
* `NOTICE` and an in-app credits screen: NOTICE updated; the in-app credits screen was not built.

## 5. Test totals

Unit: 28 checks pass. End-to-end (headless desktop Chromium): 35 checks pass in one full run (the 34 from Phase 2 plus the package export). Godot addon: 30 checks pass. Touch Chess importer compatibility: pass (Godot 4.4.1).

## 6. Owner decisions needed

1. Enable Pages (Settings → Pages → Source: GitHub Actions); then confirm the *pages* run and URL.
2. Licence path for the two segmentation weights: ask authors, replace (e.g. MediaPipe segmenter), or keep user-import-only.
3. Keep the `.touchcharacter` extension (recommended) or rename.
4. Whether to open a Touch Chess change for 3D characters (separate repo, needs approval).
5. Provide a physical Android phone and an iPhone (or run the checklist) to complete the immediate goal.
