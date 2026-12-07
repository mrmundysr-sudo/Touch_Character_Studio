import json
C = []
def md(s): C.append({'cell_type': 'markdown', 'metadata': {}, 'source': s.strip('\n').splitlines(True)})
def code(s): C.append({'cell_type': 'code', 'metadata': {}, 'execution_count': None, 'outputs': [], 'source': s.strip('\n').splitlines(True)})

md("""
# Touch Character Studio: Phase 3 GPU experiment (one photo → five Touch Chess expressions)

**Question:** can an existing, commercially licensed, open pipeline turn ONE photograph into an *original* hand-drawn character with five genuinely different expressions that looks drawn for Touch Chess, with recognisable identity?

**Not a success:** a filtered photo, or a face pasted on an existing drawing. Judge the sheets that way.

**How to run:** pick a GPU runtime (Colab: *Runtime → Change runtime type → T4 GPU*; Kaggle: *Settings → Accelerator → GPU T4/P100, Internet On*), then *Run all*. About 30–60 min on a T4. Nothing is paid for; nothing is uploaded except model downloads. Your own photo is optional (cell 2).

**Pipeline (all weights/code re-audited by cell 4):** SDXL base 1.0 (OpenRAIL++) + fp16-fix VAE (MIT) + IP-Adapter *plus-face* for identity and IP-Adapter *plus* for the Touch Chess art style (Apache-2.0, with the OpenCLIP ViT-H encoder, MIT) + optional pose guide from a Touch Chess frame with the head erased (xinsir scribble ControlNet, Apache-2.0) + MODNet cut-out (Apache-2.0).
Deliberately **excluded** for licence reasons: InsightFace-based methods (InstantID/PhotoMaker-V2 face embeds), OpenPose annotators, sdxl-turbo, InfiniteYou.
**Untested:** this notebook was written without a GPU; first-run errors are possible. If a cell fails, keep going where you can and send me `results.zip` (the error is written to `report.json`).
""")
md("## 1. Setup")
code("""
import os, sys, subprocess, json, time, shutil, glob
IN_KAGGLE = os.path.exists('/kaggle/working'); WORK = '/kaggle/working' if IN_KAGGLE else ('/content' if os.path.exists('/content') else os.path.abspath('work'))
os.makedirs(WORK, exist_ok=True); os.chdir(WORK)
print(subprocess.run('nvidia-smi --query-gpu=name,memory.total --format=csv,noheader', shell=True, capture_output=True, text=True).stdout or 'NO GPU: switch the runtime to a GPU')
!pip -q install "diffusers>=0.30" "transformers>=4.44" accelerate safetensors huggingface_hub opencv-python-headless onnxruntime pillow numpy
for url, d in [('https://github.com/mrmundysr-sudo/Touch_Character_Studio', 'studio'), ('https://github.com/mrmundysr-sudo/touch_chess', 'touch_chess')]:
    if not os.path.exists(d): subprocess.run(['git', 'clone', '--depth', '1', url, d], check=True)
sys.path.insert(0, f'{WORK}/studio/experiments/phase3_gpu'); import touch_exp as T
REPORT = {'started': time.strftime('%Y-%m-%d %H:%M'), 'errors': [], 'timings': {}, 'runs': []}
""")
md("## 2. Inputs (edit if you like)\nDefault: five public-domain test portraits from the Studio repository. To use your own photo, upload it to the notebook's file area and set `USER_PHOTO` to its path (one clear, front-facing photo).")
code("""
USER_PHOTO = None                      # e.g. '/content/me.jpg'
PORTRAITS = sorted(glob.glob(f'{WORK}/studio/examples/test_portraits/p*.jpg'))
if USER_PHOTO: PORTRAITS = [USER_PHOTO] + PORTRAITS
QUICK = False                          # True = first 2 portraits only (about 15 minutes)
if QUICK: PORTRAITS = PORTRAITS[:2]
POSE_TEMPLATE = 'matthew'              # Touch Chess character whose pose frames (head erased) guide arm B
STYLE_CHAR = 'evelyn'                  # Touch Chess character whose same-expression frame is the style reference
STEPS, CFG, W, H = 30, 6.0, 832, 1216
FACE_SCALE, STYLE_SCALE, POSE_SCALE = 0.75, 0.35, 0.55
TC = f'{WORK}/touch_chess/assets/characters'
print(len(PORTRAITS), 'portraits;', 'expressions:', T.EXPRESSIONS)
""")
md("## 3. Licence audit (stops if any model is not on the commercial-safe list)")
code("""
audit = T.audit_licences(); REPORT['licence_audit'] = audit
for r in audit['models']: print(('OK   ' if r['allowed'] else 'STOP '), f"{r['repo']:50s} {r['licence']}", '(use restrictions apply)' if r['use_restrictions'] else '')
for p in audit['packages']: print('pkg ', p)
assert not audit['blocked'], f"Blocked by licence audit: {audit['blocked']}"
""")
md("## 4. Load the pipeline")
code("""
import torch, numpy as np, cv2
from PIL import Image
from diffusers import StableDiffusionXLControlNetPipeline, ControlNetModel, AutoencoderKL
from transformers import CLIPVisionModelWithProjection
M = T.MODELS; fp16 = torch.float16; t0 = time.time()
enc = CLIPVisionModelWithProjection.from_pretrained(M['ip_adapter'], subfolder='models/image_encoder', torch_dtype=fp16)
vae = AutoencoderKL.from_pretrained(M['sdxl_vae'], torch_dtype=fp16)
cn = ControlNetModel.from_pretrained(M['controlnet'], torch_dtype=fp16)
pipe = StableDiffusionXLControlNetPipeline.from_pretrained(M['sdxl_base'], controlnet=cn, vae=vae, image_encoder=enc, torch_dtype=fp16, variant='fp16', use_safetensors=True)
pipe.load_ip_adapter(M['ip_adapter'], subfolder='sdxl_models', weight_name=['ip-adapter-plus-face_sdxl_vit-h.safetensors', 'ip-adapter-plus_sdxl_vit-h.safetensors'])
pipe.enable_model_cpu_offload(); pipe.set_progress_bar_config(disable=True)
REPORT['timings']['load_s'] = round(time.time() - t0, 1); print('loaded in', REPORT['timings']['load_s'], 's')
from huggingface_hub import hf_hub_download
matte = T.make_matter(hf_hub_download(M['modnet'], 'onnx/model.onnx'))
clipv = CLIPVisionModelWithProjection.from_pretrained(M['ip_adapter'], subfolder='models/image_encoder', torch_dtype=fp16).to('cuda')
from transformers import CLIPImageProcessor
clipp = CLIPImageProcessor(size={'shortest_edge': 224}, crop_size={'height': 224, 'width': 224}, image_mean=[0.48145466, 0.4578275, 0.40821073], image_std=[0.26862954, 0.26130258, 0.27577711])
@torch.no_grad()
def embed(rgb): return clipv(**{k: v.to('cuda', fp16) for k, v in clipp(images=Image.fromarray(rgb), return_tensors='pt').items()}).image_embeds[0].float().cpu().numpy()
""")
md("## 5. Generation helpers\nArm **A** = no template (pure generation from the photo + style). Arm **B** = the same plus a coarse pose guide from a Touch Chess frame with the head region erased (so the face and hair are not copied; clothing outlines may leak, which is judged in review).")
code("""
black = Image.new('RGB', (W, H))
def gen(photo_rgb, expr, arm, seed=1234, face_scale=FACE_SCALE, style_scale=STYLE_SCALE):
    face, found = T.face_square(photo_rgb)
    style_img = Image.fromarray(T.load_rgba_on(f'{TC}/{STYLE_CHAR}/{expr}.webp'))
    ctrl = T.control_from_template(f'{TC}/{POSE_TEMPLATE}/{expr}.webp', (W, H)) if arm == 'B' else black
    pipe.set_ip_adapter_scale([face_scale, style_scale])
    t = time.time(); g = torch.Generator('cpu').manual_seed(seed)
    img = pipe(prompt=f"{T.EXPR_PROMPTS[expr]}, {T.STYLE}", negative_prompt=T.NEGATIVE, image=ctrl, ip_adapter_image=[Image.fromarray(face), style_img],
               controlnet_conditioning_scale=POSE_SCALE if arm == 'B' else 0.0, control_guidance_end=0.55, num_inference_steps=STEPS, guidance_scale=CFG, width=W, height=H, generator=g).images[0]
    dt = time.time() - t; return np.asarray(img), dt, found
def run_set(photo_path, arm, tag, **kw):
    photo = np.asarray(Image.open(photo_path).convert('RGB')); out = {}; ts = []
    for e in T.EXPRESSIONS:
        try: out[e], dt, found = gen(photo, e, arm, **kw); ts.append(dt)
        except Exception as ex:
            import traceback; REPORT['errors'].append({'where': f'{tag}/{arm}/{e}', 'error': repr(ex), 'trace': traceback.format_exc()[-1500:]}); print('ERROR', tag, arm, e, ex); return None
    REPORT['runs'].append({'portrait': tag, 'arm': arm, 'sec_per_image': round(float(np.mean(ts)), 1), 'peak_vram_gb': round(torch.cuda.max_memory_allocated() / 1e9, 2), **kw}); return out
""")
md("## 6. Main run: every portrait, both arms, five expressions")
code("""
os.makedirs('out', exist_ok=True); RESULTS = {}
t_all = time.time()
for p in PORTRAITS:
    tag = os.path.splitext(os.path.basename(p))[0]
    for arm in ('A', 'B'):
        r = run_set(p, arm, tag)
        if r is None: continue
        RESULTS[(tag, arm)] = r
        for e, im in r.items(): Image.fromarray(im).save(f'out/{tag}_{arm}_{e}.png')
        print(tag, arm, 'done', round(time.time() - t_all), 's elapsed')
REPORT['timings']['main_run_s'] = round(time.time() - t_all, 1)
""")
md("## 7. Cut-outs, frames and a strip the Studio can import\nFor each result: MODNet background removal, one common scale for the five poses, 480×800 frames. `*_strip.png` is five equal panels with transparency: open it in the existing Studio's strip path to get a `.touchcharacter` with the 3D model.")
code("""
for (tag, arm), r in RESULTS.items():
    rgbas = []
    for e in T.EXPRESSIONS:
        a = (matte(r[e]) * 255).astype(np.uint8); rgbas.append(np.dstack([r[e], a]))
    frames = T.fit_frames(rgbas)
    for e, f in zip(T.EXPRESSIONS, frames): Image.fromarray(f).save(f'out/{tag}_{arm}_frame_{e}.png')
    Image.fromarray(T.strip_from_frames(frames)).save(f'out/{tag}_{arm}_strip.png')
print('frames written')
""")
md("## 8. Contact sheets: photo | Touch Chess reference | arm A | arm B")
code("""
sheets = []
for p in PORTRAITS:
    tag = os.path.splitext(os.path.basename(p))[0]; photo = np.asarray(Image.open(p).convert('RGB'))
    ref = [T.load_rgba_on(f'{TC}/{STYLE_CHAR}/{e}.webp') for e in T.EXPRESSIONS]
    rows = [[T.face_square(photo)[0]] + ref]
    for arm in ('A', 'B'):
        if (tag, arm) in RESULTS: rows.append([T.face_square(photo)[0]] + [RESULTS[(tag, arm)][e] for e in T.EXPRESSIONS])
    s = T.contact_sheet(rows, [f'{tag}: photo + Touch Chess reference ({STYLE_CHAR})'] + [f'{tag}: arm {a}' for a in 'AB' if (tag, a) in RESULTS]); Image.fromarray(s).save(f'out/sheet_{tag}.jpg', quality=90); sheets.append(f'out/sheet_{tag}.jpg')
from IPython.display import display
for s in sheets: display(Image.open(s))
""")
md("## 9. Rough identity and distinctness numbers\nCLIP image-embedding cosine similarity is only a **crude proxy** (it is not a face-recognition model; I excluded those for licence reasons). `identity_to_photo` = face crop of result vs your photo (face found by a simple detector, NaN if none); `expression_spread` = mean similarity between the five poses of one set (lower = more distinct). Trust the sheets over these numbers.")
code("""
metrics = []
for (tag, arm), r in RESULTS.items():
    photo = np.asarray(Image.open(next(p for p in PORTRAITS if os.path.splitext(os.path.basename(p))[0] == tag)).convert('RGB')); ep = embed(T.face_square(photo)[0]); ids = []
    for e in T.EXPRESSIONS:
        fc, found = T.face_square(r[e]); ids.append(T.cos(ep, embed(fc)) if found else float('nan'))
    E = [embed(r[e]) for e in T.EXPRESSIONS]; sp = [T.cos(E[i], E[j]) for i in range(5) for j in range(i + 1, 5)]
    metrics.append({'portrait': tag, 'arm': arm, 'identity_to_photo': [round(x, 3) for x in ids], 'expression_spread': round(float(np.mean(sp)), 3)})
REPORT['metrics'] = metrics
for m in metrics: print(m)
""")
md("## 10. Small sweep: how strongly should identity and style be applied? (first portrait, 'surprised' and 'confident')")
code("""
sweep = []; p0 = PORTRAITS[0]; ph = np.asarray(Image.open(p0).convert('RGB')); tiles = []
for fs in (0.5, 0.75, 1.0):
    row = []
    for ss in (0.0, 0.35, 0.6):
        try: im, dt, _ = gen(ph, 'surprised', 'A', face_scale=fs, style_scale=ss); row.append(im); sweep.append({'face_scale': fs, 'style_scale': ss, 'sec': round(dt, 1)})
        except Exception as ex: REPORT['errors'].append({'where': f'sweep {fs},{ss}', 'error': repr(ex)})
    if row: tiles.append(row)
if tiles: Image.fromarray(T.contact_sheet(tiles, [f'face_scale {x}   (columns: style 0.0 / 0.35 / 0.6)' for x in (0.5, 0.75, 1.0)])).save('out/sweep.jpg', quality=90); display(Image.open('out/sweep.jpg'))
REPORT['sweep'] = sweep
""")
md("## 11. CPU probe (optional; informational)\nTells us whether a CPU-only run is even possible on this machine. Free runtimes usually have too little RAM for SDXL on CPU; that is a valid result.")
code("""
import psutil
ram = psutil.virtual_memory().total / 1e9; REPORT['cpu_probe'] = {'ram_gb': round(ram, 1), 'cpu_count': os.cpu_count(), 'note': 'SDXL fp16 weights alone are about 7 GB; fp32/bf16 CPU inference needs roughly 16-24 GB RAM plus minutes per step'}
print(REPORT['cpu_probe'])
""")
md("## 12. Package the results\nDownload `results.zip` (Colab: starts automatically; Kaggle: *Output* tab → `results.zip`) and send it to me, or upload the contents. It holds contact sheets, frames, strips, `report.json`.")
code("""
REPORT['finished'] = time.strftime('%Y-%m-%d %H:%M'); REPORT['gpu'] = torch.cuda.get_device_name(0) if torch.cuda.is_available() else None
json.dump(REPORT, open('out/report.json', 'w'), indent=1, default=str)
shutil.make_archive(f'{WORK}/results', 'zip', 'out'); print('wrote', f'{WORK}/results.zip', round(os.path.getsize(f'{WORK}/results.zip') / 1e6, 1), 'MB; errors:', len(REPORT['errors']))
try:
    from google.colab import files; files.download(f'{WORK}/results.zip')
except Exception: pass
""")
nb = {'cells': C, 'metadata': {'kernelspec': {'display_name': 'Python 3', 'language': 'python', 'name': 'python3'}, 'accelerator': 'GPU', 'colab': {'gpuType': 'T4'}}, 'nbformat': 4, 'nbformat_minor': 5}
json.dump(nb, open('touch_character_gpu_experiment.ipynb', 'w'), indent=1)
