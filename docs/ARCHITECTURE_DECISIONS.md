# Architecture decision records (Touch Character Studio)

## ADR-001 `.touchcharacter` is the interchange format (accepted, 2026-12-07)
Superset of the Touch Chess v1 package; versioned `touchchar.json`; 2D frames always present; optional GLB; reserved keys for parts/rig/attachments/actions. Details `TOUCH_PACKAGE_FORMAT.md`.

## ADR-002 One reusable game-side component, neutral to any game (accepted)
`godot/addons/touch_character/` (package validate/install, 2D textures, 3D model). Game glue stays in each game (Touch Chess: `scripts/ui/opponent_3d.gd`). **Open issue:** each game currently vendors a copy; to avoid drift a release process is needed (tagged addon release + copy script + a test that the vendored copy is byte-identical). Proposed, not done. Touch One and 7 Come 11 are not yet integrated; the integration checklist is in `GAME_INTEGRATION.md` (to write when a second game is started).

## ADR-003 Processing engine vs UI (proposed; no code change yet)
Today the creation engine is JavaScript (`app/src/core`, OpenCV.js + ONNX Runtime Web) driven by a web UI. The Phase 3A measurements show the best-quality route (diffusion with identity conditioning) does not fit a phone browser tab (6.5 GB for untuned SD 1.5). Proposal, conditional on experiment B in `PHASE3A_REPORT.md`:
* Keep the engine boundary as it is: a pure function `createCharacter(photo, style, options) → {frames[5], glb?, meta}` with progress/cancel, no DOM access.
* Cheap, deterministic stages (matte, stylizer, packaging) stay in the shared JS core and keep running in the browser.
* A heavy generative stage, if adopted, is a separate **optional native module** behind the same function signature (Android/iOS/Windows/Linux runtimes chosen after measuring), not a rewrite of the Studio. Do not fork the codebase.
* Decide native vs browser only after the GPU experiment shows the quality is worth a native app.
Trade-offs: browser-only = zero install, but limited to cheap stages; native = better quality, per-platform runtimes and release work. **No change is made until the experiment result is in.**

## ADR-004 Models: only evidence-backed commercial licences in production (accepted)
Hosted/auto-downloaded: Depth Anything V2 Small, MODNet, MediaPipe Face Landmarker (all Apache-2.0 by their upstream statements). Stable Diffusion 1.5 is OpenRAIL-M (use restrictions must be passed on); IP-Adapter Apache-2.0; ControlNet OpenRAIL. See `MODEL_LICENSING.md`, `AUTO_CHARACTER_RESEARCH.md`.
