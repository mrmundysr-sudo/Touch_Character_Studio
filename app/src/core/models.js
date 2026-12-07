// Model manager: downloads (once) or imports the open-weight models, verifies SHA-256, stores them in Cache Storage.
// Nothing is uploaded anywhere; after installation the app works fully offline.  Works in pages and workers.
const HF = 'https://huggingface.co/';
export const MODELS = {
  depth: { file: 'depth_small_fp32.onnx', bytes: 99060839, sha256: 'afb6a5c28f3b6bf1618c6e43f02073ef9dfdc70e937502d51603e57b0a1df10c', needed_for: ['strip', 'photo'],
    label: 'Depth (Depth Anything V2 Small, Apache-2.0)', urls: ['models/depth_small_fp32.onnx', HF + 'onnx-community/depth-anything-v2-small/resolve/main/onnx/model.onnx'] },
  matte_person: { file: 'u2net_human_seg.onnx', bytes: 175997641, sha256: '01eb6a29a5c4d8edb30b56adad9bb3a2a0535338e480724a213e0acfd2d1c73c', needed_for: ['photo'],
    label: 'Person cut-out (U²-Net human segmentation, Apache-2.0 code)', license_status: 'weights provenance unconfirmed: not hosted by the Studio (docs/MODEL_LICENSING.md)', urls: ['models/u2net_human_seg.onnx', HF + 'skillsafe-ai/u2net-human-seg/resolve/main/u2net_human_seg.onnx', HF + 'daniellew77/u2net_human_seg/resolve/main/u2net_human_seg.onnx'] },
  matte_object: { file: 'isnet-general-use.onnx', bytes: 178648008, sha256: '60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a', needed_for: ['photo'], optional: true,
    label: 'Background-object remover (IS-Net general use, Apache-2.0 code)', urls: ['models/isnet-general-use.onnx'], license_status: 'unconfirmed: import-only, never hosted or auto-downloaded (docs/MODEL_LICENSING.md)' },
  face: { file: 'face_landmarker.task', bytes: 3758596, sha256: '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff', needed_for: ['photo'],
    label: 'Face landmarks (MediaPipe Face Landmarker, Apache-2.0)', urls: ['models/face_landmarker.task', HF + 'litert-community/MediaPipe-FaceLandmarker/resolve/main/face_landmarker.task'] },
};
// Storage: IndexedDB (works in insecure LAN-test contexts too, unlike Cache Storage / crypto.subtle).
const DB = 'tc-models', STORE = 'files';
function db() { return new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function tx(mode, fn) { const d = await db(); return new Promise((res, rej) => { const t = d.transaction(STORE, mode), q = fn(t.objectStore(STORE)); t.oncomplete = () => { d.close(); res(q?.result); }; t.onerror = () => { d.close(); rej(t.error); }; t.onabort = () => { d.close(); rej(t.error || new Error('storage aborted (quota?)')); }; }); }
const fileKey = (name) => MODELS[name].file;

// SHA-256 (streaming-free, small).  crypto.subtle only exists in secure contexts; the fallback keeps LAN testing working.
function sha256Js(u8) {
  const K = new Uint32Array(64); { let n = 2, c = 0; while (c < 64) { let p = true; for (let i = 2; i * i <= n; i++) if (n % i === 0) { p = false; break; } if (p) { K[c++] = (Math.cbrt(n) % 1) * 4294967296 | 0; } n++; } }
  const H = new Uint32Array(8); { let n = 2, c = 0; while (c < 8) { let p = true; for (let i = 2; i * i <= n; i++) if (n % i === 0) { p = false; break; } if (p) { H[c++] = (Math.sqrt(n) % 1) * 4294967296 | 0; } n++; } }
  const len = u8.length, padded = new Uint8Array(((len + 9 + 63) >> 6) << 6); padded.set(u8); padded[len] = 0x80;
  const dv = new DataView(padded.buffer); dv.setUint32(padded.length - 8, Math.floor(len / 536870912)); dv.setUint32(padded.length - 4, (len << 3) >>> 0);
  const w = new Uint32Array(64), rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) { const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0; }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) { const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25), ch = (e & f) ^ (~e & g), t1 = (h + S1 + ch + K[i] + w[i]) | 0, S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22), mj = (a & b) ^ (a & c) ^ (b & c), t2 = (S0 + mj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0; }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return [...H].map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
}
export async function sha256Hex(buf) {
  if (globalThis.crypto?.subtle) { const d = await crypto.subtle.digest('SHA-256', buf); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join(''); }
  return sha256Js(new Uint8Array(buf));
}

export async function status() {
  const out = {}; let keys = []; try { keys = await tx('readonly', s => s.getAllKeys()); } catch { /* storage unavailable */ }
  for (const [n, m] of Object.entries(MODELS)) out[n] = { ...m, installed: keys.includes(m.file) };
  return out;
}
export async function getBuffer(name) {
  const b = await tx('readonly', s => s.get(fileKey(name))); if (!b) throw new Error(`Model not installed: ${MODELS[name].label}`);
  return b.arrayBuffer();
}
export async function remove(name) { await tx('readwrite', s => s.delete(fileKey(name))); }
async function store(name, buf) { await tx('readwrite', s => s.put(new Blob([buf], { type: 'application/octet-stream' }), fileKey(name))); }

async function fetchWithProgress(url, total, onBytes, signal) {
  const r = await fetch(url, { signal, mode: url.startsWith('http') ? 'cors' : 'same-origin' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const ct = r.headers.get('content-type') || ''; if (ct.includes('text/html')) throw new Error('not a model file');
  const len = +r.headers.get('content-length') || total; const buf = new Uint8Array(len); let got = 0; const rd = r.body.getReader();
  for (;;) { const { done, value } = await rd.read(); if (done) break; if (got + value.length > buf.length) throw new Error('longer than expected'); buf.set(value, got); got += value.length; onBytes(got, len); }
  if (got !== len) throw new Error('truncated download'); return buf.buffer;
}
/** Download one model (tries each source in order), verify size + SHA-256, store. */
export async function install(name, onProgress = () => {}, signal) {
  const m = MODELS[name]; let lastErr = null;
  for (const u of m.urls) {
    try {
      const buf = await fetchWithProgress(u, m.bytes, (g, t) => onProgress(g / t, u), signal);
      if (buf.byteLength !== m.bytes) throw new Error('wrong size');
      if (await sha256Hex(buf) !== m.sha256) throw new Error('checksum mismatch');
      await store(name, buf); return u;
    } catch (e) { if (e.name === 'AbortError') throw e; lastErr = e; }
  }
  throw new Error(`Could not download "${m.label}" (${lastErr?.message || 'unknown'}). Use "Import model files" instead.`);
}
/** Import a user-supplied file; identified by checksum, not by name. Returns the model name or null. */
export async function importFile(file) {
  const buf = await file.arrayBuffer(); const h = await sha256Hex(buf);
  const hit = Object.entries(MODELS).find(([, m]) => m.sha256 === h); if (!hit) return null;
  await store(hit[0], buf); return hit[0];
}
