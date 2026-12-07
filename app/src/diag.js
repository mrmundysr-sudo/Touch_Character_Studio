// Device diagnostics: environment capture, crash detection, memory sampling, report export (schema touch-device-report/1).
// Nothing is transmitted; the report is a file the tester chooses to share.  See docs/DEVICE_TESTING.md.
import { APP_VERSION } from './core/metadata.js';
const KEY_ACTIVE = 'tc_active_run', KEY_HIST = 'tc_run_history', KEY_ENV = 'tc_env_label';
const ls = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* quota */ } }, del: (k) => { try { localStorage.removeItem(k); } catch {} } };

export function glInfo() {
  try {
    const c = document.createElement('canvas'), gl = c.getContext('webgl2') || c.getContext('webgl'); if (!gl) return { available: false };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const r = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), v = ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
    const an = gl.getExtension('EXT_texture_filter_anisotropic');
    const out = { available: true, webgl2: !!c.getContext && gl instanceof WebGL2RenderingContext, renderer: r, vendor: v, max_texture_size: gl.getParameter(gl.MAX_TEXTURE_SIZE), max_anisotropy: an ? gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT) : 1,
      software: /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/i.test(String(r)) };
    gl.getExtension('WEBGL_lose_context')?.loseContext(); return out;
  } catch (e) { return { available: false, error: String(e) }; }
}
export async function deviceInfo() {
  const n = navigator, o = { user_agent: n.userAgent, platform: n.platform, languages: n.languages?.slice(0, 2), cpu_cores: n.hardwareConcurrency ?? null, device_memory_gb: n.deviceMemory ?? null,
    cross_origin_isolated: !!self.crossOriginIsolated, secure_context: !!self.isSecureContext, webgpu: !!n.gpu, touch_points: n.maxTouchPoints, screen: { w: screen.width, h: screen.height, dpr: devicePixelRatio }, gl: glInfo(), standalone: matchMedia('(display-mode: standalone)').matches };
  try { if (n.userAgentData?.getHighEntropyValues) { const h = await n.userAgentData.getHighEntropyValues(['model', 'platformVersion', 'architecture']); o.ua_data = { mobile: n.userAgentData.mobile, platform: n.userAgentData.platform, ...h }; } } catch {}
  try { const s = await n.storage?.estimate?.(); if (s) o.storage = { quota_mb: Math.round(s.quota / 1048576), usage_mb: Math.round(s.usage / 1048576) }; } catch {}
  return o;
}

/** Samples whole-page memory (incl. workers + WASM) when the browser can; otherwise records nothing (and says so). */
export class MemorySampler {
  constructor() { this.samples = []; this.timer = null; this.supported = !!(performance.measureUserAgentSpecificMemory && self.crossOriginIsolated); this.t0 = 0; this.busy = false; }
  start(intervalMs = 1500) {
    this.samples = []; this.heap = []; this.t0 = performance.now();
    if (performance.memory) this.heapTimer = setInterval(() => this.heap.push(Math.round(performance.memory.usedJSHeapSize / 1048576)), 1000);
    if (!this.supported) return;
    const tick = async () => { if (this.busy) return; this.busy = true; try { const m = await performance.measureUserAgentSpecificMemory(); this.samples.push({ t_s: +((performance.now() - this.t0) / 1000).toFixed(1), mb: Math.round(m.bytes / 1048576) }); } catch (e) { this.supported = false; } this.busy = false; };
    tick(); this.timer = setInterval(tick, intervalMs);
  }
  stop() { clearInterval(this.timer); clearInterval(this.heapTimer); const mbs = this.samples.map(s => s.mb); const heap = this.heap?.length ? { main_js_heap_peak_mb: Math.max(...this.heap) } : {};
    return { ...heap, ...this.result(mbs) }; }
  result(mbs) { return this.supported && mbs.length ? { method: 'measureUserAgentSpecificMemory (sampled; may miss short spikes)', samples: this.samples.length, peak_mb: mbs.length ? Math.max(...mbs) : null, series: this.samples }
    : { method: 'unavailable here (needs Chromium + cross-origin isolation). WASM memory of the worker is NOT included in main_js_heap_peak_mb. Use the platform profiler: see docs/DEVICE_TESTING.md', peak_mb: null }; }
}

export class Diagnostics {
  constructor() {
    this.errors = []; this.history = ls.get(KEY_HIST, []); this.previousIncomplete = ls.get(KEY_ACTIVE, null); ls.del(KEY_ACTIVE);
    this.envLabel = ls.get(KEY_ENV, { type: 'unknown', label: '', notes: '' }); this.hiddenDuringRun = false; this.active = null;
    addEventListener('error', e => this.errors.push({ t: new Date().toISOString(), msg: String(e.message), src: `${e.filename}:${e.lineno}` }));
    addEventListener('unhandledrejection', e => this.errors.push({ t: new Date().toISOString(), msg: 'unhandledrejection: ' + String(e.reason?.message || e.reason) }));
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.active) this.hiddenDuringRun = true; });
    if (this.previousIncomplete) this.errors.push({ t: new Date().toISOString(), msg: 'previous run did not finish (page reloaded or was killed, possibly out of memory)', run: this.previousIncomplete });
  }
  setEnv(e) { this.envLabel = { ...this.envLabel, ...e }; ls.set(KEY_ENV, this.envLabel); }
  beginRun(info) { this.active = { id: Math.random().toString(36).slice(2, 8), started: new Date().toISOString(), ...info, stage: 'start' }; this.hiddenDuringRun = false; ls.set(KEY_ACTIVE, this.active); return this.active; }
  stage(msg) { if (!this.active) return; this.active.stage = msg; ls.set(KEY_ACTIVE, this.active); }
  endRun(result) { const a = this.active; this.active = null; ls.del(KEY_ACTIVE); if (!a) return; const rec = { ...a, finished: new Date().toISOString(), hidden_during_run: this.hiddenDuringRun, ...result };
    this.history.push(rec); this.history = this.history.slice(-30); ls.set(KEY_HIST, this.history); return rec; }
  annotateLast(obj) { if (!this.history.length) return; Object.assign(this.history[this.history.length - 1], obj); ls.set(KEY_HIST, this.history); }
  clearHistory() { this.history = []; ls.del(KEY_HIST); }
  async report(extra = {}) {
    const dev = await deviceInfo();
    return { schema: 'touch-device-report/1', app_version: APP_VERSION, created: new Date().toISOString(), environment: this.envLabel, device: dev,
      measurement_notes: [dev.gl.software ? 'WebGL is a SOFTWARE renderer: rendering numbers are not representative of a real GPU.' : null,
        this.envLabel.type !== 'physical' ? `Environment is declared "${this.envLabel.type}": not a physical-device result.` : null,
        !dev.cross_origin_isolated ? 'Not cross-origin isolated: single-threaded WASM, no whole-page memory sampling.' : null].filter(Boolean),
      stability: { previous_run_incomplete: !!this.previousIncomplete, errors: this.errors.slice(-50) }, runs: this.history, ...extra };
  }
}
