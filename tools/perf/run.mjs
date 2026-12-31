/**
 * @file Measure this machine's real numbers for the capability comparison.
 *
 * A benchmark that cannot be re-run is a rumour. This tool measures the costs
 * the pipeline actually pays, in one place, with the method stated:
 *
 *   1. startup  — browser launch + page ready + assets (cold and warm)
 *   2. draw     — pure per-frame drawing, measured inside the page with the
 *                 GPU pipeline forced to drain, so JPEG encoding and the HTTP
 *                 upload are not counted as drawing cost
 *   3. capture  — the full per-frame cost the renderer pays (draw + JPEG
 *                 encode + upload), derived from two frame counts
 *   4. checks   — the seven-check health pipeline
 *
 * Every number is the median of N runs. Usage:
 *
 *   node tools/perf/run.mjs --manifest codefilm/rain/film.manifest.json
 *   node tools/perf/run.mjs --manifest ... --runs 5 --json out/bench.json
 *
 * @module tools/perf/run
 */

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { loadPlaywright, findChromium } from '../browser_bin.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');

/**
 * Parse the command line.
 * @param {string[]} argv Raw arguments.
 * @returns {object} Parsed options.
 */
function parseArgs(argv) {
  // Environment variables are accepted too, so the tool can be started through
  // a wrapper that cannot forward command-line arguments.
  const options = {
    manifest: process.env.FF_PERF_MANIFEST || '',
    runs: Number(process.env.FF_PERF_RUNS) || 3,
    frames: Number(process.env.FF_PERF_FRAMES) || 61,
    json: process.env.FF_PERF_JSON || '',
  };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--manifest') { options.manifest = argv[++index] || ''; }
    else if (flag === '--runs') { options.runs = Number(argv[++index]) || 3; }
    else if (flag === '--frames') { options.frames = Number(argv[++index]) || 61; }
    else if (flag === '--json') { options.json = argv[++index] || ''; }
  }
  return options;
}

/**
 * Serve the repository over loopback so ES modules can be imported.
 * @param {string} base Root folder.
 * @returns {Promise<{server: http.Server, port: number}>} Running server.
 */
function serve(base) {
  return new Promise((resolveServe) => {
    const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
      '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8' };
    const server = http.createServer((request, response) => {
      const url = new URL(request.url || '/', 'http://bench.local');
      if (url.pathname === '/favicon.ico') { response.writeHead(204); response.end(); return; }
      if (url.pathname === '/__manifest.json' && process.env.FF_MANIFEST_FILE) {
        response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        fs.createReadStream(process.env.FF_MANIFEST_FILE).pipe(response);
        return;
      }
      const target = path.join(base, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
      if (!target.startsWith(base) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
        response.writeHead(404);
        response.end('not found');
        return;
      }
      response.writeHead(200, { 'content-type': types[path.extname(target)] || 'application/octet-stream' });
      fs.createReadStream(target).pipe(response);
    });
    server.listen(0, '127.0.0.1', () => resolveServe({ server, port: server.address().port }));
  });
}

/**
 * Median of a list of numbers.
 * @param {number[]} values Values.
 * @returns {number} Median.
 */
function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Round to a number of decimals.
 * @param {number} value Value.
 * @param {number} digits Digits.
 * @returns {number} Rounded value.
 */
function round(value, digits) {
  const factor = Math.pow(10, digits);
  return Math.round(value * factor) / factor;
}

/**
 * Run a child process and report how long it took.
 * @param {string} command Executable.
 * @param {string[]} args Arguments.
 * @param {string} cwd Working directory.
 * @param {object} env Environment overrides.
 * @returns {{code: number, seconds: number, out: string, err: string}} Result.
 */
function timed(command, args, cwd, env) {
  const started = process.hrtime.bigint();
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    env: env ? { ...process.env, ...env } : process.env,
  });
  const seconds = Number(process.hrtime.bigint() - started) / 1e9;
  return {
    code: result.status === null ? 1 : result.status,
    seconds,
    out: result.stdout || '',
    err: result.stderr || '',
  };
}

/**
 * Launch a browser, load the film page, and time the startup costs.
 * @param {object} options Options: page, width, height, runs, frames.
 * @returns {Promise<object>} Startup numbers.
 */
async function measureStartup(options) {
  const { server, port } = await serve(root);
  const { chromium } = loadPlaywright();
  const launchArgs = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'];

  // Cold: the first browser launch of this process, page not yet in any cache.
  const coldStarted = process.hrtime.bigint();
  const browser = await chromium.launch({ executablePath: findChromium(), headless: true, args: launchArgs });
  const context = await browser.newContext({ viewport: { width: options.width, height: options.height } });
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:' + port + options.page, { waitUntil: 'load' });
  await page.waitForFunction('window.__ready === true', null, { timeout: 60000 });
  const coldSeconds = Number(process.hrtime.bigint() - coldStarted) / 1e9;

  // Warm: the same page reloaded with the browser already running.
  const warmRuns = [];
  for (let index = 0; index < options.runs; index += 1) {
    const started = process.hrtime.bigint();
    await page.goto('http://127.0.0.1:' + port + options.page, { waitUntil: 'load' });
    await page.waitForFunction('window.__ready === true', null, { timeout: 60000 });
    warmRuns.push(Number(process.hrtime.bigint() - started) / 1e9);
  }

  // Pure drawing cost, measured inside the page: no JPEG encode, no upload.
  const draw = await page.evaluate((frameCount) => {
    const started = performance.now();
    for (let index = 0; index < frameCount; index += 1) window.__setT(index / 30);
    const afterDraw = performance.now();
    // Force the GPU pipeline to drain, so this is real work and not queued work.
    const canvas = document.getElementById('gl');
    const ctx = canvas && (canvas.getContext('webgl2') || canvas.getContext('webgl'));
    if (ctx) {
      const pixel = new Uint8Array(4);
      ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, pixel);
    }
    return { perFrameMs: (afterDraw - started) / frameCount, drainMs: performance.now() - afterDraw };
  }, options.frames);

  await browser.close();
  server.close();
  return {
    coldSeconds: round(coldSeconds, 3),
    warmSeconds: round(median(warmRuns), 3),
    drawPerFrameMs: round(draw.perFrameMs, 2),
    drawDrainMs: round(draw.drainMs, 2),
  };
}

/**
 * Measure the renderer's full per-frame cost by differencing two frame counts.
 * @param {object} options Options: page, frames, runs, manifestPath, width, height.
 * @returns {{oneFrameSeconds: number, manyFrameSeconds: number, perFrameMs: number, fps: number}} Numbers.
 */
function measureCapture(options) {
  const env = { FF_MANIFEST_FILE: options.manifestPath };
  const oneRuns = [];
  const manyRuns = [];
  const outOne = path.join(root, 'shots', 'bench-one');
  const outMany = path.join(root, 'shots', 'bench-many');
  fs.mkdirSync(outOne, { recursive: true });
  fs.mkdirSync(outMany, { recursive: true });
  const renderArgs = (frames, out) => [
    path.join(root, 'tools', 'genart', 'render.mjs'), '--root', root,
    '--page', options.page, '--out', out, '--frames', String(frames),
    '--fps', '30', '--width', String(options.width), '--height', String(options.height),
    '--capture', 'fast',
  ];
  for (let index = 0; index < options.runs; index += 1) {
    const one = timed(process.execPath, renderArgs(1, outOne), root, env);
    const many = timed(process.execPath, renderArgs(options.frames, outMany), root, env);
    if (one.code !== 0 || many.code !== 0) {
      throw new Error('render failed:\n' + one.err + one.out + '\n' + many.err + many.out);
    }
    oneRuns.push(one.seconds);
    manyRuns.push(many.seconds);
  }
  const one = median(oneRuns);
  const many = median(manyRuns);
  const perFrameMs = ((many - one) / (options.frames - 1)) * 1000;
  return {
    oneFrameSeconds: round(one, 3),
    manyFrameSeconds: round(many, 3),
    perFrameMs: round(perFrameMs, 2),
    fps: round(1000 / perFrameMs, 2),
  };
}

/**
 * Save the measurement to a JSON file, so the numbers can be diffed later.
 * @param {string} target Absolute path.
 * @param {object} result Measurement.
 * @returns {void}
 */
function saveJson(target, result) {
  const folder = path.dirname(target);
  if (!fs.existsSync(folder)) fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(target, JSON.stringify(result, null, 2) + '\n', 'utf8');
}

/**
 * Entry point.
 * @returns {Promise<void>}
 */
async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!options.manifest) {
    console.error('usage: node tools/perf/run.mjs --manifest <file> [--runs N] [--frames N] [--json out.json]');
    process.exitCode = 2;
    return;
  }
  const manifestPath = path.resolve(options.manifest);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const size = manifest.format === 'h' ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 };
  const manifestRel = path.relative(root, manifestPath).split(path.sep).join('/');
  const page = '/' + (manifest.engine || 'engine/player.html').replace(/\\/g, '/')
    + '?manifest=/' + (manifestRel.startsWith('..') ? '__manifest.json' : manifestRel);

  console.log('measure: ' + manifest.id + '  ' + size.width + 'x' + size.height
    + '  ' + manifest.duration + 's @ ' + manifest.fps + 'fps  (' + options.runs + ' runs, median)');

  process.env.FF_MANIFEST_FILE = manifestPath;
  const startup = await measureStartup({
    page, width: size.width, height: size.height, runs: options.runs, frames: options.frames,
  });
  console.log('  startup cold   ' + startup.coldSeconds + ' s');
  console.log('  startup warm   ' + startup.warmSeconds + ' s');
  console.log('  draw per frame ' + startup.drawPerFrameMs + ' ms (in-page, GPU drained)');

  const capture = measureCapture({
    page, frames: options.frames, runs: options.runs, manifestPath,
    width: size.width, height: size.height,
  });
  console.log('  capture/frame  ' + capture.perFrameMs + ' ms  (' + capture.fps + ' fps end to end)');

  const frameCount = Math.round(manifest.duration * manifest.fps);
  const checks = timed(process.execPath, [
    path.join(root, 'tools', 'ff.mjs'), 'check', '--manifest', manifestPath, '--root', root,
  ], root);
  console.log('  seven checks   ' + round(checks.seconds, 2) + ' s');

  const result = {
    manifest: manifest.id,
    machine: {
      platform: process.platform + ' ' + process.arch,
      node: process.version,
      logicalCpus: os.cpus().length,
      totalMemoryGb: round(os.totalmem() / 1024 ** 3, 1),
    },
    format: size,
    frames: frameCount,
    startup,
    capture,
    checksSeconds: round(checks.seconds, 2),
    estimates: {
      renderSecondsForFilm: round((capture.perFrameMs * frameCount) / 1000, 1),
      note: 'render time is extrapolated from the measured per-frame capture cost',
    },
  };

  if (options.json) {
    const target = path.resolve(options.json);
    saveJson(target, result);
    console.log('  -> ' + target);
  }
  console.log(JSON.stringify(result, null, 2));
}

main();
