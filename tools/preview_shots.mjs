/**
 * @file Grab still frames from a film page at chosen timestamps.
 *
 * Usage:
 *   node tools/preview_shots.mjs --page /codefilm/v5/film_v5.html --times 0.2,5.5,16.5 \
 *       --out shots/v5 --width 1080 --height 1920
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { loadPlaywright, findChromium } from './browser_bin.mjs';

/**
 * Serve the workspace over loopback.
 * @param {string} root Root folder.
 * @returns {Promise<{server: http.Server, port: number}>} Server handle.
 */
function serve(root) {
  return new Promise((resolve) => {
    const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
      '.json': 'application/json; charset=utf-8', '.ttf': 'font/ttf', '.png': 'image/png' };
    const server = http.createServer((request, response) => {
      const url = new URL(request.url || '/', 'http://preview.local');
      if (url.pathname === '/favicon.ico') { response.writeHead(204); response.end(); return; }
      if (url.pathname === '/__manifest.json' && process.env.FF_MANIFEST_FILE) {
        response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        fs.createReadStream(process.env.FF_MANIFEST_FILE).pipe(response);
        return;
      }
      const target = path.join(root, decodeURIComponent(url.pathname));
      if (!target.startsWith(root) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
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

const options = { page: '', times: [], out: 'shots', width: 1080, height: 1920, root: process.cwd(), expectManifest: '' };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 1) {
  const flag = argv[i];
  if (flag === '--times') { options.times = (argv[i + 1] || '').split(',').map(Number); i += 1; }
  else if (flag === '--out') { options.out = argv[i + 1]; i += 1; }
  else if (flag === '--page') { options.page = argv[i + 1]; i += 1; }
  else if (flag === '--root') { options.root = argv[i + 1]; i += 1; }
  else if (flag === '--expect-manifest') { options.expectManifest = argv[i + 1]; i += 1; }
  else if (flag === '--manifest-file') { options.manifestFile = argv[i + 1]; i += 1; }
  else if (flag === '--timeout') { options.timeout = Number(argv[i + 1]); i += 1; }
  else if (flag === '--width') { options.width = Number(argv[i + 1]); i += 1; }
  else if (flag === '--height') { options.height = Number(argv[i + 1]); i += 1; }
}

const outDir = path.resolve(options.out);
fs.mkdirSync(outDir, { recursive: true });
const root = path.resolve(options.root);
const { server, port } = await serve(root);
const { chromium } = loadPlaywright();
const browser = await chromium.launch({
  executablePath: findChromium(),
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'],
});
const context = await browser.newContext({ viewport: { width: options.width, height: options.height } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push('PAGEERROR: ' + error.message));
page.on('console', (message) => { if (message.type() === 'error') errors.push('CONSOLE: ' + message.text()); });
page.on('response', (response) => { if (response.status() >= 400) errors.push('HTTP ' + response.status() + ' ' + response.url()); });
if (options.manifestFile) {
  process.env.FF_MANIFEST_FILE = path.resolve(options.manifestFile);
}
await page.goto('http://127.0.0.1:' + port + options.page, { waitUntil: 'load' });
try {
  await page.waitForFunction('window.__ready === true', null, { timeout: options.timeout || 45000 });
} catch (error) {
  console.log('NOT READY: ' + error.message);
  if (errors.length) console.log(errors.join('\n'));
  await browser.close();
  server.close();
  process.exit(1);
}
if (options.expectManifest) {
  const loaded = await page.evaluate(() => (window.__manifest && window.__manifest.id) || '');
  if (loaded !== options.expectManifest) {
    console.log('MANIFEST MISMATCH: expected ' + options.expectManifest + ', page loaded ' + (loaded || 'nothing'));
    await browser.close();
    server.close();
    process.exit(1);
  }
  console.log('manifest ok: ' + loaded);
  if (!options.times.length) {
    await browser.close();
    server.close();
    process.exit(0);
  }
}
for (const time of options.times) {
  await page.evaluate((value) => window.__setT(value), time);
  const name = 't' + String(time.toFixed(2)).replace('.', '_') + '.png';
  await page.screenshot({ path: path.join(outDir, name) });
  console.log('shot ' + name);
}
if (errors.length) console.log('ERRORS:\n' + errors.join('\n'));
await browser.close();
server.close();
if (errors.some((entry) => entry.startsWith('PAGEERROR:'))) process.exitCode = 1;
