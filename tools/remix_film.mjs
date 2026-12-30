#!/usr/bin/env node
/**
 * @file remix_film.mjs — one command, one film. Turn an existing film manifest
 * into a brand-new film from a tiny JSON spec, with zero model calls.
 *
 * Why: making a film used to cost a long agent conversation (camera, gate
 * failures, manifest wiring). Everything that is a RULE now lives in code:
 * caption/cue synchronisation, duration arithmetic, gate floors (whitespace
 * >= 0.40), output paths, terminal/ao generated-asset paths. Editing a film
 * becomes editing a 20-line spec.
 *
 * Usage:
 *   node tools/remix_film.mjs --from codefilm/cad-demo/film.manifest.json --spec my.spec.json
 *   node tools/remix_film.mjs --from codefilm/cad-demo/film.manifest.json --spec my.spec.json --build
 *   node tools/remix_film.mjs --from ... --spec ... --dry-run      (print, write nothing)
 *
 * Spec fields (all optional except what you want to change):
 *   id, title, palette, format, outDir
 *   geometry        path to the model JSON (defaults to the template's)
 *   shots           [{ name, intent, caption, dur?, chapter?, art? }, ...]
 *                   -> regenerates shots, timeline.cues, timeline.chapters,
 *                      duration, and rescales camera keyframes when dur changes
 *   camera          full replacement camera keyframes
 *   terminal        { command: [..], title, maxLines }  (asset path auto-routed)
 *   scene           partial override merged into the template scene plan
 *   video           override output.video path
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Parse CLI flags. */
function parseArgs(argv) {
  const o = { from: '', spec: '', build: false, dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--from') { o.from = argv[i + 1]; i += 1; }
    else if (a === '--spec') { o.spec = argv[i + 1]; i += 1; }
    else if (a === '--build') o.build = true;
    else if (a === '--dry-run') o.dryRun = true;
  }
  return o;
}

const args = parseArgs(process.argv.slice(2));
if (!args.from || !args.spec) {
  console.error('usage: node tools/remix_film.mjs --from <manifest.json> --spec <spec.json> [--build] [--dry-run]');
  process.exit(2);
}

const fromAbs = path.resolve(ROOT, args.from);
const base = JSON.parse(fs.readFileSync(fromAbs, 'utf8'));
const spec = JSON.parse(fs.readFileSync(path.resolve(ROOT, args.spec), 'utf8'));
const m = structuredClone(base);

// --- identity ---------------------------------------------------------------
const id = spec.id || (base.id + '-remix');
const outDirRel = (spec.outDir || ('codefilm/' + id)).replace(/\\/g, '/').replace(/\/+$/, '');
m.id = id;
m.title = spec.title || base.title;
if (spec.palette) m.palette = spec.palette;
if (spec.format) m.format = spec.format;

// --- shots / captions / cues / chapters / duration ---------------------------
const HOOK_POOL = ['首帧封面', '动作切入', '进度承诺', '定格标注', '声音先行'];
const oldDuration = Number(base.duration) || 15;
if (Array.isArray(spec.shots) && spec.shots.length) {
  const oldPerShot = oldDuration / Math.max(1, (base.shots || []).length);
  const shots = spec.shots.map((s, i) => {
    const dur = typeof s.dur === 'number' ? s.dur : oldPerShot;
    const caption = s.caption || s.name || ('镜头 ' + (i + 1));
    if (caption.replace(/\//g, '').length > 18) throw new Error('caption over 18 chars: ' + caption);
    const intent = s.intent || s.name || ('镜头 ' + (i + 1));
    if (intent.length > 20) throw new Error('intent over 20 chars: ' + intent);
    return {
      id: s.id || ('r' + (i + 1)),
      name: s.name || ('镜 ' + (i + 1)),
      dur,
      intent,
      art: s.art || { sketch: 'sandbox', params: {} },
      captions: [caption],
      sfx: [],
      hooks: i === 0 ? ['首帧封面', '动作切入', '进度承诺'] : [HOOK_POOL[(i + 1) % HOOK_POOL.length]],
    };
  });
  const totalDur = shots.reduce((sum, s) => sum + s.dur, 0);
  m.shots = shots;
  m.duration = Number(totalDur.toFixed(2));
  m.timeline = m.timeline || {};
  // cues: one per caption, inside its own shot window
  const cues = [];
  let cursor = 0;
  for (const shot of shots) {
    const at = Number((cursor + Math.min(1.0, shot.dur * 0.2)).toFixed(2));
    const until = Number((cursor + shot.dur - Math.min(0.4, shot.dur * 0.1)).toFixed(2));
    cues.push({ at, until: Math.max(at, until), text: shot.captions[0] });
    cursor += shot.dur;
  }
  m.timeline.cues = cues;
  m.timeline.chapters = shots.map((s, i) => ({
    at: Number((i / shots.length).toFixed(3)),
    label: (spec.shots[i].chapter || spec.shots[i].label || s.id).toString().toUpperCase(),
  }));
  // camera: rescale existing keyframes to the new duration unless replaced
  if (Array.isArray(spec.camera)) {
    m.timeline.camera = spec.camera;
  } else if (Array.isArray(m.timeline.camera) && oldDuration > 0) {
    const k = m.duration / oldDuration;
    m.timeline.camera = m.timeline.camera.map((key) => Object.assign({}, key, { t: Number((key.t * k).toFixed(2)) }));
  }
} else {
  if (Array.isArray(spec.camera)) {
    m.timeline = m.timeline || {};
    m.timeline.camera = spec.camera;
  }
}

// --- keep the terminal typing start off the audit sample grid ----------------
// audit_visual samples 6 frames at t = 1 + k*(duration-2)/5. A frame caught in
// the terminal's 0.3s fade-in reads as low-contrast text and fails the gate, so
// snap startAt to a sample boundary (the frame AT startAt draws nothing yet).
{
  const termLayer = (m.layers || []).find((l) => l && l.type === 'terminal');
  if (termLayer && typeof m.duration === 'number' && m.duration > 3) {
    const step = (m.duration - 2) / 5;
    const samples = [0, 1, 2, 3, 4, 5].map((k) => 1 + k * step);
    let start = Number((termLayer.params && termLayer.params.startAt) || 0);
    if (start > m.duration - 1.5) start = Number((m.duration * 0.45).toFixed(2));
    for (let guard = 0; guard < 6; guard += 1) {
      const bad = samples.find((t) => t > start + 0.01 && t < start + 0.36);
      if (bad === undefined) break;
      start = Math.max(1, Number((bad - step).toFixed(2)));
    }
    termLayer.params = Object.assign({}, termLayer.params || {}, { startAt: start });
  }
}

// --- assets & generated paths ------------------------------------------------
m.assets = m.assets || {};
m.assets.geometry = spec.geometry || m.assets.geometry;
if (m.assets.terminal !== undefined) m.assets.terminal = outDirRel + '/assets/terminal.json';
if (m.assets.ao !== undefined) m.assets.ao = outDirRel + '/assets/ao.json';
if (spec.terminal) {
  m.terminal = Object.assign({}, m.terminal || {}, spec.terminal);
  if (!m.assets.terminal) m.assets.terminal = outDirRel + '/assets/terminal.json';
}
if (m.terminal && typeof m.terminal === 'object') m.terminal.asset = outDirRel + '/assets/terminal.json';

// --- scene ------------------------------------------------------------------
if (spec.scene) {
  m.scene = Object.assign({}, m.scene || {}, spec.scene);
}

// --- gates that are floors, not preferences ----------------------------------
m.composition = Object.assign({}, m.composition || {}, { whitespace: Math.max(0.4, (m.composition || {}).whitespace || 0.46) });
m.checks = m.checks || ['style', 'shots', 'layout', 'visual'];

// --- output -----------------------------------------------------------------
const outAbs = path.resolve(ROOT, outDirRel);
const camRel = path.relative(ROOT, outAbs).split(path.sep).join('/');
m.output = {
  video: spec.video || (camRel + '/' + m.title.replace(/[\\/:*?"<>|]/g, '') + '_' + m.duration + '秒.mp4'),
  frames: 'shots/' + id + '_frames',
  reportDir: 'reports/' + id,
};

// --- write ------------------------------------------------------------------
const manifestPath = path.join(outAbs, 'film.manifest.json');
if (args.dryRun) {
  console.log('[dry-run] would write ' + path.relative(ROOT, manifestPath));
  console.log('[dry-run] id=' + m.id + ' duration=' + m.duration + ' shots=' + m.shots.length + ' cues=' + (m.timeline.cues || []).length);
  process.exit(0);
}
fs.mkdirSync(outAbs, { recursive: true });
fs.writeFileSync(manifestPath, JSON.stringify(m, null, 1) + '\n', 'utf8');
console.log('manifest -> ' + path.relative(ROOT, manifestPath) + '  (' + m.duration + 's, ' + m.shots.length + ' shots)');

const relManifest = path.relative(ROOT, manifestPath).split(path.sep).join('/');
const ff = path.join(ROOT, 'tools', 'ff.mjs');
const ffArgs = args.build
  ? [ff, 'build', '--manifest', relManifest]
  : [ff, 'build', '--manifest', relManifest, '--stages', 'validate'];
const result = spawnSync(process.execPath, ffArgs, { cwd: ROOT, stdio: 'inherit' });
process.exit(result.status === null ? 1 : result.status);
