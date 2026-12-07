# Phase 3A report: validation, benchmarks and the first automatic-creation findings

**What this is.** Phase 3A (validation + research) is done as far as this environment allows, 3B/3C produced *prototypes and negative results*, not a shippable automatic mode. Nothing here was run on a physical phone. CPU-only container (4 cores, 15 GB, no GPU), software GL.

## 1. Phase 2B validation

| Item | Result |
|---|---|
| Repos synchronized with `main` | **Verified** at session start: Studio `main` = `origin/main` (`8f5018e` + this phase's commit below), Touch Chess `main` = `origin/main` (`54a7733`); no extra branches |
| GitHub Pages | **Still not deployed.** Two runs: build ✔ (models verified, site assembled), deploy ✘ `404 … Pages has been enabled`. The workflow's own attempt to enable Pages fails: `configure-pages`: *Resource not accessible by integration* (the Actions token may not create a Pages site). **Owner action required, below.** Until then there is no verified Studio URL |
| Touch Chess Android APK | **Built and verified (not device-tested).** Workflow run 47757410265 (success, 3 m 7 s) on commit `54a7733b48ba2facd68e7fcfde5659731e94bdd6`. Release tag `debug-54a7733` points at exactly that commit. Downloaded 131 421 163 bytes; SHA-256 recomputed = `0cad1086dde3b951aab8d57b51b4ef355e1598b3c97d6bef246173a1104600b8` = the published `.sha256`. The APK contains the addon and `opponent_3d` scripts. Debug-signed. |
| iOS / TestFlight | **Not possible without owner credentials** (Apple developer account, signing, TestFlight upload are not configured; see Touch Chess `CLAUDE.md`). Nothing was prepared beyond the existing unsigned CI compile |
| Create → export → import → persist → play on a device | **Not performed** (needs a phone). Procedure: `PHYSICAL_DEVICE_RUNBOOK.md`; desktop equivalent already verified in Phase 2B |
| 2D fallback and recovery | Verified on desktop/CI only (tests `test_character3d*`) |
| 3D rotation direction | **Cannot be verified without looking at a device screen**; still a guess (sign constant `YAW_PER_VIEW_DEG`). Item 4 in the tester checklist |
| Memory / time / thermal / gameplay performance on device | **Not measured** (no device). Desktop numbers only (`PHASE2_REPORT.md`, `SEGMENTATION_MODELS.md`, below) |

### What I need from you (the physical part)

1. **Enable Pages (1 minute):** GitHub → `Touch_Character_Studio` → Settings → Pages → *Build and deployment → Source: GitHub Actions*. Then Actions → *pages* → *Run workflow*. When green, the Studio is at `https://mrmundysr-sudo.github.io/Touch_Character_Studio/` (I will verify it when you tell me it is enabled).
2. **Android phone, Touch Chess:** open <https://github.com/mrmundysr-sudo/Touch_Chess/releases/download/debug-54a7733/TouchChess-debug-54a7733.apk> on the phone (allow "install unknown apps" for the browser), install, open. Optional checksum: <https://github.com/mrmundysr-sudo/Touch_Chess/releases/download/debug-54a7733/TouchChess-debug-54a7733.apk.sha256>. (Touch Chess release page: <https://github.com/mrmundysr-sudo/Touch_Chess/releases/tag/debug-54a7733>.)
3. **Create a character:** open the Studio URL (step 1) in Chrome on the phone, follow `PHYSICAL_DEVICE_RUNBOOK.md` §1–2 (use the bundled sample strip if you have no strip), *Export for Touch games*, then Touch Chess → Characters → *Import package…*.
4. **Tell me:** (a) did the import work; (b) does the opponent show in 3D, do the 5 expressions switch; (c) in *Adjust View*, when you turn the view **right** does the opponent turn toward or away from you (I will flip the sign if it looks wrong); (d) any crash/slowness, phone model and RAM; (e) the Studio's *Download report (JSON)*.

## 2. Style target and the first look

Touch Chess characters (`docs/phase3/touch_chess_style_reference.jpg`) are hand-inked line art with fine graphite hatching, muted sepia, **and drawn hand gestures** (hand on glasses, hand on forehead, clasped hands). Two consequences: the *look* is reproducible, but the **five poses are not a face-only change**.

## 3. Prototype results (measured; images in `docs/phase3/`)

### 3.1 Local non-generative stylizer (prototype, Python; `prototype/phase3/npr2.py`)
Pipeline: MODNet matte → edge-preserving smoothing + CLAHE → difference-of-Gaussians ink line → **flow-aligned pencil strokes** (structure-tensor orientation field, line-integral convolution, two crossing directions, darkness-driven) → sepia gradient map with 18 % residual hue → paper grain.
* Cost: pure image operations, well under a second per image at 1 MP in NumPy/OpenCV (no timing harness yet), no model beyond MODNet (25 MB). Runs offline; portable to OpenCV.js.
* Look (`npr_style_prototype_photo_vs_drawing.jpg`): clearly a pencil/ink illustration in muted sepia; **identity is fully preserved** (it is the photo's own structure). Weaker than the hand-drawn references: strokes are texture rather than form-following drawing, eyes/mouth lose some definition, and photo background leakage from the matte (flag in portrait 3) shows. It reads as "stylized photo", not as the same artist.
* A first-round version with periodic hatching looked like a halftone filter and was discarded.

### 3.2 Landmark-driven expressions (prototype; `expr.py`, `run3.py`) — **negative result**
MediaPipe 478 landmarks → thin-plate-spline warps of eyes/brows/mouth/jaw per expression, mouth interior painted from re-detected inner-lip landmarks, then the same stylizer. Image: `landmark_warp_expressions_NEGATIVE_RESULT.jpg`.
* Measured with MediaPipe blendshapes on the warped photos (portrait 4): only *surprised* moved clearly (jawOpen 0.05 → 0.25, browInnerUp 0.02 → 0.49, eyeWide 0.01 → 0.16); *thinking* raised one brow (0.23); **victorious and frustrated barely changed** because the photo already had a wide smile (mouthSmile 0.94–0.98 in every frame, including "frustrated"). Portrait 2 changed even less.
* Visually: surprised and victorious are **not convincing** (painted dark mouth shapes look pasted on); no posture change at all.
* Verdict: face warping from a single, usually smiling, photo **cannot deliver five genuinely different, natural expressions**. It could only serve as a small refinement on top of something else. Not integrated.

### 3.3 Stable Diffusion 1.5 (OpenRAIL-M, commercial use allowed with use restrictions) on CPU — **negative result for the untuned model**
fp16 weights loaded as fp32, DPM-Solver, 24 steps, `strength` 0.6 (14 steps), 512×640, 4 threads:
| Metric | Measured |
|---|---|
| Weights on disk (fp16 UNet+VAE+text encoder) | ≈ 2.0 GB |
| Peak RSS | **6.55 GB** (6.07 GB for the 512×512 face crop) |
| Time per image | **108 s** (full portrait), **83 s** (face crop), ≈ 7 s per step, CPU only |
Quality (`sd15_img2img_full_NEGATIVE_identity_drift.jpg`, `sd15_face_expression_NEGATIVE_identity_loss.jpg`): the *drawing quality* of the face crop is attractive and closer to the hand-drawn references than the filter (soft graphite shading), **but identity is lost** (different face and age), expressions did not follow the prompts (surprised and frustrated came out nearly alike), and the full-portrait run hallucinated an object. Prompt-only img2img without identity conditioning is therefore **not viable**, and on phones 6.5 GB is far outside any budget.

### 3.4 Segmentation (from Phase 2B, now baseline)
MODNet 25 MB / 254 MB peak / 0.15–0.23 s (desktop CPU); BiRefNet_lite 6.7 GB / ~10 s rejected. See `SEGMENTATION_MODELS.md`.

## 4. Conclusions and what they mean for the vision

1. **Identity + style are achievable locally and cheaply today** (matte + stylizer, one expression). That is a legitimate "Create Character" for a *single-expression* character.
2. **Five convincing expressions (and gestures) from one photo need a generative model with identity conditioning.** The untuned options measured here fail; the plausible route is SD 1.5-class + IP-Adapter (Apache-2.0) + landmark/lineart ControlNet (OpenRAIL) + a small **style LoRA trained on Touch Chess artwork we own**, evaluated with the quality gates in `AUTO_CHARACTER_RESEARCH.md` §5. That needs a **GPU machine to prototype** and a **native runtime to ship on phones** (a browser tab cannot hold it); it is a multi-week, partly research effort and I have **not** measured it. It would be a separate optional "quality tier", while strips and the single-expression automatic mode remain.
3. A **template hybrid** is the other candidate: because Touch Chess's own poses include hands and props, generate the *face* per expression and composite it onto a **small set of owner-drawn body/hand templates** (consistent clothing/pose by construction). Needs art assets and a decision.

## 5. Decisions needed from you (product) before I build further

| # | Decision | My recommendation |
|---|---|---|
| A | Ship an **automatic single-expression** mode now (matte + Touch-style stylizer, same picture for all five expressions, flagged honestly), while the five-expression generative route is researched? | **Yes**: it already gives "one photo → recognizable illustrated character" and exports `.touchcharacter`; clearly labelled "1 expression" |
| B | Invest in the generative quality tier (GPU prototype first, native runtime later)? Needs a GPU box (or approval of a rented GPU for experiments; one-off cost, not recurring in the product) | **Yes, as a bounded experiment**: SD1.5 + IP-Adapter + ControlNet + Touch-art LoRA on 5 portraits × 5 expressions, human-rated, before any native work |
| C | Template/hybrid route (drawn body/hand templates): commission or draw templates? | Decide after B's result |
| D | Native app (shared engine) vs staying browser-only | Not before B; see `ARCHITECTURE_DECISIONS.md` ADR-003 |

## 6. Not done in this phase (stated plainly)

No Automatic Mode UI, no JS port of the stylizer, no style selector, no new exporter changes, no physical-device or iOS results, no Pages deployment, no benchmark of Core ML/NNAPI/WebGPU runtimes, no image-to-3D evaluation beyond Phase 1's TripoSR note.

## Addendum (Decision A): experimental one-photo mode

* New `app/src/core/pencil.js` (JS port of `prototype/phase3/npr2.py`): flow-aligned graphite strokes at two crossing angles, ink contours, sepia tone map, paper grain. Classical image processing, no model, no cost.
* Photo path now takes `options.style` (`pencil` default in the UI, `touch` = previous hatching). UI label: "One photo (experimental)". The five expressions are the same drawing plus small eyebrow/eyelid morphs (`frames.distinct_per_expression:false`); this is **not** the five-expression goal.
* Verified (desktop headless Chromium, not a phone): e2e creates a character from `p2_glasses.jpg`, exports `.touchcharacter` (7.9 MB), and Touch Chess's real `Characters.import_package` imports it (Godot 4.4.1). Frames: `docs/phase3/pencil_photo_frames.jpg`.
* Not verified: phone speed/memory of the stroke pass (per-pixel JS; expect slower than the old style), face-lighting variety across more portraits.
