# Testing on physical devices

Phase Two ships a working app, but **no physical-device measurement has been made yet** (the development machine had no phone, no emulator and no KVM). This page is the protocol for collecting those numbers honestly. Everything the app records is written to a report file that you choose whether to share; nothing is transmitted automatically.

## 0. Three kinds of numbers: never mix them

| Label in report | Meaning | Use |
|---|---|---|
| `physical` | A real phone/tablet/PC, real GPU | The only numbers that count for device claims |
| `emulator` | Android emulator, iOS Simulator, VM, software GL | Functional checks only; timing/memory are not representative |
| `desktop` | A desktop browser | Baseline / regression |

The Device test screen asks which one it is and writes it into the report. The report also flags a software renderer (SwiftShader, llvmpipe) automatically and refuses to call such rendering numbers representative.

## 1. Get the app onto the device

The app is a static site in `app/` (no server logic). It must be opened from a **secure context** (HTTPS or `localhost`) for the full feature set: service worker/offline install, cross-origin isolation (threaded WASM, whole-page memory sampling) and `crypto.subtle`. Plain HTTP still works in a reduced mode (single-threaded, slower, no offline install) and is shown with a banner.

```bash
python3 app/serve.py --port 8000 --models prototype/models     # models optional, see §2
```

| Device | Route |
|---|---|
| Android + USB cable | `adb reverse tcp:8000 tcp:8000`, then open `http://localhost:8000` in Chrome. `localhost` is a secure context, so this is the full-feature route. |
| Android/iOS on Wi-Fi | `http://<computer-LAN-IP>:8000` works in reduced mode. For the full feature set you need HTTPS: publish `app/` on any static HTTPS host (for example GitHub Pages from `main`, which the repository owner would have to enable), or use a tunnel you trust. Only the static app files are served; photos and characters never leave the device. |
| iOS | HTTPS route above (no `adb reverse` equivalent). Safari 16.4+ is expected; see §6 for known risks. "Add to Home Screen" gives the standalone PWA. |
| Windows / Linux desktop | `http://localhost:8000` in Chrome, Edge or Firefox. |

## 2. Install the on-device models (one time)

*Create → On-device models → Download.* Files are fetched once, verified against a SHA-256 fingerprint, and stored in the browser. Sources, in order: `./models/` on the server you opened (so a phone can fetch them from your computer over Wi-Fi instead of the internet) and Hugging Face mirrors. Or use *Import model files* with the files from `prototype/fetch_models.sh`. Sizes: depth 99 MB (strip needs only this), plus 176 MB + 179 MB + 4 MB for the photo path.

## 3. Run the standard test

1. Charge above 50 %, disable battery saver, close other apps, let the device cool if it is warm. Note ambient conditions in the Notes box.
2. *Device test* → choose **physical device**, type the model name → **Run standard test**.
3. Keep the screen on and the tab in the foreground. (If you switch away, the report records `hidden_during_run`.)
4. It creates the bundled sample strip, previews it, runs a 12-second render sweep (recommended-range orbit, expression switching, advanced ±80° orbit) and hands the GLB to the browser.
5. Repeat 3 times with a few minutes' rest between runs (the first is a cold start, later runs show thermal throttling). Optionally repeat with *Single photo* (after installing the photo models) by creating from a portrait, then *Render test (current character)*.
6. **Download report (JSON)** or **Share report**.

## 4. What is measured, and by whom

| Metric | Recorded by the app | Authoritative source |
|---|---|---|
| Processing time | `wall_s` and per-stage times (depth, upscale, mesh, encode per expression) in `runs[].worker` | the same (wall-clock) |
| Preview load | `viewer_load_s` (parse + texture upload) | the same |
| File size | `glb_bytes` | the same |
| Peak memory | `page_memory.peak_mb` where the browser supports `measureUserAgentSpecificMemory` (Chromium, isolated page); otherwise only JS heap, which **excludes WASM memory** | **OS tools**: `app/tools/android_measure.sh` (PSS of all browser processes), Xcode Instruments on iOS |
| Rendering | frames, fps average, median / p95 / p99 frame time, "janky %" (frames > max(25 ms, 1.5× median)) for 3 phases; draw calls, triangles, textures | for GPU time, Chrome `chrome://inspect` / Perfetto, Xcode GPU frame capture |
| Stability | `stability.errors`, `hidden_during_run`, and `previous_run_incomplete` (the next launch notices a run that never finished: a likely OS kill for memory) | OS crash logs (`adb logcat -b crash`, Xcode device logs) |

Memory on Android, from a computer while the test runs:

```bash
app/tools/android_measure.sh com.android.chrome 600 pixel7_run1.csv
```

It writes timestamped total PSS across all browser processes, battery temperature and thermal status, and prints the peak. (It has not yet been run on a real device by the author; if a column looks wrong on yours, please report it.)

iOS: connect to a Mac, Safari → Develop → *device* → the page, and use the Timelines/Memory tools; or Xcode → Instruments (Allocations, Core Animation FPS) attached to Safari/WebContent.

## 5. Reading and sharing results

Put each report in `docs/device_results/<date>-<device>.json` (and the optional CSV next to it) and commit it to `main`. Summarise in `docs/PHASE2_REPORT.md` (table: device, OS/browser, kind, wall time, peak MB, median/p95 frame time, issues). Do not edit numbers by hand.

Provisional acceptance targets (proposals, **not yet validated** against any device): creation completes without a crash on a device with ≥ 4 GB RAM; median frame time ≤ 33 ms in the recommended-range orbit; no error entries in `stability`. Where a target fails, record the failure; do not lower quality to hide it. Quality gates come before speed gates.

## 6. Known risks to check first on real devices

* **Memory limits.** WASM memory for the depth model + 5 poses of 1079×1800 textures and meshes is several hundred MB (about 0.4–0.7 GB RSS was seen on desktop). The photo path loads three models and measured about 1.3 GB RSS on desktop (Phase 1B), which may be too much for low-RAM phones; the app releases each model after use and ends the worker after every run, but this is unverified on devices.
* **iOS Safari.** Tab memory limits are lower and not documented; WASM threads need cross-origin isolation (HTTPS + COOP/COEP headers or the service worker); dynamic `import()` inside a classic worker and `OffscreenCanvas` need Safari 16.4+. All untested.
* **Texture memory.** All 10 textures are uploaded at load (about 104 MB GPU for a strip) to avoid hitches when switching; this may need to become lazy on low-end GPUs. Measure first.
* **Thermal throttling.** The first run may be faster than the third. The report keeps every run.
* **Large GLB export.** 30–35 MB: check that *Export* and *Share* succeed on the device (some share sheets reject large files).

## 7. Phase 2A: the end-to-end phone test (create on the phone → use in Touch Chess)

**Everything below is a checklist. None of it has been run on a physical device by the author.** Record results in `docs/device_results/` and label each as `physical`.

### 7.1 Open the app over HTTPS (one owner step first)

The repository has a GitHub Pages workflow (`.github/workflows/pages.yml`). The owner must set **Settings → Pages → Build and deployment → Source: GitHub Actions** once (this session could not call the Pages API: the environment's proxy blocks it). After the workflow succeeds the app is at

> `https://mrmundysr-sudo.github.io/Touch_Character_Studio/`

(The URL is **not yet confirmed to work**; confirm in the Actions tab that *pages* succeeded, then open it.) The first visit installs the service worker and reloads once so threaded WASM turns on; the page shows a banner if isolation failed. The depth and face models are served from the same site (`models/`), so *Download* in the app needs no third-party host. The two photo-path segmentation models are not hosted (`MODEL_LICENSING.md`).

### 7.2 Android (Chrome)

1. Open the URL, *Create → On-device models → Download* (depth ≈ 99 MB, strip path needs only this).
2. *Create* with `app/samples/sample_strip.webp` or a real strip → *Export for Touch games* → share to Files/Touch Chess, or save.
3. *Device test* → choose **physical device** → run the standard test 3×; in parallel from a computer: `app/tools/android_measure.sh com.android.chrome 600 run.csv` (needs adb + USB debugging).
4. Touch Chess → Characters → Import package… → pick the `.touchcharacter`. Check: appears in list, *Play as this character*, all five expressions show in a game.

### 7.3 iOS (Safari 16.4+)

HTTPS URL only. Same steps; "Share…" gives the iOS share sheet (AirDrop / Save to Files). Add to Home Screen is optional. Measure with a Mac: Safari → Develop → device. Known risk: Safari may end the tab on high memory (the report's `previous_run_incomplete` records that).

### 7.4 Careful memory mode

On devices reporting ≤ 4 GB or on iOS the app starts in *careful memory mode* (`?careful=1` forces it, `?careful=0` disables it): the 3D preview does not pre-upload every texture (less GPU memory, a small hitch the first time each expression is shown). It never lowers texture size or style. The heuristic and its effect are **unmeasured**; the report records `careful_memory_mode`.

### 7.5 Pass/fail record for the immediate goal

| Step | Result (fill in) |
|---|---|
| Character created on a physical phone without crash | |
| Export for Touch games produced a file | |
| File reached Touch Chess (share/Files) | |
| Touch Chess imported it | |
| Character visible and correct in all five expressions | |
