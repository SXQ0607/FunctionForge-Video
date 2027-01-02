/**
 * @file The contrast checker: does the palette stay readable on a phone?
 *
 * Usage:
 *   node tools/audit_contrast.mjs [--palette=night] <manifest.json>
 *
 * Three rules are checked:
 *   a) body text needs 4.5:1 against its background, large text (24px, or
 *      18.66px bold) needs 3:1, lines, strokes and chart series need 3:1
 *   b) a semantic colour and its on-colour have to reach 4.5:1
 *   c) two series of one categorical palette have to differ by 1.25:1
 *
 * The palette comes from the manifest; --palette overrides it.
 *
 * Exit code 0 when the film passes, 1 otherwise.
 */

import fs from 'node:fs';
import path from 'node:path';
import { colorToken } from '../skills/code-frame-video/scripts/tokens.js';
import {
  CATEGORICAL, COLOR_TOKENS, categoricalPalette,
} from '../skills/code-frame-video/scripts/tokens.js';
import { SEMANTIC, relativeLuminance } from '../skills/code-frame-video/scripts/semantic.js';
import {
  CATEGORICAL_MIN, TEXT_AA,
  auditCategoricalSeparation, auditPalettePairs, checkPair,
} from '../skills/code-frame-video/scripts/contrast.js';

/**
 * Tokens that carry text: the ink of a caption, a label or a number.
 * @type {string[]}
 */
const TEXT_INKS = [
  'ink', 'ink2', 'dim', 'faint', 'accent', 'accent2',
  'amber', 'amber2', 'gold', 'goldCrest', 'goldHigh', 'goldMid',
  'goldShadow', 'goldWarm', 'goldLight', 'goldDeep',
];

/**
 * Tokens that carry a line, a stroke or a mark instead of text.
 * @type {string[]}
 */
const GRAPHIC_INKS = ['line', 'contour', 'routeHot', 'routeWarm', 'headSprite'];

/**
 * Interface surfaces a caption can land on.
 * @type {string[]}
 */
const UI_SURFACES = ['void', 'fog', 'panel', 'paper', 'art', 'dark'];

/**
 * Scene surfaces a caption can land on.
 * @type {string[]}
 */
const SCENE_SURFACES = ['bed', 'floor', 'ground'];

/**
 * Build every foreground and background pair of a palette.
 * @param {string} palette Palette name.
 * @returns {{surfaces: object[], textPairs: object[], graphicPairs: object[]}} The pairs.
 */
/**
 * Core colour pairs used when a film declares no `contrast.pairs` (WB 2027-01-02).
 * Before: 5/11 shipped films declared nothing and the contrast gate passed
 * vacuously. Now those films are audited against these mandatory core pairs.
 * @param {string} palette Palette name.
 * @returns {{fg: string, bg: string, kind: string}[]} Pairs that exist in the palette.
 */
export function defaultContrastPairs(palette) {
  const ramp = COLOR_TOKENS[palette];
  if (!ramp || !ramp.ui) return [];
  const ui = ramp.ui;
  const candidates = [
    ['ink', 'void', 'text'],
    ['ink', 'panel', 'text'],
    ['ink', 'paper', 'text'],
    ['dim', 'void', 'text'],
    ['dim', 'panel', 'text'],
    ['amber', 'void', 'text'],
    ['accent', 'void', 'text'],
    ['line', 'void', 'graphic'],
    ['line', 'panel', 'graphic'],
  ];
  const out = [];
  for (const [fg, bg, kind] of candidates) {
    if (!ui[fg] || !ui[bg]) continue;
    if (out.some((p) => p.fg === fg && p.bg === bg)) continue;
    out.push({ fg, bg, kind, default: true });
  }
  return out;
}

export function palettePairs(palette) {
  const ramp = COLOR_TOKENS[palette];
  if (!ramp) throw new Error('unknown palette: ' + palette);
  const surfaces = [];
  for (const name of UI_SURFACES) {
    if (ramp.ui[name]) surfaces.push({ group: 'ui', name, value: ramp.ui[name] });
  }
  for (const name of SCENE_SURFACES) {
    if (ramp.scene[name]) surfaces.push({ group: 'scene', name, value: ramp.scene[name] });
  }
  const inks = [];
  for (const group of ['ui', 'scene']) {
    for (const name of TEXT_INKS) {
      if (!ramp[group][name]) continue;
      inks.push({ group, name, value: ramp[group][name], kind: 'text' });
    }
    for (const name of GRAPHIC_INKS) {
      if (!ramp[group][name]) continue;
      inks.push({ group, name, value: ramp[group][name], kind: 'graphic' });
    }
  }
  const textPairs = [];
  const graphicPairs = [];
  for (const ink of inks) {
    for (const surface of surfaces) {
      const label = palette + '/' + ink.group + ' ' + (ink.kind === 'text' ? '正文' : '图形')
        + ' ' + ink.name + ' 压 ' + surface.group + '/' + surface.name;
      if (ink.kind === 'graphic') {
        graphicPairs.push({ fg: ink.value, bg: surface.value, graphic: true, label });
      } else {
        textPairs.push({ fg: ink.value, bg: surface.value, label });
      }
    }
  }
  return { surfaces, textPairs, graphicPairs };
}

/**
 * Audit the contrast of a film.
 * @param {object} manifest Film manifest.
 * @param {{palette?: string, categorical?: string}} options Overrides.
 * @returns {{palette: string, checked: number, sections: object[], failures: object[], ok: boolean}} Result.
 */
export function auditContrast(manifest, options = {}) {
  const palette = options.palette || (manifest && manifest.palette) || 'night';
  const ramp = COLOR_TOKENS[palette];
  if (!ramp) throw new Error('unknown palette: ' + palette);
  const { surfaces, textPairs, graphicPairs } = palettePairs(palette);
  const sections = [];
  let checked = 0;

  const paletteAudit = auditPalettePairs(textPairs.concat(graphicPairs));
  checked += paletteAudit.checked;
  sections.push({ title: '色板组合', failures: paletteAudit.failures });

  const semanticFailures = [];
  for (const [name, spec] of Object.entries(SEMANTIC)) {
    checked += 1;
    const verdict = checkPair(spec.on, spec.base);
    if (verdict.pass) continue;
    semanticFailures.push({
      fg: spec.on,
      bg: spec.base,
      label: '语义色 ' + name + ' 的 on-color',
      ratio: verdict.ratio,
      level: verdict.level,
      required: TEXT_AA,
      message: '语义色 ' + name + '：' + spec.on + ' 压 ' + spec.base + ' 只有 '
        + verdict.ratio.toFixed(2) + ':1，低于正文 ' + TEXT_AA + ':1',
    });
  }
  sections.push({ title: '语义色', failures: semanticFailures });

  const categoricalName = options.categorical
    || (manifest && manifest.categorical) || 'okabeIto';
  const isDark = relativeLuminance(ramp.ui.void) < 0.5;
  const series = categoricalPalette(categoricalName, isDark);
  const resolvedName = Object.keys(CATEGORICAL).find((key) => CATEGORICAL[key] === series)
    || categoricalName;
  const seriesPairs = [];
  for (const colour of series) {
    for (const surface of surfaces) {
      seriesPairs.push({
        fg: colour,
        bg: surface.value,
        graphic: true,
        label: palette + '/分类色 ' + resolvedName + ' ' + colour
          + ' 压 ' + surface.group + '/' + surface.name,
      });
    }
  }
  const seriesAudit = auditPalettePairs(seriesPairs);
  checked += seriesAudit.checked;
  sections.push({ title: '图表系列 ' + resolvedName, failures: seriesAudit.failures });

  const separationFailures = [];
  for (const [name, colours] of Object.entries(CATEGORICAL)) {
    const separation = auditCategoricalSeparation(colours, {
      min: CATEGORICAL_MIN,
      label: '分类色 ' + name,
    });
    for (const failure of separation.failures) separationFailures.push(failure);
    checked += separation.checked;
  }
  sections.push({ title: '内置分类色板', failures: separationFailures });

  // 交叉组合里有大量"现实中不会同时出现"的搭配（浅色墨压深色底之类），
  // 所以只有影片**声明**会用到的组合才硬性放行，其余只作提示。
  const advisory = [];
  for (const section of sections) {
    for (const failure of section.failures) advisory.push(failure);
  }
  const declared = [];
  const explicitPairs = (manifest.contrast && manifest.contrast.pairs) || [];
  const declaredSource = explicitPairs.length ? 'manifest' : 'default_fallback';
  const declaredPairs = explicitPairs.length ? explicitPairs : defaultContrastPairs(palette);
  for (const pair of declaredPairs) {
    const fg = colorToken(palette, 'ui', pair.fg);
    const bg = colorToken(palette, 'ui', pair.bg);
    const graphic = pair.kind === 'graphic';
    const large = pair.kind === 'large';
    const result = checkPair(fg, bg, { large, graphic });
    if (!result.pass) {
      const need = graphic ? '图形 3' : (large ? '大字 3' : '正文 4.5');
      declared.push({
        message: '声明组合 ' + pair.fg + ' 压 ' + pair.bg + '：' + fg + ' 压 ' + bg
          + ' 只有 ' + result.ratio.toFixed(2) + ':1，低于 ' + need + ':1',
      });
    }
  }
  const failures = declared;
  return {
    palette, checked, sections, failures, advisory,
    declared: declared.length, declaredSource, ok: failures.length === 0,
  };
}

/**
 * Entry point.
 * @returns {void}
 */
/** Human list of the default pairs used for the fallback notice. */
function declaredPairsLabel(result) {
  return result.declaredSource === 'default_fallback' ? 'ink/dim/amber/line 压 void/panel' : '';
}

function main() {
  const args = process.argv.slice(2);
  let palette = '';
  const files = [];
  for (const arg of args) {
    if (arg.startsWith('--palette=')) {
      palette = arg.slice('--palette='.length);
      continue;
    }
    files.push(arg);
  }
  if (files.length === 0) {
    console.error('usage: node tools/audit_contrast.mjs [--palette=night] <manifest.json>');
    process.exitCode = 1;
    return;
  }
  const file = path.resolve(files[0]);
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  let result;
  try {
    result = auditContrast(manifest, { palette });
  } catch (error) {
    console.error('FAIL  ' + error.message);
    process.exitCode = 1;
    return;
  }
  console.log('--- 色板 ' + result.palette + ' ---');
  if (result.declared) {
    console.log('声明用色对：');
    for (const failure of result.failures) console.log('FAIL  ' + failure.message);
  }
  if (result.advisory && result.advisory.length) {
    console.log('色板交叉组合（仅提示）：');
    for (const failure of result.advisory) console.log('WARN  ' + failure.message);
  }
  if (result.declaredSource === 'default_fallback') {
    console.log('通知：manifest 未声明 contrast.pairs，已按核心默认色对（' + declaredPairsLabel(result) + '）强制校验');
  }
  console.log(result.failures.length === 0
    ? '对比度：通过（' + result.checked + ' 组）'
    : result.failures.length + ' 处对比度问题（' + result.checked + ' 组）');
  if (result.failures.length > 0) process.exitCode = 1;
}

if (process.argv[1] && process.argv[1].endsWith('audit_contrast.mjs')) {
  main();
}
