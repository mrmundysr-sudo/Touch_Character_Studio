// Browser end-to-end tests (headless Chromium, software GL).  Needs: playwright, the models in prototype/models (or MODELS=dir).
//   node app/tests/e2e.mjs            (all)      ONLY=strip,photo node app/tests/e2e.mjs
// This validates behaviour and correctness.  It says NOTHING about phone performance (see docs/DEVICE_TESTING.md).
import { createRequire } from 'module'; import { spawn, spawnSync } from 'child_process'; import fs from 'fs'; import os from 'os'; import path from 'path'; import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '../..'), require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const MODELS = process.env.MODELS || path.join(root, 'prototype/models'), PORT = 8700 + Math.floor(Math.random() * 200), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-e2e-'));
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
let fails = 0; const ok = (c, m, extra = '') => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra ? '  ' + extra : '')); if (!c) fails++; };
const srv = spawn('python3', [path.join(here, '../serve.py'), '--port', PORT, '--models', MODELS], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 800));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage(); const errors = [];
page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const URL_ = `http://localhost:${PORT}/?nosw=1`, want = (n) => !ONLY.length || ONLY.includes(n);
const validate = (f) => spawnSync('node', [path.join(here, '../tools/validate_glb.js'), f], { cwd: path.join(here, '../tools') });
const waitDone = async (timeout = 600000) => page.waitForFunction(() => !document.getElementById('view-preview').hidden || document.getElementById('banner').textContent.length > 0, null, { timeout });
const exportGlb = async (name) => { const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#exportBtn')]); const f = path.join(TMP, name); await dl.saveAs(f); return f; };
const angle = () => page.evaluate(() => window.__viewer.angles);

try {
  await page.goto(URL_); await page.waitForTimeout(500);
  ok(await page.evaluate(() => crossOriginIsolated), 'page is cross-origin isolated (threaded WASM available)');

  // ---- models: download path (same-origin ./models), then import-by-file path with a wrong file
  await page.click('#installAll'); await page.waitForFunction(() => /ready/.test(document.getElementById('modelsSummary').textContent), null, { timeout: 300000 });
  ok(true, 'depth model installed and checksum-verified', await page.textContent('#modelsSummary'));
  fs.writeFileSync(path.join(TMP, 'junk.onnx'), 'not a model'); await page.setInputFiles('#modelFiles', path.join(TMP, 'junk.onnx')); await page.waitForTimeout(500);
  ok(/not a recognised model/.test(await page.textContent('#modelProg')), 'import rejects a file whose checksum is unknown');

  // ---- input validation: every bad input returns to home with a message and no crash
  if (want('inputs')) {
    const bad = { 'tiny.png': Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'), 'corrupt.png': Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(200, 7)]), 'script.png': Buffer.from('<script>alert(1)</script>'.repeat(20)) };
    for (const [n, buf] of Object.entries(bad)) { const f = path.join(TMP, n); fs.writeFileSync(f, buf); await page.setInputFiles('#file', f); await waitDone(60000); const msg = await page.textContent('#banner'); ok(msg.length > 5 && !(await page.isVisible('#view-preview')), `bad input "${n}" → friendly message`, `"${msg.slice(0, 70)}"`); await page.evaluate(() => { document.getElementById('banner').textContent = ''; document.getElementById('banner').hidden = true; }); }
    ok(errors.length === 0, 'no uncaught page errors from bad inputs', errors.join(' | ').slice(0, 200)); errors.length = 0;
  }

  // ---- strip: create, preview, expressions, view limits, export, validate
  if (want('strip')) {
    await page.click('#sampleBtn'); await waitDone(); ok(await page.isVisible('#view-preview'), 'sample strip → preview');
    const poses = await page.evaluate(() => window.__viewer.poseNames()); ok(poses.length === 5, '5 expressions available', poses.join(','));
    for (const n of poses) { await page.evaluate(n => window.__viewer.setPose(n, false), n); const vis = await page.evaluate(() => window.__viewer.poses.filter(p => p.visible).map(p => p.name)); if (vis.length !== 1 || vis[0] !== n) ok(false, 'pose switch ' + n, vis.join()); }
    ok(true, 'each expression shows exactly its own pose');
    await page.evaluate(() => { window.__viewer.setLimit(false); window.__viewer.setView(70, 0); }); await page.waitForTimeout(400); const a1 = await angle(); ok(Math.abs(a1.az) <= 35.6, 'normal mode clamps rotation to ±35°', `az=${a1.az.toFixed(1)}`);
    await page.check('#adv'); await page.evaluate(() => window.__viewer.setView(70, 0)); await page.waitForTimeout(400); const a2 = await angle(); ok(Math.abs(a2.az) > 60, 'advanced mode allows rotation beyond ±35°', `az=${a2.az.toFixed(1)}`);
    ok(await page.evaluate(() => document.getElementById('angleBadge').classList.contains('beyond')), 'angle badge flags the out-of-range view');
    await page.uncheck('#adv'); await page.waitForTimeout(300);
    const info = await page.evaluate(() => window.__viewer.info()); ok(info.textures === 10 && info.draw_calls <= 3, 'GPU resources as designed', JSON.stringify(info));
    const f = await exportGlb('strip.glb'); const v = validate(f); ok(v.status === 0, 'exported strip GLB passes the Khronos validator', v.stdout.toString().trim().split('\n')[0].replace(f + ': ', ''));
    { const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#pkgBtn')]); const pf = path.join(TMP, 'strip.touchcharacter'); await dl.saveAs(pf);
      const zr = spawnSync('python3', ['-c', `import zipfile,json,sys;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;n=set(z.namelist());assert {'manifest.json','touchchar.json','character.glb','confident.png','frustrated.png'}<=n;m=json.loads(z.read('manifest.json'));t=json.loads(z.read('touchchar.json'));assert m['version']==1 and t['format']=='touch-character-package' and t['frames']['distinct_per_expression'];print('ok')`, pf]); ok(zr.status === 0, 'Export for Touch games: valid .touchcharacter (v1 manifest + touchchar.json + 5 frames + GLB)', (zr.stderr || '').toString().slice(-200)); }
    const m = await page.evaluate(() => window.__tc.diag.history.at(-1)); ok(m.ok && m.wall_s > 0 && m.glb_bytes > 1e6, 'run recorded in diagnostics', `wall ${m.wall_s}s, ${(m.glb_bytes / 1e6).toFixed(1)} MB`);
    fs.copyFileSync(f, path.join(TMP, 'keep_strip.glb'));
  }
  // ---- library, reopen, legacy files
  if (want('library')) {
    await page.click('[data-view=library]'); await page.setInputFiles('#openGlb', path.join(root, 'docs/samples/strip4_phase1b.glb')); await page.waitForFunction(() => !document.getElementById('view-preview').hidden, null, { timeout: 60000 }); await page.click('#saveBtn');
    await page.waitForFunction(() => /Saved to the library|Could not/.test(document.getElementById('exportMsg').textContent), null, { timeout: 30000 });
    ok(/Saved to the library/.test(await page.textContent('#exportMsg')), 'save to library');
    await page.click('[data-view=library]'); await page.waitForSelector('#libList button:has-text("Open")'); ok((await page.locator('#libList li').count()) === 1, 'library lists the character');
    await page.click('#libList button:has-text("Open")'); await page.waitForFunction(() => !document.getElementById('view-preview').hidden, null, { timeout: 60000 }); ok((await page.evaluate(() => window.__viewer.poseNames().length)) === 5, 'reopen from library');
    await page.click('[data-view=library]'); await page.waitForSelector('#libList button:has-text("Delete")'); await page.click('#libList button:has-text("Delete")'); await page.waitForFunction(() => /Nothing saved/.test(document.getElementById('libList').textContent)); ok(true, 'delete from library');
    for (const [f, label] of [['docs/samples/strip4_character_poses.glb', 'Phase 1 strip'], ['docs/samples/strip4_phase1b.glb', 'Phase 1B strip'], ['docs/samples/astronaut_character.glb', 'Phase 1 photo']]) {
      await page.click('[data-view=library]'); await page.setInputFiles('#openGlb', path.join(root, f)); await page.waitForFunction(() => !document.getElementById('view-preview').hidden, null, { timeout: 60000 });
      const n = await page.evaluate(() => window.__viewer.poseNames().length), legacy = await page.evaluate(() => window.__viewer.meta.legacy); ok(n === 5 && legacy, `legacy ${label} opens (backward compatible)`, `${n} expressions`); }
    ok(errors.length === 0, 'no page errors in library/legacy flows', errors.join(' | ').slice(0, 200)); errors.length = 0;
  }
  // ---- photo path
  if (want('photo')) {
    await page.click('[data-view=home]'); await page.click('.seg button[data-kind=photo]'); await page.click('#installAll'); await page.waitForFunction(() => /all ready/.test(document.getElementById('modelsSummary').textContent), null, { timeout: 400000 });
    await page.setInputFiles('#file', path.join(root, 'examples/test_portraits/p2_glasses.jpg')); await waitDone(); ok(await page.isVisible('#view-preview'), 'photo → preview');
    ok((await page.evaluate(() => window.__viewer.meta.source.kind)) === 'photo', 'photo character has kind=photo'); const f = await exportGlb('photo.glb'); const v = validate(f); ok(v.status === 0, 'photo GLB passes validator', v.stdout.toString().trim().split('\n')[0].replace(f + ': ', ''));
    // experimental Automatic mode: illustrated pencil style -> .touchcharacter package
    await page.click('[data-view=home]'); ok(await page.isVisible('#styleSel'), 'style selector visible on the photo path'); await page.selectOption('#styleSel', 'pencil'); await page.setInputFiles('#file', path.join(root, 'examples/test_portraits/p2_glasses.jpg')); await waitDone();
    { const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#pkgBtn')]); const pf = path.join(TMP, 'photo_pencil.touchcharacter'); await dl.saveAs(pf); fs.copyFileSync(pf, path.join(os.tmpdir(), 'photo_pencil.touchcharacter'));
      const zb = fs.readFileSync(pf); ok(zb.subarray(0, 2).toString() === 'PK' && zb.includes('touchchar.json') && zb.includes('character.glb'), 'pencil photo → .touchcharacter package built', (zb.length / 1e6).toFixed(1) + ' MB'); }
    await page.click('[data-view=home]'); await page.setInputFiles('#file', path.join(root, 'prototype/models/face_landmarker.task')); await waitDone(30000);
    ok(/Cannot read/.test(await page.textContent('#banner')), 'non-image rejected on photo path');
    await page.evaluate(() => { document.getElementById('banner').hidden = true; document.getElementById('banner').textContent = ''; });
  }
  // ---- device test + crash marker
  if (want('device')) {
    await page.click('[data-view=home]'); await page.click('.seg button[data-kind=strip]'); await page.click('[data-view=test]'); await page.selectOption('#envType', 'emulator'); await page.fill('#envLabel', 'e2e-headless');
    await page.click('#runTest'); await page.waitForFunction(() => /Now download the report|FAILED/.test(document.getElementById('testOut').textContent), null, { timeout: 900000 });
    const out = await page.textContent('#testOut'); ok(/Creation:/.test(out) && /orbit_advanced_range/.test(out) && /Export:/.test(out), 'standard device test completes all stages'); console.log(out.split('\n').map(l => '       ' + l).join('\n'));
    const [dl] = await Promise.all([page.waitForEvent('download', d => d.suggestedFilename().startsWith('touch-device-report')), page.click('#dlReport')]); const rf = path.join(TMP, 'report.json'); await dl.saveAs(rf); const rep = JSON.parse(fs.readFileSync(rf, 'utf8'));
    ok(rep.schema === 'touch-device-report/1' && rep.environment.type === 'emulator' && rep.runs.length >= 1 && rep.runs.at(-1).render?.orbit_recommended_range?.frames > 10, 'report has schema, declared environment type, run + render stats');
    ok(rep.measurement_notes.some(n => /SOFTWARE|not a physical/.test(n)), 'report flags software GL / non-physical environment', rep.measurement_notes.join(' | ').slice(0, 160));
    fs.copyFileSync(rf, path.join(TMP, 'report_keep.json'));
    await page.evaluate(() => localStorage.setItem('tc_active_run', JSON.stringify({ id: 'x', stage: 'Expression 3 of 5: building 3D' }))); await page.goto(URL_); await page.waitForTimeout(600);
    ok(/did not finish/.test(await page.textContent('#banner')), 'incomplete previous run (crash/kill) is detected on next launch');
    const rep2 = await page.evaluate(async () => window.__tc.diag.report()); ok(rep2.stability.previous_run_incomplete === true, 'crash recorded in the report');
  }
  // ---- cancel
  if (want('cancel')) {
    await page.goto(URL_); await page.waitForTimeout(400); await page.click('#sampleBtn'); await page.waitForTimeout(3000); await page.click('#cancelBtn'); await page.waitForFunction(() => !document.getElementById('view-home').hidden, null, { timeout: 30000 });
    ok(true, 'cancel returns to the start screen'); }
} catch (e) { ok(false, 'test run aborted: ' + e.message.split('\n')[0]); }
await browser.close(); srv.kill();
console.log(fails ? `\n${fails} FAILED` : '\nall e2e tests passed'); console.log('artifacts:', TMP); process.exit(fails ? 1 : 0);
