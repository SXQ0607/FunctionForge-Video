/**
 * @file Visual audit CLI: render a manifest in headless Chromium and judge each
 * sampled frame with the in-engine pixel + text-box audit.
 *
 * Usage:
 *   node tools/audit_visual.mjs --manifest codefilm/v5/film.manifest.json
 *   node tools/audit_visual.mjs --manifest ... --times 0.5,3,6 --json out.json
 *
 * Exit code 0 when every sampled frame passes, 1 otherwise.
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, findChromium } from './browser_bin.mjs';
import { loadManifest } from './manifest.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

/**
 * Serve the workspace over loopback.
 * @param {string} base Root folder.
 * @returns {Promise<{server: http.Server, port: number}>} Server handle.
 */
function serve(base) {
  return new Promise((resolve) => {
    const types = {
      '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
      '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8',
      '.ttf': 'font/ttf', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
    };
    const server = http.createServer((request, response) => {
      const url = new URL(request.url || '/', 'http://audit.local');
      if (url.pathname === '/favicon.ico') { response.writeHead(204); response.end(); return; }
      const target = path.join(base, decodeURIComponent(url.pathname));
      if (!target.startsWith(base) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
        response.writeHead(404);
        response.end('not found');
        return;
      }
      response.writeHead(200, { 'content-type': types[path.extname(target)] || 'application/octet-stream' });
      fs.createReadStream(target).pipe(response);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

/**
 * Pick evenly spaced sample times across the steady part of a film.
 *
 * The HUD fades in over the first 0.85s and out over the last 0.8s by design
 * (engine/modules/hud.js postOverlay), so frames inside those windows are
 * intentionally dim and would fail a tonal-range gate for the wrong reason.
 * Samples therefore start at 1.0s and stop 1.0s before the end whenever the
 * film is long enough to have a steady middle.
 * @param {number} duration Seconds.
 * @returns {number[]} Times.
 */
export function defaultTimes(duration) {
  const n = 6;
  const out = [];
  const head = Math.min(1.0, duration * 0.25);
  const tail = duration - Math.min(1.0, duration * 0.25);
  const span = Math.max(0, tail - head);
  for (let i = 0; i < n; i += 1) {
    out.push(Number((head + (span * i) / (n - 1 || 1)).toFixed(2)));
  }
  return out;
}

/**
 * The audit run. Only executes when this file is invoked as a CLI, so the
 * pure helpers above (defaultTimes) can be imported by the test suite without
 * launching a browser.
 * @returns {Promise<void>}
 */
async function main() {
  const options = { manifest: '', times: [], json: '', width: 1080, height: 1920, timeout: 60000 };
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--manifest') { options.manifest = argv[i + 1]; i += 1; }
    else if (flag === '--times') { options.times = (argv[i + 1] || '').split(',').map(Number).filter(Number.isFinite); i += 1; }
    else if (flag === '--json') { options.json = argv[i + 1]; i += 1; }
    else if (flag === '--timeout') { options.timeout = Number(argv[i + 1]); i += 1; }
  }

  if (!options.manifest) {
    console.error('usage: node tools/audit_visual.mjs --manifest <film.manifest.json> [--times 0.5,3,6] [--json out.json]');
    process.exitCode = 2;
    return;
  }

  const manifestPath = path.resolve(root, options.manifest);
  const { manifest, result } = loadManifest(manifestPath, { root });
  if (!result.ok) {
    console.error('manifest 不合法：\n  ' + result.errors.join('\n  '));
    process.exitCode = 1;
    return;
  }
  const W = manifest.format === 'h' ? 1920 : 1080;
  const H = manifest.format === 'h' ? 1080 : 1920;
  const times = options.times.length ? options.times : defaultTimes(Number(manifest.duration) || 8);
  const pagePath = '/engine/player.html?manifest=' + encodeURIComponent('/' + path.relative(root, manifestPath).replace(/\\/g, '/'));

  const { server, port } = await serve(root);
  let browser;
  try {
    const { chromium } = loadPlaywright();
    const executablePath = findChromium();
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'],
    });
  } catch (error) {
    // No browser available (e.g. a bare CI runner): this is a skip, not a
    // style failure of the film. Exit code 3 lets the report say "skip".
    server.close();
    console.error('VISUAL SKIP · 本机找不到可用的 Chromium / playwright-core：' + String(error.message || error).split('\n')[0]);
    process.exitCode = 3;
    return;
  }
  const context = await browser.newContext({ viewport: { width: W, height: H } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push('PAGEERROR: ' + error.message));
  await page.goto('http://127.0.0.1:' + port + pagePath, { waitUntil: 'load' });
  await page.waitForFunction('window.__ready === true', null, { timeout: options.timeout });

  const frames = [];
  for (const t of times) {
    const audit = await page.evaluate((time) => window.__auditFrame(time), t);
    frames.push(audit);
    const mark = audit.ok ? 'PASS' : 'FAIL';
    console.log('  [' + mark + '] t=' + t + 's  pixels=' + JSON.stringify(audit.pixels));
    for (const problem of audit.problems) console.log('        - ' + problem);
  }
  await browser.close();
  server.close();

  const failed = frames.filter((frame) => !frame.ok);
  const summary = {
    film: manifest.id || manifest.title,
    palette: manifest.palette,
    format: manifest.format,
    sampled: frames.length,
    failed: failed.length,
    ok: failed.length === 0 && errors.length === 0,
    errors,
    frames,
  };
  if (options.json) {
    fs.writeFileSync(path.resolve(root, options.json), JSON.stringify(summary, null, 1), 'utf8');
    console.log('json -> ' + options.json);
  }
  console.log('\n' + (summary.ok ? 'VISUAL OK' : 'VISUAL FAIL')
    + ' · ' + (frames.length - failed.length) + '/' + frames.length + ' 帧通过'
    + (errors.length ? ' · 页面错误 ' + errors.length : ''));
  process.exitCode = summary.ok ? 0 : 1;
}

if (process.argv[1] && process.argv[1].endsWith('audit_visual.mjs')) {
  await main();
}
