  /**
   * @file HTTP contract test for the Mini App Node runtime.
   *
   * Starts the real entry point on a loopback port and checks the contract the
   * board relies on: page routes, MIME types, byte ranges for media, traversal
   * blocking, method handling, and that dispose() closes the listener in time.
   *
   * Usage: node tools/test_server.mjs [packageRoot]
   * Exit code 0 when every assertion holds, 1 otherwise.
   */

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const fallback = path.join(here, '..', 'miniapps', 'juzhimao-ledger');
const root = path.resolve(process.argv[2] || fallback);
const PORT = 8211;

const { start } = await import(pathToFileURL(path.join(root, 'miniapp', 'node', 'server.mjs')).href);

const controller = new AbortController();
const context = {
  pluginRoot: root,
  listen: { host: '127.0.0.1', port: PORT },
  signal: controller.signal,
  logger: { info() {}, warn() {}, error(...parts) { console.log('server-error', ...parts); } },
};

const failures = [];
let checks = 0;

/**
 * Record the outcome of one assertion.
 * @param {string} name What was checked.
 * @param {boolean} ok Whether it held.
 * @param {string} [detail] Extra context shown when it fails.
 * @returns {void}
 */
function check(name, ok, detail) {
  checks += 1;
  if (ok) {
    console.log('  ok   ' + name);
    return;
  }
  failures.push(name + (detail ? ' - ' + detail : ''));
  console.log('  FAIL ' + name + (detail ? ' - ' + detail : ''));
}

/**
 * Issue one request and summarise the answer.
 * @param {string} urlPath Path to request.
 * @param {RequestInit} [init] Fetch options.
 * @returns {Promise<{status: number, type: string, range: string, length: number, body: string}>}
 */
async function request(urlPath, init) {
  const response = await fetch('http://127.0.0.1:' + PORT + urlPath, init);
  const head = init && init.method === 'HEAD';
  const buffer = head ? Buffer.alloc(0) : Buffer.from(await response.arrayBuffer());
  return {
    status: response.status,
    type: response.headers.get('content-type') || '',
    range: response.headers.get('content-range') || '',
    length: buffer.length,
    body: head ? '' : buffer.toString('utf8'),
  };
}

const life = await start(context);

console.log('routes and MIME types');
const cases = [
  { name: 'dashboard', path: '/dashboard', status: 200, type: 'text/html' },
  { name: 'root', path: '/', status: 200, type: 'text/html' },
  { name: 'client module', path: '/src/world.js', status: 200, type: 'text/javascript' },
  { name: 'layer manifest', path: '/assets/iptex/layers.json', status: 200, type: 'application/json' },
  { name: 'model binary', path: '/assets/models/props/table_02.glb', status: 200, type: 'model/gltf-binary' },
  { name: 'voice clip', path: '/assets/audio/vo/vo_greet.mp3', status: 200, type: 'audio/mpeg' },
  { name: 'episode clip', path: '/assets/video/ip_clip_01.mp4', status: 200, type: 'video/mp4' },
  { name: 'unknown file', path: '/nope.js', status: 404, type: 'application/json' },
];
for (const item of cases) {
  const result = await request(item.path);
  check(item.name + ' -> ' + item.status, result.status === item.status, 'got ' + result.status);
  check(item.name + ' content type', result.type.startsWith(item.type), result.type);
}

console.log('traversal is blocked');
for (const escape of ['/%2e%2e/package.json', '/%2e%2e/%2e%2e/workspace/secret', '/assets/../../package.json']) {
  const result = await request(escape);
  check(escape + ' is not served', result.status !== 200 && !result.body.includes('miniApp'),
    'status ' + result.status);
}

console.log('byte ranges');
const rangeStart = await request('/assets/video/ip_clip_01.mp4', { headers: { Range: 'bytes=0-1023' } });
check('prefix range is 206', rangeStart.status === 206, 'got ' + rangeStart.status);
check('prefix range body size', rangeStart.length === 1024, 'got ' + rangeStart.length);
check('prefix range header', rangeStart.range.startsWith('bytes 0-1023/'), rangeStart.range);
const rangeEnd = await request('/assets/video/ip_clip_01.mp4', { headers: { Range: 'bytes=-512' } });
check('suffix range is 206', rangeEnd.status === 206, 'got ' + rangeEnd.status);
check('suffix range body size', rangeEnd.length === 512, 'got ' + rangeEnd.length);

console.log('methods');
const head = await request('/dashboard', { method: 'HEAD' });
check('HEAD is 200', head.status === 200, 'got ' + head.status);
check('HEAD carries no body', head.length === 0, 'got ' + head.length);
const post = await request('/dashboard', { method: 'POST' });
check('POST is 405', post.status === 405, 'got ' + post.status);

console.log('payload shape');
const layers = await (await fetch('http://127.0.0.1:' + PORT + '/assets/iptex/layers.json')).json();
const layerNames = Object.keys(layers.layers || {});
check('all seven layers are present', layerNames.length === 7, layerNames.join(','));
const html = await (await fetch('http://127.0.0.1:' + PORT + '/dashboard')).text();
check('page carries the board title', html.includes('百物账房'), '');

console.log('dispose');
const disposeStarted = Date.now();
await life.dispose();
const disposeMs = Date.now() - disposeStarted;
check('dispose finishes within 2s', disposeMs < 2000, disposeMs + 'ms');
let closed = false;
try {
  await fetch('http://127.0.0.1:' + PORT + '/dashboard');
} catch {
  closed = true;
}
check('the listener is closed after dispose', closed, 'the port still answered');

console.log(checks + ' checks, ' + failures.length + ' failed');
if (failures.length > 0) {
  failures.forEach((entry) => console.error('FAIL: ' + entry));
  process.exitCode = 1;
}
