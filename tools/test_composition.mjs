/**
 * @file Tests for the composition judgement: focus, thirds, sight line, headroom.
 *
 * Everything here is pure arithmetic on a frame, so the tests need no browser
 * and no renderer: numbers in, verdicts out.
 *
 * Usage:
 *   node tools/test_composition.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  frameSize, safeBox, thirdsPoints, nearestThirdDistance, visualCentroid,
  focusRatio, upperMiddleBias, scanPath, compositionScore, evaluateComposition,
} from '../engine/modules/composition.js';
import { auditLayout } from './audit_layout.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const vertical = frameSize('v');
const focus = { x: 108, y: 420, w: 864, h: 900 };
const compliant = {
  format: 'v',
  composition: { focus: { x: 108, y: 420, w: 864, h: 900 }, whitespace: 0.42 },
};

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

/* ---------- frame and safe area ---------- */

test('the frame size follows the format', () => {
  assert.deepEqual(frameSize('v'), { width: 1080, height: 1920 });
  assert.deepEqual(frameSize('h'), { width: 1920, height: 1080 });
});

test('the vertical safe area leaves 108px on the sides and 288px top and bottom', () => {
  assert.deepEqual(safeBox('v'), { x: 108, y: 288, w: 864, h: 1344 });
});

test('the horizontal safe area follows the token sheet', () => {
  const box = safeBox('h');
  assert.ok(Math.abs(box.x - 1920 * 0.08) < 0.001);
  assert.ok(Math.abs(box.y - 1080 * 0.1) < 0.001);
  assert.ok(Math.abs(box.w - 1920 * 0.84) < 0.001);
  assert.ok(Math.abs(box.h - 1080 * 0.68) < 0.001);
});

/* ---------- thirds ---------- */

test('the thirds grid is nine points on the 1/3, 1/2, 2/3 lattice', () => {
  const points = thirdsPoints(vertical);
  assert.equal(points.length, 9);
  assert.deepEqual(points[0], { x: 360, y: 640 });
  assert.deepEqual(points[2], { x: 720, y: 640 });
  assert.deepEqual(points[4], { x: 540, y: 960 });
  assert.deepEqual(points[8], { x: 720, y: 1280 });
});

test('the nearest third distance measures to the closest lattice point', () => {
  assert.equal(nearestThirdDistance({ x: 540, y: 960 }, vertical), 0);
  assert.equal(nearestThirdDistance({ x: 500, y: 960 }, vertical), 40);
  assert.ok(nearestThirdDistance({ x: 360, y: 640 }, vertical) === 0);
});

/* ---------- measures ---------- */

test('the visual centroid is weighted', () => {
  const centroid = visualCentroid([
    { x: 0, y: 0, weight: 3 },
    { x: 100, y: 100, weight: 1 },
  ]);
  assert.deepEqual(centroid, { x: 25, y: 25 });
});

test('an empty focus list has no centre of gravity', () => {
  assert.equal(visualCentroid([]), null);
});

test('the focus ratio is the share of the frame', () => {
  assert.equal(focusRatio(focus, vertical), 0.375);
  assert.equal(focusRatio({ x: 0, y: 0, w: 1080, h: 1920 }, vertical), 1);
});

test('the upper middle bias is signed', () => {
  const centred = upperMiddleBias({ x: 240, y: 429.6, w: 600, h: 600 }, vertical);
  assert.equal(centred.x, 0);
  assert.ok(Math.abs(centred.y) < 0.001);
  const low = upperMiddleBias({ x: 240, y: 1032, w: 600, h: 600 }, vertical);
  assert.ok(low.y > 0.3, 'a low subject must bias downwards');
});

test('a scan path leaves the subject and points at the target', () => {
  const path = scanPath(focus, vertical, { x: 540, y: 1700 });
  assert.deepEqual(path.to, { x: 540, y: 1700 });
  assert.deepEqual(path.from, { x: 540, y: 1320 });
  assert.equal(path.length, 380);
  assert.deepEqual(path.direction, { x: 0, y: 1 });
});

/* ---------- score ---------- */

test('a centred composition on the grid scores above one in the bottom right corner', () => {
  const good = compositionScore({ x: 240, y: 660, w: 600, h: 600 }, vertical);
  const bad = compositionScore({ x: 618, y: 1332, w: 600, h: 600 }, vertical);
  assert.ok(good.overall > bad.overall, good.overall + ' should beat ' + bad.overall);
  assert.ok(good.thirdAlignment > bad.thirdAlignment);
  assert.ok(good.balance < bad.balance);
  assert.ok(good.overall > 0.8, 'a centred composition should score well, got ' + good.overall);
});

test('the score reports the subject share and the headroom', () => {
  const score = compositionScore(focus, vertical);
  assert.equal(score.subjectShare, 0.375);
  assert.equal(score.headroom, 0.219);
});

test('a short sight line drags the channel score down', () => {
  const withTarget = compositionScore(focus, vertical, { target: { x: 540, y: 1400 } });
  const withoutTarget = compositionScore(focus, vertical);
  assert.ok(withTarget.channel < withoutTarget.channel);
  assert.ok(withTarget.overall < withoutTarget.overall);
});

/* ---------- verdicts ---------- */

test('a compliant film has no composition problems', () => {
  assert.deepEqual(evaluateComposition(compliant), []);
});

test('a subject too low for a vertical film is rejected', () => {
  const manifest = {
    format: 'v',
    composition: { focus: { x: 108, y: 1150, w: 864, h: 300 }, whitespace: 0.42 },
  };
  const problems = evaluateComposition(manifest);
  assert.ok(problems.some((problem) => problem.includes('sits too low')), problems.join(' / '));
  assert.ok(problems.some((problem) => problem.includes('0.28–0.52')));
});

test('a subject that fills the frame is rejected', () => {
  const manifest = {
    format: 'v',
    composition: { focus: { x: 0, y: 0, w: 1080, h: 1920 }, whitespace: 0.5 },
  };
  const problems = evaluateComposition(manifest);
  assert.ok(problems.some((problem) => problem.includes('covers')), problems.join(' / '));
});

test('a subject off the thirds grid is rejected', () => {
  const manifest = {
    format: 'v',
    composition: { focus: { x: 38, y: 664, w: 400, h: 400 }, whitespace: 0.42 },
  };
  const problems = evaluateComposition(manifest);
  assert.ok(problems.some((problem) => problem.includes('thirds grid')), problems.join(' / '));
});

test('a sight line shorter than the floor is rejected', () => {
  const manifest = {
    format: 'v',
    composition: {
      focus: { x: 108, y: 420, w: 864, h: 900 },
      whitespace: 0.42,
      target: { x: 540, y: 1400 },
    },
  };
  const problems = evaluateComposition(manifest);
  assert.ok(problems.some((problem) => problem.includes('sight line')), problems.join(' / '));
});

test('the headroom band is enforced on both sides', () => {
  const cramped = {
    format: 'v',
    composition: { focus: { x: 108, y: 120, w: 864, h: 500 }, whitespace: 0.42 },
  };
  const empty = {
    format: 'v',
    composition: { focus: { x: 108, y: 1000, w: 864, h: 400 }, whitespace: 0.42 },
  };
  assert.ok(evaluateComposition(cramped).some((problem) => problem.includes('headroom')));
  assert.ok(evaluateComposition(empty).some((problem) => problem.includes('headroom')));
});

test('the existing checks can be skipped without losing the new ones', () => {
  const manifest = {
    format: 'v',
    composition: { focus: { x: 108, y: 1150, w: 864, h: 300 }, whitespace: 0.2 },
  };
  const all = evaluateComposition(manifest);
  const trimmed = evaluateComposition(manifest, { skip: ['subjectShare', 'whitespace'] });
  assert.ok(all.some((problem) => problem.includes('whitespace')));
  assert.ok(!trimmed.some((problem) => problem.includes('whitespace')));
  assert.ok(trimmed.some((problem) => problem.includes('sits too low')));
});

/* ---------- the layout checker ---------- */

test('the layout audit accepts the shipped v5 film', () => {
  const file = path.join(root, 'codefilm', 'v5', 'film.manifest.json');
  if (!fs.existsSync(file)) return;
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(auditLayout(manifest), []);
});

test('the layout audit rejects a subject that sits too low', () => {
  const manifest = {
    format: 'v',
    composition: { focus: { x: 108, y: 1150, w: 864, h: 300 }, whitespace: 0.42 },
  };
  const problems = auditLayout(manifest);
  assert.ok(problems.some((problem) => problem.includes('sits too low')), problems.join(' / '));
});

test('the layout audit still keeps the whitespace floor', () => {
  const manifest = {
    format: 'v',
    composition: { focus: { x: 108, y: 420, w: 864, h: 900 }, whitespace: 0.2 },
  };
  const problems = auditLayout(manifest);
  assert.ok(problems.some((problem) => problem.includes('whitespace')), problems.join(' / '));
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
