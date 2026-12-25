/**
 * @file Generated from sandbox-v5. Do not edit by hand.
 *
 * Source of truth: the film manifest. Regenerate with
 *   node tools/manifest.mjs timeline <manifest.json> timeline.js
 *
 * @module sandbox-v5/timeline
 */

/** Frames per second of the delivered film. */
export const FPS = 30;
/** Total length in seconds. */
export const DURATION = 18;
/** Palette this film belongs to. */
export const PALETTE = 'night';
/** Format this film belongs to. */
export const FORMAT = 'v';

/**
 * Clamp a number into the 0..1 range.
 * @param {number} x Value to clamp.
 * @returns {number} Clamped value.
 */
export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * Normalised progress of a time window.
 * @param {number} t Current time in seconds.
 * @param {number} a Window start.
 * @param {number} b Window end.
 * @returns {number} Progress in 0..1.
 */
export const range = (t, a, b) => clamp01((t - a) / (b - a));

/**
 * Smoothstep easing across a time window.
 * @param {number} t Current time in seconds.
 * @param {number} a Window start.
 * @param {number} b Window end.
 * @returns {number} Eased value in 0..1.
 */
export const smooth = (t, a, b) => {
  const k = range(t, a, b);
  return k * k * (3 - 2 * k);
};

/**
 * Cubic ease-out.
 * @param {number} k Raw progress.
 * @returns {number} Eased value.
 */
export const easeOutCubic = (k) => 1 - Math.pow(1 - clamp01(k), 3);

/**
 * Cubic ease-in-out.
 * @param {number} k Raw progress.
 * @returns {number} Eased value.
 */
export const easeInOutCubic = (k) => {
  const x = clamp01(k);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

/**
 * Linear interpolation.
 * @param {number} a Start value.
 * @param {number} b End value.
 * @param {number} k Mix factor.
 * @returns {number} Interpolated value.
 */
export const lerp = (a, b, k) => a + (b - a) * k;

/**
 * Damped spring, for the cases where a card is not enough.
 * @param {number} frame Frame index.
 * @param {number} delay Frames to wait first.
 * @param {number} fps Frames per second.
 * @param {number} stiffness Spring constant.
 * @param {number} damping Damping constant.
 * @param {number} mass Mass of the spring.
 * @returns {number} Spring position, 1 when settled.
 */
export function spring(frame, delay, fps, stiffness = 150, damping = 14, mass = 0.75) {
  const t = (frame - delay) / fps;
  if (t <= 0) return 0;
  let x = 0;
  let v = 0;
  const steps = Math.round(t * 60);
  for (let i = 0; i < steps; i += 1) {
    const a = (-stiffness * (x - 1) - damping * v) / mass;
    v += a / 60;
    x += v / 60;
  }
  return x;
}

/** Camera keyframes: position, look-at target and field of view. */
export const CAMERA_KEYS = [
  { t: 0, pos: [1, 13.5, 18], look: [0, -0.6, 0.4], fov: 40 },
  { t: 3.4, pos: [-3.6, 10.5, 14.2], look: [-0.8, 0.2, 0.8], fov: 40 },
  { t: 6.6, pos: [4.2, 8, 11.6], look: [1.6, 0.2, 1.6], fov: 42 },
  { t: 9.2, pos: [6.6, 5, 8.4], look: [2.6, 0.5, 1.4], fov: 46 },
  { t: 11.8, pos: [3, 9.4, 13.2], look: [1, -0.2, 1], fov: 42 },
  { t: 14.6, pos: [-4, 12, 16.2], look: [-0.8, -0.8, 0.4], fov: 40 },
  { t: 18, pos: [-1.8, 10.6, 15.6], look: [-0.2, -2.6, 0.4], fov: 40 },
];

/**
 * Sample the camera rig at a point in time.
 * @param {number} t Time in seconds.
 * @returns {{pos: number[], look: number[], fov: number}} Camera state.
 */
export function cameraAt(t) {
  const keys = CAMERA_KEYS;
  let index = 0;
  for (let i = 0; i < keys.length - 1; i += 1) {
    if (t >= keys[i].t && t <= keys[i + 1].t) { index = i; break; }
    if (t > keys[keys.length - 1].t) index = keys.length - 2;
  }
  const a = keys[index];
  const b = keys[index + 1];
  const k = easeInOutCubic((t - a.t) / (b.t - a.t));
  return {
    pos: [lerp(a.pos[0], b.pos[0], k), lerp(a.pos[1], b.pos[1], k), lerp(a.pos[2], b.pos[2], k)],
    look: [lerp(a.look[0], b.look[0], k), lerp(a.look[1], b.look[1], k), lerp(a.look[2], b.look[2], k)],
    fov: lerp(a.fov, b.fov, k),
  };
}

/** Chapter marks for the lower progress rail. */
export const CHAPTERS = [{ at: 0, label: 'REVEAL' }, { at: 0.18, label: 'ROUTE' }, { at: 0.42, label: 'RENDER' }, { at: 0.66, label: 'SEQUENCE' }, { at: 0.82, label: 'SIGN OFF' }];

/** Subtitle cues. */
export const CUES = [{ at: 4.7, until: 7.4, text: '地形，是参数算出来的' }, { at: 8.6, until: 11.2, text: '每一帧，都是算出来的' }, { at: 12.4, until: 15, text: '不是剪出来的，是跑出来的' }, { at: 15, until: 17.2, text: '函数锻造，画面是代码算出来的' }];

/** Total fiction distance covered by the route, in kilometres. */
export const TOTAL_KM = 12.8;
