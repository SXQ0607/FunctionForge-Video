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
import { fileURLToPath } from 'node:url';
import { findFfmpeg, findPython } from './ffbin.mjs';
import { loadManifest } from './manifest.mjs';
import { DEFAULT_STAGES, listStages, runStages } from './stages.mjs';
import { buildReport, writeReport } from './report.mjs';

/**
 * Parse the command line.
 * @param {string[]} argv Raw arguments.
 * @returns {object} Parsed options.
 */
export function parseArgs(argv) {
  const options = {
    command: argv[0], manifest: '', root: '', skipAudio: false, skipCover: false,
    allowMissingMedia: false, dir: '', port: 5173,
  };
  for (let i = 1; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--manifest') { options.manifest = argv[i + 1]; i += 1; }
    else if (flag === '--root') { options.root = argv[i + 1]; i += 1; }
    else if (flag === '--port') { options.port = Number(argv[i + 1]); i += 1; }
    else if (flag === '--skip-audio') options.skipAudio = true;
    else if (flag === '--skip-cover') options.skipCover = true;
    else if (flag === '--allow-missing-media') options.allowMissingMedia = true;
    else if (flag === '--stages') { options.stages = (argv[i + 1] || '').split(',').filter(Boolean); i += 1; }
    else if (!flag.startsWith('--')) options.dir = flag;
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
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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
  const { manifest, result } = loadManifest(manifestPath, { root });
  if (!result.ok) {
    console.log('manifest 不合法：');
    for (const error of result.errors) console.log('  - ' + error);
    return 1;
  }
  console.log('film ' + manifest.id + ' · ' + manifest.title
    + ' · ' + manifest.palette + '/' + manifest.format + ' · ' + manifest.duration + 's');

  const names = options.stages && options.stages.length
    ? options.stages
    : (manifest.stages && manifest.stages.length ? manifest.stages : DEFAULT_STAGES);
  const code = runStages(names, {
    root,
    manifest,
    manifestPath,
    options,
    say: (message) => console.log(message),
  });
  if (code !== 0) {
    console.log('build stopped at stage failure');
    return code;
  }
  return 0;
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
  const film = manifest || loadManifest(file, { root: projectRoot }).manifest;
  const sources = (film.sources || []).map((source) => path.resolve(projectRoot, source));
  const template = (film.engine || film.template)
    ? path.resolve(projectRoot, film.engine || film.template) : '';
  const video = film.output && film.output.video ? path.resolve(projectRoot, film.output.video) : '';
  const report = buildReport(film, {
    root: projectRoot, sources, template, video, manifestPath: file,
    requireMedia: !options.allowMissingMedia,
    // A film only expects an audio track when its manifest declares audio.
    // (stageCheck already did this; ff check demanded audio for every film and
    // failed silent films like winter the moment their mp4 existed.)
    expectAudio: Boolean(film.audio) && !options.skipAudio,
  });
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
  if (options.command === 'stages') {
    for (const stage of listStages()) console.log('  ' + stage.name.padEnd(10) + stage.description);
    return;
  }
  if (options.command === 'init') {
    const { skeletonManifest } = await import('./manifest.mjs');
    const target = options.dir || (options.manifest ? path.dirname(options.manifest) : 'codefilm/new');
    const dir = path.resolve(root, target);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'film.manifest.json');
    fs.writeFileSync(file, JSON.stringify(skeletonManifest(), null, 2), 'utf8');
    console.log('manifest -> ' + file);
    console.log('next: node tools/ff.mjs build --manifest ' + path.relative(root, file).replace(/\\/g, '/'));
    return;
  }
  console.error('usage: node tools/ff.mjs build|check|report|preview|init --manifest <file>');
  process.exitCode = 1;
}

if (process.argv[1] && process.argv[1].endsWith('ff.mjs')) {
  await main();
}
