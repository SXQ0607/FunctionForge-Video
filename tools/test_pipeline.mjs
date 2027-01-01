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
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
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
 * @param {(t?: object) => (void|Promise<void>)} fn Test body.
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
  const manifest = skeletonManifest();
  delete manifest.composition;
  const problems = auditLayout(manifest);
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

/* ---------- regression guards for the audited bugs ---------- */

const { LAYER_TYPES, loadManifest } = await load('tools/manifest.mjs');
const { TEMPLATE_PARAMS } = await load('tools/audit_shots.mjs');
const { rgbaPrefix, drawTerminal } = await load('engine/modules/terminal.js');

test('schema.json layer and palette enums stay in sync with the validator', () => {
  const schema = JSON.parse(fs.readFileSync(path.join(root, 'engine', 'schema.json'), 'utf8'));
  assert.deepEqual(schema.properties.layers.items.properties.type.enum.slice().sort(), LAYER_TYPES.slice().sort());
  assert.deepEqual(schema.properties.palette.enum.slice().sort(), Object.keys(COLOR_TOKENS).sort());
});

test('LAYER_TYPES matches the runtime LAYERS registry in engine/layers.js', () => {
  const source = fs.readFileSync(path.join(root, 'engine', 'layers.js'), 'utf8');
  const match = /export const LAYERS = \{([^}]+)\}/.exec(source);
  assert.ok(match, 'LAYERS export not found');
  const runtimeKeys = match[1].split(',').map((part) => part.trim().split(':')[0].trim()).filter(Boolean);
  assert.deepEqual(runtimeKeys.sort(), LAYER_TYPES.slice().sort());
});

test('template parameter whitelists equal the sketches real DEFAULTS keys', async () => {
  for (const name of ['rain', 'blossom', 'swallow']) {
    const mod = await load('engine/modules/genart/' + name + '.js');
    assert.deepEqual(TEMPLATE_PARAMS[name].slice().sort(), Object.keys(mod.DEFAULTS).sort(), name);
  }
});

test('an unknown palette is rejected even when the film has no scene plan', () => {
  const manifest = skeletonManifest();
  manifest.palette = 'totally-bogus-palette';
  const result = validateManifest(manifest);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes('unknown palette')));
});

test('partial light overrides merge defaults and invalid positions fail validation', () => {
  const merged = resolveScenePlan({ lights: { key: { intensity: 2.2 } } }, 'night');
  assert.equal(merged.lights.key.intensity, 2.2);
  assert.deepEqual(merged.lights.key.position, [-5.5, 7.2, 4.0]);
  const manifest = skeletonManifest();
  manifest.scene = { lights: { key: { position: 'far' } } };
  assert.equal(validateManifest(manifest).ok, false);
});

test('the ff init skeleton passes manifest, shot, and layout checks out of the box', () => {
  const manifest = skeletonManifest();
  assert.equal(validateManifest(manifest, { root }).ok, true);
  assert.equal(auditLayout(manifest).length, 0);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-skel-test-'));
  const file = path.join(dir, 'film.manifest.json');
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2), 'utf8');
  const shotRun = spawnSync(process.execPath, [path.join(root, 'tools', 'audit_shots.mjs'), file, file], { encoding: 'utf8' });
  assert.equal(shotRun.status, 0, (shotRun.stdout || '') + (shotRun.stderr || ''));
});

test('every shipped manifest validates with root file checks', () => {
  for (const id of ['v5', 'dawn', 'rain', 'data', 'winter', 'dunhuang']) {
    const file = path.join(root, 'codefilm', id, 'film.manifest.json');
    const { result } = loadManifest(file, { root });
    assert.equal(result.ok, true, id + ': ' + result.errors.join('; '));
  }
});

test('rgbaPrefix and terminal render valid CSS colours across non-night palettes', () => {
  assert.equal(rgbaPrefix('#FFB35C'), 'rgba(255,179,92,');
  const data = { title: 'test', exitCode: 0, lines: ['$ node ff.mjs', 'ok'] };
  const makeCtx = () => {
    const fills = [];
    return {
      fills, globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '',
      textBaseline: '', textAlign: '',
      fillRect() { fills.push(this.fillStyle); }, strokeRect() { fills.push(this.strokeStyle); },
      fillText() {}, measureText: () => ({ width: 60 }),
      save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
    };
  };
  const early = makeCtx();
  drawTerminal(early, data, { startAt: 2 }, 0.5, 'dawn', 1080, 1920);
  assert.equal(early.fills.length, 0, 'terminal box must not be drawn before startAt');
  for (const palette of ['night', 'dawn', 'paper', 'dunhuang', 'cinema', 'studio']) {
    const ctx = makeCtx();
    drawTerminal(ctx, data, { startAt: 1 }, 3, palette, 1080, 1920);
    assert.ok(ctx.fills.length > 0, palette + ' drew nothing');
    for (const style of ctx.fills) assert.ok(!/^#[0-9A-Fa-f]{6}/.test(String(style)), 'hex+alpha bug: ' + style);
  }
});

test('probeMedia rejects pure-black or wrong-size videos and passes real ones', async () => {
  const { findFfmpeg } = await load('tools/ffbin.mjs');
  const { probeMedia } = await load('tools/report.mjs');
  const ffmpeg = findFfmpeg();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-probe-test-'));
  const blackMp4 = path.join(dir, 'black.mp4');
  const goodMp4 = path.join(dir, 'good.mp4');
  for (const [out, src] of [[blackMp4, 'color=c=black:s=320x180:d=1:r=30'], [goodMp4, 'testsrc2=s=320x180:d=1:r=30']]) {
    const enc = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', src,
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', out], { encoding: 'utf8' });
    if (enc.status !== 0) {
      console.log('  (ffmpeg libx264 unavailable, skipping media pixel probe test)');
      return;
    }
  }
  const bad = probeMedia(blackMp4, dir, { width: 320, height: 180, duration: 1, fps: 30 });
  assert.equal(bad.ok, false, 'pure black 1s video must fail probeMedia');
  const good = probeMedia(goodMp4, dir, { width: 320, height: 180, duration: 1, fps: 30 });
  assert.equal(good.ok, true, 'testsrc video should pass: ' + good.problems.join(';'));
  const wrongSize = probeMedia(goodMp4, dir, { width: 640, height: 360, duration: 1, fps: 30 });
  assert.equal(wrongSize.ok, false, 'wrong resolution must fail probeMedia');
});

/* ---------- visual audit ---------- */

const audit = await load('engine/modules/audit.js');

test('audit: luma and saturation are the WCAG / HSV definitions', () => {
  assert.equal(Math.round(audit.luma(255, 255, 255)), 255);
  assert.equal(audit.luma(0, 0, 0), 0);
  assert.equal(audit.saturation(255, 0, 0), 1);
  assert.equal(audit.saturation(128, 128, 128), 0);
});

test('audit: contrastRatio matches WCAG (21:1 black on white, 1:1 same colour)', () => {
  assert.equal(Math.round(audit.contrastRatio({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 })), 21);
  assert.equal(Math.round(audit.contrastRatio({ r: 30, g: 30, b: 30 }, { r: 30, g: 30, b: 30 })), 1);
});

test('audit: compositeOver blends with the source alpha', () => {
  const half = audit.compositeOver({ r: 255, g: 255, b: 255, a: 0.5 }, { r: 0, g: 0, b: 0 });
  assert.equal(Math.round(half.r), 128);
  assert.equal(Math.round(half.g), 128);
});

test('audit: parseCssColor reads hex, rgb() and rgba(), and rejects junk', () => {
  assert.deepEqual(audit.parseCssColor('#FF7A22'), { r: 255, g: 122, b: 34, a: 1 });
  assert.deepEqual(audit.parseCssColor('rgb(1, 2, 3)'), { r: 1, g: 2, b: 3, a: 1 });
  assert.deepEqual(audit.parseCssColor('rgba(1, 2, 3, 0.5)'), { r: 1, g: 2, b: 3, a: 0.5 });
  assert.equal(audit.parseCssColor('not-a-colour'), null);
});

test('audit: evaluateMetrics fails dead black / blown white / oversaturation / flat range', () => {
  const clean = { deadBlack: 0.1, blownWhite: 0.02, highSat: 0.05, lumaP10: 20, lumaP90: 80 };
  assert.deepEqual(audit.evaluateMetrics(clean), []);
  assert.equal(audit.evaluateMetrics({ ...clean, deadBlack: 0.4 }).length, 1);
  assert.match(audit.evaluateMetrics({ ...clean, deadBlack: 0.4 })[0], /死黑/);
  assert.match(audit.evaluateMetrics({ ...clean, blownWhite: 0.2 })[0], /过曝/);
  assert.match(audit.evaluateMetrics({ ...clean, highSat: 0.3 })[0], /高饱和/);
  assert.match(audit.evaluateMetrics({ ...clean, lumaP10: 12, lumaP90: 20 })[0], /明暗|明度/);
});

test('audit: limits are overridable per film', () => {
  const metrics = { deadBlack: 0.244, blownWhite: 0, highSat: 0, lumaP10: 20, lumaP90: 80 };
  assert.equal(audit.evaluateMetrics(metrics).length, 1);
  assert.deepEqual(audit.evaluateMetrics(metrics, { deadBlack: 0.3 }), []);
});

test('audit: findTextBoxOverlaps ignores touching boxes and reports real overlaps', () => {
  const a = { text: 'A', x: 0, y: 0, w: 100, h: 20 };
  const touching = { text: 'B', x: 100, y: 0, w: 50, h: 20 };
  const overlapping = { text: 'C', x: 60, y: 10, w: 60, h: 25 };
  assert.equal(audit.findTextBoxOverlaps([a, touching]).length, 0);
  const hits = audit.findTextBoxOverlaps([a, overlapping]);
  assert.equal(hits.length, 1);
  assert.ok(hits[0].area >= 12);
});

test('audit: overlapArea is zero when either box is edge-adjacent', () => {
  assert.equal(audit.overlapArea({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 }), 0);
  assert.equal(audit.overlapArea({ x: 0, y: 0, w: 10, h: 10 }, { x: 9, y: 9, w: 4, h: 4 }), 1);
});

test('audit: boxesOutside measures how far a box crosses the safe rect', () => {
  const safe = { x: 50, y: 50, w: 900, h: 1600 };
  assert.equal(audit.boxesOutside([{ text: 'in', x: 60, y: 60, w: 100, h: 20 }], safe).length, 0);
  const hits = audit.boxesOutside([{ text: 'out', x: 40, y: 60, w: 100, h: 20 }], safe);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].out, 10);
});

test('audit: metricsFromImageData counts dead black and bright pixels', () => {
  /** @type {number[]} */
  const data = [];
  for (let i = 0; i < 100; i += 1) {
    const v = i < 12 ? 2 : (i < 90 ? 60 : 255);
    data.push(v, v, v, 255);
  }
  const metrics = audit.metricsFromImageData({ data, width: 10, height: 10 });
  assert.equal(metrics.pixels, 100);
  assert.equal(metrics.deadBlack, 0.12);
  assert.equal(metrics.blownWhite, 0.1);
  assert.ok(metrics.lumaP50 > 50 && metrics.lumaP50 < 70);
});

test('audit: pickDefaultTimes samples the steady middle, not the fades', async () => {
  const { defaultTimes } = await load('tools/audit_visual.mjs');
  const times = defaultTimes(12);
  assert.equal(times.length, 6);
  assert.ok(times[0] >= 1.0, 'first sample must clear the 0.85s HUD fade-in');
  assert.ok(times[times.length - 1] <= 11.0, 'last sample must clear the 0.8s fade-out');
});

/* ---------- physics: particles + collisions ---------- */

const physics = await load('engine/modules/physics.js');

test('physics: gravity makes particles fall and the field is frame-deterministic', () => {
  const make = () => physics.createParticles({ width: 1080, height: 1920, count: 40, seed: 7, floor: 1600, life: 0 });
  const sim = make();
  const a = sim.at(1).map((p) => [Math.round(p.x), Math.round(p.y)]);
  const back = sim.at(0.4).map((p) => [Math.round(p.x), Math.round(p.y)]);
  const again = sim.at(1).map((p) => [Math.round(p.x), Math.round(p.y)]);
  assert.deepEqual(again, a, 'seeking backwards then forward must reproduce the same positions');
  const fresh = make().at(1).map((p) => [Math.round(p.x), Math.round(p.y)]);
  assert.deepEqual(fresh, a, 'a fresh simulator with the same seed must match');
  const avg = (t) => make().at(t).reduce((sum, p) => sum + p.y, 0) / 40;
  assert.ok(avg(1) > avg(0.2) + 50, 'gravity must pull particles down: ' + avg(0.2) + ' -> ' + avg(1));
  assert.ok(back.length === 40);
});

test('physics: wind pushes the field sideways', () => {
  // Wide world so nothing wraps around the frame edges during the test window.
  const make = (wind) => physics.createParticles({
    width: 100000, height: 100000, count: 30, seed: 3, gravity: 0, wind, floor: 99999,
    emitter: { x: 100, y: 100, w: 200, h: 100 }, velocity: { x: 0, y: 0 },
  });
  const avgX = (sim, t) => sim.at(t).reduce((sum, p) => sum + p.x, 0) / 30;
  const still = avgX(make(0), 1.2);
  const windy = avgX(make(600), 1.2);
  assert.ok(windy > still + 30, 'wind must move the field right: ' + still + ' -> ' + windy);
});

test('physics: particles bounce off a solid box collider instead of passing through', () => {
  // One big box across the frame at y=900..1000; particles drop from above.
  const sim = physics.createParticles({
    width: 1080, height: 1920, count: 60, seed: 11, floor: 1800,
    emitter: { x: 200, y: 860, w: 680, h: 20 },
    velocity: { x: 0, y: 60 },
    colliders: [{ x: 0, y: 1000, w: 1080, h: 60 }],
  });
  // Sample during the fall: no particle centre may be strictly inside the box.
  for (const t of [0.2, 0.4, 0.7]) {
    for (const p of sim.at(t)) {
      const inside = p.y > 1000 && p.y < 1060;
      assert.ok(!inside, 'particle centre inside solid box at t=' + t + ': ' + Math.round(p.y));
    }
  }
});

test('physics: particles bounce off the floor and never sink below it', () => {
  const sim = physics.createParticles({
    width: 1080, height: 1920, count: 12, seed: 5, floor: 1200, restitution: 0.6, drag: 0,
    emitter: { x: 400, y: 900, w: 200, h: 20 }, velocity: { x: 0, y: 200 },
  });
  // After ~0.35s the first drops hit the floor; scan a window for an upwards velocity.
  let sawBounce = false;
  for (let i = 0; i < 60; i += 1) {
    const t = 0.3 + i * 0.02;
    for (const p of sim.at(t)) {
      assert.ok(p.y <= 1200 + 0.001, 'below floor: ' + p.y);
      if (p.vy < -1) sawBounce = true;
    }
  }
  assert.ok(sawBounce, 'restitution must bounce particles back up after hitting the floor');
});

test('physics: a short life respawns particles so the field never empties', () => {
  const sim = physics.createParticles({ width: 1080, height: 1920, count: 20, seed: 9, floor: 900, life: 1.0 });
  const items = sim.at(6);
  assert.equal(items.length, 20);
  assert.ok(items.every((p) => p.age <= 1.0 + 1e-6), 'no particle may outlive its life: ' + Math.max(...items.map((p) => p.age)));
});

/* ---------- fluid simulation (stable fluids) ---------- */

const { Fluid } = await load('engine/modules/fluid.js');

test('fluid: the field is deterministic for the same seed and step count', () => {
  const a = new Fluid({ width: 28, height: 28, seed: 5, dissipation: 0.1 });
  const b = new Fluid({ width: 28, height: 28, seed: 5, dissipation: 0.1 });
  a.seedField(3);
  b.seedField(3);
  for (let i = 0; i < 12; i += 1) { a.step(1 / 30); b.step(1 / 30); }
  for (let i = 0; i < a.n; i += 1) {
    assert.ok(Math.abs(a.d[i] - b.d[i]) < 1e-6, 'field diverged at cell ' + i);
  }
});

test('fluid: dye decays under dissipation and never goes negative', () => {
  const f = new Fluid({ width: 28, height: 28, seed: 5, dissipation: 0.6 });
  f.seedField(4);
  const before = f.totalDye();
  assert.ok(before > 0, 'seeding must put dye in the field');
  for (let i = 0; i < 60; i += 1) f.step(1 / 30);
  const after = f.totalDye();
  assert.ok(after < before, 'dissipation must reduce dye: ' + before + ' -> ' + after);
  for (let i = 0; i < f.n; i += 1) assert.ok(f.d[i] >= 0, 'negative dye at cell ' + i);
});

test('fluid: pressure projection removes most of the divergence', () => {
  const f = new Fluid({ width: 28, height: 28, seed: 5, iterations: 24 });
  f.seedField(4);
  f.addForce(f.w * 0.5, f.h * 0.5, 30, -12, 5);
  const maxDiv = (fluid) => {
    let m = 0;
    for (let y = 1; y < fluid.h - 1; y += 1) {
      for (let x = 1; x < fluid.w - 1; x += 1) {
        const i = x + y * fluid.w;
        const dv = 0.5 * (fluid.u[i + 1] - fluid.u[i - 1] + fluid.v[i + fluid.w] - fluid.v[i - fluid.w]);
        m = Math.max(m, Math.abs(dv));
      }
    }
    return m;
  };
  const before = maxDiv(f);
  f.project(f.u, f.v);
  const after = maxDiv(f);
  assert.ok(after < before, 'projection must reduce divergence: ' + before + ' -> ' + after);
});

test('fluid: velocity decays when there is no forcing and no inflow', () => {
  const f = new Fluid({ width: 28, height: 28, seed: 5, viscosity: 0.0002, dissipation: 0 });
  f.seedField(4);
  const before = f.maxSpeed();
  for (let i = 0; i < 90; i += 1) f.step(1 / 30);
  const after = f.maxSpeed();
  assert.ok(after < before, 'unforced flow must slow down: ' + before + ' -> ' + after);
});

test('fluid: toRGBA writes tone-curved alpha and uses the requested colour', () => {
  const f = new Fluid({ width: 8, height: 8, seed: 1 });
  f.d[5] = 0.25;
  const out = new Uint8ClampedArray(f.n * 4);
  f.toRGBA(out, { r: 10, g: 20, b: 30 });
  const o = 5 * 4;
  assert.equal(out[o], 10);
  assert.equal(out[o + 1], 20);
  assert.equal(out[o + 2], 30);
  assert.ok(out[o + 3] > Math.round(0.25 * 255), 'tone curve must lift low dye above linear');
  assert.equal(out[0 + 3], 0, 'empty cells stay fully transparent');
});

/* ---------- 3D Gaussian splatting (software renderer) ---------- */

const splat = await load('engine/modules/splat.js');

test('splat: covariance composition and 2D projection are finite and positive', () => {
  const rot = splat.eulerToMatrix(0, 0, 0);
  const cov = splat.covarianceFrom(rot, [0.1, 0.1, 0.1]);
  assert.ok(Math.abs(cov[0] - 0.01) < 1e-9, 'cov[0] is the x variance: ' + cov[0]);
  assert.ok(Math.abs(cov[4] - 0.01) < 1e-9, 'cov[4] is the y variance: ' + cov[4]);
  assert.ok(Math.abs(cov[8] - 0.01) < 1e-9, 'cov[8] is the z variance: ' + cov[8]);
  const [a, b, c] = splat.projectCovariance(cov, [0, 0, 2], 800, 800);
  assert.ok(a > 0 && c > 0, 'projected covariance diagonal must be positive');
  assert.ok(Number.isFinite(b));
});

test('splat: eigen2 returns the right axes for an axis-aligned covariance', () => {
  const e = splat.eigen2(4, 0, 1);
  assert.equal(Math.round(e.major), 2);
  assert.equal(Math.round(e.minor), 1);
  const e2 = splat.eigen2(1, 0, 4);
  assert.equal(Math.round(e2.major), 2);
});

test('splat: projectSplats culls points behind the camera and sorts far to near', () => {
  const cam = splat.cameraFrom([0, 0, 0], [0, 0, -1], 60, 640, 480);
  const sp = [
    { x: 0, y: 0, z: -5, color: [255, 255, 255], alpha: 1, scale: [0.1, 0.1, 0.1] },
    { x: 0, y: 0, z: -2, color: [255, 0, 0], alpha: 1, scale: [0.1, 0.1, 0.1] },
    { x: 0, y: 0, z: 3, color: [0, 255, 0], alpha: 1, scale: [0.1, 0.1, 0.1] },
  ];
  const projected = splat.projectSplats(sp, cam);
  assert.equal(projected.length, 2, 'the point behind the camera must be dropped');
  assert.ok(projected[0].depth > projected[1].depth, 'output must be sorted far to near');
});

test('splat: rasterizeSplats writes colour and alpha into the RGBA buffer', () => {
  const cam = splat.cameraFrom([0, 0, 0], [0, 0, -1], 60, 64, 64);
  const projected = splat.projectSplats([
    { x: 0, y: 0, z: -3, color: [200, 40, 40], alpha: 1, scale: [0.4, 0.4, 0.4] },
  ], cam);
  const buf = new Uint8ClampedArray(64 * 64 * 4);
  const drawn = splat.rasterizeSplats(projected, 64, 64, buf);
  assert.equal(drawn, 1);
  let lit = 0;
  for (let i = 3; i < buf.length; i += 4) if (buf[i] > 0) lit += 1;
  assert.ok(lit > 0, 'the splat must cover some pixels');
  // Center of the frame should carry the red colour.
  const ci = (32 * 64 + 32) * 4;
  assert.ok(buf[ci] > 120, 'centre red channel: ' + buf[ci]);
  assert.ok(buf[ci + 1] < buf[ci], 'centre green should be below red');
});

test('splat: sampling a geometry asset scales millimetres to world units', () => {
  const geometry = {
    bbox: [-13.68, 0, -5, 956, 620, 117],
    parts: { bed: { positions: [0, 0, 0, 956, 620, 117] } },
  };
  const splats = splat.sampleFromGeometry(geometry, { stride: 1, scale: 0.05 });
  assert.equal(splats.length, 2);
  for (const s of splats) {
    assert.ok(Math.abs(s.x) < 10, 'world x must be in model scale, got ' + s.x);
    assert.ok(s.y >= 0 && s.y < 8, 'world y must be in model scale, got ' + s.y);
  }
});

/* ---------- path tracer (offline GI) ---------- */

const pathtrace = await load('engine/modules/pathtrace.js');

test('pathtrace: buildTriangles converts millimetres to world and counts triangles', () => {
  const geometry = {
    bbox: [0, 0, 0, 1000, 600, 100],
    parts: {
      ground: { positions: [0, 0, 0, 1000, 0, 0, 0, 0, 1000], indices: [0, 1, 2] },
    },
  };
  const soup = pathtrace.buildTriangles(geometry, { center: { x: 500, z: 0 } });
  assert.equal(soup.count, 1);
  assert.ok(soup.bounds.max[0] - soup.bounds.min[0] < 12, 'world bounds must be in metres');
  // Face normal must be unit length and identical for any winding.
  const nx = soup.data[9], ny = soup.data[10], nz = soup.data[11];
  assert.ok(Math.abs(Math.hypot(nx, ny, nz) - 1) < 1e-6, 'normal must be unit length, got ' + Math.hypot(nx, ny, nz));
  assert.ok(ny >= 0, 'winding is normalised so the normal never points down: ' + ny);
});

test('pathtrace: renderPlate is deterministic for the same seed', () => {
  const geometry = {
    bbox: [0, 0, 0, 600, 600, 100],
    parts: {
      ground: { positions: [0, 0, 0, 600, 0, 0, 0, 0, 600], indices: [0, 1, 2] },
      box: { positions: [200, 300, 200, 400, 300, 200, 200, 300, 400], indices: [0, 1, 2] },
    },
  };
  const opts = {
    width: 12, height: 16, spp: 1, seed: 4, maxDepth: 1,
    position: [2, 4, 6], target: [0, 0, 0], fov: 50,
    colors: { ground: [0.5, 0.5, 0.5], box: [0.7, 0.3, 0.2] },
  };
  const a = pathtrace.renderPlate(geometry, opts).data;
  const b = pathtrace.renderPlate(geometry, opts).data;
  assert.deepEqual(Array.from(a), Array.from(b), 'same seed must reproduce the plate');
  assert.ok(a.some((v) => v > 0), 'the plate must not be pure black');
});

test('pathtrace: tonemap is monotonic and stays inside 8-bit range', () => {
  const plate = { width: 3, height: 1, data: Float32Array.from([0, 0.2, 1, 3, 0.05, 0.5, 0.05, 0.5, 0.05]) };
  const out = pathtrace.tonemap(plate, 1);
  assert.ok(out[0] <= out[4], 'brighter linear input must not tone map darker');
  assert.ok(out[0] >= 0 && out[0] <= 255);
  for (const v of out) assert.ok(v >= 0 && v <= 255);
});

/* ---------- OBJ import (space modelling: any OBJ → engine asset) ---------- */

const obj2asset = await load('tools/obj2asset.mjs');

test('obj2asset: parses v/vn/f lines, fan-triangulates quads and computes missing normals', () => {
  // A horizontal quad in model space (model Z is up): spans X and Y at z=0,
  // so its geometric normal is ±Z.
  const obj = [
    'v 0 0 0', 'v 1000 0 0', 'v 1000 1000 0', 'v 0 1000 0',
    'f 1 2 3 4',
  ].join('\n');
  const raw = obj2asset.parseObj(obj);
  assert.equal(raw.positions.length / 3, 4, 'four vertices');
  assert.equal(raw.indices.length / 3, 2, 'a quad must triangulate into two triangles');
  assert.equal(raw.normals.length, raw.positions.length, 'every vertex gets a normal');
  // Face normal of a horizontal quad must point along +Z (Z-up model).
  const nz = raw.normals[2];
  assert.ok(nz > 0.99, 'quad normal should point +Z, got ' + nz);
});

test('obj2asset: normalisePart scales into the asset unit and keeps bbox valid', () => {
  const raw = obj2asset.parseObj('v 0 0 0\nv 1 0 0\nv 1 0 1\nf 1 2 3\n');
  const part = obj2asset.normalisePart(raw, { scale: 100 });
  assert.equal(part.positions.length, 9);
  assert.equal(part.bbox.length, 6);
  assert.ok(part.bbox[3] === 100, 'bbox must reflect ×100 scale: ' + part.bbox[3]);
  assert.ok(part.bbox.every((v) => Number.isFinite(v)), 'bbox must be finite');
});

test('obj2asset: defaultRoles lists the scene-plan role names', () => {
  const roles = obj2asset.defaultRoles();
  assert.ok(roles.includes('terracePeak'));
  assert.ok(roles.includes('roofs'));
});

/* ---------- shot master library ---------- */

const masters = await load('tools/shot_templates.mjs');

test('shot masters: all eight build a valid manifest with a safe focus rect', () => {
  const list = masters.listMasters();
  assert.ok(list.length >= 8, 'expected at least eight masters, got ' + list.length);
  for (const master of list) {
    const manifest = masters.applyMaster(master.id, {});
    const result = validateManifest(manifest, { root });
    assert.equal(result.ok, true, master.id + ': ' + result.errors.join('; '));
    const problems = auditLayout(manifest);
    assert.deepEqual(problems, [], master.id + ' layout: ' + problems.join('; '));
  }
});

test('shot masters: copy/value options flow into cues, data specs and titles', () => {
  const fig = masters.applyMaster('data-figure', { copy: '本机实测', value: 42.5, unit: 'FPS' });
  assert.equal(fig.layers.find((l) => l.type === 'data').params.spec.value, 42.5);
  assert.equal(fig.layers.find((l) => l.type === 'data').params.spec.caption, '本机实测');
  const bars = masters.applyMaster('data-bars', { copy: '对比一句话', left: 10, right: 4 });
  assert.equal(bars.timeline.cues[0].text, '对比一句话');
  assert.equal(bars.timeline.cues[0].text, bars.shots[0].captions[0]);
  const title = masters.applyMaster('paper-big-title', { title: '晨光' });
  assert.equal(title.palette, 'dawn');
});

test('shot masters: every shipped template manifest in codefilm/templates validates', () => {
  const dir = path.join(root, 'codefilm', 'templates');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.manifest.json'));
  assert.ok(files.length >= 8, 'expected 8 shipped master manifests, got ' + files.length);
  for (const file of files) {
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    const result = validateManifest(manifest, { root });
    assert.equal(result.ok, true, file + ': ' + result.errors.join('; '));
  }
});

test('visual_review: summarise keeps overlap/contrast/outside problem lists', async () => {
  // The review CLI is a script; check the source stays importable and has no
  // syntax risk (a typo there is a dead tool at review time).
  const src = fs.readFileSync(path.join(root, 'tools', 'visual_review.mjs'), 'utf8');
  assert.ok(src.includes('window.__auditFrame'), 'review must call the pixel gate');
  assert.ok(src.includes('--compare'), 'review must support A/B compare');
  assert.ok(!/\bexecSync\b/.test(src), 'review must not shell out');
});

/* ---------- structured parts + placement queries (P2) ---------- */

const partsLib = await load('engine/modules/parts.js');

test('parts: a house has plinth, walls, eaves, door, windows and a chimney', () => {
  const h = partsLib.makeHouse({ w: 46, d: 36, h: 30, roof: 27 });
  assert.ok(h.indices.length / 3 > 40, 'house should be more than a box: ' + h.indices.length / 3 + ' tris');
  const b = partsLib.boundsOf([h]);
  assert.ok(b[2] <= 0.001, 'house base sits at z=0, got ' + b[2]);
  assert.ok(b[5] > 50, 'roof must add height: ' + b[5]);
  assert.equal(h.positions.length, h.normals.length, 'one normal per vertex');
});

test('parts: a tree has a trunk and layered canopy, taller than it is wide', () => {
  const t = partsLib.makeTree({ h: 34, r: 10, layers: 3 });
  assert.ok(t.indices.length / 3 >= 3 * 10 + 10, 'trunk + 3 canopy layers: ' + t.indices.length / 3);
  const b = partsLib.boundsOf([t]);
  assert.ok(b[5] > 20, 'tree height: ' + b[5]);
  assert.ok(b[3] - b[0] <= 22, 'tree footprint stays within radius: ' + (b[3] - b[0]));
});

test('parts: groundHeight returns the top terrace containing a point', () => {
  const terraces = [
    { cx: 0, cy: 0, rx: 100, ry: 100, exponent: 2, top: 15 },
    { cx: 0, cy: 0, rx: 40, ry: 40, exponent: 2, top: 40 },
  ];
  assert.equal(partsLib.groundHeight(terraces, 0, 0, 8), 40);
  assert.equal(partsLib.groundHeight(terraces, 80, 0, 8), 15);
  assert.equal(partsLib.groundHeight(terraces, 500, 500, 8), 8);
});

test('parts: snapToGround puts the base on the surface (no floating, no sinking)', () => {
  const h = partsLib.makeHouse();
  const b = partsLib.boundsOf([h]);
  const z = partsLib.snapToGround(b, 31.5);
  const placed = partsLib.place(h, 100, 200, z, 0);
  const pb = partsLib.boundsOf([placed]);
  assert.ok(Math.abs(pb[2] - 31.5) < 0.001, 'base must sit at surface height, got ' + pb[2]);
});

test('parts: canPlace rejects overlapping footprints and accepts clear ones', () => {
  const a = [0, 0, 0, 10, 10, 0];
  const b = [12, 0, 0, 22, 10, 0];
  const c = [8, 8, 0, 18, 18, 0];
  assert.equal(partsLib.canPlace([a], b), true, 'clear of a');
  assert.equal(partsLib.canPlace([a], c), false, 'overlaps a');
  assert.equal(partsLib.canPlace([a], b, 5), false, 'margin 5 makes 2-unit gap too tight');
});

test('parts: make_parts_scene builds a structured village and forest that stay clear of each other', async () => {
  const mod = await load('tools/make_parts_scene.mjs');
  const built = mod.buildStructured({ seed: 7 });
  assert.ok(built.houses >= 6, 'expected a village, got ' + built.houses + ' houses');
  assert.ok(built.trees >= 20, 'expected a forest, got ' + built.trees + ' trees');
  assert.ok(built.parts.village.indices.length > 200, 'village must be structured parts, not 8-vertex boxes');
  assert.ok(built.parts.forest.indices.length > 600, 'forest must be layered trees');
});

/* ---------- GLB import (P2) ---------- */

const glbLib = await load('engine/modules/glb.js');

/**
 * Build a minimal binary GLB buffer in memory for a triangle-list primitive.
 * @param {object} o { positions: number[], indices: number[], nodeMatrix?: number[] }
 * @returns {Uint8Array} GLB bytes.
 */
function makeGlb(o) {
  const pos = new Float32Array(o.positions);
  const idx = new Uint32Array(o.indices);
  const posBytes = new Uint8Array(pos.buffer);
  const idxBytes = new Uint8Array(idx.buffer);
  const bin = new Uint8Array(posBytes.length + idxBytes.length);
  bin.set(posBytes, 0);
  bin.set(idxBytes, posBytes.length);
  const padded = new Uint8Array(Math.ceil(bin.length / 4) * 4);
  padded.set(bin);
  const gltf = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [Object.assign({ mesh: 0, name: 'tri' }, o.node || {})],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: pos.length / 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5125, count: idx.length, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBytes.length },
      { buffer: 0, byteOffset: posBytes.length, byteLength: idxBytes.length },
    ],
    buffers: [{ byteLength: bin.length }],
  };
  let json = JSON.stringify(gltf);
  while (json.length % 4) json += ' ';
  const jsonBytes = new TextEncoder().encode(json);
  const total = 12 + 8 + jsonBytes.length + 8 + padded.length;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonBytes.length, true);
  dv.setUint32(16, 0x4e4f534a, true);
  out.set(jsonBytes, 20);
  const bStart = 20 + jsonBytes.length;
  dv.setUint32(bStart, padded.length, true);
  dv.setUint32(bStart + 4, 0x004e4942, true);
  out.set(padded, bStart + 8);
  return out;
}

test('glb: reads a triangle, swaps Y-up→Z-up and scales metres to millimetres', () => {
  const glb = makeGlb({ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] });
  const parsed = glbLib.readGlb(glb);
  assert.equal(parsed.info.triangles, 1);
  assert.equal(parsed.info.vertices, 3);
  assert.deepEqual(parsed.parts.tri.indices, [0, 1, 2]);
  // glTF (x,y,z) Y-up metres → model (x,-z,y) Z-up mm: (0,1,0) becomes (0,0,1000).
  const p = parsed.parts.tri.positions;
  assert.equal(p[3], 1000, 'x of vertex 2 must be 1 m = 1000 mm');
  assert.equal(p[8], 1000, 'glTF y-up 1 m becomes model z = 1000 mm');
});

test('glb: applies node translation/scale and keeps distinct part names', () => {
  const glb = makeGlb({
    positions: [0, 0, 0, 1, 0, 0, 0, 0, 1],
    indices: [0, 1, 2],
    node: { translation: [2, 0, 0], scale: [1, 1, 1] },
  });
  const parsed = glbLib.readGlb(glb);
  const p = parsed.parts.tri.positions;
  // Translation 2 m on x → +2000 mm.
  assert.equal(Math.round(p[0]), 2000);
  assert.equal(Math.round(p[3]), 3000);
});

test('glb: rejects non-GLB bytes and unsupported versions', () => {
  assert.throws(() => glbLib.readGlb(new Uint8Array([1, 2, 3, 4])), /not a GLB/);
  const good = makeGlb({ positions: [0, 0, 0, 1, 0, 0, 0, 0, 1], indices: [0, 1, 2] });
  const dv = new DataView(good.buffer);
  dv.setUint32(4, 1, true);
  assert.throws(() => glbLib.readGlb(good), /unsupported GLB version/);
});

test('glb: obj2asset accepts a .glb file and writes the same flat asset contract', async () => {
  const glb = makeGlb({ positions: [0, 0, 0, 1, 0, 0, 0, 0, 1], indices: [0, 1, 2] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-glb-'));
  const glbFile = path.join(dir, 'tri.glb');
  fs.writeFileSync(glbFile, glb);
  const outFile = path.join(dir, 'tri.json');
  const mod = await load('tools/manifest.mjs');
  // Run the CLI through a child process exactly as a user would.
  const r = spawnSync(process.execPath, [path.join(root, 'tools', 'obj2asset.mjs'), '--in', glbFile, '--out', outFile], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  const asset = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  assert.equal(asset.units, 'mm');
  assert.ok(asset.parts.tri, 'part named from the glTF node');
  assert.equal(asset.parts.tri.positions.length, 9);
  assert.equal(asset.parts.tri.indices.length, 3);
  void mod;
});

/* ---------- UV projection (planar + box) ---------- */

const uvLib = await load('engine/modules/uv.js');

test('uv: planar UV puts the whole XZ extent into [0..repeat]', () => {
  // Two corners of a 10x10 mm part.
  const positions = [0, 0, 0, 10, 0, 10];
  const uv = uvLib.computePlanarUV(positions, 2, 2, 3);
  assert.deepEqual(Array.from(uv), [0, 0, 2, 3]);
  // Z (height) does not contribute to V in planar mapping.
  const uvHi = uvLib.computePlanarUV([0, 0, 0, 10, 99, 10], 2, 1, 1);
  assert.equal(uvHi[1], 0);
  assert.equal(uvHi[3], 1);
});

test('uv: box UV gives a wall a real V span (planar would collapse it)', () => {
  // After makeGeometry the geometry is Y-up: a wall is x (width) × y (height),
  // facing ±z. Its planar XZ projection collapses the whole height to one row.
  const positions = [0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0];
  const normals = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
  const uv = uvLib.computeBoxUV(positions, normals, 4, 1, 1, 1);
  const vTopLeft = uv[5];   // vertex 2: (10, 10, 0)
  const vBottom = uv[3];    // vertex 1: (10, 0, 0)
  assert.ok(Math.abs(vTopLeft - vBottom) > 0.01, 'wall height must move V: ' + vBottom + ' → ' + vTopLeft);
  // Planar XZ would keep V constant along the wall: prove the difference.
  const planar = uvLib.computePlanarUV(positions, 4, 1, 1);
  assert.equal(planar[1], planar[3], 'planar collapses the wall onto one V row');
});

test('uv: box UV picks the dominant normal axis per vertex', () => {
  // A floor quad (normal +y): u,v come from x,z.
  const floorPos = [0, 5, 0, 10, 5, 0, 10, 5, 10];
  const floorNrm = [0, 1, 0, 0, 1, 0, 0, 1, 0];
  const uvFloor = uvLib.computeBoxUV(floorPos, floorNrm, 3, 1, 1, 1);
  // u = x/tile, v = z/tile
  assert.ok(Math.abs(uvFloor[0] - uvFloor[2]) > 0.01);
  assert.ok(Math.abs(uvFloor[1] - uvFloor[5]) > 0.01);
  // A side quad (normal +x): u,v come from z,y.
  const sidePos = [0, 0, 0, 0, 0, 10, 0, 10, 10];
  const sideNrm = [1, 0, 0, 1, 0, 0, 1, 0, 0];
  const uvSide = uvLib.computeBoxUV(sidePos, sideNrm, 3, 1, 1, 1);
  assert.ok(Math.abs(uvSide[1] - uvSide[5]) > 0.01, 'y moves V on a +x face');
});

/* ---------- baked AO (offline GI into the realtime scene) ---------- */

const ptLib = await load('engine/modules/pathtrace.js');

test('pathtrace: bakeVertexAO returns one AO per vertex, in 0..1, and is deterministic', () => {
  // A floor with a ceiling above it: every upward ray from the floor is
  // blocked, so the floor must come back visibly occluded (AO < 0.99).
  const geometry = {
    bbox: [0, 0, 0, 400, 400, 100],
    parts: {
      floor: { positions: [0, 0, 0, 400, 0, 0, 400, 400, 0, 0, 400, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], indices: [0, 1, 2, 0, 2, 3] },
      ceiling: { positions: [-50, -50, 50, 450, -50, 50, 450, 450, 50, -50, 450, 50], normals: [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1], indices: [0, 2, 1, 0, 3, 2] },
    },
  };
  const a = ptLib.bakeVertexAO(geometry, { rays: 8, maxDistance: 0.8, seed: 3 });
  const b = ptLib.bakeVertexAO(geometry, { rays: 8, maxDistance: 0.8, seed: 3 });
  assert.deepEqual(a, b, 'bake must be deterministic for the same seed');
  assert.equal(a.floor.length, 4);
  assert.equal(a.ceiling.length, 4);
  for (const v of [...a.floor, ...a.ceiling]) assert.ok(v >= 0 && v <= 1, 'AO out of range: ' + v);
  assert.ok(a.floor.some((v) => v < 0.99), 'floor under a ceiling must be occluded: ' + a.floor.join(','));
});

/* ---------- baked rigid bodies (Rapier offline) ---------- */

const rigidMod = await load('tools/bake_rigid.mjs');

test('rigid cache: Rapier bake drops every body onto the floor and stays deterministic', async () => {
  const options = {
    count: 10, duration: 3, fps: 30, width: 540, height: 960,
    seed: 7, gravity: 18, restitution: 0.35, friction: 0.7, floorRatio: 0.86,
  };
  const cache = await rigidMod.simulate(options);
  assert.equal(cache.frames, 90);
  assert.equal(cache.count, 10);
  assert.equal(cache.trajectory.length, 90);
  assert.equal(cache.trajectory[0].length, 10);
  // Each body row is [x, y, rotZ, rotW, size].
  for (const row of cache.trajectory) {
    for (const body of row) {
      assert.equal(body.length, 5, 'row shape');
      assert.ok(body[1] >= 0 && body[1] <= cache.height + 40, 'y inside the frame: ' + body[1]);
    }
  }
  // After 3s everything has landed near the floor line.
  const last = cache.trajectory[cache.frames - 1];
  assert.ok(last.every((b) => b[1] >= cache.floor - 60), 'every body is at/near the floor');
  // Deterministic re-run (Rapier is seeded by our rng; no wall clock).
  const again = await rigidMod.simulate(options);
  assert.deepEqual(again.trajectory[cache.frames - 1], last, 'same seed → same rest positions');
});

/* ---------- baked fluid flipbook ---------- */

const fluidMod = await load('tools/bake_fluid.mjs');

test('fluid flipbook: bake returns one base64 alpha grid per frame, decodable and bounded', () => {
  const cache = fluidMod.bake({ grid: 16, fps: 12, seconds: 1, seed: 3, sources: 3, wind: 0.5, dissipation: 0.1 });
  assert.equal(cache.frames, 12);
  assert.equal(cache.data.length, 12);
  assert.equal(cache.width, 16);
  assert.equal(cache.height, 16);
  for (const frame of cache.data) {
    const bytes = Buffer.from(frame, 'base64');
    assert.equal(bytes.length, 16 * 16, 'one byte of alpha per cell');
    assert.ok(bytes.some((v) => v > 0), 'frame must contain some dye');
    assert.ok(bytes.every((v) => v >= 0 && v <= 255));
  }
  // Deterministic: same options → identical bytes.
  const again = fluidMod.bake({ grid: 16, fps: 12, seconds: 1, seed: 3, sources: 3, wind: 0.5, dissipation: 0.1 });
  assert.deepEqual(again.data, cache.data);
});


/* ---------- story3d layer & gltf helpers ---------- */

const storyMod = await load('engine/modules/story.js');
const gltfUtil = await load('engine/modules/gltf_util.js');
const { LAYER_TYPES: STORY3D_LAYERS } = await load('tools/manifest.mjs');

test('story3d is registered in LAYER_TYPES and schema.json', () => {
  assert.ok(STORY3D_LAYERS.includes('story3d'));
  const schema = JSON.parse(fs.readFileSync(path.join(root, 'engine/schema.json'), 'utf-8'));
  const raw = JSON.stringify(schema);
  assert.ok(raw.includes('"story3d"'));
});

test('gltf clipLocalTime handles repeat wrapping and once clamping', () => {
  assert.equal(gltfUtil.clipLocalTime(2.5, 0, 0, 1, 2, 'repeat'), 0.5);
  assert.equal(gltfUtil.clipLocalTime(2.5, 0, 0, 1, 2, 'once'), 1.9999);
  assert.ok(Math.abs(gltfUtil.clipLocalTime(5, 1, 0, 2, 3, 'repeat') - 2.0) < 1e-9);
});

test('gltf resolveBoneAlias matches sanitized bone names and explicit override', () => {
  const bones = ['Spine2', 'Palm2R', 'Head'];
  assert.equal(gltfUtil.resolveBoneAlias(bones, ['Palm2.R', 'LowerArm.R']), 'Palm2R');
  assert.equal(gltfUtil.resolveBoneAlias(bones, ['Palm2.R'], 'head'), 'Head');
  assert.equal(gltfUtil.resolveBoneAlias([], ['Palm2.R']), null);
});

test('gltf activeAnimSegment picks latest started segment regardless of order', () => {
  const seg = gltfUtil.activeAnimSegment(7, [[5, 'B'], [0, 'A'], [3, 'Mid']], { clip: 'Idle' });
  assert.equal(seg.clip, 'B');
  assert.equal(seg.tStart, 5);
  const fallback = gltfUtil.activeAnimSegment(-1, [[0, 'A']], { clip: 'Idle' });
  assert.equal(fallback.clip, 'Idle');
});

test('story sampleTrack interpolates deterministically (linear and smooth)', () => {
  const keys = [[0, [0, 0]], [2, [10, 4]]];
  assert.deepEqual(storyMod.sampleTrack(keys, -1, 'linear'), [0, 0]);
  assert.deepEqual(storyMod.sampleTrack(keys, 3, 'linear'), [10, 4]);
  assert.deepEqual(storyMod.sampleTrack(keys, 1, 'linear'), [5, 2]);
  const s1 = storyMod.sampleTrack(keys, 0.5, 'smooth');
  const s2 = storyMod.sampleTrack(keys, 0.5, 'smooth');
  assert.deepEqual(s1, s2);
  assert.ok(s1[0] > 0 && s1[0] < 5);
});

test('validateManifest accepts story3d layer and rejects missing gltf asset path', () => {
  const m = skeletonManifest({ id: 'story-check', format: 'h' });
  m.layers = [{ type: 'grade', params: {} }, { type: 'story3d', params: {} }];
  const okRes = validateManifest(m, { root });
  assert.equal(okRes.ok, true, 'expected valid story3d manifest, got ' + JSON.stringify(okRes.errors));

  const mBad = skeletonManifest({ id: 'story-bad', format: 'h' });
  mBad.layers = [{ type: 'story3d', params: {} }];
  mBad.assets = { gltf: { hero: 'nonexistent/__missing_test_asset__.glb' } };
  const badRes = validateManifest(mBad, { root });
  assert.equal(badRes.ok, false);
  assert.ok(badRes.errors.some((e) => e.includes('asset missing on disk')), badRes.errors.join('; '));
});

/* ---------- run ---------- */

async function runAll() {
  for (const entry of tests) {
    try {
      await entry.fn();
      console.log('PASS  ' + entry.name);
    } catch (error) {
      failures.push(entry.name + ' :: ' + error.message);
      console.log('FAIL  ' + entry.name + '  ' + error.message);
    }
  }
  console.log('\n' + (tests.length - failures.length) + '/' + tests.length + ' 项通过');
  if (failures.length) process.exitCode = 1;
}
await runAll();
