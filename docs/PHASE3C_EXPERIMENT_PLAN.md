# Phase 3C: GPU experiment plan and requirements

Approved by the owner 2026-12-07 (free GPU only; no spending, no mandatory recurring service, no custom training). The notebook is **written but has not been run**: I have no GPU here. Only its non-GPU helpers are tested (`experiments/phase3_gpu/test_helpers.py`).

## 1. Requirements (from the owner)
Priorities: identity, authentic artistic quality, five convincing expressions, over speed, size, or browser compatibility. Benchmark: existing Touch Chess art. One photo from the user where possible; automatic positioning, proportions, expression generation, background removal, alignment. Compatible with `.touchcharacter` and future Touch games. Existing browser Studio and strip import stay untouched. A GPU pipeline should later be evaluated for CPU. Large optional download or a separate Windows/Linux desktop app is acceptable (Studio need not stay installed). **Failure definitions:** a filtered photograph; a face pasted on an existing illustrated body. **Goal:** an original illustrated character that looks drawn for Touch Chess with five distinct expressions.

## 2. Pipeline under test (licences read from the Hugging Face API on 2026-12-07; the notebook re-checks at run time and stops on any non-allowed licence)
| Part | Component | Licence | Note |
|---|---|---|---|
| Base generator | SDXL base 1.0 | OpenRAIL++ | commercial use allowed; use-based restrictions must be passed on; check the licence text for output/attribution duties before shipping |
| VAE | sdxl-vae-fp16-fix | MIT | |
| Identity | IP-Adapter *plus-face* SDXL ViT-H | Apache-2.0 | CLIP-based, avoids InsightFace |
| Style | IP-Adapter *plus* SDXL ViT-H, reference = Touch Chess frames | Apache-2.0 | art is the owner's |
| Image encoder | OpenCLIP ViT-H-14 (laion) | MIT | training data (LAION) provenance is a general risk to state in the product notes |
| Pose guide (arm B) | xinsir scribble ControlNet SDXL | Apache-2.0 | guide from Touch Chess frame, head erased |
| Cut-out | MODNet | Apache-2.0 | already shipped in Studio |
| Face crop | OpenCV Haar cascade | Apache-2.0 | |
| Code | diffusers, transformers, accelerate, safetensors, huggingface_hub, onnxruntime, numpy, pillow, torch | Apache-2.0 / BSD / MIT / HPND (from package metadata, printed by the notebook) | the notebook prints the installed licences; a human must confirm |

Excluded on licence grounds: InstantID and PhotoMaker-V2 (InsightFace face-embedding dependency, non-commercial as I recall: unverified, therefore excluded), OpenPose annotators (`lllyasviel/Annotators`: "other"), sdxl-turbo, InfiniteYou (cc-by-nc), FLUX.1-schnell (Apache-2.0 but 12 B parameters: kept as a later alternative if SDXL fails and VRAM allows).
Not yet audited: the licence texts themselves (OpenRAIL++ obligations), LAION data provenance, and each pip package's transitive dependencies. These are listed as open items, not cleared.

## 3. What the run produces and the pass criteria
See `experiments/phase3_gpu/README.md` (criteria fixed before seeing results). Two arms: **A** pure generation from photo + style reference; **B** the same with a coarse pose guide from a Touch Chess frame with the head region erased (hands/pose come from existing art, face/hair/clothing must not). A parameter sweep varies identity/style strength. Outputs are directly importable: the 5-panel strip goes through the existing Studio strip path to produce the `.touchcharacter`, so format compatibility needs no new code.

## 4. Risks I expect (to be confirmed or refuted by the run)
* IP-Adapter identity at SDXL fidelity is weaker than face-embedding methods; likenesses may be "type" not "person".
* Style reference may leak the reference character's face/hair into results (watch the sweep).
* Hand and prop consistency across five generations; clothing/hair consistency across expressions (same seed helps, not guaranteed).
* Scribble guide trained on white-on-black sketches: my polarity choice is unverified.
* Colab/Kaggle terms and quotas can change; model downloads are about 15 GB.

## 5. CPU investigation (after, not before, a quality pass)
Only meaningful if the GPU result passes. Candidate steps (none measured): bf16/int8 via OpenVINO or ONNX Runtime; fewer steps with a distillation LoRA (SDXL-Lightning and LCM-LoRA are OpenRAIL++; Hyper-SD licence unverified; each trades quality, to be judged on the same sheets); model-size alternatives (SSD-1B Apache-2.0). Expectation: SDXL on CPU is minutes per image at best, 16–24 GB RAM; "considerably longer" is acceptable per the owner. The notebook's cell 11 only records the machine's RAM/cores.

## 6. Decision tree after the run
* Pass (criteria 1–6): design "Touch Character Studio Desktop" (Windows/Linux, Python helper with pinned licence-audited weights, produces the same strip/package, optional large download), then CPU optimisation study, then user-facing UX.
* Partial (identity or style weak): try FLUX.1-schnell + adapter/LoRA availability review, or a style LoRA from the Touch Chess art (own data; this *is* training, so I will ask before any).
* Fail: keep strip path + one-photo pencil mode as the product, document the negative result.
