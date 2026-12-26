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
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/**
 * Load the playwright browser API.
 * @returns {any} Playwright module.
 */
function loadPlaywright() {
  const candidates = ['playwright-core',
    'D:/WBCC/tmp_scripts/flowforge/n8n/node_modules/playwright-core'];
  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch {
      continue;
    }
  }
  throw new Error('playwright-core was not found');
}

/**
 * Locate the local Chromium build.
 * @returns {string|undefined} Executable path.
 */
function findChromium() {
  const base = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  if (!fs.existsSync(base)) return undefined;
  const builds = fs.readdirSync(base).filter((name) => name.startsWith('chromium-')).sort().reverse();
  for (const build of builds) {
    const exe = path.join(base, build, 'chrome-win64', 'chrome.exe');
    if (fs.existsSync(exe)) return exe;
  }
  return undefined;
}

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
await page.goto('http://127.0.0.1:' + port + options.page, { waitUntil: 'load' });
try {
  await page.waitForFunction('window.__ready === true', null, { timeout: 90000 });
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
