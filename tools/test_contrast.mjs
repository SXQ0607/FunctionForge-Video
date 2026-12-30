/**
 * @file Tests for the semantic palette and the contrast rules.
 *
 * The contrast maths is the one thing a film cannot see for itself: a colour
 * that looks fine on a bright monitor can be unreadable on a phone in the
 * sun. So the numbers are pinned here, next to the rules that use them.
 *
 * Usage:
 *   node tools/test_contrast.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const load = (relative) => import(pathToFileURL(path.join(root, relative)).href);
const { SEMANTIC, contrastRatio, levelFor, pickReadableInk, relativeLuminance } =
  await load('skills/code-frame-video/scripts/semantic.js');
const {
  CATEGORICAL_MIN, GRAPHIC_AA, TEXT_AA, TEXT_LARGE_AA,
  auditCategoricalSeparation, auditPalettePairs, checkPair, suggestFix,
} = await load('skills/code-frame-video/scripts/contrast.js');
const { auditContrast } = await load('tools/audit_contrast.mjs');
const { CATEGORICAL } = await load('skills/code-frame-video/scripts/tokens.js');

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

/* ---------- luminance and ratio ---------- */

test('a colour against itself has no contrast', () => {
  assert.equal(contrastRatio('#FFFFFF', '#FFFFFF'), 1);
  const verdict = checkPair('#FFFFFF', '#FFFFFF');
  assert.equal(verdict.ratio, 1);
  assert.equal(verdict.pass, false);
  assert.equal(verdict.level, 'fail');
});

test('relative luminance is 1 for white and 0 for black', () => {
  assert.ok(Math.abs(relativeLuminance('#FFFFFF') - 1) < 1e-9);
  assert.equal(relativeLuminance('#000000'), 0);
  assert.ok(Math.abs(relativeLuminance('#808080') - 0.2159) < 0.001);
});

test('the ratio runs from 1 to 21', () => {
  assert.ok(Math.abs(contrastRatio('#000000', '#FFFFFF') - 21) < 1e-9);
});

test('a known good pair clears body text', () => {
  const ratio = contrastRatio('#CEDCEB', '#05080E');
  assert.ok(ratio > 4.5, 'night ink on the night void is only ' + ratio);
  const verdict = checkPair('#CEDCEB', '#05080E');
  assert.equal(verdict.pass, true);
  assert.ok(verdict.level === 'AA' || verdict.level === 'AAA');
});

test('the level names the WCAG scale', () => {
  assert.equal(levelFor(4.5), 'AA');
  assert.equal(levelFor(4.49), 'AA-large');
  assert.equal(levelFor(3), 'AA-large');
  assert.equal(levelFor(2.99), 'fail');
  assert.equal(levelFor(7), 'AAA');
  assert.equal(levelFor(3, { large: true }), 'AA');
  assert.equal(levelFor(4.5, { large: true }), 'AAA');
});

test('large text and graphics use their own thresholds', () => {
  assert.equal(TEXT_AA, 4.5);
  assert.equal(TEXT_LARGE_AA, 3);
  assert.equal(GRAPHIC_AA, 3);
  assert.equal(checkPair('#949494', '#FFFFFF').pass, false);
  assert.equal(checkPair('#949494', '#FFFFFF', { large: true }).pass, true);
  assert.equal(checkPair('#949494', '#FFFFFF', { graphic: true }).pass, true);
});

/* ---------- picking ink ---------- */

test('the readable ink is the candidate with the most contrast', () => {
  const ink = pickReadableInk('#05080E', ['#CEDCEB', '#8EA2B8', '#FFB35C']);
  assert.equal(ink, '#CEDCEB');
});

test('when nothing passes the best of a bad lot is returned', () => {
  const ink = pickReadableInk('#FFFFFF', ['#EEEEEE', '#DDDDDD']);
  assert.equal(ink, '#DDDDDD');
  assert.ok(contrastRatio(ink, '#FFFFFF') < TEXT_AA);
});

test('no candidate means no ink', () => {
  assert.equal(pickReadableInk('#FFFFFF', []), null);
});

test('every semantic colour keeps its own ink readable', () => {
  for (const [name, spec] of Object.entries(SEMANTIC)) {
    const ratio = contrastRatio(spec.on, spec.base);
    assert.ok(ratio >= TEXT_AA, name + ' on-color is only ' + ratio.toFixed(2) + ':1');
  }
});

/* ---------- suggestions ---------- */

test('a suggested colour clears the bar', () => {
  const fix = suggestFix('#8EA2B8', '#05080E');
  assert.ok(fix, 'no colour was suggested');
  assert.ok(contrastRatio(fix, '#05080E') >= TEXT_AA, fix + ' does not clear the bar');
});

test('a suggested colour keeps the family of the original', () => {
  const fix = suggestFix(SEMANTIC.good.base, '#FFFFFF');
  assert.equal(fix, SEMANTIC.good.base);
  assert.ok(contrastRatio(fix, '#FFFFFF') >= TEXT_AA);
});

/* ---------- audits ---------- */

test('the audit passes a clean set of pairs', () => {
  const result = auditPalettePairs([
    { fg: '#CEDCEB', bg: '#05080E' },
    { fg: '#2A6146', bg: '#F4F6F8' },
  ]);
  assert.equal(result.ok, true);
  assert.equal(result.failures.length, 0);
  assert.equal(result.checked, 2);
});

test('the audit reports a violating pair', () => {
  const result = auditPalettePairs([
    { fg: '#CEDCEB', bg: '#05080E' },
    { fg: '#8EA2B8', bg: '#FFFFFF', label: 'dim 压 void' },
  ]);
  assert.equal(result.ok, false);
  assert.equal(result.failures.length, 1);
  assert.equal(result.checked, 2);
  const failure = result.failures[0];
  assert.ok(failure.message.includes('dim 压 void'));
  assert.ok(failure.message.includes('4.5'));
  assert.ok(failure.message.includes('#8EA2B8'));
  assert.ok(failure.message.includes('#FFFFFF'));
});

test('two chart series that are too close are caught', () => {
  const result = auditCategoricalSeparation(['#123456', '#123457']);
  assert.equal(result.ok, false);
  assert.equal(result.failures.length, 1);
  assert.ok(result.failures[0].ratio < CATEGORICAL_MIN);
});

test('chart series that differ are left alone', () => {
  const result = auditCategoricalSeparation(['#000000', '#FFFFFF']);
  assert.equal(result.ok, true);
  assert.equal(result.failures.length, 0);
});

test('every shipped categorical palette is checked pair by pair', () => {
  for (const [name, colours] of Object.entries(CATEGORICAL)) {
    const result = auditCategoricalSeparation(colours, { label: name });
    assert.ok(result.checked > 0, name + ' was not checked');
    for (const failure of result.failures) {
      assert.ok(failure.ratio < CATEGORICAL_MIN, name + ' reported a pair that passes');
      assert.ok(failure.message.includes(failure.a));
      assert.ok(failure.message.includes(failure.b));
    }
  }
});

test('okabeIto holds two series of the same lightness', () => {
  const result = auditCategoricalSeparation(CATEGORICAL.okabeIto, { label: 'okabeIto' });
  const pair = result.failures.find(
    (failure) => failure.a === '#E69F00' && failure.b === '#56B4E9',
  );
  assert.ok(pair, 'the orange and the sky blue of okabeIto are the same lightness');
  assert.ok(pair.ratio < CATEGORICAL_MIN);
});

/* ---------- the shipped film ---------- */

test('the shipped manifest is audited against its own palette', () => {
  const file = path.join(root, 'codefilm', 'v5', 'film.manifest.json');
  if (!fs.existsSync(file)) return;
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  const result = auditContrast(manifest);
  assert.equal(result.palette, 'night');
  assert.ok(result.checked > 0);
  assert.ok(Array.isArray(result.failures));
});

test('the palette can be overridden', () => {
  const result = auditContrast({ palette: 'paper' }, { palette: 'night' });
  assert.equal(result.palette, 'night');
  assert.ok(result.checked > 0);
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
