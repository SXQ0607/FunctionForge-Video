/**
 * @file Semantic colour tokens and the WCAG maths behind them.
 *
 * A palette says what a colour looks like; a semantic token says what it
 * means. "good" is not a hue, it is a promise: whatever it lands on, the ink
 * printed over it stays readable. So every semantic carries its own
 * on-colour, and contrast.js can prove that promise instead of assuming it.
 *
 * The numbers here are the WCAG 2.1 relative luminance and contrast ratio, so
 * a film audited by this file agrees with the accessibility panel of a
 * browser.
 *
 * @module code-frame-video/semantic
 */

/**
 * Semantic colour tokens: a fill and the ink meant to sit on it.
 * @type {Record<string, {base: string, on: string, label: string}>}
 */
export const SEMANTIC = {
  good: { base: '#2A6146', on: '#F2F7F3', label: '通过' },
  neutral: { base: '#4A5561', on: '#F4F6F8', label: '中性' },
  bad: { base: '#9B2C26', on: '#FCF3F2', label: '失败' },
  warning: { base: '#8A5709', on: '#FCF7EA', label: '警告' },
  info: { base: '#1F5675', on: '#EFF5FA', label: '提示' },
};

/**
 * The contrast a body text needs against its background.
 * @type {number}
 */
export const MIN_TEXT_CONTRAST = 4.5;

/**
 * The contrast a large text needs against its background.
 * @type {number}
 */
export const MIN_LARGE_CONTRAST = 3;

/**
 * Parse a hex colour into 0..255 channels.
 * @param {string} hex Hex colour, with or without the hash.
 * @returns {{r: number, g: number, b: number}} Channels.
 */
function parseHex(hex) {
  const raw = String(hex).trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(raw)) {
    const r = parseInt(raw[0] + raw[0], 16);
    const g = parseInt(raw[1] + raw[1], 16);
    const b = parseInt(raw[2] + raw[2], 16);
    return { r, g, b };
  }
  if (/^[0-9a-fA-F]{6}$/.test(raw)) {
    const value = parseInt(raw, 16);
    const r = (value >> 16) & 255;
    const g = (value >> 8) & 255;
    const b = value & 255;
    return { r, g, b };
  }
  throw new Error('not a hex colour: ' + hex);
}

/**
 * Linearise one sRGB channel.
 * @param {number} value Channel value, 0..255.
 * @returns {number} Linear value, 0..1.
 */
function linearise(value) {
  const channel = value / 255;
  if (channel <= 0.03928) return channel / 12.92;
  return Math.pow((channel + 0.055) / 1.055, 2.4);
}

/**
 * WCAG relative luminance of a colour.
 * @param {string} hex Hex colour.
 * @returns {number} Luminance, 0 for black and 1 for white.
 */
export function relativeLuminance(hex) {
  const { r, g, b } = parseHex(hex);
  return 0.2126 * linearise(r) + 0.7152 * linearise(g) + 0.0722 * linearise(b);
}

/**
 * WCAG contrast ratio between two colours.
 * @param {string} a First colour.
 * @param {string} b Second colour.
 * @returns {number} Ratio, from 1 to 21.
 */
export function contrastRatio(a, b) {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Name the WCAG level a ratio reaches.
 * @param {number} ratio Contrast ratio.
 * @param {{large?: boolean}} options Large text flag.
 * @returns {'AA'|'AA-large'|'AAA'|'fail'} Level name.
 */
export function levelFor(ratio, options = {}) {
  const large = Boolean(options.large);
  if (ratio >= 7) return 'AAA';
  if (ratio >= MIN_TEXT_CONTRAST) return large ? 'AAA' : 'AA';
  if (ratio >= MIN_LARGE_CONTRAST) return large ? 'AA' : 'AA-large';
  return 'fail';
}

/**
 * Pick the most readable ink out of a list of candidates.
 * @param {string} background Background colour.
 * @param {string[]} candidates Foreground colours to choose from.
 * @returns {string|null} Chosen colour, null when there is no candidate.
 */
export function pickReadableInk(background, candidates) {
  const list = Array.isArray(candidates) ? candidates : [];
  let best = null;
  let bestRatio = 0;
  let passing = null;
  let passingRatio = 0;
  for (const candidate of list) {
    const ratio = contrastRatio(candidate, background);
    if (ratio > bestRatio) {
      bestRatio = ratio;
      best = candidate;
    }
    if (ratio >= MIN_TEXT_CONTRAST && ratio > passingRatio) {
      passingRatio = ratio;
      passing = candidate;
    }
  }
  return passing || best;
}
