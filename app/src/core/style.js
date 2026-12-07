// Touch graphite/ink/sepia renderer + adaptive tone mapping (touch_style_v2).  Port of prototype/touch_proto.py.
// Classical image processing, not a learned model.  Deterministic for a given seed.
import * as I from './imgops.js';

function rng(seed) { let s = seed >>> 0; const u = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return () => { const a = Math.max(u(), 1e-12), b = u(); return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * b); }; }
function randn(n, nextN) { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = nextN(); return o; }

/** rgb Uint8 (h*w*3), alpha Float32 (0..1), gray Uint8 (h*w) optional -> Uint8 RGB. */
export function touchStyle(rgb, alpha, h, w, seed = 7, gray = null) {
  const cv = I.getCV(), n = h * w, N = rng(seed);
  if (!gray) { gray = new Uint8Array(n); for (let i = 0; i < n; i++) gray[i] = Math.round(0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2]); }
  { const s = cv.matFromArray(h, w, cv.CV_8UC1, gray), d = new cv.Mat(), cl = new cv.CLAHE(2.0, new cv.Size(6, 6)); cl.apply(s, d); gray = d.data.slice(); s.delete(); d.delete(); cl.delete(); }
  const g = new Float32Array(n); for (let i = 0; i < n; i++) g[i] = gray[i] / 255;
  const sc = Math.max(h, w) / 1024;
  let dark = I.gaussian(g, h, w, 2.0 * sc); for (let i = 0; i < n; i++) dark[i] = Math.pow(Math.min(1, Math.max(0, (1 - dark[i] - 0.12) / 0.75)), 1.1);
  const warp = I.gaussian(randn(n, N), h, w, 6 * sc); for (let i = 0; i < n; i++) warp[i] *= 40;
  const period = 7.0 * sc, hatch = new Float32Array(n);
  for (const [ang, thr] of [[45, 0.22], [135, 0.42], [0, 0.62], [90, 0.80]]) {
    const t = ang * Math.PI / 180, ct = Math.cos(t), st = Math.sin(t);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, u = (x * ct + y * st + warp[i]) / period, wave = 0.5 + 0.5 * Math.cos(2 * Math.PI * u);
      const width = Math.min(1, Math.max(0, (dark[i] - thr) / 0.25)) * 0.85, line = Math.min(1, Math.max(0, (wave - (1 - width)) / 0.15));
      const v = line * (0.55 + 0.35 * dark[i]); if (v > hatch[i]) hatch[i] = v;
    }
  }
  const invU8 = new Uint8Array(n); for (let i = 0; i < n; i++) invU8[i] = 255 - gray[i];
  const invF = new Float32Array(n); for (let i = 0; i < n; i++) invF[i] = invU8[i];
  const inv = I.gaussian(invF, h, w, 9 * sc); for (let i = 0; i < n; i++) inv[i] = Math.round(inv[i]);   // OpenCV returns uint8 here
  const g1 = I.gaussian(g, h, w, 1.2 * sc), g3 = I.gaussian(g, h, w, 3.0 * sc);
  const grain = I.gaussian(randn(n, N), h, w, 0.8);
  const pn = I.gaussian(randn(n, N), h, w, 25 * sc);
  // wash (desaturated colour trace)
  const src = cv.matFromArray(h, w, cv.CV_8UC3, rgb), hsv = new cv.Mat(), wash = new cv.Mat();
  cv.cvtColor(src, hsv, cv.COLOR_RGB2HSV); { const d = hsv.data; for (let i = 0; i < n; i++) d[i * 3 + 1] = Math.trunc(d[i * 3 + 1] * 0.22); }
  cv.cvtColor(hsv, wash, cv.COLOR_HSV2RGB); const wd = wash.data;
  const paper = [222, 205, 172], graph = [46, 38, 32], out = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) {
    const dodge = Math.min(255, Math.max(0, gray[i] * 256 / (255 - inv[i] + 1))) / 255, shade = (1 - dodge) * 0.55;
    const ink = Math.pow(Math.min(1, Math.max(0, -(g1[i] - g3[i]) * 14)), 0.8);
    const mark = Math.min(1, Math.max(0, Math.max(hatch[i] * 0.85, shade) + ink * 0.9 + grain[i] * 0.06 * dark[i]));
    const pf = 1 + pn[i] * 0.04, a = alpha[i];
    for (let c = 0; c < 3; c++) {
      let v = paper[c] * pf * (1 - mark) + graph[c] * mark; v = v * (0.84 + 0.16 * wd[i * 3 + c] / 255 * 1.3);
      v = Math.min(255, Math.max(0, v)); v = Math.trunc(v);
      out[i * 3 + c] = Math.trunc(v * a + paper[c] * (1 - a));
    }
  }
  src.delete(); hsv.delete(); wash.delete(); return out;
}

/** Adaptive tone mapping: exposure normalised on the face, shadow detail recovered, then the Touch renderer. */
export function touchStyleV2(rgb, alpha, h, w, lm = null, seed = 7, target = 0.55) {
  const cv = I.getCV(), n = h * w, g = new Float32Array(n);
  for (let i = 0; i < n; i++) g[i] = Math.round(0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2]) / 255;
  const fm = new Uint8Array(n);
  if (lm) {
    const pts = []; for (let i = 0; i < lm.length / 3; i++) pts.push(lm[i * 3], lm[i * 3 + 1]);
    const m = cv.matFromArray(pts.length / 2, 1, cv.CV_32SC2, pts.map(Math.trunc)), hull = new cv.Mat(), mask = cv.Mat.zeros(h, w, cv.CV_8UC1);
    cv.convexHull(m, hull, false, true); const v = new cv.MatVector(); v.push_back(hull); cv.fillPoly(mask, v, new cv.Scalar(1)); fm.set(mask.data); m.delete(); hull.delete(); mask.delete(); v.delete();
  } else for (let y = Math.trunc(.1 * h); y < Math.trunc(.5 * h); y++) for (let x = Math.trunc(.3 * w); x < Math.trunc(.7 * w); x++) fm[y * w + x] = 1;
  const face = new Uint8Array(n); let nf = 0; for (let i = 0; i < n; i++) { face[i] = fm[i] && alpha[i] > 0.5 ? 1 : 0; nf += face[i]; }
  const pick = (arr, sel) => { const v = []; for (let i = 0; i < n; i++) if (sel[i]) v.push(arr[i]); return v; };
  const inside = new Uint8Array(n); for (let i = 0; i < n; i++) inside[i] = alpha[i] > 0.5 ? 1 : 0;
  const mf = Math.min(0.92, Math.max(0.06, I.median(nf > 200 ? pick(g, face) : pick(g, inside))));
  const gam = Math.min(1.7, Math.max(0.4, Math.log(target) / Math.log(mf)));
  const L = new Float32Array(n); for (let i = 0; i < n; i++) L[i] = Math.pow(g[i], gam);
  const base = I.gaussian(L, h, w, 0.05 * Math.max(h, w)); const L2 = new Float32Array(n);
  for (let i = 0; i < n; i++) L2[i] = L[i] / Math.pow(Math.max(base[i], 0.05), 0.5);
  const ins = pick(L2, inside), lo = I.percentile(ins, 1), hi = I.percentile(ins, 99);
  for (let i = 0; i < n; i++) L2[i] = Math.min(1, Math.max(0, (L2[i] - lo) / Math.max(hi - lo, 1e-3)));
  const m2 = Math.min(0.95, Math.max(0.05, I.median(nf > 200 ? pick(L2, face) : pick(L2, inside))));
  const e = Math.min(1.6, Math.max(0.5, Math.log(target) / Math.log(m2))), gray = new Uint8Array(n);
  for (let i = 0; i < n; i++) gray[i] = Math.trunc(Math.pow(L2[i], e) * 255);
  return touchStyle(rgb, alpha, h, w, seed, gray);
}
