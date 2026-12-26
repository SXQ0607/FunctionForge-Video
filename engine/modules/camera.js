/**
 * @file Camera sampling and easing, driven by the manifest timeline.
 */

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
 * Sample the camera rig of a manifest at a point in time.
 * @param {object[]} keys Camera keyframes.
 * @param {number} t Time in seconds.
 * @returns {{pos: number[], look: number[], fov: number}} Camera state.
 */
export function cameraAt(keys, t) {
  if (!keys || !keys.length) {
    return { pos: [0, 2, 6], look: [0, 0, 0], fov: 40 };
  }
  let index = 0;
  for (let i = 0; i < keys.length - 1; i += 1) {
    if (t >= keys[i].t && t <= keys[i + 1].t) {
      index = i;
      break;
    }
    if (t > keys[keys.length - 1].t) index = keys.length - 2;
  }
  const a = keys[index];
  const b = keys[index + 1] || a;
  const k = easeInOutCubic((t - a.t) / ((b.t - a.t) || 1));
  return {
    pos: [lerp(a.pos[0], b.pos[0], k), lerp(a.pos[1], b.pos[1], k), lerp(a.pos[2], b.pos[2], k)],
    look: [lerp(a.look[0], b.look[0], k), lerp(a.look[1], b.look[1], k), lerp(a.look[2], b.look[2], k)],
    fov: lerp(a.fov, b.fov, k),
  };
}
