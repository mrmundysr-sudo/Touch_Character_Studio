// Subject cut-out: MODNet portrait matting (Apache-2.0; replaced U²-Net human seg in Phase 2B) (U²-Net kept for old setups) intersected with a hole-filled IS-Net mask (drops background
// objects such as flags).  Port of prototype/touch_proto.matte*/touch_pipeline.refine_matte.
import * as I from './imgops.js';

function minmax(y) { let lo = Infinity, hi = -Infinity; for (const v of y) { if (v < lo) lo = v; if (v > hi) hi = v; } const o = new Float32Array(y.length), d = hi - lo + 1e-8; for (let i = 0; i < y.length; i++) o[i] = (y[i] - lo) / d; return o; }

export function makeU2Net(ort, session) {
  return async (rgb, h, w) => {
    const S = 320, r = I.resizeU8(rgb, h, w, 3, S, S, 'area'), x = new Float32Array(3 * S * S), M = [0.485, 0.456, 0.406], D = [0.229, 0.224, 0.225];
    for (let i = 0; i < S * S; i++) for (let c = 0; c < 3; c++) x[c * S * S + i] = (r[i * 3 + c] / 255 - M[c]) / D[c];
    const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, S, S]) });
    const t = out[session.outputNames[0]]; const y = minmax(t.data.subarray(0, S * S)); t.dispose?.();
    const a = I.resizeF32(y, S, S, h, w, 'cubic'); for (let i = 0; i < a.length; i++) a[i] = Math.min(1, Math.max(0, a[i])); return a;
  };
}
/** MODNet portrait matting (Apache-2.0 code and weights; docs/SEGMENTATION_MODELS.md). Soft alpha, 512 px short side, multiples of 32. */
export function makeMODNet(ort, session) {
  return async (rgb, h, w) => {
    const sc = 512 / Math.min(h, w), W = Math.max(32, Math.floor(Math.round(w * sc) / 32) * 32), H = Math.max(32, Math.floor(Math.round(h * sc) / 32) * 32);
    const r = I.resizeU8(rgb, h, w, 3, H, W, 'area'), x = new Float32Array(3 * H * W);
    for (let i = 0; i < H * W; i++) for (let c = 0; c < 3; c++) x[c * H * W + i] = (r[i * 3 + c] / 255 - 0.5) / 0.5;
    const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, H, W]) });
    const t = out[session.outputNames[0]]; const y = Float32Array.from(t.data.subarray(0, H * W)); t.dispose?.();
    const a = I.resizeF32(y, H, W, h, w, 'cubic'); for (let i = 0; i < a.length; i++) a[i] = Math.min(1, Math.max(0, a[i])); return a;
  };
}
export function makeISNet(ort, session) {
  return async (rgb, h, w) => {
    const S = 1024, r = I.resizeU8(rgb, h, w, 3, S, S, 'area'), x = new Float32Array(3 * S * S);
    for (let i = 0; i < S * S; i++) for (let c = 0; c < 3; c++) x[c * S * S + i] = r[i * 3 + c] / 255 - 0.5;
    const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, S, S]) });
    const t = out[session.outputNames[0]]; const y = minmax(t.data.subarray(0, S * S)); t.dispose?.();
    return I.resizeF32(y, S, S, h, w, 'cubic');
  };
}
/** 4-connected hole fill (background = pixels reachable from the border). */
export function fillHoles(mask, h, w) {
  const out = new Uint8Array(mask), seen = new Uint8Array(h * w), q = new Int32Array(h * w); let qh = 0, qt = 0;
  const push = (i) => { if (!seen[i] && !mask[i]) { seen[i] = 1; q[qt++] = i; } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); } for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (qh < qt) { const i = q[qh++], x = i % w, y = (i / w) | 0; if (x > 0) push(i - 1); if (x < w - 1) push(i + 1); if (y > 0) push(i - w); if (y < h - 1) push(i + w); }
  for (let i = 0; i < out.length; i++) if (!seen[i]) out[i] = 1; return out;
}
export async function matteCombined(rgb, h, w, u2, isnet) {
  const a = await u2(rgb, h, w); if (!isnet) return a;
  const raw = await isnet(rgb, h, w); let m = new Uint8Array(h * w); for (let i = 0; i < m.length; i++) m[i] = raw[i] > 0.5 ? 1 : 0;
  m = fillHoles(m, h, w); m = I.morph(m, h, w, 'dilate', 'cross', 3, Math.max(2, Math.trunc(0.004 * Math.max(h, w))));
  for (let i = 0; i < a.length; i++) a[i] = Math.min(a[i], m[i]); return a;
}
/** Largest component, fill holes, light feather. */
export function refineMatte(alpha, h, w) {
  const n = h * w; let m = new Uint8Array(n); for (let i = 0; i < n; i++) m[i] = alpha[i] > 0.5 ? 1 : 0;
  const { labels, n: nc, sizes } = I.components(m, h, w);
  if (nc > 1) { let best = 1; for (let i = 2; i <= nc; i++) if (sizes[i] > sizes[best]) best = i; for (let i = 0; i < n; i++) m[i] = labels[i] === best ? 1 : 0; }
  m = I.morph(I.morph(m, h, w, 'erode', 'cross', 3, 1), h, w, 'dilate', 'cross', 3, 1); m = fillHoles(m, h, w);
  const f = new Float32Array(n); for (let i = 0; i < n; i++) f[i] = m[i];
  const o = I.gaussian(f, h, w, 1.2); for (let i = 0; i < n; i++) o[i] = Math.min(1, Math.max(0, o[i])); return o;
}
