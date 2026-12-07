# Phase 3B: existing-technology survey (Decision B) and template hybrid (Decision C)

Date 2026-12-07. Nothing here spent money, used an account, or trained a model.

## 1. Decision A status
Experimental one-photo mode is implemented and verified on desktop (see `PHASE3A_REPORT.md` addendum): commit `2f445a8`.

## 2. Decision C: template hybrid prototype (`prototype/phase3/hybrid.py`)
Method: MediaPipe landmarks on the Touch Chess template and on the user's photo; the photo is pencil-stylized (npr2), similarity-warped by eyes/nose/mouth anchors onto the template face oval, LAB tone-matched, feather-blended.
Images: `docs/phase3/hybrid_matthew.jpg`, `hybrid_evelyn.jpg` (photo | template | result); all four templates: `touchchess_templates.jpg`.

Findings (visual, one portrait, two templates; not a statistical test):
* The pipeline is cheap (a second on desktop, no model) and keeps the template body, hands, clothing, perspective and lighting exactly.
* It does **not** meet "cohesive illustration". The face reads as pasted: the template's head shape, hair, glasses and jaw stay, the grafted face carries the photo's smile into poses whose expression should differ (the template's expression is overwritten), stroke scale and line weight do not match the artist's, and the mask edge shows. Identity is only partly carried (eyes/mouth), and a different head shape or hair makes it worse.
* Poses where a hand covers the face (surprised, thinking, frustrated) need occlusion handling; unsolved here.
* Template identity (age, gender, hair, clothing) is baked in, so a "your character" would wear someone else's outfit and hair.
* Verdict: **not adequate as the main route.** It could still serve as a body/pose source for a generative step (below). It is kept as a prototype, not shipped.

## 3. Decision B: existing pretrained technology
Licences below are the Hugging Face model-card metadata read on 2026-12-07 (code licences and training-data terms were **not** independently verified; "dependency" notes are from memory and must be checked before any use).

| Need | Candidate | Weights licence (HF card) | Notes |
|---|---|---|---|
| Identity-preserving generation | InstantID | apache-2.0 | Needs InsightFace face-embedding models, whose weights I recall as non-commercial: **unverified, likely blocking** |
| | PhotoMaker / PhotoMaker-V2 | apache-2.0 | SDXL-based; large (multi-GB); GPU class speed; SDXL base is OpenRAIL++ (usage restrictions, commercial allowed) |
| | IP-Adapter (h94) | apache-2.0 | image-prompt identity/style; face variants (FaceID) have no licence in card; InfiniteYou is cc-by-nc (excluded) |
| Pose / structure conditioning | ControlNet 1.1 | openrail | OK commercially with use restrictions; T2I-Adapter openpose apache-2.0 (smaller than ControlNet) |
| Fast few-step generation | sd-turbo | card has no licence field (I recall a non-commercial community licence): **excluded until verified**; SDXL-Lightning openrail++; LCM-LoRA openrail++; Hyper-SD no field | one-step/few-step makes CPU/mobile less impossible but still SD-sized |
| Efficient base models | segmind SSD-1B (apache-2.0), Sana 600M (apache-2.0), bk-sdm-tiny (openrail-m), small-SD (openrail) | as listed | smaller U-Nets; quality for faces untested here |
| Strong open base | FLUX.1-schnell | apache-2.0 | 12B: GPU only; not for phones |
| Instruction image editing | InstructPix2Pix | mit | SD1.5-sized; style-edit rather than identity-safe |
| Tiny VAE for speed | TAESD | mit | useful in any SD pipeline |
| Face reenactment | LivePortrait | HF metadata not retrievable here | code MIT per my recollection, depends on InsightFace in the original release: **unverified** |
| Segmentation / depth / landmarks | MODNet, Depth Anything V2 Small, MediaPipe | apache-2.0 | already adopted (`MODEL_LICENSING.md`) |

Key conclusions:
1. The only candidates with fully permissive cards that combine identity and style (PhotoMaker-V2, IP-Adapter) are SDXL/SD-class: realistically **desktop GPU or server-class**, not in-browser/phone. My CPU measurement of SD1.5 img2img (83–108 s, 6 GB, identity lost) shows that "same family on CPU" is not viable; a GPU run is the way to learn what quality exists.
2. The common identity route (InstantID) hinges on a non-commercial face-recognition dependency; do not adopt it unless that is cleared or replaced by a permissive face encoder (an open research item).
3. Face reenactment and landmark warping cannot create expressions that the photo lacks without a generator (Phase 3A negative result).
4. Therefore the realistic product shape remains: strip path (works now) + one-photo experimental mode (works now, one drawing) + a **later, optional, large-download generative stage** whose feasibility is decided by the experiment below.

## 4. Free compute for research (plan only; **nothing used**)
Options that need the owner's account and acceptance of terms (availability and quotas change; check current terms): Google Colab free tier GPU, Kaggle notebooks GPU (weekly quota), Hugging Face Spaces ZeroGPU (a subscription for creating Spaces; I recall a free tier for using them). I have not used any. Colab/Kaggle terms may restrict some workloads; the owner should read them first.

## 5. Bounded GPU experiment (needs owner approval before any step)
Goal: decide if an existing permissive pipeline can turn one portrait into five Touch Chess expressions with recognizable identity.
* Pipeline A: SDXL-class base (OpenRAIL++) + PhotoMaker-V2 + a pencil/ink style LoRA-free prompt + T2I-Adapter/ControlNet pose from the Touch Chess templates (pose and hands come from existing art).
* Pipeline B: SSD-1B/Sana-class smaller base + IP-Adapter, same conditioning.
* Inputs: the 5 test portraits, 5 expressions each (25 images per pipeline). Metrics: face-embedding similarity (with a permissively licensed embedder), blind visual review, seconds/image and peak VRAM, licence check of every file actually downloaded.
* Budget: **$0 on the free tiers above; stop and ask before any paid GPU.** No custom training unless this shows existing tech inadequate.
* Deliverable: side-by-side sheets + a go/no-go in `AUTO_CHARACTER_RESEARCH.md`.

## 6. Decisions for the owner
1. Approve using your own free Colab/Kaggle account for Section 5 (you would run my notebook; I cannot use your account).
2. Confirm "large optional model download / separate desktop helper" is acceptable if the experiment succeeds, since the result will not run in the browser.
