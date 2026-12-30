/**
 * @file Chinese punctuation and subtitle typography.
 *
 * Three rules live here, all of them pure functions so the browser engine and
 * the Node tests can share one source of truth:
 *
 * 1. 中西文之间的四分之一空隙：中文与西文/数字相邻时留 1/4 em；
 * 2. 全角标点挤压：成对出现的全角标点占半个字身；
 * 3. 避头尾：行首不出现收尾标点，行尾不出现起始标点。
 *
 * 本模块不依赖 three，也不碰 DOM，浏览器与 Node 都能直接 import。
 * 索引一律按 UTF-16 码元计，和引擎里逐字时间戳的下标保持一致。
 *
 * @module functionforge/engine/punctuation
 */

/** 行首禁则里出现的收尾标点（句读、收尾括号、收尾引号），全角，可挤压。 */
const CLOSING_PUNCTUATION = '、。，；：？！）〉》」』】〕］｝…—';

/** 行尾禁则里出现的起始标点（起始括号、起始引号），全角，可挤压。 */
const OPENING_PUNCTUATION = '（〈《「『【〔［｛〝';

/** 可以被挤压的全角标点。 */
const SQUEEZABLE_PUNCTUATION = CLOSING_PUNCTUATION + OPENING_PUNCTUATION;

/** 行首禁则：不能出现在行首的标点（起始括号与起始引号可以起行）。 */
const LINE_START_FORBIDDEN = CLOSING_PUNCTUATION + '”’·';

/** 行尾禁则：不能出现在行尾的标点。 */
const LINE_END_FORBIDDEN = OPENING_PUNCTUATION + '“‘';

/**
 * Tell whether a code point belongs to the CJK world.
 * Covers Han, Kana, Hangul, CJK symbols, fullwidth forms and the Han
 * extension blocks. ASCII letters and digits are not CJK.
 * @param {number|string} code Code point, or a one-character string.
 * @returns {boolean} True when the code point is a CJK character.
 */
export function isCJK(code) {
  const point = typeof code === 'string' ? code.codePointAt(0) : code;
  if (typeof point !== 'number' || !Number.isFinite(point)) return false;
  if (point < 0x3000) return false;
  if (point <= 0x303f) return true;
  if (point >= 0x3040 && point <= 0x30ff) return true;
  if (point >= 0x3105 && point <= 0x312f) return true;
  if (point >= 0x3131 && point <= 0x318e) return true;
  if (point >= 0x31a0 && point <= 0x31bf) return true;
  if (point >= 0x3400 && point <= 0x4dbf) return true;
  if (point >= 0x4e00 && point <= 0x9fff) return true;
  if (point >= 0xa000 && point <= 0xa4cf) return true;
  if (point >= 0xac00 && point <= 0xd7a3) return true;
  if (point >= 0xf900 && point <= 0xfaff) return true;
  if (point >= 0xfe10 && point <= 0xfe4f) return true;
  if (point >= 0xff00 && point <= 0xffef) return true;
  if (point >= 0x20000 && point <= 0x3ffff) return true;
  return false;
}

/**
 * Tell whether a code point is an ASCII letter or digit.
 * @param {number} code Code point.
 * @returns {boolean} True for A-Z, a-z and 0-9.
 */
function isAsciiAlnum(code) {
  if (typeof code !== 'number' || !Number.isFinite(code)) return false;
  if (code >= 0x30 && code <= 0x39) return true;
  if (code >= 0x41 && code <= 0x5a) return true;
  if (code >= 0x61 && code <= 0x7a) return true;
  return false;
}

/**
 * Tell whether a code point is Chinese text, not punctuation.
 * Fullwidth letters and digits count as text as well.
 * @param {number} code Code point.
 * @returns {boolean} True for ideographs, kana, hangul and fullwidth letters.
 */
function isCjkText(code) {
  if (!isCJK(code)) return false;
  const ch = String.fromCodePoint(code);
  if (SQUEEZABLE_PUNCTUATION.indexOf(ch) >= 0) return false;
  if (LINE_START_FORBIDDEN.indexOf(ch) >= 0) return false;
  if (LINE_END_FORBIDDEN.indexOf(ch) >= 0) return false;
  return true;
}

/**
 * Tell whether a character is a fullwidth punctuation that can be squeezed.
 * @param {string} ch One character.
 * @returns {boolean} True when the character may take half a character body.
 */
function isSqueezable(ch) {
  if (!ch) return false;
  return SQUEEZABLE_PUNCTUATION.indexOf(ch) >= 0;
}

/**
 * Tell whether a character is a fullwidth closing punctuation.
 * @param {string} ch One character.
 * @returns {boolean} True for 。，、 and friends.
 */
function isClosingPunctuation(ch) {
  if (!ch) return false;
  return CLOSING_PUNCTUATION.indexOf(ch) >= 0;
}

/**
 * Tell whether a character is a fullwidth opening punctuation.
 * @param {string} ch One character.
 * @returns {boolean} True for （《 and friends.
 */
function isOpeningPunctuation(ch) {
  if (!ch) return false;
  return OPENING_PUNCTUATION.indexOf(ch) >= 0;
}

/**
 * Tell whether a character may not open a line.
 * @param {string|number} ch One character, or its code point.
 * @returns {boolean} True when the character is a line-head prohibition.
 */
export function isLineStartForbidden(ch) {
  const value = typeof ch === 'number' ? String.fromCodePoint(ch) : String(ch || '');
  if (!value) return false;
  return LINE_START_FORBIDDEN.indexOf(value) >= 0;
}

/**
 * Tell whether a character may not end a line.
 * @param {string|number} ch One character, or its code point.
 * @returns {boolean} True when the character is a line-tail prohibition.
 */
export function isLineEndForbidden(ch) {
  const value = typeof ch === 'number' ? String.fromCodePoint(ch) : String(ch || '');
  if (!value) return false;
  return LINE_END_FORBIDDEN.indexOf(value) >= 0;
}

/**
 * Tell whether two neighbours need a quarter-em gap between them.
 * Chinese next to a Latin letter or a digit gets a quarter em of air; Chinese
 * next to Chinese gets nothing, and Latin next to Latin follows the English
 * rules and gets nothing either. Punctuation never asks for a gap.
 * @param {string|number} left Left character, or its code point.
 * @param {string|number} right Right character, or its code point.
 * @returns {boolean} True when a quarter em should be added between them.
 */
export function needsSpaceBetween(left, right) {
  const l = typeof left === 'string' ? left.codePointAt(0) : left;
  const r = typeof right === 'string' ? right.codePointAt(0) : right;
  if (typeof l !== 'number' || typeof r !== 'number') return false;
  if (!Number.isFinite(l) || !Number.isFinite(r)) return false;
  if (isAsciiAlnum(l) && isCjkText(r)) return true;
  if (isCjkText(l) && isAsciiAlnum(r)) return true;
  return false;
}

/**
 * Squeeze the fullwidth punctuation that stands next to its twin.
 * A run of adjacent fullwidth punctuation loses half a body on every mark but
 * the last one, and a forbidden mark that has to sit at the head or the tail of
 * a line also loses half a body instead of being pushed away.
 * @param {string} text Text to squeeze.
 * @returns {{text: string, factors: number[]}} The text and one width factor
 *   per character, either 1 (full body) or 0.5 (half body).
 */
export function squeezePunctuation(text) {
  const source = text === undefined || text === null ? '' : String(text);
  const chars = source.split('');
  const factors = chars.map(() => 1);
  let index = 0;
  while (index < chars.length) {
    if (!isSqueezable(chars[index])) {
      index += 1;
      continue;
    }
    let end = index;
    while (end + 1 < chars.length && isSqueezable(chars[end + 1])) end += 1;
    for (let k = index; k < end; k += 1) factors[k] = 0.5;
    index = end + 1;
  }
  if (chars.length) {
    if (isClosingPunctuation(chars[0])) factors[0] = 0.5;
    if (isOpeningPunctuation(chars[chars.length - 1])) factors[chars.length - 1] = 0.5;
  }
  return { text: source, factors };
}

/**
 * Move a break point left until the line obeys the prohibitions.
 * The next line may not start with a forbidden mark, the current line may not
 * end with an opening mark, and a Latin word is never cut in half unless the
 * word is longer than the line itself.
 * @param {string[]} chars Every character of the text.
 * @param {number} start Index of the first character of the current line.
 * @param {number} cut Candidate break position, exclusive.
 * @returns {number} A break position that obeys the rules.
 */
function avoidLineBreaks(chars, start, cut) {
  let position = cut;
  while (position > 1) {
    const next = chars[start + position];
    const last = chars[start + position - 1];
    if (next !== undefined && last !== undefined && isAsciiAlnum(last.charCodeAt(0)) && isAsciiAlnum(next.charCodeAt(0))) {
      let wordStart = position;
      while (wordStart > 0 && isAsciiAlnum(chars[start + wordStart - 1].charCodeAt(0))) wordStart -= 1;
      if (wordStart > 0) {
        position = wordStart;
        continue;
      }
    }
    const headForbidden = next !== undefined && isLineStartForbidden(next);
    const tailForbidden = last !== undefined && isLineEndForbidden(last);
    if (!headForbidden && !tailForbidden) break;
    position -= 1;
  }
  return position;
}

/**
 * Split text into lines of at most maxChars characters.
 * The break points obey the Chinese prohibitions: a line never starts with a
 * closing mark and never ends with an opening mark, and a Latin word stays
 * whole. Joining the lines back together returns the original text.
 * @param {string} text Text to split.
 * @param {number} maxChars Maximum number of characters per line.
 * @returns {string[]} The lines, empty when the text is empty.
 */
export function splitLines(text, maxChars) {
  const source = text === undefined || text === null ? '' : String(text);
  const chars = source.split('');
  const limit = Math.max(1, Math.floor(Number(maxChars)) || 1);
  const lines = [];
  let start = 0;
  while (start < chars.length) {
    if (chars.length - start <= limit) {
      lines.push(chars.slice(start).join(''));
      break;
    }
    const cut = avoidLineBreaks(chars, start, limit);
    lines.push(chars.slice(start, start + cut).join(''));
    start += cut;
  }
  return lines;
}

/**
 * The width of a quarter em in the current font.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @returns {number} A quarter of the font size in pixels.
 */
export function quarterEm(ctx) {
  const font = ctx && ctx.font ? String(ctx.font) : '';
  const match = /(\d+(?:\.\d+)?)px/.exec(font);
  if (match) return Number(match[1]) / 4;
  if (ctx && typeof ctx.measureText === 'function') return ctx.measureText('中').width / 4;
  return 0;
}

/**
 * Measure a text the way the subtitle is drawn: squeezed punctuation and a
 * quarter em of air between Chinese and Latin.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {string} text Text to measure.
 * @returns {number} Width in pixels.
 */
export function measureWithSqueeze(ctx, text) {
  const source = text === undefined || text === null ? '' : String(text);
  const chars = source.split('');
  const { factors } = squeezePunctuation(source);
  const gap = quarterEm(ctx);
  let total = 0;
  for (let i = 0; i < chars.length; i += 1) {
    if (i > 0 && needsSpaceBetween(chars[i - 1], chars[i])) total += gap;
    total += ctx.measureText(chars[i]).width * factors[i];
  }
  return total;
}
