#!/usr/bin/env python3
"""One-click: five-expression strip (preferred) or single photo -> character.glb.

    python touch_create.py strip.png                 # writes strip.glb next to the input
    python touch_create.py photo.jpg -o me.glb --json report.json
"""
import argparse, json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("TOUCH_MODELS", os.path.join(os.path.dirname(os.path.abspath(__file__)), "models"))
from touch_pipeline import create, InputError


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("input"); ap.add_argument("-o", "--out"); ap.add_argument("--kind", choices=["auto", "strip", "photo"], default="auto")
    ap.add_argument("--json", help="write the processing report here"); ap.add_argument("-q", "--quiet", action="store_true")
    a = ap.parse_args()
    out = a.out or os.path.splitext(a.input)[0] + ".glb"
    def prog(f, msg):
        if not a.quiet: print(f"[{int(f * 100):3d}%] {msg}", file=sys.stderr, flush=True)
    for m in ("u2net_human_seg.onnx", "depth_small_fp32.onnx", "face_landmarker.task"):
        if not os.path.isfile(os.path.join(os.environ["TOUCH_MODELS"], m)):
            sys.exit(f"Model file missing: {m}. Run prototype/fetch_models.sh first.")
    try:
        rep = create(a.input, out, kind=a.kind, progress=prog)
    except InputError as e:
        sys.exit(f"Error: {e}")
    print(f"Wrote {out}  ({rep['glb_bytes'] / 1e6:.1f} MB, {rep['total_s']} s, peak {rep['peak_rss_MB']} MB RAM)")
    if a.json: json.dump(rep, open(a.json, "w"), indent=1, default=str)

if __name__ == "__main__":
    main()
    sys.stdout.flush(); sys.stderr.flush()
    os._exit(0)  # skip MediaPipe's noisy interpreter-shutdown finalizer
