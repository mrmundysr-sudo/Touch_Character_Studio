// Strip (five expressions) -> GLB.  Port of prototype/touch_pipeline.create_strip (Phase 1B).
import * as R from './relief.js';
import { encodePNG } from './png.js';
import { writeGLB } from './glb.js';
import { buildMetadata, EXPRESSIONS } from './metadata.js';

export class InputError extends Error {}
export const DEFAULTS = { textureHeight: 1800, cellPx: 3.0, relief: 0.115 };

function crop(rgba, W, H, x0, w) {
  const out = new Uint8Array(w * H * 4);
  for (let y = 0; y < H; y++) out.set(rgba.subarray((y * W + x0) * 4, (y * W + x0 + w) * 4), y * w * 4);
  return out;
}
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * img: {data:Uint8Array RGBA, w, h}.  hooks: {depthFn, matteFn?, progress?, cancelled?, memory?, models?}
 * Returns {glb:Uint8Array, report}.
 */
export async function createStrip(img, hooks, opts = {}) {
  const o = { ...DEFAULTS, ...opts }, P = hooks.progress || (() => {}), chk = () => { if (hooks.cancelled?.()) throw new InputError('Cancelled'); };
  const tw = Math.trunc(img.w / 5), H = img.h, timings = [], mem = [];
  const sample = (tag) => { if (hooks.memory) { const m = hooks.memory(); if (m) mem.push({ tag, ...m }); } };
  const s = Math.min(4, Math.max(1, o.textureHeight / H));
  const prepared = [];
  sample('start');
  for (let k = 0; k < 5; k++) {
    chk(); const t0 = now(); P(k / 10, `Expression ${k + 1} of 5: reading depth`);
    let tile = crop(img.data, img.w, H, k * tw, tw);
    let opaque = 0; for (let i = 3; i < tile.length; i += 4) if (tile[i] > 127) opaque++;
    if (opaque / (tw * H) > 0.97) {                       // opaque strip: needs a matte
      if (!hooks.matteFn) throw new InputError('This strip has no transparent background and the cut-out model is not installed.');
      const m = await hooks.matteFn(tile, H, tw); for (let i = 0; i < m.length; i++) tile[i * 4 + 3] = Math.round(m[i] * 255);
      opaque = 0; for (let i = 3; i < tile.length; i += 4) if (tile[i] > 127) opaque++;
    }
    if (opaque < 500) throw new InputError(`Panel ${k + 1} looks empty. Is this a 5-panel strip with equal-width panels?`);
    const { z, alpha } = await R.estimateZ(tile, H, tw, hooks.depthFn);
    prepared.push({ name: EXPRESSIONS[k], tile, z, alpha, depth_s: (now() - t0) / 1000 }); sample(`depth_${k + 1}`);
  }
  const { zs, target } = R.harmonizeDepth(prepared.map(p => p.z), prepared.map(p => p.alpha), H, tw);
  const parts = [], per = [];
  for (let k = 0; k < 5; k++) {
    chk(); const p = prepared[k]; P(0.5 + k / 10, `Expression ${k + 1} of 5: building 3D`);
    let t = now(); const up = R.upscaleRGBA(p.tile, H, tw, s); const t_up = (now() - t) / 1000;
    t = now(); const L = R.buildLayers(up, zs[k], p.alpha, H, tw, { cellPx: o.cellPx, relief: o.relief }); const t_mesh = (now() - t) / 1000;
    t = now(); const png = await encodePNG(up.data, up.w, up.h);
    let behind = null; if (L.bg) behind = { V: L.bg.V, UV: L.bg.UV, Tri: L.bg.Tri, png: await encodePNG(L.bg.rgba.data, L.bg.rgba.w, L.bg.rgba.h) };
    parts.push({ name: p.name, V: L.fg.V, UV: L.fg.UV, Tri: L.fg.Tri, png, behind });
    per.push({ expression: p.name, depth_s: +p.depth_s.toFixed(2), upscale_s: +t_up.toFixed(2), mesh_s: +t_mesh.toFixed(2), encode_s: +((now() - t) / 1000).toFixed(2), ...L.info });
    p.tile = null; sample(`pose_${k + 1}`);
  }
  chk(); P(0.95, 'Writing GLB'); const tg = now();
  const meta = buildMetadata({ kind: 'strip', models: hooks.models || {}, pipeline: { texture_scale: +s.toFixed(2), tile_px: [tw, H], torso_depth_ref: +target.toFixed(3) } });
  const glb = writeGLB(parts, { assetExtras: { touch: meta }, generator: `Touch Character Studio ${meta.generator.app_version}` });
  sample('glb');
  return { glb, meta, report: { kind: 'strip', torso_depth_ref: +target.toFixed(3), panels: per, tile_px: [tw, H], texture_scale: +s.toFixed(2), glb_write_s: +((now() - tg) / 1000).toFixed(2), glb_bytes: glb.length, memory: mem } };
}
