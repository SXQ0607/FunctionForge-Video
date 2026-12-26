/**
 * @file Timeline helpers used by the overlay layer.
 */

export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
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
  const start = (frame - delay) / fps;
  if (start <= 0) return 0;
  let x = 0;
  let v = 0;
  const steps = Math.round(start * 60);
  for (let i = 0; i < steps; i += 1) {
    const a = (-stiffness * (x - 1) - damping * v) / mass;
    v += a / 60;
    x += v / 60;
  }
  return x;
}
