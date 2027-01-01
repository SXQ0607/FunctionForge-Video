/**
 * @file The film manifest: one JSON that defines a film end to end.
 *
 * A manifest carries the template, the palette and format, the camera, the
 * caption timeline, the shot cards and the output paths. The renderer, the
 * timeline generator, the checkers and the cover tool all read the same file,
 * so "what the film is" and "what the film plays" cannot drift apart.
 *
 * Usage:
 *   node tools/manifest.mjs validate <manifest.json>
 *   node tools/manifest.mjs timeline <manifest.json> <out.js>
 *   node tools/manifest.mjs init <dir>
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateScenePlan } from '../engine/modules/plan.js';
import { COLOR_TOKENS } from '../skills/code-frame-video/scripts/tokens.js';

export const SCHEMA = 'functionforge/film@2';

/** Layer types the runtime player supports. Keep in sync with engine/layers.js LAYERS. */
export const LAYER_TYPES = [
  'scene3d', 'route', 'snow', 'hud', 'grade', 'terminal', 'genart', 'field', 'data', 'volumetric', 'splat', 'mist', 'icons', 'story3d',
];

/**
 * Walk upward to find the repository root (holds tools/ and engine/).
 * @param {string} fromDir Directory to start from.
 * @returns {string} Project root.
 */
export function findProjectRoot(fromDir) {
  let dir = path.resolve(fromDir);
  for (let i = 0; i < 8; i += 1) {
    if (fs.existsSync(path.join(dir, 'tools', 'manifest.mjs')) && fs.existsSync(path.join(dir, 'engine'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

/**
 * Validate a manifest.
 * @param {object} manifest Parsed manifest.
 * @param {object} [options] Options: root enables referenced-file existence checks.
 * @returns {{ok: boolean, errors: string[], warnings: string[]}} Result.
 */
export function validateManifest(manifest, options = {}) {
  const errors = [];
  const warnings = [];
  if (!manifest || typeof manifest !== 'object') {
    return { ok: false, errors: ['manifest is not an object'], warnings };
  }
  if (manifest.schema !== SCHEMA) {
    errors.push('schema must be ' + SCHEMA + ', got ' + JSON.stringify(manifest.schema));
  }
  for (const field of ['id', 'title', 'palette', 'format', 'fps', 'duration', 'engine', 'layers']) {
    if (manifest[field] === undefined || manifest[field] === null || manifest[field] === '') {
      errors.push('missing field ' + field);
    }
  }
  if (manifest.palette && !COLOR_TOKENS[manifest.palette]) {
    errors.push('unknown palette: ' + manifest.palette + ' (known: ' + Object.keys(COLOR_TOKENS).join(', ') + ')');
  }
  if (manifest.format && !['h', 'v'].includes(manifest.format)) {
    errors.push('format must be h or v');
  }
  if (manifest.fps && (manifest.fps < 1 || manifest.fps > 120)) {
    errors.push('fps must be between 1 and 120');
  }
  if (manifest.duration && manifest.duration <= 0) {
    errors.push('duration must be positive');
  }
  const shots = manifest.shots || [];
  if (!shots.length) {
    warnings.push('no shot cards: the film cannot be checked against the playbook');
  }
  let total = 0;
  for (const shot of shots) {
    for (const field of ['id', 'name', 'dur', 'intent', 'art', 'captions', 'sfx', 'hooks']) {
      if (shot[field] === undefined || shot[field] === null || shot[field] === '') {
        errors.push('shot ' + (shot.id || '?') + ' is missing field ' + field);
      }
    }
    if (typeof shot.intent === 'string' && shot.intent.length > 20) {
      errors.push('shot ' + shot.id + ' intent is longer than 20 characters');
    }
    if (typeof shot.dur === 'number') total += shot.dur;
    for (const line of shot.captions || []) {
      if (line.replace(/\//g, '').length > 18) {
        errors.push('shot ' + shot.id + ' caption line is longer than 18 characters');
      }
    }
  }
  if (manifest.duration && Math.abs(total - manifest.duration) > 0.05) {
    errors.push('shot durations sum to ' + total.toFixed(2) + 's but duration is ' + manifest.duration + 's');
  }
  const cues = (manifest.timeline && manifest.timeline.cues) || [];
  for (const cue of cues) {
    if (typeof cue.at !== 'number' || typeof cue.until !== 'number' || !cue.text) {
      errors.push('cue needs at, until and text');
    }
    if (cue.at > cue.until) {
      errors.push('cue ' + cue.text + ' ends before it starts');
    }
    if (cue.until > manifest.duration) {
      errors.push('cue ' + cue.text + ' ends after the film');
    }
  }
  const cueTexts = cues.map((cue) => cue.text);
  const cardTexts = shots.flatMap((shot) => shot.captions || []);
  if (cueTexts.length !== cardTexts.length) {
    errors.push('the timeline has ' + cueTexts.length + ' cues, the cards have ' + cardTexts.length);
  } else {
    for (let i = 0; i < cueTexts.length; i += 1) {
      if (cueTexts[i] !== cardTexts[i]) {
        errors.push('cue ' + (i + 1) + ' differs from the card: ' + cueTexts[i] + ' vs ' + cardTexts[i]);
      }
    }
  }
  if (!manifest.output || !manifest.output.video) {
    errors.push('missing output.video');
  }
  if (!Array.isArray(manifest.layers) || manifest.layers.length === 0) {
    errors.push('a film needs at least one layer');
  } else {
    for (const layer of manifest.layers) {
      if (!layer || !layer.type) {
        errors.push('every layer needs a type');
        continue;
      }
      if (!LAYER_TYPES.includes(layer.type)) {
        errors.push('unknown layer type: ' + layer.type + ' (known: ' + LAYER_TYPES.join(', ') + ')');
      }
    }
  }
  const usesScene = (manifest.layers || []).some((layer) => layer && layer.type === 'scene3d');
  if (!manifest.assets) {
    errors.push('missing assets');
  } else if (usesScene && !manifest.assets.geometry) {
    errors.push('a 3D layer needs assets.geometry');
  }
  if (options.root) {
    const root = path.resolve(options.root);
    if (manifest.engine && !fs.existsSync(path.resolve(root, manifest.engine))) {
      errors.push('engine page missing on disk: ' + manifest.engine);
    }
    const generatedAssets = new Set(['narration', 'terminal', 'ao']);
    for (const [key, value] of Object.entries(manifest.assets || {})) {
      if (typeof value !== 'string' || !value.trim()) continue;
      if (fs.existsSync(path.resolve(root, value))) continue;
      if (generatedAssets.has(key)) warnings.push('generated asset not yet built: ' + key + ' -> ' + value);
      else errors.push('asset missing on disk: ' + key + ' -> ' + value);
    }
    const gltfMap = manifest.assets.gltf;
    if (gltfMap !== undefined) {
      if (!gltfMap || typeof gltfMap !== 'object' || Array.isArray(gltfMap)) {
        errors.push('assets.gltf must be an object mapping asset id -> .glb path');
      } else {
        for (const [gk, gv] of Object.entries(gltfMap)) {
          if (typeof gv !== 'string' || !gv.trim()) {
            errors.push('assets.gltf entry must be a non-empty path string: ' + gk);
          } else if (!fs.existsSync(path.resolve(root, gv))) {
            errors.push('asset missing on disk: gltf.' + gk + ' -> ' + gv);
          }
        }
      }
    }
  }
  if (manifest.stages !== undefined && !Array.isArray(manifest.stages)) {
    errors.push('stages must be a list of stage names');
  }
  if (manifest.scene) {
    for (const problem of validateScenePlan(manifest.scene, manifest.palette || 'paper')) {
      errors.push('scene: ' + problem);
    }
  }
  return { ok: errors.length === 0, errors, warnings };
}

/**
 * Quote a string as a JavaScript literal.
 * @param {string} value Raw text.
 * @returns {string} Quoted literal.
 */
export function jsString(value) {
  return "'" + String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
}

/**
 * Render the timeline module of a manifest.
 * @param {object} manifest Parsed manifest.
 * @returns {string} JavaScript source.
 */
export function renderTimelineModule(manifest) {
  const timeline = manifest.timeline || {};
  const keys = timeline.camera || [];
  const cues = timeline.cues || [];
  const chapters = timeline.chapters || [];
  const lines = [];
  lines.push('/**');
  lines.push(' * @file Generated from ' + path.basename(manifest.id || 'manifest') + '. Do not edit by hand.');
  lines.push(' *');
  lines.push(' * Source of truth: the film manifest. Regenerate with');
  lines.push(' *   node tools/manifest.mjs timeline <manifest.json> ' + path.basename('src/timeline.js'));
  lines.push(' *');
  lines.push(' * @module ' + (manifest.id || 'film') + '/timeline');
  lines.push(' */');
  lines.push('');
  lines.push('/** Frames per second of the delivered film. */');
  lines.push('export const FPS = ' + Number(manifest.fps || 30) + ';');
  lines.push('/** Total length in seconds. */');
  lines.push('export const DURATION = ' + Number(manifest.duration || 18) + ';');
  lines.push('/** Palette this film belongs to. */');
  lines.push("export const PALETTE = '" + (manifest.palette || 'paper') + "';");
  lines.push('/** Format this film belongs to. */');
  lines.push("export const FORMAT = '" + (manifest.format || 'v') + "';");
  lines.push('');
  lines.push('/**');
  lines.push(' * Clamp a number into the 0..1 range.');
  lines.push(' * @param {number} x Value to clamp.');
  lines.push(' * @returns {number} Clamped value.');
  lines.push(' */');
  lines.push('export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);');
  lines.push('');
  lines.push('/**');
  lines.push(' * Normalised progress of a time window.');
  lines.push(' * @param {number} t Current time in seconds.');
  lines.push(' * @param {number} a Window start.');
  lines.push(' * @param {number} b Window end.');
  lines.push(' * @returns {number} Progress in 0..1.');
  lines.push(' */');
  lines.push('export const range = (t, a, b) => clamp01((t - a) / (b - a));');
  lines.push('');
  lines.push('/**');
  lines.push(' * Smoothstep easing across a time window.');
  lines.push(' * @param {number} t Current time in seconds.');
  lines.push(' * @param {number} a Window start.');
  lines.push(' * @param {number} b Window end.');
  lines.push(' * @returns {number} Eased value in 0..1.');
  lines.push(' */');
  lines.push('export const smooth = (t, a, b) => {');
  lines.push('  const k = range(t, a, b);');
  lines.push('  return k * k * (3 - 2 * k);');
  lines.push('};');
  lines.push('');
  lines.push('/**');
  lines.push(' * Cubic ease-out.');
  lines.push(' * @param {number} k Raw progress.');
  lines.push(' * @returns {number} Eased value.');
  lines.push(' */');
  lines.push('export const easeOutCubic = (k) => 1 - Math.pow(1 - clamp01(k), 3);');
  lines.push('');
  lines.push('/**');
  lines.push(' * Cubic ease-in-out.');
  lines.push(' * @param {number} k Raw progress.');
  lines.push(' * @returns {number} Eased value.');
  lines.push(' */');
  lines.push('export const easeInOutCubic = (k) => {');
  lines.push('  const x = clamp01(k);');
  lines.push('  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;');
  lines.push('};');
  lines.push('');
  lines.push('/**');
  lines.push(' * Linear interpolation.');
  lines.push(' * @param {number} a Start value.');
  lines.push(' * @param {number} b End value.');
  lines.push(' * @param {number} k Mix factor.');
  lines.push(' * @returns {number} Interpolated value.');
  lines.push(' */');
  lines.push('export const lerp = (a, b, k) => a + (b - a) * k;');
  lines.push('');
  lines.push('/**');
  lines.push(' * Damped spring, for the cases where a card is not enough.');
  lines.push(' * @param {number} frame Frame index.');
  lines.push(' * @param {number} delay Frames to wait first.');
  lines.push(' * @param {number} fps Frames per second.');
  lines.push(' * @param {number} stiffness Spring constant.');
  lines.push(' * @param {number} damping Damping constant.');
  lines.push(' * @param {number} mass Mass of the spring.');
  lines.push(' * @returns {number} Spring position, 1 when settled.');
  lines.push(' */');
  lines.push('export function spring(frame, delay, fps, stiffness = 150, damping = 14, mass = 0.75) {');
  lines.push('  const t = (frame - delay) / fps;');
  lines.push('  if (t <= 0) return 0;');
  lines.push('  let x = 0;');
  lines.push('  let v = 0;');
  lines.push('  const steps = Math.round(t * 60);');
  lines.push('  for (let i = 0; i < steps; i += 1) {');
  lines.push('    const a = (-stiffness * (x - 1) - damping * v) / mass;');
  lines.push('    v += a / 60;');
  lines.push('    x += v / 60;');
  lines.push('  }');
  lines.push('  return x;');
  lines.push('}');
  lines.push('');
  lines.push('/** Camera keyframes: position, look-at target and field of view. */');
  lines.push('export const CAMERA_KEYS = [');
  for (const key of keys) {
    lines.push('  { t: ' + key.t + ', pos: [' + key.pos.join(', ') + '], look: ['
      + key.look.join(', ') + '], fov: ' + key.fov + ' },');
  }
  lines.push('];');
  lines.push('');
  lines.push('/**');
  lines.push(' * Sample the camera rig at a point in time.');
  lines.push(' * @param {number} t Time in seconds.');
  lines.push(' * @returns {{pos: number[], look: number[], fov: number}} Camera state.');
  lines.push(' */');
  lines.push('export function cameraAt(t) {');
  lines.push('  const keys = CAMERA_KEYS;');
  lines.push('  let index = 0;');
  lines.push('  for (let i = 0; i < keys.length - 1; i += 1) {');
  lines.push('    if (t >= keys[i].t && t <= keys[i + 1].t) { index = i; break; }');
  lines.push('    if (t > keys[keys.length - 1].t) index = keys.length - 2;');
  lines.push('  }');
  lines.push('  const a = keys[index];');
  lines.push('  const b = keys[index + 1];');
  lines.push('  const k = easeInOutCubic((t - a.t) / (b.t - a.t));');
  lines.push('  return {');
  lines.push('    pos: [lerp(a.pos[0], b.pos[0], k), lerp(a.pos[1], b.pos[1], k), lerp(a.pos[2], b.pos[2], k)],');
  lines.push('    look: [lerp(a.look[0], b.look[0], k), lerp(a.look[1], b.look[1], k), lerp(a.look[2], b.look[2], k)],');
  lines.push('    fov: lerp(a.fov, b.fov, k),');
  lines.push('  };');
  lines.push('}');
  lines.push('');
  lines.push('/** Chapter marks for the lower progress rail. */');
  lines.push('export const CHAPTERS = [' + chapters.map((chapter) =>
    "{ at: " + chapter.at + ", label: " + jsString(chapter.label) + " }").join(', ') + '];');
  lines.push('');
  lines.push('/** Subtitle cues. */');
  lines.push('export const CUES = [' + cues.map((cue) =>
    "{ at: " + cue.at + ", until: " + cue.until + ", text: " + jsString(cue.text) + " }").join(', ') + '];');
  lines.push('');
  lines.push('/** Total fiction distance covered by the route, in kilometres. */');
  lines.push('export const TOTAL_KM = ' + Number(timeline.totalKm || 12.8) + ';');
  lines.push('');
  return lines.join('\n');
}

/**
 * Read and validate a manifest file.
 * @param {string} file Absolute path.
 * @returns {{manifest: object, result: object}} Manifest and validation result.
 */
export function loadManifest(file, options = {}) {
  const abs = path.resolve(file);
  const manifest = JSON.parse(fs.readFileSync(abs, 'utf8'));
  const root = options.root || findProjectRoot(path.dirname(abs));
  return { manifest, result: validateManifest(manifest, { root, ...options }) };
}

/**
 * Write the timeline module of a manifest to disk.
 * @param {string} file Manifest path.
 * @param {string} out Absolute path of the generated module.
 * @returns {string} The generated source.
 */
export function writeTimeline(file, out) {
  const { manifest } = loadManifest(file);
  const source = renderTimelineModule(manifest);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, source, 'utf8');
  return source;
}

/**
 * Build a starter manifest for a new film.
 * @param {object} options Overrides.
 * @returns {object} Manifest object.
 */
export function skeletonManifest(options = {}) {
  return {
    schema: SCHEMA,
    id: options.id || 'new-film',
    title: options.title || '新片子',
    engine: options.engine || 'engine/player.html',
    palette: options.palette || 'night',
    format: options.format || 'v',
    fps: 30,
    duration: 6,
    timeline: {
      totalKm: 0,
      title: options.title || '新片子',
      distanceLabel: '',
      camera: [
        { t: 0, pos: [0, 0, 4], look: [0, 0, 0], fov: 40 },
        { t: 6, pos: [1, 0.4, 3], look: [0, 0, 0], fov: 40 },
      ],
      chapters: [{ at: 0, label: 'OPEN' }],
      cues: [],
    },
    shots: [{
      id: 's1', name: '开篇', dur: 6, intent: '一句话说清这支片子',
      art: { sketch: 'rain', params: { DENSITY: 120 } }, captions: [], sfx: [],
      hooks: ['首帧封面', '动作切入', '进度承诺'],
    }],
    // grade first (draws the base frame), then art, then hud on top
    layers: [
      { type: 'grade', params: {} },
      { type: 'genart', params: { template: 'rain' } },
      { type: 'hud', params: { mode: 'minimal' } },
    ],
    composition: { focus: { x: 162, y: 384, w: 756, h: 720 }, whitespace: 0.5 },
    assets: {},
    output: { video: 'out/new-film.mp4', cover: 'out/new-film-cover.png' },
    stages: ['validate', 'render', 'encode', 'check'],
    checks: ['shots', 'layout', 'visual'],
  };
}

const isMain = process.argv[1] && process.argv[1].endsWith('manifest.mjs');
if (isMain) {
  const [command, first, second] = process.argv.slice(2);
  if (command === 'validate') {
    const rootFlag = process.argv.indexOf('--root');
    const root = rootFlag > -1 && process.argv[rootFlag + 1] ? path.resolve(process.argv[rootFlag + 1]) : undefined;
    const { result } = loadManifest(path.resolve(first), root ? { root } : {});
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.ok ? 0 : 1;
  } else if (command === 'timeline') {
    writeTimeline(path.resolve(first), path.resolve(second));
    console.log('timeline -> ' + second);
  } else if (command === 'init') {
    const dir = path.resolve(first || 'codefilm/new');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'film.manifest.json');
    fs.writeFileSync(file, JSON.stringify(skeletonManifest(), null, 2), 'utf8');
    console.log('manifest -> ' + file);
  } else {
    console.error('usage: node tools/manifest.mjs validate|timeline|init ...');
    process.exitCode = 1;
  }
}
