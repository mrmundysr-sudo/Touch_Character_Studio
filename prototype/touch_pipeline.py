"""Touch Character Studio - pipeline (strip or photo -> standards-compliant GLB).

    from touch_pipeline import create
    report = create("strip.png", "character.glb")        # auto-detects strip vs photo

Everything runs locally/offline.  See docs/PHASE1B_REPORT.md for the design and measurements.
"""
import io, json, os, resource, sys, time
import numpy as np, cv2
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import touch_proto as tp
import touch_relief as tr

Image.MAX_IMAGE_PIXELS = 80_000_000          # decompression-bomb guard
MAX_FILE_BYTES = 120 * 1024 * 1024
EXPRESSIONS = ["01_Confident_Neutral", "02_Thinking", "03_Surprised", "04_Victorious", "05_Frustrated"]
RECOMMENDED_VIEW_LIMIT_DEG = 35            # see report: measured, conservative


class InputError(ValueError):
    pass


def _rss_mb():
    return round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024)


def load_image(path):
    if not os.path.isfile(path):
        raise InputError(f"File not found: {path}")
    if os.path.getsize(path) > MAX_FILE_BYTES:
        raise InputError("Image file is larger than 120 MB.")
    try:
        im = Image.open(path)                 # header only
        if im.width * im.height > Image.MAX_IMAGE_PIXELS:   # PIL only warns below 2x the limit: make it a hard error
            raise InputError(f"Image is too large ({im.width}x{im.height}); the limit is {Image.MAX_IMAGE_PIXELS // 1_000_000} megapixels.")
        im.load()
    except InputError:
        raise
    except Exception as e:                    # malformed / truncated
        raise InputError(f"Cannot read image: {e}")
    if min(im.size) < 128:
        raise InputError(f"Image too small ({im.size[0]}x{im.size[1]}); need at least 128 px on each side.")
    return im.convert("RGBA")


def detect_kind(im):
    r = im.width / im.height
    return "strip" if r >= 2.2 else "photo"


def split_strip(im, n=5):
    w = im.width // n
    return [np.array(im.crop((i * w, 0, (i + 1) * w, im.height))) for i in range(n)]


def png_bytes(rgba):
    b = io.BytesIO(); Image.fromarray(rgba).save(b, "PNG", optimize=False, compress_level=6); return b.getvalue()


def _tile_alpha(tile):
    a = tile[..., 3].astype(np.float32) / 255.0
    if (a > 0.5).mean() > 0.97:               # opaque strip: matte it
        m = tp.matte(tile[..., :3])
        tile = tile.copy(); tile[..., 3] = (m * 255).astype(np.uint8)
    return tile


# ---------------------------------------------------------------------------------------------
def create_strip(im, out_glb, texture_height=1800, cell_px=3.0, relief=0.115, progress=None):
    T = {}
    P = progress or (lambda *a: None)
    tiles = split_strip(im)
    h, w = tiles[0].shape[:2]
    s = float(np.clip(texture_height / h, 1.0, 4.0))
    parts, per = [], []
    prepared = []
    for k, (name, tile) in enumerate(zip(EXPRESSIONS, tiles)):
        t0 = time.time(); P(k / 10, f"Expression {k + 1}/5: depth")
        tile = _tile_alpha(tile)
        if (tile[..., 3] > 127).sum() < 500:
            raise InputError(f"Panel {k + 1} looks empty. Is this a 5-panel strip with equal-width panels?")
        z, a = tr.estimate_z(tile)
        prepared.append([name, tile, z, a, time.time() - t0])
    zs, torso_ref = tr.harmonize_depth([p[2] for p in prepared], [p[3] for p in prepared])
    for k, (name, tile, _z, a, dt) in enumerate(prepared):
        z = zs[k]; t1 = time.time(); P(0.5 + k / 10, f"Expression {k + 1}/5: 3D")
        up = tr.upscale_rgba(tile, s); t2 = time.time()
        L = tr.build_layers(up, z, a, cell_px=cell_px, relief=relief); t3 = time.time()
        bg = None
        if L["bg"] is not None:
            bg = (L["bg"][0], L["bg"][1], L["bg"][2], png_bytes(L["bg"][3]))
        V, UV, Tri = L["fg"]
        parts.append((name, V, UV, Tri, png_bytes(up), bg)); t4 = time.time()
        per.append(dict(expression=name, depth_s=round(dt, 2), upscale_s=round(t2 - t1, 2), mesh_s=round(t3 - t2, 2),
                        encode_s=round(t4 - t3, 2), **{k_: v for k_, v in L["info"].items()}))
    P(0.95, "Writing GLB")
    extras = {"touch": {"kind": "expression_poses", "expressions": EXPRESSIONS,
                        "coordinate_frame": "all poses share one frame: 1.0 unit = panel height, +Z toward viewer",
                        "layers": "each pose = [optional 'behind' primitive (draw first), front primitive]; alphaMode BLEND",
                        "recommended_view_limit_deg": RECOMMENDED_VIEW_LIMIT_DEG,
                        "transition_hint": {"style": "hold_swap_with_squash", "ms": 180, "note": "no crossfade (avoids ghosting)"},
                        "camera_hint": {"near": 0.5, "far": 12, "note": "use a tight near/far range: layers are ~0.004 apart"}}}
    t = time.time()
    tp.write_glb_multi(out_glb, parts, extras=extras, alpha_mode="BLEND")
    T["glb_write_s"] = round(time.time() - t, 2)
    return dict(kind="strip", torso_depth_ref=round(torso_ref, 3), panels=per, tile_px=[w, h], texture_scale=round(s, 2), **T)


def create_photo(im, out_glb, progress=None):
    """Single photo -> one styled pose with (limited) expression morph targets.  Supported alternative path."""
    import pygltflib  # noqa
    P = progress or (lambda *a: None)
    T = {}
    rgb = np.array(im.convert("RGB"))
    t = time.time(); P(0.05, "Finding face")
    lm, bs = tp.landmarks(rgb)
    if lm is None:
        raise InputError("No face found. The photo path needs one clear, front-facing face.")
    T["landmarks_s"] = round(time.time() - t, 2)
    x0, x1 = lm[:, 0].min(), lm[:, 0].max(); y0, y1 = lm[:, 1].min(), lm[:, 1].max()
    fw, fh = x1 - x0, y1 - y0; cx = (x0 + x1) / 2
    L_, R_ = int(max(cx - 1.35 * fw, 0)), int(min(cx + 1.35 * fw, rgb.shape[1]))
    T_, B_ = int(max(y0 - 0.9 * fh, 0)), int(min(y1 + 1.2 * fh, rgb.shape[0]))
    crop = rgb[T_:B_, L_:R_]
    sc = 1536 / max(crop.shape[:2]); crop = cv2.resize(crop, None, fx=sc, fy=sc, interpolation=cv2.INTER_LANCZOS4)
    lm, bs = tp.landmarks(crop)
    if lm is None:
        raise InputError("Face lost after cropping; try a photo with more margin around the head.")
    t = time.time(); P(0.25, "Cutting out subject"); alpha = tp.matte_combined(crop); alpha = refine_matte(crop, alpha); T["matting_s"] = round(time.time() - t, 2)
    t = time.time(); P(0.45, "Drawing in Touch style")
    styled = touch_style(crop, alpha, lm); T["style_s"] = round(time.time() - t, 2)
    rgba = np.dstack([styled, (alpha * 255).astype(np.uint8)])
    t = time.time(); P(0.65, "Depth")
    z, a = tr.estimate_z(rgba); T["depth_s"] = round(time.time() - t, 2)
    t = time.time(); P(0.8, "Building 3D")
    h, w = a.shape; cell = h / 230.0
    Lr = tr.build_layers(rgba, z, a, cell_px=cell, relief=0.115)
    V, UV, Tri = Lr["fg"]
    pix = np.stack([UV[:, 0] * (w - 1), UV[:, 1] * (h - 1)], 1)
    md = tp.morph_displacements(pix, lm, lm[:, 1].max() - lm[:, 1].min(), mouth=False)  # brows/eyelids only
    sc_ = 1.0 / h
    morphs = {}
    for nm, d in md.items():
        dd = (d * sc_).astype(np.float32); dd[:, 1] *= -1; dd[:, 2] = 0; morphs[nm] = dd
    T["mesh_s"] = round(time.time() - t, 2)
    tp.write_glb(out_glb, V, UV, Tri, morphs, png_bytes(rgba), alpha_mode="BLEND")
    return dict(kind="photo", **T, blendshape_scores=bs, **Lr["info"])


def refine_matte(rgb, alpha):
    """Largest component, fill holes, light feather: removes background remnants (flags, scarves cut-outs)."""
    from scipy import ndimage as ndi
    m = alpha > 0.5
    lab, n = ndi.label(m)
    if n > 1:
        sizes = ndi.sum(m, lab, range(1, n + 1)); m = lab == (1 + int(np.argmax(sizes)))
    m = ndi.binary_fill_holes(ndi.binary_opening(m, iterations=1))
    a = cv2.GaussianBlur(m.astype(np.float32), (0, 0), 1.2)
    return np.clip(a, 0, 1)


def touch_style(rgb, alpha, lm=None):
    """Adaptive Touch style (tone-mapped per image).  Returns RGB uint8 on transparent-friendly paper tone."""
    return tp.touch_style_v2(rgb, alpha, lm)


# ---------------------------------------------------------------------------------------------
def create(path, out_glb, kind="auto", progress=None, **kw):
    t0 = time.time()
    im = load_image(path)
    k = detect_kind(im) if kind == "auto" else kind
    rep = create_strip(im, out_glb, progress=progress, **kw) if k == "strip" else create_photo(im, out_glb, progress=progress)
    rep["total_s"] = round(time.time() - t0, 2)
    rep["peak_rss_MB"] = _rss_mb()
    rep["glb_bytes"] = os.path.getsize(out_glb)
    problems = check_glb(out_glb)
    rep["self_check"] = problems or "ok"
    if progress: progress(1.0, "Done")
    return rep


def check_glb(path):
    """Cheap structural self-check (not a replacement for the Khronos validator; see tests/validate_glb.js)."""
    from pygltflib import GLTF2
    g = GLTF2().load_binary(path)
    probs = []
    if not g.meshes: probs.append("no meshes")
    for a in g.accessors:
        if a.min is not None and not np.all(np.isfinite(a.min)): probs.append("non-finite accessor min")
    for img in g.images:
        if img.bufferView is None: probs.append("external image reference (unsafe)")
    if g.buffers and any(b.uri for b in g.buffers): probs.append("external buffer reference (unsafe)")
    allowed = {"KHR_materials_unlit"}
    if g.extensionsRequired: probs.append(f"required extensions: {g.extensionsRequired}")
    if set(g.extensionsUsed or []) - allowed: probs.append(f"unexpected extensions: {g.extensionsUsed}")
    return probs
