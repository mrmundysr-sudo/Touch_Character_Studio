#!/usr/bin/env python3
"""Tiny static server for testing the app on real devices.

  python3 serve.py [--port 8000] [--models DIR]

* Sends COOP/COEP headers (cross-origin isolation => threaded WASM + memory sampling).
* --models DIR exposes your downloaded model files at /models/ so phones on your network can install them from this
  computer instead of the internet (the app tries ./models/<file> first).
* Phones: Android Chrome + USB: `adb reverse tcp:8000 tcp:8000`, then open http://localhost:8000 (a secure context).
  Other devices need HTTPS for the full feature set; plain http://<LAN-IP>:8000 still works with reduced features.
"""
import argparse, functools, http.server, os, socket

class H(http.server.SimpleHTTPRequestHandler):
    models = None
    def end_headers(self):
        self.send_header("Cross-Origin-Opener-Policy", "same-origin"); self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin"); self.send_header("Cache-Control", "no-cache"); super().end_headers()
    def translate_path(self, path):
        p = path.split("?", 1)[0]
        if self.models and p.startswith("/models/"): return os.path.join(self.models, os.path.basename(p))
        return super().translate_path(path)
    def guess_type(self, path):
        if path.endswith(".wasm"): return "application/wasm"
        if path.endswith((".mjs", ".js")): return "text/javascript"
        if path.endswith(".webmanifest"): return "application/manifest+json"
        return super().guess_type(path)
    def log_message(self, *a): pass

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--port", type=int, default=8000); ap.add_argument("--models"); ap.add_argument("--bind", default="0.0.0.0")
    a = ap.parse_args(); H.models = os.path.abspath(a.models) if a.models else None
    root = os.path.dirname(os.path.abspath(__file__)); H.directory = root
    srv = http.server.ThreadingHTTPServer((a.bind, a.port), functools.partial(H, directory=root))
    ip = "127.0.0.1"
    try: s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.connect(("10.255.255.255", 1)); ip = s.getsockname()[0]
    except Exception: pass
    print(f"Serving {root}\n  this computer: http://localhost:{a.port}\n  same network : http://{ip}:{a.port}  (reduced features: not a secure context)\n  models       : {H.models or 'none (app downloads them)'}")
    srv.serve_forever()
