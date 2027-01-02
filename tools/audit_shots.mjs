/**
 * @file Audit shot recipe cards against the rules and against the film page.
 *
 * A card is one shot: intent, camera, art parameters, captions, sound and the
 * retention hooks it serves. The checker keeps the cards honest (one idea per
 * shot, captions within the type budget, art parameters that exist) and keeps
 * them in sync with the page that actually renders.
 *
 * Two kinds of film are supported:
 *   - generative-art films, whose art layer is one of the genart sketches
 *   - scene films, whose art layer is the sandbox scene, checked against the
 *     film source so a card can never claim a parameter the code does not read
 *
 * Usage: node tools/audit_shots.mjs <cards.json> [film.html] [--palette=night]
 * Exit code 0 when the cards pass, 1 otherwise.
 */

import fs from 'node:fs';
import path from 'node:path';
import { COL_ALLOWED, PALETTES, SCENE_PALETTES } from '../skills/code-frame-video/scripts/style.js';
import { TYPOGRAPHY_RULES } from '../skills/code-frame-video/scripts/tokens.js';

/** The retention playbook our cards must tag against. */
const HOOKS = [
  '首帧封面', '动作切入', '遮挡转场', '定格标注',
  '声音先行', '鼓点卡切', '原声开场', '删除气口',
  '点名观众', '说设一半', '进度承诺', '评论开场',
];

/** Generative-art templates and engine layers a card may use. */
const SKETCHES = ['rain', 'blossom', 'swallow', 'data', 'field', 'sandbox'];

/** Numeric art parameters each template understands. */
export const TEMPLATE_PARAMS = {
  rain: ['LAYERS', 'DENSITY', 'SPEED', 'ANGLE', 'LENGTH', 'WIDTH', 'COLOR', 'OPACITY',
    'SOFT', 'SPLASH_RATE', 'SPLASH_COLOR', 'BLOBS', 'BLOB_OPACITY', 'WIND', 'GUST', 'SEED'],
  blossom: ['BRANCH_COUNT', 'BRANCH_COLOR', 'BRANCH_WIDTH', 'GROWTH_SPEED', 'MAX_DEPTH',
    'SPREAD_MIN', 'SPREAD_MAX', 'BLOOM_COLOR', 'BLOOM_CORE', 'BLOOM_SIZE', 'BLOOM_DELAY',
    'BLOOM_CHANCE', 'SWAY_AMPLITUDE', 'SWAY_FREQUENCY', 'PETALS', 'PETAL_COLOR', 'SEED'],
  swallow: ['FLOCK_SIZE', 'BIRD_COLOR', 'BIRD_SCALE', 'SPEED_MIN', 'SPEED_MAX', 'WING_FLAP',
    'GLIDE', 'ARC', 'STAGGER', 'HEIGHT', 'SEED'],
  data: ['kind', 'value', 'max', 'decimals', 'unit', 'series', 'rect', 'fontSize', 'caption'],
  field: ['kind', 'density', 'angle', 'spacing', 'scroll', 'speed', 'radius', 'size', 'opacity'],
};

/**
 * Scene parameters and a real predicate checking the JS source (never the card
 * JSON itself) or the manifest structure. Dead-weather params were removed.
 */
export const SCENE_PARAM_RULES = {
  CAMERA_KEYS: (m, src) => /cameraKeys|cameraAt/.test(src) && Array.isArray(m.timeline && m.timeline.camera),
  CUES: (m, src) => src.includes('CUES'),
  CHAPTERS: (m, src) => src.includes('CHAPTERS'),
  uProgress: (m, src) => src.includes('uProgress'),
  uTime: (m, src) => src.includes('uTime'),
  uGain: (m, src) => src.includes('uGain'),
  'fog.density': (m, src) => src.includes('fog.density'),
  'toneMappingExposure': (m, src) => src.includes('toneMappingExposure'),
  'shadowMap.enabled': (m, src) => src.includes('shadowMap.enabled'),
  'preserveDrawingBuffer': (m, src) => src.includes('preserveDrawingBuffer'),
  'scene.roles': (m) => Boolean(m.scene && m.scene.roles),
  'scene.surfaces': (m) => Boolean(m.scene && m.scene.surfaces),
  'scene.relief': (m) => Boolean(m.scene && m.scene.relief),
  'scene.lights': (m) => Boolean(m.scene && m.scene.lights),
  'route.reveal': (m) => Boolean((m.route && m.route.reveal) || (m.layers || []).some((l) => l.type === 'route' && l.params && l.params.reveal)),
};

/** Maximum characters per caption line, and per shot. */
const LINE_MAX = TYPOGRAPHY_RULES.cjkMaxCharsPerLine; // unified single source (WB 2027-01-02)
const LINES_MAX = 2;

const failures = [];
const notes = [];

/**
 * Record a blocking problem.
 * @param {string} where Location of the problem.
 * @param {string} message What is wrong.
 * @returns {void}
 */
function fail(where, message) {
  failures.push(where + ' - ' + message);
}

/**
 * Pull the inline caption timeline out of a film page or timeline module.
 * @param {string} file Absolute path of the page.
 * @returns {{t: number, s: string}[]} Parsed captions.
 */
function readPageCaptions(file) {
  const text = fs.readFileSync(file, 'utf8');
  if (file.endsWith('.json')) {
    try {
      const manifest = JSON.parse(text);
      const cues = (manifest.timeline && manifest.timeline.cues) || [];
      return cues.map((cue) => ({ t: cue.at, s: cue.text }));
    } catch (error) {
      return [];
    }
  }
  const captions = [];
  const capsBlock = /const CAPS = \[([\s\S]*?)\];/.exec(text);
  if (capsBlock) {
    const lineRe = /\{\s*t:\s*([0-9.]+),\s*s:\s*'([^']*)'\s*\}/g;
    let match;
    while ((match = lineRe.exec(capsBlock[1])) !== null) {
      captions.push({ t: Number(match[1]), s: match[2] });
    }
  }
  const cueBlock = /const CUES = \[([\s\S]*?)\];/.exec(text);
  if (cueBlock) {
    const cueRe = /\{\s*at:\s*([0-9.]+),[\s\S]*?text:\s*'([^']*)'\s*\}/g;
    let match;
    while ((match = cueRe.exec(cueBlock[1])) !== null) {
      captions.push({ t: Number(match[1]), s: match[2] });
    }
  }
  return captions;
}

/**
 * Read the declared palette of a source file.
 * @param {string} file Absolute path.
 * @param {string} fallback Palette to use when the file declares none.
 * @returns {string} Palette name.
 */
function paletteOf(file, fallback) {
  if (!file || !fs.existsSync(file)) return fallback;
  const text = fs.readFileSync(file, 'utf8');
  const found = /style-palette:\s*([a-z0-9_-]+)/i.exec(text);
  return found ? found[1] : fallback;
}

/**
 * Audit the cards.
 * @param {string} cardsFile Absolute path of the card file.
 * @param {string} [pageFile] Optional film page to cross-check.
 * @param {string} [fallbackPalette] Palette used when the film declares none.
 * @returns {void}
 */
function audit(cardsFile, pageFile, fallbackPalette) {
  const cards = JSON.parse(fs.readFileSync(cardsFile, 'utf8'));
  const shots = cards.shots || [];
  if (shots.length === 0) {
    fail('cards', 'no shots defined');
    return;
  }
  const palette = paletteOf(pageFile, fallbackPalette);
  const paletteColors = [
    ...Object.values(PALETTES[palette] || {}),
    ...Object.values(SCENE_PALETTES[palette] || {}),
    ...COL_ALLOWED,
  ].map((value) => value.toUpperCase());

  let sourceText = '';
  const sources = cards.source || [];
  for (const relative of sources) {
    // Never include the manifest JSON in sourceText: params read from the card
    // would trivially "exist" in their own JSON (self-referential false pass).
    if (!String(relative).endsWith('.js')) continue;
    const absolute = path.resolve(path.dirname(cardsFile), relative);
    if (!fs.existsSync(absolute)) {
      fail('cards', 'source file missing: ' + relative);
      continue;
    }
    sourceText += fs.readFileSync(absolute, 'utf8');
  }
  if (!sourceText) {
    notes.push('cards declare no source files, scene parameters are not cross-checked');
  }

  let total = 0;
  const captionLines = [];
  const covered = new Set();
  for (const shot of shots) {
    const at = 'shot ' + (shot.id || '?') + ' (' + (shot.name || '') + ')';
    for (const field of ['id', 'name', 'dur', 'intent', 'art', 'captions', 'sfx', 'hooks']) {
      if (shot[field] === undefined || shot[field] === null || shot[field] === '') {
        fail(at, 'missing field ' + field);
      }
    }
    if (typeof shot.dur === 'number' && shot.dur > 0) total += shot.dur;
    if (typeof shot.intent === 'string' && shot.intent.length > 20) {
      fail(at, 'intent longer than 20 characters (one idea per shot)');
    }
    if (shot.art) {
      const sketch = shot.art.sketch;
      const isScene = sketch === 'sandbox';
      if (!isScene && !SKETCHES.includes(sketch)) {
        fail(at, 'unknown sketch ' + sketch);
      } else {
        const allowed = isScene ? Object.keys(SCENE_PARAM_RULES) : (TEMPLATE_PARAMS[sketch] || []);
        for (const [key, value] of Object.entries(shot.art.params || {})) {
          if (!allowed.includes(key)) {
            fail(at, 'art parameter ' + key + ' does not exist on ' + sketch);
            continue;
          }
          if (isScene) {
            if (!sourceText) {
              fail(at, 'scene cards need JS files in cards.source to verify parameter "' + key + '"');
            } else if (!SCENE_PARAM_RULES[key](cards, sourceText)) {
              fail(at, 'art parameter ' + key + ' is not backed by the film source or manifest');
            }
          } else if (typeof value === 'string' && value.includes(' ') && !['kind', 'unit', 'caption'].includes(key)) {
            fail(at, 'art parameter ' + key + ' must be a number or colour token, got ' + JSON.stringify(value));
          }
          if (typeof value === 'string' && value.startsWith('#') && !paletteColors.includes(value.toUpperCase())) {
            fail(at, 'colour ' + value + ' is outside the ' + palette + ' palette');
          }
        }
      }
    }
    const captions = shot.captions || [];
    if (captions.length > LINES_MAX) {
      fail(at, 'more than ' + LINES_MAX + ' caption lines in one shot');
    }
    for (const line of captions) {
      const chars = line.replace(/\//g, '').length;
      if (chars > LINE_MAX) {
        fail(at, 'caption line is ' + chars + ' characters (max ' + LINE_MAX + ')');
      }
      captionLines.push(line);
    }
    for (const hook of shot.hooks || []) {
      if (!HOOKS.includes(hook)) {
        fail(at, 'unknown hook ' + hook);
      } else {
        covered.add(hook);
      }
    }
  }
  if (covered.size < 3) {
    fail('cards', 'the film only covers ' + covered.size + ' retention hooks (need at least 3)');
  }
  if (typeof cards.total === 'number' && Math.abs(total - cards.total) > 0.05) {
    fail('cards', 'shot durations sum to ' + total.toFixed(1) + 's but total is ' + cards.total + 's');
  }

  const candidates = [];
  if (cards.captionsSource) {
    candidates.push(path.resolve(path.dirname(cardsFile), cards.captionsSource));
    candidates.push(path.resolve(process.cwd(), cards.captionsSource));
    candidates.push(path.resolve(path.dirname(cardsFile), '..', '..', cards.captionsSource));
  } else if (cards.timeline && Array.isArray(cards.timeline.cues)) {
    // Manifest cards store their cues in manifest.timeline.cues; cross-check
    // card captions against those cues directly rather than an HTML template.
    candidates.push(path.resolve(cardsFile));
  } else if (pageFile && pageFile.endsWith('.json')) {
    candidates.push(path.resolve(pageFile));
  }
  const captionSource = candidates.find((candidate) => fs.existsSync(candidate));
  if (captionSource) {
    const page = readPageCaptions(captionSource);
    if (page.length !== captionLines.length) {
      fail('drift', 'the film has ' + page.length + ' caption lines, the cards have ' + captionLines.length);
    } else {
      for (let i = 0; i < page.length; i += 1) {
        if (page[i].s !== captionLines[i]) {
          fail('drift', 'caption ' + (i + 1) + ' differs: film has ' + page[i].s + ', card has ' + captionLines[i]);
        }
      }
    }
  } else if (captionLines.length || cards.captionsSource) {
    fail('drift', 'caption source could not be found: ' + (cards.captionsSource || pageFile || 'none'));
  } else {
    notes.push('film has no captions and no captionsSource, caption cross-check not applicable');
  }
}

/**
 * Entry point.
 * @returns {void}
 */
function main() {
  const args = process.argv.slice(2);
  let fallbackPalette = 'paper';
  const files = [];
  for (const arg of args) {
    if (arg.startsWith('--palette=')) {
      fallbackPalette = arg.slice('--palette='.length);
      continue;
    }
    files.push(arg);
  }
  const cardsFile = files[0];
  const pageFile = files[1];
  if (!cardsFile) {
    console.error('usage: node tools/audit_shots.mjs <cards.json> [film.html] [--palette=night]');
    process.exitCode = 1;
    return;
  }
  audit(path.resolve(cardsFile), pageFile ? path.resolve(pageFile) : null, fallbackPalette);
  notes.forEach((entry) => console.log('note  ' + entry));
  failures.forEach((entry) => console.log('FAIL  ' + entry));
  console.log(failures.length === 0 ? '镜头配方卡：通过' : failures.length + ' 处问题');
  if (failures.length > 0) process.exitCode = 1;
}

if (process.argv[1] && process.argv[1].endsWith('audit_shots.mjs')) {
  main();
}
