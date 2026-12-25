/**
 * @file Live preview: serve a film with a scrub bar and reload on change.
 *
 * The film page already exposes a virtual clock, so the preview drives it the
 * same way the renderer does. Change a number, the page reloads, drag the
 * scrub bar, the frame under the cursor is the frame that gets rendered.
 *
 * Usage:
 *   node tools/preview_server.mjs --manifest codefilm/v5/film.manifest.json --port 5173
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const clients = new Set();

/**
 * Serve the project root plus the preview page.
 * @param {string} root Project root.
 * @param {string} manifestPath Absolute path of the manifest.
 * @param {number} port Port to listen on.
 * @returns {Promise<void>} Resolves when the server is listening.
 */
export function startPreview(root, manifestPath, port) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const template = '/' + manifest.template.replace(/\\/g, '/');
  const types = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8', '.ttf': 'font/ttf', '.png': 'image/png',
    '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  };
  const server = http.createServer((request, response) => {
    const url = new URL(request.url || '/', 'http://preview.local');
    if (url.pathname === '/__reload') {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.write('data: reload\n\n');
      clients.add(response);
      request.on('close', () => clients.delete(response));
      return;
    }
    if (url.pathname === '/__preview') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(previewPage(template, manifest));
      return;
    }
    const target = path.join(root, decodeURIComponent(url.pathname === '/' ? '/__preview' : url.pathname));
    if (!target.startsWith(root) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
      response.writeHead(404);
      response.end('not found');
      return;
    }
    response.writeHead(200, { 'content-type': types[path.extname(target)] || 'application/octet-stream' });
    fs.createReadStream(target).pipe(response);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log('preview -> http://127.0.0.1:' + port + '/__preview');
  });

  const watched = [manifestPath];
  const stamps = new Map();
  const stamp = () => {
    for (const file of watched) {
      try {
        const value = fs.statSync(file).mtimeMs;
        if (stamps.get(file) && stamps.get(file) !== value) {
          for (const client of clients) client.write('data: reload\n\n');
        }
        stamps.set(file, value);
      } catch {
        // file may be mid-write; the next tick will pick it up
      }
    }
  };
  stamp();
  setInterval(stamp, 700);
  return new Promise(() => {});
}

/**
 * Build the preview page.
 * @param {string} template Path of the film page.
 * @param {object} manifest Film manifest.
 * @returns {string} HTML source.
 */
function previewPage(template, manifest) {
  const duration = Number(manifest.duration || 18);
  const fps = Number(manifest.fps || 30);
  return [
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
    '<title>preview · ' + manifest.title + '</title>',
    '<style>',
    'html,body{margin:0;background:#0B111B;color:#CEDCEB;font:14px Consolas,monospace}',
    '#wrap{display:flex;flex-direction:column;align-items:center;gap:12px;padding:16px}',
    '#frame{width:405px;height:720px;border:1px solid #2A3646;background:#05080E}',
    '#bar{display:flex;align-items:center;gap:12px;width:405px}',
    'input[type=range]{flex:1}',
    '</style></head><body>',
    '<div id="wrap"><div id="frame"><iframe id="film" src="' + template + '" style="width:405px;height:720px;border:0"></iframe></div>',
    '<div id="bar"><button id="play">play</button>',
    '<input id="scrub" type="range" min="0" max="' + (duration * fps) + '" value="0">',
    '<span id="time">0.00 / ' + duration.toFixed(2) + 's</span></div></div>',
    '<script>',
    'const iframe = document.getElementById("film");',
    'const scrub = document.getElementById("scrub");',
    'const time = document.getElementById("time");',
    'const play = document.getElementById("play");',
    'let playing = false; let raf = 0; let last = 0;',
    'function setFrame(frame){',
    '  const t = frame / ' + fps + ';',
    '  try { iframe.contentWindow.__setT(t); } catch (e) {}',
    '  time.textContent = t.toFixed(2) + " / ' + duration.toFixed(2) + 's";',
    '}',
    'scrub.addEventListener("input", () => { playing = false; play.textContent = "play"; setFrame(Number(scrub.value)); });',
    'function tick(now){',
    '  if (!playing) return;',
    '  const dt = last ? (now - last) / 1000 : 0; last = now;',
    '  let frame = Number(scrub.value) + dt * ' + fps + ';',
    '  if (frame > ' + (duration * fps) + ') frame = 0;',
    '  scrub.value = String(frame);',
    '  setFrame(frame);',
    '  raf = requestAnimationFrame(tick);',
    '}',
    'play.addEventListener("click", () => {',
    '  playing = !playing; play.textContent = playing ? "pause" : "play";',
    '  if (playing) { last = 0; raf = requestAnimationFrame(tick); } else cancelAnimationFrame(raf);',
    '});',
    'const source = new EventSource("/__reload");',
    'source.onmessage = () => { iframe.contentWindow.location.reload(); };',
    '</script></body></html>',
  ].join('\n');
}
