// Desktop-browser measurement (headless Chromium, software GL).  Category "desktop": NOT a device result.
// Samples the real OS memory (PSS) of all Chromium processes while the app creates a strip and a photo.
//   node app/tests/measure_desktop.mjs out.json
import { createRequire } from 'module'; import { spawn } from 'child_process'; import fs from 'fs'; import path from 'path'; import os from 'os'; import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '../..'), require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright'); const PORT = 8900 + Math.floor(Math.random() * 90); const OUT = process.argv[2] || 'desktop_measure.json';
const srv = spawn('python3', [path.join(here, '../serve.py'), '--port', PORT, '--models', path.join(root, 'prototype/models')], { stdio: 'ignore' }); await new Promise(r => setTimeout(r, 800));
const pssMB = () => { let t = 0; for (const d of fs.readdirSync('/proc')) { if (!/^\d+$/.test(d)) continue; try { const c = fs.readFileSync(`/proc/${d}/cmdline`, 'utf8'); if (!/chrom/i.test(c)) continue; const s = fs.readFileSync(`/proc/${d}/smaps_rollup`, 'utf8'); const m = s.match(/^Pss:\s+(\d+) kB/m); if (m) t += +m[1]; } catch {} } return t / 1024; };
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], UD = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-prof-'));
const open = async () => { const ctx = await chromium.launchPersistentContext(UD, { args: ARGS, viewport: { width: 420, height: 900 } }); const page = ctx.pages()[0] || await ctx.newPage(); await page.goto(`http://localhost:${PORT}/?nosw=1`); await page.waitForTimeout(1500); return { ctx, page }; };
const result = { category: 'desktop (headless Chromium, software GL): not a physical-device result', cpu: os.cpus()[0].model, cores: os.cpus().length, ram_gb: Math.round(os.totalmem() / 2 ** 30), method: 'fresh browser per run; PSS summed over all Chromium processes (OS value)', runs: [] };
{ const { ctx, page } = await open(); await page.click('.seg button[data-kind=photo]'); await page.click('#installAll'); await page.waitForFunction(() => /all ready/.test(document.getElementById('modelsSummary').textContent), null, { timeout: 600000 }); await ctx.close(); }
async function run(label, start, repeat = 1) {
  const { ctx, page } = await open(); const idle = pssMB();
  let peak = 0; const series = []; const t0 = Date.now(); const tick = setInterval(() => { const v = pssMB(); peak = Math.max(peak, v); series.push([Math.round((Date.now() - t0) / 1000), Math.round(v)]); }, 400);
  await start(page); await page.waitForFunction(() => !document.getElementById('view-preview').hidden || document.getElementById('banner').textContent.length > 0, null, { timeout: 900000 });
  const rec = await page.evaluate(() => window.__tc.diag.history.at(-1)); await page.waitForTimeout(1500); const after = pssMB();
  let bench = null; if (label.startsWith('strip run 1') || label.startsWith('photo')) bench = await page.evaluate(() => window.__viewer.benchmark(4)); const afterBench = pssMB(); clearInterval(tick);
  result.runs.push({ label, ok: rec.ok, wall_s: rec.wall_s, viewer_load_s: rec.viewer_load_s, glb_mb: +(rec.glb_bytes / 2 ** 20).toFixed(1), idle_pss_mb: Math.round(idle), peak_pss_mb: Math.round(peak), peak_above_idle_mb: Math.round(peak - idle), after_create_pss_mb: Math.round(after), after_render_sweep_pss_mb: Math.round(afterBench),
    stages: rec.worker.panels ? rec.worker.panels.map(p => ({ e: p.expression, depth_s: p.depth_s, mesh_s: p.mesh_s, encode_s: p.encode_s })) : { ...rec.worker, memory: undefined }, render_software_gl: bench, pss_series: series.filter((_, i) => i % 5 === 0) });
  console.log(label, 'wall', rec.wall_s, 's | idle', Math.round(idle), 'MB, peak', Math.round(peak), 'MB (+' + Math.round(peak - idle) + ')'); await ctx.close();
}
await run('strip run 1', (p) => p.click('#sampleBtn')); await run('strip run 2', (p) => p.click('#sampleBtn')); await run('photo run 1 (p3_beard.jpg)', async (p) => { await p.click('.seg button[data-kind=photo]'); await p.setInputFiles('#file', path.join(root, 'examples/test_portraits/p3_beard.jpg')); });
fs.writeFileSync(OUT, JSON.stringify(result, null, 1)); srv.kill(); console.log('written', OUT); process.exit(0);
