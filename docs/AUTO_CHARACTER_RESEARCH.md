# Automatic single-photo character creation: research and feasibility (Phase 2B)

**Status: desk research plus the small measurements named below. No diffusion/GAN model was run in this phase** (no GPU, no phone in the environment). Licence facts were read from Hugging Face model-card metadata and upstream READMEs on 2026-12-07; items marked *(unverified)* come from memory and must be checked before any decision.

## 1. The problem, split into stages

| # | Stage | Requirement | Today (Phase 2B) |
|---|---|---|---|
| 1 | Subject isolation | automatic, hair-aware, local | **Done**: MODNet (Apache-2.0, 25 MB), `SEGMENTATION_MODELS.md` |
| 2 | Illustrated transformation | graphite/ink/sepia Touch style, not photorealistic, identity kept | Partial: `touch_style_v2` tone mapping gives the *look* of the strip art but is a colour/tone filter on the photo; it does not redraw |
| 3 | Five genuinely different expressions | real changes of eyes/brows/mouth, same identity | **Not done**: photo path only morphs brows/eyelids (mesh morph); the 2D export repeats one picture |
| 4 | Consistency | same identity, clothing, proportions, position across the five | by construction only if they derive from one base image |
| 5 | Minimal interaction | pick photo → confirm | works for stages 1–2 |
| 6 | Local, no account, no recurring cost | on-device | see §3 |

Stages 2–4 are the research problem. Stage 3 is the hardest: Touch Chess's five expressions also change posture (hand on chin, fist, head in hand), which a face-only method does not give.

## 2. Existing open technology (what could be reused instead of building)

Licences below are as reported by the model cards (**verified** via the Hugging Face API) unless marked.

| Need | Candidate | Licence (verified) | Fit / caveat |
|---|---|---|---|
| Stylize photo → illustration | **Stable Diffusion 1.5** (+ img2img) | CreativeML OpenRAIL-M (commercial use allowed with use restrictions that must be passed on) | ~2 GB weights; best control; phones: native-only (see §3) |
| | SD-Turbo / SDXL-Turbo | SDXL-Turbo `sai-nc-community` (non-commercial / membership); SD-Turbo card has no licence tag | **do not assume commercial rights** |
| | FLUX.1-schnell | Apache-2.0 | 12 B parameters: far too large for phones |
| | AnimeGAN-family *(unverified)* | MIT code; style is generic anime, not graphite | tiny (≈8 MB) and fast, but wrong style |
| | U²-Net portrait drawing *(unverified)* | Apache-2.0 code; weights provenance not checked | pencil-sketch portraits from a face crop; same provenance question as U²-Net human seg |
| Keep identity | **IP-Adapter** (`h94/IP-Adapter`) | Apache-2.0 | image-prompt identity/style; plain version avoids InsightFace |
| | InstantID | Apache-2.0 *(card)* | **depends on InsightFace antelopev2, which is distributed for non-commercial research *(unverified)***: not usable commercially as is |
| | PhotoMaker | Apache-2.0 (card) | identity-preserving text-to-image; SDXL-class size |
| Control structure | ControlNet (openpose, lineart) | OpenRAIL | add ~1.4 GB each at SD1.5 scale (smaller "lite/T2I-Adapter" variants exist) |
| Change expression | **LivePortrait** | MIT code (LICENSE read); its default pipeline uses InsightFace detection *(unverified)* | portrait animation from a driving expression; strong for faces; would need a replacement detector (e.g. MediaPipe) |
| | landmark-driven 2D/2.5D warp (what the Studio photo path does) | own code | cheap, local, but only small expression changes; no new teeth/eyes drawn |
| | InstructPix2Pix | MIT | text edits ("make him surprised"); SD1.5-size; identity drift likely |
| Face landmarks / blendshapes | MediaPipe Face Landmarker (already used) | Apache-2.0 | gives 52 blendshape scores: usable to *measure* whether an expression really changed |

## 3. Can it run locally, on a phone?

| Route | Feasibility |
|---|---|
| In the browser (WASM/WebGPU) | SD-class UNet ≈ 1.7 GB fp16 + text encoder + VAE: above the memory budget of mobile Safari/Chrome tabs and our own measurement (photo path already needs ≈ +1.4 GB on desktop before any diffusion). **Not realistic on phones for now**; possible on desktop with WebGPU. |
| Native mobile (Core ML on iPhone, NNAPI/GPU delegates or MNN/MLC on Android) | Palettized/quantized SD 1.5 is reported to run on recent flagship phones in the tens of seconds *(unverified, vendor claims)*; memory 1–2 GB; **would require a native app, not the PWA**, and per-device testing. |
| Desktop local app (Tauri/Electron + native runtime) | Feasible today; weakest fit with "create on your phone". |
| Hosted inference | **Rejected by our constraints** (accounts/recurring cost); could only be an opt-in, user-paid, clearly separate service. |

Conclusion: *local* diffusion on phones is a native-app project with its own device matrix, not a PWA increment.

## 4. Recommended staged path (each stage shippable, none requires accounts or recurring cost)

1. **Now (done / small):** isolation (MODNet), tone-mapped illustrated look, honest limitation: one real expression. Make the 2D export say so (already: `distinct_per_expression:false`).
2. **Short term, local, browser-feasible:** *landmark-driven face re-posing on the already-isolated portrait*: use MediaPipe's 478 landmarks to warp eyes, brows and mouth into five targets (neutral/thinking/surprised/victorious/frustrated), plus a drawn-style mouth/teeth/eye-white overlay set that is part of the art (our own illustrations → no model licence). Measure success automatically with the blendshape scores (e.g. `jawOpen`, `browInnerUp`, `mouthSmile`) and a face-identity distance. Risks: limited expressiveness; uncanny edges; no posture change (hand gestures cannot come from one photo).
3. **Medium term, optional quality tier (native/desktop):** SD 1.5 img2img + IP-Adapter (+ lineart ControlNet) in a graphite/ink style, with the face region inpainted per expression; consistency from a shared seed, shared base image and fixed crop. Needs a prototype run on a GPU machine to answer: does identity survive five variants, does clothing stay identical, is the style our style? A LoRA trained on *our own* illustrations would lock the style and keeps provenance clean (we own the data).
4. **Long term:** posture variants (hands/props) via a small set of pose templates composited onto the generated body, never free generation; this meets the "no complex animation systems" boundary.

## 5. Quality gates before any of this ships (proposed)

* Identity: a face-embedding similarity between the photo and each of the five outputs above a threshold chosen on a labelled test set (must use an embedding model with a commercial-compatible licence: **to be selected**; many popular ones (InsightFace) are not).
* Expression: the five outputs must be separable by blendshape-based classification above a threshold; "thinking" and "frustrated" need posture cues the gate cannot see, so a human review set is required.
* Consistency: clothing/hair colour histograms and silhouette height/position within a tolerance across the five.
* Style: reviewer scoring against the Touch Chess art on a fixed panel; no photorealism.
* Memory/time on at least one mid-range and one low-end physical phone; **none measured yet**.
* Licence: every model/dataset in the chain recorded in `MODEL_LICENSING.md` with its evidence.

## 6. Next experiments (ranked by value ÷ cost)

1. Landmark warp prototype in the Python reference (Phase 1B repo tooling) on the 5 test portraits; measure blendshape separability. *Cost: days. No licence risk.*
2. Identify a commercially-licensed face-identity embedding for the gate. *Cost: hours (research).*
3. GPU-machine prototype of SD 1.5 + IP-Adapter + a style LoRA from Touch art, 5 portraits × 5 expressions, human-rated. *Cost: needs a GPU box; weeks to do well.*
4. Device check of native diffusion runtimes on one iPhone and one Android phone. *Only after 3 shows the quality is worth it.*

Nothing in this document has been validated on a physical device.


## Addendum (Phase 3A): what was actually measured
See `PHASE3A_REPORT.md` §3: a non-generative flow-pencil stylizer keeps identity but gives one expression; landmark warps do not produce convincing expressions from a smiling photo; untuned SD 1.5 img2img on CPU takes 83-108 s, 6.1-6.6 GB, loses identity and does not follow expression prompts. The §4 stage 2 above (landmark-driven re-posing) is therefore **downgraded from "short term" to "refinement only"**.
