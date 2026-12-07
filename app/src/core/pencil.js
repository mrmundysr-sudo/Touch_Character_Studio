// "Illustrated pencil" stylizer: flow-aligned graphite strokes + ink contours + sepia tone map.
// JS port of prototype/phase3/npr2.py (classical image processing, no learned model). Deterministic per seed.
import * as I from './imgops.js';

function mulberry(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const clamp01 = (v) => v < 0 ? 0 : v > 1 ? 1 : v;
function interp(t, pos, stops) { if (t <= pos[0]) return stops[0]; for (let i = 1; i < pos.length; i++) if (t <= pos[i]) { const k = (t - pos[i - 1]) / (pos[i] - pos[i - 1]); return stops[i - 1] + k * (stops[i] - stops[i - 1]); } return stops[stops.length - 1]; }

/** Smoothed structure tensor -> stroke tangent angle per pixel. */
function flow(sm, h, w, sigma) {
  const gx = new Float32Array(h * w), gy = new Float32Array(h * w);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    gx[i] = (sm[i - w + 1] + 2 * sm[i + 1] + sm[i + w + 1]) - (sm[i - w - 1] + 2 * sm[i - 1] + sm[i + w - 1]);
    gy[i] = (sm[i + w - 1] + 2 * sm[i + w] + sm[i + w + 1]) - (sm[i - w - 1] + 2 * sm[i - w] + sm[i - w + 1]);
  }
  const a = new Float32Array(h * w), b = new Float32Array(h * w), c = new Float32Array(h * w);
  for (let i = 0; i < h * w; i++) { a[i] = gx[i] * gx[i]; b[i] = gy[i] * gy[i]; c[i] = gx[i] * gy[i]; }
  const jxx = I.gaussian(a, h, w, sigma), jyy = I.gaussian(b, h, w, sigma), jxy = I.gaussian(c, h, w, sigma);
  const th = new Float32Array(h * w);
  for (let i = 0; i < h * w; i++) th[i] = 0.5 * Math.atan2(2 * jxy[i], jxx[i] - jyy[i]) + Math.PI / 2;
  return th;
}
/** Line-integral convolution of white noise along the angle field. */
function lic(noise, th, h, w, len) {
  const acc = Float32Array.from(noise), cs = new Float32Array(h * w), sn = new Float32Array(h * w);
  for (let i = 0; i < h * w; i++) { cs[i] = Math.cos(th[i]); sn[i] = Math.sin(th[i]); }
  const samp = (x, y) => { x = x < 0 ? 0 : x > w - 1 ? w - 1 : x; y = y < 0 ? 0 : y > h - 1 ? h - 1 : y; const x0 = x | 0, y0 = y | 0, x1 = Math.min(x0 + 1, w - 1), y1 = Math.min(y0 + 1, h - 1), fx = x - x0, fy = y - y0;
    return (noise[y0 * w + x0] * (1 - fx) + noise[y0 * w + x1] * fx) * (1 - fy) + (noise[y1 * w + x0] * (1 - fx) + noise[y1 * w + x1] * fx) * fy; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; let s = acc[i];
    for (const sg of [1, -1]) { let px = x, py = y; for (let k = 0; k < len; k++) { px += sg * cs[i]; py += sg * sn[i]; s += samp(px, py); } }
    acc[i] = s / (1 + 2 * len);
  }
  return acc;
}
function standardize(a) { let m = 0; for (const v of a) m += v; m /= a.length; let s = 0; for (const v of a) s += (v - m) * (v - m); s = Math.sqrt(s / a.length) + 1e-6; for (let i = 0; i < a.length; i++) a[i] = (a[i] - m) / s; return a; }

/** rgb Uint8 (h*w*3) -> Uint8 RGB. faceH: face height in pixels (sets stroke scale). */
export function pencilStyle(rgb, h, w, faceH = null, seed = 5) {
  const n = h * w, R = mulberry(seed), sc = faceH ? faceH / 260 : h / 1000, cv = I.getCV();
  const L = new Float32Array(n), gray = new Float32Array(n);
  for (let i = 0; i < n; i++) { const r = rgb[i * 3] / 255, g = rgb[i * 3 + 1] / 255, b = rgb[i * 3 + 2] / 255; gray[i] = 0.299 * r + 0.587 * g + 0.114 * b; L[i] = gray[i]; }
  let sm = I.bilateral(L, h, w, 9, 0.14, 6); sm = I.bilateral(sm, h, w, 9, 0.10, 6);
  const u8 = new Uint8Array(n); for (let i = 0; i < n; i++) u8[i] = Math.round(clamp01(sm[i]) * 255);
  let eq; { const s = cv.matFromArray(h, w, cv.CV_8UC1, u8), d = new cv.Mat(), cl = new cv.CLAHE(2.2, new cv.Size(6, 6)); cl.apply(s, d); eq = Float32Array.from(d.data, v => v / 255); s.delete(); d.delete(); cl.delete(); }
  const dd = new Float32Array(n); for (let i = 0; i < n; i++) dd[i] = 1 - clamp01(0.5 * eq[i] + 0.5 * sm[i]);
  // ink: thresholded difference of Gaussians
  const g1 = I.gaussian(sm, h, w, 0.9 * sc + 0.4), g2 = I.gaussian(sm, h, w, 1.7 * sc + 0.7); let ink = new Float32Array(n);
  for (let i = 0; i < n; i++) ink[i] = clamp01((g2[i] - g1[i] - 0.004) * 45); ink = I.gaussian(ink, h, w, 0.45);
  // flow-aligned strokes at two crossing angles
  const th = flow(I.gaussian(sm, h, w, 1.5 * sc + 0.5), h, w, 5 * sc + 2), len = Math.max(4, Math.trunc(9 * sc));
  const th2 = Float32Array.from(th, v => v + 55 * Math.PI / 180);
  const mk = () => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = R(); return a; };
  const st = standardize(lic(mk(), th, h, w, len)), st2 = standardize(lic(mk(), th2, h, w, len));
  const pen = new Float32Array(n);
  for (let i = 0; i < n; i++) { const d = dd[i];
    const s1 = clamp01((st[i] * 0.9 - (1.4 - 3.2 * (d - 0.25))) * 1.2) * clamp01((d - 0.22) * 5), s2 = clamp01((st2[i] * 0.9 - (1.6 - 3.0 * (d - 0.5))) * 1.2) * clamp01((d - 0.5) * 5);
    pen[i] = clamp01(s1 * 0.55 + s2 * 0.6); }
  const pencil = I.gaussian(pen, h, w, 0.4);
  const pos = [0, .3, .55, .8, 1], S = [[40, 30, 25], [98, 76, 60], [160, 128, 102], [212, 190, 160], [238, 226, 204]];
  const paper = I.gaussian(Float32Array.from({ length: n }, () => { const a = Math.max(R(), 1e-12); return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * R()); }), h, w, 1.1);
  const out = new Uint8Array(n * 3), inkc = [42, 32, 28];
  for (let i = 0; i < n; i++) {
    const t = clamp01(1 - 0.5 * dd[i]);
    for (let c = 0; c < 3; c++) {
      let v = interp(t, pos, S.map(s => s[c])) / 255; v = clamp01(v + 0.18 * (rgb[i * 3 + c] / 255 - gray[i]));
      v *= 1 - 0.5 * pencil[i]; v = v * (1 - 0.85 * ink[i]) + (inkc[c] / 255) * 0.85 * ink[i];
      out[i * 3 + c] = Math.round(clamp01(v * (1 + 0.035 * paper[i])) * 255);
    }
  }
  return out;
}
