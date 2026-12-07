// Port of prototype/touch_relief.py (Phase 1B reference implementation).  See docs/PHASE1B_REPORT.md for the design.
// Planes are row-major typed arrays of size h*w.
import * as I from './imgops.js';

export const PAPER = [232, 220, 196];

/** Replace RGB under mostly-transparent pixels by the nearest opaque colour (no halos when filtered). */
export function colorBleed(rgba, h, w, thr = 0.5) {
  const n = h * w, seed = new Uint8Array(n); let solid = 0;
  for (let i = 0; i < n; i++) if (rgba[i * 4 + 3] / 255 >= thr) { seed[i] = 1; solid++; }
  const out = new Uint8Array(n * 3);
  if (solid === 0 || solid === n) { for (let i = 0; i < n; i++) { out[i * 3] = rgba[i * 4]; out[i * 3 + 1] = rgba[i * 4 + 1]; out[i * 3 + 2] = rgba[i * 4 + 2]; } return out; }
  const idx = I.nearestIdx(seed, h, w);
  for (let i = 0; i < n; i++) { const j = seed[i] ? i : idx[i]; out[i * 3] = rgba[j * 4]; out[i * 3 + 1] = rgba[j * 4 + 1]; out[i * 3 + 2] = rgba[j * 4 + 2]; }
  return out;
}

/** Upscale RGBA (colour bled first; alpha separately). Returns {data:Uint8Array(RGBA), w, h}. */
export function upscaleRGBA(rgba, h, w, s) {
  let rgb = colorBleed(rgba, h, w);
  const a = new Uint8Array(h * w); for (let i = 0; i < a.length; i++) a[i] = rgba[i * 4 + 3];
  const H = Math.round(h * s), W = Math.round(w * s);
  let a2 = a;
  if (s !== 1) {
    rgb = I.resizeU8(rgb, h, w, 3, H, W, 'lanczos');
    const af = new Float32Array(a.length); for (let i = 0; i < a.length; i++) af[i] = a[i] / 255;
    const r = I.resizeF32(af, h, w, H, W, 'cubic'); a2 = new Uint8Array(r.length);
    for (let i = 0; i < r.length; i++) a2[i] = Math.round(Math.min(1, Math.max(0, r[i])) * 255);
  }
  const out = new Uint8Array(H * W * 4);
  for (let i = 0; i < H * W; i++) { out[i * 4] = rgb[i * 3]; out[i * 4 + 1] = rgb[i * 3 + 1]; out[i * 4 + 2] = rgb[i * 3 + 2]; out[i * 4 + 3] = a2[i]; }
  return { data: out, w: W, h: H };
}

/** z in ~[0,1.6] (0 = background, 1 = head) at tile resolution + alpha(0..1). depthFn(rgbUint8 h*w*3)->Float32 h*w (larger = nearer). */
export async function estimateZ(rgba, h, w, depthFn) {
  const n = h * w, a = new Float32Array(n), rgb = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) {
    const al = rgba[i * 4 + 3] / 255; a[i] = al;
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.trunc(rgba[i * 4 + c] * al + PAPER[c] * (1 - al));
  }
  const d = await depthFn(rgb, h, w);
  const solid = new Uint8Array(n); let y0 = h, y1 = -1, x0 = w, x1 = -1, nbg = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (a[i] > 0.5) { solid[i] = 1; if (y < y0) y0 = y; if (y > y1) y1 = y; if (x < x0) x0 = x; if (x > x1) x1 = x; }
    if (a[i] < 0.05) nbg++;
  }
  if (y1 < 0) throw new Error('Panel has no artwork');
  let dbg;
  if (nbg / n > 0.02) { const v = new Float32Array(nbg); let k = 0; for (let i = 0; i < n; i++) if (a[i] < 0.05) v[k++] = d[i]; dbg = I.median(v); }
  else dbg = I.percentile(d, 5);
  const headRows0 = y0, headRows1 = y0 + Math.trunc(0.40 * (y1 - y0));
  const cx0 = Math.trunc(x0 + 0.2 * (x1 - x0)), cx1 = Math.trunc(x1 - 0.2 * (x1 - x0));
  const hv = []; for (let y = headRows0; y < Math.min(headRows1, h); y++) for (let x = Math.max(cx0, 0); x < cx1; x++) if (solid[y * w + x]) hv.push(d[y * w + x]);
  let dhead;
  if (hv.length > 50) dhead = I.median(hv); else { const v = []; for (let i = 0; i < n; i++) if (solid[i]) v.push(d[i]); dhead = I.percentile(v, 80); }
  const den0 = Math.max(dhead - dbg, 1e-6);
  const z = new Float32Array(n); for (let i = 0; i < n; i++) z[i] = Math.min(1.6, Math.max(0, (d[i] - dbg) / den0));
  // normalised smoothing inside the artwork
  const wgt = new Float32Array(n), zw = new Float32Array(n);
  for (let i = 0; i < n; i++) { wgt[i] = a[i] > 0.3 ? 1 : 0; zw[i] = z[i] * wgt[i]; }
  const sig = Math.max(h, w) / 220;
  const num = I.gaussian(zw, h, w, sig), den = I.gaussian(wgt, h, w, sig);
  const zs0 = new Float32Array(n); for (let i = 0; i < n; i++) zs0[i] = den[i] > 1e-3 ? num[i] / Math.max(den[i], 1e-3) : z[i];
  const zs = I.bilateral(zs0, h, w, 9, 0.08, 7);
  // pin small detached components (impact / expression marks) to head depth
  const { labels, n: nc, sizes } = I.components(solid, h, w);
  if (nc > 1) {
    let main = 1; for (let i = 2; i <= nc; i++) if (sizes[i] > sizes[main]) main = i;
    const mm = new Uint8Array(n); for (let i = 0; i < n; i++) mm[i] = labels[i] === main ? 1 : 0;
    const nm = I.morph(mm, h, w, 'dilate', 'cross', 3, Math.max(2, Math.trunc(0.01 * Math.max(h, w))));
    const overlap = new Uint8Array(nc + 1); for (let i = 0; i < n; i++) if (labels[i] && nm[i]) overlap[labels[i]] = 1;
    const pin = new Uint8Array(nc + 1);
    for (let i = 1; i <= nc; i++) pin[i] = (i !== main && sizes[i] >= 12 && !overlap[i] && sizes[i] <= 0.12 * sizes[main]) ? 1 : 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const l = labels[y * w + x]; if (!l || !pin[l]) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        if (Math.abs(dx) + Math.abs(dy) > 2) continue; const yy = y + dy, xx = x + dx;
        if (yy >= 0 && yy < h && xx >= 0 && xx < w) zs[yy * w + xx] = 1.05;
      }
    }
  }
  // outside the artwork: nearest artwork depth
  const seed = new Uint8Array(n); for (let i = 0; i < n; i++) seed[i] = a[i] > 0.3 ? 1 : 0;
  const idx = I.nearestIdx(seed, h, w); const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = zs[idx[i]];
  return { z: out, alpha: a };
}

function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }

/** Relief mesh on a regular grid. z, alpha: tile resolution. Returns {V:Float32(N*3), UV:Float32(N*2), Tri:Uint32(M*3), info}. */
export function buildRelief(z, alpha, h, w, cellPx = 3, relief = 0.115, maxSlope = 3.2, padCells = 2) {
  const n = h * w;
  const a02 = new Uint8Array(n); for (let i = 0; i < n; i++) a02[i] = alpha[i] > 0.02 ? 1 : 0;
  const covered = I.morph(a02, h, w, 'dilate', 'cross', 3, Math.trunc(padCells * cellPx) + 1);
  const axis = (len) => { const s = new Set(); for (let v = 0; v < len + cellPx; v += cellPx) s.add(Math.min(Math.max(v, 0), len - 1)); return [...s].sort((p, q) => p - q); };
  const xs = axis(w), ys = axis(h), C = xs.length, R = ys.length;
  const inside = new Uint8Array(R * C);
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) inside[r * C + c] = covered[Math.trunc(ys[r]) * w + Math.trunc(xs[c])];
  const used = new Uint8Array(R * C), cells = [];
  for (let r = 0; r < R - 1; r++) for (let c = 0; c < C - 1; c++) {
    if (inside[r * C + c] | inside[(r + 1) * C + c] | inside[r * C + c + 1] | inside[(r + 1) * C + c + 1]) {
      cells.push(r * C + c); used[r * C + c] = used[(r + 1) * C + c] = used[r * C + c + 1] = used[(r + 1) * C + c + 1] = 1;
    }
  }
  const remap = new Int32Array(R * C).fill(-1); let nv = 0;
  for (let i = 0; i < R * C; i++) if (used[i]) remap[i] = nv++;
  const PX = new Float32Array(nv), PY = new Float32Array(nv), Z = new Float32Array(R * C);
  for (let i = 0; i < R * C; i++) if (used[i]) {
    const r = (i / C) | 0, c = i % C, v = remap[i]; PX[v] = xs[c]; PY[v] = ys[r];
    Z[i] = z[Math.trunc(ys[r]) * w + Math.trunc(xs[c])];
  }
  const V0 = new Float32Array(nv * 3), UV0 = new Float32Array(nv * 2);
  for (let v = 0; v < nv; v++) {
    V0[v * 3] = (PX[v] - w / 2) / h; V0[v * 3 + 1] = -(PY[v] - h / 2) / h; V0[v * 3 + 2] = 0;
    UV0[v * 2] = PX[v] / (w - 1); UV0[v * 2 + 1] = PY[v] / (h - 1);
  }
  for (let i = 0; i < R * C; i++) if (used[i]) V0[remap[i] * 3 + 2] = Z[i] * relief;
  const tri = [];
  const ds = cellPx / h;
  // max-filter of alpha for "triangle touches artwork" test
  const k = Math.trunc(cellPx * 3) | 1;
  const amax = I.morph(alpha, h, w, 'dilate', 'rect', k, 1, true);
  const pushTri = (p, q, r) => {
    const zr = Math.max(V0[p * 3 + 2], V0[q * 3 + 2], V0[r * 3 + 2]) - Math.min(V0[p * 3 + 2], V0[q * 3 + 2], V0[r * 3 + 2]);
    if (zr / ds > maxSlope) return;
    const my = Math.min(Math.max(Math.trunc((PY[p] + PY[q] + PY[r]) / 3), 0), h - 1), mx = Math.min(Math.max(Math.trunc((PX[p] + PX[q] + PX[r]) / 3), 0), w - 1);
    if (!(amax[my * w + mx] > 0.02)) return;
    tri.push(p, q, r);
  };
  let n0 = 0;
  for (const ci of cells) {
    const v00 = remap[ci], v10 = remap[ci + C], v01 = remap[ci + 1], v11 = remap[ci + C + 1];
    const d1 = Math.abs(Z[ci] - Z[ci + C + 1]), d2 = Math.abs(Z[ci + C] - Z[ci + 1]);
    if (d2 < d1) { pushTri(v00, v10, v01); pushTri(v01, v10, v11); } else { pushTri(v00, v10, v11); pushTri(v00, v11, v01); }
    n0 += 2;
  }
  let Tr = Uint32Array.from(tri);
  // orientation: majority of normals must face +z
  let pos = 0, neg = 0;
  for (let t = 0; t < Tr.length; t += 3) {
    const a = Tr[t], b = Tr[t + 1], c = Tr[t + 2];
    const nz = (V0[b * 3] - V0[a * 3]) * (V0[c * 3 + 1] - V0[a * 3 + 1]) - (V0[b * 3 + 1] - V0[a * 3 + 1]) * (V0[c * 3] - V0[a * 3]);
    if (nz > 0) pos++; else if (nz < 0) neg++;
  }
  if (neg > pos) for (let t = 0; t < Tr.length; t += 3) { const x = Tr[t + 1]; Tr[t + 1] = Tr[t + 2]; Tr[t + 2] = x; }
  // compact
  const newid = new Int32Array(nv).fill(-1); let m = 0;
  for (let t = 0; t < Tr.length; t++) if (newid[Tr[t]] < 0) newid[Tr[t]] = -2;
  for (let v = 0; v < nv; v++) if (newid[v] === -2) newid[v] = m++;
  const V = new Float32Array(m * 3), UV = new Float32Array(m * 2);
  for (let v = 0; v < nv; v++) if (newid[v] >= 0) { const o = newid[v]; V.set(V0.subarray(v * 3, v * 3 + 3), o * 3); UV.set(UV0.subarray(v * 2, v * 2 + 2), o * 2); }
  for (let t = 0; t < Tr.length; t++) Tr[t] = newid[Tr[t]];
  return { V, UV, Tri: Tr, info: { verts: m, tris: Tr.length / 3, culled_steep: n0 - Tr.length / 3 } };
}

export function cliffMasks(z, alpha, h, w, relief, cellPx, maxSlope, bandWorld = 0.035, minStep = 0.012) {
  const n = h * w, c = Math.max(1, Math.round(cellPx));
  const zc = new Float32Array(n); for (let i = 0; i < n; i++) zc[i] = z[i] * relief;
  const a3 = new Uint8Array(n); for (let i = 0; i < n; i++) a3[i] = alpha[i] > 0.3 ? 1 : 0;
  const inner = I.morph(a3, h, w, 'erode', 'cross', 3, 2);
  let cl = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; const dx = x >= c ? Math.abs(zc[i] - zc[i - c]) : 0, dy = y >= c ? Math.abs(zc[i] - zc[i - c * w]) : 0;
    cl[i] = (Math.max(dx, dy) / (c / h) > maxSlope && inner[i]) ? 1 : 0;
  }
  cl = I.morph(cl, h, w, 'dilate', 'cross', 3, 1);
  const cl2 = cl.slice();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x;   // np.roll semantic (wraps)
    if (cl[y * w + ((x - c + w) % w)] || cl[((y - c + h) % h) * w + x]) cl2[i] = 1; }
  for (let i = 0; i < n; i++) cl2[i] = cl2[i] && inner[i] ? 1 : 0;
  const B = Math.max(3, Math.round(bandWorld * h));
  const src = new Float32Array(n); for (let i = 0; i < n; i++) src[i] = alpha[i] > 0.5 ? zc[i] : 1e3;
  let zmin = I.morph(src, h, w, 'erode', 'ellipse', 2 * B + 1, 1, true);
  for (let i = 0; i < n; i++) if (zmin[i] > 1e2) zmin[i] = zc[i];
  const near0 = new Uint8Array(n); for (let i = 0; i < n; i++) near0[i] = ((zc[i] - zmin[i]) > minStep && alpha[i] > 0.05) ? 1 : 0;
  const nearCl = I.morph(cl2, h, w, 'dilate', 'cross', 3, B);
  const near = new Uint8Array(n); for (let i = 0; i < n; i++) near[i] = near0[i] && nearCl[i] ? 1 : 0;
  const zfar = new Float32Array(n); for (let i = 0; i < n; i++) zfar[i] = zmin[i] / relief;
  return { cliff: cl2, near, zfar };
}

/** Foreground relief + inpainted background layer behind depth cliffs. upRGBA = {data,w,h} (the upscaled texture). */
export function buildLayers(up, z, alpha, h, w, { cellPx = 3, relief = 0.115, maxSlope = 3.2, bandWorld = 0.035, behind = true } = {}) {
  const fg = buildRelief(z, alpha, h, w, cellPx, relief, maxSlope);
  const info = { ...fg.info };
  if (!behind) return { fg, bg: null, info };
  const { near, zfar } = cliffMasks(z, alpha, h, w, relief, cellPx, maxSlope, bandWorld);
  let nn = 0; for (let i = 0; i < near.length; i++) nn += near[i];
  info.band_px_frac = +(nn / near.length).toFixed(4);
  if (nn < 50) return { fg, bg: null, info };
  const H = up.h, W = up.w;
  let m = I.resizeU8(near, h, w, 1, H, W, 'nearest');
  m = I.morph(m, H, W, 'dilate', 'rect', 5, 1);
  const rgb = new Uint8Array(H * W * 3); for (let i = 0; i < H * W; i++) { rgb[i * 3] = up.data[i * 4]; rgb[i * 3 + 1] = up.data[i * 4 + 1]; rgb[i * 3 + 2] = up.data[i * 4 + 2]; }
  const inp = I.inpaintTelea(rgb, m, H, W, 7);
  const grow = I.morph(m, H, W, 'dilate', 'rect', 9, 1); const gf = new Float32Array(H * W); for (let i = 0; i < gf.length; i++) gf[i] = grow[i];
  const aBg = I.gaussian(gf, H, W, 2.0); for (let i = 0; i < aBg.length; i++) aBg[i] *= up.data[i * 4 + 3] / 255;
  const bgData = new Uint8Array(H * W * 4);
  for (let i = 0; i < H * W; i++) { bgData[i * 4] = inp[i * 3]; bgData[i * 4 + 1] = inp[i * 3 + 1]; bgData[i * 4 + 2] = inp[i * 3 + 2]; bgData[i * 4 + 3] = Math.trunc(Math.min(1, Math.max(0, aBg[i])) * 255 + 0.5); }
  const n = h * w;
  let zb = new Float32Array(n); for (let i = 0; i < n; i++) zb[i] = near[i] ? zfar[i] : z[i];
  zb = I.gaussian(zb, h, w, Math.max(1, 0.004 * h)); for (let i = 0; i < n; i++) zb[i] = Math.min(z[i], zb[i]);
  const nd = I.morph(near, h, w, 'dilate', 'cross', 3, 6); for (let i = 0; i < n; i++) if (!nd[i]) zb[i] = z[i];
  const bandAlpha = I.resizeF32(aBg, H, W, h, w, 'area');
  const bg = buildRelief(zb, bandAlpha, h, w, cellPx, relief, 1e9);
  for (let v = 0; v < bg.V.length / 3; v++) bg.V[v * 3 + 2] -= 0.004;
  info.bg_tris = bg.info.tris;
  return { fg, bg: { ...bg, rgba: { data: bgData, w: W, h: H } }, info };
}

/** Make the torso:head depth ratio identical across the expressions of one character. */
export function harmonizeDepth(zs, alphas, h, w) {
  const stats = zs.map((z, k) => {
    const a = alphas[k]; let top = h, bot = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[y * w + x] > 0.5) { if (y < top) top = y; if (y > bot) bot = y; }
    const H = bot - top, v = [];
    for (let y = top + Math.trunc(0.7 * H); y <= bot; y++) for (let x = 0; x < w; x++) if (a[y * w + x] > 0.5) v.push(z[y * w + x]);
    return { top, H, r: v.length > 50 ? I.median(v) : 1.0 };
  });
  const target = I.median(stats.map(s => s.r));
  const out = zs.map((z, k) => {
    const { top, H, r } = stats[k]; const f = Math.min(1.25, Math.max(0.75, target / Math.max(r, 1e-3)));
    const o = new Float32Array(z.length);
    for (let y = 0; y < h; y++) {
      const t = Math.min(1, Math.max(0, (y - (top + 0.4 * H)) / (0.3 * H))), wt = t * t * (3 - 2 * t), s = 1 + (f - 1) * wt;
      for (let x = 0; x < w; x++) o[y * w + x] = z[y * w + x] * s;
    }
    return o;
  });
  return { zs: out, target };
}
