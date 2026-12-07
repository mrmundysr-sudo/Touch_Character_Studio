# Touch Character Studio: app (Phase Two)

A static, installable web app (PWA) that runs the whole pipeline **on the device**: no accounts, no cloud processing, no telemetry, no ads, no recurring cost. One shared UI for Android, iOS, Windows and Linux (any current browser); native wrappers can be added later without changing the code.

**Import → Create → Preview → Export**

1. *Create*: choose a five-expression strip (primary) or a single photo (alternative). Models are downloaded once, SHA-256 verified, then stored locally; afterwards the app is fully offline.
2. Preview: drag to rotate (recommended ±35°), switch expressions (squash transition, no ghosting). *Advanced range* unlocks ±80° for inspecting how a character fails.
3. *Export GLB* (or *Share…* on phones) → standards-compliant glTF 2.0 that opens anywhere. *Save to library* keeps a private copy in the browser.
4. *Device test* records time, memory, rendering and stability into a report (see `docs/DEVICE_TESTING.md`).

## Run it

```bash
python3 app/serve.py --port 8000 --models prototype/models     # then open http://localhost:8000
```
`--models` is optional: it lets phones fetch the model files from your computer instead of the internet. Any static file server works too, but `serve.py` sets the COOP/COEP headers that enable threaded WASM (the service worker does the same when installed over HTTPS).

## Layout

```
app/
  index.html, styles.css, sw.js, manifest.webmanifest, serve.py
  src/main.js        UI controller (views, create flow, library, device test)
  src/viewer.js      three.js viewer: orbit limits, pose transition, frame statistics
  src/diag.js        device info, crash marker, memory sampling, report
  src/worker.js      processing worker (OpenCV.js + ONNX Runtime Web + MediaPipe, all WASM)
  src/core/          environment-agnostic pipeline (runs in the worker and in node tests)
    strip.js photo.js relief.js style.js matte.js depth.js imgops.js
    glb.js png.js metadata.js models.js
  vendor/            three.js (MIT), OpenCV.js (Apache-2.0), ONNX Runtime Web (MIT), MediaPipe tasks-vision (Apache-2.0); see vendor/VENDOR.md
  tools/             validate_glb.js (Khronos validator), android_measure.sh
  tests/             unit.mjs (node), e2e.mjs (headless Chromium)
  samples/           bundled sample strip for the device test
```

## Tests

```bash
node app/tests/unit.mjs                    # PNG, SHA-256, writer, metadata/legacy upgrade, validator
(cd app/tools && npm install)              # once: Khronos validator
node app/tests/e2e.mjs                     # needs playwright + models in prototype/models (prototype/fetch_models.sh)
```
The reference (Python) implementation in `prototype/` stays as the quality baseline: `app/tests/node_strip.mjs` runs the same JS core in node for comparison.
