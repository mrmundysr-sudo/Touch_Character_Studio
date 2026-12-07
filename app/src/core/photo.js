// Single photo -> one styled pose with brow/eyelid morph targets.  Supported alternative path (Phase 1B port).
import * as I from './imgops.js';
import * as R from './relief.js';
import { refineMatte, matteCombined } from './matte.js';
import { touchStyleV2 } from './style.js';
import { pencilStyle } from './pencil.js';
import { encodePNG } from './png.js';
import { writeGLB } from './glb.js';
import { buildMetadata, EXPRESSIONS } from './metadata.js';
import { InputError } from './strip.js';

// MediaPipe FaceMesh indices
const IDX = { brow_L_outer: [70, 63], brow_L_mid: [105, 66], brow_L_inner: [107, 55], brow_R_outer: [300, 293], brow_R_mid: [334, 296], brow_R_inner: [336, 285],
  eyeup_L: [159, 158, 160], eyelo_L: [145, 153, 144], eyeup_R: [386, 385, 387], eyelo_R: [374, 380, 373] };
const ANCHORS = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109, 1, 4, 6, 168, 197, 195, 5, 98, 327, 2];
const GAIN = 1.2;
// brows / eyelids only: mouth-driven warps are not convincing yet (see docs/PHASE1_REPORT.md)
const E = {
  '01_Confident_Neutral': {},
  '02_Thinking': { brow_R_outer: [0, -.030], brow_R_mid: [0, -.034], brow_R_inner: [0, -.020], brow_L_inner: [.004, .010], brow_L_mid: [0, .006], eyeup_L: [0, .004] },
  '03_Surprised': { brow_L_outer: [0, -.045], brow_L_mid: [0, -.055], brow_L_inner: [0, -.045], brow_R_outer: [0, -.045], brow_R_mid: [0, -.055], brow_R_inner: [0, -.045], eyeup_L: [0, -.018], eyeup_R: [0, -.018], eyelo_L: [0, .008], eyelo_R: [0, .008] },
  '04_Victorious': { eyelo_L: [0, -.010], eyelo_R: [0, -.010], brow_L_outer: [0, -.010], brow_R_outer: [0, -.010], brow_L_mid: [0, -.014], brow_R_mid: [0, -.014] },
  '05_Frustrated': { brow_L_inner: [.014, .030], brow_R_inner: [-.014, .030], brow_L_mid: [.004, .018], brow_R_mid: [-.004, .018], brow_L_outer: [0, -.004], brow_R_outer: [0, -.004], eyeup_L: [0, .008], eyeup_R: [0, .008] },
};
/** vertsXY: Float32 (N*2) pixel coords; lm Float32 (478*3). Returns {name: Float32(N*3)} in pixels (y down). */
export function morphDisplacements(vertsXY, lm, fh) {
  const sig = 0.055 * fh, N = vertsXY.length / 2, res = {};
  for (const [name, grp] of Object.entries(E)) {
    const C = [], D = [];
    for (const [k, v] of Object.entries(grp)) for (const i of IDX[k]) { C.push([lm[i * 3], lm[i * 3 + 1]]); D.push([v[0] * fh * GAIN, v[1] * fh * GAIN]); }
    for (const i of ANCHORS) { C.push([lm[i * 3], lm[i * 3 + 1]]); D.push([0, 0]); }
    const out = new Float32Array(N * 3), r2 = (3 * sig) ** 2;
    if (Object.keys(grp).length) for (let v = 0; v < N; v++) {
      const px = vertsXY[v * 2], py = vertsXY[v * 2 + 1]; let ws = 0, dx = 0, dy = 0;
      for (let c = 0; c < C.length; c++) { const ddx = C[c][0] - px, ddy = C[c][1] - py, d2 = ddx * ddx + ddy * ddy; if (d2 > r2) continue; const wgt = Math.exp(-d2 / (sig * sig)); ws += wgt; dx += wgt * D[c][0]; dy += wgt * D[c][1]; }
      out[v * 3] = dx / (ws + 0.15); out[v * 3 + 1] = dy / (ws + 0.15);
    }
    res[name] = out;
  }
  return res;
}
const now = () => performance.now();

/** img {data RGBA,w,h}. hooks: {depthFn, u2, isnet?, landmarkFn(rgbUint8,h,w)->{lm,blend}|null, progress, cancelled, memory, models} */
export async function createPhoto(img, hooks, opts = {}) {
  const P = hooks.progress || (() => {}), chk = () => { if (hooks.cancelled?.()) throw new InputError('Cancelled'); }, T = {}, mem = [];
  const sample = (tag) => { const m = hooks.memory?.(); if (m) mem.push({ tag, ...m }); };
  sample('start');
  let { w, h } = img; let rgb = new Uint8Array(w * h * 3); for (let i = 0; i < w * h; i++) { rgb[i * 3] = img.data[i * 4]; rgb[i * 3 + 1] = img.data[i * 4 + 1]; rgb[i * 3 + 2] = img.data[i * 4 + 2]; }
  let t = now(); P(0.05, 'Finding the face'); chk();
  let L = await hooks.landmarkFn(rgb, h, w); if (!L) throw new InputError('No face found. The photo path needs one clear, front-facing face.');
  T.landmarks_s = (now() - t) / 1000;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < L.lm.length / 3; i++) { x0 = Math.min(x0, L.lm[i * 3]); x1 = Math.max(x1, L.lm[i * 3]); y0 = Math.min(y0, L.lm[i * 3 + 1]); y1 = Math.max(y1, L.lm[i * 3 + 1]); }
  const fw = x1 - x0, fh = y1 - y0, cx = (x0 + x1) / 2;
  const L_ = Math.trunc(Math.max(cx - 1.35 * fw, 0)), R_ = Math.trunc(Math.min(cx + 1.35 * fw, w)), T_ = Math.trunc(Math.max(y0 - 0.9 * fh, 0)), B_ = Math.trunc(Math.min(y1 + 1.2 * fh, h));
  const cw = R_ - L_, ch = B_ - T_; let crop = new Uint8Array(cw * ch * 3);
  for (let y = 0; y < ch; y++) crop.set(rgb.subarray(((T_ + y) * w + L_) * 3, ((T_ + y) * w + R_) * 3), y * cw * 3);
  rgb = null; const sc = 1536 / Math.max(cw, ch), W = Math.round(cw * sc), H = Math.round(ch * sc);
  crop = I.resizeU8(crop, ch, cw, 3, H, W, 'lanczos'); w = W; h = H;
  L = await hooks.landmarkFn(crop, h, w); if (!L) throw new InputError('Face lost after cropping; try a photo with more margin around the head.');
  t = now(); P(0.2, 'Cutting out the subject'); chk();
  let alpha = await matteCombined(crop, h, w, hooks.u2, hooks.isnet); alpha = refineMatte(alpha, h, w); T.matting_s = (now() - t) / 1000; sample('matte');
  t = now(); P(0.45, 'Drawing in Touch style'); chk();
  let styled; if (opts.style === 'pencil') { let fy0 = Infinity, fy1 = -Infinity; for (let i = 0; i < L.lm.length / 3; i++) { fy0 = Math.min(fy0, L.lm[i * 3 + 1]); fy1 = Math.max(fy1, L.lm[i * 3 + 1]); } styled = pencilStyle(crop, h, w, fy1 - fy0); } else styled = touchStyleV2(crop, alpha, h, w, L.lm); T.style_s = (now() - t) / 1000; sample('style');
  const rgba = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) { rgba[i * 4] = styled[i * 3]; rgba[i * 4 + 1] = styled[i * 3 + 1]; rgba[i * 4 + 2] = styled[i * 3 + 2]; rgba[i * 4 + 3] = Math.round(alpha[i] * 255); }
  t = now(); P(0.65, 'Reading depth'); chk();
  const { z, alpha: a } = await R.estimateZ(rgba, h, w, hooks.depthFn); T.depth_s = (now() - t) / 1000; sample('depth');
  t = now(); P(0.8, 'Building 3D'); chk();
  const Lr = R.buildLayers({ data: rgba, w, h }, z, a, h, w, { cellPx: h / 230, relief: 0.115, behind: false }); // single layer: the photo path has no behind layer
  const { V, UV, Tri } = Lr.fg, nv = V.length / 3, pix = new Float32Array(nv * 2);
  for (let v = 0; v < nv; v++) { pix[v * 2] = UV[v * 2] * (w - 1); pix[v * 2 + 1] = UV[v * 2 + 1] * (h - 1); }
  let ly0 = Infinity, ly1 = -Infinity; for (let i = 0; i < L.lm.length / 3; i++) { ly0 = Math.min(ly0, L.lm[i * 3 + 1]); ly1 = Math.max(ly1, L.lm[i * 3 + 1]); }
  const md = morphDisplacements(pix, L.lm, ly1 - ly0), morphs = {};
  for (const [nm, d] of Object.entries(md)) { const o = new Float32Array(d.length); for (let v = 0; v < nv; v++) { o[v * 3] = d[v * 3] / h; o[v * 3 + 1] = -d[v * 3 + 1] / h; } morphs[nm] = o; }
  T.mesh_s = (now() - t) / 1000;
  const png = await encodePNG(rgba, w, h); sample('png');
  const meta = buildMetadata({ kind: 'photo', models: hooks.models || {}, pipeline: { tile_px: [w, h], blendshape_scores: L.blend || null }, extra: { poses: [], expressions_morph: EXPRESSIONS } });
  const glb = writeGLB([{ name: 'TouchCharacter', V, UV, Tri, png, morphs }], { assetExtras: { touch: meta }, generator: `Touch Character Studio ${meta.generator.app_version}` });
  sample('glb');
  return { glb, meta, report: { kind: 'photo', ...Object.fromEntries(Object.entries(T).map(([k, v]) => [k, +v.toFixed(2)])), ...Lr.info, glb_bytes: glb.length, memory: mem } };
}
