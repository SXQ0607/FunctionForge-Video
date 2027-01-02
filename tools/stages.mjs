/**
 * @file The build stages: every step from a manifest to a checked film.
 *
 * A manifest declares which stages run, in which order, with which parameters.
 * Adding a capability means adding one stage function here, not editing the
 * command line: the CLI only walks the list.
 *
 * @module functionforge/stages
 */

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { findFfmpeg, findPython } from './ffbin.mjs';
import { loadManifest, validateManifest, writeTimeline } from './manifest.mjs';
import { buildReport, writeReport } from './report.mjs';

/**
 * Run a child process and inherit its output.
 * @param {string} command Executable.
 * @param {string[]} args Arguments.
 * @param {string} cwd Working directory.
 * @returns {number} Exit code.
 */
function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  return result.status === null ? 1 : result.status;
}

/**
 * Run a child process and capture stdout.
 * @param {string} command Executable.
 * @param {string[]} args Arguments.
 * @param {string} cwd Working directory.
 * @returns {{code: number, out: string}} Result.
 */
function capture(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8' });
  return {
    code: result.status === null ? 1 : result.status,
    out: (result.stdout || '') + (result.stderr || ''),
  };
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
 * Validate the manifest and the files it points at.
 * @param {object} ctx Stage context.
 * @returns {number} Exit code.
 */
function stageValidate(ctx) {
  const result = validateManifest(ctx.manifest, { root: ctx.root });
  for (const warning of result.warnings || []) ctx.say('  warn: ' + warning);
  if (!result.ok) {
    for (const error of result.errors) ctx.say('  - ' + error);
    return 1;
  }
  ctx.say('manifest ok: ' + ctx.manifest.id);
  return 0;
}

/**
 * Regenerate the timeline module from the manifest.
 * @param {object} ctx Stage context.
 * @returns {number} Exit code.
 */
function stageTimeline(ctx) {
  if (!ctx.manifest.timelineModule) return 0;
  writeTimeline(ctx.manifestPath, path.resolve(ctx.root, ctx.manifest.timelineModule));
  ctx.say('timeline -> ' + ctx.manifest.timelineModule);
  return 0;
}

/**
 * Capture a real command's output into an asset, so the film can show it.
 * @param {object} ctx Stage context.
 * @returns {number} Exit code.
 */
function stageTerminal(ctx) {
  const spec = ctx.manifest.terminal;
  if (!spec || !spec.command || !spec.asset) return 0;
  const result = capture(spec.command[0], spec.command.slice(1), ctx.root);
  const lines = result.out.split(/\r?\n/).filter((line) => line.trim().length).slice(0, spec.maxLines || 24);
  const payload = {
    command: spec.command.join(' '),
    title: spec.title || spec.command.join(' '),
    exitCode: result.code,
    lines,
  };
  const out = path.resolve(ctx.root, spec.asset);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(payload, null, 2), 'utf8');
  ctx.say('terminal -> ' + spec.asset + ' (' + lines.length + ' lines)');
  return 0;
}

/**
 * Synthesise the narration with the local voice.
 * @param {object} ctx Stage context.
 * @returns {number} Exit code.
 */
function stageVoice(ctx) {
  if (ctx.options && ctx.options.skipAudio) {
    ctx.say('voice skipped (--skip-audio)');
    return 0;
  }
  const script = ctx.manifest.audio && ctx.manifest.audio.voice;
  if (!script) return 0;
  const file = path.resolve(ctx.root, script);
  if (!fs.existsSync(file)) {
    ctx.say('voice script missing: ' + script);
    return 1;
  }
  // Pass the film's own folder (where film.manifest.json lives) as --root, so
  // one shared script under tools/ can voice any film; films whose script sits
  // next to their manifest get the same folder as before.
  const filmRoot = ctx.manifestPath ? path.dirname(path.resolve(ctx.manifestPath)) : path.dirname(file);
  const code = run(findPython(), [file, '--root', filmRoot], ctx.root);
  if (code !== 0) ctx.say('voice synthesis failed');
  return code === 0 ? 0 : 1;
}

/**
 * Render every frame of the film.
 * @param {object} ctx Stage context.
 * @returns {number} Exit code.
 */
function stageRender(ctx) {
  const manifest = ctx.manifest;
  const engine = manifest.engine || manifest.template;
  if (!engine) {
    ctx.say('manifest needs an engine page');
    return 1;
  }
  const manifestAbs = path.resolve(ctx.manifestPath);
  const manifestRel = path.relative(ctx.root, manifestAbs).split(path.sep).join('/');
  const inRoot = !manifestRel.startsWith('..') && !path.isAbsolute(manifestRel);
  const page = '/' + engine.replace(/\\/g, '/') + '?manifest=/' + (inRoot ? manifestRel : '__manifest.json');
  const prevEnvManifest = process.env.FF_MANIFEST_FILE;
  process.env.FF_MANIFEST_FILE = manifestAbs;
  const frames = path.resolve(ctx.root, manifest.output.frames || path.join('shots', manifest.id + '_frames'));
  fs.mkdirSync(frames, { recursive: true });
  const size = frameSize(manifest.format);
  const count = Math.round(manifest.duration * manifest.fps);

  // Guard: the page must load this manifest, or we render the wrong film.
  const verify = capture(process.execPath, [
    path.join(ctx.root, 'tools', 'preview_shots.mjs'),
    '--root', ctx.root, '--page', page,
    '--manifest-file', manifestAbs,
    '--expect-manifest', manifest.id,
    '--out', path.join(ctx.root, 'shots', 'verify'),
  ], ctx.root);
  if (verify.code !== 0) {
    if (prevEnvManifest === undefined) delete process.env.FF_MANIFEST_FILE;
    else process.env.FF_MANIFEST_FILE = prevEnvManifest;
    ctx.say(verify.out.trim());
    ctx.say('manifest check failed: the page did not load ' + manifest.id);
    return 1;
  }

  ctx.say('render ' + count + ' frames at ' + size.width + 'x' + size.height);
  const code = run(process.execPath, [
    path.join(ctx.root, 'tools', 'genart', 'render.mjs'),
    '--root', ctx.root, '--page', page, '--out', frames,
    '--frames', String(count), '--fps', String(manifest.fps),
    '--width', String(size.width), '--height', String(size.height),
    '--capture', 'fast',
  ], ctx.root);
  if (prevEnvManifest === undefined) delete process.env.FF_MANIFEST_FILE;
  else process.env.FF_MANIFEST_FILE = prevEnvManifest;
  return code;
}

/**
 * Encode the frames into an mp4.
 * @param {object} ctx Stage context.
 * @returns {number} Exit code.
 */
function stageEncode(ctx) {
  const manifest = ctx.manifest;
  const frames = path.resolve(ctx.root, manifest.output.frames || path.join('shots', manifest.id + '_frames'));
  const video = path.resolve(ctx.root, manifest.output.video);
  fs.mkdirSync(path.dirname(video), { recursive: true });
  const code = run(findFfmpeg(), [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-framerate', String(manifest.fps),
    '-i', path.join(frames, 'f_%05d.jpg'),
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '19', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
    video,
  ], ctx.root);
  if (code === 0) ctx.say('video -> ' + manifest.output.video);
  return code;
}

/**
 * Mix the sound bed and the voice into the encoded film.
 * @param {object} ctx Stage context.
 * @returns {number} Exit code.
 */
function stageMix(ctx) {
  if (ctx.options && ctx.options.skipAudio) {
    ctx.say('mix skipped (--skip-audio)');
    return 0;
  }
  const audio = ctx.manifest.audio || {};
  // WB-2027-01-02: prefer the multi-track mixer (manifest.audio.mix, e.g. tools/sfx_mix.py);
  // fall back to the legacy per-film bed script (manifest.audio.bed) so old films are untouched.
  const useSfxMix = Boolean(audio.mix);
  const script = audio.mix || audio.bed;
  if (!script) return 0;
  const file = path.resolve(ctx.root, script);
  if (!fs.existsSync(file)) {
    ctx.say('audio script missing: ' + script);
    return 1;
  }
  const filmRoot = ctx.manifestPath
    ? path.dirname(path.resolve(ctx.manifestPath)) : path.dirname(file);
  const args = useSfxMix
    ? [file, '--root', filmRoot, '--video', ctx.manifest.output.video]
    : [file, '--video', ctx.manifest.output.video];
  const code = run(findPython(), args, ctx.root);
  if (code !== 0) ctx.say('audio mix failed');
  return code;
}

/**
 * Render the cover.
 * @param {object} ctx Stage context.
 * @returns {number} Exit code.
 */
function stageCover(ctx) {
  const manifest = ctx.manifest;
  if (!manifest.cover || !manifest.output.cover) return 0;
  const cover = path.resolve(ctx.root, manifest.output.cover);
  fs.mkdirSync(path.dirname(cover), { recursive: true });
  let background = manifest.cover.background ? path.resolve(ctx.root, manifest.cover.background) : '';
  if (!background && fs.existsSync(path.resolve(ctx.root, manifest.output.video))) {
    background = path.join(path.dirname(cover), manifest.id + '_cover_bg.png');
    run(findFfmpeg(), ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(manifest.cover.at || 2.4),
      '-i', path.resolve(ctx.root, manifest.output.video), '-frames:v', '1', background], ctx.root);
  }
  const code = run(process.execPath, [
    path.join(ctx.root, 'tools', 'make_cover.mjs'),
    '--root', ctx.root, '--bg', background, '--out', manifest.output.cover,
    '--title', manifest.cover.title || manifest.title,
    '--sub', manifest.cover.sub || '',
    '--template', manifest.cover.template || '/engine/cover.html',
    '--width', String(manifest.cover.width || 1080),
    '--height', String(manifest.cover.height || 1440),
  ], ctx.root);
  if (code === 0) ctx.say('cover -> ' + manifest.output.cover);
  return code;
}

/**
 * Render path-traced GI plates (offline) for the film's key shots.
 *
 * The realtime engine is a rasteriser; this stage is the offline half. It
 * writes one PNG plate per declared shot time so the looked-up ambient
 * occlusion / bounce light is available as a still for covers, thumbnails and
 * shot previews. Manifests opt in with `"stages": [..., "gi", ...]`.
 * @param {object} ctx Stage context.
 * @returns {number} Exit code.
 */
function stageGi(ctx) {
  const manifest = ctx.manifest;
  const geometry = manifest.assets && manifest.assets.geometry;
  if (!geometry) {
    ctx.say('gi skipped: manifest has no assets.geometry');
    return 0;
  }
  const plateDir = manifest.output.giDir || path.join('shots', manifest.id + '_gi');
  // Shot cards carry durations, not absolute times: walk the timeline and
  // render one plate at the midpoint of every shot.
  const shots = [];
  let cursor = 0;
  for (const shot of (manifest.shots || [])) {
    if (typeof shot.at === 'number') { shots.push({ id: shot.id, at: shot.at }); }
    else if (typeof shot.dur === 'number') { shots.push({ id: shot.id, at: cursor + shot.dur * 0.5 }); cursor += shot.dur; }
  }
  if (!shots.length) {
    ctx.say('gi skipped: no shot times declared');
    return 0;
  }
  const script = path.join(ctx.root, 'tools', 'pathtrace.mjs');
  for (const shot of shots) {
    const out = path.join(plateDir, (shot.id || 'shot') + '.png');
    const code = run(process.execPath, [
      script, '--manifest', ctx.manifestPath, '--out', out,
      '--width', String(manifest.gi && manifest.gi.width ? manifest.gi.width : 135),
      '--height', String(manifest.gi && manifest.gi.height ? manifest.gi.height : 240),
      '--spp', String(manifest.gi && manifest.gi.spp ? manifest.gi.spp : 4),
      '--depth', String(manifest.gi && manifest.gi.depth ? manifest.gi.depth : 2),
      '--time', String(shot.at),
    ], ctx.root);
    if (code !== 0) {
      ctx.say('gi failed for shot ' + (shot.id || shot.at));
      return code;
    }
  }
  ctx.say('gi plates -> ' + plateDir);
  return 0;
}

/**
 * Bake per-vertex ambient occlusion for the 3D scene (offline path tracer).
 *
 * Writes `assets.ao` next to the geometry: a per-part array of 0..1 values
 * that `scene3d` multiplies into vertex colour. Without `assets.ao` in the
 * manifest this is a no-op, so films can opt in by adding the path.
 * @param {object} ctx Stage context.
 * @returns {number} Exit code.
 */
function stageAo(ctx) {
  const manifest = ctx.manifest;
  const aoPath = manifest.assets && manifest.assets.ao;
  if (!aoPath) {
    ctx.say('ao skipped: manifest has no assets.ao');
    return 0;
  }
  const code = run(process.execPath, [
    path.join(ctx.root, 'tools', 'bake_ao.mjs'),
    '--manifest', ctx.manifestPath, '--out', aoPath,
    '--rays', String((manifest.ao && manifest.ao.rays) || 12),
    '--max-distance', String((manifest.ao && manifest.ao.maxDistance) || 0.35),
  ], ctx.root);
  if (code === 0) ctx.say('ao -> ' + aoPath);
  return code;
}

/**
 * Pre-simulate rigid bodies with Rapier and write the trajectory cache.
 * Manifests opt in with `rigid: { out, count, duration, fps }`.
 * @param {object} ctx Stage context.
 * @returns {number} Exit code.
 */
function stageRigid(ctx) {
  const manifest = ctx.manifest;
  const spec = manifest.rigid;
  if (!spec || !spec.out) return 0;
  const isLandscape = manifest.format === 'h';
  const code = run(process.execPath, [
    path.join(ctx.root, 'tools', 'bake_rigid.mjs'),
    '--out', spec.out,
    '--count', String(spec.count || 24),
    '--duration', String(spec.duration || manifest.duration || 6),
    '--fps', String(spec.fps || manifest.fps || 30),
    '--width', String(spec.width || (isLandscape ? 1920 : 1080)),
    '--height', String(spec.height || (isLandscape ? 1080 : 1920)),
    '--seed', String(spec.seed || 7),
  ], ctx.root);
  if (code === 0) ctx.say('rigid -> ' + spec.out);
  return code;
}

/**
 * Run every checker and write the report.
 * @param {object} ctx Stage context.
 * @returns {number} Exit code.
 */
function stageCheck(ctx) {
  const manifest = ctx.manifest;
  const sources = (manifest.sources || []).map((source) => path.resolve(ctx.root, source));
  const template = (manifest.engine || manifest.template)
    ? path.resolve(ctx.root, manifest.engine || manifest.template) : '';
  const video = path.resolve(ctx.root, manifest.output.video);
  const report = buildReport(manifest, {
    root: ctx.root, sources, template, video, manifestPath: ctx.manifestPath,
    requireMedia: true,
    expectAudio: Boolean(manifest.audio) && !(ctx.options && ctx.options.skipAudio),
  });
  const outDir = path.resolve(ctx.root, manifest.output.reportDir || path.join('reports', manifest.id));
  const written = writeReport(report, outDir);
  ctx.say('report -> ' + written.markdown);
  for (const entry of report.checks) {
    const mark = entry.status === 'pass' ? 'PASS' : (entry.status === 'skip' ? 'SKIP' : 'FAIL');
    ctx.say('  ' + mark + '  ' + entry.name + '  ' + entry.detail);
  }
  return report.status === 'pass' ? 0 : 1;
}

/**
 * Every stage the pipeline knows, keyed by name.
 * @type {Record<string, {name: string, description: string, run: (ctx: object) => number}>}
 */
export const STAGES = {
  validate: { name: 'validate', description: '校验 manifest 契约与引用文件', run: stageValidate },
  timeline: { name: 'timeline', description: '由 manifest 生成时间轴模块', run: stageTimeline },
  terminal: { name: 'terminal', description: '抓取真实命令输出，进画面', run: stageTerminal },
  voice: { name: 'voice', description: '本机 TTS 合成口播与逐字时间戳', run: stageVoice },
  render: { name: 'render', description: '逐帧渲染', run: stageRender },
  encode: { name: 'encode', description: '编码 mp4', run: stageEncode },
  mix: { name: 'mix', description: '混音床与口播', run: stageMix },
  cover: { name: 'cover', description: '渲染封面', run: stageCover },
  gi: { name: 'gi', description: '离线路径追踪出 GI 底板（静态镜头）', run: stageGi },
  ao: { name: 'ao', description: '离线烘焙逐顶点 AO（路径追踪半球采样）', run: stageAo },
  rigid: { name: 'rigid', description: 'Rapier 预模拟刚体并写轨迹缓存', run: stageRigid },
  check: { name: 'check', description: '体检并写报告', run: stageCheck },
};

/**
 * The default pipeline: what a film runs when it does not say otherwise.
 * @type {string[]}
 */
export const DEFAULT_STAGES = ['validate', 'timeline', 'terminal', 'voice', 'render', 'encode', 'mix', 'cover', 'check'];

/**
 * List the stages, for the CLI and the tests.
 * @returns {{name: string, description: string}[]} Stage list.
 */
export function listStages() {
  return Object.values(STAGES).map((stage) => ({ name: stage.name, description: stage.description }));
}

/**
 * Run a list of stages.
 * @param {string[]} names Stage names.
 * @param {object} context Stage context.
 * @returns {number} Exit code of the first failing stage.
 */
export function runStages(names, context) {
  for (const name of names) {
    const stage = STAGES[name];
    if (!stage) {
      context.say('unknown stage: ' + name);
      return 1;
    }
    context.say('stage ' + stage.name + ' — ' + stage.description);
    const code = stage.run(context);
    if (code !== 0) return code;
  }
  return 0;
}
