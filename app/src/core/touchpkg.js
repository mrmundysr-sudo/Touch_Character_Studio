// Touch Character package (.touchcharacter): a ZIP that is a superset of the Touch Chess v1 package.
//   manifest.json   Touch Chess v1 manifest (read by Touch Chess today)
//   confident.png thinking.png surprised.png victorious.png frustrated.png   480x800 RGBA frames
//   touchchar.json  versioned Touch Character manifest (docs/TOUCH_PACKAGE_FORMAT.md)
//   character.glb   the standard GLB (2.5D layered relief), ignored by readers that only know v1
import { decodePNG, encodePNG } from './png.js';
import { sha256Hex } from './models.js';

export const PKG_FORMAT = 'touch-character-package';
export const PKG_VERSION = { major: 1, minor: 0 };
export const FRAME_W = 480, FRAME_H = 800;
export const TC_EXPR = ['confident', 'thinking', 'surprised', 'victorious', 'frustrated'];
const SEM_TO_TC = { neutral: 'confident', thinking: 'thinking', surprised: 'surprised', victorious: 'victorious', frustrated: 'frustrated' };
const enc = new TextEncoder(), dec = new TextDecoder();

// ---- GLB reading (just enough to pull the front texture of each pose)
export function parseGLB(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB');
  const jl = dv.getUint32(12, true); const json = JSON.parse(dec.decode(u8.subarray(20, 20 + jl)));
  const bo = 20 + jl; const bin = u8.subarray(bo + 8, bo + 8 + dv.getUint32(bo, true));
  return { json, bin };
}
function imageBytes(g, matIdx) {
  const m = g.json.materials[matIdx], tex = g.json.textures[m.pbrMetallicRoughness.baseColorTexture.index], im = g.json.images[tex.source], bv = g.json.bufferViews[im.bufferView];
  return g.bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
}
/** Front-layer PNG bytes per Touch expression id. Photo characters (one node, morphs) give the same image for every expression. */
export function frontTextures(glb) {
  const g = parseGLB(glb), out = {}; let distinct = false;
  const poseNodes = g.json.nodes.filter(n => /^\d\d_/.test(n.name || ''));
  const poseMeta = g.json.asset?.extras?.touch?.poses || [];
  if (poseNodes.length >= 5) {
    distinct = true;
    for (const n of poseNodes) {
      const sem = poseMeta.find(p => p.node === n.name)?.semantic || ({ '01': 'neutral', '02': 'thinking', '03': 'surprised', '04': 'victorious', '05': 'frustrated' })[n.name.slice(0, 2)];
      const prims = g.json.meshes[n.mesh].primitives; out[SEM_TO_TC[sem]] = imageBytes(g, prims[prims.length - 1].material);
    }
  } else {
    const prims = g.json.meshes[0].primitives; const b = imageBytes(g, prims[prims.length - 1].material); for (const e of TC_EXPR) out[e] = b;
  }
  for (const e of TC_EXPR) if (!out[e]) throw new Error('missing pose ' + e);
  return { png: out, distinct, meta: g.json.asset?.extras?.touch || null };
}

// ---- resize (separable Lanczos-3 on premultiplied alpha, so transparent pixels never bleed colour)
function lanczos(x) { if (x === 0) return 1; if (Math.abs(x) >= 3) return 0; const p = Math.PI * x; return 3 * Math.sin(p) * Math.sin(p / 3) / (p * p); }
function axis(n, N) {
  const s = N / n, sup = s < 1 ? 3 / s : 3, taps = [];
  for (let i = 0; i < N; i++) {
    const c = (i + 0.5) / s - 0.5, lo = Math.max(0, Math.ceil(c - sup)), hi = Math.min(n - 1, Math.floor(c + sup)), w = []; let sum = 0;
    for (let k = lo; k <= hi; k++) { const v = lanczos((k - c) * Math.min(1, s)); w.push(v); sum += v; }
    taps.push({ lo, w: w.map(v => v / (sum || 1)) });
  } return taps;
}
export function resizeRGBA(src, w, h, W, H) {
  const px = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { const a = src[i * 4 + 3] / 255; px[i * 4] = src[i * 4] * a; px[i * 4 + 1] = src[i * 4 + 1] * a; px[i * 4 + 2] = src[i * 4 + 2] * a; px[i * 4 + 3] = a * 255; }
  const tx = axis(w, W), ty = axis(h, H), mid = new Float32Array(W * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) { const t = tx[x]; for (let c = 0; c < 4; c++) { let s = 0; for (let k = 0; k < t.w.length; k++) s += px[(y * w + t.lo + k) * 4 + c] * t.w[k]; mid[(y * W + x) * 4 + c] = s; } }
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) { const t = ty[y]; for (let x = 0; x < W; x++) {
    const v = [0, 0, 0, 0]; for (let c = 0; c < 4; c++) { let s = 0; for (let k = 0; k < t.w.length; k++) s += mid[((t.lo + k) * W + x) * 4 + c] * t.w[k]; v[c] = s; }
    const a = Math.min(255, Math.max(0, v[3])), o = (y * W + x) * 4;
    if (a > 0.5) { const f = 255 / a; for (let c = 0; c < 3; c++) out[o + c] = Math.min(255, Math.max(0, Math.round(v[c] * f))); out[o + 3] = Math.round(a); }
  } }
  return out;
}
/** Fit an RGBA panel into the 480x800 frame: aspect-preserving, bottom-centred (same rule as Touch Chess's editor). */
export function fitFrame(rgba, w, h, scale) {
  const fit = scale ?? Math.min(FRAME_W / w, FRAME_H / h), nw = Math.max(1, Math.round(w * fit)), nh = Math.max(1, Math.round(h * fit));
  const r = resizeRGBA(rgba, w, h, nw, nh), out = new Uint8Array(FRAME_W * FRAME_H * 4), ox = Math.floor((FRAME_W - nw) / 2), oy = FRAME_H - nh;
  for (let y = 0; y < nh; y++) { const yy = y + oy; if (yy < 0 || yy >= FRAME_H) continue; for (let x = 0; x < nw; x++) { const xx = x + ox; if (xx < 0 || xx >= FRAME_W) continue; const s = (y * nw + x) * 4, d = (yy * FRAME_W + xx) * 4; out[d] = r[s]; out[d + 1] = r[s + 1]; out[d + 2] = r[s + 2]; out[d + 3] = r[s + 3]; } }
  return out;
}

// ---- ZIP (store, no compression; PNG/GLB do not compress)
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export function zipStore(files) {   // files: [{name, data:Uint8Array}]
  const loc = [], cen = []; let off = 0;
  for (const f of files) {
    const nm = enc.encode(f.name), crc = crc32(f.data), n = f.data.length;
    const lh = new Uint8Array(30 + nm.length), d = new DataView(lh.buffer);
    d.setUint32(0, 0x04034b50, true); d.setUint16(4, 20, true); d.setUint16(6, 0x0800, true); d.setUint16(8, 0, true); d.setUint16(10, 0, true); d.setUint16(12, 0x21, true);
    d.setUint32(14, crc, true); d.setUint32(18, n, true); d.setUint32(22, n, true); d.setUint16(26, nm.length, true); lh.set(nm, 30);
    const ch = new Uint8Array(46 + nm.length), c = new DataView(ch.buffer);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(12, 0, true); c.setUint16(14, 0x21, true);
    c.setUint32(16, crc, true); c.setUint32(20, n, true); c.setUint32(24, n, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true); ch.set(nm, 46);
    loc.push(lh, f.data); cen.push(ch); off += lh.length + n;
  }
  const csz = cen.reduce((s, x) => s + x.length, 0), end = new Uint8Array(22), e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csz, true); e.setUint32(16, off, true);
  return new Blob([...loc, ...cen, end], { type: 'application/zip' });
}

const slug = (s) => (s || 'character').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'character';

/** Build the package for a character GLB (Uint8Array). Returns {blob, filename, info}. */
export async function buildTouchPackage(glb, { name = 'My character', progress = () => {}, includeModel = true } = {}) {
  const fr = frontTextures(glb); const frames = {}; let scale = null, i = 0;
  const cache = new Map();
  for (const e of TC_EXPR) {
    progress(`Frame ${++i}/5: ${e}`);
    const bytes = fr.png[e]; let dpng = cache.get(bytes);
    if (!dpng) { const d = await decodePNG(bytes); if (!d) throw new Error('Unsupported texture encoding'); dpng = d; cache.set(bytes, d); }
    if (scale == null) scale = Math.min(FRAME_W / dpng.w, FRAME_H / dpng.h);   // one scale for all poses: no size jumps between expressions
    const f = fitFrame(dpng.data, dpng.w, dpng.h, scale); frames[e] = await encodePNG(f, FRAME_W, FRAME_H);
  }
  const nm = (name || 'My character').trim().slice(0, 32) || 'My character', id = slug(nm) + '-' + Date.now().toString(36);
  const glbHash = await sha256Hex(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength));
  const v1 = { version: 1, id, name: nm, description: 'Made with Touch Character Studio', builtin: false, frame_size: [FRAME_W, FRAME_H],
    expressions: Object.fromEntries(TC_EXPR.map(e => [e, e + '.png'])), offsets: Object.fromEntries(TC_EXPR.map(e => [e, [0, 0]])), scales: Object.fromEntries(TC_EXPR.map(e => [e, 1.0])) };
  const tc = {
    format: PKG_FORMAT, version: { ...PKG_VERSION }, id, name: nm, created: new Date().toISOString(),
    generator: { app: 'Touch Character Studio', app_version: fr.meta?.generator?.app_version || null, character_schema: fr.meta ? `${fr.meta.schema}/${fr.meta.version?.major}.${fr.meta.version?.minor}` : 'touch-character/legacy' },
    expressions: TC_EXPR, frames: { size: [FRAME_W, FRAME_H], anchor: 'bottom_center', files: Object.fromEntries(TC_EXPR.map(e => [e, e + '.png'])), distinct_per_expression: fr.distinct },
    model: !includeModel ? {} : { file: 'character.glb', format: 'glTF 2.0 binary', sha256: glbHash, bytes: glb.byteLength, view_limit_deg: fr.meta?.view?.recommended_limit_deg ?? 35, pose_nodes: fr.distinct ? (fr.meta?.poses || []).map(p => ({ expression: SEM_TO_TC[p.semantic], node: p.node })) : [] },
    features: { used: fr.meta?.features?.used || [], required: [] },
    reserved: { parts: [], rig: null, attachments: [], actions: [] },
  };
  const files = [{ name: 'manifest.json', data: enc.encode(JSON.stringify(v1, null, 1)) }, { name: 'touchchar.json', data: enc.encode(JSON.stringify(tc, null, 1)) }];
  for (const e of TC_EXPR) files.push({ name: e + '.png', data: frames[e] });
  if (includeModel) files.push({ name: 'character.glb', data: glb });
  return { blob: zipStore(files), filename: `${slug(nm)}.touchcharacter`, info: tc };
}
