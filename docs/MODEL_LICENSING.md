# Model and library licensing audit (before public distribution)

**Not legal advice.** This is an engineering audit of what the project's own sources state. Items marked **unconfirmed** must be resolved by the owner (or counsel) before the Studio hosts or bundles those files. Checked 2026-12-07 against the upstream READMEs and Hugging Face model-card metadata reachable from the build environment; nothing was verified by contacting authors.

## 1. Summary and decision

| Component | Used for | Code licence | Weights licence (evidence) | Host / bundle in public build? |
|---|---|---|---|---|
| Depth Anything V2 **Small** (ONNX re-export by `onnx-community`) | depth for strip and photo paths | Apache-2.0 | **Apache-2.0**, stated by the authors: "Depth-Anything-V2-Small model is under the Apache-2.0 license. Base/Large/Giant are CC-BY-NC-4.0" (upstream README, *LICENSE*). The ONNX repo's card also says Apache-2.0. | **Yes** (hosted by the Pages workflow, SHA-256 pinned). Never switch to Base/Large/Giant: non-commercial. |
| MediaPipe Face Landmarker (`face_landmarker.task`) | photo path face landmarks | Apache-2.0 | Apache-2.0 (card of `litert-community/MediaPipe-FaceLandmarker`; Google's MediaPipe model distribution). | **Yes** (hosted, SHA-256 pinned). Keep Google's model card/attribution in NOTICE. |
| **MODNet** (`modnet_fp32.onnx`, Xenova ONNX export) | photo path person cut-out (**replaces U²-Net human seg in Phase 2B**) | Apache-2.0 | **Apache-2.0**: README "code, models, and demos … Apache License 2.0"; ONNX card apache-2.0. Training data covered only by that blanket statement. | **Yes** (hosted by the Pages workflow, SHA-256 pinned). See `SEGMENTATION_MODELS.md`. |
| ~~U²-Net human segmentation (`u2net_human_seg.onnx`, rembg copy)~~ (no longer used) | formerly photo path person cut-out | Apache-2.0 (U-2-Net repo) | **Unconfirmed.** Third-party mirrors tag it `apache-2.0`, but the uploaders are not the authors, and the training data of this specific weight is not stated in the U-2-Net repo. | **No.** Not hosted by us. The app may still fetch it, on the user's request, from the third-party mirrors (SHA-256 verified); label shows the status. |
| IS-Net general-use (`isnet-general-use.onnx`) | photo path: removes background objects (optional) | Apache-2.0 (DIS repo) | **Unconfirmed, higher risk.** The DIS README states: code and metric are Apache-2.0, **the DIS5K dataset has separate Terms of Use**, and the "general use" weight was trained on additional data not described there. | **No.** Import-only: removed from automatic download in this phase; never hosted. The photo path works without it. |
| ONNX Runtime Web 1.31.1 | inference | MIT | n/a | Yes (vendored) |
| OpenCV.js 5.0.0 | image operations, inpainting | Apache-2.0 | n/a | Yes (vendored) |
| MediaPipe Tasks Vision 1.3.0 | runs the face model | Apache-2.0 | n/a | Yes (vendored) |
| three.js 0.187.0 | preview | MIT | n/a | Yes (vendored) |

Practical consequence for **public release**:

1. The **five-expression strip path** (the primary path) depends only on Depth Anything V2 Small (+ vendored MIT/Apache code). It is cleared for hosting and redistribution under Apache-2.0 terms, **provided** the licence text and attribution ship with it (see §3).
2. The **single-photo path** is functional but, until the two segmentation weights are cleared or replaced, it must be treated as **"user-supplied models"**, not as a bundled feature. Do not host `u2net_human_seg` or `isnet-general-use` from our site.
3. Recommended replacement to make the photo path fully clearable (**not implemented, not tested**): a person segmenter with an explicit Apache-2.0 model card (MediaPipe Image Segmenter, selfie/multiclass), or training our own matte on licensed data. This also moves the long-term "one photo" product forward (see `PRODUCT_DIRECTION.md`).

## 2. What is hosted today, and by whom

* Models are **not committed** to the repository.
* The Pages workflow (`.github/workflows/pages.yml`) downloads only the two cleared models from Hugging Face at deploy time, refuses to continue if the SHA-256 differs from the pinned value, and publishes them under `models/` on the same origin (which also avoids the CORS failures of GitHub release assets and Google Storage).
* The user's photos, strips and characters are never uploaded anywhere; the only network traffic is the one-time model download.
* Hugging Face mirrors of third-party uploads (u2net human seg) can disappear or change; the pinned hash makes a change fail safe, not silent.

## 3. Obligations to carry out before announcing a public build

- [ ] Add the Apache-2.0 notice and attribution for Depth Anything V2 (Small) and MediaPipe to `NOTICE` and show them in the app's About/credits (the Pages build already copies `LICENSE`, `NOTICE` and this file into the site). *The NOTICE file currently points to the Phase 1 report; update it to name the models above.*
- [ ] Keep the "Small only" rule in code review: a CI/lint check that the hosted depth model hash never changes without a licence re-check.
- [ ] Owner decision on the two unconfirmed weights: (a) obtain written clarification from their authors, (b) replace them (§1 point 3), or (c) leave them user-import-only permanently.
- [ ] The **output** (characters) is derived from the user's own artwork; the models add no claim on it. Apache-2.0 places no restriction on generated outputs, but the Depth Anything V2 and MediaPipe cards should be re-read on each model update.
- [ ] Touch Chess's own `docs/LICENSES.md` should list the Studio-exported characters as user content; this is a Touch Chess documentation change and was **not** made (separate repository).

## 4. Redistribution of produced characters

A `.touchcharacter` or GLB contains the user's artwork plus metadata that names the models used (`asset.extras.touch.generator.models`, with hashes). The Studio does not add a licence to a character. Users who create characters from portraits of real people remain responsible for having the right to use those photos; the Studio keeps all processing local.

## 5. Not covered here

Fonts, icons and sample art in `app/samples/` (created in this project), the TripoSR benchmark in the Phase 1 report (MIT, benchmark only, not shipped), and patent considerations (Apache-2.0 includes a patent grant from each contributor, which does not extend to unrelated third parties).
