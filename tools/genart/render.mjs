  /**
   * @file Render a generative-art sketch to a transparent PNG sequence.
   *
   * The sketch runs in a headless Chromium canvas, one frame at a time, so a
   * film can composite the result over rendered footage. Frames are a pure
   * function of the frame index, which keeps re-renders reproducible.
   *
   * Usage:
   *   node tools/genart/render.mjs --sketch rain --out out_gen/rain --frames 72 \
   *     --width 1080 --height 1920 --set DENSITY=140 --set COLOR=#cfe0f2
   */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, findChromium } from '../browser_bin.mjs';

  /**
   * Parse the command line.
   * @param {string[]} argv Raw arguments.
   * @returns {object} Parsed options.
   */
function parseArgs(argv) {
  const options = { sketch: 'rain', out: '', frames: 48, width: 1080, height: 1920,
    page: '', root: '', fps: 24, capture: 'screenshot', set: {} };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--set') {
      const pair = argv[index + 1] || '';
      const at = pair.indexOf('=');
      if (at > 0) {
        options.set[pair.slice(0, at)] = pair.slice(at + 1);
      }
      index += 1;
      continue;
    }
    const key = flag.replace(/^--/, '');
    if (['sketch', 'out', 'frames', 'width', 'height', 'page', 'root', 'fps', 'capture'].includes(key)) {
      options[key] = ['frames', 'width', 'height', 'fps'].includes(key)
        ? Number(argv[index + 1])
        : argv[index + 1];
      index += 1;
    }
  }
  return options;
}

  /**
   * Serve the sketch folder over loopback so ES modules can be imported.
   * @param {string} root Folder to serve.
   * @returns {Promise<{server: http.Server, port: number}>} Running server.
   */
function serve(root, outDir) {
  return new Promise((resolveServe) => {
    const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
      '.json': 'application/json; charset=utf-8' };
    const server = http.createServer((request, response) => {
      const url = new URL(request.url || '/', 'http://genart.local');
      if (request.method === 'POST' && url.pathname.startsWith('/__save/')) {
        const name = path.basename(url.pathname);
        const chunks = [];
        request.on('data', (chunk) => chunks.push(chunk));
        request.on('end', () => {
          fs.writeFileSync(path.join(outDir, name), Buffer.concat(chunks));
          response.writeHead(200);
          response.end('ok');
        });
        return;
      }
      if (url.pathname === '/favicon.ico') { response.writeHead(204); response.end(); return; }
      if (url.pathname === '/__manifest.json' && process.env.FF_MANIFEST_FILE) {
        response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        fs.createReadStream(process.env.FF_MANIFEST_FILE).pipe(response);
        return;
      }
      const target = path.join(root, decodeURIComponent(url.pathname === '/' ? '/runner.html' : url.pathname));
      if (!target.startsWith(root) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
        response.writeHead(404);
        response.end('not found');
        return;
      }
      response.writeHead(200, { 'content-type': types[path.extname(target)] || 'application/octet-stream' });
      fs.createReadStream(target).pipe(response);
    });
    server.listen(0, '127.0.0.1', () => {
      resolveServe({ server: server, port: server.address().port });
    });
  });
}

  /**
   * Entry point: render the sketch frames.
   * @returns {Promise<void>
   */
async function main() {
  const options = parseArgs(process.argv.slice(2));
  const here = path.dirname(fileURLToPath(import.meta.url));
  const outDir = path.resolve(options.out || path.join(here, 'out', options.sketch));
  fs.mkdirSync(outDir, { recursive: true });

  const root = options.root ? path.resolve(options.root) : here;
  const { server, port } = await serve(root, outDir);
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
  const params = encodeURIComponent(JSON.stringify(options.set));
  const target = options.page || ('/runner.html?sketch=' + options.sketch + '&params=' + params);
  await page.goto('http://127.0.0.1:' + port + target, { waitUntil: 'load' });
  try {
    await page.waitForFunction('window.SKETCH_READY === true || window.__ready === true', null, { timeout: 60000 });
  } catch (waitError) {
    console.log('PAGE NOT READY: ' + waitError.message);
    const state = await page.evaluate(() => ({ ready: window.__ready, hljs: typeof window.hljs, hasModule: !!document.querySelector('script[type=module]') })).catch(() => null);
    console.log('PAGE STATE: ' + JSON.stringify(state));
    if (errors.length) console.log('PAGE ERRORS:\n' + errors.join('\n'));
    throw waitError;
  }
  const drivesClock = await page.evaluate(() => typeof window.__setT === 'function');
  if (!drivesClock) {
    await page.evaluate(([w, h]) => window.SKETCH_SIZE(w, h), [options.width, options.height]);
  }

  for (let frame = 0; frame < options.frames; frame += 1) {
    await page.evaluate(([index, clock, fps]) => (clock ? window.__setT(index / fps) : window.SKETCH_DRAW(index)),
      [frame, drivesClock, options.fps]);
    if (errors.some((entry) => entry.startsWith('PAGEERROR:'))) {
      throw new Error('Page script error during render:\n' + errors.filter((e) => e.startsWith('PAGEERROR:')).join('\n'));
    }
    if (options.capture === 'fast') {
      await page.evaluate(async ([index, width, height]) => {
        // Composite the full DOM stack (#gl + overlay #c), matching what the viewer sees.
        // Previously this grabbed document.querySelector('canvas') (#gl only), dropping
        // every 2D layer and producing black frames for pure-2D films.
        const base = document.getElementById('c') || document.querySelector('canvas');
        const w = width || (base && base.width) || window.innerWidth;
        const h = height || (base && base.height) || window.innerHeight;
        let comp = window.__ffCompositeCanvas;
        if (!comp) {
          comp = document.createElement('canvas');
          window.__ffCompositeCanvas = comp;
        }
        if (comp.width !== w || comp.height !== h) { comp.width = w; comp.height = h; }
        const cctx = comp.getContext('2d');
        cctx.save();
        cctx.globalCompositeOperation = 'source-over';
        cctx.globalAlpha = 1;
        cctx.filter = 'none';
        const bg = getComputedStyle(document.body).backgroundColor || '#000000';
        cctx.fillStyle = bg === 'rgba(0, 0, 0, 0)' ? '#000000' : bg;
        cctx.fillRect(0, 0, w, h);
        for (const canvas of Array.from(document.querySelectorAll('canvas'))) {
          if (canvas === comp) continue;
          cctx.drawImage(canvas, 0, 0, w, h);
        }
        cctx.restore();
        const blob = await new Promise((resolve) => comp.toBlob(resolve, 'image/jpeg', 0.93));
        if (!blob) throw new Error('toBlob failed on composite canvas');
        const name = 'f_' + String(index).padStart(5, '0') + '.jpg';
        const response = await fetch('/__save/' + name, { method: 'POST', body: blob });
        if (!response.ok) throw new Error('frame upload failed: HTTP ' + response.status);
      }, [frame, options.width, options.height]);
    } else {
      const file = path.join(outDir, 'f_' + String(frame).padStart(4, '0') + '.png');
      await page.screenshot({ path: file, omitBackground: true });
    }
  }

  await browser.close();
  server.close();
  if (errors.length) console.log('ERRORS:\n' + errors.join('\n'));
  console.log('rendered ' + options.frames + ' frames'
    + (drivesClock ? ' of ' + target : ' of ' + options.sketch)
    + ' to ' + outDir + ' (' + options.width + 'x' + options.height + ')');
}

main();
