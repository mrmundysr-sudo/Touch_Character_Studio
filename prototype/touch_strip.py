#!/usr/bin/env python3
"""Touch Character Studio - five-expression strip input (Phase 1 prototype).

Input: a horizontal strip of 5 equal-width panels (01 Confident/Neutral, 02 Thinking, 03 Surprised,
04 Victorious, 05 Frustrated), ideally RGBA with transparent background (as the Touch Chess template).
Each panel -> depth (Depth Anything V2 Small) -> relief mesh. Output: one GLB with FIVE pose variants
(one node each, named by expression). These are separate meshes, NOT morph targets.
"""
import argparse, io, json, os, sys, time, resource
import numpy as np, cv2
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import touch_proto as tp

NAMES = ["01_Confident_Neutral", "02_Thinking", "03_Surprised", "04_Victorious", "05_Frustrated"]


def split_strip(img, n=5):
    w = img.width // n
    return [img.crop((i * w, 0, (i + 1) * w, img.height)) for i in range(n)]


def run(inp, outdir):
    os.makedirs(outdir, exist_ok=True); t0 = time.time()
    im = Image.open(inp).convert("RGBA")
    if im.width / im.height < 2.2:
        sys.exit("Input does not look like a 5-panel strip (expected width >= ~2.2x height).")
    parts, per = [], []
    for name, tile in zip(NAMES, split_strip(im)):
        t = time.time()
        a = np.array(tile); alpha = a[..., 3] / 255.0
        if (alpha > 0.5).mean() > 0.97:  # opaque strip: fall back to matting
            alpha = tp.matte(a[..., :3])
        paper = np.array([232, 220, 196], np.float32)
        rgb = (a[..., :3] * alpha[..., None] + paper * (1 - alpha[..., None])).astype(np.uint8)
        dm = tp.depth(rgb)
        V, UV, Tr, _, mask = tp.build_mesh(rgb, alpha, dm, None, grid=170, relief=0.14, keep_small=0.003)
        # texture: RGB composited on paper (edges bleed paper colour, no halo)
        buf = io.BytesIO(); Image.fromarray(rgb).save(buf, "PNG", optimize=True)
        parts.append((name, V, UV, Tr, buf.getvalue())); per.append(round(time.time() - t, 2))
        Image.fromarray(rgb).save(os.path.join(outdir, f"tile_{name}.png"))
    out = os.path.join(outdir, "character_strip.glb")
    tp.write_glb_multi(out, parts, extras={"touch": {"kind": "pose_variants", "expressions": NAMES}})
    rep = {"per_panel_s": per, "total_s": round(time.time() - t0, 2), "peak_rss_MB": round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024),
           "glb_bytes": os.path.getsize(out), "verts_per_panel": [len(p[1]) for p in parts]}
    json.dump(rep, open(os.path.join(outdir, "report_strip.json"), "w"), indent=1); print(json.dumps(rep, indent=1))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("strip"); ap.add_argument("-o", "--out", default="out_strip")
    a = ap.parse_args(); run(a.strip, a.out)
