# Touch Character Studio

**Turn yourself into a character.** Free, open-source, fully local photo → stylized 3D character, by Mundy Morning Studios.

License: Apache-2.0. Status: **Phase One (research + prototype).** Read [`docs/PHASE1_REPORT.md`](docs/PHASE1_REPORT.md) for measured results, limitations, licensing and next steps. No application UI and no release builds exist yet.

## Try the prototype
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
