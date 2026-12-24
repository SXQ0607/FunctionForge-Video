  /**
   * @file Browser acceptance test for the Mini App client.
   *
   * Boots the real Node runtime, opens the surface path in Chromium and checks
   * that the world comes up: the page reports ready, the loader is gone, the
   * canvas has a real size, no request fails and no console error appears. A
   * frame is written outside the package so it can be reviewed.
   *
   * Usage: node tools/test_browser_boot.mjs [packageRoot]
   */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const fallback = path.join(here, '..', 'miniapps', 'juzhimao-ledger');
const root = path.resolve(process.argv[2] || fallback);
const shotDir = path.join(here, '..', 'shots');
const shotFile = path.join(shotDir, 'miniapp_boot.jpg');
const PORT = 8212;

/**
 * Locate a usable playwright-core build.
 * @returns {any} The playwright browser API.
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
 * Find the Chromium build in the playwright cache.
 * @returns {string|null} Executable path, or null when none is installed.
 */
function findChromium() {
  const base = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  if (!fs.existsSync(base)) {
    return null;
  }
  const builds = fs.readdirSync(base)
    .filter((name) => name.startsWith('chromium-')).sort().reverse();
  for (const build of builds) {
    const exe = path.join(base, build, 'chrome-win64', 'chrome.exe');
    if (fs.existsSync(exe)) {
      return exe;
    }
  }
  return null;
}

const { start } = await import(pathToFileURL(path.join(root, 'miniapp', 'node', 'server.mjs')).href);
const { chromium } = loadPlaywright();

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

const life = await start(context);
const browser = await chromium.launch({
  executablePath: findChromium() || undefined,
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist',
    '--disable-gpu-sandbox', '--hide-scrollbars', '--force-device-scale-factor=1'],
});
const browserContext = await browser.newContext({
  viewport: { width: 1080, height: 1920 },
  deviceScaleFactor: 1,
});
const page = await browserContext.newPage();

const badRequests = [];
const consoleErrors = [];
page.on('response', (response) => {
  if (response.status() >= 400) {
    badRequests.push(response.status() + ' ' + response.url());
  }
});
page.on('requestfailed', (request) => {
  badRequests.push('failed ' + request.url());
});
page.on('console', (message) => {
  if (message.type() === 'error') {
    consoleErrors.push(message.text());
  }
});
page.on('pageerror', (error) => {
  consoleErrors.push('pageerror ' + error.message);
});

await page.goto('http://127.0.0.1:' + PORT + '/dashboard', { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction('window.WORLD && window.WORLD.ready === true', null, { timeout: 240000 });
await page.waitForTimeout(2500);

const title = await page.title();
check('the page title names the board', title.includes('百物账房'), title);

const canvas = await page.evaluate(() => {
  const element = document.querySelector('canvas');
  return element ? { width: element.width, height: element.height } : null;
});
check('a WebGL canvas is present', canvas !== null, 'no canvas found');
check('the canvas is drawn at full size', !!canvas && canvas.width >= 1000 && canvas.height >= 1800,
  canvas ? canvas.width + 'x' + canvas.height : 'none');

const loaderGone = await page.evaluate(() => {
  const loader = document.getElementById('load');
  if (!loader) return true;
  const style = window.getComputedStyle(loader);
  return style.display === 'none' || style.visibility === 'hidden' || loader.offsetParent === null;
});
check('the loading cover is gone', loaderGone, 'the loader is still visible');

const hud = await page.evaluate(() => document.querySelectorAll('#tools button').length);
check('the HUD exposes its four tools', hud === 4, 'found ' + hud);

check('no request failed', badRequests.length === 0, badRequests.join(' | '));
check('no console error', consoleErrors.length === 0, consoleErrors.join(' | '));

fs.mkdirSync(shotDir, { recursive: true });
await page.screenshot({ path: shotFile, type: 'jpeg', quality: 90 });
console.log('frame written to ' + shotFile);

await browser.close();
await life.dispose();

console.log(checks + ' checks, ' + failures.length + ' failed');
if (failures.length > 0) {
  failures.forEach((entry) => console.error('FAIL: ' + entry));
  process.exitCode = 1;
}
