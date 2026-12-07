// Node harness: runs the browser pipeline code (WASM ONNX Runtime + OpenCV.js) headless and writes a GLB.
// usage: node tests/node_strip.mjs strip.png out.glb models/depth_small_fp32.onnx
import { createRequire } from 'module'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url)); const require = createRequire(import.meta.url);
import * as I from '../src/core/imgops.js'; import { decodePNG } from '../src/core/png.js'; import { createStrip } from '../src/core/strip.js'; import { makeDepthFn } from '../src/core/depth.js';
const [,, inp, out, modelPath] = process.argv;
let cv = require('../vendor/opencv/opencv.js'); if (cv instanceof Promise) cv = await cv; else if (!cv.Mat) await new Promise(r => { cv.onRuntimeInitialized = r; });
I.setCV(cv);
const ort = await import('../vendor/ort/ort.wasm.min.mjs');
ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = path.join(here, '../vendor/ort/') ;
const sess = await ort.InferenceSession.create(fs.readFileSync(modelPath), { executionProviders: ['wasm'] });
const img = await decodePNG(new Uint8Array(fs.readFileSync(inp)));
const t0 = Date.now();
const r = await createStrip(img, { depthFn: makeDepthFn(ort, sess), progress: (f, m) => process.stderr.write(`\r${(f * 100) | 0}% ${m}      `), memory: () => ({ rss: process.memoryUsage().rss >> 20 }) });
fs.writeFileSync(out, r.glb);
console.error(`\ntotal ${(Date.now() - t0) / 1000}s, glb ${(r.glb.length / 1e6).toFixed(1)} MB`);
console.log(JSON.stringify(r.report, null, 1));
