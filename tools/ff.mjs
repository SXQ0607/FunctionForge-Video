/**
 * @file The FunctionForge command line: one manifest in, one film out.
 *
 * ff build   reads a manifest, regenerates the timeline, renders every frame,
 *            encodes, mixes the audio, renders the cover, then runs the checks
 *            and writes a report. It exits non-zero when a check is red, so a
 *            broken film can never quietly ship.
 * ff check   runs the checks alone, for a film that is already rendered.
 * ff preview serves the film with a scrub bar and live reload.
 * ff cover   renders the cover only.
 * ff init    scaffolds a new manifest.
 *
 * Usage:
 *   node tools/ff.mjs build --manifest codefilm/v5/film.manifest.json
 *   node tools/ff.mjs check  --manifest codefilm/v5/film.manifest.json
 *   node tools/ff.mjs preview --manifest codefilm/v5/film.manifest.json
 */

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { findFfmpeg, findPython } from './ffbin.mjs';
import { loadManifest, validateManifest, writeTimeline } from './manifest.mjs';
import { buildReport, writeReport } from './report.mjs';

/**
 * Parse the command line.
 * @param {string[]} argv Raw arguments.
 * @returns {object} Parsed options.
 */
export function parseArgs(argv) {
  const options = { command: argv[0], manifest: '', root: '', skipAudio: false, skipCover: false, port: 5173 };
  for (let i = 1; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--manifest') { options.manifest = argv[i + 1]; i += 1; }
    else if (flag === '--root') { options.root = argv[i + 1]; i += 1; }
    else if (flag === '--port') { options.port = Number(argv[i + 1]); i += 1; }
    else if (flag === '--skip-audio') options.skipAudio = true;
    else if (flag === '--skip-cover') options.skipCover = true;
  }
  return options;
}

/**
 * Resolve the project root: the folder that holds tools/.
 * @param {string} given Root given on the command line.
 * @returns {string} Absolute root path.
 */
function resolveRoot(given) {
  if (given) return path.resolve(given);
  return path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\//, '')), '..');
}

/**
 * Run a child process and stream its output.
 * @param {string} command Executable.
 * @param {string[]} args Arguments.
 * @param {string} cwd Working directory.
 * @returns {number} Exit code.
 */
function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: false });
  return result.status === null ? 1 : result.status;
}

/**
 * Run a child process and capture its output.
 * @param {string} command Executable.
 * @param {string[]} args Arguments.
 * @param {string} cwd Working directory.
 * @returns {{code: number, out: string}} Result.
 */
function capture(command, args, cwd) {
  try {
    const out = execFileSync(command, args, { cwd, encoding: 'utf8' });
    return { code: 0, out: out || '' };
  } catch (error) {
    return { code: error.status === undefined ? 1 : error.status, out: (error.stdout || '') + (error.stderr || '') };
  }
}

/**
 * Frame size of a format.
 * @param {string} format Format key, h or v.
 * @returns {{width: number, height: number}} Frame size.
 */
export function frameSize(format) {
  return format === 'h' ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 };
}

/**
 * Build the film described by a manifest.
 * @param {object} options Command options.
 * @returns {number} Exit code.
 */
export function build(options) {
  const root = resolveRoot(options.root);
  const manifestPath = path.resolve(root, options.manifest);
  const { manifest, result } = loadManifest(manifestPath);
  if (!result.ok) {
    console.log('manifest 不合法：');
    for (const error of result.errors) console.log('  - ' + error);
    return 1;
  }
  console.log('film ' + manifest.id + ' · ' + manifest.title
    + ' · ' + manifest.palette + '/' + manifest.format + ' · ' + manifest.duration + 's');

  if (manifest.timelineModule) {
    writeTimeline(manifestPath, path.resolve(root, manifest.timelineModule));
    console.log('timeline -> ' + manifest.timelineModule);
  }
  const engine = manifest.engine || manifest.template;
  if (!engine) {
    console.log('manifest needs an engine page');
    return 1;
  }

  const manifestRelative = path.relative(root, manifestPath).split(path.sep).join('/');
  const page = '/' + engine.replace(/\\/g, '/')
    + '?manifest=/' + manifestRelative;

  // Guard: the page must actually load this manifest, or we render the wrong film.
  const verify = spawnSync(process.execPath, [
    path.join(root, 'tools', 'preview_shots.mjs'),
    '--root', root,
    '--page', page,
    '--expect-manifest', manifest.id,
    '--out', path.join(root, 'shots', 'verify'),
  ], { cwd: root, encoding: 'utf8' });
  if (verify.status !== 0) {
    console.log((verify.stdout || '') + (verify.stderr || ''));
    console.log('manifest check failed: the page did not load ' + manifest.id);
    return 1;
  }

  const size = frameSize(manifest.format);
  const frames = manifest.output.frames
    ? path.resolve(root, manifest.output.frames)
    : path.join(root, 'shots', manifest.id + '_frames');
  fs.mkdirSync(frames, { recursive: true });
  const frameCount = Math.round(manifest.duration * manifest.fps);
  console.log('render ' + frameCount + ' frames at ' + size.width + 'x' + size.height);
  const renderCode = run(process.execPath, [
    path.join(root, 'tools', 'genart', 'render.mjs'),
    '--root', root,
    '--page', page,
    '--out', frames,
    '--frames', String(frameCount),
    '--fps', String(manifest.fps),
    '--width', String(size.width),
    '--height', String(size.height),
    '--capture', 'fast',
  ], root);
  if (renderCode !== 0) {
    console.log('render failed');
    return renderCode;
  }

  const ffmpeg = findFfmpeg();
  const video = path.resolve(root, manifest.output.video);
  fs.mkdirSync(path.dirname(video), { recursive: true });
  const encode = run(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-framerate', String(manifest.fps),
    '-i', path.join(frames, 'f_%05d.jpg'),
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '19', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
    video,
  ], root);
  if (encode !== 0) {
    console.log('encode failed');
    return encode;
  }
  console.log('video -> ' + manifest.output.video);

  if (manifest.audio && !options.skipAudio) {
    const python = findPython();
    if (manifest.audio.voice) {
      const voiceScript = path.resolve(root, manifest.audio.voice);
      if (fs.existsSync(voiceScript)) {
        const code = run(python, [voiceScript, '--root', path.dirname(voiceScript)], root);
        if (code !== 0) console.log('voice synthesis failed, continuing without voice');
      }
    }
    if (manifest.audio.bed) {
      const bedScript = path.resolve(root, manifest.audio.bed);
      if (fs.existsSync(bedScript)) {
        const code = run(python, [bedScript, '--video', manifest.output.video], root);
        if (code !== 0) console.log('audio mix failed');
      }
    }
  }

  if (manifest.cover && manifest.output.cover && !options.skipCover) {
    const cover = path.resolve(root, manifest.output.cover);
    fs.mkdirSync(path.dirname(cover), { recursive: true });
    let background = manifest.cover.background ? path.resolve(root, manifest.cover.background) : '';
    if (!background && fs.existsSync(video)) {
      background = path.join(path.dirname(video), manifest.id + '_cover_bg.png');
      run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(manifest.cover.at || 2.4),
        '-i', video, '-frames:v', '1', background], root);
    }
    const code = run(process.execPath, [
      path.join(root, 'tools', 'make_cover.mjs'),
      '--root', root,
      '--bg', background,
      '--out', manifest.output.cover,
      '--title', manifest.cover.title || manifest.title,
      '--sub', manifest.cover.sub || '',
      '--template', manifest.cover.template || '/codefilm/v5/cover.html',
      '--width', String(manifest.cover.width || 1080),
      '--height', String(manifest.cover.height || 1440),
    ], root);
    if (code === 0) console.log('cover -> ' + manifest.output.cover);
  }

  return check(options, manifest, manifestPath, root);
}

/**
 * Run the checks for a film and write the report.
 * @param {object} options Command options.
 * @param {object} [manifest] Manifest, loaded when not given.
 * @param {string} [manifestPath] Manifest path.
 * @param {string} [root] Project root.
 * @returns {number} Exit code.
 */
export function check(options, manifest, manifestPath, root) {
  const projectRoot = root || resolveRoot(options.root);
  const file = manifestPath || path.resolve(projectRoot, options.manifest);
  const film = manifest || loadManifest(file).manifest;
  const sources = (film.sources || []).map((source) => path.resolve(projectRoot, source));
  const template = (film.engine || film.template)
    ? path.resolve(projectRoot, film.engine || film.template) : '';
  const video = film.output && film.output.video ? path.resolve(projectRoot, film.output.video) : '';
  const report = buildReport(film, { root: projectRoot, sources, template, video, manifestPath: file });
  const outDir = path.resolve(projectRoot, (film.output && film.output.reportDir) || path.join('reports', film.id));
  const written = writeReport(report, outDir);
  console.log('report -> ' + written.markdown);
  for (const entry of report.checks) {
    const mark = entry.status === 'pass' ? 'PASS' : (entry.status === 'skip' ? 'SKIP' : 'FAIL');
    console.log('  ' + mark + '  ' + entry.name + '  ' + entry.detail);
  }
  return report.status === 'pass' ? 0 : 1;
}

/**
 * Entry point.
 * @returns {void}
 */
async function main() {
  const options = parseArgs(process.argv.slice(2));
  const root = resolveRoot(options.root);
  if (options.command === 'build') {
    process.exitCode = build(options);
    return;
  }
  if (options.command === 'check' || options.command === 'report') {
    process.exitCode = check(options);
    return;
  }
  if (options.command === 'preview') {
    const { startPreview } = await import('./preview_server.mjs');
    startPreview(root, options.manifest, options.port);
    return;
  }
  if (options.command === 'init') {
    const { skeletonManifest } = await import('./manifest.mjs');
    const dir = path.resolve(root, process.argv[3] || 'codefilm/new');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'film.manifest.json');
    fs.writeFileSync(file, JSON.stringify(skeletonManifest(), null, 2), 'utf8');
    console.log('manifest -> ' + file);
    return;
  }
  console.error('usage: node tools/ff.mjs build|check|report|preview|init --manifest <file>');
  process.exitCode = 1;
}

if (process.argv[1] && process.argv[1].endsWith('ff.mjs')) {
  await main();
}
