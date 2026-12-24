  /**
   * @file Style linter for frame-by-frame code films.
   *
   * Checks a film source against the house style in style.js: the type scale,
   * the palette, and the frame-purity rules that make a re-render reproducible.
   *
   * Usage: node scripts/audit_style.mjs <file.html|file.js> [...]
   * Exit code 0 when the film conforms, 1 otherwise.
   */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COL, COL_ALLOWED, MOTION, TYPE } from './style.js';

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
 * Audit one source file.
 * @param {string} file Absolute path of the file.
 * @returns {{sizes: number[], colors: string[]}} What the file uses.
 */
function audit(file) {
  const text = fs.readFileSync(file, 'utf8');
  const name = path.basename(file);
  const lineAt = (index) => text.slice(0, index).split('\n').length;
  const allowedSizes = new Set([...TYPE.serif, ...TYPE.mono]);
  const allowedColors = new Set([...Object.values(COL), ...COL_ALLOWED].map((v) => v.toUpperCase()));
  const sizes = new Set();
  const colors = new Set();

  let match;
  const sizeRe = /(\d+(?:\.\d+)?)px/g;
  while ((match = sizeRe.exec(text)) !== null) {
    const size = Number(match[1]);
    sizes.add(size);
    if (!allowedSizes.has(size)) {
      fail(file, lineAt(match.index), '字号 ' + size + 'px 不在字号阶内（衬线 ' + TYPE.serif.join('/')
        + '，等宽 ' + TYPE.mono.join('/') + '）');
    }
  }

  const colorRe = /#[0-9a-fA-F]{6}/g;
  while ((match = colorRe.exec(text)) !== null) {
    const color = match[0].toUpperCase();
    colors.add(color);
    if (!allowedColors.has(color)) {
      fail(file, lineAt(match.index), '色值 ' + color + ' 不在色板内（纸/墨/砖红那一套）');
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

  if (sizes.size > TYPE.serif.length + TYPE.mono.length) {
    fail(file, 1, '字号用了 ' + sizes.size + ' 种，风格散了');
  }
  if (colors.size > 8) {
    fail(file, 1, '色值用了 ' + colors.size + ' 种，超过 8 种就不是一套风格');
  }

  return { sizes: [...sizes].sort((a, b) => a - b), colors: [...colors].sort() };
}

/**
 * Entry point.
 * @returns {void}
 */
function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error('usage: node scripts/audit_style.mjs <file.html|file.js> [...]');
    process.exitCode = 1;
    return;
  }
  for (const file of files) {
    const absolute = path.resolve(file);
    if (!fs.existsSync(absolute)) {
      console.error('missing file: ' + file);
      continue;
    }
    const result = audit(absolute);
    console.log('--- ' + path.basename(absolute) + ' ---');
    console.log('  字号: ' + result.sizes.join(', ') + '   色值: ' + result.colors.length + ' 种');
  }
  notes.forEach((entry) => console.log('note  ' + entry));
  errors.forEach((entry) => console.log('FAIL  ' + entry));
  console.log(errors.length === 0
    ? '风格合规：通过（' + notes.length + ' 条提示）'
    : errors.length + ' 条风格问题');
  if (errors.length > 0) process.exitCode = 1;
}

main();
