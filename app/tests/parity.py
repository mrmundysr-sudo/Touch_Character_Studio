#!/usr/bin/env python3
"""Compares a GLB made by the browser/JS pipeline with one made by the Python reference (Phase 1B) for the same strip.
   python3 app/tests/parity.py js.glb python.glb [out.json]
JS GLB: node app/tests/node_strip.mjs strip.png js.glb prototype/models/depth_small_fp32.onnx
PY GLB: python prototype/touch_create.py strip.png -o python.glb"""
import io, json, struct, sys
import numpy as np
from PIL import Image

def load(path):
    b = open(path, 'rb').read(); jl = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + jl]); off = 20 + jl + 8
    def img(i):
        bv = j['bufferViews'][j['images'][i]['bufferView']]
        return np.array(Image.open(io.BytesIO(b[off + bv['byteOffset']:off + bv['byteOffset'] + bv['byteLength']])).convert('RGBA')).astype(int)
    def pos(i):
        a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
        return np.frombuffer(b, '<f4', a['count'] * 3, off + bv['byteOffset']).reshape(-1, 3)
    return j, img, pos

def front(j, pose):  # front primitive is always last in a pose mesh
    p = j['meshes'][pose]['primitives'][-1]; return p, j['materials'][p['material']]['pbrMetallicRoughness']['baseColorTexture']['index']

a, b = sys.argv[1], sys.argv[2]
ja, ia, pa = load(a); jb, ib, pb = load(b); res = []
for pose in range(5):
    pr_a, ta = front(ja, pose); pr_b, tb = front(jb, pose)
    A = ia(ja['textures'][ta]['source']); B = ib(jb['textures'][tb]['source']); vis = (A[..., 3] > 10) | (B[..., 3] > 10)
    Va = pa(pr_a['attributes']['POSITION']); Vb = pb(pr_b['attributes']['POSITION'])
    ka = {(round(x, 4), round(y, 4)): z for x, y, z in Va}; kb = {(round(x, 4), round(y, 4)): z for x, y, z in Vb}; com = set(ka) & set(kb)
    d = np.array([abs(ka[k] - kb[k]) for k in com]) / 0.115
    res.append(dict(pose=pose, tex_rgb_mean_abs_diff_visible=round(float(np.abs(A[..., :3] - B[..., :3])[vis].mean()), 3), tex_alpha_mean_abs_diff=round(float(np.abs(A[..., 3] - B[..., 3]).mean()), 3),
                    verts_js=len(Va), verts_ref=len(Vb), verts_common=len(com), depth_diff_mean_head_units=round(float(d.mean()), 4), depth_diff_p99=round(float(np.percentile(d, 99)), 4)))
print(json.dumps(res, indent=1))
if len(sys.argv) > 3: json.dump(res, open(sys.argv[3], 'w'), indent=1)
