# Phase 2 report: on-device app for physical-device testing

**Status in one paragraph.** The app in [`app/`](../app) imports a five-expression strip (primary) or a single photo (alternative), creates the 2.5D character **on the device** (no accounts, cloud, telemetry or recurring cost), previews it with rotation and expression switching, and exports a standard GLB. It passes 20 unit checks and 34 end-to-end checks in headless desktop Chromium. **It has not been run on any physical phone or tablet, nor on an emulator, and no Safari/Firefox engine was available**; all performance and memory numbers below are desktop-browser numbers and are labelled as such. Everything needed to collect real-device numbers is in place ([`DEVICE_TESTING.md`](DEVICE_TESTING.md)).

## 1. What was built

| Requirement | Implementation | Verified how |
|---|---|---|
| Local, no accounts / cloud / telemetry | Static PWA; OpenCV.js + ONNX Runtime Web + MediaPipe, all WASM, in a worker. Model files are downloaded once from a URL list (own server first, Hugging Face mirrors), verified by SHA-256, stored in IndexedDB; the app then works offline (service worker). No network call carries user data. | e2e (install, import, bad-file rejection); offline reload of the shell tested; **offline creation after install not separately tested** |
| Strip is primary, photo is alternative | Strip is the default input mode; photo mode is a labelled alternative; "Detect" picks by aspect ratio | e2e both paths |
| Simple import → create → preview → export | One screen per step, progress + cancel, preview, *Export GLB* / *Share…* / *Save to library*; library and "Open a GLB file" | e2e |
| Interactive rotation + expression switching | three.js orbit (touch: drag/pinch); expression buttons with the Phase 1B squash transition (no crossfade) or morph tween (photo) | e2e (each pose shows exactly itself) |
| Advanced testing mode beyond ±35° | *Advanced range* toggle widens azimuth to ±80° (polar ±60°); angle badge turns red outside the recommended range | e2e (clamped at 35.0° vs 70.0° reached) |
| Universal GLB | glTF 2.0, only `KHR_materials_unlit`; own dependency-free writer | Khronos validator: 0 errors, 0 warnings on strip and photo output |
| Quality first | The JS core is a faithful port of the Python Phase 1B pipeline (§3). No quality setting was lowered for speed or size | parity measurements |
| Independent of the games | No game code or game-specific data; characters are plain GLB + `touch` metadata | by construction |
| Device measurement | In-app *Device test* + JSON report, crash marker, `android_measure.sh` | e2e (report structure, crash marker); **never run on a device** |
| Versioned metadata, future capabilities, backward compatibility | [`CHARACTER_FORMAT.md`](CHARACTER_FORMAT.md), [`FUTURE_CAPABILITIES.md`](FUTURE_CAPABILITIES.md), `readMetadata()` | unit tests on Phase 1, 1B and v2 files |

Screens: [`docs/phase2/`](phase2) (e.g. `04_preview_neutral.jpg`, `05_preview_surprised_30deg.jpg`, `06_advanced_60deg.jpg`).

## 2. Architecture decisions

* **Web app first, not native.** One code base for Android, iOS, Windows and Linux, installable as a PWA, runs the same WASM libraries. Native wrappers (Capacitor/Tauri) are possible later but were not built: nothing here depends on that choice.
* **Port, not rewrite, of the Phase 1B pipeline.** OpenCV.js gives the same filters (Lanczos, bilateral, Telea inpainting, distance transform) as the Python reference, which is what makes the parity in §3 possible.
* **No canvas for textures.** Canvases premultiply alpha, which destroys the colour bled under transparent pixels (the anti-halo measure). The app has its own PNG encoder/decoder (`core/png.js`); canvas decoding is only the fallback for WebP/JPEG/unusual PNGs (edge-alpha rounding may differ by a few levels there).
* **Memory.** Each ONNX model is loaded only when needed and released immediately in the photo path (peak = largest model, not the sum); sessions use `enableCpuMemArena/MemPattern: false`; the worker is terminated after every run so WASM memory is returned. This reduced the photo-path peak by about 10 % in addition to the sequencing; larger savings would need smaller (quantized) models, which were **not** adopted because they may cost quality.
* **Threads.** `serve.py` sends COOP/COEP headers; on static hosts (e.g. GitHub Pages) the service worker adds them after the first load (tested: isolation turned on after SW activation, offline shell reload works). Without isolation the app runs single-threaded and shows a banner.
* **Storage.** Models and the library use IndexedDB, which also works on plain-HTTP LAN test pages (Cache Storage and `crypto.subtle` do not; a JS SHA-256 fallback is included and unit-tested).
* **Versioned metadata** with reserved empty keys for parts, rig, attachments and actions, and feature negotiation (`features.required`). Old files are upgraded in memory and never rewritten.

## 3. Quality parity with the Python reference (strip 3, same input PNG)

From [`prototype/benchmarks/phase2/parity_strip3.json`](../prototype/benchmarks/phase2/parity_strip3.json) (`app/tests/parity.py`):

| Quantity | Result (5 poses) |
|---|---|
| Front texture, mean abs RGB difference on visible pixels | 0.02 / 255; alpha identical |
| Vertex count, JS vs Python | within 0.02 % (e.g. 21224 vs 21225) |
| Vertex depth difference | mean 0.0003 to 0.0006, p99 ≤ 0.0021 (units of head depth; max 0.66 at isolated vertices at depth cliffs) |
| Triangles, whole file | 291 621 (JS) vs 291 849 (Python), 0.08 % apart |

So the browser output is visually the Phase 1B output; all Phase 1B quality findings (fidelity SSIM 0.977, ±35° recommended limit, inpainted smudges beyond ≈45°) carry over. The advanced-mode screenshots (`docs/phase2/06_advanced_60deg.jpg`, `07_advanced_minus60.jpg`) show honestly what the character looks like at ±60°: clear smearing on the hidden side. That is the gap the plan in [`FUTURE_CAPABILITIES.md`](FUTURE_CAPABILITIES.md) §5 targets.

Photo path: ported with its limits (one layer, brow/eyelid morphs only). It was run on the test portraits and validated; its output was compared visually with the Python result, not numerically.

## 4. Measurements: **desktop only** (headless Chromium, software GL, 4-core Xeon 2.1 GHz, 16 GB)

Not physical-device numbers and not representative of phones. Raw data: [`prototype/benchmarks/phase2/desktop_measure.json`](../prototype/benchmarks/phase2/desktop_measure.json) (fresh browser per run; memory = OS PSS summed over all Chromium processes, sampled every 0.4 s; "idle" = browser with the app loaded, before creation).

| Run | Creation time | Peak browser memory (idle 200 MB) | GLB |
|---|---|---|---|
| Strip, sample (2000×667) run 1 | 24.5 s | 1055 MB (+856) | 29.7 MB |
| Strip run 2 (fresh browser) | 24.4 s | 1081 MB (+880) | 29.7 MB |
| Photo (1280×1706 JPEG) | 16.5 s | 1606 MB (+1406) | 4.3 MB |

* Strip per-panel (first run): depth 1.8–3.1 s, mesh 0.9–1.6 s, PNG encode ≈1.2 s. With threads, the browser strip (24 s) is comparable to the Python reference (19–25 s).
* Preview load (parse + texture upload): 0.45 s strip, 0.09 s photo.
* Render sweep in **software GL** (not a GPU): median frame 33 ms (about 27 fps) in the recommended range, 33–50 ms in the advanced range; 3 draw calls, ≈105 k triangles, 10 textures for a strip.
* The in-page memory API (`measureUserAgentSpecificMemory`) is not available in headless Chromium, so the app reports `peak_mb: null` there with an explanation rather than a guess. It is expected to work in real Chrome on an isolated page, **untested**.

**Reading these for phones.** Memory is the main risk: a strip needs roughly +0.9 GB and the photo path +1.4 GB on desktop Chromium (WASM heaps, mesh/PNG buffers and software-GL textures all count). Phones with 3–4 GB RAM may kill the tab. This is a prediction to test, not a result.

## 5. Tests

* `node app/tests/unit.mjs`: 20 checks (bit-exact PNG round trip, independent decode, SHA-256 fallback, image ops, writer structure, validator, metadata rules, three legacy fixtures).
* `node app/tests/e2e.mjs`: 34 checks, one full pass: isolation, model install and bad-model rejection, three bad inputs, strip create/preview/poses/clamp/advanced/export+validator, library save/open/delete, three legacy GLBs, photo create/export, device test and report, crash marker, cancel.
* Defects found and fixed during this phase by those tests: a transparent "hidden" overlay dimming the preview (CSS), a race when opening saved files (preview shown before loading finished), message-field name collision between worker commands and MIME type.

## 6. Known limitations and unverified items

* **No physical-device, emulator or non-Chromium results.** Safari/iOS (WASM threads, worker `import()`, `OffscreenCanvas`, memory limits) and Firefox are untested. `android_measure.sh` and `measureUserAgentSpecificMemory` have never run on a real device.
* Memory (above) and ≈30 MB GLBs may be a problem on low-end phones; mitigations to evaluate on devices, not before: lazy per-pose texture upload, quantized models, smaller behind-layer textures. None lowers quality by default.
* Model weights come from third-party mirrors on Hugging Face when not served locally (SHA-256 pinned, so tampering is detected). The GitHub and Google Storage original hosts do not send CORS headers, so browsers cannot use them. Redistribution rights for the IS-Net weights remain unconfirmed (photo path, optional model).
* The standard test saves a `standard_test.glb` to the device's downloads (it measures export).
* `renderer.info` shows one extra texture after a photo character is replaced (likely a morph-target data texture); not investigated, small.
* Opaque strips (no transparent background) need the 168 MB person cut-out model; transparent strips are strongly preferred.
* No native store builds, no installer, no auto-update, no HTTPS hosting set up (the owner decides, see `DEVICE_TESTING.md` §1). Vendored libraries add 44 MB to the repository.

## 7. Next steps

1. Run the standard test on at least one Android phone (USB route, full features) and one iPhone (HTTPS route); commit the reports under `docs/device_results/`; update §4 with real numbers.
2. Decide from those numbers whether the photo path needs smaller models or a memory-saving mode, and whether texture upload should be lazy.
3. Only then start the advanced capabilities, in the order given in `FUTURE_CAPABILITIES.md` (more depth layers and per-character view limits first).
