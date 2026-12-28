/**
 * @file Design tokens: one source of truth for colour, type, motion and spacing.
 *
 * Everything a film draws comes from here. A film declares which palette and
 * which format it belongs to, then asks for tokens by name; it never writes a
 * hex value, a font size or an easing curve of its own. That is what makes
 * "fixed style" a property of the project instead of a habit of the author,
 * and it is what lets the linters check a film without knowing what it shows.
 *
 * @module code-frame-video/tokens
 */

/**
 * Colour ramps and palettes, keyed by palette name.
 * @type {Record<string, Record<string, Record<string, string>>>}
 */
export const COLOR_TOKENS = {
  paper: {
    ui: {
      void: '#E9E6D9',
      fog: '#E2DECD',
      paper: '#EDEBE0',
      art: '#F8F6EF',
      ink: '#24241C',
      ink2: '#6E6A5D',
      faint: '#9B9687',
      line: '#D6D1C1',
      accent: '#B4492C',
      accent2: '#CF7C5C',
      soft: '#E9CDB9',
      dark: '#26241D',
    },
    scene: {
      ground: '#D8D2C6',
      key: '#FFF2DF',
      fill: '#DFE8F5',
    },
  },
  dawn: {
    ui: {
      void: '#EADFCB',
      fog: '#E6D9C0',
      paper: '#F2E9DA',
      art: '#FBF5EA',
      ink: '#2B2118',
      ink2: '#6E5B47',
      faint: '#A08C74',
      line: '#DED0BB',
      accent: '#B4482F',
      accent2: '#D98E5F',
      soft: '#F0D9BE',
      dark: '#3A2C20',
    },
    scene: {
      hemiSky: '#BFD3E8',
      hemiGround: '#6B5A45',
      bed: '#C9B18C',
      frame: '#8A6642',
      terraceLow: '#C2AE8E',
      terraceMid: '#B4A184',
      terraceRidge: '#A4917A',
      terracePeak: '#94826F',
      terraceEast: '#AE9B82',
      terraceEastPeak: '#9C8A74',
      river: '#7FA3B8',
      road: '#6B6154',
      bridge: '#A8B0B8',
      village: '#E4D9C0',
      roofs: '#9A4B36',
      forest: '#6F7A52',
      outpost: '#8E98A2',
      chips: '#C4B49C',
      terraceSnow: '#EDE4D4',
      frost: '#F6EFE0',
      fallback: '#8A8578',
      tufts: '#5E6B46',
      stakes: '#B4BAC0',
      floor: '#241E16',
      contour: '#B4492F',
      keyLight: '#FFF4DE',
      fillLight: '#DCE6F0',
      rimLight: '#FFF1DA',
      haze: '#FFE2B4',
      snow: '#FFF6E6',
      snowWarm: '#FFE9C4',
      sweepLight: '#FFEBC6',
    },
  },
  studio: {
    ui: {
      void: '#12151A',
      fog: '#1E242C',
      panel: '#1B2027',
      ink: '#E4E9EF',
      dim: '#8B95A1',
      faint: '#5E6874',
      line: '#333C46',
      accent: '#5AB0D6',
      accent2: '#8FD3F0',
      soft: '#2E3A45',
      dark: '#0C0F13',
    },
    scene: {
      hemiSky: '#9FB2C4',
      hemiGround: '#242A31',
      bed: '#6C7480',
      frame: '#4A4038',
      terraceLow: '#69717C',
      terraceMid: '#737B86',
      terraceRidge: '#7E8792',
      terracePeak: '#8A939E',
      terraceEast: '#747D88',
      terraceEastPeak: '#818A95',
      river: '#4E7A8C',
      road: '#4C525A',
      bridge: '#7E8A96',
      village: '#C6CDD4',
      roofs: '#4E5A66',
      forest: '#57654F',
      outpost: '#98A2AD',
      chips: '#79828D',
      terraceSnow: '#B9C4CE',
      frost: '#D2DAE2',
      fallback: '#6E7884',
      tufts: '#495742',
      stakes: '#A8B2BC',
      floor: '#0F1216',
      contour: '#5AB0D6',
      keyLight: '#F2F6FA',
      fillLight: '#B9C7D4',
      rimLight: '#E6EEF5',
      haze: '#CFE0F2',
      snow: '#EAF2FA',
      snowWarm: '#DDE8F2',
      sweepLight: '#EAF3FF',
    },
  },
  night: {
    ui: {
      void: '#05080E',
      panel: '#0B111B',
      ink: '#CEDCEB',
      dim: '#8EA2B8',
      amber: '#FFB35C',
      amber2: '#FF8A2B',
      gold: '#F0C669',
      line: '#2A3646',
      fog: '#070B12',
      goldCrest: '#FFF6D2',
      goldHigh: '#F1C669',
      goldMid: '#B4761F',
      goldShadow: '#8A5412',
      goldWarm: '#E5B757',
      goldLight: '#F8DE9E',
      goldDeep: '#8B5B1C',
    },
    scene: {
      bed: '#403A30',
      frame: '#3A2C20',
      terraceLow: '#2F3843',
      terraceMid: '#3B4653',
      terraceRidge: '#485464',
      terracePeak: '#57657A',
      terraceEast: '#404B59',
      terraceEastPeak: '#4E5A69',
      river: '#123049',
      road: '#2A2F37',
      bridge: '#3E434C',
      village: '#CDC1A4',
      roofs: '#5C3A2E',
      forest: '#23402F',
      outpost: '#8A96A2',
      contour: '#FFC98A',
      keyLight: '#FFD8A6',
      fillLight: '#86A9D6',
      rimLight: '#CFE6FF',
      haze: '#FFD9A8',
      snow: '#CFE2FF',
      snowWarm: '#FFE0B8',
      hemiSky: '#3E5F88',
      hemiGround: '#0A0E16',
      sweepLight: '#FFE0B4',
      routeHot: '#FFF3D6',
      routeWarm: '#FF7A22',
      headSprite: '#FFE0B0',
      floor: '#04060A',
      riverGlow: '#0B2334',
      fallback: '#7A8492',
      chips: '#6E7884',
      terraceSnow: '#C6D2E0',
      frost: '#DDE6F0',
      tufts: '#2B4C3A',
      stakes: '#9AA2A8',
    },
  },
};

/**
 * Type scales. h = 1920x1080 landscape, v = 1080x1920 vertical.
 * @type {Record<string, Record<string, {serif: number[], mono: number[]}>>}
 */
export const TYPE_TOKENS = {
  paper: {
    h: { serif: [30, 40, 54, 66, 168], mono: [11, 12, 13, 16] },
    v: { serif: [46, 214], mono: [13, 14, 15, 16, 22, 24] },
  },
  dawn: {
    v: { serif: [40, 176], mono: [16, 18, 20, 22, 24, 32, 40] },
  },
  studio: {
    v: { serif: [40, 176], mono: [16, 18, 20, 22, 24, 32, 40] },
  },
  night: {
    v: { serif: [40, 176], mono: [16, 18, 20, 22, 24, 32, 40] },
  },
};

/**
 * Spacing and rhythm tokens, in pixels for a 1080-wide frame.
 * @type {Record<string, Record<string, number>>}
 */
export const SPACE_TOKENS = {
  paper: { margin: 72, gutter: 24, rail: 40, bar: 3 },
  dawn: { margin: 56, gutter: 28, rail: 54, bar: 3 },
  studio: { margin: 60, gutter: 30, rail: 60, bar: 2 },
  night: { margin: 56, gutter: 28, rail: 54, bar: 3 },
};

/**
 * Motion tokens: the name of the motion card each beat uses by default.
 * @type {Record<string, Record<string, string>>}
 */
export const GRADE_TOKENS = {
  paper: { saturate: 1.02, contrast: 1.04, brightness: 1.0, shadowTint: 0.06, highlightTint: 0.05, bloomStrength: 0.22, bloomThreshold: 0.78, aberration: 0 },
  dawn: { saturate: 1.06, contrast: 1.03, brightness: 1.02, shadowTint: 0.04, highlightTint: 0.1, bloomStrength: 0.28, bloomThreshold: 0.72, aberration: 0 },
  studio: { saturate: 0.98, contrast: 1.06, brightness: 1.0, shadowTint: 0.04, highlightTint: 0.03, bloomStrength: 0.24, bloomThreshold: 0.76, aberration: 0 },
  night: { saturate: 1.12, contrast: 1.04, brightness: 1.0, shadowTint: 0.10, highlightTint: 0.08, bloomStrength: 0.38, bloomThreshold: 0.66, aberration: 0.1 },
};

/**
 * Motion tokens: the name of the motion card each beat uses by default.
 * @type {Record<string, Record<string, string>>}
 */
export const MOTION_TOKENS = {
  paper: {
    captionIn: 'enter-rise',
    captionOut: 'exit-fade',
    titleIn: 'enter-mask',
    accent: 'emphasis-pulse',
    transition: 'transition-wipe',
  },
  dawn: {
    captionIn: 'enter-rise',
    captionOut: 'exit-fade',
    titleIn: 'enter-mask',
    accent: 'emphasis-pulse',
    transition: 'transition-wipe',
  },
  studio: {
    captionIn: 'enter-slide',
    captionOut: 'exit-drop',
    titleIn: 'enter-mask',
    accent: 'emphasis-glow',
    transition: 'transition-wipe',
  },
  night: {
    captionIn: 'enter-fade',
    captionOut: 'exit-fade',
    titleIn: 'enter-rise',
    accent: 'emphasis-pulse',
    transition: 'transition-fade',
  },
};

/**
 * Resolve one colour token.
 * @param {string} palette Palette name.
 * @param {string} group Group name, ui or scene.
 * @param {string} name Token name.
 * @returns {string} Hex colour.
 */
export function colorToken(palette, group, name) {
  const ramp = COLOR_TOKENS[palette];
  if (!ramp) throw new Error('unknown palette: ' + palette);
  const bucket = ramp[group];
  if (!bucket) throw new Error('unknown colour group: ' + group);
  const value = bucket[name];
  if (!value) throw new Error('unknown colour token: ' + palette + '/' + group + '/' + name);
  return value;
}

/**
 * Resolve the type scale of one palette and format.
 * @param {string} palette Palette name.
 * @param {string} format Format key, h or v.
 * @returns {{serif: number[], mono: number[]}} Type scale.
 */
export function typeScale(palette, format) {
  const byPalette = TYPE_TOKENS[palette];
  if (!byPalette) throw new Error('unknown palette: ' + palette);
  return byPalette[format] || byPalette.h || byPalette.v;
}

/**
 * Resolve one spacing token.
 * @param {string} palette Palette name.
 * @param {string} name Token name.
 * @returns {number} Spacing in pixels.
 */
export function spaceToken(palette, name) {
  const ramp = SPACE_TOKENS[palette];
  if (!ramp) throw new Error('unknown palette: ' + palette);
  const value = ramp[name];
  if (value === undefined) throw new Error('unknown space token: ' + palette + '/' + name);
  return value;
}

/**
 * Resolve one motion token.
 * @param {string} palette Palette name.
 * @param {string} name Token name.
 * @returns {string} Motion card id.
 */
export function motionToken(palette, name) {
  const ramp = MOTION_TOKENS[palette];
  if (!ramp) throw new Error('unknown palette: ' + palette);
  const value = ramp[name];
  if (!value) throw new Error('unknown motion token: ' + palette + '/' + name);
  return value;
}

/**
 * List every token of a palette, for the CLI and the linter.
 * @param {string} palette Palette name.
 * @returns {{group: string, name: string, value: string|number}[]} Flat token list.
 */
/**
 * Resolve the grade of a palette.
 * @param {string} palette Palette name.
 * @returns {object} Grade parameters.
 */
export function gradeToken(palette) {
  const grade = GRADE_TOKENS[palette];
  if (!grade) throw new Error('unknown palette: ' + palette);
  return grade;
}

export function listTokens(palette) {
  const out = [];
  for (const [group, bucket] of Object.entries(COLOR_TOKENS[palette] || {})) {
    for (const [name, value] of Object.entries(bucket)) out.push({ group: 'color:' + group, name, value });
  }
  for (const [format, scale] of Object.entries(TYPE_TOKENS[palette] || {})) {
    for (const role of ['serif', 'mono']) {
      for (const size of scale[role]) out.push({ group: 'type:' + format + ':' + role, name: String(size), value: size });
    }
  }
  for (const [name, value] of Object.entries(SPACE_TOKENS[palette] || {})) out.push({ group: 'space', name, value });
  for (const [name, value] of Object.entries(MOTION_TOKENS[palette] || {})) out.push({ group: 'motion', name, value });
  for (const [name, value] of Object.entries(GRADE_TOKENS[palette] || {})) out.push({ group: 'grade', name, value });
  return out;
}
