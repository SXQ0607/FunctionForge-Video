  /**
   * @file The house style for frame-by-frame code films.
   *
   * One file holds every style decision: layout, palette, type scale and
   * motion timing. A film imports this and never hard-codes a colour or a
   * font size, so changing one line restyles every film.
   *
   * Extracted from the strongest film made so far (《主义》· 代码影像):
   * its frame discipline was already right (seeded randomness, no CSS
   * animation, no wall-clock reads), its type scale was not (13 sizes, 19
   * hex values). This file is the fixed version.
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
   * The palette. Paper, ink, and one brick-red accent. Nothing else.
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
   * Hex values the linter tolerates outside the palette.
   * @type {string[]}
   */
export const COL_ALLOWED = ['#FFFFFF', '#000000', '#12110D'];
