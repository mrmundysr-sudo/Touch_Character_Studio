// Touch Character Studio - app shell.  Import -> create -> preview -> export, all on-device.
import { CharacterViewer } from './viewer.js';
import { Diagnostics, MemorySampler, deviceInfo } from './diag.js';
import * as Models from './core/models.js';
import { APP_VERSION, VIEW } from './core/metadata.js';
import { buildTouchPackage } from './core/touchpkg.js';

const $ = (id) => document.getElementById(id), qs = new URLSearchParams(location.search);
const diag = new Diagnostics(), sampler = new MemorySampler();
// Careful memory mode: on by default for phones that report <= 4 GB or are iOS (unverified heuristic); ?careful=0/1 overrides.
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const careful = qs.has('careful') ? qs.get('careful') === '1' : (isIOS || (navigator.deviceMemory && navigator.deviceMemory <= 4) || false);
let lastInput = null;   // copy of the last creation input, so a failed run can be retried without re-picking the file
let viewer = null, cur = null, kind = 'strip', worker = null, modelState = {}, view = 'home', busy = false;

// ---------------------------------------------------------------- helpers
const fmtMB = (b) => (b / 1048576).toFixed(b > 1e7 ? 0 : 1) + ' MB';
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '').replace(/^(\d{8})/, '$1-');
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
function banner(msg, action) { const b = $('banner'); b.hidden = !msg; b.textContent = msg || ''; if (msg && action) { const a = document.createElement('button'); a.className = 'ghost sm'; a.style.marginLeft = '8px'; a.textContent = action.label; a.onclick = action.run; b.appendChild(a); } }
function show(v) { view = v; document.querySelectorAll('.view').forEach(e => { e.hidden = e.id !== 'view-' + v; }); document.querySelectorAll('.nav').forEach(b => b.classList.toggle('on', b.dataset.view === (v === 'create' || v === 'preview' ? 'home' : v))); if (v === 'preview' && viewer) viewer.resize(); }
document.querySelectorAll('.nav').forEach(b => b.onclick = () => { if (!busy) { show(b.dataset.view); if (b.dataset.view === 'library') renderLibrary(); if (b.dataset.view === 'test') renderSys(); } });

// ---------------------------------------------------------------- service worker / isolation
if ('serviceWorker' in navigator && isSecureContext && !qs.has('nosw')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!self.crossOriginIsolated && !sessionStorage.tc_reloaded) { sessionStorage.tc_reloaded = '1'; location.reload(); } });
}
if (!isSecureContext) banner('Plain-HTTP test mode: no offline install and single-threaded processing. Results are slower than on a secure (HTTPS or localhost) connection.');
if (diag.previousIncomplete) banner('The previous run did not finish. The browser may have run out of memory. This is recorded in the device test report.');

// ---------------------------------------------------------------- models
const NEED = { strip: ['depth'], photo: ['depth', 'matte_person', 'face'], auto: ['depth'] };
async function refreshModels() {
  modelState = await Models.status(); const ul = $('modelList'); ul.innerHTML = '';
  for (const [n, m] of Object.entries(modelState)) {
    const li = document.createElement('li'); const need = Object.entries(NEED).filter(([, a]) => a.includes(n)).map(([k]) => k).filter(k => k !== 'auto');
    li.innerHTML = `<span>${m.label}<br><span class="muted small">${fmtMB(m.bytes)} · for ${m.needed_for.join(' + ')}${m.optional ? ' · optional' : ''}${m.license_status ? ' · licence: ' + m.license_status.split(' (')[0] : ''}</span></span>`;
    const t = document.createElement('span'); if (m.installed) { t.className = 'tag ok'; t.textContent = 'installed'; } else { const b = document.createElement('button'); b.className = 'ghost sm'; b.textContent = 'Download'; b.onclick = () => installModels([n]); t.appendChild(b); }
    li.appendChild(t); ul.appendChild(li);
  }
  const ready = (k) => NEED[k].every(n => modelState[n].installed);
  $('modelsSummary').textContent = ready('strip') ? (ready('photo') ? '· all ready' : '· strip ready') : '· download needed';
  $('installAll').textContent = kind === 'photo' ? 'Download photo-path models' : 'Download required models';
}
async function installModels(names) {
  const prog = $('modelProg'); $('installAll').disabled = true;
  try {
    try { await navigator.storage?.persist?.(); } catch {}
    for (const n of names) { if (modelState[n]?.installed) continue; prog.textContent = `${Models.MODELS[n].label}…`;
      await Models.install(n, (f) => { prog.textContent = `${Models.MODELS[n].label}: ${(f * 100).toFixed(0)}%`; }); }
    prog.textContent = 'Done.';
  } catch (e) { prog.textContent = e.message; } finally { $('installAll').disabled = false; await refreshModels(); }
}
$('installAll').onclick = () => installModels([...new Set([...NEED[kind], ...(kind === 'photo' ? ['matte_object'] : [])])]);
$('modelFiles').onchange = async (e) => {
  const prog = $('modelProg'); const got = []; for (const f of e.target.files) { prog.textContent = `Checking ${f.name}…`; const n = await Models.importFile(f); got.push(n ? `${f.name} ✓` : `${f.name} (not a recognised model)`); }
  prog.textContent = got.join(' · '); e.target.value = ''; refreshModels();
};

// ---------------------------------------------------------------- input selection
const HELP = { strip: 'One image with five equal panels: Confident, Thinking, Surprised, Victorious, Frustrated.', photo: 'EXPERIMENTAL. One clear, front-facing portrait becomes one illustrated pose. The five expressions are the same drawing with small eyebrow and eyelid changes; five truly different drawings need the strip path.', auto: 'Wide images (about 2.2:1 or wider) are treated as strips, others as photos.' };
document.querySelectorAll('.seg button').forEach(b => b.onclick = () => { kind = b.dataset.kind; document.querySelectorAll('.seg button').forEach(x => x.classList.toggle('on', x === b)); $('kindHelp').textContent = HELP[kind]; $('styleRow').hidden = kind === 'strip'; $('file').closest('label').querySelector('.big').textContent = kind === 'photo' ? 'Choose a photo' : kind === 'strip' ? 'Choose a strip image' : 'Choose an image'; refreshModels(); });
$('kindHelp').textContent = HELP.strip;
const drop = $('drop'); ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); })); ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) onFile(f); });
$('file').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) onFile(f); };
$('howBtn').onclick = () => $('how').showModal();
$('sampleBtn').onclick = async () => { const r = await fetch('samples/sample_strip.webp'); onFile(new File([await r.blob()], 'sample_strip.webp', { type: 'image/webp' }), 'strip'); };
async function onFile(file, forceKind) {
  const k = forceKind || kind; const need = (NEED[k] || NEED.strip).filter(n => !modelState[n]?.installed);
  if (need.length) { banner(`Install the on-device models first (${need.map(n => Models.MODELS[n].label.split(' (')[0]).join(', ')}).`); $('modelsCard').scrollIntoView({ behavior: 'smooth' }); return; }
  banner(''); await runCreate(await file.arrayBuffer(), file.type, k, file.name);
}

// ---------------------------------------------------------------- creation (worker)
function runWorker(bytes, type, k, onProgress) {
  return new Promise((resolve, reject) => {
    const w = new Worker('src/worker.js'); worker = w; let done = false;
    const finish = (fn, v) => { if (done) return; done = true; w.terminate(); worker = null; fn(v); };
    w.onmessage = (e) => { const d = e.data;
      if (d.type === 'progress') onProgress(d); else if (d.type === 'done') finish(resolve, d); else if (d.type === 'error') finish(reject, Object.assign(new Error(d.message), { input: d.input, stack: d.stack }));
      else if (d.type === 'ready') onProgress({ ready: d }); };
    w.onerror = (e) => finish(reject, new Error('The processing worker crashed: ' + (e.message || 'unknown (possibly out of memory)')));
    w.postMessage({ type: 'create', bytes, mime: type, kind: k, options: { style: $('styleSel').value } }, [bytes]);
  });
}
/** Recovery: release the preview's GPU/CPU resources (the biggest memory holders besides the worker), then run the same input again. */
async function retryLast() {
  if (!lastInput || busy) return; const li = lastInput; banner('');
  try { if (viewer) { viewer.scene.remove(viewer.group); viewer.dispose(viewer.group); viewer.group = null; } cur = null; } catch (e) {}
  await new Promise(r => setTimeout(r, 400)); await runCreate(li.bytes.slice(0), li.type, li.k, li.name);
}
async function runCreate(bytes, type, k, name, { quiet = false } = {}) {
  busy = true; $('createTitle').textContent = 'Creating your character'; show('create'); const t0 = performance.now(); $('barFill').style.width = '0%'; $('stage').textContent = 'Starting…';
  const run = diag.beginRun({ type: 'create', requested_kind: k, input: { name, bytes: bytes.byteLength }, cross_origin_isolated: !!self.crossOriginIsolated });
  sampler.start(); const timer = setInterval(() => { $('elapsed').textContent = `${((performance.now() - t0) / 1000).toFixed(0)} s`; }, 500);
  const size = bytes.byteLength; if (!quiet) lastInput = { bytes: bytes.slice(0), type, k, name };
  try {
    const d = await runWorker(bytes, type, k, (p) => { if (p.message) { $('barFill').style.width = (p.fraction * 100).toFixed(0) + '%'; $('stage').textContent = p.message; diag.stage(p.message); } });
    clearInterval(timer); const mem = sampler.stop(); const wall = (performance.now() - t0) / 1000;
    $('stage').textContent = 'Preparing preview…'; const tl = performance.now(); await ensureViewer(); const info = await viewer.load(d.glb.slice(0));
    const viewer_load_s = +((performance.now() - tl) / 1000).toFixed(2);
    cur = { glb: d.glb, meta: d.meta, report: d.report, kind: d.kind, name: (name || 'character').replace(/\.[^.]+$/, '') };
    diag.endRun({ ok: true, kind: d.kind, wall_s: +wall.toFixed(1), viewer_load_s, glb_bytes: d.glb.byteLength, worker: d.report, page_memory: mem });
    busy = false; showPreview(info); return cur;
  } catch (e) {
    clearInterval(timer); sampler.stop(); busy = false; const rec = diag.endRun({ ok: false, error: e.message, input_error: !!e.input });
    show('home'); if (e.input) banner(e.message);
    else { console.error(e); banner(`Processing did not finish (${e.message}). Nothing was saved and the app is still usable. If this was a memory problem, close other tabs/apps first.`, lastInput ? { label: 'Free memory and retry', run: retryLast } : null); }
    return null;
  }
}
$('cancelBtn').onclick = () => { if (worker) { worker.postMessage({ type: 'cancel' }); $('stage').textContent = 'Cancelling…'; const w = worker; setTimeout(() => { if (worker === w) { w.terminate(); worker = null; busy = false; diag.endRun({ ok: false, error: 'cancelled' }); show('home'); } }, 4000); } };

// ---------------------------------------------------------------- preview / export
async function ensureViewer() { if (!viewer) { viewer = new CharacterViewer($('canvas'), { dprCap: +(qs.get('dpr') || 2), preserve: qs.has('preserve') }); viewer.lazyUpload = careful; viewer.onFrame = updateBadge; window.__viewer = viewer; } }
let badgeT = 0;
function updateBadge(t) { if (t - badgeT < 100) return; badgeT = t; const { az } = viewer.angles, rec = viewer.meta?.view?.recommended_limit_deg ?? VIEW.recommended_limit_deg; const b = $('angleBadge'); b.textContent = `${az >= 0 ? '+' : ''}${az.toFixed(0)}°`; b.classList.toggle('beyond', Math.abs(az) > rec + 0.5); }
function showPreview(info) {
  show('preview'); const m = viewer.meta, rec = m.view?.recommended_limit_deg ?? 35; $('recDeg').textContent = rec; $('adv').checked = false; viewer.setLimit(false);
  const box = $('poses'); box.innerHTML = ''; info.poses.forEach((n, i) => { const b = document.createElement('button'); b.textContent = (m.poses?.find(p => p.id === n)?.label) || n.replace(/^\d+_/, '').replace(/_/g, ' '); b.dataset.n = n; b.classList.toggle('on', i === 0); b.onclick = () => { viewer.setPose(n); box.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); }; box.appendChild(b); });
  const i = viewer.info(), sz = cur ? cur.glb.byteLength : 0;
  $('meta').textContent = `${m.source?.kind === 'strip' ? 'Five-expression strip' : 'Single photo'} · ${fmtMB(sz)} · ${i.textures} textures${m.legacy ? ' · older format, opened with defaults' : ' · format v' + m.version.major + '.' + m.version.minor}`;
  const w = $('warn'); w.hidden = !(m.warnings && m.warnings.length && m.legacy === false); w.textContent = (m.warnings || []).join(' ');
  $('exportMsg').textContent = ''; $('shareBtn').hidden = !navigator.canShare;
}
$('adv').onchange = (e) => viewer.setLimit(e.target.checked); $('resetView').onclick = () => viewer.resetView();
const fname = () => `${cur.name}-${stamp()}.glb`;
$('exportBtn').onclick = () => { download(new Blob([cur.glb], { type: 'model/gltf-binary' }), fname()); $('exportMsg').textContent = 'Saved. The GLB opens in Blender, three.js, Babylon.js, Godot, Unity and most 3D viewers.'; };
async function exportPackage(includeModel) {
  if (!cur) return; const b = $(includeModel ? 'pkgBtn' : 'pkg2dBtn'); b.disabled = true;
  try {
    const glb = cur.glb instanceof Uint8Array ? cur.glb : new Uint8Array(cur.glb);
    const r = await buildTouchPackage(glb, { name: cur.name, includeModel, progress: m => { $('exportMsg').textContent = 'Preparing package: ' + m; } });
    const f = new File([r.blob], r.filename, { type: 'application/zip' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: 'Touch character' }); $('exportMsg').textContent = 'Shared ' + r.filename; return; } catch (e) { if (e.name === 'AbortError') { $('exportMsg').textContent = 'Share cancelled.'; return; } } }
    download(r.blob, r.filename); $('exportMsg').textContent = `Saved ${r.filename} (${fmtMB(r.blob.size)}). In Touch Chess: Characters → Import package…`;
  } catch (e) { $('exportMsg').textContent = 'Package export failed: ' + e.message; } finally { b.disabled = false; }
}
$('pkgBtn').onclick = () => exportPackage(true);
$('pkg2dBtn').onclick = () => exportPackage(false);
$('shareBtn').onclick = async () => { const f = new File([cur.glb], fname(), { type: 'model/gltf-binary' }); try { if (navigator.canShare({ files: [f] })) await navigator.share({ files: [f], title: 'Touch character' }); else $('exportMsg').textContent = 'Sharing files is not supported here. Use Export.'; } catch (e) { if (e.name !== 'AbortError') $('exportMsg').textContent = 'Share failed: ' + e.message; } };
$('newBtn').onclick = () => { show('home'); };
$('saveBtn').onclick = async () => { try { const thumb = await thumbOf(); await lib.put({ id: Date.now() + '', name: cur.name, created: Date.now(), kind: cur.kind, size: cur.glb.byteLength, blob: new Blob([cur.glb], { type: 'model/gltf-binary' }), thumb }); $('exportMsg').textContent = 'Saved to the library.'; } catch (e) { $('exportMsg').textContent = 'Could not save (storage full?): ' + e.message; } };
async function thumbOf() { const b = await viewer.screenshot('image/jpeg'); const bm = await createImageBitmap(b), c = document.createElement('canvas'); c.width = 96; c.height = Math.round(96 * bm.height / bm.width); c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.7); }

// ---------------------------------------------------------------- library (IndexedDB) / open GLB
const lib = (() => { const open = () => new Promise((res, rej) => { const r = indexedDB.open('tc-library', 1); r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const tx = async (mode, fn) => { const d = await open(); return new Promise((res, rej) => { const t = d.transaction('items', mode), q = fn(t.objectStore('items')); t.oncomplete = () => { d.close(); res(q?.result); }; t.onerror = t.onabort = () => { d.close(); rej(t.error); }; }); };
  return { put: (v) => tx('readwrite', s => s.put(v)), all: () => tx('readonly', s => s.getAll()), del: (id) => tx('readwrite', s => s.delete(id)) }; })();
async function renderLibrary() {
  const ul = $('libList'); let items = []; try { items = (await lib.all()).sort((a, b) => b.created - a.created); } catch { }
  ul.innerHTML = items.length ? '' : '<li class="muted">Nothing saved yet.</li>';
  for (const it of items) { const li = document.createElement('li'); li.innerHTML = `<span style="display:flex;gap:10px;align-items:center"><img alt="" width="48" src="${it.thumb || ''}"><span>${it.name}<br><span class="muted small">${new Date(it.created).toLocaleString()} · ${fmtMB(it.size)} · ${it.kind}</span></span></span>`;
    const r = document.createElement('span'); r.className = 'row'; r.style.margin = 0;
    for (const [t, f] of [['Open', async () => openBuffer(await it.blob.arrayBuffer(), it.name)], ['Export', () => download(it.blob, `${it.name}.glb`)], ['Delete', async () => { await lib.del(it.id); renderLibrary(); }]]) { const b = document.createElement('button'); b.className = 'ghost sm'; b.textContent = t; b.onclick = f; r.appendChild(b); }
    li.appendChild(r); ul.appendChild(li); }
}
async function openBuffer(buf, name) {
  busy = true; $('createTitle').textContent = 'Opening…'; $('stage').textContent = 'Reading the character'; $('barFill').style.width = '40%'; $('elapsed').textContent = ''; show('create');
  try { await ensureViewer(); const info = await viewer.load(buf.slice(0)); cur = { glb: buf, meta: viewer.meta, report: null, kind: viewer.meta.source?.kind, name: name.replace(/\.glb$/i, '') }; busy = false; showPreview(info); }
  catch (e) { busy = false; show('home'); banner('Could not open this file: ' + e.message); }
  finally { busy = false; $('createTitle').textContent = 'Creating your character'; }
}
$('openGlb').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) openBuffer(await f.arrayBuffer(), f.name); };

// ---------------------------------------------------------------- device test
function renderSys() { deviceInfo().then(d => { $('sysInfo').textContent = `${d.user_agent}\ncores ${d.cpu_cores ?? '?'} · RAM ≥${d.device_memory_gb ?? '?'} GB · isolated ${d.cross_origin_isolated} · secure ${d.secure_context} · GPU ${d.gl.renderer ?? 'n/a'}${d.gl.software ? ' (SOFTWARE)' : ''}`; $('sysInfo').style.whiteSpace = 'pre-wrap'; });
  $('envType').value = diag.envLabel.type; $('envLabel').value = diag.envLabel.label; $('envNotes').value = diag.envLabel.notes; }
['envType', 'envLabel', 'envNotes'].forEach(id => $(id).onchange = () => diag.setEnv({ type: $('envType').value, label: $('envLabel').value, notes: $('envNotes').value }));
const out = (t) => { $('testOut').textContent += t + '\n'; };
async function reportObj(extra) { return diag.report({ careful_memory_mode: careful, ...extra }); }
$('runTest').onclick = async () => {
  if (busy) return; if (!NEED.strip.every(n => modelState[n]?.installed)) { out('Install the depth model first (Create tab).'); return; }
  $('testOut').textContent = ''; diag.setEnv({ type: $('envType').value, label: $('envLabel').value, notes: $('envNotes').value });
  out(`Standard test, ${new Date().toLocaleString()}`); const r = await fetch('samples/sample_strip.webp'); const buf = await (await r.blob()).arrayBuffer();
  const res = await runCreate(buf, 'image/webp', 'strip', 'standard_test_strip.webp'); show('test'); if (!res) { out('FAILED: ' + $('banner').textContent); return; }
  const rec = diag.history[diag.history.length - 1]; out(`Creation: ${rec.wall_s} s total (depth+3D, in worker), preview load ${rec.viewer_load_s} s, GLB ${fmtMB(rec.glb_bytes)}`);
  out(`Page memory peak: ${rec.page_memory.peak_mb ?? 'n/a'} ${rec.page_memory.peak_mb ? 'MB' : '(' + rec.page_memory.method + ')'}`);
  show('preview'); await new Promise(r => setTimeout(r, 500)); out('Render sweep (12 s)…'); const bench = await viewer.benchmark(4, p => { $('exportMsg').textContent = 'Test: ' + p; });
  diag.annotateLast({ render: bench }); show('test');
  for (const [k, v] of Object.entries(bench)) if (v && v.frames) out(`  ${k}: ${v.fps_avg} fps avg, median ${v.median_ms} ms, p95 ${v.p95_ms} ms, p99 ${v.p99_ms} ms, ${v.janky_pct}% janky`);
  out(`  draw calls ${bench.render_info.draw_calls}, triangles ${bench.render_info.triangles}, textures ${bench.render_info.textures}`);
  const t = performance.now(); download(new Blob([cur.glb], { type: 'model/gltf-binary' }), 'standard_test.glb'); out(`Export: GLB handed to the browser in ${(performance.now() - t).toFixed(0)} ms`);
  out('\nStability: ' + (diag.errors.length ? diag.errors.length + ' error(s) logged' : 'no errors') + '. Now download the report below.');
};
$('runBench').onclick = async () => { if (!viewer || !cur) { out('Create or open a character first.'); return; } show('preview'); const bench = await viewer.benchmark(4, p => { $('exportMsg').textContent = 'Test: ' + p; }); diag.annotateLast({ render: bench }); show('test'); out(JSON.stringify(bench, null, 1)); };
$('dlReport').onclick = async () => download(new Blob([JSON.stringify(await reportObj(), null, 1)], { type: 'application/json' }), `touch-device-report-${stamp()}.json`);
$('shReport').onclick = async () => { const f = new File([JSON.stringify(await reportObj(), null, 1)], `touch-device-report-${stamp()}.json`, { type: 'application/json' }); try { await navigator.share({ files: [f], title: 'Touch device report' }); } catch (e) { out('Share not available: ' + e.message); } };
$('clrHist').onclick = () => { diag.clearHistory(); out('History cleared.'); };

// ---------------------------------------------------------------- boot
refreshModels();
window.__tc = { diag, Models, runCreate, openBuffer, get viewer() { return viewer; }, get cur() { return cur; }, APP_VERSION };
