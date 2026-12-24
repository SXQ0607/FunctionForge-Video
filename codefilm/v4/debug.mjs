import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('D:/WBCC/tmp_scripts/flowforge/n8n/node_modules/playwright-core');
const ROOT = process.argv[2];

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const target = path.join(ROOT, decodeURIComponent(url.pathname));
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) { res.writeHead(404); res.end('nf'); return; }
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.ttf': 'font/ttf', '.glb': 'model/gltf-binary' };
  res.writeHead(200, { 'content-type': types[path.extname(target)] || 'application/octet-stream' });
  fs.createReadStream(target).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const browser = await chromium.launch({ executablePath: 'C:/Users/S/AppData/Local/ms-playwright/chromium-1259/chrome-win64/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
const errs = [];
page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
await page.goto('http://127.0.0.1:' + port + '/codefilm/v4/film_v4.html', { waitUntil: 'load' });
await page.waitForTimeout(4000);
const info = await page.evaluate(() => {
  const cs = [...document.querySelectorAll('canvas')].map((c) => ({ id: c.id, w: c.width, h: c.height, rect: { x: c.getBoundingClientRect().x, y: c.getBoundingClientRect().y, w: c.getBoundingClientRect().width, h: c.getBoundingClientRect().height } }));
  const two = document.getElementById('c');
  let dark = 0;
  if (two) {
    const d = two.getContext('2d').getImageData(0, 0, two.width, two.height).data;
    for (let i = 0; i < d.length; i += 4) { if (d[i] < 235 || d[i + 1] < 235 || d[i + 2] < 235) dark++; }
  }
  return { ready: window.__ready, dbg: window.__DBG || null, canvases: cs, darkPixels2d: dark, fonts: document.fonts.status };
});
console.log(JSON.stringify(info, null, 1));
console.log('errors:', errs.slice(0, 6));
await browser.close();
server.close();
