/**
 * @file The contrast rules of the house style, as reusable functions.
 *
 * Three thresholds decide whether a film is readable on a phone:
 *   - body text needs 4.5:1 against its background
 *   - large text (24px, or 18.66px bold) needs 3:1
 *   - lines, strokes and chart series need 3:1
 *
 * The rules are pure functions of two hex colours, so the linter, the tests
 * and any future renderer all reach the same verdict.
 *
 * @module code-frame-video/contrast
 */

import { MIN_TEXT_CONTRAST, SEMANTIC, contrastRatio, levelFor } from './semantic.js';

/**
 * Contrast a body text needs against its background.
 * @type {number}
 */
export const TEXT_AA = MIN_TEXT_CONTRAST;

/**
 * Contrast a large text needs against its background.
 * @type {number}
 */
export const TEXT_LARGE_AA = 3;

/**
 * Contrast a line, a stroke or a chart series needs against its background.
 * @type {number}
 */
export const GRAPHIC_AA = 3;

/**
 * Contrast two chart series need between each other to be told apart.
 * @type {number}
 */
export const CATEGORICAL_MIN = 1.25;

/**
 * The threshold a pair has to clear.
 * @param {{large?: boolean, graphic?: boolean}} options What the pair is.
 * @returns {number} Required contrast ratio.
 */
function requiredFor(options) {
  if (options.graphic) return GRAPHIC_AA;
  if (options.large) return TEXT_LARGE_AA;
  return TEXT_AA;
}

/**
 * The word a threshold is about.
 * @param {{large?: boolean, graphic?: boolean}} options What the pair is.
 * @returns {string} Threshold name.
 */
function kindFor(options) {
  if (options.graphic) return '图形';
  if (options.large) return '大字';
  return '正文';
}

/**
 * Check one foreground against one background.
 * @param {string} fg Foreground colour.
 * @param {string} bg Background colour.
 * @param {{large?: boolean, graphic?: boolean}} options What the pair is.
 * @returns {{ratio: number, level: string, pass: boolean}} Verdict.
 */
export function checkPair(fg, bg, options = {}) {
  const ratio = contrastRatio(fg, bg);
  const level = levelFor(ratio, { large: Boolean(options.large || options.graphic) });
  return { ratio, level, pass: ratio >= requiredFor(options) };
}

/**
 * Find the semantic colour that can stand in for a failing foreground.
 * The family of the original colour is tried first, so a green stays green.
 * @param {string} fg Foreground colour that failed.
 * @param {string} bg Background colour it sits on.
 * @returns {{color: string, semantic: string, ratio: number, passes: boolean}|null} The replacement.
 */
function findFix(fg, bg) {
  const families = [];
  for (const [name, spec] of Object.entries(SEMANTIC)) {
    families.push({ name, colors: [spec.base, spec.on] });
  }
  const wanted = String(fg).trim().toUpperCase();
  const same = families.filter((family) => family.colors.some((color) => color.toUpperCase() === wanted));
  const search = same.length ? same : families;
  let best = null;
  for (const family of search) {
    for (const color of family.colors) {
      const ratio = contrastRatio(color, bg);
      if (ratio >= TEXT_AA && (!best || ratio > best.ratio)) {
        best = { color, semantic: family.name, ratio, passes: true };
      }
    }
  }
  if (best) return best;
  for (const family of families) {
    for (const color of family.colors) {
      const ratio = contrastRatio(color, bg);
      if (!best || ratio > best.ratio) {
        best = { color, semantic: family.name, ratio, passes: false };
      }
    }
  }
  return best;
}

/**
 * Suggest a colour that would pass where the original fails.
 * @param {string} fg Foreground colour.
 * @param {string} bg Background colour.
 * @returns {string|null} A semantic colour, null when there is none.
 */
export function suggestFix(fg, bg) {
  const fix = findFix(fg, bg);
  return fix ? fix.color : null;
}

/**
 * Audit a list of foreground and background pairs.
 * @param {{fg: string, bg: string, label?: string, large?: boolean, graphic?: boolean}[]} pairs Pairs to check.
 * @returns {{ok: boolean, checked: number, failures: object[]}} Result.
 */
export function auditPalettePairs(pairs) {
  const list = Array.isArray(pairs) ? pairs : [];
  const failures = [];
  let checked = 0;
  for (const pair of list) {
    if (!pair || !pair.fg || !pair.bg) continue;
    checked += 1;
    const verdict = checkPair(pair.fg, pair.bg, pair);
    if (verdict.pass) continue;
    const required = requiredFor(pair);
    const fix = findFix(pair.fg, pair.bg);
    const label = pair.label || pair.fg + ' on ' + pair.bg;
    let message = label + '：' + pair.fg + ' 压 ' + pair.bg + ' 只有 '
      + verdict.ratio.toFixed(2) + ':1，低于' + kindFor(pair) + ' ' + required + ':1';
    if (fix) {
      message += '；建议换成语义色 ' + fix.semantic + ' ' + fix.color + '（'
        + fix.ratio.toFixed(2) + ':1）';
      if (!fix.passes) message += '，仍不达标，改背景或换色板里的正文色';
    } else {
      message += '；语义色里没有替代色，改背景或换色板里的正文色';
    }
    failures.push({
      fg: pair.fg,
      bg: pair.bg,
      label,
      ratio: verdict.ratio,
      level: verdict.level,
      required,
      fix,
      message,
    });
  }
  return { ok: failures.length === 0, checked, failures };
}

/**
 * Check that the series of a categorical palette can be told apart.
 * @param {string[]} colours Series colours.
 * @param {{min?: number, label?: string}} options Minimum ratio and palette name.
 * @returns {{ok: boolean, checked: number, failures: object[]}} Result.
 */
export function auditCategoricalSeparation(colours, options = {}) {
  const list = Array.isArray(colours) ? colours : [];
  const min = options.min || CATEGORICAL_MIN;
  const label = options.label || '分类色';
  const failures = [];
  let checked = 0;
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      checked += 1;
      const ratio = contrastRatio(list[i], list[j]);
      if (ratio >= min) continue;
      failures.push({
        a: list[i],
        b: list[j],
        ratio,
        required: min,
        message: label + ' 第 ' + (i + 1) + ' 个 ' + list[i] + ' 与第 ' + (j + 1) + ' 个 '
          + list[j] + ' 只有 ' + ratio.toFixed(2) + ':1，低于 ' + min + ':1：相邻系列会分不出来',
      });
    }
  }
  return { ok: failures.length === 0, checked, failures };
}
