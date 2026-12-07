# Touch Character Studio

**Turn yourself into a character.** Free, open-source, fully local photo → stylized 3D character, by Mundy Morning Studios.

License: Apache-2.0. Status: **Phase Two: working app for device testing.** An installable web app in [`app/`](app) creates, previews and exports characters entirely on-device. It has been tested in headless desktop Chromium only; **no physical-device measurements exist yet** (protocol: [`docs/DEVICE_TESTING.md`](docs/DEVICE_TESTING.md)). Phase 2A adds a Pages deployment workflow, a Touch package format, a Godot addon and Touch Chess integration (desktop-verified only). Reports: [Phase 1](docs/PHASE1_REPORT.md), [Phase 1B](docs/PHASE1B_REPORT.md), [Phase 2](docs/PHASE2_REPORT.md).

## Run the app (Phase Two)
```bash
python3 app/serve.py --port 8000 --models prototype/models     # open http://localhost:8000
```
Import a five-expression strip (or a single photo) → create → rotate and switch expressions → export a standard **GLB**. Everything runs in the browser/WASM on your device: no accounts, no uploads, no telemetry. On a phone, see [`docs/DEVICE_TESTING.md`](docs/DEVICE_TESTING.md). Details: [`app/README.md`](app/README.md).

* **Direct URL (NOT live yet: the deploy fails until the owner sets Settings → Pages → Source: GitHub Actions):** https://mrmundysr-sudo.github.io/Touch_Character_Studio/
* Phase 2A: [`docs/PHASE2A_REPORT.md`](docs/PHASE2A_REPORT.md) · package format [`docs/TOUCH_PACKAGE_FORMAT.md`](docs/TOUCH_PACKAGE_FORMAT.md) · Touch Chess [`docs/TOUCH_CHESS_INTEGRATION.md`](docs/TOUCH_CHESS_INTEGRATION.md) · Godot addon [`godot/`](godot) · licences [`docs/MODEL_LICENSING.md`](docs/MODEL_LICENSING.md) · direction [`docs/PRODUCT_DIRECTION.md`](docs/PRODUCT_DIRECTION.md)
* **Phase 3A** (validation + automatic-creation benchmarks, incl. negative results): [`docs/PHASE3A_REPORT.md`](docs/PHASE3A_REPORT.md) · [`docs/ARCHITECTURE_DECISIONS.md`](docs/ARCHITECTURE_DECISIONS.md) · prototypes in [`prototype/phase3`](prototype/phase3)
* Phase 2B: [`docs/PHASE2B_REPORT.md`](docs/PHASE2B_REPORT.md) · phone → Touch Chess runbook [`docs/PHYSICAL_DEVICE_RUNBOOK.md`](docs/PHYSICAL_DEVICE_RUNBOOK.md) · segmentation models [`docs/SEGMENTATION_MODELS.md`](docs/SEGMENTATION_MODELS.md) · automatic-creation research [`docs/AUTO_CHARACTER_RESEARCH.md`](docs/AUTO_CHARACTER_RESEARCH.md). Touch Chess now renders 3D characters (its `main`, `docs/CHARACTERS_3D.md`).
* Character file format, versioning and backward compatibility: [`docs/CHARACTER_FORMAT.md`](docs/CHARACTER_FORMAT.md)
* How arms/hands, rigging, attachment points, standard actions and ±60° side views will plug in later (design only, not implemented): [`docs/FUTURE_CAPABILITIES.md`](docs/FUTURE_CAPABILITIES.md)

## Python reference implementation (Phase 1/1B, quality baseline)
```bash
cd prototype
python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt
./fetch_models.sh                          # ~460 MB, one-time (depth, matting, face landmarks)
python touch_create.py my_strip.png -o character.glb     # one click: strip (preferred) or photo -> GLB
python3 -m http.server -d viewer 8000      # copy character.glb into viewer/, open http://localhost:8000
```
* **Five-expression strip** (preferred, best quality): five equal-width panels, transparent background recommended.
  See [`examples/touch_chess_strips/`](examples/touch_chess_strips) and the prompt template in [`docs/STRIP_PROMPT.md`](docs/STRIP_PROMPT.md).
  Output: one GLB with five pose nodes (`01_Confident_Neutral` … `05_Frustrated`).
* **Single photo** (supported alternative): one styled pose; eyebrow/eyelid morph targets only (mouth expressions are not convincing yet).
* The GLB uses only core glTF 2.0 plus `KHR_materials_unlit`; it is validated with the Khronos validator and renders the same in three.js and Babylon.js.
* All processing is local. Photos and characters never leave your machine.

Results, measurements and limitations: [`docs/PHASE1_REPORT.md`](docs/PHASE1_REPORT.md) and [`docs/PHASE1B_REPORT.md`](docs/PHASE1B_REPORT.md).
