/**
 * @file Style linter for frame-by-frame code films.
 *
 * Checks a film source against the house style in style.js: the type scale of
 * the palette and format it declares, the palette itself, and the frame-purity
 * rules that make a re-render reproducible.
 *
 * A film declares its palette with a marker comment:
 *   // style-palette: night
 *   // style-format: v
 *
 * Usage: node scripts/audit_style.mjs [--palette=night] <file.html|file.js> [...]
 * Exit code 0 when the film conforms, 1 otherwise.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLOR_LIMITS, COL_ALLOWED, PALETTES, SCENE_PALETTES, typeScale } from './style.js';

const errors = [];
const notes = [];

/**
 * Report a blocking style problem.
 * @param {string} file File the problem is in.
 * @param {number} line Line number, 1 based.
 * @param {string} message What is wrong.
 * @returns {void}
 */
function fail(file, line, message) {
  errors.push(file + ':' + line + '  ' + message);
}

/**
 * Report a non-blocking observation.
 * @param {string} file File the problem is in.
 * @param {number} line Line number, 1 based.
 * @param {string} message What was noticed.
 * @returns {void}
 */
function note(file, line, message) {
  notes.push(file + ':' + line + '  ' + message);
}

/**
 * Read the declared palette and format of a file.
 * @param {string} text File content.
 * @param {string} fallback Palette to use when the file declares none.
 * @returns {{palette: string, format: string}} Declared style.
 */
function resolveStyle(text, fallback, fallbackFormat, explicitPalette) {
  const paletteMatch = /style-palette:\s*([a-z0-9_-]+)/i.exec(text);
  const formatMatch = /style-format:\s*([a-z0-9_-]+)/i.exec(text);
  // An explicit --palette from the caller (film manifest) wins over a shared
  // module's legacy marker; otherwise a 1080x1920 mention is not misread as 'v'.
  const palette = explicitPalette ? fallback : (paletteMatch ? paletteMatch[1] : fallback);
  const format = formatMatch ? formatMatch[1] : (fallbackFormat || 'h');
  return { palette, format };
}

/**
 * Audit one source file.
 * @param {string} file Absolute path of the file.
 * @param {string} fallbackPalette Palette used when the file declares none.
 * @param {string} fallbackFormat Format used when the file declares none.
 * @param {boolean} explicitPalette Whether --palette was passed explicitly.
 * @returns {{sizes: number[], colors: string[], palette: string}} What the file uses.
 */
function audit(file, fallbackPalette, fallbackFormat, explicitPalette) {
  const text = fs.readFileSync(file, 'utf8');
  const lineAt = (index) => text.slice(0, index).split('\n').length;
  const { palette, format } = resolveStyle(text, fallbackPalette, fallbackFormat, explicitPalette);
  if (!PALETTES[palette]) {
    fail(file, 1, 'unknown palette "' + palette + '" (known: ' + Object.keys(PALETTES).join(', ') + ')');
  }
  const scale = typeScale(PALETTES[palette] ? palette : fallbackPalette, format);
  const allowedSizes = new Set([...scale.serif, ...(scale.sans || []), ...scale.mono]);
  const paletteColors = Object.values(PALETTES[palette] || {});
  const sceneColors = Object.values(SCENE_PALETTES[palette] || {});
  const allowedColors = new Set(
    [...paletteColors, ...sceneColors, ...COL_ALLOWED].map((value) => value.toUpperCase()),
  );
  const isSceneFile = /MeshStandardMaterial|MATERIALS|DirectionalLight|HemisphereLight|SpotLight|THREE\./.test(text);
  const colorLimit = isSceneFile ? COLOR_LIMITS.scene : COLOR_LIMITS.overlay;
  const sizes = new Set();
  const colors = new Set();

  let match;
  // Type sizes only count on lines that talk about a font; blur(3px) is not one.
  const lines = text.split('\n');
  lines.forEach((line, index) => {
    if (!/font/i.test(line)) return;
    const sizeRe = /(\d+(?:\.\d+)?)px/g;
    let hit;
    while ((hit = sizeRe.exec(line)) !== null) {
      const size = Number(hit[1]);
      sizes.add(size);
      if (!allowedSizes.has(size)) {
        fail(file, index + 1, '字号 ' + size + 'px 不在字号阶内（'
          + palette + '/' + format + '：衬线 ' + scale.serif.join('/')
          + '，黑体 ' + (scale.sans || []).join('/')
          + '，等宽 ' + scale.mono.join('/') + '）');
      }
    }
  });

  const colorRe = /#[0-9a-fA-F]{6}/g;
  while ((match = colorRe.exec(text)) !== null) {
    const color = match[0].toUpperCase();
    colors.add(color);
    if (!allowedColors.has(color)) {
      fail(file, lineAt(match.index), '色值 ' + color + ' 不在 ' + palette + ' 色板内');
    }
  }

  const hexRe = /\b0x([0-9a-fA-F]{6})\b/g;
  while ((match = hexRe.exec(text)) !== null) {
    const color = ('#' + match[1]).toUpperCase();
    colors.add(color);
    if (!allowedColors.has(color)) {
      fail(file, lineAt(match.index), '色值 ' + color + ' 不在 ' + palette + ' 色板内');
    }
  }

  const purity = [
    { re: /Math\.random\(/g, label: 'Math.random 没有种子，重渲会变', level: 'fail' },
    { re: /Date\.now\(/g, label: 'Date.now 读墙钟，重渲会变', level: 'fail' },
    { re: /setTimeout\(/g, label: 'setTimeout 驱动画，逐帧渲染不可控', level: 'fail' },
    { re: /setInterval\(/g, label: 'setInterval 驱动画，逐帧渲染不可控', level: 'fail' },
    { re: /transition\s*:/g, label: 'CSS transition 不可复现', level: 'fail' },
    { re: /@keyframes/g, label: 'CSS keyframes 不可复现', level: 'fail' },
    { re: /performance\.now\(/g, label: 'performance.now 读墙钟，确认它不在绘制路径上', level: 'note' }
  ];
  for (const rule of purity) {
    rule.re.lastIndex = 0;
    while ((match = rule.re.exec(text)) !== null) {
      if (rule.level === 'fail') fail(file, lineAt(match.index), rule.label);
      else note(file, lineAt(match.index), rule.label);
    }
  }

  if (sizes.size > allowedSizes.size) {
    fail(file, 1, '字号用了 ' + sizes.size + ' 种，风格散了');
  }
  if (colors.size > colorLimit) {
    fail(file, 1, '色值用了 ' + colors.size + ' 种，超过 ' + colorLimit + ' 种就不是一套风格');
  }

  return { sizes: [...sizes].sort((a, b) => a - b), colors: [...colors].sort(), palette };
}

/**
 * Entry point.
 * @returns {void}
 */
function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const args = process.argv.slice(2);
  let fallbackPalette = 'paper';
  let fallbackFormat = '';
  let explicitPalette = false;
  const files = [];
  for (const arg of args) {
    if (arg.startsWith('--palette=')) {
      fallbackPalette = arg.slice('--palette='.length);
      explicitPalette = true;
      continue;
    }
    if (arg.startsWith('--format=')) {
      fallbackFormat = arg.slice('--format='.length);
      continue;
    }
    files.push(arg);
  }
  if (files.length === 0) {
    console.error('usage: node scripts/audit_style.mjs [--palette=night] <file.html|file.js> [...]');
    process.exitCode = 1;
    return;
  }
  for (const file of files) {
    const absolute = path.resolve(file);
    if (!fs.existsSync(absolute)) {
      console.error('missing file: ' + file);
      continue;
    }
    const result = audit(absolute, fallbackPalette, fallbackFormat, explicitPalette);
    console.log('--- ' + path.basename(absolute) + ' [' + result.palette + '] ---');
    console.log('  字号: ' + result.sizes.join(', ') + '   色值: ' + result.colors.length + ' 种');
  }
  notes.forEach((entry) => console.log('note  ' + entry));
  errors.forEach((entry) => console.log('FAIL  ' + entry));
  console.log(errors.length === 0
    ? '风格合规：通过（' + notes.length + ' 条提示）'
    : errors.length + ' 条风格问题');
  if (errors.length > 0) process.exitCode = 1;
}

if (process.argv[1] && process.argv[1].endsWith('audit_style.mjs')) {
  main();
}
