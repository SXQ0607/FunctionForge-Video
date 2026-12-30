/**
 * @file Tests for the Chinese punctuation and subtitle typography rules.
 *
 * These are pure functions, so they run without a browser and without a
 * renderer: characters in, layout out.
 *
 * Usage:
 *   node tools/test_punctuation.mjs
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const load = (relative) => import(pathToFileURL(path.join(root, relative)).href);
const {
  isCJK,
  isLineEndForbidden,
  isLineStartForbidden,
  measureWithSqueeze,
  needsSpaceBetween,
  quarterEm,
  splitLines,
  squeezePunctuation,
} = await load('engine/modules/punctuation.js');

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

/**
 * A canvas-like context that measures every character as one em.
 * @param {number} em Width of one em in pixels.
 * @returns {{font: string, measureText: (text: string) => {width: number}}} Fake context.
 */
function fakeContext(em) {
  return {
    font: '400 ' + em + 'px "Microsoft YaHei", sans-serif',
    measureText: (text) => ({ width: text.length * em }),
  };
}

/**
 * The per-character accumulation the subtitle renderer does.
 * @param {{font: string, measureText: (text: string) => {width: number}}} ctx Fake context.
 * @param {string} line One line of text.
 * @returns {number} Width in pixels.
 */
function accumulate(ctx, line) {
  const chars = line.split('');
  const { factors } = squeezePunctuation(line);
  const gap = quarterEm(ctx);
  let x = 0;
  for (let i = 0; i < chars.length; i += 1) {
    if (i > 0 && needsSpaceBetween(chars[i - 1], chars[i])) x += gap;
    x += ctx.measureText(chars[i]).width * factors[i];
  }
  return x;
}

/* ---------- 中西文之间的空隙 ---------- */

test('a Chinese character next to a Latin letter asks for a gap', () => {
  assert.equal(needsSpaceBetween('中', 'A'), true);
  assert.equal(needsSpaceBetween('中', 'a'), true);
});

test('a Latin letter next to a Chinese character asks for a gap', () => {
  assert.equal(needsSpaceBetween('A', '中'), true);
  assert.equal(needsSpaceBetween('z', '文'), true);
});

test('two Chinese characters ask for no gap', () => {
  assert.equal(needsSpaceBetween('中', '文'), false);
  assert.equal(needsSpaceBetween('每', '一'), false);
});

test('two Latin letters ask for no gap', () => {
  assert.equal(needsSpaceBetween('A', 'B'), false);
  assert.equal(needsSpaceBetween('a', 'b'), false);
});

test('a Chinese character next to a digit asks for a gap', () => {
  assert.equal(needsSpaceBetween('中', '7'), true);
  assert.equal(needsSpaceBetween('7', '中'), true);
});

test('punctuation and empty neighbours ask for no gap', () => {
  assert.equal(needsSpaceBetween('中', '，'), false);
  assert.equal(needsSpaceBetween('，', 'A'), false);
  assert.equal(needsSpaceBetween('', '中'), false);
  assert.equal(needsSpaceBetween('中', ''), false);
});

/* ---------- 标点挤压 ---------- */

test('a pair of fullwidth punctuation is squeezed to half a body', () => {
  const squeezed = squeezePunctuation('。！');
  assert.equal(squeezed.text, '。！');
  assert.equal(squeezed.factors.length, 2);
  assert.equal(squeezed.factors[0], 0.5);
  assert.equal(squeezed.factors[1], 1);
  assert.equal(squeezed.factors[0] + squeezed.factors[1], 1.5);
});

test('a lone punctuation keeps its full body', () => {
  const squeezed = squeezePunctuation('测试。');
  assert.deepEqual(squeezed.factors, [1, 1, 1]);
});

test('a closing mark at the head of a line is squeezed', () => {
  const squeezed = squeezePunctuation('。测试');
  assert.equal(squeezed.factors[0], 0.5);
  assert.equal(squeezed.factors[1], 1);
});

test('an opening mark at the tail of a line is squeezed', () => {
  const squeezed = squeezePunctuation('测试《');
  assert.equal(squeezed.factors[2], 0.5);
  assert.equal(squeezed.factors[0], 1);
});

/* ---------- 避头尾 ---------- */

test('a line never starts with a forbidden punctuation', () => {
  const lines = splitLines('甲乙丙丁戊己庚辛壬癸子丑。', 12);
  assert.equal(lines.length, 2);
  assert.equal(lines[0], '甲乙丙丁戊己庚辛壬癸子');
  assert.equal(lines[1], '丑。');
  for (const line of lines) assert.equal(isLineStartForbidden(line[0]), false);
});

test('a line never ends with an opening punctuation', () => {
  const lines = splitLines('甲乙丙丁戊己庚辛壬癸子《丑', 12);
  assert.equal(lines[0], '甲乙丙丁戊己庚辛壬癸子');
  assert.equal(lines[1], '《丑');
  for (const line of lines) assert.equal(isLineEndForbidden(line[line.length - 1]), false);
});

test('no line is longer than the limit', () => {
  const texts = [
    '地形，是参数算出来的',
    '函数锻造，画面是代码算出来的',
    '同一套引擎，换一份 manifest',
    '雨，是一帧一帧算出来的',
  ];
  for (const text of texts) {
    for (const limit of [4, 8, 12, 20]) {
      for (const line of splitLines(text, limit)) assert.ok(line.length <= limit, line + ' > ' + limit);
    }
  }
});

test('pure Chinese text is cut by character count', () => {
  assert.deepEqual(splitLines('一二三四五六七', 3), ['一二三', '四五六', '七']);
  assert.deepEqual(splitLines('一二三四五六', 3), ['一二三', '四五六']);
  assert.deepEqual(splitLines('', 3), []);
});

test('a Latin word is not split across two lines', () => {
  const lines = splitLines('同一套引擎，换一份 manifest', 16);
  assert.equal(lines[0], '同一套引擎，换一份 ');
  assert.equal(lines[1], 'manifest');
  const short = splitLines('abcdefgh', 3);
  assert.deepEqual(short, ['abc', 'def', 'gh']);
});

test('the lines join back into the original text', () => {
  const text = '函数锻造，画面是代码算出来的';
  assert.equal(splitLines(text, 12).join(''), text);
  const mixed = '同一套引擎，换一份 manifest';
  assert.equal(splitLines(mixed, 5).join(''), mixed);
});

/* ---------- 字符判断 ---------- */

test('isCJK tells Han, fullwidth punctuation and ASCII apart', () => {
  assert.equal(isCJK('中'), true);
  assert.equal(isCJK('，'), true);
  assert.equal(isCJK('。'), true);
  assert.equal(isCJK('Ａ'), true);
  assert.equal(isCJK('中'.codePointAt(0)), true);
  assert.equal(isCJK('A'), false);
  assert.equal(isCJK('7'), false);
  assert.equal(isCJK(' '), false);
});

/* ---------- 版式计算 ---------- */

test('measureWithSqueeze counts the squeeze and the gap', () => {
  const ctx = fakeContext(72);
  assert.equal(quarterEm(ctx), 18);
  assert.equal(measureWithSqueeze(ctx, '中文'), 144);
  assert.equal(measureWithSqueeze(ctx, '中文A'), 144 + 18 + 72);
  assert.equal(measureWithSqueeze(ctx, '。！'), 108);
});

test('the per-character accumulation agrees with measureWithSqueeze', () => {
  const ctx = fakeContext(72);
  const lines = ['地形，是参数算出来的', '同一套引擎，换一份 manifest', '函数锻造，画面是代码算出来的'];
  for (const line of lines) {
    assert.equal(accumulate(ctx, line), measureWithSqueeze(ctx, line));
  }
});

/* ---------- 现有字幕文案 ---------- */

test('the shipped subtitle cues survive the line break rules', () => {
  const cues = [
    '地形，是参数算出来的',
    '每一帧，都是算出来的',
    '不是剪出来的，是跑出来的',
    '函数锻造，画面是代码算出来的',
    '同一套引擎，换一份 manifest',
    '雨，是一帧一帧算出来的',
  ];
  for (const text of cues) {
    const lines = splitLines(text, 12);
    assert.ok(lines.length >= 1);
    assert.equal(lines.join(''), text);
    for (const line of lines) {
      assert.ok(line.length <= 12);
      assert.equal(isLineStartForbidden(line[0]), false);
      assert.equal(isLineEndForbidden(line[line.length - 1]), false);
    }
  }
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
