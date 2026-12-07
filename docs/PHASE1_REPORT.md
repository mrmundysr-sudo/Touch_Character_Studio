# Phase One Report — Research and Technology Prototype

Mundy Morning Studios · Touch Character Studio · status: **prototype demonstrated, architecture not yet committed**

## 1. What was actually built and run

`prototype/touch_proto.py` — a fully offline, CPU-only pipeline:

photo → U²-Net human matting → MediaPipe FaceLandmarker (478 pts) → Depth Anything V2 Small depth →
procedural "Touch" graphite/ink/sepia style → relief mesh (2.5D) with 5 expression morph targets → `character.glb`

`prototype/viewer/` — a Three.js viewer (rotate, expression buttons, drop-a-GLB). Used as an independent consumer of the GLB.

Test input: the public-domain NASA astronaut portrait bundled with scikit-image (`docs/samples/astronaut_input.png`).
The photo path (sections 2–3) was tested on **one** public-domain portrait; the strip path (1b) on four Touch Chess strips.

## 1b. Update: five-expression strip input (Touch Chess template art) — the strongest result so far

After the first report you supplied four real Touch Chess strips (`examples/touch_chess_strips/`). `prototype/touch_strip.py` splits a strip into 5 equal panels, estimates depth per panel (Depth Anything V2 Small), builds one relief mesh per expression using the strip's own alpha, and writes **one GLB with five named pose-variant nodes** (`01_Confident_Neutral` … `05_Frustrated`). Results: `docs/samples/strips_pipeline_results.png` (rows = the 4 strips; columns = neutral, surprised, frustrated, two rotated views).

- **Art style and expressions are the authentic drawn ones** — no warping artifacts. Likeness and the Touch look are exactly as good as the strip supplied. This confirms the spec's fallback: *the strip path is the reliable path today*.
- ~5 s and ~0.45 GB peak RAM per strip (5 panels) on CPU; GLBs validate with the Khronos validator: 0 errors, 0 warnings (all 4 strips). Loaded in Three.js.
- These are **five separate meshes, not morph targets**: the viewer toggles visibility. Honest label: *pose variants*.
- Limitations seen: (a) some beige patches where semi-transparent glow/blobs in the alpha were meshed; (b) the three "impact" burst marks are mostly lost at the current mesh resolution; (c) depth is estimated from a drawing so hands/arms are plausible but not exact; (d) edge stretching beyond ~30° rotation, same as the photo path; (e) panel split assumes equal widths; (f) pose variants differ in shoulder/hand position so switching shows a small jump — no blending; (g) no automatic strip generation from a photo — that still needs an external generator (`docs/STRIP_PROMPT.md`) or a local image-to-image model (next step 2).
- Only 4 strips were tested, all produced by the same generator.

## 1c. Photo path on five varied public-domain portraits (`examples/test_portraits/`)

Per decision, the five-expression strip is the primary input; the photo path is the fallback. Tested for robustness: hat + glasses, beard, voluminous hair, darker and lighter skin, and a painted portrait. Results: `docs/samples/portraits_stages.png` (input / style / depth) and `docs/samples/portraits_expressions.png`.

- **Robust:** all 5 ran end to end (~4 s, ~0.95 GB RAM each); all GLBs validate (0 errors, 0 warnings). Landmarks, depth and style behave sensibly, including hat, glasses, beard and a painting.
- **Style:** likeness survives, but dark skin renders very heavy (dense hatching); the tone mapping needs per-image adaptation. Not tuned.
- **Matting flaws:** the flag background leaks into the matte on p3 (flag remnant), and p2 has a jagged cut on one cheek where the scarf/background was clipped.
- **Expressions (as before):** every one of these photos is smiling, so the warped "expressions" barely differ and open-mouth ones distort teeth. The photo path should not be advertised as producing expressions; it produces one styled pose.
- Still untested: head turns, dim light, multiple people, closed-eye photos, non-front views.

## 2. Measured results (this container: 4 CPU cores, 15 GB RAM, no GPU, Linux)

| Pipeline | Stage times | Peak RSS | Output |
|---|---|---|---|
| **2.5D relief (recommended direction)** | landmarks 0.4 s · matting 0.9 s · depth 0.7 s · style 1.1 s · mesh 0.7 s · GLB 0.1 s (≈4 s total, warm) | ~0.95 GB | 31.9k verts / 63.8k tris, 5 morph targets, 5.4 MB GLB |
| TripoSR, marching cubes 128 | load 7 s · encode 11 s · mesh 2.6 s | 4.8 GB | 12.9k verts, vertex colours |
| TripoSR, marching cubes 256 | load 7 s · encode 10 s · mesh 24 s | 5.4 GB | 54k verts, vertex colours |

Raw numbers: `prototype/benchmarks/*.json`. Timings are one run each on a desktop-class CPU.

**Mobile ("emulator") measurement:** this container has no KVM (`/dev/kvm` absent) and the Android SDK hosts are not on its network allow-list, so an Android emulator would run unaccelerated and its timings would be meaningless. As a proxy I pinned the pipeline to one CPU core: strip pipeline 5.3 s / 0.44 GB; photo pipeline 2.6 s (warm) / 0.93 GB. A phone core is typically several times slower than this server core, so **my estimate (not a measurement) is ~10–30 s per character on a mid-range phone, memory fits comfortably**. Real numbers need a device or a KVM-enabled CI runner (GitHub Actions Linux runners have KVM) running ONNX Runtime Mobile — recommended for Phase Two.

Validation: the Khronos **glTF-Validator reported 0 errors, 0 warnings** on the 2.5D GLB; Three.js GLTFLoader loads it and exposes all five morph targets by name; trimesh loads it. Not yet tested in Blender, Unity, Godot or on-device viewers.

## 3. Findings

### Works
- The whole 2.5D chain runs offline in seconds on CPU with ~1 GB RAM — plausible even on mid-range phones (unverified).
- Recognizable likeness survives styling and extrusion (`docs/samples/astronaut_touch_style.png`).
- Output is a standards-valid GLB with real morph targets, rotatable (`docs/samples/astronaut_rotation.png`).
- MediaPipe also yields 52 ARKit-style blendshape scores — useful for *reading* the source expression, which the pipeline does not yet use.

### Does not work well yet (honest limitations)
1. **Expressions are only partly convincing.** They are landmark-driven 2D warps (`docs/samples/astronaut_expressions.png`). Brow and eyelid motion is acceptable. **Mouth expressions are poor**: there is no inner-mouth/teeth geometry, so open-mouth "Surprised" stretches teeth and "Victorious" over-grins. "Frustrated" is barely distinguishable. Parameters were tuned by eye on one image.
2. **"Neutral" is not neutral** when the photo is smiling — the base pose is the photo. Neutralizing a source expression is not implemented.
3. **Hair/brow seams**: lifting brows drags the bangs and leaves a visible seam.
4. **Steep rotation** (>~35°) shows texture stretching on depth discontinuities and a plain paper-coloured back/side wall. The model is a relief, not a head.
5. **Style is classical image processing, not a learned model.** It reads as engraving more than pencil, and was not compared to the Touch Chess look. Style-before-3D vs style-after-3D could only be tested on TripoSR (see below); for a 2.5D relief the texture is simply the styled image.
6. **Single-face, front-facing portraits only.** No handling of multiple people, profile views, glasses/occlusion, or no-face input beyond an error.
7. **No rigging beyond morph targets**, no body, no blink/speech — and the GLB does not claim any.

### TripoSR is the wrong primary engine for this product
Run on the same portrait (`docs/samples/triposr_comparison.png`): it treated the subject as an object — a bust with a tiny blobby head, blurred grey vertex colours, no recognizable likeness, no expression capability, 4.8–5.4 GB RAM and slow high-res meshing on CPU. Feeding it the pre-stylized image (style-before-3D) was worse: geometry collapsed into a lump. It also needed patches: transformers≥5 renamed DINO weights (we remap keys) and `torchmcubes` needs compiling (PyMCubes shim used). Conclusion: **keep TripoSR as an optional "full 3D object" mode at most**, not the portrait path. Mobile TripoSR variants were not evaluated.

## 4. Licensing (verified from Hugging Face / GitHub metadata on 2026-12-06 unless marked)

| Component | Code | Weights | Verdict |
|---|---|---|---|
| TripoSR | MIT | MIT | usable |
| Depth Anything V2 **Small** | Apache-2.0 | Apache-2.0 | **usable** |
| Depth Anything V2 Base / Large | — | **CC-BY-NC-4.0** | **avoid** (non-commercial) |
| Stable Fast 3D | — | Stability Community licence, gated | avoid for now (revenue-limited, gated download) |
| U²-Net | Apache-2.0 | rembg-hosted ONNX conversions — *provenance of redistribution rights not confirmed* | verify before bundling |
| MediaPipe | Apache-2.0 | Face Landmarker: Apache-2.0 (HF mirror card) | usable; confirm against Google's model card |
| facebook/dino-vitb16 (TripoSR encoder) | — | Apache-2.0 | usable |
| ONNX Runtime | MIT (PyPI metadata) | — | usable |
| rembg | MIT | — | usable |
| Three.js | MIT | — | usable (vendored, licence included) |
| BRIA RMBG-1.4 | — | bria-rmbg-1.4 (non-commercial terms) | avoid |
| glTF-Validator / pygltflib / trimesh | dev tools | — | not shipped |

**Not yet researched:** ArtEdge, Modelado, Face to Blendshape 3D, SculptGL, ONNX Fast Neural Style, Core ML/LiteRT conversion, Capacitor/Tauri/Electron packaging. No GPLv3/AGPL component is in the current stack, so the **approved decision: Apache-2.0** (patent grant; `LICENSE` + `NOTICE` added). It keeps the separate proprietary Touch Universal Character Engine importer free of obligations. Switching to MIT later is trivial while the code is solely ours.

## 5. Recommended architecture (provisional)

- **Shared UI in the browser (Three.js)** wrapped by Capacitor (Android/iOS) and Tauri (Windows/Linux); same viewer already works headless in Chromium/SwiftShader.
- **Inference via ONNX Runtime** (Web/WASM-WebGPU in browser; native on desktop/mobile). All three models in the current stack already exist as ONNX or TFLite and total ~280 MB.
- **2.5D relief with morph targets as the default**; "beautiful 2.5D over ugly 3D" is what the data supports.
- Optional heavier desktop modes later.

## 6. Recommended next steps (in priority order)

1. ~~Obtain Touch Chess strips~~ done (4 strips). Still need 3–5 varied real portraits to test the photo path.
2. **Learned style stage**: evaluate a locally-run image-to-image model (e.g. ControlNet/SD-class with a Touch LoRA, or a small fast-style ONNX net trained on Touch Chess art — check licences first). Compare against the procedural filter.
3. **Better expressions**: neutralize the source expression using the blendshape scores; add inner-mouth/teeth layer and eyelid geometry; strip input is now built (1b); remaining: smooth transitions between poses and photo→strip generation.
4. **Mobile measurement**: run the ONNX models via ONNX Runtime Mobile on a KVM-enabled CI emulator and a real Android phone and iPhone; get actual RAM/time.
5. **Closed back/side** with sculpted depth fall-off or limited-orbit viewer clamp (viewer already clamps ±81°; consider ±35°).
6. Export hardening: OBJ/PNG export, input/mesh size limits, KTX/size optimization; test GLB in Blender/Godot/Unity.
7. Licence approved (Apache-2.0); Phase Two interface work may begin once the photo→strip generation approach is chosen.

## 7. Environment notes
Hugging Face hosts were blocked by the session's default network policy; a personal environment `touch-character-studio` was created (with your approval) allowing github.com, raw.githubusercontent.com, huggingface.co and its CDN hosts. The prototype itself needs no network once models are downloaded.
