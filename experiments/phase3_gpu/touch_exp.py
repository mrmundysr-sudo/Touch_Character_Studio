"""Helpers for the Phase 3 GPU experiment notebook (no model weights here; every download is listed in MODELS and audited).
Everything that does not need a GPU is testable with `python test_helpers.py`."""
import json, os, time, urllib.request, importlib.metadata as md
import numpy as np, cv2
from PIL import Image

EXPRESSIONS = ['confident', 'thinking', 'surprised', 'victorious', 'frustrated']

# Every Hugging Face repo the notebook may download. Licences are re-read from the Hub at run time (audit_licences).
MODELS = {
    'sdxl_base':   'stabilityai/stable-diffusion-xl-base-1.0',   # weights: OpenRAIL++ (commercial use allowed, use restrictions apply)
    'sdxl_vae':    'madebyollin/sdxl-vae-fp16-fix',               # MIT
    'ip_adapter':  'h94/IP-Adapter',                              # Apache-2.0 (plus-face + plus SDXL ViT-H adapters)
    'clip_vit_h':  'laion/CLIP-ViT-H-14-laion2B-s32B-b79K',       # MIT (image encoder; also used as the identity-similarity proxy)
    'controlnet':  'xinsir/controlnet-scribble-sdxl-1.0',         # Apache-2.0 (optional pose guide, arm B)
    'modnet':      'Xenova/modnet',                               # Apache-2.0 (background removal)
}
ALLOWED = {'apache-2.0', 'mit', 'bsd-3-clause', 'openrail++', 'openrail', 'creativeml-openrail-m'}
RESTRICTED_USE = {'openrail++', 'openrail', 'creativeml-openrail-m'}   # commercial use OK, but the licence carries use restrictions to pass on
PIP_PACKAGES = ['torch', 'diffusers', 'transformers', 'accelerate', 'safetensors', 'huggingface_hub', 'opencv-python-headless', 'onnxruntime', 'numpy', 'pillow']

STYLE = ("hand-drawn illustration, fine graphite pencil crosshatching and ink line art, muted sepia tones on warm cream paper, "
         "vintage engraving style character portrait, waist-up, plain cream background, detailed hands, expressive face, elegant linework")
NEGATIVE = "photograph, photorealistic, 3d render, cgi, painting, saturated colors, blue, text, watermark, logo, frame, border, extra fingers, deformed hands, blurry, low quality"
EXPR_PROMPTS = {
    'confident':  "a character with a confident knowing half-smile, looking at the viewer, fingers laced and hands clasped under the chin, elbows on a table",
    'thinking':   "a character in thought, eyes glancing upward and to the side, one finger resting against the chin, other hand tucked under the elbow",
    'surprised':  "a character astonished, eyebrows raised high, mouth open in an O, one hand lifted to the temple, small burst lines near the head",
    'victorious': "a character triumphant, eyes closed with a broad satisfied smile, head tilted back slightly, one fist raised in celebration",
    'frustrated': "a character frustrated and tired, eyes closed, brow furrowed, mouth turned down, one hand pressed against the forehead, other arm folded on the table",
}

def audit_licences(models=MODELS, timeout=30):
    rows, bad = [], []
    for k, rid in models.items():
        try:
            d = json.load(urllib.request.urlopen(f'https://huggingface.co/api/models/{rid}', timeout=timeout))
            lic = (d.get('cardData') or {}).get('license') or next((t.split(':', 1)[1] for t in d.get('tags', []) if t.startswith('license:')), None)
            gated = d.get('gated', False)
        except Exception as e:
            lic, gated = f'ERROR {e}', None
        ok = (lic or '').lower() in ALLOWED and not gated
        rows.append({'key': k, 'repo': rid, 'licence': lic, 'gated': gated, 'allowed': ok, 'use_restrictions': (lic or '').lower() in RESTRICTED_USE})
        if not ok: bad.append(rid)
    pk = []
    for p in PIP_PACKAGES:
        try:
            m = md.metadata(p); pk.append({'package': p, 'version': md.version(p), 'licence': m.get('License-Expression') or (m.get('License') or '')[:80] or [c for c in m.get_all('Classifier', []) if c.startswith('License')]})
        except Exception: pk.append({'package': p, 'version': None, 'licence': 'not installed'})
    return {'models': rows, 'packages': pk, 'blocked': bad, 'checked': time.strftime('%Y-%m-%d')}

_haar = None
def find_face(rgb):
    """Largest frontal face box (x,y,w,h) via OpenCV's bundled Haar cascade (Apache-2.0 code), or None."""
    global _haar
    if _haar is None: _haar = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
    g = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY); s = 1.0
    if max(g.shape) > 1400: s = 1400 / max(g.shape); g = cv2.resize(g, None, fx=s, fy=s)
    f = _haar.detectMultiScale(g, 1.1, 5, minSize=(max(40, g.shape[0] // 14),) * 2)
    if len(f) == 0: return None
    x, y, w, h = max(f, key=lambda r: r[2] * r[3]); return tuple(int(v / s) for v in (x, y, w, h))

def face_square(rgb, margin=1.7, size=512):
    """Square crop around the face (what the identity adapter sees). Falls back to the central square."""
    H, W = rgb.shape[:2]; b = find_face(rgb)
    if b is None: s = min(H, W); x0, y0 = (W - s) // 2, (H - s) // 2; crop = rgb[y0:y0 + s, x0:x0 + s]; found = False
    else:
        x, y, w, h = b; cx, cy, s = x + w / 2, y + h / 2, int(max(w, h) * margin); x0, y0 = int(max(0, min(W - s, cx - s / 2))), int(max(0, min(H - s, cy - s / 2))); s = min(s, W, H)
        crop = rgb[y0:y0 + s, x0:x0 + s]; found = True
    return cv2.resize(crop, (size, size), interpolation=cv2.INTER_AREA), found

def load_rgba_on(path, bg=(236, 226, 205)):
    im = Image.open(path).convert('RGBA'); b = Image.new('RGBA', im.size, bg + (255,)); b.alpha_composite(im); return np.asarray(b.convert('RGB'))

def control_from_template(path, size=(832, 1216), head_frac=0.38, blur=2.5):
    """Coarse pose/line guide from an existing Touch Chess frame for the optional pose-guided arm.
    White lines on black (scribble convention, unverified for this checkpoint). The head region is erased so the face/hair are NOT copied."""
    rgb = load_rgba_on(path); rgb = cv2.resize(rgb, size, interpolation=cv2.INTER_CUBIC)
    g = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY); e = cv2.Canny(cv2.GaussianBlur(g, (0, 0), 1.6), 40, 110)
    e = cv2.dilate(e, np.ones((3, 3), np.uint8)); e = cv2.GaussianBlur(e, (0, 0), blur); e[: int(size[1] * head_frac)] = 0
    return Image.fromarray(np.repeat(e[..., None], 3, -1))

def make_matter(onnx_path):
    import onnxruntime as ort
    sess = ort.InferenceSession(onnx_path, providers=['CPUExecutionProvider']); name = sess.get_inputs()[0].name
    def matte(rgb):
        h, w = rgb.shape[:2]; k = 512 / min(h, w); nh, nw = max(32, int(round(h * k / 32)) * 32), max(32, int(round(w * k / 32)) * 32)
        x = (cv2.resize(rgb, (nw, nh), interpolation=cv2.INTER_AREA).astype(np.float32) / 255 - 0.5) / 0.5
        a = sess.run(None, {name: x.transpose(2, 0, 1)[None]})[0][0, 0]
        return np.clip(cv2.resize(a, (w, h), interpolation=cv2.INTER_CUBIC), 0, 1)
    return matte

def fit_frames(rgbas, fw=480, fh=800):
    """One scale for all five poses (same rule as the Studio's package builder), bottom-centred. rgbas: list of HxWx4 uint8."""
    boxes = []
    for a in rgbas:
        ys, xs = np.where(a[..., 3] > 16); boxes.append((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1) if len(xs) else (0, 0, a.shape[1], a.shape[0]))
    sc = min(fw / max(b[2] - b[0] for b in boxes), fh / max(b[3] - b[1] for b in boxes)) * 0.98; out = []
    for a, b in zip(rgbas, boxes):
        c = a[b[1]:b[3], b[0]:b[2]]; nw, nh = max(1, int(round(c.shape[1] * sc))), max(1, int(round(c.shape[0] * sc)))
        r = cv2.resize(c.astype(np.float32) * np.array([1, 1, 1, 1 / 255], np.float32), (nw, nh), interpolation=cv2.INTER_AREA)   # premultiplied-ish resize
        rgb = r[..., :3] * 1.0; al = r[..., 3:4]; f = np.zeros((fh, fw, 4), np.float32); x0, y0 = (fw - nw) // 2, fh - nh
        f[y0:y0 + nh, x0:x0 + nw, :3] = rgb; f[y0:y0 + nh, x0:x0 + nw, 3:] = al * 255; out.append(np.clip(f, 0, 255).astype(np.uint8))
    return out

def strip_from_frames(frames):
    """Five equal panels side by side with transparency: feed this to the Studio's existing strip path."""
    return np.concatenate(frames, axis=1)

def contact_sheet(rows, labels=None, cell=(240, 400)):
    """rows: list of lists of RGB arrays."""
    W = max(len(r) for r in rows) * cell[0]; sheet = np.full((len(rows) * (cell[1] + 18), W, 3), 245, np.uint8)
    for i, r in enumerate(rows):
        y = i * (cell[1] + 18)
        if labels: cv2.putText(sheet, labels[i], (4, y + 13), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (30, 30, 30), 1, cv2.LINE_AA)
        for j, im in enumerate(r):
            h, w = im.shape[:2]; s = min(cell[0] / w, cell[1] / h); t = cv2.resize(im, (int(w * s), int(h * s)), interpolation=cv2.INTER_AREA)
            sheet[y + 18:y + 18 + t.shape[0], j * cell[0]:j * cell[0] + t.shape[1]] = t
    return sheet

def cos(a, b): a, b = np.asarray(a, np.float64).ravel(), np.asarray(b, np.float64).ravel(); return float(a @ b / (np.linalg.norm(a) * np.linalg.norm(b) + 1e-9))
