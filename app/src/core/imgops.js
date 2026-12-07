// Small image-processing helpers on top of OpenCV.js (Apache-2.0).  Environment-agnostic (browser worker or node).
// All inputs/outputs are plain typed arrays; cv.Mat objects never escape this file (they are freed here).
let cv = null;
export function setCV(c) { cv = c; }
export function getCV() { return cv; }

const T = () => ({ u8: [cv.CV_8UC1, cv.CV_8UC2, cv.CV_8UC3, cv.CV_8UC4], f32: [cv.CV_32FC1, cv.CV_32FC2, cv.CV_32FC3, cv.CV_32FC4] });
const mk = (arr, h, w, ch, kind) => cv.matFromArray(h, w, T()[kind][ch - 1], arr);
const inter = (n) => ({ nearest: cv.INTER_NEAREST, linear: cv.INTER_LINEAR, cubic: cv.INTER_CUBIC, area: cv.INTER_AREA, lanczos: cv.INTER_LANCZOS4 })[n];
function free(...m) { for (const x of m) if (x && !x.isDeleted()) x.delete(); }

export function gaussian(f, h, w, sigma, ch = 1) {
  const s = mk(f, h, w, ch, 'f32'), d = new cv.Mat();
  cv.GaussianBlur(s, d, new cv.Size(0, 0), sigma, sigma, cv.BORDER_REFLECT_101);
  const out = d.data32F.slice(); free(s, d); return out;
}
export function bilateral(f, h, w, diam, sigColor, sigSpace) {
  const s = mk(f, h, w, 1, 'f32'), d = new cv.Mat();
  cv.bilateralFilter(s, d, diam, sigColor, sigSpace, cv.BORDER_REFLECT_101);
  const out = d.data32F.slice(); free(s, d); return out;
}
export function resizeU8(u8, h, w, ch, H, W, how) {
  const s = mk(u8, h, w, ch, 'u8'), d = new cv.Mat();
  cv.resize(s, d, new cv.Size(W, H), 0, 0, inter(how));
  const out = d.data.slice(); free(s, d); return out;
}
export function resizeF32(f, h, w, H, W, how, ch = 1) {
  const s = mk(f, h, w, ch, 'f32'), d = new cv.Mat();
  cv.resize(s, d, new cv.Size(W, H), 0, 0, inter(how));
  const out = d.data32F.slice(); free(s, d); return out;
}
function kernel(shape, k) {
  const sh = { cross: cv.MORPH_CROSS, rect: cv.MORPH_RECT, ellipse: cv.MORPH_ELLIPSE }[shape];
  return cv.getStructuringElement(sh, new cv.Size(k, k));
}
/** Morphology on a Uint8 (0/1 or 0/255) or Float32 single-channel plane. */
export function morph(plane, h, w, op, shape, k, iterations = 1, f32 = false) {
  const s = mk(plane, h, w, 1, f32 ? 'f32' : 'u8'), d = new cv.Mat(), ker = kernel(shape, k);
  const border = cv.morphologyDefaultBorderValue();
  (op === 'dilate' ? cv.dilate : cv.erode)(s, d, ker, new cv.Point(-1, -1), iterations, cv.BORDER_CONSTANT, border);
  const out = f32 ? d.data32F.slice() : d.data.slice(); free(s, d, ker); return out;
}
/** For every pixel the flat index of the nearest pixel where seed!=0 (Euclidean, OpenCV 5x5 chamfer approx). */
export function nearestIdx(seed, h, w) {
  const src = new Uint8Array(h * w); let any = false;
  for (let i = 0; i < src.length; i++) { src[i] = seed[i] ? 0 : 255; if (seed[i]) any = true; }
  const out = new Int32Array(h * w);
  if (!any) { for (let i = 0; i < out.length; i++) out[i] = i; return out; }
  const s = mk(src, h, w, 1, 'u8'), d = new cv.Mat(), lab = new cv.Mat();
  cv.distanceTransformWithLabels(s, d, lab, cv.DIST_L2, cv.DIST_MASK_5, cv.DIST_LABEL_PIXEL);
  const L = lab.data32S; let mx = 0; for (let i = 0; i < L.length; i++) if (L[i] > mx) mx = L[i];
  const table = new Int32Array(mx + 1);
  for (let i = 0; i < src.length; i++) if (src[i] === 0) table[L[i]] = i;
  for (let i = 0; i < out.length; i++) out[i] = table[L[i]];
  free(s, d, lab); return out;
}
/** 4-connected components of a binary plane. Returns {labels:Int32Array(0=bg), n, sizes:Int32Array(n+1)}. */
export function components(mask, h, w) {
  const m = new Uint8Array(h * w); for (let i = 0; i < m.length; i++) m[i] = mask[i] ? 255 : 0;
  const s = mk(m, h, w, 1, 'u8'), lab = new cv.Mat(), st = new cv.Mat(), ce = new cv.Mat();
  const n = cv.connectedComponentsWithStats(s, lab, st, ce, 4, cv.CV_32S) - 1;
  const labels = lab.data32S.slice(); const sizes = new Int32Array(n + 1);
  for (let i = 1; i <= n; i++) sizes[i] = st.intAt(i, cv.CC_STAT_AREA);
  free(s, lab, st, ce); return { labels, n, sizes };
}
export function inpaintTelea(rgb, mask, h, w, radius = 7) {
  const s = mk(rgb, h, w, 3, 'u8'), m = mk(mask, h, w, 1, 'u8'), d = new cv.Mat();
  cv.inpaint(s, m, d, radius, cv.INPAINT_TELEA);
  const out = d.data.slice(); free(s, m, d); return out;
}

// ---- plain helpers
export function median(arr) {
  const a = Float32Array.from(arr); a.sort(); const n = a.length;
  return n ? (n % 2 ? a[(n - 1) >> 1] : 0.5 * (a[n / 2 - 1] + a[n / 2])) : 0;
}
export function percentile(arr, p) {   // numpy 'linear'
  const a = Float32Array.from(arr); a.sort(); const n = a.length; if (!n) return 0;
  const k = (n - 1) * p / 100, f = Math.floor(k), c = Math.min(f + 1, n - 1); return a[f] + (a[c] - a[f]) * (k - f);
}
