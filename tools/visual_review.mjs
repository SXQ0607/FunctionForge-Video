/**
 * @file One-key visual review: a grid thumbnail, zoomed crops and a JSON report.
 *
 * The pixel+text gate (`audit_visual.mjs`) returns numbers; this tool returns
 * *pictures a small-vision model can actually read*: a thumbnail with a safe
 * area grid, local crops of the subtitle band and the data/chart region, and a
 * machine report of every text box that overlaps, overflows or fails contrast.
 *
 * Usage:
 *   node tools/visual_review.mjs --manifest codefilm/v5/film.manifest.json \
 *     --shots 3,9 --out shots/review_v5
 *   node tools/visual_review.mjs --manifest ... --compare old.png
 *
 * Outputs (in --out dir):
 *   t<time>_grid.jpg       full frame with safe-area grid + thirds
 *   t<time>_sub.jpg        bottom band (subtitle area) magnified 2x
 *   t<time>_data.jpg       middle band (data / focus area) magnified 2x
 *   t<time>_report.json    pixel metrics + every text box (overlap/contrast/overflow)
 *   compare_<time>.jpg     only with --compare: previous | current side by side
 *   review.json            summary of all sampled shots
 *
 * @module tools/visual_review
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
      const url = new URL(request.url || '/', 'http://review.local');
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
 * Parse command-line options.
 * @param {string[]} argv Arguments.
 * @returns {object} Options.
 */
function parseArgs(argv) {
  const options = { manifest: '', shots: [], out: '', compare: '', scale: 2 };
  for (let i = 0; i < argv.length; i += 1) {
    const f = argv[i];
    if (f === '--manifest') { options.manifest = argv[++i]; }
    else if (f === '--shots') { options.shots = (argv[++i] || '').split(',').map(Number).filter(Number.isFinite); }
    else if (f === '--out') { options.out = argv[++i]; }
    else if (f === '--compare') { options.compare = argv[++i]; }
  }
  return options;
}

/**
 * Build a grid-overlay + crop sheet inside the page and return JPEG data URLs.
 * @param {import('playwright-core').Page} page Browser page.
 * @param {number} t Time in seconds.
 * @param {object} geometry { W, H, safe }.
 * @returns {Promise<{grid: string, sub: string, data: string}>} Data URLs.
 */
async function compose(page, t, geometry) {
  return page.evaluate(({ time, geo }) => {
    const W = geo.W;
    const H = geo.H;
    const safe = geo.safe;
    // Composite the live frame (gl + overlay) first.
    const src = document.createElement('canvas');
    src.width = W;
    src.height = H;
    const sctx = src.getContext('2d');
    const bg = getComputedStyle(document.body).backgroundColor;
    sctx.fillStyle = bg && bg !== 'rgba(0, 0, 0, 0)' ? bg : '#05080E';
    sctx.fillRect(0, 0, W, H);
    for (const canvas of Array.from(document.querySelectorAll('canvas'))) {
      if (canvas === src) continue;
      sctx.drawImage(canvas, 0, 0, W, H);
    }

    /**
     * Draw the safe-area grid on a copy.
     * @returns {string} JPEG data URL.
     */
    function gridSheet() {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d');
      g.drawImage(src, 0, 0);
      g.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      g.lineWidth = 2;
      g.setLineDash([10, 8]);
      g.strokeRect(safe.x, safe.y, safe.w, safe.h);
      g.setLineDash([]);
      g.strokeStyle = 'rgba(255, 180, 92, 0.45)';
      g.lineWidth = 1;
      for (let i = 1; i < 3; i += 1) {
        g.beginPath();
        g.moveTo((W * i) / 3, 0);
        g.lineTo((W * i) / 3, H);
        g.stroke();
        g.beginPath();
        g.moveTo(0, (H * i) / 3);
        g.lineTo(W, (H * i) / 3);
        g.stroke();
      }
      return c.toDataURL('image/jpeg', 0.9);
    }

    /**
     * Crop + magnify a band of the frame.
     * @param {number} y0 Top of band.
     * @param {number} h Band height.
     * @param {number} scale Magnify.
     * @returns {string} JPEG data URL.
     */
    function crop(y0, h, scale) {
      const c = document.createElement('canvas');
      c.width = Math.round(W * scale);
      c.height = Math.round(h * scale);
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = true;
      g.drawImage(src, 0, y0, W, h, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.92);
    }

    const subTop = Math.max(0, H * 0.62);
    const dataTop = H * 0.22;
    return {
      grid: gridSheet(),
      sub: crop(subTop, H - subTop, 1.6),
      data: crop(dataTop, H * 0.5, 1.6),
    };
  }, { time: t, geo: geometry });
}

/**
 * Decode a data URL to a file.
 * @param {string} dataUrl Data URL.
 * @param {string} file Output path.
 * @returns {void}
 */
function writeDataUrl(dataUrl, file) {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  fs.writeFileSync(file, Buffer.from(base64, 'base64'));
}

/**
 * Write a side-by-side comparison sheet (previous | current).
 * @param {object} page Browser page.
 * @param {string} previous Path to previous image.
 * @param {string} currentPath Path to current image.
 * @param {string} outFile Output file.
 * @returns {Promise<void>}
 */
async function writeCompare(page, previous, currentPath, outFile) {
  const prevUrl = 'data:image/' + (previous.endsWith('.png') ? 'png' : 'jpeg')
    + ';base64,' + fs.readFileSync(previous).toString('base64');
  const curUrl = 'data:image/' + (currentPath.endsWith('.png') ? 'png' : 'jpeg')
    + ';base64,' + fs.readFileSync(currentPath).toString('base64');
  const out = await page.evaluate(async ({ a, b }) => {
    const load = (src) => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
    const [ia, ib] = await Promise.all([load(a), load(b)]);
    const h = 640;
    const wa = Math.round((ia.width / ia.height) * h);
    const wb = Math.round((ib.width / ib.height) * h);
    const c = document.createElement('canvas');
    c.width = wa + wb + 12;
    c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#101010';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(ia, 0, 0, wa, h);
    g.drawImage(ib, wa + 12, 0, wb, h);
    g.fillStyle = '#FFB35C';
    g.font = '600 22px sans-serif';
    g.fillText('BEFORE', 10, 28);
    g.fillText('AFTER', wa + 22, 28);
    return c.toDataURL('image/jpeg', 0.92);
  }, { a: prevUrl, b: curUrl });
  writeDataUrl(out, outFile);
}

/**
 * Reduce an audit JSON to the machine-review summary.
 * @param {object} audit Result of window.__auditFrame.
 * @returns {object} Summary.
 */
function summarise(audit) {
  const boxes = (audit.text && audit.text.boxes) || [];
  return {
    t: audit.t,
    ok: audit.ok,
    pixels: audit.pixels,
    problems: audit.problems,
    overlaps: audit.text ? audit.text.overlaps : [],
    outside: audit.text ? audit.text.outside : [],
    lowContrast: audit.text ? audit.text.lowContrast : [],
    boxes: boxes.map((b) => ({
      text: b.text, x: b.x, y: b.y, w: b.w, h: b.h, contrast: b.contrast, alpha: b.alpha,
    })),
  };
}

const options = parseArgs(process.argv.slice(2));
if (!options.manifest) {
  console.error('usage: node tools/visual_review.mjs --manifest <film.manifest.json> [--shots 1,5] [--out dir] [--compare prev.png]');
  process.exitCode = 2;
} else {
  const manifestPath = path.resolve(root, options.manifest);
  const { manifest, result } = loadManifest(manifestPath, { root });
  if (!result.ok) {
    console.error('manifest 不合法：\n  ' + result.errors.join('\n  '));
    process.exitCode = 1;
  } else {
    const W = manifest.format === 'h' ? 1920 : 1080;
    const H = manifest.format === 'h' ? 1080 : 1920;
    const times = options.shots.length
      ? options.shots
      : (() => {
        const d = Number(manifest.duration) || 8;
        return [d * 0.15, d * 0.5, d * 0.8].map((x) => Number(x.toFixed(2)));
      })();
    const outDir = path.resolve(root, options.out || path.join('shots', 'review_' + (manifest.id || 'film')));
    fs.mkdirSync(outDir, { recursive: true });
    const pagePath = '/engine/player.html?manifest='
      + encodeURIComponent('/' + path.relative(root, manifestPath).replace(/\\/g, '/'));

    const { server, port } = await serve(root);
    const { chromium } = loadPlaywright();
    const browser = await chromium.launch({
      executablePath: findChromium(),
      headless: true,
      args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'],
    });
    const context = await browser.newContext({ viewport: { width: W, height: H } });
    const page = await context.newPage();
    await page.goto('http://127.0.0.1:' + port + pagePath, { waitUntil: 'load' });
    await page.waitForFunction('window.__ready === true', null, { timeout: 60000 });

    // Safe rect mirrors __auditFrame (manifest.composition.safe or 5% margins).
    const safe = (manifest.composition && manifest.composition.safe) || {
      x: Math.round(W * 0.045), y: Math.round(H * 0.055),
      w: Math.round(W * 0.91), h: Math.round(H * 0.88),
    };
    const shots = [];
    for (const t of times) {
      const audit = await page.evaluate((time) => window.__auditFrame(time), t);
      await page.waitForTimeout(80);
      const sheets = await compose(page, t, { W, H, safe });
      const tag = 't' + String(t).replace('.', '_');
      const gridFile = path.join(outDir, tag + '_grid.jpg');
      const subFile = path.join(outDir, tag + '_sub.jpg');
      const dataFile = path.join(outDir, tag + '_data.jpg');
      writeDataUrl(sheets.grid, gridFile);
      writeDataUrl(sheets.sub, subFile);
      writeDataUrl(sheets.data, dataFile);
      const report = summarise(audit);
      fs.writeFileSync(path.join(outDir, tag + '_report.json'), JSON.stringify(report, null, 1), 'utf8');
      if (options.compare) {
        await writeCompare(page, path.resolve(root, options.compare), gridFile, path.join(outDir, 'compare_' + tag + '.jpg'));
      }
      shots.push({ time: t, ok: audit.ok, problems: audit.problems.length, grid: gridFile, sub: subFile, data: dataFile });
      console.log((audit.ok ? '  [OK] ' : '  [!!] ') + 't=' + t + 's  ' + (audit.ok ? '门禁通过' : audit.problems.length + ' 条问题'));
    }
    const summary = {
      film: manifest.id,
      palette: manifest.palette,
      format: manifest.format,
      outDir,
      shots,
      ok: shots.every((s) => s.ok),
      generatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(outDir, 'review.json'), JSON.stringify(summary, null, 1), 'utf8');
    console.log('\nreview -> ' + outDir + '  (' + shots.length + ' 张 · 每张 grid/sub/data + report.json)');
    console.log(summary.ok ? 'REVIEW OK' : 'REVIEW HAS ISSUES');
    await browser.close();
    server.close();
    process.exitCode = summary.ok ? 0 : 1;
  }
}
