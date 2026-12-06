# Phase One Report — Research and Technology Prototype

Mundy Morning Studios · Touch Character Studio · status: **prototype demonstrated, architecture not yet committed**

## 1. What was actually built and run

`prototype/touch_proto.py` — a fully offline, CPU-only pipeline:

photo → U²-Net human matting → MediaPipe FaceLandmarker (478 pts) → Depth Anything V2 Small depth →
procedural "Touch" graphite/ink/sepia style → relief mesh (2.5D) with 5 expression morph targets → `character.glb`

`prototype/viewer/` — a Three.js viewer (rotate, expression buttons, drop-a-GLB). Used as an independent consumer of the GLB.

Test input: the public-domain NASA astronaut portrait bundled with scikit-image (`docs/samples/astronaut_input.png`).
**No photograph of a real user, and no Touch Chess artwork, was available in this session** (the repository was empty), so likeness-vs-Touch-Chess was NOT measured. Everything below rests on **one** test portrait.

## 2. Measured results (this container: 4 CPU cores, 15 GB RAM, no GPU, Linux)

| Pipeline | Stage times | Peak RSS | Output |
|---|---|---|---|
| **2.5D relief (recommended direction)** | landmarks 0.4 s · matting 0.9 s · depth 0.7 s · style 1.1 s · mesh 0.7 s · GLB 0.1 s (≈4 s total, warm) | ~0.95 GB | 31.9k verts / 63.8k tris, 5 morph targets, 5.4 MB GLB |
| TripoSR, marching cubes 128 | load 7 s · encode 11 s · mesh 2.6 s | 4.8 GB | 12.9k verts, vertex colours |
| TripoSR, marching cubes 256 | load 7 s · encode 10 s · mesh 24 s | 5.4 GB | 54k verts, vertex colours |

Raw numbers: `prototype/benchmarks/*.json`. Timings are one run each on a desktop-class CPU; **no mobile hardware was available, so mobile performance is unmeasured**.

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

**Not yet researched:** ArtEdge, Modelado, Face to Blendshape 3D, SculptGL, ONNX Fast Neural Style, Core ML/LiteRT conversion, Capacitor/Tauri/Electron packaging. No GPLv3/AGPL component is in the current stack, so the **recommended licence decision (for your approval)** is a permissive licence (MIT or Apache-2.0) for Studio, which keeps the separate proprietary Touch Universal Character Engine importer free of obligations. Nothing has been chosen; no LICENSE file was added.

## 5. Recommended architecture (provisional)

- **Shared UI in the browser (Three.js)** wrapped by Capacitor (Android/iOS) and Tauri (Windows/Linux); same viewer already works headless in Chromium/SwiftShader.
- **Inference via ONNX Runtime** (Web/WASM-WebGPU in browser; native on desktop/mobile). All three models in the current stack already exist as ONNX or TFLite and total ~280 MB.
- **2.5D relief with morph targets as the default**; "beautiful 2.5D over ugly 3D" is what the data supports.
- Optional heavier desktop modes later.

## 6. Recommended next steps (in priority order)

1. **Obtain Touch Chess strip art + 3–5 varied portraits** (or approval to use specific ones) — the single biggest gap; needed to judge style and likeness.
2. **Learned style stage**: evaluate a locally-run image-to-image model (e.g. ControlNet/SD-class with a Touch LoRA, or a small fast-style ONNX net trained on Touch Chess art — check licences first). Compare against the procedural filter.
3. **Better expressions**: neutralize the source expression using the blendshape scores; add inner-mouth/teeth layer and eyelid geometry; or support the 5-strip input as the reliable path (still to build: strip detection and per-expression texture swap/blend).
4. **Mobile measurement**: run the ONNX models on a real Android phone (ONNX Runtime Mobile) and iPhone; get actual RAM/time.
5. **Closed back/side** with sculpted depth fall-off or limited-orbit viewer clamp (viewer already clamps ±81°; consider ±35°).
6. Export hardening: OBJ/PNG export, input/mesh size limits, KTX/size optimization; test GLB in Blender/Godot/Unity.
7. Approve licence choice; only then start Phase Two interface work.

## 7. Environment notes
Hugging Face hosts were blocked by the session's default network policy; a personal environment `touch-character-studio` was created (with your approval) allowing github.com, raw.githubusercontent.com, huggingface.co and its CDN hosts. The prototype itself needs no network once models are downloaded.
