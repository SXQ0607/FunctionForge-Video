// Generic parallel frame renderer for FunctionForge manifest player (K1/FF native, GPU workers).
// Usage:
//   node tools/render_manifest_parallel.mjs --manifest <path/to/film.manifest.json> [--workers 6] [--width 1920] [--height 1080]
// Writes <manifest_dir>/frames/f_%05d.jpg (also honors manifest.output.frames when provided via --out).

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
function argVal(name, def) {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
}

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(argVal('--root', defaultRoot));
const manifestArg = argVal('--manifest', '');
if (!manifestArg) { console.error('Missing --manifest'); process.exit(2); }
const manifestPath = path.resolve(root, manifestArg);
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
const outDir = path.resolve(root, argVal('--out', manifest.output && manifest.output.frames ? manifest.output.frames : path.join(path.dirname(path.relative(root, manifestPath)), 'frames')));
fs.mkdirSync(outDir, { recursive: true });
for (const f of fs.readdirSync(outDir)) {
  if (f.endsWith('.jpg')) fs.unlinkSync(path.join(outDir, f));
}
process.env.FF_MANIFEST_FILE = manifestPath;
const relManifestUrl = '/' + path.relative(root, manifestPath).replace(/\\/g, '/');

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.ttf': 'font/ttf', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://render.local');
  if (url.pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  if (req.method === 'POST' && url.pathname.startsWith('/__save/')) {
    const name = path.basename(url.pathname);
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      fs.writeFileSync(path.join(outDir, name), Buffer.concat(chunks));
      res.writeHead(200); res.end('ok');
    });
    return;
  }
  if (url.pathname === '/__manifest.json' || url.pathname === relManifestUrl || url.pathname === '/film.manifest.json') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    fs.createReadStream(manifestPath).pipe(res);
    return;
  }
  const target = path.join(root, decodeURIComponent(url.pathname));
  if (!target.startsWith(root) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'content-type': types[path.extname(target)] || 'application/octet-stream' });
  fs.createReadStream(target).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const { loadPlaywright, findChromium } = await import(pathToFileURL(path.join(root, 'tools/browser_bin.mjs')).href);
const { chromium } = loadPlaywright();

const fps = manifest.fps || 30;
const totalFrames = Math.round(manifest.duration * fps);
const W = Number(argVal('--width', 1920)), H = Number(argVal('--height', 1080));
const workers = Number(argVal('--workers', 6));
const per = Math.ceil(totalFrames / workers);
const tStart = Date.now();
let doneCount = 0;

async function runWorker(w) {
  await new Promise((r) => setTimeout(r, w * 900));
  const f0 = w * per;
  const f1 = Math.min(totalFrames, f0 + per);
  if (f0 >= f1) return;
  const browser = await chromium.launch({
    executablePath: findChromium(), headless: true,
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'],
  });
  try {
    const context = await browser.newContext({ viewport: { width: W, height: H } });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    const url = 'http://127.0.0.1:' + port + '/engine/player.html?manifest=' + encodeURIComponent(relManifestUrl);
    await page.goto(url, { waitUntil: 'load' });
    try { await page.waitForFunction('window.__ready === true', null, { timeout: 150000 }); } catch (e) { console.error('worker ' + w + ' ready timeout: ' + pageErrors.join(' | ')); throw e; }
    console.log('worker ' + w + ' ready, frames ' + f0 + '..' + f1);
    const loadedId = await page.evaluate(() => window.__manifest && window.__manifest.id);
    if (loadedId !== manifest.id) throw new Error('manifest mismatch ' + loadedId);

    for (let index = f0; index < f1; index += 1) {
      await page.evaluate(([idx, f]) => window.__setT(idx / f), [index, fps]);
      await page.evaluate(async ([idx, width, height]) => {
        const base = document.getElementById('c') || document.querySelector('canvas');
        const w = width || (base && base.width) || window.innerWidth;
        const h = height || (base && base.height) || window.innerHeight;
        let comp = window.__ffCompositeCanvas;
        if (!comp) { comp = document.createElement('canvas'); window.__ffCompositeCanvas = comp; }
        if (comp.width !== w || comp.height !== h) { comp.width = w; comp.height = h; }
        const cctx = comp.getContext('2d');
        cctx.save();
        cctx.globalCompositeOperation = 'source-over';
        cctx.globalAlpha = 1; cctx.filter = 'none';
        const bg = getComputedStyle(document.body).backgroundColor || '#000000';
        cctx.fillStyle = bg === 'rgba(0, 0, 0, 0)' ? '#000000' : bg;
        cctx.fillRect(0, 0, w, h);
        for (const canvas of Array.from(document.querySelectorAll('canvas'))) {
          if (canvas === comp) continue;
          cctx.drawImage(canvas, 0, 0, w, h);
        }
        cctx.restore();
        const blob = await new Promise((resolve) => comp.toBlob(resolve, 'image/jpeg', 0.94));
        const name = 'f_' + String(idx).padStart(5, '0') + '.jpg';
        const resp = await fetch('/__save/' + name, { method: 'POST', body: blob });
        if (!resp.ok) throw new Error('upload failed ' + idx);
      }, [index, W, H]);
      doneCount += 1;
      if (doneCount % 120 === 0) {
        const secs = (Date.now() - tStart) / 1000;
        console.log('rendered ' + doneCount + '/' + totalFrames + ' frames (' + secs.toFixed(1) + 's)');
      }
    }
    if (pageErrors.length) throw new Error('page errors in worker ' + w + ': ' + pageErrors.join('; '));
  } finally {
    await browser.close();
  }
}

await Promise.all(Array.from({ length: workers }, (_, i) => runWorker(i)));
const jpgs = fs.readdirSync(outDir).filter((f) => f.endsWith('.jpg'));
console.log('DONE ' + jpgs.length + ' frames in ' + ((Date.now() - tStart) / 1000).toFixed(1) + 's');
if (jpgs.length !== totalFrames) { console.error('FRAME COUNT MISMATCH'); process.exit(2); }
server.close();
