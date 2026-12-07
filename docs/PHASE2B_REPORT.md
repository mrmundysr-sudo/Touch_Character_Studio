# Phase 2B report: device readiness, 3D integration, automatic-creation research

**Read first.** Every result below is from a desktop/container: headless Chromium, Python onnxruntime, headless Godot 4.4.1 locally and Godot 4.7.2 on GitHub's Linux runner with a virtual display and **software GL**. **No physical phone, no iOS device, no emulator.** The milestone ("created on a physical phone, imported into Touch Chess, expressions and 3D in actual gameplay") is **prepared and desktop-verified, not achieved**. `PHYSICAL_DEVICE_RUNBOOK.md` is the procedure to achieve it.

## 1. Item by item

| # | Decision | State |
|---|---|---|
| 1 | Enable Pages, verify, give URL | **Blocked by permissions; not live.** The Pages workflow's build job succeeds (models fetched and SHA-256-verified, site assembled); *deploy* fails with `404 … Ensure GitHub Pages has been enabled` because Pages is not enabled and the session's token/proxy cannot enable it (REST `…/pages` is refused by the proxy). The workflow now also tries `actions/configure-pages` with `enablement: true` (works only with a token that may administer Pages; see §2 for the outcome). **Manual steps below.** |
| 2 | `.touchcharacter` official | Done in docs (`TOUCH_PACKAGE_FORMAT.md`); versioned manifest, v1 files retained, unknown keys/files ignored |
| 3 | Standard GLB import/export | Unchanged; e2e validator 0 errors/0 warnings on strip and photo output; GLB inside packages is the same GLB |
| 4 | Replace unconfirmed segmentation models | **Done and measured on desktop**: MODNet (Apache-2.0 code and weights), 25 MB, 254 MB peak vs 576 MB, same speed; BiRefNet_lite rejected (6.7 GB). Adopted in the app; photo e2e passes with it. `SEGMENTATION_MODELS.md` |
| 5 | Touch Chess 3D renderer with 2D fallback | **Done in Touch Chess `main` (`54a7733`)**: 3D opponent through the existing placement code; fallbacks; crash marker; tests green on CI (4.7.2). Desktop/virtual-display only |
| 6 | Local, offline storage | Packages copy into `user://characters/<id>/`; nothing refers to the Studio or a URL. Offline behaviour tested in headless Godot (files on disk, no network use); device not tested |
| 7 | Android/iOS workflow, memory stability, graceful recovery | Runbook written; recovery implemented in the Studio (failure banner, *Free memory and retry*, crash marker, 2D-only small package); no quality reduction. Effectiveness on devices unmeasured |
| 8 | Automatic creation research | `AUTO_CHARACTER_RESEARCH.md`: stages, licensed candidates, feasibility on phones, staged plan, quality gates. No generative model was run |
| 9 | Addon reusable | Addon contains no game-specific code (checked by grep); Touch Chess glue lives in the game; documented |
| 10 | Standards | Work on `main` of both repositories; no branches; docs distinguish verification levels |

## 2. GitHub Pages: what was found and what to do

Run `pages` (commit `e2b3d34`): build ✔, deploy ✘ with HTTP 404 "Ensure GitHub Pages has been enabled". This is the only blocker.

**Manual steps (owner, one-time, ≈1 minute):**
1. GitHub → `mrmundysr-sudo/Touch_Character_Studio` → *Settings → Pages*.
2. *Build and deployment → Source: **GitHub Actions***.
3. *Actions → pages → Run workflow* (or push to `main`). When the *deploy* job is green its summary shows the URL; expected `https://mrmundysr-sudo.github.io/Touch_Character_Studio/`.
4. Open it on a phone; the page should reload once (service worker), then show no "single-threaded" banner.
(If the repository is private, Pages needs a plan that supports it.)

I will not call the URL live until a deploy job has succeeded and the URL answers.

## 3. What was built and verified

**Touch Chess (repo `touch_chess`, `main`):** import keeps valid models; `opponent_3d.gd`; settings toggle with automatic-disable note; export filter fix (the old `addons/*` rule would have left the addon out of every shipped build); docs and CI entries.
Verification: `test_character3d` (25 checks: import, tamper rejection, fallbacks, real rendering of each pose into the opponent texture, animated switch, yaw clamp, crash marker, corrupt model) and `test_character3d_game` (8 checks: the real game screen, 3D vs 2D, rotation, overhead) pass locally (4.4.1) **and in CI on Godot 4.7.2** (run 47755525467, CI green). Existing suites were not re-run locally except `test_backup`/`test_load` (pass); `test_characters` has 3 failures that are **identical before my change** in my local environment (editor dialog path in 4.4.1) and pass in CI.
Image: `docs/phase2b/touch_chess_3d_opponent_confident_surprised_rotated.jpg` (real Studio character on the real game screen, software GL: confident, surprised, view rotated 25°).

**Studio:** MODNet photo matting (e2e photo path passes in headless Chromium/WASM: validator clean); *2D-only (small)* export; retry-after-failure; `touchchar.json` model-less packages; Pages workflow hosts depth, MODNet, face model only.

**Numbers:** unit tests all pass; e2e: see §5; addon tests 30 checks (Phase 2A) still pass.

## 4. Not verified (important)

* Pages deployment, HTTPS URL, service worker on a phone.
* Everything on physical Android/iOS: Studio creation time/memory, file hand-off (≈36 MB package through share sheets/pickers), Touch Chess performance with a 3D opponent, GPU memory, thermals.
* The direction the opponent turns relative to the camera (`YAW_PER_VIEW_DEG` sign) is a guess; check on screen.
* iOS: Touch Chess cannot be installed without TestFlight/Apple credentials (owner).
* MODNet in mobile browsers (ORT-Web WASM) and on low-RAM phones; training-data provenance beyond the repository's Apache-2.0 statement.
* Photo path: still one real expression.

## 5. Test totals

Unit: all pass (includes 3D and 2D-only package builds). End-to-end (headless desktop Chromium): 35 checks pass, including the photo path with MODNet. Touch Chess: test_character3d 25 and test_character3d_game 8 pass locally and in CI on Godot 4.7.2.

## 6. Owner actions / decisions

1. Enable Pages as in §2 (or provide a token able to) and tell me, so I can verify the deploy and URL.
2. Run `PHYSICAL_DEVICE_RUNBOOK.md` on an Android phone (and an iPhone for the Studio part); send the JSON report and the pass/fail table.
3. For iPhone gameplay: configure TestFlight (Apple credentials) for Touch Chess.
4. Decide whether to drop IS-Net entirely and whether to pursue the research steps in `AUTO_CHARACTER_RESEARCH.md` §6 (1–2 are cheap and licence-safe).
