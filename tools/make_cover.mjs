/**
 * @file Render a film cover to PNG from the cover template.
 *
 * The cover is a template too: it reads the same palette and the same type
 * scale as the film, so the style auditor covers it as well.
 *
 * Usage:
 *   node tools/make_cover.mjs --title 函数锻造 --sub "画面是代码算出来的" \
 *     --bg shots/v5_still_title.png --out covers/函数锻造_封面.png \
 *     --template /codefilm/v5/cover.html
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
      const url = new URL(request.url || '/', 'http://cover.local');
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

const options = {
  title: '函数锻造', sub: '画面是代码算出来的', bg: '', out: 'covers/cover.png',
  template: '/codefilm/v5/cover.html', root: process.cwd(), width: 1080, height: 1440,
  kicker: 'CODE-DRIVEN FILM · 30 FPS · 0 元',
  url: 'github.com/SXQ0607/functionforge-video',
};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 1) {
  const flag = argv[i];
  if (!flag.startsWith('--')) continue;
  const key = flag.slice(2);
  if (key === 'width' || key === 'height') { options[key] = Number(argv[i + 1]); i += 1; continue; }
  if (key in options) { options[key] = argv[i + 1]; i += 1; }
}

const outPath = path.resolve(options.out);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
const root = path.resolve(options.root);
const { server, port } = await serve(root);
const { chromium } = loadPlaywright();
const browser = await chromium.launch({
  executablePath: findChromium(),
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'],
});
const context = await browser.newContext({
  viewport: { width: options.width, height: options.height },
  deviceScaleFactor: 1,
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push('PAGEERROR: ' + error.message));
page.on('response', (response) => { if (response.status() >= 400) errors.push('HTTP ' + response.status()); });

const query = new URLSearchParams({
  title: options.title,
  sub: options.sub,
  bg: options.bg ? '/' + path.relative(root, path.resolve(options.bg)).split(path.sep).join('/') : '',
  kicker: options.kicker,
  url: options.url,
});
await page.goto('http://127.0.0.1:' + port + options.template + '?' + query.toString(), { waitUntil: 'load' });
await page.waitForFunction('window.__ready === true', null, { timeout: 60000 });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: outPath });
if (errors.length) console.log(errors.join('\n'));
console.log('cover -> ' + outPath + ' (' + options.width + 'x' + options.height + ', '
  + Math.round(fs.statSync(outPath).size / 1024) + ' KB)');
await browser.close();
server.close();
