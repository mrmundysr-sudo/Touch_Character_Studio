#!/usr/bin/env python3
"""Touch Character Studio - Phase One prototype (2.5D pipeline).

photo -> matting (U2Net human seg, ONNX) -> face landmarks (MediaPipe FaceLandmarker)
      -> depth (Depth Anything V2 Small, ONNX) -> 'Touch' graphite/ink/sepia style
      -> relief mesh + 5 expression morph targets -> GLB

All inference is local/offline. Models are fetched once by fetch_models.sh.
"""
import argparse, json, os, sys, time, resource
import numpy as np, cv2
from PIL import Image
import onnxruntime as ort
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

MODELS = os.environ.get("TOUCH_MODELS", os.path.join(os.path.dirname(__file__), "models"))
T = {}  # timings


def timed(name):
    class C:
        def __enter__(s): s.t = time.time()
        def __exit__(s, *a): T[name] = round(time.time() - s.t, 2)
    return C()


# ---------------------------------------------------------------- matting
def matte(rgb):
    s = ort.InferenceSession(os.path.join(MODELS, "u2net_human_seg.onnx"), providers=["CPUExecutionProvider"])
    h, w = rgb.shape[:2]
    x = cv2.resize(rgb, (320, 320), interpolation=cv2.INTER_AREA).astype(np.float32) / 255.0
    x = (x - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
    x = x.transpose(2, 0, 1)[None].astype(np.float32)
    y = s.run(None, {s.get_inputs()[0].name: x})[0][0, 0]
    y = (y - y.min()) / (y.max() - y.min() + 1e-8)
    a = cv2.resize(y, (w, h), interpolation=cv2.INTER_CUBIC)
    return np.clip(a, 0, 1)


def matte_isnet(rgb):
    s = ort.InferenceSession(os.path.join(MODELS, "isnet-general-use.onnx"), providers=["CPUExecutionProvider"])
    h, w = rgb.shape[:2]
    x = cv2.resize(rgb, (1024, 1024), interpolation=cv2.INTER_AREA).astype(np.float32) / 255.0
    x = (x - 0.5).transpose(2, 0, 1)[None].astype(np.float32)
    y = s.run(None, {s.get_inputs()[0].name: x})[0][0, 0]
    y = (y - y.min()) / (y.max() - y.min() + 1e-8)
    return cv2.resize(y, (w, h), interpolation=cv2.INTER_CUBIC)


def matte_combined(rgb):
    """U2Net human-seg (good on clothing/hair) intersected with hole-filled ISNet (good at dropping
    background objects such as flags).  Falls back to U2Net alone if the second model is absent."""
    a = matte(rgb)
    if not os.path.isfile(os.path.join(MODELS, "isnet-general-use.onnx")):
        return a
    m = ndi.binary_fill_holes(matte_isnet(rgb) > 0.5)
    m = ndi.binary_dilation(m, iterations=max(2, int(0.004 * max(rgb.shape[:2]))))
    return np.minimum(a, m.astype(np.float32))


# ---------------------------------------------------------------- landmarks
def landmarks(rgb):
    import mediapipe as mp
    from mediapipe.tasks import python as mpt
    from mediapipe.tasks.python import vision
    opts = vision.FaceLandmarkerOptions(
        base_options=mpt.BaseOptions(model_asset_path=os.path.join(MODELS, "face_landmarker.task")),
        output_face_blendshapes=True, num_faces=1)
    det = vision.FaceLandmarker.create_from_options(opts)
    res = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
    if not res.face_landmarks:
        return None, None
    h, w = rgb.shape[:2]
    lm = np.array([[p.x * w, p.y * h, p.z * w] for p in res.face_landmarks[0]], np.float32)
    bs = {b.category_name: round(b.score, 3) for b in res.face_blendshapes[0]}
    return lm, bs


# ---------------------------------------------------------------- depth
def depth(rgb):
    s = ort.InferenceSession(os.path.join(MODELS, "depth_small_fp32.onnx"), providers=["CPUExecutionProvider"])
    h, w = rgb.shape[:2]
    x = cv2.resize(rgb, (518, 518), interpolation=cv2.INTER_CUBIC).astype(np.float32) / 255.0
    x = ((x - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]).transpose(2, 0, 1)[None].astype(np.float32)
    d = s.run(None, {s.get_inputs()[0].name: x})[0].squeeze()
    d = cv2.resize(d, (w, h), interpolation=cv2.INTER_CUBIC)
    return d  # larger = nearer (relative inverse depth)


# ---------------------------------------------------------------- Touch style
def touch_style(rgb, alpha, seed=7, gray=None):
    """Procedural graphite + ink crosshatch on sepia paper.

    NOTE: classical image processing, not a learned style model. It is a stand-in
    used to evaluate the pipeline; see docs/PHASE1_REPORT.md for the honest assessment.
    """
    rng = np.random.default_rng(seed)
    h, w = rgb.shape[:2]
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY) if gray is None else gray
    gray = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(6, 6)).apply(gray)
    g = gray.astype(np.float32) / 255.0
    sc = max(h, w) / 1024.0
    # tonal darkness (smoothed) drives hatch layers
    dark = 1.0 - cv2.GaussianBlur(g, (0, 0), 2.0 * sc)
    dark = np.clip((dark - 0.12) / 0.75, 0, 1) ** 1.1
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    warp = cv2.GaussianBlur(rng.standard_normal((h, w)).astype(np.float32), (0, 0), 6 * sc) * 40
    period = 7.0 * sc
    hatch = np.zeros((h, w), np.float32)
    for ang, thr in ((45, 0.22), (135, 0.42), (0, 0.62), (90, 0.80)):
        t = np.deg2rad(ang)
        u = (xx * np.cos(t) + yy * np.sin(t) + warp) / period
        wave = 0.5 + 0.5 * np.cos(2 * np.pi * u)  # 1 at line centre
        width = np.clip((dark - thr) / 0.25, 0, 1) * 0.85
        line = np.clip((wave - (1 - width)) / 0.15, 0, 1)
        hatch = np.maximum(hatch, line * (0.55 + 0.35 * dark))
    # soft graphite shading from colour-dodge sketch
    inv = cv2.GaussianBlur(255 - gray, (0, 0), 9 * sc)
    dodge = np.clip(gray.astype(np.float32) * 256.0 / (255.0 - inv + 1.0), 0, 255) / 255.0
    shade = (1 - dodge) * 0.55
    # ink contour from difference of gaussians
    dog = cv2.GaussianBlur(g, (0, 0), 1.2 * sc) - cv2.GaussianBlur(g, (0, 0), 3.0 * sc)
    ink = np.clip(-dog * 14, 0, 1) ** 0.8
    # pencil grain
    grain = cv2.GaussianBlur(rng.standard_normal((h, w)).astype(np.float32), (0, 0), 0.8) * 0.06
    mark = np.clip(np.maximum(hatch * 0.85, shade) + ink * 0.9 + grain * dark, 0, 1)
    paper = np.array([222, 205, 172], np.float32)
    paper = paper * (1 + cv2.GaussianBlur(rng.standard_normal((h, w)).astype(np.float32), (0, 0), 25 * sc)[..., None] * 0.04)
    graphite = np.array([46, 38, 32], np.float32)
    out = paper * (1 - mark[..., None]) + graphite * mark[..., None]
    # faint warm wash keeping a trace of real colour (desaturated)
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV).astype(np.float32)
    hsv[..., 1] *= 0.22
    wash = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2RGB).astype(np.float32)
    out = out * (0.84 + 0.16 * wash / 255.0 * 1.3)
    out = np.clip(out, 0, 255).astype(np.uint8)
    # outside subject -> flat paper
    a = alpha[..., None]
    out = (out * a + paper.mean((0, 1)) * (1 - a) if paper.ndim == 3 else out).astype(np.uint8)
    return out


def touch_style_v2(rgb, alpha, lm=None, seed=7, target=0.55):
    """Adaptive tone mapping: normalise exposure on the *face*, recover shadow detail with local contrast,
    then run the same graphite/ink/sepia renderer.  Fixes dense hatching on dark skin / underexposed photos."""
    h, w = rgb.shape[:2]
    g = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255.0
    fm = np.zeros((h, w), np.uint8)
    if lm is not None:
        cv2.fillConvexPoly(fm, cv2.convexHull(lm[:, :2].astype(np.int32)), 1)
    else:
        fm[int(.1 * h):int(.5 * h), int(.3 * w):int(.7 * w)] = 1
    fm = (fm > 0) & (alpha > 0.5)
    ref = g[fm] if fm.sum() > 200 else g[alpha > 0.5]
    mf = float(np.clip(np.median(ref), 0.06, 0.92))
    gam = float(np.clip(np.log(target) / np.log(mf), 0.4, 1.7))
    L = g ** gam
    base = cv2.GaussianBlur(L, (0, 0), 0.05 * max(h, w))
    L2 = L / np.maximum(base, 0.05) ** 0.5            # partial local-contrast equalisation (keeps modelling)
    inside = alpha > 0.5
    lo, hi = np.percentile(L2[inside], [1, 99])
    L2 = np.clip((L2 - lo) / max(hi - lo, 1e-3), 0, 1)
    m2 = float(np.clip(np.median(L2[fm]) if fm.sum() > 200 else np.median(L2[inside]), 0.05, 0.95))
    L2 = L2 ** float(np.clip(np.log(target) / np.log(m2), 0.5, 1.6))
    return touch_style(rgb, alpha, seed, gray=(L2 * 255).astype(np.uint8))


# ---------------------------------------------------------------- expressions
# MediaPipe FaceMesh indices
IDX = dict(
    brow_L_outer=[70, 63], brow_L_mid=[105, 66], brow_L_inner=[107, 55],
    brow_R_outer=[300, 293], brow_R_mid=[334, 296], brow_R_inner=[336, 285],
    eyeup_L=[159, 158, 160], eyelo_L=[145, 153, 144], eyeup_R=[386, 385, 387], eyelo_R=[374, 380, 373],
    mouth_L=[61, 76], mouth_R=[291, 306], lip_up=[0, 37, 267, 13, 82, 312],
    lip_lo=[17, 84, 314, 14, 87, 317], chin=[152, 175, 400, 377, 148, 176],
    cheek_L=[205, 187, 50], cheek_R=[425, 411, 280],
)
ANCHORS = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400,
           377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
           1, 4, 6, 168, 197, 195, 5, 98, 327, 2]


GAIN = 1.2  # expression strength; tuned by eye on one sample portrait (see docs/PHASE1_REPORT.md)


def expression_deltas(fh, mouth=True):
    """Per-group landmark deltas in units of face height `fh`.  +x right, +y DOWN (image coords)."""
    def g(**k): return k
    E = {
        "01_Confident_Neutral": g(),  # base pose; target stored as a tiny smile/brow-lift
        "02_Thinking": g(brow_R_outer=(0, -.030), brow_R_mid=(0, -.034), brow_R_inner=(0, -.020),
                         brow_L_inner=(.004, .010), brow_L_mid=(0, .006),
                         mouth_L=(-.006, .003), mouth_R=(-.020, -.012), lip_lo=(-.010, -.002), lip_up=(-.010, 0),
                         eyeup_L=(0, .004)),
        "03_Surprised": g(brow_L_outer=(0, -.045), brow_L_mid=(0, -.055), brow_L_inner=(0, -.045),
                          brow_R_outer=(0, -.045), brow_R_mid=(0, -.055), brow_R_inner=(0, -.045),
                          eyeup_L=(0, -.018), eyeup_R=(0, -.018), eyelo_L=(0, .008), eyelo_R=(0, .008),
                          lip_up=(0, -.008), lip_lo=(0, .075), chin=(0, .075),
                          mouth_L=(.004, .020), mouth_R=(-.004, .020)),
        "04_Victorious": g(mouth_L=(-.040, -.045), mouth_R=(.040, -.045), lip_up=(0, -.012), lip_lo=(0, .022),
                           chin=(0, .014), cheek_L=(-.004, -.030), cheek_R=(.004, -.030),
                           eyelo_L=(0, -.010), eyelo_R=(0, -.010), brow_L_outer=(0, -.010), brow_R_outer=(0, -.010),
                           brow_L_mid=(0, -.014), brow_R_mid=(0, -.014)),
        "05_Frustrated": g(brow_L_inner=(.014, .030), brow_R_inner=(-.014, .030),
                           brow_L_mid=(.004, .018), brow_R_mid=(-.004, .018),
                           brow_L_outer=(0, -.004), brow_R_outer=(0, -.004),
                           mouth_L=(.004, .034), mouth_R=(-.004, .034), lip_lo=(0, .010), chin=(0, .006),
                           eyeup_L=(0, .008), eyeup_R=(0, .008)),
    }
    out = {}
    for name, grp in E.items():
        pts, d = [], []
        for k, v in grp.items():
            if not mouth and k.split('_')[0] in ('mouth', 'lip', 'chin', 'cheek'):
                continue  # mouth-driven warps are not convincing yet (teeth stretch); see report
            for i in IDX[k]:
                pts.append(i); d.append((v[0] * fh * GAIN, v[1] * fh * GAIN))
        out[name] = (np.array(pts, int), np.array(d, np.float32))
    return out


def morph_displacements(verts_xy, lm, fh, mouth=True):
    """verts_xy: (N,2) pixel coords. Returns {name: (N,3) displacement in pixels}."""
    sig = 0.055 * fh
    anchors = lm[ANCHORS, :2]
    res = {}
    for name, (ids, d) in expression_deltas(fh, mouth).items():
        if len(ids) == 0:
            res[name] = np.zeros((len(verts_xy), 3), np.float32); continue
        P = lm[ids, :2]
        # include anchors as zero-displacement controls
        C = np.vstack([P, anchors]); D = np.vstack([d, np.zeros((len(anchors), 2), np.float32)])
        # sparse gaussian weights
        tree = cKDTree(C)
        disp = np.zeros((len(verts_xy), 2), np.float32); wsum = np.zeros(len(verts_xy), np.float32)
        nbrs = tree.query_ball_point(verts_xy, 3 * sig)
        for vi, nb in enumerate(nbrs):
            if not nb: continue
            dd = np.linalg.norm(C[nb] - verts_xy[vi], axis=1)
            w = np.exp(-(dd / sig) ** 2)
            ws = w.sum()
            disp[vi] = (w[:, None] * D[nb]).sum(0) / (ws + 0.15)  # +0.15: fade to rest away from controls
        res[name] = np.hstack([disp, np.zeros((len(verts_xy), 1), np.float32)])
    return res


# ---------------------------------------------------------------- mesh
def build_mesh(styled, alpha, dmap, lm=None, grid=180, relief=0.16, thickness=0.035, keep_small=0.0):
    h, w = alpha.shape
    # tighten alpha, build rounded-edge falloff
    mask = alpha > 0.5
    mask = ndi.binary_opening(mask, iterations=1)
    lab, n = ndi.label(mask)
    if n > 1:
        sizes = ndi.sum(mask, lab, range(1, n + 1))
        keep = [i + 1 for i, z_ in enumerate(sizes) if z_ >= max(sizes) * keep_small] if keep_small else [1 + int(np.argmax(sizes))]
        mask = np.isin(lab, keep)
    mask = ndi.binary_fill_holes(mask)
    dist = ndi.distance_transform_edt(mask)
    rim = np.clip(dist / (0.035 * max(h, w)), 0, 1); rim = rim * rim * (3 - 2 * rim)
    d = cv2.bilateralFilter(dmap.astype(np.float32), 9, 0.1 * (dmap.max() - dmap.min()), 9)
    d = cv2.GaussianBlur(d, (0, 0), max(h, w) / 300)
    lo, hi = np.percentile(d[mask], [2, 98])
    d = np.clip((d - lo) / (hi - lo + 1e-6), 0, 1)
    z = (d * 0.7 + 0.3) * rim  # 0..1
    # grid
    step = max(h, w) / grid
    xs = np.arange(0, w, step); ys = np.arange(0, h, step)
    gx, gy = np.meshgrid(xs, ys)
    gi = np.clip(gy.astype(int), 0, h - 1); gj = np.clip(gx.astype(int), 0, w - 1)
    inside = mask[gi, gj]
    R, C = gx.shape
    # cells with all 4 corners inside
    q = inside[:-1, :-1] & inside[1:, :-1] & inside[:-1, 1:] & inside[1:, 1:]
    used = np.zeros_like(inside)
    qi, qj = np.nonzero(q)
    for di, dj in ((0, 0), (1, 0), (0, 1), (1, 1)):
        used[qi + di, qj + dj] = True
    remap = -np.ones((R, C), int); idx = np.nonzero(used); remap[idx] = np.arange(len(idx[0]))
    px = gx[idx]; py = gy[idx]
    n = len(px)
    sc = 1.0 / h  # world units: image height = 1
    F = np.stack([px, py], 1)
    zf = z[np.clip(py.astype(int), 0, h - 1), np.clip(px.astype(int), 0, w - 1)] * relief
    front = np.stack([(px - w / 2) * sc, -(py - h / 2) * sc, zf], 1).astype(np.float32)
    uv_f = np.stack([px / w, py / h], 1).astype(np.float32)  # glTF UV origin is top-left
    tris = []
    for a_, b_ in zip(qi, qj):
        v00, v10, v01, v11 = remap[a_, b_], remap[a_ + 1, b_], remap[a_, b_ + 1], remap[a_ + 1, b_ + 1]
        tris += [[v00, v10, v01], [v01, v10, v11]]  # CCW seen from +z (y flipped => check below)
    tris = np.array(tris, np.int32)
    # winding: ensure normals face +z
    nrm = np.cross(front[tris[:, 1]] - front[tris[:, 0]], front[tris[:, 2]] - front[tris[:, 0]])
    if nrm[:, 2].mean() < 0: tris = tris[:, [0, 2, 1]]
    # back plate (flat) + side walls
    back = front.copy(); back[:, 2] = -thickness
    uv_b = uv_f.copy()
    tb = tris[:, [0, 2, 1]] + n
    # boundary edges
    from collections import Counter
    cnt = Counter()
    for t in tris:
        for e in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
            cnt[tuple(sorted(e))] += 1
    walls = []
    for t in tris:
        for e in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
            if cnt[tuple(sorted(e))] == 1:
                a, b = e
                walls += [[a, b, b + n], [a, b + n, a + n]]
    walls = np.array(walls, np.int32)
    V = np.vstack([front, back]); UV = np.vstack([uv_f, uv_b]); Tr = np.vstack([tris, tb, walls])
    md = morph_displacements(F, lm, lm[:, 1].max() - lm[:, 1].min()) if lm is not None else {}
    morphs = {}
    for name, disp in md.items():
        dd = np.vstack([disp * sc, np.zeros_like(disp)]).astype(np.float32)
        dd[:, 2] = 0
        dd[:, 1] *= -1  # image y-down -> world y-up
        morphs[name] = dd
    return V, UV, Tr, morphs, mask


def write_glb(path, V, UV, Tr, morphs, tex_png, name="TouchCharacter", alpha_mode=None):
    import pygltflib as g
    from pygltflib import GLTF2, Scene, Node, Mesh, Primitive, Attributes, Accessor, BufferView, Buffer, Material, Texture, Image as GImg, Sampler, PbrMetallicRoughness, TextureInfo
    V = V.astype(np.float32); UV = UV.astype(np.float32); Tr = Tr.astype(np.uint32)
    # normals
    N = np.zeros_like(V)
    fn = np.cross(V[Tr[:, 1]] - V[Tr[:, 0]], V[Tr[:, 2]] - V[Tr[:, 0]])
    for k in range(3): np.add.at(N, Tr[:, k], fn)
    N /= (np.linalg.norm(N, axis=1, keepdims=True) + 1e-9); N = N.astype(np.float32)
    blobs, views, accs = [], [], []
    off = [0]

    def add(data, target=None, **acc):
        b = data.tobytes()
        pad = (-len(b)) % 4
        views.append(BufferView(buffer=0, byteOffset=off[0], byteLength=len(b), target=target))
        blobs.append(b + b"\0" * pad); off[0] += len(b) + pad
        a = Accessor(bufferView=len(views) - 1, byteOffset=0, **acc)
        accs.append(a); return len(accs) - 1

    pos = add(V, 34962, componentType=5126, count=len(V), type="VEC3", min=V.min(0).tolist(), max=V.max(0).tolist())
    nor = add(N, 34962, componentType=5126, count=len(N), type="VEC3")
    uv = add(UV, 34962, componentType=5126, count=len(UV), type="VEC2")
    ind = add(Tr.reshape(-1), 34963, componentType=5125, count=Tr.size, type="SCALAR")
    targets, names = [], []
    for nm, d in morphs.items():
        d = d.astype(np.float32)
        targets.append({"POSITION": add(d, 34962, componentType=5126, count=len(d), type="VEC3",
                                        min=d.min(0).tolist(), max=d.max(0).tolist())})
        names.append(nm)
    iv = len(views)
    views.append(BufferView(buffer=0, byteOffset=off[0], byteLength=len(tex_png)))
    blobs.append(tex_png + b"\0" * ((-len(tex_png)) % 4)); off[0] += len(tex_png) + ((-len(tex_png)) % 4)
    prim = Primitive(attributes=Attributes(POSITION=pos, NORMAL=nor, TEXCOORD_0=uv), indices=ind, material=0, targets=targets)
    gl = GLTF2(
        asset=g.Asset(version="2.0", generator="Touch Character Studio prototype (Phase 1)"),
        scene=0, scenes=[Scene(nodes=[0])], nodes=[Node(mesh=0, name=name)],
        meshes=[Mesh(name=name, primitives=[prim], weights=[0.0] * len(targets), extras={"targetNames": names})],
        materials=[Material(name="TouchSketch", doubleSided=True, alphaMode=alpha_mode or "OPAQUE", extensions={"KHR_materials_unlit": {}},
                            pbrMetallicRoughness=PbrMetallicRoughness(baseColorTexture=TextureInfo(index=0),
                                                                      metallicFactor=0.0, roughnessFactor=1.0))],
        textures=[Texture(source=0, sampler=0)], images=[GImg(bufferView=iv, mimeType="image/png")],
        samplers=[Sampler(magFilter=9729, minFilter=9987, wrapS=33071, wrapT=33071)],
        bufferViews=views, accessors=accs, buffers=[Buffer(byteLength=off[0])])
    gl.extensionsUsed = ["KHR_materials_unlit"]
    gl.set_binary_blob(b"".join(blobs))
    gl.save_binary(path)


def write_glb_multi(path, parts, extras=None, alpha_mode=None, node_extras=None):
    """parts: list of (name, V, UV, Tr, png_bytes). One node+mesh+material per part (pose variants)."""
    import pygltflib as g
    from pygltflib import GLTF2, Scene, Node, Mesh, Primitive, Attributes, Accessor, BufferView, Buffer, Material, Texture, Image as GImg, Sampler, PbrMetallicRoughness, TextureInfo
    blobs, views, accs, off = [], [], [], [0]

    def add(data, target=None, **acc):
        b = data.tobytes(); pad = (-len(b)) % 4
        views.append(BufferView(buffer=0, byteOffset=off[0], byteLength=len(b), target=target))
        blobs.append(b + b"\0" * pad); off[0] += len(b) + pad
        accs.append(Accessor(bufferView=len(views) - 1, byteOffset=0, **acc)); return len(accs) - 1

    nodes, meshes, mats, texs, imgs = [], [], [], [], []
    for k, part in enumerate(parts):
        name, V, UV, Tr, png = part[:5]
        bgl = part[5] if len(part) > 5 else None  # optional (V, UV, Tr, png) background layer, drawn first
        V = V.astype(np.float32); UV = UV.astype(np.float32); Tr = Tr.astype(np.uint32)
        N = np.zeros_like(V); fn = np.cross(V[Tr[:, 1]] - V[Tr[:, 0]], V[Tr[:, 2]] - V[Tr[:, 0]])
        for c in range(3): np.add.at(N, Tr[:, c], fn)
        N = (N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-9)).astype(np.float32)
        pos = add(V, 34962, componentType=5126, count=len(V), type="VEC3", min=V.min(0).tolist(), max=V.max(0).tolist())
        nor = add(N, 34962, componentType=5126, count=len(N), type="VEC3")
        uv = add(UV, 34962, componentType=5126, count=len(UV), type="VEC2")
        ind = add(Tr.reshape(-1), 34963, componentType=5125, count=Tr.size, type="SCALAR")
        views.append(BufferView(buffer=0, byteOffset=off[0], byteLength=len(png)))
        iv = len(views) - 1; blobs.append(png + b"\0" * ((-len(png)) % 4)); off[0] += len(png) + ((-len(png)) % 4)
        imgs.append(GImg(bufferView=iv, mimeType="image/png")); texs.append(Texture(source=len(imgs) - 1, sampler=0))
        mats.append(Material(name=name, doubleSided=True, alphaMode=alpha_mode or "OPAQUE", extensions={"KHR_materials_unlit": {}}, pbrMetallicRoughness=PbrMetallicRoughness(
            baseColorTexture=TextureInfo(index=len(texs) - 1), metallicFactor=0.0, roughnessFactor=1.0)))
        prims = [Primitive(attributes=Attributes(POSITION=pos, NORMAL=nor, TEXCOORD_0=uv), indices=ind, material=len(mats) - 1)]
        if bgl is not None:
            bV, bUV, bTr, bpng = bgl
            bV = bV.astype(np.float32); bUV = bUV.astype(np.float32); bTr = bTr.astype(np.uint32)
            bN = np.zeros_like(bV); bfn = np.cross(bV[bTr[:, 1]] - bV[bTr[:, 0]], bV[bTr[:, 2]] - bV[bTr[:, 0]])
            for c in range(3): np.add.at(bN, bTr[:, c], bfn)
            bN = (bN / (np.linalg.norm(bN, axis=1, keepdims=True) + 1e-9)).astype(np.float32)
            bpos = add(bV, 34962, componentType=5126, count=len(bV), type="VEC3", min=bV.min(0).tolist(), max=bV.max(0).tolist())
            bnor = add(bN, 34962, componentType=5126, count=len(bN), type="VEC3")
            buv = add(bUV, 34962, componentType=5126, count=len(bUV), type="VEC2")
            bind = add(bTr.reshape(-1), 34963, componentType=5125, count=bTr.size, type="SCALAR")
            views.append(BufferView(buffer=0, byteOffset=off[0], byteLength=len(bpng)))
            biv = len(views) - 1; blobs.append(bpng + b"\0" * ((-len(bpng)) % 4)); off[0] += len(bpng) + ((-len(bpng)) % 4)
            imgs.append(GImg(bufferView=biv, mimeType="image/png")); texs.append(Texture(source=len(imgs) - 1, sampler=0))
            # behind-layer is alpha-TESTED (not blended): every engine draws masked geometry before blended
            # geometry and writes depth, so the front layer composites over it independent of sort order.
            mats.append(Material(name=name + "_behind", doubleSided=True, alphaMode="MASK", alphaCutoff=0.5, extensions={"KHR_materials_unlit": {}}, pbrMetallicRoughness=PbrMetallicRoughness(
                baseColorTexture=TextureInfo(index=len(texs) - 1), metallicFactor=0.0, roughnessFactor=1.0)))
            prims.insert(0, Primitive(attributes=Attributes(POSITION=bpos, NORMAL=bnor, TEXCOORD_0=buv), indices=bind, material=len(mats) - 1))
        meshes.append(Mesh(name=name, primitives=prims))
        nodes.append(Node(mesh=k, name=name, extras=(node_extras or {}).get(name)))
    gl = GLTF2(asset=g.Asset(version="2.0", generator="Touch Character Studio prototype (Phase 1)", extras=extras or {}),
               scene=0, scenes=[Scene(nodes=list(range(len(nodes))))], nodes=nodes, meshes=meshes, materials=mats,
               textures=texs, images=imgs, samplers=[Sampler(magFilter=9729, minFilter=9987, wrapS=33071, wrapT=33071)],
               bufferViews=views, accessors=accs, buffers=[Buffer(byteLength=off[0])])
    gl.extensionsUsed = ["KHR_materials_unlit"]
    gl.set_binary_blob(b"".join(blobs)); gl.save_binary(path)


def run(inp, outdir, crop_face=True, tex_max=1536):
    os.makedirs(outdir, exist_ok=True)
    rgb = np.array(Image.open(inp).convert("RGB"))
    with timed("landmarks_full"):
        lm, bs = landmarks(rgb)
    if lm is None:
        sys.exit("No face found - prototype requires a detectable face for expression morphs.")
    if crop_face:  # head-and-shoulders crop
        x0, x1 = lm[:, 0].min(), lm[:, 0].max(); y0, y1 = lm[:, 1].min(), lm[:, 1].max()
        fw, fh_ = x1 - x0, y1 - y0
        cx = (x0 + x1) / 2
        L = int(max(cx - 1.35 * fw, 0)); Rr = int(min(cx + 1.35 * fw, rgb.shape[1]))
        Tp = int(max(y0 - 0.9 * fh_, 0)); B = int(min(y1 + 1.2 * fh_, rgb.shape[0]))
        rgb = rgb[Tp:B, L:Rr]
        s = tex_max / max(rgb.shape[:2])
        rgb = cv2.resize(rgb, None, fx=s, fy=s, interpolation=cv2.INTER_LANCZOS4)
        with timed("landmarks_crop"):
            lm, bs = landmarks(rgb)
    Image.fromarray(rgb).save(os.path.join(outdir, "00_input_crop.png"))
    with timed("matting"): alpha = matte(rgb)
    with timed("depth"): dm = depth(rgb)
    with timed("style"): styled = touch_style(rgb, alpha)
    Image.fromarray(styled).save(os.path.join(outdir, "01_touch_style.png"))
    Image.fromarray((np.clip((dm - dm.min()) / (dm.max() - dm.min()), 0, 1) * 255).astype(np.uint8)).save(os.path.join(outdir, "02_depth.png"))
    Image.fromarray((alpha * 255).astype(np.uint8)).save(os.path.join(outdir, "03_alpha.png"))
    with timed("mesh"):
        V, UV, Tr, morphs, mask = build_mesh(styled, alpha, dm, lm)
    import io
    buf = io.BytesIO(); Image.fromarray(styled).save(buf, "PNG", optimize=True)
    with timed("glb"):
        write_glb(os.path.join(outdir, "character.glb"), V, UV, Tr, morphs, buf.getvalue())
    T["peak_rss_MB"] = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024)
    T["verts"] = int(len(V)); T["tris"] = int(len(Tr)); T["morph_targets"] = list(morphs)
    T["glb_bytes"] = os.path.getsize(os.path.join(outdir, "character.glb"))
    json.dump({"timings_s": T, "blendshapes_neutral": bs}, open(os.path.join(outdir, "report.json"), "w"), indent=1)
    print(json.dumps(T, indent=1))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("input"); ap.add_argument("-o", "--out", default="out")
    ap.add_argument("--no-crop", action="store_true")
    a = ap.parse_args(); run(a.input, a.out, crop_face=not a.no_crop)
