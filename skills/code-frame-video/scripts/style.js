/**
 * @file The house style for frame-by-frame code films.
 *
 * The data now lives in tokens.js, which is the single source of truth for
 * colour, type, spacing and motion. This file keeps the names the rest of the
 * toolchain already imports, and adds the token helpers on top.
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

import {
  COLOR_TOKENS, MOTION_TOKENS, SPACE_TOKENS, TYPE_TOKENS,
  colorToken, listTokens, motionToken, spaceToken, typeScale,
} from './tokens.js';

export { colorToken, listTokens, motionToken, spaceToken, typeScale };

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

/** The paper interface palette. @type {Record<string, string>} */
export const COL = COLOR_TOKENS.paper.ui;
/** The night interface palette. @type {Record<string, string>} */
export const COL_NIGHT = COLOR_TOKENS.night.ui;
/** Light colours of the paper scene. @type {Record<string, string>} */
export const SCENE_PAPER = COLOR_TOKENS.paper.scene;
/** Terrain ramp of the night scene. @type {Record<string, string>} */
export const SCENE_NIGHT = COLOR_TOKENS.night.scene;

/**
 * Type scale. Serif for the voice, mono for the machine.
 * @type {{serif: number[], mono: number[]}}
 */
export const TYPE = TYPE_TOKENS.paper.h;

/** Type scales keyed by palette and format. @type {Record<string, Record<string, object>>} */
export const TYPES = TYPE_TOKENS;

/** Palettes keyed by name. @type {Record<string, Record<string, string>>} */
export const PALETTES = Object.fromEntries(
  Object.entries(COLOR_TOKENS).map(([name, groups]) => [name, { ...groups.ui }]),
);

/** Scene colour ramps keyed by palette. @type {Record<string, Record<string, string>>} */
export const SCENE_PALETTES = Object.fromEntries(
  Object.entries(COLOR_TOKENS).map(([name, groups]) => [name, { ...groups.scene }]),
);

/** Spacing tokens keyed by palette. @type {Record<string, Record<string, number>>} */
export const SPACES = SPACE_TOKENS;

/** Motion tokens keyed by palette. @type {Record<string, Record<string, string>>} */
export const MOTIONS = MOTION_TOKENS;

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
