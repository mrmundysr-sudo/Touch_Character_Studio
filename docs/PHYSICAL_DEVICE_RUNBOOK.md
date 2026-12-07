# Physical device runbook: create on a phone → play in Touch Chess

**Nothing in this runbook has been executed on a physical device by the author.** It is the procedure for the Phase 2B milestone: *a character created on a physical phone, imported into Touch Chess, showing its expressions and 3D capabilities in actual gameplay.* Record each result as `physical` (see `DEVICE_TESTING.md` §0) in `docs/device_results/`.

## 0. Prerequisites

| Item | Android | iPhone |
|---|---|---|
| Studio web app | Chrome, open `https://mrmundysr-sudo.github.io/Touch_Character_Studio/` (live only after Pages is enabled; see `PHASE2B_REPORT.md`) | Safari 16.4+, same URL |
| Touch Chess build with 3D characters | Run the **Android** workflow (`workflow_dispatch`) on `main` at commit ≥ `54a7733`; install the debug APK from the GitHub Release (verify the SHA-256 in the release notes and that the tag matches the commit) | TestFlight is **not configured** (needs the owner's Apple credentials): until it is, the iPhone can run the Studio only, not Touch Chess |
| A strip or a portrait | `app/samples/sample_strip.webp` or a real five-expression strip (transparent background preferred) | same |

## 1. Create on the phone (Studio)

1. Open the URL; wait for the first-visit reload (cross-origin isolation). Banner "single-threaded" = isolation failed: note it.
2. *Create → On-device models → Download.* Strip path needs only depth (99 MB); photo path adds MODNet (25 MB) and the face model (4 MB). Keep the screen on.
3. Choose the strip (or photo) → create. Watch the stage text. **If it fails** the app shows what happened, stays usable and offers **Free memory and retry** (it releases the preview first). Record: wall time, whether the tab reloaded, banner text.
4. Preview: rotate within ±35°, switch the five expressions.
5. *Device test → physical → Run standard test* (3×, rest between runs) and, on Android, `app/tools/android_measure.sh com.android.chrome 600 run.csv` from a computer. Download/share the JSON report.

## 2. Move the character into Touch Chess

1. *Export for Touch games* (≈ 36 MB, 3D + 2D). If sharing a file that large fails on the device, use **2D-only (small)** (≈ 3.5 MB) and note it: 2D-only characters have no 3D model.
2. Share → Touch Chess is not a share target yet, so **save to Files/Downloads**, then in Touch Chess: *Characters → Import package…* → pick the file. (An "open with Touch Chess" handler is future work.)
3. The character is stored in the app's private storage: **delete the Studio, go offline, and confirm it still plays**.

## 3. Verify in gameplay (Touch Chess)

| Check | Pass criterion |
|---|---|
| Import | "Character imported", card shows the confident frame |
| New game against this character (pass-and-play or vs computer) | opponent appears in 3D, positioned like 2D characters |
| Expressions | thinking on engine thought, surprised/victorious/frustrated on events; each shows a different pose; no flicker |
| Adjust View | rotate ±30°: opponent turns slightly; elevation/zoom/Overhead behave as before; *record whether the turn direction looks right* (sign unverified) |
| Performance | no visible hitching; touch input on the board unaffected |
| Fallbacks | Settings → 3D characters off → 2D frames; kill the app during a 3D start (rare) → next launch shows the 3D-disabled note and plays in 2D |
| Memory | no crash over a 20-minute game with several expressions (note device model and RAM) |

## 4. Reporting

For each device: model, OS/browser (or Touch Chess build commit), RAM, result of every row above, the Studio JSON report, and the Android CSV. Anything not run is "not run". Do not summarise simulated or desktop results as device results.

## 5. Known limits to expect

* iOS Safari may end the tab on high memory; the Studio then reports `previous_run_incomplete` on relaunch.
* 3D characters add GPU memory (≈ 100 MB of textures + a 480×800 viewport); weak GPUs may stutter: switch 3D off in Settings and report it.
* The photo path gives one real expression (`AUTO_CHARACTER_RESEARCH.md`).
