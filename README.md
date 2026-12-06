# Touch Character Studio

**Turn yourself into a character.** Free, open-source, fully local photo → stylized 3D character, by Mundy Morning Studios.

License: Apache-2.0. Status: **Phase One (research + prototype).** Read [`docs/PHASE1_REPORT.md`](docs/PHASE1_REPORT.md) for measured results, limitations, licensing and next steps. No application UI and no release builds exist yet.

## Try the prototype
```bash
cd prototype
python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt
./fetch_models.sh                       # ~280 MB, one-time
python touch_proto.py my_photo.jpg -o out
python3 -m http.server -d viewer 8000   # copy out/character.glb into viewer/ then open http://localhost:8000
```
Have a five-expression strip (like [`examples/touch_chess_strips/`](examples/touch_chess_strips); prompt template in [`docs/STRIP_PROMPT.md`](docs/STRIP_PROMPT.md))? Use `python touch_strip.py strip.png -o out` — this is currently the best-quality path.

Sample output: [`docs/samples/`](docs/samples). Inputs must contain one clearly visible, front-facing face. Photos never leave your machine.
