// Character viewer (three.js, MIT).  Orbit within a limit, pose switching with the squash transition (no ghosting),
// morph-target expressions for the photo path, frame-time statistics for device testing.
import * as THREE from '../vendor/three/build/three.module.js';
import { GLTFLoader } from '../vendor/three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from '../vendor/three/examples/jsm/controls/OrbitControls.js';
import { readMetadata, VIEW } from './core/metadata.js';

const D2R = Math.PI / 180;
export const SQUASH = (u) => {            // u in [0,1]: anticipation squash of the current pose, swap at 0.45, damped settle
  let sy = 1, sx = 1, rz = 0;
  if (u < 0.45) { const k = Math.sin(u / 0.45 * Math.PI / 2); sy = 1 - 0.028 * k; sx = 1 + 0.014 * k; rz = 0.010 * k; }
  else { const v = (u - 0.45) / 0.55, d = Math.exp(-4 * v) * Math.cos(v * Math.PI * 1.5); sy = 1 + 0.022 * d; sx = 1 - 0.011 * d; rz = -0.008 * d; }
  return { sx, sy, rz };
};

export class CharacterViewer {
  constructor(canvas, opts = {}) {
    this.canvas = canvas; this.opts = { dprCap: 2, antialias: true, ...opts };
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.opts.antialias, preserveDrawingBuffer: !!this.opts.preserve, powerPreference: 'high-performance' });
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x2b2620);
    this.cam = new THREE.PerspectiveCamera(30, 1, 0.5, 12); this.cam.position.set(0, 0, 2.6);
    this.ctl = new OrbitControls(this.cam, canvas); this.ctl.enableDamping = true; this.ctl.enablePan = false; this.ctl.minDistance = 1.6; this.ctl.maxDistance = 4.5;
    this.group = null; this.poses = null; this.morphMesh = null; this.meta = null; this.cur = null; this.anim = null; this.stats = null; this.advanced = false; this.onFrame = null;
    this.setLimit(false); this.resize(); this._loop = this._loop.bind(this); this.renderer.setAnimationLoop(this._loop);
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement || canvas);
  }
  setLimit(advanced) {
    this.advanced = advanced; const az = (advanced ? VIEW.advanced_limit_deg : (this.meta?.view?.recommended_limit_deg ?? VIEW.recommended_limit_deg)) * D2R;
    const pol = (advanced ? 60 : 25) * D2R;
    this.ctl.minAzimuthAngle = -az; this.ctl.maxAzimuthAngle = az; this.ctl.minPolarAngle = Math.PI / 2 - pol; this.ctl.maxPolarAngle = Math.PI / 2 + pol;
    this.ctl.update();
  }
  get angles() { const p = this.cam.position; return { az: Math.atan2(p.x, p.z) / D2R, pol: Math.atan2(p.y, Math.hypot(p.x, p.z)) / D2R }; }
  resize() {
    const el = this.canvas.parentElement || this.canvas, w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, this.opts.dprCap)); this.renderer.setSize(w, h, false);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
  }
  async load(arrayBuffer) {
    const gltf = await new Promise((res, rej) => new GLTFLoader().parse(arrayBuffer, '', res, rej));
    if (this.group) { this.scene.remove(this.group); this.dispose(this.group); }
    this.group = gltf.scene; this.scene.add(this.group); this.meta = readMetadata(gltf.parser.json);
    this.poses = null; this.morphMesh = null; this.cur = null;
    const poseNodes = this.group.children.filter(c => /^\d\d_/.test(c.name));
    this.group.traverse(o => { if (o.isMesh) { if (o.material?.name?.endsWith('_behind')) o.renderOrder = -1;
      if (o.material?.map) o.material.map.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy()); if (o.morphTargetInfluences?.length) this.morphMesh = o; } });
    if (poseNodes.length > 1) { this.poses = poseNodes; this.setPose(poseNodes[0].name, false); }
    else if (this.morphMesh) this.setPose(Object.keys(this.morphMesh.morphTargetDictionary)[0], false);
    // upload every texture now so the first display of each pose does not hitch
    // (careful memory mode: skip the prewarm, textures upload when a pose is first shown; saves GPU memory at the price of one small hitch per pose)
    if (!this.lazyUpload) this.group.traverse(o => { if (o.isMesh && o.material?.map) this.renderer.initTexture(o.material.map); });
    this.setLimit(this.advanced); this.resetView(); this.warnings = this.meta.warnings || [];
    return { meta: this.meta, poses: this.poseNames() };
  }
  poseNames() { return this.poses ? this.poses.map(p => p.name) : this.morphMesh ? Object.keys(this.morphMesh.morphTargetDictionary) : []; }
  dispose(obj) { obj.traverse(o => { if (o.geometry) o.geometry.dispose(); const ms = o.material ? [].concat(o.material) : []; ms.forEach(m => { m.map?.dispose(); m.dispose(); }); }); }
  setPose(name, animate = true) {
    if (this.poses) {
      if (name === this.cur) return; const from = this.cur ?? name; this.cur = name;
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches, ms = this.meta?.transition?.ms ?? 180;
      if (!animate || reduce || !ms) { this.poses.forEach(p => { p.visible = p.name === name; }); this.group.scale.set(1, 1, 1); this.group.rotation.z = 0; return; }
      const t0 = performance.now(); this.anim = () => { const u = (performance.now() - t0) / ms;
        if (u >= 1) { this.poses.forEach(p => { p.visible = p.name === name; }); this.group.scale.set(1, 1, 1); this.group.rotation.z = 0; this.anim = null; return; }
        this.poses.forEach(p => { p.visible = p.name === (u < 0.45 ? from : name); }); const t = SQUASH(u); this.group.scale.set(t.sx, t.sy, 1); this.group.rotation.z = t.rz; };
    } else if (this.morphMesh) {
      this.cur = name; const dict = this.morphMesh.morphTargetDictionary, inf = this.morphMesh.morphTargetInfluences, target = Object.keys(dict).map(k => k === name && !/Neutral/.test(k) ? 1 : 0);
      const from = [...inf], t0 = performance.now(), ms = animate ? 160 : 0;
      this.anim = () => { const u = ms ? Math.min(1, (performance.now() - t0) / ms) : 1, e = u * u * (3 - 2 * u); Object.keys(dict).forEach((k, i) => { inf[dict[k]] = from[dict[k]] + (target[i] - from[dict[k]]) * e; }); if (u >= 1) this.anim = null; };
    }
  }
  resetView() { this.cam.position.set(0, 0, 2.6); this.ctl.target.set(0, 0, 0); this.ctl.update(); }
  setView(azDeg, polDeg = 0) { const r = 2.6, a = azDeg * D2R, p = polDeg * D2R; this.cam.position.set(r * Math.sin(a) * Math.cos(p), r * Math.sin(p), r * Math.cos(a) * Math.cos(p)); this.cam.lookAt(0, 0, 0); this.ctl.update(); }
  _loop(t) {
    if (this.anim) this.anim(); this.ctl.update(); this.renderer.render(this.scene, this.cam);
    if (this.stats) { const last = this.stats.last; if (last) this.stats.dt.push(t - last); this.stats.last = t; }
    if (this.onFrame) this.onFrame(t);
  }
  startStats() { this.stats = { dt: [], last: 0 }; }
  stopStats() {
    const dt = (this.stats?.dt || []).slice(1); this.stats = null; if (!dt.length) return null;
    const s = [...dt].sort((a, b) => a - b), q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))], sum = dt.reduce((a, b) => a + b, 0);
    const med = q(0.5); return { frames: dt.length, fps_avg: +(1000 * dt.length / sum).toFixed(1), median_ms: +med.toFixed(1), p95_ms: +q(0.95).toFixed(1), p99_ms: +q(0.99).toFixed(1), max_ms: +s[s.length - 1].toFixed(1),
      janky_pct: +(100 * dt.filter(x => x > Math.max(25, 1.5 * med)).length / dt.length).toFixed(1) };
  }
  info() { const i = this.renderer.info; return { draw_calls: i.render.calls, triangles: i.render.triangles, textures: i.memory.textures, geometries: i.memory.geometries }; }
  /** Deterministic render-performance run: orbit sweep, expression cycling, advanced-range sweep. */
  async benchmark(seconds = 4, onPhase = () => {}) {
    const wait = (ms) => new Promise(r => setTimeout(r, ms)), out = {}; const wasAdv = this.advanced; this.resetView();
    const run = async (name, ms, step) => { onPhase(name); this.startStats(); const t0 = performance.now(); await new Promise(res => { const f = () => { const u = (performance.now() - t0) / ms; if (u >= 1) return res(); step(u); requestAnimationFrame(f); }; f(); }); out[name] = this.stopStats(); };
    this.setLimit(true);
    await run('orbit_recommended_range', seconds * 1000, u => this.setView(35 * Math.sin(u * Math.PI * 4), 10 * Math.sin(u * Math.PI * 2)));
    const names = this.poseNames(); let last = -1;
    if (names.length > 1) await run('expression_switching', seconds * 1000, u => { const k = Math.floor(u * 8) % names.length; if (k !== last) { last = k; this.setPose(names[k]); } this.setView(20 * Math.sin(u * Math.PI * 2), 0); });
    await run('orbit_advanced_range', seconds * 1000, u => this.setView(80 * Math.sin(u * Math.PI * 4), 30 * Math.sin(u * Math.PI * 2)));
    this.setLimit(wasAdv); this.resetView(); out.render_info = this.info(); out.canvas = { css_w: this.canvas.clientWidth, css_h: this.canvas.clientHeight, pixel_ratio: this.renderer.getPixelRatio() };
    return out;
  }
  async screenshot(type = 'image/png') { this.renderer.render(this.scene, this.cam); return new Promise(r => this.canvas.toBlob(r, type)); }
}
