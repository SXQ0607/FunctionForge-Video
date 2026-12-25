/**
 * @file Motion cards: named, reusable movement recipes.
 *
 * A motion card is data, not code: it says what changes, over how many frames,
 * with which easing. Films pick a card by name, so the same entrance always
 * behaves the same way across films, and the linter can check that a film only
 * uses cards that exist.
 *
 * Every function here is pure: same frame in, same value out.
 *
 * @module code-frame-video/motion
 */

/**
 * Easing curves, keyed by name.
 * @type {Record<string, (t: number) => number>}
 */
export const EASINGS = {
  linear: (t) => t,
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inCubic: (t) => t * t * t,
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outQuint: (t) => 1 - Math.pow(1 - t, 5),
  outBack: (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  outElastic: (t) => {
    if (t === 0 || t === 1) return t;
    const c4 = (2 * Math.PI) / 3;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
  },
  outExpo: (t) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t)),
};

/**
 * The motion card library.
 * @type {Record<string, object>}
 */
export const MOTION_CARDS = {
  'enter-rise': {
    id: 'enter-rise', kind: 'entrance', dur: 14, easing: 'outCubic',
    props: { y: [28, 0], alpha: [0, 1] },
  },
  'enter-fade': {
    id: 'enter-fade', kind: 'entrance', dur: 10, easing: 'outCubic',
    props: { alpha: [0, 1] },
  },
  'enter-mask': {
    id: 'enter-mask', kind: 'entrance', dur: 18, easing: 'inOutCubic',
    props: { alpha: [0, 1], mask: [0, 1] },
  },
  'enter-slide': {
    id: 'enter-slide', kind: 'entrance', dur: 16, easing: 'outBack',
    props: { x: [-48, 0], alpha: [0, 1] },
  },
  'exit-fade': {
    id: 'exit-fade', kind: 'exit', dur: 8, easing: 'inCubic',
    props: { alpha: [1, 0] },
  },
  'exit-drop': {
    id: 'exit-drop', kind: 'exit', dur: 10, easing: 'inCubic',
    props: { y: [0, 22], alpha: [1, 0] },
  },
  'emphasis-pulse': {
    id: 'emphasis-pulse', kind: 'emphasis', dur: 12, easing: 'inOutCubic',
    props: { scale: [1, 1.08], alpha: [1, 1] },
  },
  'emphasis-glow': {
    id: 'emphasis-glow', kind: 'emphasis', dur: 16, easing: 'inOutCubic',
    props: { glow: [0, 1] },
  },
  'transition-wipe': {
    id: 'transition-wipe', kind: 'transition', dur: 12, easing: 'inOutCubic',
    props: { wipe: [0, 1] },
  },
  'transition-fade': {
    id: 'transition-fade', kind: 'transition', dur: 10, easing: 'inOutCubic',
    props: { alpha: [0, 1] },
  },
  'stagger-step': {
    id: 'stagger-step', kind: 'stagger', dur: 8, easing: 'outCubic',
    props: { alpha: [0, 1], y: [12, 0] },
  },
};

/**
 * Look up a motion card.
 * @param {string} id Card id.
 * @returns {object} The card.
 */
export function motionCard(id) {
  const card = MOTION_CARDS[id];
  if (!card) throw new Error('unknown motion card: ' + id);
  return card;
}

/**
 * Evaluate one easing curve.
 * @param {string} name Easing name.
 * @param {number} t Progress in 0..1.
 * @returns {number} Eased value.
 */
export function ease(name, t) {
  const fn = EASINGS[name];
  if (!fn) throw new Error('unknown easing: ' + name);
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return fn(x);
}

/**
 * Evaluate a card at a given frame.
 * @param {string} id Card id.
 * @param {number} frame Frame index, counted from the start of the card.
 * @returns {{progress: number, props: Record<string, number>}} Card state.
 */
export function motionAt(id, frame) {
  const card = motionCard(id);
  const raw = card.dur <= 0 ? 1 : frame / card.dur;
  const progress = raw < 0 ? 0 : raw > 1 ? 1 : raw;
  const eased = ease(card.easing, progress);
  const props = {};
  for (const [name, [from, to]] of Object.entries(card.props)) {
    props[name] = from + (to - from) * eased;
  }
  return { progress, props };
}

/**
 * A damped spring, for the cases where a card is not enough.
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

/**
 * List every card, for the CLI and the linter.
 * @returns {{id: string, kind: string, dur: number, easing: string}[]} Card list.
 */
export function listMotionCards() {
  return Object.values(MOTION_CARDS).map((card) => ({
    id: card.id, kind: card.kind, dur: card.dur, easing: card.easing,
  }));
}
