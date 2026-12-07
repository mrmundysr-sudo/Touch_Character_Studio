"""Input-hardening tests (no model files needed).  Run:  python -I prototype/tests/test_inputs.py"""
import os, sys, tempfile
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import numpy as np
from PIL import Image
import touch_pipeline as pl

tmp = tempfile.mkdtemp()
def p(n): return os.path.join(tmp, n)
fails = 0
def expect_error(name, fn, needle):
    global fails
    try:
        fn(); print(f"FAIL {name}: no error raised"); fails += 1
    except pl.InputError as e:
        ok = needle.lower() in str(e).lower()
        print(("ok   " if ok else "FAIL ") + f"{name}: {e}"); fails += (not ok)
    except Exception as e:
        print(f"FAIL {name}: unexpected {type(e).__name__}: {e}"); fails += 1

expect_error("missing file", lambda: pl.load_image(p("nope.png")), "not found")
open(p("junk.png"), "wb").write(b"\x89PNG\r\n\x1a\nthis is not a real png")
expect_error("corrupt png", lambda: pl.load_image(p("junk.png")), "cannot read")
open(p("script.png"), "wb").write(b"<script>alert(1)</script>")
expect_error("script disguised as image", lambda: pl.load_image(p("script.png")), "cannot read")
Image.new("RGB", (64, 64)).save(p("tiny.png"))
expect_error("tiny image", lambda: pl.load_image(p("tiny.png")), "too small")
Image.fromarray(np.zeros((300, 2000, 4), np.uint8)).save(p("empty_strip.png"))
im = pl.load_image(p("empty_strip.png"))
assert pl.detect_kind(im) == "strip"
expect_error("empty strip panels", lambda: pl.create_strip(im, p("x.glb")), "looks empty")
# decompression-bomb guard: header claims a huge canvas
big = Image.new("L", (12000, 12000)); big.save(p("big.png"))
expect_error("oversized image (144 MP)", lambda: pl.load_image(p("big.png")), "too large")
print("RESULT:", "all passed" if not fails else f"{fails} failed"); sys.exit(1 if fails else 0)
