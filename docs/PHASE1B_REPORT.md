# Phase 1B report – strip-path polish

Scope: raise character quality of the five-expression strip → GLB path before the Phase Two app shell. Quality was prioritised over processing time and file size. Everything runs locally and offline.

All numbers below come from `prototype/benchmarks/phase1b/*.json` (raw results) and were produced in a Linux container (4 vCPU Xeon 2.1 GHz, 16 GB RAM, **no GPU**). Inputs: the four Touch Chess strips in `examples/touch_chess_strips/` and six photo-path test images (public-domain portraits plus the astronaut sample).

## 1. Honest scope statement: simulated vs physical devices

* **No physical phone/tablet and no Android/iOS emulator were available** (the container has no KVM), so **nothing in this report was measured on a mobile device or emulator.**
* Processing time and peak memory are **desktop-CPU** numbers (4 vCPU, ONNX Runtime CPU). Mobile will be slower; a rough proxy of "2–5× slower on a mid-range phone CPU" is a guess, not a measurement.
* Rendering numbers are **software GL (SwiftShader) in headless Chromium**. They are *not* representative of any real GPU. They are useful only for relative comparisons (draw calls, triangle counts, load time) and as a worst-case floor.
* GPU memory is an **estimate** from texture sizes (RGBA8, no mipmaps counted), not a measurement.
* Real-device measurement remains an open item (see §9).

## 2. What changed

| Problem | Cause | Fix |
|---|---|---|
| Beige patches / background remnants | Strips were recomposited on paper tone; photo matte kept stray components | Strips use the artwork's own alpha with **colour bleed** under transparent pixels (no halo). Photos: U2Net human-seg ∩ hole-filled ISNet matte, largest component, hole fill, light feather |
| Jagged edges | Silhouette came from mesh triangles | Silhouette comes from **texture alpha**; mesh only provides relief |
| Texture stretching at depth cliffs | Triangles spanning large depth jumps | Steep triangles (slope > 3.2) are culled; a **behind layer** (Telea-inpainted RGBA, flat depth plane) fills the disocclusion band |
| Artwork altered | Earlier restyle | The strip texture is the original artwork, Lanczos-upscaled only. Impact/expression marks detached from the body are pinned to head depth |
| Inconsistent depth between expressions | Per-panel depth normalisation | Fixed reference normalisation (background = 0, head median = 1) plus `harmonize_depth` (torso:head ratio matched across panels) |
| Ghosting when switching expressions | Crossfade / flow warp | Hold-and-swap hidden under a 180 ms squash-and-stretch (§6) |
| Tone on different skin tones (photo path) | Fixed tone curve | `touch_style_v2`: face-median exposure normalisation + local-contrast equalisation (§7) |

Output is plain glTF 2.0 with one extension, `KHR_materials_unlit` (listed in `extensionsUsed`, never `extensionsRequired`), so it is usable in any viewer.

## 3. Layering and the blend-order finding

Each pose = optional **behind** primitive + **front** primitive. Initially both used BLEND, which produced smearing over hands: blended layers are not depth-sorted per triangle in any engine. Diagnosed with `only=fg|bg` and draw-order experiments (a depth-precision theory was ruled out by changing near/far). Final: behind layer is `alphaMode: MASK` (cutoff 0.5, writes depth) and listed first; front is `BLEND`. Verified identical in **three.js and Babylon.js 9.38.1** (`docs/phase1b/cross_engine.jpg`). Consumers should use a tight near/far range (hint stored in `extras.touch.camera_hint`).

## 4. Standards compliance

Khronos glTF-Validator 2.0.0-dev.3.10 (`prototype/tools/validate_glb.js`) on all 10 final GLBs (4 strips, 6 photo): **0 errors, 0 warnings** (infos only: `IMAGE_NPOT_DIMENSIONS`, non-power-of-two textures, which are valid in glTF 2.0). `check_glb` in the pipeline additionally rejects external references and any extension other than `KHR_materials_unlit`.

## 5. Viewing angles, fidelity and consistency

**Visible inpainted area** (share of the figure silhouette showing inpainted behind-layer pixels), mean over strips and expressions (`sweep_all.json`):

| Horizontal angle | 0° | 15° | 30° | 45° | 60° |
|---|---|---|---|---|---|
| Inpaint visible | 2.4 % | 3.5 % | 6.0 % | 9.0 % | 13.4 % |

| Vertical angle | −30° | −15° | +15° | +30° |
|---|---|---|---|---|
| Inpaint visible | 3.3 % | 3.3 % | 5.1 % | 6.7 % |

The 0° value is a baseline from legitimate gaps in the art. Beyond ~35° horizontal the inpainted region becomes visibly smudged, so **we recommend limiting orbit to ±35°** (`extras.touch.recommended_view_limit_deg`). This is a 2.5D character, not a full 3D model: do not expect a true back or side.

**Fidelity to the original artwork** (orthographic frontal render vs source panel, `fidelity.json`): mean SSIM **0.977**, min 0.955, across 20 panels. Marks are preserved.

**Cross-expression consistency** (`consistency_after.json`, coefficient of variation across the five poses): silhouette width CV 0.2–1.9 %, area CV 1.9–4.0 %, head depth CV 0.4–2.5 %, torso depth CV 0.3–4.1 %, top-edge range ≤ 3.3 % of panel height.

## 6. Transitions

Tested on strips 1, 3 and 4 (`flow_test.json`, `docs/phase1b/flow_a.jpg`, `flow_b.jpg`):

* Crossfade: mean pixel disagreement 61–74 → visible double images. Rejected.
* DIS optical-flow-aligned warp: disagreement dropped to 35–44 but hand-drawn marks and limbs tear/morph. Rejected as it distorts the artwork.
* **Chosen: hold-and-swap under a 180 ms squash/stretch** (anticipation squash, swap at 45 %, damped overshoot). No ghosting, no geometry distortion of the art. Frames: `docs/phase1b/trans_frames.jpg`. Reference implementation in `prototype/viewer/index.html`; hint stored in the GLB (`transition_hint`). Honours `prefers-reduced-motion`.

## 7. Adaptive tone mapping (photo path)

Face-region metrics on six images (`tone_metrics.json`): target face median luminance 0.55. v2 moves very bright faces (source 0.70–0.72) down to 0.44–0.51 and dark faces up (0.46 → 0.54), keeping ink coverage in a narrow 34–37 % band (v1: 27–40 %) while structure correlation stays within ±0.03 of v1. Visual comparison: `docs/phase1b/tone_compare.jpg`, `photo_v2.jpg`, `matte_compare.jpg`. Caveat: six images is a small sample; the `p4_hair` and astronaut cases land a little dark (0.44–0.48 vs 0.55 target).

## 8. Measurements (desktop CPU, not mobile)

One-click CLI `python prototype/touch_create.py input -o out.glb`, run on this container. Raw: `prototype/benchmarks/phase1b/runs/*.json`.

| Input | Time | Peak RSS | GLB size | Triangles (validator) |
|---|---|---|---|---|
| Strip 1 | 19.1 s | 425 MB | 33.0 MB | 299 k (10 prims) |
| Strip 2 | 22.6 s | 424 MB | 36.1 MB | 328 k |
| Strip 3 | 21.4 s | 432 MB | 32.8 MB | 292 k |
| Strip 4 | 25.2 s | 429 MB | 33.2 MB | 320 k |
| Photo (6 images) | 7.8–8.1 s | 1.27–1.30 GB | 3.9–5.3 MB | 39–55 k |

Notes: the strip path is dominated by mesh build and PNG encoding; the photo path's higher RSS comes from loading three ONNX matting/segmentation models plus MediaPipe. File sizes are large because texture quality was prioritised (5 poses × front + behind RGBA at 1800 px tall). Size can be reduced later (lossy WebP via `EXT_texture_webp`, smaller behind textures) but was deliberately **not** done in this phase.

**Rendering (software GL only, `perf/*.json`):** load to ready 0.33–0.76 s; steady median frame 65–70 ms, p95 85–97 ms; first-show frame when a pose is first displayed 61–80 ms (max of first six frames up to 121 ms); 3 draw calls and ~104–119 k triangles per strip pose set (photo: 2 draw calls). This is CPU rasterisation; a real GPU should be far faster but **was not measured**. Estimated GPU texture memory: ~104 MB for a strip with all 10 textures resident, ~9 MB for a photo. If that is too heavy on low-end phones, textures for non-visible poses can be uploaded lazily.

## 9. Limitations and open items

* **No real-device or emulator measurements** (see §1). Required before claiming mobile performance.
* Inpainted smudge visible at ≥45° orbit; 35° recommended limit.
* Photo path: single layer (no behind layer), brow/eyelid morphs only (mouth warps disabled because they distorted the drawn style), matte can fail on unusual accessories/flags; six test images only.
* Only four strips (all Touch Chess) were tested; strips with very different framing or non-transparent backgrounds rely on the fallback matte.
* Large GLBs (33–36 MB); acceptable for desktop export, to be revisited for mobile.
* ISNet/DIS weight redistribution rights remain unconfirmed; weights are downloaded by `fetch_models.sh`, not committed.
* Input validation tested (`prototype/tests/test_inputs.py`: missing file, corrupt PNG, script disguised as image, tiny image, empty panels, >80 MP image): all pass.

## 10. Reproduce

```bash
bash prototype/fetch_models.sh
python prototype/touch_create.py examples/touch_chess_strips/strip4.webp -o character.glb --json report.json
python -I prototype/tests/test_inputs.py
cd prototype/tools && npm install && node validate_glb.js ../../character.glb
```

Sample output: `docs/samples/strip4_phase1b.glb` (33 MB). Images referenced above are in `docs/phase1b/`.
