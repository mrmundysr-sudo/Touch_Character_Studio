# Replacing the unconfirmed segmentation models (Phase 2B)

Goal: a commercially permissible person cut-out for the single-photo path, replacing `u2net_human_seg` (weights provenance unconfirmed) and the optional `isnet-general-use` (DIS5K terms), without a quality loss and with phone-class memory.

## Candidates

| Model | Code / weights licence (evidence) | Size | Notes |
|---|---|---|---|
| **MODNet** (portrait matting, ONNX re-export `Xenova/modnet`) | Apache-2.0. The MODNet README states "The code, models, and demos in this repository … are released under the Apache License 2.0". The ONNX card also says Apache-2.0. | 24.7 MB fp32 (12.4 MB fp16, 6.6 MB uint8 exist) | trimap-free **soft alpha**, people only |
| BiRefNet_lite (`onnx-community/BiRefNet_lite-ONNX`) | MIT (card + repo). Its training data includes DIS5K-class datasets, whose terms are separate (same open question as IS-Net) | 213.6 MB fp32 / 114.5 MB fp16 | best masks, but see memory below |
| SlimSAM-77 (`Xenova/slimsam-77-uniform`) | Apache-2.0 | encoder 23 MB + decoder 17 MB | needs a point/box prompt; general objects; not evaluated further |
| RMBG-1.4 / RMBG-2.0 (Bria) | non-commercial licence | – | **excluded** |
| MediaPipe selfie / multiclass segmenter | Apache-2.0 (Google model cards) | ≈0.25–16 MB | coarse 256×256 masks; not evaluated here (would need the Tasks runtime path) |
| U²-Net human seg (current) | code Apache-2.0; weights provenance unconfirmed | 167.8 MB | being replaced |

## Measurements (desktop CPU, onnxruntime 4 threads, arena/mem-pattern off; 5 test portraits from `examples/test_portraits`)

| Model | Peak RSS | Time / image | File |
|---|---|---|---|
| U²-Net human seg (current) | 576 MB | 0.24–0.32 s | 167.8 MB |
| **MODNet fp32** | **254 MB** | **0.15–0.23 s** | **24.7 MB** |
| MODNet fp16 | 251 MB | 0.20–0.26 s | 12.4 MB |
| BiRefNet_lite fp32 | **6679 MB** | 9.7–9.9 s | 213.6 MB |

Agreement with BiRefNet_lite (the strongest mask, used here only as a reference, not as ground truth), foreground IoU at α>0.5:

| Portrait | U²-Net | MODNet |
|---|---|---|
| p1 baseline | 0.844 | **0.940** |
| p2 glasses | 0.995 | **0.998** |
| p3 beard | **0.983** | 0.927 |
| p4 hair | **0.976** | 0.964 |
| p5 vintage B/W | **0.967** | 0.923 |
| mean | 0.953 | 0.950 |

Image: `docs/phase2b/segmentation_comparison.jpg` (columns: photo, U²-Net, MODNet, BiRefNet_lite). Observations: MODNet gives visibly **softer, more natural hair edges** (p4) and handles the object held in p1 better; it leaks a little background (flag/fabric patches) in p1 and p3, as U²-Net also does, and is looser on the shoulders in p3/p5. The Studio's refinement (largest component, hole fill, feather) is applied afterwards in both cases.

## Decision

* **Adopt MODNet fp32 as `matte_person`** (Apache-2.0 code and weights, 25 MB, 254 MB peak, same speed class). It removes the 176 MB model, cuts that stage's memory by more than half, and makes the model hostable on the Pages site.
* **Do not adopt BiRefNet_lite** for phones: 6.7 GB peak on desktop, ≈10 s per image.
* IS-Net stays **import-only** (not hosted, not auto-downloaded); the photo path does not need it. Removing it entirely is an option once MODNet's background leaks are judged acceptable.
* fp16/uint8 MODNet variants were not adopted: ORT-Web's WASM CPU backend does not run fp16 well and quantization risks edge quality; both are unevaluated in browsers.

## Verification status

* **Desktop Python/onnxruntime numbers above: measured.**
* Browser (ORT-Web WASM) run of MODNet in the Studio: see `PHASE2B_REPORT.md` for the e2e result. Mobile browsers: **unverified** (no device).
* Training-data provenance of MODNet (paper datasets and the authors' own data) is covered only by the repository's blanket Apache-2.0 statement; this is the same standard of evidence as Depth Anything V2 Small. Re-check before commercial launch.
