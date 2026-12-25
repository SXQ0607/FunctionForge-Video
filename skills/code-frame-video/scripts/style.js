/**
 * @file The house style for frame-by-frame code films.
 *
 * One file holds every style decision: layout, palettes, type scales and
 * motion timing. A film declares the palette and the format it uses and then
 * never hard-codes a colour or a font size, so changing one line restyles
 * every film and the linter can check every film against the same rules.
 *
 * Two palettes ship today:
 *   - paper: light paper, ink, one brick-red accent. Editorial / explainer.
 *   - night: deep blue-black, cool ink, amber signal. Documentary / sand table.
 *
 * Two type scales per palette, because a 1080x1920 vertical film has room for
 * far fewer pixels per line than a 1920x1080 one.
 *
 * @module code-frame-video/style
 */

/**
 * Layout of a 1920x1080 code film.
 * @type {{W: number, H: number, ART: object, PANEL: object, CODEX: number, CODEW: number, CODE_TOP: number, CODE_LH: number, CODE_MAX: number, CAPY: number}}
 */
export const LAYOUT = {
  W: 1920,
  H: 1080,
  /** Left stage: 62 percent of the frame. */
  ART: { x: 96, y: 164, w: 1104, h: 612 },
  /** Stage frame (hairline). */
  PANEL: { x: 72, y: 104, w: 1150, h: 700 },
  /** Right code panel. */
  CODEX: 1266, CODEW: 582, CODE_TOP: 176, CODE_LH: 20, CODE_MAX: 38,
  /** Baseline of the serif caption cards. */
  CAPY: 880,
};

/**
 * The paper palette. Paper, ink, and one brick-red accent. Nothing else.
 * @type {Record<string, string>}
 */
export const COL = {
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
};

/**
 * The night palette. Deep blue-black room, cool ink, amber signal light.
 * @type {Record<string, string>}
 */
export const COL_NIGHT = {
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
};

/**
 * Terrain ramp for the night sand table: one colour per model part.
 * @type {Record<string, string>}
 */
export const SCENE_NIGHT = {
  bed: '#4C4437',
  frame: '#3A2C20',
  terraceLow: '#39424E',
  terraceMid: '#46525F',
  terraceRidge: '#566274',
  terracePeak: '#6A7A8E',
  terraceEast: '#4B5767',
  terraceEastPeak: '#5D6B7C',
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
};

/**
 * Light colours of the paper scene.
 * @type {Record<string, string>}
 */
export const SCENE_PAPER = {
  ground: '#D8D2C6',
  key: '#FFF2DF',
  fill: '#DFE8F5',
};

/**
 * Type scale. Serif for the voice, mono for the machine.
 * @type {{serif: number[], mono: number[]}}
 */
export const TYPE = {
  /** eyebrow / body / caption / big / hero */
  serif: [30, 40, 54, 66, 168],
  /** panel chrome / code / note / label */
  mono: [11, 12, 13, 16],
};

/**
 * Type scales keyed by palette and format.
 * h = 1920x1080 landscape, v = 1080x1920 vertical.
 * @type {Record<string, Record<string, {serif: number[], mono: number[]}>>}
 */
export const TYPES = {
  paper: {
    h: { serif: [30, 40, 54, 66, 168], mono: [11, 12, 13, 16] },
    v: { serif: [46, 214], mono: [13, 14, 15, 16, 22, 24] },
  },
  night: {
    v: { serif: [40, 176], mono: [16, 18, 20, 22, 24, 32, 40] },
  },
};

/**
 * Palettes keyed by name.
 * @type {Record<string, Record<string, string>>}
 */
export const PALETTES = { paper: COL, night: COL_NIGHT };

/**
 * Scene colour ramps keyed by palette.
 * @type {Record<string, Record<string, string>>}
 */
export const SCENE_PALETTES = { night: SCENE_NIGHT, paper: SCENE_PAPER };

/**
 * Motion timing, in frames at 30 fps.
 * @type {{spring: object, stagger: number, capIn: number, capOut: number}}
 */
export const MOTION = {
  spring: { damping: 13, mass: 0.7, stiffness: 140 },
  /** Frames between two elements entering together. */
  stagger: 6,
  /** Frames a caption takes to arrive. */
  capIn: 9,
  /** Frames a caption takes to leave. */
  capOut: 7,
};

/**
 * Fonts. The serif must be a real variable serif; the mono is a system one.
 * @type {{serif: string, mono: string}}
 */
export const FONT = {
  serif: 'FilmSerif, "Noto Serif SC", "Source Han Serif SC", serif',
  mono: 'Consolas, "Microsoft YaHei", monospace',
};

/**
 * How many distinct colours one file may use.
 * Overlay files keep to a handful; a 3D scene file needs one step per ramp.
 * @type {{overlay: number, scene: number}}
 */
export const COLOR_LIMITS = { overlay: 8, scene: 26 };

/**
 * Hex values the linter tolerates outside the palette.
 * @type {string[]}
 */
export const COL_ALLOWED = ['#FFFFFF', '#000000', '#12110D'];

/**
 * Resolve the type scale of one palette and format.
 * @param {string} palette Palette name.
 * @param {string} format Format key, h or v.
 * @returns {{serif: number[], mono: number[]}} Type scale.
 */
export function typeScale(palette, format) {
  const byPalette = TYPES[palette] || TYPES.paper;
  return byPalette[format] || byPalette.h || byPalette.v;
}
