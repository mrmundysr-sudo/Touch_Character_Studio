// Node unit tests (no browser).  Run:  node app/tests/unit.mjs
import { createRequire } from 'module'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url'; import crypto from 'crypto';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '../..'), require = createRequire(import.meta.url);
import * as I from '../src/core/imgops.js'; import { encodePNG, decodePNG } from '../src/core/png.js'; import { writeGLB } from '../src/core/glb.js';
import { readMetadata, buildMetadata, SCHEMA_VERSION, EXPRESSIONS } from '../src/core/metadata.js'; import * as R from '../src/core/relief.js'; import * as Models from '../src/core/models.js';
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
let cv = require('../vendor/opencv/opencv.js'); if (cv instanceof Promise) cv = await cv; else if (!cv.Mat) await new Promise(r => { cv.onRuntimeInitialized = r; }); I.setCV(cv);
const glbJson = (p) => { const b = fs.readFileSync(p); const jl = b.readUInt32LE(12); return JSON.parse(b.subarray(20, 20 + jl).toString()); };

// --- PNG: lossless round trip incl. colour under alpha=0 (the reason we do not use canvas)
{ const w = 37, h = 29, px = new Uint8Array(w * h * 4); for (let i = 0; i < px.length; i++) px[i] = (i * 31 + (i >> 3)) & 255; for (let i = 0; i < w * h; i += 5) px[i * 4 + 3] = 0;
  const png = await encodePNG(px, w, h), d = await decodePNG(png); ok(d && d.w === w && d.h === h && Buffer.compare(Buffer.from(d.data), Buffer.from(px)) === 0, 'PNG encode→decode is bit-exact (colour kept under alpha 0)');
  const py = process.env.PY || 'python3'; fs.writeFileSync('/tmp/_tc.png', png); const r = require('child_process').spawnSync(py, ['-c', "from PIL import Image;import numpy as np;a=np.array(Image.open('/tmp/_tc.png').convert('RGBA'));print(a.shape)"]); ok(r.status === 0 && r.stdout.toString().includes('(29, 37, 4)'), 'PNG output opens in an independent decoder (PIL)'); }
// --- SHA-256 fallback equals WebCrypto (used on insecure LAN pages)
{ const g = globalThis.crypto; const data = crypto.randomBytes(100003); const want = crypto.createHash('sha256').update(data).digest('hex');
  Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true }); const got = await Models.sha256Hex(data.buffer.slice(data.byteOffset, data.byteOffset + data.length)); Object.defineProperty(globalThis, 'crypto', { value: g, configurable: true }); ok(got === want, 'SHA-256 JS fallback matches'); }
// --- image ops vs known results
{ const h = 8, w = 8, seed = new Uint8Array(h * w); seed[0] = 1; seed[63] = 1; const idx = I.nearestIdx(seed, h, w); ok(idx[1] === 0 && idx[62] === 63 && idx[27] === 0, 'nearestIdx picks nearest seed');
  const m = new Uint8Array(h * w); m[9] = m[10] = m[17] = 1; const c = I.components(m, h, w); ok(c.n === 1 && c.sizes[1] === 3, 'connected components (4-conn)'); }
// --- colour bleed: transparent pixels take nearest opaque colour
{ const w = 6, h = 1, px = new Uint8Array(w * 4); for (let i = 0; i < w; i++) { px.set(i < 3 ? [200, 10, 10, 255] : [0, 0, 0, 0], i * 4); } const o = R.colorBleed(px, h, w); ok(o[5 * 3] === 200 && o[5 * 3 + 1] === 10, 'colorBleed fills transparent pixels with edge colour'); }
// --- GLB writer: structure + morph targets
{ const V = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), UV = new Float32Array([0, 0, 1, 0, 0, 1]), Tri = new Uint32Array([0, 1, 2]), png = await encodePNG(new Uint8Array(4 * 4 * 4).fill(255), 4, 4);
  const glb = writeGLB([{ name: 'A', V, UV, Tri, png, behind: { V, UV, Tri, png }, nodeExtras: { k: 1 } }, { name: 'B', V, UV, Tri, png, morphs: { m1: new Float32Array(9) } }], { assetExtras: { touch: buildMetadata({ kind: 'strip' }) } });
  fs.writeFileSync('/tmp/_tc.glb', glb); const j = glbJson('/tmp/_tc.glb'); ok(j.meshes[0].primitives.length === 2 && j.materials[0].alphaMode === 'MASK' && j.materials[1].alphaMode === 'BLEND', 'behind primitive first (MASK), front BLEND');
  ok(j.meshes[1].primitives[0].targets.length === 1 && j.meshes[1].extras.targetNames[0] === 'm1', 'morph targets written with names'); ok(j.extensionsUsed.length === 1 && !j.extensionsRequired, 'only KHR_materials_unlit, not required');
  const r = require('child_process').spawnSync('node', [path.join(here, '../tools/validate_glb.js'), '/tmp/_tc.glb'], { cwd: path.join(here, '../tools') }); ok(r.status === 0, 'Khronos validator accepts writer output: ' + r.stdout.toString().trim().split('\n')[0].replace('/tmp/_tc.glb: ', '')); }
// --- metadata: current, legacy upgrade, newer-major and unknown-required handling
{ const cur = buildMetadata({ kind: 'strip' }); ok(cur.version.major === SCHEMA_VERSION.major && cur.parts.length === 0 && cur.rig === null && cur.actions.length === 0 && cur.attachments.length === 0, 'reserved keys exist in v2 (parts/rig/attachments/actions)');
  const m = readMetadata({ asset: { extras: { touch: cur } }, nodes: [] }); ok(!m.legacy && m.warnings.length === 0, 'current metadata read without warnings');
  const newer = readMetadata({ asset: { extras: { touch: { ...cur, version: { major: 3, minor: 0 } } } }, nodes: [] }); ok(newer.warnings.length === 1, 'newer major version → warning, still readable');
  const req = readMetadata({ asset: { extras: { touch: { ...cur, features: { used: [], required: ['rig'] } } } }, nodes: [] }); ok(/rig/.test(req.warnings[0] || ''), 'unknown required feature → warning, base poses still shown');
  const fut = readMetadata({ asset: { extras: { touch: { ...cur, version: { major: 2, minor: 7 }, brand_new_key: { x: 1 } } } }, nodes: [] }); ok(!fut.legacy && fut.warnings.length === 0 && fut.brand_new_key.x === 1, 'newer minor with unknown keys is accepted unchanged');
  for (const [file, want] of [['docs/samples/strip4_character_poses.glb', 'touch-1'], ['docs/samples/strip4_phase1b.glb', 'touch-1b'], ['docs/samples/astronaut_character.glb', 'touch-1']]) {
    const p = path.join(root, file); if (!fs.existsSync(p)) { ok(false, 'fixture missing ' + file); continue; } const j = glbJson(p), l = readMetadata(j);
    ok(l.legacy && l.generator.upgraded_from === want, `legacy fixture ${path.basename(file)} → upgraded in memory (${want}), kind=${l.source.kind}, poses=${l.poses.length}`);
    if (l.source.kind === 'strip') ok(l.poses.length === 5 && l.poses[0].id === EXPRESSIONS[0], '  5 poses recovered'); } }
// --- Touch package (.touchcharacter): zip validity, frame fitting, v1 compatibility
{ const tp = await import('../src/core/touchpkg.js'); const zlib = require('child_process');
  ok(tp.crc32(new TextEncoder().encode('123456789')) === 0xcbf43926, 'CRC-32 matches the standard check value');
  const src = new Uint8Array(100 * 200 * 4); for (let i = 0; i < 100 * 200; i++) { src[i * 4] = 200; src[i * 4 + 1] = 50; src[i * 4 + 2] = 10; src[i * 4 + 3] = i % 100 < 50 ? 255 : 0; }
  const fr = tp.fitFrame(src, 100, 200); ok(fr.length === 480 * 800 * 4, 'frame is 480x800 RGBA');
  const px = (x, y) => fr.subarray((y * 480 + x) * 4, (y * 480 + x) * 4 + 4);
  ok(px(100, 799)[3] === 255 && px(100, 799)[0] === 200, 'opaque pixel keeps its colour, bottom row filled (bottom aligned)'); ok(px(10, 400)[3] === 0, 'outside the character stays transparent');
  ok(px(200, 400)[3] === 255 && px(300, 400)[3] === 0 && px(20, 400)[3] === 0, 'character is horizontally centred; transparent half stays transparent');
  const g = tp.parseGLB(fs.readFileSync(path.join(root, 'docs/samples/strip4_phase1b.glb'))); ok(g.json.nodes.length >= 5, 'parseGLB reads a Phase 1B file');
  const ft = tp.frontTextures(new Uint8Array(fs.readFileSync(path.join(root, 'docs/samples/strip4_phase1b.glb')))); ok(ft.distinct && tp.TC_EXPR.every(e => ft.png[e]?.length > 1000), 'five distinct front textures found (legacy file)');
  const z = await tp.zipStore([{ name: 'a.txt', data: new TextEncoder().encode('hello') }, { name: 'b.bin', data: new Uint8Array([1, 2, 3]) }]).arrayBuffer();
  fs.writeFileSync('/tmp/_tc.zip', Buffer.from(z)); const r = zlib.spawnSync('python3', ['-c', "import zipfile;z=zipfile.ZipFile('/tmp/_tc.zip');assert z.testzip() is None;assert z.read('a.txt')==b'hello' and z.read('b.bin')==bytes([1,2,3]);print('ok')"]); ok(r.status === 0, 'zip written by zipStore is a valid zip (Python zipfile reads and CRC-checks it)'); }
// --- full package build (strip fixture): 3D package and 2D-only package
{ const tp = await import('../src/core/touchpkg.js'); const glb = new Uint8Array(fs.readFileSync(path.join(root, 'docs/samples/strip4_phase1b.glb')));
  for (const [inc, label] of [[true, '3D'], [false, '2D-only']]) {
    const r = await tp.buildTouchPackage(glb, { name: 'Unit Test', includeModel: inc }); fs.writeFileSync('/tmp/_pkg.zip', Buffer.from(await r.blob.arrayBuffer()));
    const q = require('child_process').spawnSync('python3', ['-c', `import zipfile,json;z=zipfile.ZipFile('/tmp/_pkg.zip');assert z.testzip() is None;n=set(z.namelist());t=json.loads(z.read('touchchar.json'));assert ('character.glb' in n)==${inc ? 'True' : 'False'};assert (t['model'].get('file')=='character.glb')==${inc ? 'True' : 'False'};assert t['version']['major']==1 and t['features']['required']==[];print('ok')`]);
    ok(q.status === 0, `${label} package is valid (manifest.json + touchchar.json + 5 frames${inc ? ' + character.glb' : ', no model'})`, (q.stderr || '').toString().slice(-150)); } }
console.log(fails ? `\n${fails} FAILED` : '\nall unit tests passed'); process.exit(fails ? 1 : 0);
