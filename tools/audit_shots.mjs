  /**
   * @file Audit shot recipe cards against the rules and against the film page.
   *
   * A card is one shot: intent, camera, art parameters, captions, sound and the
   * retention hooks it serves. The checker keeps the cards honest (one idea per
   * shot, captions within the type budget, art parameters that exist) and keeps
   * them in sync with the page that actually renders.
   *
   * Usage: node tools/audit_shots.mjs <cards.json> [film.html]
   * Exit code 0 when the cards pass, 1 otherwise.
   */

import fs from 'node:fs';
import path from 'node:path';

/** The retention playbook our cards must tag against. */
const HOOKS = [
  '首帧封面', '动作切入', '遮挡转场', '定格标注',
  '声音先行', '鼓点卡切', '原声开场', '删除气口',
  '点名观众', '说设一半', '进度承诺', '评论开场',
];

/** Generative-art templates a card may use. */
const SKETCHES = ['rain', 'blossom', 'swallow'];

/** Numeric art parameters each template understands. */
const TEMPLATE_PARAMS = {
  rain: ['LAYERS', 'DENSITY', 'SPEED', 'ANGLE', 'LENGTH', 'WIDTH', 'COLOR', 'OPACITY',
    'SOFT', 'SPLASH_RATE', 'SPLASH_COLOR', 'BLOBS', 'BLOB_OPACITY', 'WIND', 'GUST', 'SEED'],
  blossom: ['BRANCH_COUNT', 'BRANCH_COLOR', 'BRANCH_WIDTH', 'GROWTH_SPEED', 'MAX_DEPTH',
    'SPREAD_MIN', 'SPREAD_MAX', 'BLOOM_COLOR', 'BLOOM_CORE', 'BLOOM_SIZE', 'BLOOM_DELAY',
    'BLOOM_CHANCE', 'SWAY_AMPLITUDE', 'SWAY_FREQUENCY', 'PETALS', 'PETAL_COLOR', 'SEED'],
  swallow: ['FLOCK_SIZE', 'BIRD_COLOR', 'BIRD_SCALE', 'SPEED_MIN', 'SPEED_MAX', 'WING_FLAP',
    'GLIDE', 'ARC', 'STAGGER', 'HEIGHT', 'SEED'],
};

/** Colours that may appear in art parameters. */
const PALETTE = ['#EDEBE0', '#F8F6EF', '#24241C', '#6E6A5D', '#9B9687', '#D6D1C1',
  '#B4492C', '#CF7C5C', '#E9CDB9', '#26241D'];

/** Maximum characters per caption line, and per shot. */
const LINE_MAX = 18;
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
 * Pull the inline caption timeline out of a film page.
 * @param {string} file Absolute path of the page.
 * @returns {{t: number, s: string}[]} Parsed captions.
 */
function readPageCaptions(file) {
  const text = fs.readFileSync(file, 'utf8');
  const block = /const CAPS = \[([\s\S]*?)\];/.exec(text);
  if (!block) {
    return [];
  }
  const captions = [];
  const lineRe = /\{\s*t:\s*([0-9.]+),\s*s:\s*'([^']*)'\s*\}/g;
  let match;
  while ((match = lineRe.exec(block[1])) !== null) {
    captions.push({ t: Number(match[1]), s: match[2] });
  }
  return captions;
}

/**
 * Audit the cards.
 * @param {string} cardsFile Absolute path of the card file.
 * @param {string} [pageFile] Optional film page to cross-check.
 * @returns {void}
 */
function audit(cardsFile, pageFile) {
  const cards = JSON.parse(fs.readFileSync(cardsFile, 'utf8'));
  const shots = cards.shots || [];
  if (shots.length === 0) {
    fail('cards', 'no shots defined');
    return;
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
      if (!SKETCHES.includes(shot.art.sketch)) {
        fail(at, 'unknown sketch ' + shot.art.sketch);
      } else {
        const allowed = TEMPLATE_PARAMS[shot.art.sketch] || [];
        for (const [key, value] of Object.entries(shot.art.params || {})) {
          if (!allowed.includes(key)) {
            fail(at, 'art parameter ' + key + ' does not exist on ' + shot.art.sketch);
          }
          if (typeof value === 'string' && value.startsWith('#') && !PALETTE.includes(value.toUpperCase())) {
            fail(at, 'colour ' + value + ' is outside the house palette');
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
  if (pageFile && fs.existsSync(pageFile)) {
    const page = readPageCaptions(pageFile);
    if (page.length !== captionLines.length) {
      fail('drift', 'the page has ' + page.length + ' caption lines, the cards have ' + captionLines.length);
    } else {
      for (let i = 0; i < page.length; i += 1) {
        if (page[i].s !== captionLines[i]) {
          fail('drift', 'caption ' + (i + 1) + ' differs: page has ' + page[i].s + ', card has ' + captionLines[i]);
        }
      }
    }
  } else {
    notes.push('no film page given, cross-check skipped');
  }
}

/**
 * Entry point.
 * @returns {void}
 */
function main() {
  const cardsFile = process.argv[2];
  const pageFile = process.argv[3];
  if (!cardsFile) {
    console.error('usage: node tools/audit_shots.mjs <cards.json> [film.html]');
    process.exitCode = 1;
    return;
  }
  audit(path.resolve(cardsFile), pageFile ? path.resolve(pageFile) : null);
  notes.forEach((entry) => console.log('note  ' + entry));
  failures.forEach((entry) => console.log('FAIL  ' + entry));
  console.log(failures.length === 0 ? '镜头配方卡：通过' : failures.length + ' 处问题');
  if (failures.length > 0) process.exitCode = 1;
}

main();
