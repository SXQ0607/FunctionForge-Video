/**
 * @file Tests for the capability core: tokens, motion cards, manifest, report.
 *
 * These are the pieces every film depends on, so they are tested without a
 * browser and without a renderer: pure functions in, pure results out.
 *
 * Usage:
 *   node tools/test_pipeline.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const load = (relative) => import(pathToFileURL(path.join(root, relative)).href);
const { COLOR_TOKENS, MOTION_TOKENS, TYPE_TOKENS, colorToken, listTokens, motionToken, typeScale } =
  await load('skills/code-frame-video/scripts/tokens.js');
const { EASINGS, MOTION_CARDS, ease, listMotionCards, motionAt, motionCard } =
  await load('skills/code-frame-video/scripts/motion.js');
const { validateManifest, renderTimelineModule, skeletonManifest, jsString } =
  await load('tools/manifest.mjs');
const { parseArgs, frameSize } = await load('tools/ff.mjs');
const { TEMPLATES, createGenart, listTemplates } = await load('engine/modules/genart/index.js');
const { PRIMITIVES, createPrimitive, listPrimitives } = await load('engine/modules/genart/factory.js');
const { formatNumber } = await load('engine/modules/data.js');
const { validateScenePlan, resolveScenePlan, SURFACES } = await load('engine/modules/plan.js');
const { auditLayout } = await load('tools/audit_layout.mjs');

const tests = [];
const failures = [];

/**
 * Register one test.
 * @param {string} name Test name.
 * @param {() => void} fn Test body.
 * @returns {void}
 */
function test(name, fn) {
  tests.push({ name, fn });
}

/* ---------- tokens ---------- */

test('every palette resolves a colour token', () => {
  for (const palette of Object.keys(COLOR_TOKENS)) {
    for (const group of Object.keys(COLOR_TOKENS[palette])) {
      for (const name of Object.keys(COLOR_TOKENS[palette][group])) {
        assert.match(colorToken(palette, group, name), /^#[0-9A-F]{6}$/i);
      }
    }
  }
});

test('an unknown token throws instead of returning undefined', () => {
  assert.throws(() => colorToken('night', 'ui', 'nope'));
  assert.throws(() => typeScale('nope', 'v'));
  assert.throws(() => motionToken('night', 'nope'));
});

test('every palette group holds enough distinct colours', () => {
  for (const palette of Object.keys(COLOR_TOKENS)) {
    for (const group of Object.keys(COLOR_TOKENS[palette])) {
      const values = Object.values(COLOR_TOKENS[palette][group]);
      const distinct = new Set(values).size;
      assert.ok(distinct >= 6, palette + '/' + group + ' has only ' + distinct + ' distinct colours');
    }
  }
});

test('type scales exist for every palette and format', () => {
  for (const palette of Object.keys(TYPE_TOKENS)) {
    for (const format of Object.keys(TYPE_TOKENS[palette])) {
      const scale = typeScale(palette, format);
      assert.ok(scale.serif.length > 0);
      assert.ok(scale.mono.length > 0);
      assert.ok(scale.mono.length <= 8, 'a type scale with more than eight sizes is not a scale');
    }
  }
});

test('motion tokens point at motion cards that exist', () => {
  for (const palette of Object.keys(MOTION_TOKENS)) {
    for (const name of Object.keys(MOTION_TOKENS[palette])) {
      const id = motionToken(palette, name);
      assert.ok(MOTION_CARDS[id], palette + '/' + name + ' points at a missing card');
    }
  }
});

test('the token list covers every group', () => {
  const tokens = listTokens('night');
  const groups = new Set(tokens.map((token) => token.group.split(':')[0]));
  for (const group of ['color', 'type', 'space', 'motion']) {
    assert.ok(groups.has(group), 'missing token group ' + group);
  }
});

/* ---------- motion ---------- */

test('motion cards are pure functions of the frame', () => {
  const first = motionAt('enter-rise', 7);
  const second = motionAt('enter-rise', 7);
  assert.deepEqual(first, second);
});

test('a motion card starts empty and ends settled', () => {
  const start = motionAt('enter-fade', -3);
  const end = motionAt('enter-fade', 999);
  assert.equal(start.props.alpha, 0);
  assert.equal(end.props.alpha, 1);
});

test('a motion card interpolates between its endpoints', () => {
  const card = motionCard('enter-rise');
  const mid = motionAt('enter-rise', card.dur / 2);
  assert.ok(mid.props.y < card.props.y[0] && mid.props.y > card.props.y[1]);
});

test('easings stay inside 0..1 except the overshoot curves', () => {
  for (const name of ['linear', 'outCubic', 'inCubic', 'inOutCubic', 'outQuint', 'outExpo']) {
    assert.ok(ease(name, 0) >= 0 && ease(name, 1) <= 1.0001, name);
    assert.ok(ease(name, -5) >= 0 && ease(name, 5) <= 1.0001, name);
  }
  assert.ok(Object.keys(EASINGS).length >= 8);
});

test('the motion library has cards for every kind', () => {
  const kinds = new Set(listMotionCards().map((card) => card.kind));
  for (const kind of ['entrance', 'exit', 'emphasis', 'transition', 'stagger']) {
    assert.ok(kinds.has(kind), 'no motion card of kind ' + kind);
  }
});

/* ---------- manifest ---------- */

test('a skeleton manifest validates', () => {
  const result = validateManifest(skeletonManifest());
  assert.equal(result.ok, true, JSON.stringify(result.errors));
});

test('a manifest missing required fields is rejected', () => {
  const manifest = skeletonManifest();
  delete manifest.engine;
  const result = validateManifest(manifest);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes('engine')));
});

test('a manifest with an unknown layer type is rejected', () => {
  const manifest = skeletonManifest();
  manifest.layers = [{ type: 'nope', params: {} }];
  const result = validateManifest(manifest);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes('unknown layer type')));
});

test('cues and shot captions must agree', () => {
  const manifest = skeletonManifest();
  manifest.duration = 6;
  manifest.timeline.cues = [{ at: 1, until: 2, text: '一句' }];
  manifest.shots = [{
    id: 's1', name: 'x', dur: 6, intent: 'a', art: { sketch: 'rain', params: {} },
    captions: ['另一句'], sfx: [], hooks: [],
  }];
  const result = validateManifest(manifest);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes('differs')));
});

test('shot durations must add up to the film length', () => {
  const manifest = skeletonManifest();
  manifest.shots = [{
    id: 's1', name: 'x', dur: 2, intent: 'a', art: { sketch: 'rain', params: {} },
    captions: [], sfx: [], hooks: [],
  }];
  const result = validateManifest(manifest);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes('sum to')));
});

test('the generated timeline exports everything a film imports', () => {
  const manifest = skeletonManifest();
  manifest.timeline.cues = [{ at: 1, until: 2, text: '一句' }];
  manifest.timeline.chapters = [{ at: 0, label: 'OPEN' }];
  const source = renderTimelineModule(manifest);
  for (const name of ['FPS', 'DURATION', 'clamp01', 'range', 'smooth', 'spring', 'lerp',
    'cameraAt', 'CAMERA_KEYS', 'CHAPTERS', 'CUES', 'TOTAL_KM']) {
    assert.ok(source.includes('export const ' + name) || source.includes('export function ' + name),
      'generated timeline is missing ' + name);
  }
  assert.ok(source.includes("text: '一句'"));
});

test('string literals are escaped', () => {
  assert.equal(jsString("it's"), "'it\\'s'");
});

/* ---------- cli ---------- */

test('the cli parses flags', () => {
  const options = parseArgs(['build', '--manifest', 'a.json', '--root', 'b', '--skip-audio']);
  assert.equal(options.command, 'build');
  assert.equal(options.manifest, 'a.json');
  assert.equal(options.root, 'b');
  assert.equal(options.skipAudio, true);
});

test('frame size follows the format', () => {
  assert.deepEqual(frameSize('v'), { width: 1080, height: 1920 });
  assert.deepEqual(frameSize('h'), { width: 1920, height: 1080 });
});

/* ---------- generative art ---------- */

test('the sketch registry lists three sketches', () => {
  const names = listTemplates().map((entry) => entry.name).sort();
  assert.deepEqual(names, ['blossom', 'rain', 'swallow']);
});

test('every sketch declares its art direction parameters', () => {
  for (const entry of listTemplates()) {
    assert.ok(entry.params.length > 3, entry.name + ' has too few parameters');
  }
});

test('a sketch can be created with overrides', () => {
  const sketch = createGenart('rain', { DENSITY: 12 });
  assert.equal(typeof sketch.draw, 'function');
});

test('sketches are frame-pure: no wall clock, no unseeded random', () => {
  for (const name of Object.keys(TEMPLATES)) {
    const file = path.join(root, 'engine', 'modules', 'genart', name + '.js');
    const source = fs.readFileSync(file, 'utf8');
    assert.ok(!/Math\.random\(/.test(source), name + ' uses Math.random');
    assert.ok(!/Date\.now\(/.test(source), name + ' reads the wall clock');
    assert.ok(!/performance\.now\(/.test(source), name + ' reads performance.now');
  }
});

test('the factory exposes a family of picture primitives', () => {
  const primitives = listPrimitives();
  assert.ok(primitives.length >= 12, 'expected at least twelve primitives');
  for (const primitive of primitives) {
    assert.ok(primitive.label.length > 0, primitive.name + ' has no label');
    assert.ok(primitive.params.length > 0, primitive.name + ' has no parameters');
  }
});

test('a primitive can be created with overrides', () => {
  const draw = createPrimitive('grid', { spacing: 40 });
  assert.equal(typeof draw, 'function');
});

test('primitives are frame-pure', () => {
  const source = fs.readFileSync(path.join(root, 'engine', 'modules', 'genart', 'factory.js'), 'utf8');
  assert.ok(!/Math\.random\(/.test(source), 'the factory uses Math.random');
  assert.ok(!/Date\.now\(/.test(source), 'the factory reads the wall clock');
  assert.ok(!/performance\.now\(/.test(source), 'the factory reads performance.now');
});

test('data numbers are formatted with the requested precision', () => {
  assert.equal(formatNumber(21.234, 1), '21.2');
  assert.equal(formatNumber(4.9, 0), '5');
});

test('a scene plan resolves against the defaults', () => {
  const plan = resolveScenePlan({ roles: { bed: 'frost' } }, 'night');
  assert.equal(plan.roles.bed, 'frost');
  assert.equal(plan.roles.terrace_low, 'terraceLow');
  assert.ok(plan.lights.key);
});

test('a scene plan with an unknown role is rejected', () => {
  const problems = validateScenePlan({ roles: { bed: 'nope' } }, 'night');
  assert.equal(problems.length, 1);
  assert.ok(problems[0].includes('nope'));
});

test('a scene plan with an unknown surface is rejected', () => {
  const problems = validateScenePlan({ surfaces: { bed: 'nope' } }, 'night');
  assert.equal(problems.length, 1);
});

test('a scene plan with an unknown light colour is rejected', () => {
  const problems = validateScenePlan({ lights: { key: { color: 'nope' } } }, 'night');
  assert.equal(problems.length, 1);
});

test('the surface library has at least ten recipes', () => {
  assert.ok(Object.keys(SURFACES).length >= 10);
});

test('a film without a composition is rejected', () => {
  const problems = auditLayout(skeletonManifest());
  assert.ok(problems.some((problem) => problem.includes('composition')));
});

test('a subject outside the safe area is rejected', () => {
  const manifest = skeletonManifest();
  manifest.composition = { focus: { x: 0, y: 0, w: 1080, h: 300 }, whitespace: 0.5 };
  const problems = auditLayout(manifest);
  assert.ok(problems.some((problem) => problem.includes('safe area')));
});

test('a subject that fills the frame is rejected', () => {
  const manifest = skeletonManifest();
  manifest.composition = { focus: { x: 0, y: 0, w: 1080, h: 1920 }, whitespace: 0.5 };
  const problems = auditLayout(manifest);
  assert.ok(problems.some((problem) => problem.includes('covers')));
});

test('too little whitespace is rejected', () => {
  const manifest = skeletonManifest();
  manifest.composition = { focus: { x: 108, y: 288, w: 864, h: 500 }, whitespace: 0.2 };
  const problems = auditLayout(manifest);
  assert.ok(problems.some((problem) => problem.includes('whitespace')));
});

test('a caption longer than a Chinese line is rejected', () => {
  const manifest = skeletonManifest();
  manifest.timeline.cues = [{ at: 1, until: 2, text: '一'.repeat(45) }];
  const problems = auditLayout(manifest);
  assert.ok(problems.some((problem) => problem.includes('character line limit')));
});

/* ---------- the shipped film ---------- */

test('the shipped manifest validates against its own contract', () => {
  const file = path.join(root, 'codefilm', 'v5', 'film.manifest.json');
  if (!fs.existsSync(file)) return;
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  const result = validateManifest(manifest);
  assert.equal(result.ok, true, JSON.stringify(result.errors));
});

/* ---------- run ---------- */

for (const entry of tests) {
  try {
    entry.fn();
    console.log('PASS  ' + entry.name);
  } catch (error) {
    failures.push(entry.name + ' :: ' + error.message);
    console.log('FAIL  ' + entry.name + '  ' + error.message);
  }
}
console.log('\n' + (tests.length - failures.length) + '/' + tests.length + ' 项通过');
if (failures.length) process.exitCode = 1;
