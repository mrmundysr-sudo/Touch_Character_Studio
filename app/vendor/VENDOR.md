# Vendored third-party code (copied unmodified from npm, committed so the app works offline from a clone)

| Library | Version | Licence | Files |
|---|---|---|---|
| three.js | 0.187.0 | MIT | `three/build/*`, `three/examples/jsm/{controls,loaders,utils}` |
| OpenCV.js (`@techstark/opencv-js`) | 5.0.0-release.1 | Apache-2.0 | `opencv/opencv.js` |
| ONNX Runtime Web (`onnxruntime-web`) | 1.31.1 | MIT | `ort/ort.wasm.min.mjs`, `ort/ort-wasm-simd-threaded.{mjs,wasm}` |
| MediaPipe Tasks Vision (`@mediapipe/tasks-vision`) | 1.3.0 | Apache-2.0 | `mediapipe/vision_bundle.mjs`, `mediapipe/wasm/*` |

Model weights are **not** committed; they are downloaded/imported at run time and verified by SHA-256 (see `src/core/models.js` and `docs/PHASE1_REPORT.md` for licences).
To update, replace the files from the matching npm package version and re-run `app/tests/`.
