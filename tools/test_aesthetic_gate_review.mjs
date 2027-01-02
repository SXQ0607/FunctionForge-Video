/**
 * @file Independent review tests for the aesthetic gate thresholds (WB 2027-01-02 新建).
 * 只读断言，不改任何门禁阈值；目的：把「阈值数字 + 边界行为 + 现有 11 部真实片的通过情况」
 * 钉成可回归的测试，防止阈值被静默改动而没人发现。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { auditContrast } from './audit_contrast.mjs';
import { auditLayout } from './audit_layout.mjs';
import { evaluateMetrics } from '../engine/modules/audit.js';
import { evaluateComposition, COMPOSITION_RULES } from '../engine/modules/composition.js';
import {
  TEXT_AA, TEXT_LARGE_AA, GRAPHIC_AA, CATEGORICAL_MIN,
} from '../skills/code-frame-video/scripts/contrast.js';
import { TYPOGRAPHY_RULES, LAYOUT_RULES } from '../skills/code-frame-video/scripts/tokens.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log('  ok - ' + name);
}

function baseVertical() {
  return {
    format: 'v',
    composition: { focus: { x: 290, y: 300, w: 500, h: 500 }, whitespace: 0.5 },
  };
}

test('threshold inventory matches documented house numbers', () => {
  assert.equal(TEXT_AA, 4.5);
  assert.equal(TEXT_LARGE_AA, 3);
  assert.equal(GRAPHIC_AA, 3);
  assert.equal(CATEGORICAL_MIN, 1.25);
  assert.equal(TYPOGRAPHY_RULES.minBodyPx, 16);
  assert.equal(TYPOGRAPHY_RULES.cjkLineHeightMin, 1.6);
  assert.equal(TYPOGRAPHY_RULES.cjkMaxCharsPerLine, 18); // WB 2027-01-02 unified (was 40)
  assert.equal(LAYOUT_RULES.minWhitespaceRatio, 0.4);
  assert.equal(LAYOUT_RULES.maxDominantRatio, 0.6);
  assert.equal(COMPOSITION_RULES.safeBandTop, 0.28);
  assert.equal(COMPOSITION_RULES.safeBandBottom, 0.52);
  assert.equal(COMPOSITION_RULES.thirdToleranceX, 0.08);
  assert.equal(COMPOSITION_RULES.thirdToleranceY, 0.1);
  assert.equal(COMPOSITION_RULES.minHeadroom, 0.08);
  assert.equal(COMPOSITION_RULES.maxHeadroom, 0.45);
  assert.equal(COMPOSITION_RULES.minScanRatio, 0.15);
  assert.equal(COMPOSITION_RULES.symmetryTolerance, 0.05);
});

test('evaluateMetrics boundaries: deadBlack 18% / blownWhite 6% / highSat 12% / luma span 24 + limits.minRange', () => {
  const good = { deadBlack: 0.18, blownWhite: 0.06, highSat: 0.12, lumaP10: 100, lumaP90: 124 };
  assert.equal(evaluateMetrics(good).length, 0, evaluateMetrics(good).join(';'));
  assert.ok(evaluateMetrics({ ...good, deadBlack: 0.181 }).some((p) => p.includes('死黑')));
  assert.ok(evaluateMetrics({ ...good, blownWhite: 0.061 }).some((p) => p.includes('过曝')));
  assert.ok(evaluateMetrics({ ...good, highSat: 0.121 }).some((p) => p.includes('高饱和')));
  assert.ok(evaluateMetrics({ ...good, lumaP90: 123 }).some((p) => p.includes('层次')));
  assert.equal(evaluateMetrics({ ...good, lumaP90: 124 }).length, 0);
  // WB 2027-01-02 fix: limits.minRange was a dead parameter before; now it is honoured
  const flat = { ...good, lumaP10: 100, lumaP90: 112 }; // span 12 < 24 -> fails by default
  assert.ok(evaluateMetrics(flat).some((p) => p.includes('层次')));
  assert.equal(evaluateMetrics(flat, { minRange: 10 }).length, 0);
  assert.ok(evaluateMetrics(flat, { minRange: 13 }).some((p) => p.includes('层次')));
});

test('evaluateComposition: vertical safe band and canonical passing composition', () => {
  const m = baseVertical();
  assert.deepEqual(evaluateComposition(m), []);
  // centreY above 0.52 -> too low; headroom>45% -> headroom error too
  const low = baseVertical();
  low.composition.focus.y = 700; // centre 950/1920=0.495? no: 700+250=950 -> 0.495 still ok; use 1000
  low.composition.focus.y = 1000;
  const p = evaluateComposition(low);
  assert.ok(p.some((x) => x.includes('too low')), p.join(';'));
  assert.ok(p.some((x) => x.includes('headroom')), p.join(';'));
  // symmetry passes thirds rule; off-centre non-third fails
  const off = baseVertical();
  off.composition.focus.x = 200; // centre x = 450/1080 = 0.4167: 0.083 from 0.5 and 0.083 from 1/3 -> outside 0.08 tolerance
  const offProblems = evaluateComposition(off);
  assert.ok(offProblems.some((x) => x.includes('thirds')), offProblems.join(';'));
});

test('all 11 real film manifests pass layout & contrast gate (current baseline)', () => {
  const films = [];
  const dir = path.join(repoRoot, 'codefilm');
  for (const name of fs.readdirSync(dir)) {
    const mf = path.join(dir, name, 'film.manifest.json');
    if (fs.existsSync(mf)) films.push({ name, manifest: JSON.parse(fs.readFileSync(mf, 'utf8')) });
  }
  assert.ok(films.length >= 11, 'expected >=11 films, got ' + films.length);
  for (const { name, manifest } of films) {
    const problems = auditLayout(manifest);
    assert.deepEqual(problems, [], name + ' layout: ' + problems.join(';'));
    const contrast = auditContrast(manifest, {});
    assert.equal(contrast.ok, true, name + ' contrast failed: ' + JSON.stringify(contrast.failures).slice(0, 200));
  }
});

test('contrast gate falls back to default core pairs when manifest declares none (WB fix)', () => {
  // WB 2027-01-02 fix: films without contrast.pairs are no longer vacuous —
  // auditContrast falls back to defaultContrastPairs(palette) and reports declaredSource.
  const films = [];
  const dir = path.join(repoRoot, 'codefilm');
  for (const name of fs.readdirSync(dir)) {
    const mf = path.join(dir, name, 'film.manifest.json');
    if (fs.existsSync(mf)) films.push({ name, manifest: JSON.parse(fs.readFileSync(mf, 'utf8')) });
  }
  const noDeclared = films.filter((f) => !((f.manifest.contrast && f.manifest.contrast.pairs) || []).length);
  assert.ok(noDeclared.length >= 1, 'expected at least one film without contrast.pairs');
  for (const { name, manifest } of noDeclared) {
    const c = auditContrast(manifest, {});
    assert.equal(c.ok, true, name);
    assert.equal(c.declaredSource, 'default_fallback', name + ' must use default fallback, not vacuous pass');
    assert.equal(c.failures.length, 0, name);
    assert.ok(c.advisory.length > 0, name + ' advisory should be non-empty (palette cross-product)');
  }
  // explicit declarations still win and are reported as manifest-sourced
  const declaredFilm = films.find((f) => ((f.manifest.contrast && f.manifest.contrast.pairs) || []).length);
  assert.equal(auditContrast(declaredFilm.manifest, {}).declaredSource, 'manifest');
  // Adding an explicit failing pair (void text on panel: 1.06:1) must turn the gate red.
  const probe = JSON.parse(JSON.stringify(noDeclared[0].manifest));
  probe.contrast = { pairs: [{ fg: 'void', bg: 'panel', kind: 'text' }] };
  const cp = auditContrast(probe, {});
  assert.equal(cp.ok, false, 'declared low-contrast pair should fail the gate');
  assert.ok(cp.failures.length >= 1);
});

test('caption length limits are unified: shot audit LINE_MAX === TYPOGRAPHY_RULES.cjkMaxCharsPerLine === 18', () => {
  const src = fs.readFileSync(path.join(here, 'audit_shots.mjs'), 'utf8');
  // WB 2027-01-02 fix: audit_shots now reads LINE_MAX from TYPOGRAPHY_RULES (single source)
  assert.ok(/const LINE_MAX = TYPOGRAPHY_RULES\.cjkMaxCharsPerLine;/.test(src),
    'audit_shots.mjs must derive LINE_MAX from TYPOGRAPHY_RULES');
  const m2 = src.match(/const LINES_MAX = (\d+);/);
  assert.ok(m2, 'LINES_MAX not found');
  assert.equal(Number(m2[1]), 2);
  assert.equal(TYPOGRAPHY_RULES.cjkMaxCharsPerLine, 18);
});

test('frame text gate uses measured glyph box height (h>=24) not font-size for large-text threshold', () => {
  const src = fs.readFileSync(path.join(repoRoot, 'engine', 'player.js'), 'utf8');
  assert.ok(/b\.h >= 24\) \? 3 : 4\.5/.test(src), 'large-text threshold expression changed in player.js');
  assert.ok(/actualBoundingBoxAscent/.test(src) && /actualBoundingBoxDescent/.test(src));
});

console.log('\ntest_aesthetic_gate_review: ' + passed + ' passed');
