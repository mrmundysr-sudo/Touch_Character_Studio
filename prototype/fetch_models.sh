#!/usr/bin/env bash
# Downloads the open-weight models used by the Phase 1 prototype into ./models (not committed).
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p models; cd models
dl(){ [ -s "$2" ] || curl -fL --retry 3 -o "$2" "$1"; }
# Depth Anything V2 Small (Apache-2.0), ONNX export
dl https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/main/onnx/model.onnx depth_small_fp32.onnx
# U2Net human segmentation ONNX (via rembg release assets; U-2-Net is Apache-2.0)
dl https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2net_human_seg.onnx u2net_human_seg.onnx
# ISNet general-use matting ONNX (DIS is Apache-2.0; weight redistribution rights to be confirmed), photo path only
dl https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx isnet-general-use.onnx
# MediaPipe Face Landmarker (478 landmarks + 52 blendshape scores; Apache-2.0)
dl https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task face_landmarker.task
# OPTIONAL, benchmark only (1.7 GB, MIT): TripoSR
if [ "${WITH_TRIPOSR:-0}" = 1 ]; then
  dl https://huggingface.co/stabilityai/TripoSR/resolve/main/model.ckpt triposr_model.ckpt
  dl https://huggingface.co/stabilityai/TripoSR/resolve/main/config.yaml triposr_config.yaml
fi
ls -la
