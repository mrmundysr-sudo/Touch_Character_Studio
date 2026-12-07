/* Touch Character Studio - processing worker (classic worker; ES modules are loaded with import()).
 * Everything runs on-device: OpenCV.js + ONNX Runtime Web (WASM) + MediaPipe tasks (WASM).  No network access is used
 * here; models come from Cache Storage (see core/models.js). */
'use strict';
importScripts('../vendor/opencv/opencv.js');
const BASE = new URL('../', self.location.href).href;
let mods = null, cvReady = null, ort = null, cancelled = false;

async function init() {
  if (mods) return mods;
  const m = {}; const imp = (p) => import(new URL(p, self.location.href).href);
  [m.I, m.png, m.strip, m.photo, m.models, m.depth, m.matte, m.meta] = await Promise.all([imp('./core/imgops.js'), imp('./core/png.js'), imp('./core/strip.js'), imp('./core/photo.js'), imp('./core/models.js'), imp('./core/depth.js'), imp('./core/matte.js'), imp('./core/metadata.js')]);
  let cv = self.cv; if (cv instanceof Promise) cv = await cv; else if (!cv.Mat) await new Promise(r => { cv.onRuntimeInitialized = r; });
  self.cv = cv; m.I.setCV(cv);
  ort = await imp('../vendor/ort/ort.wasm.min.mjs');
  ort.env.wasm.wasmPaths = BASE + 'vendor/ort/'; ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, self.navigator.hardwareConcurrency || 2) : 1; ort.env.wasm.proxy = false;
  mods = m; return m;
}
const post = (type, data, tr) => self.postMessage({ type, ...data }, tr || []);
const mb = (b) => Math.round(b / 1048576);
function memory() {
  const o = {}; if (self.performance && performance.memory) o.js_heap_mb = mb(performance.memory.usedJSHeapSize);
  if (self.cv && cv.HEAPU8) o.opencv_wasm_mb = mb(cv.HEAPU8.length);
  return o;
}
async function session(name) {
  const buf = await mods.models.getBuffer(name);
  return ort.InferenceSession.create(new Uint8Array(buf), { executionProviders: ['wasm'], graphOptimizationLevel: 'all', enableCpuMemArena: false, enableMemPattern: false });
}
async function loadImage(bytes, type) {
  if (bytes.byteLength > 120 * 1048576) throw new mods.strip.InputError('Image file is larger than 120 MB.');
  let img = null;
  const u8 = new Uint8Array(bytes);
  if (u8[0] === 0x89 && u8[1] === 0x50) { try { img = await mods.png.decodePNG(u8); } catch { img = null; } }
  if (!img) {
    let bmp; try { bmp = await createImageBitmap(new Blob([bytes], { type: type || '' })); } catch { throw new mods.strip.InputError('Cannot read this image. Use PNG, WebP or JPEG.'); }
    if (bmp.width * bmp.height > 80e6) throw new mods.strip.InputError(`Image is too large (${bmp.width}x${bmp.height}); the limit is 80 megapixels.`);
    const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
    const d = x.getImageData(0, 0, bmp.width, bmp.height); img = { data: new Uint8Array(d.data.buffer), w: bmp.width, h: bmp.height }; bmp.close();
  }
  if (img.w * img.h > 80e6) throw new mods.strip.InputError(`Image is too large (${img.w}x${img.h}); the limit is 80 megapixels.`);
  if (Math.min(img.w, img.h) < 128) throw new mods.strip.InputError(`Image too small (${img.w}x${img.h}); need at least 128 px on each side.`);
  return img;
}
let landmarker = null;
async function landmarkFn() {
  const vis = await import(BASE + 'vendor/mediapipe/vision_bundle.mjs');
  const fileset = { wasmLoaderPath: BASE + 'vendor/mediapipe/wasm/vision_wasm_internal.js', wasmBinaryPath: BASE + 'vendor/mediapipe/wasm/vision_wasm_internal.wasm' };
  const buf = new Uint8Array(await mods.models.getBuffer('face'));
  landmarker = await vis.FaceLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetBuffer: buf, delegate: 'CPU' }, outputFaceBlendshapes: true, numFaces: 1, runningMode: 'IMAGE' });
  return async (rgb, h, w) => {
    const rgba = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { rgba[i * 4] = rgb[i * 3]; rgba[i * 4 + 1] = rgb[i * 3 + 1]; rgba[i * 4 + 2] = rgb[i * 3 + 2]; rgba[i * 4 + 3] = 255; }
    const res = landmarker.detect(new ImageData(rgba, w, h)); if (!res.faceLandmarks?.length) return null;
    const lm = new Float32Array(478 * 3); res.faceLandmarks[0].forEach((p, i) => { lm[i * 3] = p.x * w; lm[i * 3 + 1] = p.y * h; lm[i * 3 + 2] = p.z * w; });
    const blend = {}; (res.faceBlendshapes?.[0]?.categories || []).forEach(c => { blend[c.categoryName] = +c.score.toFixed(3); });
    return { lm, blend };
  };
}

async function create({ bytes, mime, kind, options }) {
  cancelled = false; const m = await init(); const t0 = performance.now(); const sessions = [];
  const progress = (f, msg) => post('progress', { fraction: f, message: msg, memory: memory() });
  try {
    progress(0.0, 'Reading image'); const img = await loadImage(bytes, mime);
    const k = kind === 'auto' || !kind ? (img.w / img.h >= 2.2 ? 'strip' : 'photo') : kind;
    const st = await m.models.status(); const need = Object.entries(st).filter(([, v]) => !v.installed && v.needed_for.includes(k) && !v.optional).map(([n]) => n);
    if (need.length) throw new m.strip.InputError('Models not installed: ' + need.join(', '));
    // Sessions are created lazily and (photo path) released right after use, so peak memory is the largest single
    // model rather than the sum of all models.
    const lazy = (name, make, each) => { let s = null; return async (...a) => {
      if (!s) { s = await session(name); sessions.push(s); }
      try { return await make(s)(...a); } finally { if (each) { sessions.splice(sessions.indexOf(s), 1); await s.release(); s = null; } } }; };
    const hooks = { depthFn: lazy('depth', (s) => m.depth.makeDepthFn(ort, s), k !== 'strip'), progress, cancelled: () => cancelled, memory,
      models: Object.fromEntries(Object.entries(st).filter(([n, v]) => v.installed && v.needed_for.includes(k)).map(([n, v]) => [n, { file: v.file, sha256: v.sha256 }])) };
    let res;
    if (k === 'strip') {
      hooks.matteFn = async (tile, h, w) => { // only for opaque strips: person cut-out
        if (!st.matte_person.installed) throw new m.strip.InputError('This strip has no transparent background. Install the "Person cut-out" model, or export the strip with a transparent background.');
        const rgb = new Uint8Array(w * h * 3); for (let i = 0; i < w * h; i++) { rgb[i * 3] = tile[i * 4]; rgb[i * 3 + 1] = tile[i * 4 + 1]; rgb[i * 3 + 2] = tile[i * 4 + 2]; }
        return lazy('matte_person', (s) => m.matte.makeMODNet(ort, s), true)(rgb, h, w); };
      res = await m.strip.createStrip(img, hooks, options || {});
    } else {
      hooks.landmarkFn = await landmarkFn();
      hooks.u2 = lazy('matte_person', (s) => m.matte.makeMODNet(ort, s), true);
      if (st.matte_object.installed) hooks.isnet = lazy('matte_object', (s) => m.matte.makeISNet(ort, s), true);
      res = await m.photo.createPhoto(img, hooks, options || {});
    }
    const total_s = (performance.now() - t0) / 1000;
    res.report.timings = { total_s: +total_s.toFixed(2) }; res.report.input = { w: img.w, h: img.h };
    res.report.memory_end = memory();
    post('done', { kind: k, glb: res.glb.buffer, meta: res.meta, report: res.report }, [res.glb.buffer]);
  } finally { for (const s of sessions) { try { await s.release(); } catch {} } try { landmarker?.close(); } catch {} landmarker = null; }
}

self.onmessage = async (e) => {
  const d = e.data;
  try {
    if (d.type === 'cancel') { cancelled = true; return; }
    if (d.type === 'warmup') { await init(); post('ready', { crossOriginIsolated: self.crossOriginIsolated, threads: ort.env.wasm.numThreads }); return; }
    if (d.type === 'create') await create(d);
  } catch (err) { post('error', { message: err && err.message || String(err), input: err && err.constructor && err.constructor.name === 'InputError', stack: String(err && err.stack || '') }); }
};
