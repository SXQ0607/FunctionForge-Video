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
      bed: '#D6CFC0',
      frame: '#C8B79C',
      terraceLow: '#E2DCCC',
      terraceMid: '#D8D0BE',
      terraceRidge: '#CDC3AD',
      terracePeak: '#E6DECE',
      terraceEast: '#DAD2C0',
      terraceEastPeak: '#E0D8C6',
      river: '#A9C3D0',
      road: '#C2BCAE',
      bridge: '#B9BFC4',
      village: '#F3EDE0',
      roofs: '#B4492C',
      forest: '#9AA88C',
      outpost: '#C6CBD0',
      chips: '#D2CBC0',
      tufts: '#9AA88C',
      stakes: '#B0B6BB',
      contour: '#B4492C',
      rimLight: '#F7E9D6',
      hemiSky: '#DFE8F5',
      hemiGround: '#C8B79C',
      haze: '#EFE3D2',
      snow: '#FFFFFF',
      snowWarm: '#F4E9D8',
      sweepLight: '#FFF2DF',
      floor: '#DED8CA',
      riverGlow: '#8FAFC0',
      fallback: '#C2BCAE',
      terraceSnow: '#FFFFFF',
      frost: '#F3EDE0',
    },
  },
  dunhuang: {
    ui: {
      void: '#241811',
      fog: '#2A1F19',
      panel: '#3A2A21',
      ink: '#F0F0F4',
      dim: '#C6B49E',
      faint: '#9C836C',
      line: '#9A7D5C',
      accent: '#FF6A45',
      accent2: '#D6A01D',
      soft: '#1685A9',
      dark: '#140D09',
    },
    scene: {
      bed: '#503f30',
      frame: '#3c2e29',
      terraceLow: '#7b5f51',
      terraceMid: '#8e745e',
      terraceRidge: '#a48b6d',
      terracePeak: '#b69f7a',
      terraceEast: '#796051',
      terraceEastPeak: '#947e63',
      river: '#4a6c78',
      road: '#625144',
      bridge: '#8EA69B',
      village: '#D8CBB8',
      roofs: '#ad6452',
      forest: '#627E67',
      outpost: '#c0a778',
      chips: '#D8CBB8',
      tufts: '#6E896B',
      stakes: '#bca775',
      contour: '#c5a46f',
      keyLight: '#F5E7CF',
      fillLight: '#88A6B4',
      rimLight: '#d4a88e',
      hemiSky: '#A7BCC5',
      hemiGround: '#614f41',
      haze: '#b4923f',
      snow: '#F0F0F4',
      snowWarm: '#c6a969',
      sweepLight: '#d1a953',
      floor: '#201915',
      riverGlow: '#22343e',
      fallback: '#7d5e51',
      terraceSnow: '#F0F0F4',
      frost: '#E2D8CD',
    },
  },
  cinema: {
    ui: {
      void: '#06131A',
      fog: '#0A1A24',
      panel: '#0E2029',
      ink: '#EAF2F6',
      dim: '#9FB6C0',
      faint: '#6E8791',
      line: '#1E3946',
      accent: '#FF8C3C',
      accent2: '#FFB765',
      soft: '#2E7E8C',
      dark: '#030B10',
    },
    scene: {
      bed: '#2b3a41',
      frame: '#1c252a',
      terraceLow: '#36474e',
      terraceMid: '#40545c',
      terraceRidge: '#4d636e',
      terracePeak: '#5c7784',
      terraceEast: '#3b4d56',
      terraceEastPeak: '#495f6a',
      river: '#35535d',
      road: '#283238',
      bridge: '#7E929C',
      village: '#D9CFC2',
      roofs: '#99624b',
      forest: '#30443c',
      outpost: '#9AAAB4',
      chips: '#7E929C',
      tufts: '#30443c',
      stakes: '#C6D2D8',
      contour: '#d1946b',
      keyLight: '#FFD3A0',
      fillLight: '#4E8FA8',
      rimLight: '#d8b48c',
      hemiSky: '#2E6E85',
      hemiGround: '#192125',
      haze: '#f8b76c',
      snow: '#EAF2F6',
      snowWarm: '#FFD3A0',
      sweepLight: '#FFC98A',
      floor: '#0a0e10',
      riverGlow: '#20323a',
      fallback: '#6E8791',
      terraceSnow: '#EAF2F6',
      frost: '#C6D2D8',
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
      line: '#8A7A58',
      accent: '#AD432C',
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
      dim: '#9CB0C6',
      amber: '#FFB35C',
      amber2: '#FF8A2B',
      gold: '#F0C669',
      line: '#5E7387',
      fog: '#161F2B',
      goldCrest: '#FFF6D2',
      goldHigh: '#F1C669',
      goldMid: '#C98F3C',
      goldShadow: '#A5661C',
      goldWarm: '#E5B757',
      goldLight: '#F8DE9E',
      goldDeep: '#B87A2E',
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
      floor: '#161D26',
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
    h: { serif: [30, 40, 54, 66, 168], sans: [30, 40, 54], mono: [11, 12, 13, 16] },
    v: { serif: [46, 214], sans: [40, 24], mono: [13, 14, 15, 16, 22, 24] },
  },
  dawn: {
    v: { serif: [40, 176], sans: [32, 72], mono: [16, 18, 20, 22, 24, 32, 40] },
  },
  studio: {
    v: { serif: [40, 176], sans: [32, 72], mono: [16, 18, 20, 22, 24, 32, 40] },
  },
  night: {
    v: { serif: [40, 176], sans: [32, 72], mono: [16, 18, 20, 22, 24, 32, 40] },
  },
  dunhuang: {
    v: { serif: [40, 176], sans: [32, 72], mono: [16, 18, 20, 22, 24, 32, 40] },
  },
  cinema: {
    v: { serif: [40, 176], sans: [32, 72], mono: [16, 18, 20, 22, 24, 32, 40] },
  },
};

/**
 * Type roles: what each kind of text means, not just how big it is.
 * Sizes come from each palette's scale so the linter stays honest.
 * @type {Record<string, Record<string, object>>}
 */
export const TYPE_ROLES = {
  paper: {
    h: {
      hero: { size: 168, weight: 300, family: 'serif', line: 1.05, tracking: 0 },
      title: { size: 54, weight: 400, family: 'serif', line: 1.3, tracking: 0 },
      subtitle: { size: 40, weight: 400, family: 'sans', line: 1.4, tracking: 0 },
      body: { size: 24, weight: 400, family: 'sans', line: 1.6, tracking: 0 },
      caption: { size: 22, weight: 400, family: 'mono', line: 1.45, tracking: 0 },
      label: { size: 15, weight: 400, family: 'mono', line: 1.45, tracking: 0.1 },
      code: { size: 14, weight: 400, family: 'mono', line: 1.45, tracking: 0 },
    },
    v: {
      hero: { size: 214, weight: 600, family: 'serif', line: 1.05, tracking: 0 },
      title: { size: 46, weight: 400, family: 'serif', line: 1.3, tracking: 0 },
      subtitle: { size: 40, weight: 400, family: 'sans', line: 1.4, tracking: 0 },
      body: { size: 24, weight: 400, family: 'sans', line: 1.4, tracking: 0 },
      caption: { size: 22, weight: 400, family: 'mono', line: 1.45, tracking: 0 },
      label: { size: 15, weight: 400, family: 'mono', line: 1.45, tracking: 0.1 },
      code: { size: 14, weight: 400, family: 'mono', line: 1.45, tracking: 0 },
    },
  },
  night: {
    v: {
      hero: { size: 176, weight: 600, family: 'serif', line: 1.05, tracking: 0 },
      title: { size: 40, weight: 400, family: 'serif', line: 1.3, tracking: 0 },
      subtitle: { size: 72, weight: 400, family: 'sans', line: 1.4, tracking: 0 },
      body: { size: 32, weight: 400, family: 'sans', line: 1.6, tracking: 0 },
      caption: { size: 22, weight: 400, family: 'mono', line: 1.45, tracking: 0 },
      label: { size: 18, weight: 400, family: 'mono', line: 1.45, tracking: 0.1 },
      code: { size: 20, weight: 400, family: 'mono', line: 1.45, tracking: 0 },
    },
  },
};

/**
 * Categorical palettes for data: distinct hues for unordered groups.
 * Okabe-Ito is the colour-vision-deficiency safe standard; Set2 is the
 * pastel alternative; Tableau 10 is the professional look but clashes for
 * deuteranopes at nine or ten series.
 * @type {Record<string, string[]>}
 */
export const CATEGORICAL = {
  okabeIto: ['#E69F00', '#56B4E9', '#009E73', '#F0E442', '#0072B2', '#D55E00', '#CC79A7', '#1A1A1A'],
  okabeItoDark: ['#E69F00', '#56B4E9', '#009E73', '#F0E442', '#7FC3E8', '#E8873F', '#CC79A7', '#D9D9D9'],
  set2: ['#66C2A5', '#FC8D62', '#8DA0CB', '#E78AC3', '#A6D854', '#FFD92F', '#E5C494', '#B3B3B3'],
  tableau: ['#4E79A7', '#F28E2B', '#E15759', '#76B7B2', '#59A14F', '#EDC948', '#B07AA1', '#FF9DA7', '#9C755F', '#BAB0AC'],
};

/**
 * Sequential ramps for ordered magnitudes.
 * @type {Record<string, string[]>}
 */
export const SEQUENTIAL = {
  viridis: ['#440154', '#3B528B', '#21908C', '#5DC863', '#FDE725'],
  cividis: ['#002051', '#3F5B75', '#8E8E52', '#CBBE2D', '#FDEA45'],
  blues: ['#EFF3FF', '#BDD7E7', '#6BAED6', '#3182BD', '#08519C'],
};

/**
 * Diverging ramps for values around a meaningful zero.
 * @type {Record<string, string[]>}
 */
export const DIVERGING = {
  rdBu: ['#B2182B', '#F7F7F7', '#2166AC'],
  brBG: ['#8C510A', '#F5F5F5', '#01665E'],
};

/**
 * Typographic rules for Chinese text.
 * Body at least 16 px, line height 1.6 to 1.8, no more than 18 characters a
 * caption line (WB 2027-01-02: unified with manifest.validate and audit_shots
 * LINE_MAX — the old 40 was only ever a prose guideline and disagreed with
 * the 18-char caption rule enforced everywhere else), and a dozen text styles.
 * @type {object}
 */
export const TYPOGRAPHY_RULES = {
  minBodyPx: 16,
  cjkLineHeightMin: 1.6,
  cjkLineHeightMax: 1.8,
  cjkMaxCharsPerLine: 18,
  maxTextStyles: 12,
  numericTabular: true,
  noItalicForCJK: true,
};

/**
 * Layout rules: a twelve column grid, a rhythm unit, and room to breathe.
 * @type {object}
 */
export const LAYOUT_RULES = {
  columns: 12,
  gutter: 24,
  baseline: 8,
  minWhitespaceRatio: 0.4,
  maxDominantRatio: 0.6,
};

/**
 * Safe areas: where a short-video platform's UI will not cover the picture.
 * The 10/15 rule: sides 10 percent, top and bottom 15 percent.
 * @type {Record<string, {top: number, bottom: number, left: number, right: number}>}
 */
export const SAFE_AREAS = {
  v: { top: 0.15, bottom: 0.15, left: 0.1, right: 0.1 },
  h: { top: 0.1, bottom: 0.22, left: 0.08, right: 0.08 },
};

/**
 * Motion duration ladder, in frames at 30 fps.
 * @type {Record<string, number>}
 */
export const DURATIONS = {
  instant: 2, fast: 4, base: 6, slow: 12, slower: 18, slowest: 24,
};

/**
 * Spacing and rhythm tokens, in pixels for a 1080-wide frame.
 * @type {Record<string, Record<string, number>>}
 */
export const SPACE_TOKENS = {
  paper: { margin: 72, gutter: 24, rail: 40, bar: 3 },
  dunhuang: { margin: 56, gutter: 28, rail: 54, bar: 3 },
  cinema: { margin: 60, gutter: 28, rail: 54, bar: 3 },
  dawn: { margin: 56, gutter: 28, rail: 54, bar: 3 },
  studio: { margin: 60, gutter: 30, rail: 60, bar: 2 },
  night: { margin: 56, gutter: 28, rail: 54, bar: 3 },
};

/**
 * Motion tokens: the name of the motion card each beat uses by default.
 * @type {Record<string, Record<string, string>>}
 */
export const GRADE_TOKENS = {
  dunhuang: { saturate: 0.96, contrast: 1.04, brightness: 1.0, shadowTint: 0.06, highlightTint: 0.08, bloomStrength: 0.3, bloomThreshold: 0.7, aberration: 0.05 },
  cinema: { saturate: 1.05, contrast: 1.05, brightness: 1.0, shadowTint: 0.18, highlightTint: 0.14, bloomStrength: 0.3, bloomThreshold: 0.7, aberration: 0.08 },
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
  dunhuang: {
    captionIn: 'enter-rise',
    captionOut: 'exit-fade',
    titleIn: 'enter-mask',
    accent: 'emphasis-pulse',
    transition: 'transition-wipe',
  },
  cinema: {
    captionIn: 'enter-fade',
    captionOut: 'exit-fade',
    titleIn: 'enter-mask',
    accent: 'emphasis-glow',
    transition: 'transition-fade',
  },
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
 * Resolve the type roles of a palette and format.
 * @param {string} palette Palette name.
 * @param {string} format Format key, h or v.
 * @returns {object} Role definitions.
 */
export function typeRoles(palette, format) {
  const roles = TYPE_ROLES[palette] || TYPE_ROLES.night;
  return roles[format] || roles.v;
}

/**
 * Resolve a categorical palette for a background.
 * @param {string} name Palette name.
 * @param {boolean} dark Whether the frame is dark.
 * @returns {string[]} Hex colours.
 */
export function categoricalPalette(name, dark) {
  const key = dark && name === 'okabeIto' ? 'okabeItoDark' : name;
  const palette = CATEGORICAL[key] || CATEGORICAL.okabeIto;
  return palette;
}

/**
 * Resolve the safe area of a format.
 * @param {string} format Format key, h or v.
 * @returns {{top: number, bottom: number, left: number, right: number}} Safe area fractions.
 */
export function safeArea(format) {
  return SAFE_AREAS[format] || SAFE_AREAS.v;
}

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
