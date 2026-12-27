  /**
   * @file Swallow flight overlay: a loose V of birds crossing the frame.
   *
   * Birds fly from right to left along a shallow arc, wings flapping with a
   * glide phase between beats, and the flock keeps a staggered formation.
   *
   * @module functionforge/engine/genart/swallow
   */

  /** Default art direction. */
export const DEFAULTS = {
  FLOCK_SIZE: 14,
  BIRD_COLOR: '#2b2b33',
  BIRD_SCALE: 1,
  SPEED_MIN: 150,
  SPEED_MAX: 260,
  WING_FLAP: 7.5,
  GLIDE: 0.28,
  ARC: 0.18,
  STAGGER: 0.06,
  HEIGHT: 0.42,
  SEED: 20261224,
};

  /**
   * Small deterministic random generator.
   * @param {number} seed Seed value.
   * @returns {() => number} Generator returning 0..1.
   */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  }

  /**
   * Create a swallow sketch.
   * @param {Partial<typeof DEFAULTS>} [overrides] Art direction overrides.
   * @returns {{draw: (ctx: CanvasRenderingContext2D, frame: number, w: number, h: number) => void}} Sketch.
   */
export function createSketch(overrides = {}) {
  const cfg = { ...DEFAULTS, ...overrides };
  let built = null;

  /**
   * Build the bird table for a canvas size.
   * @param {number} w Canvas width.
   * @param {number} h Canvas height.
   * @returns {object} Bird table.
   */
  function build(w, h) {
    const random = mulberry32(cfg.SEED);
    const birds = [];
    for (let i = 0; i < cfg.FLOCK_SIZE; i += 1) {
      const rank = Math.floor(i / 2);
      const side = i % 2 === 0 ? -1 : 1;
      birds.push({
        offset: side * (26 + rank * 30) * cfg.BIRD_SCALE,
        delay: rank * cfg.STAGGER * 8 + (side < 0 ? 0 : 0.5),
        speed: cfg.SPEED_MIN + random() * (cfg.SPEED_MAX - cfg.SPEED_MIN),
        phase: random() * Math.PI * 2,
        bob: 6 + random() * 10,
        scale: (0.8 + random() * 0.5) * cfg.BIRD_SCALE,
      });
    }
    return { w: w, h: h, birds: birds };
  }

  /**
   * Draw one bird.
   * @param {CanvasRenderingContext2D} ctx Canvas context.
   * @param {number} x Position on the x axis.
   * @param {number} y Position on the y axis.
   * @param {number} scale Size multiplier.
   * @param {number} flap Wing phase in radians.
   * @returns {void}
   */
  function drawBird(ctx, x, y, scale, flap) {
    const lift = Math.sin(flap) * 9 * scale;
    const drop = Math.max(0, -Math.sin(flap)) * 5 * scale;
    ctx.beginPath();
    ctx.moveTo(x + 16 * scale, y - lift);
    ctx.quadraticCurveTo(x + 4 * scale, y - 10 * scale - lift, x - 2 * scale, y - drop);
    ctx.quadraticCurveTo(x + 4 * scale, y + 3 * scale, x + 16 * scale, y + 5 * scale);
    ctx.quadraticCurveTo(x + 5 * scale, y + 2 * scale, x - 8 * scale, y + 12 * scale);
    ctx.quadraticCurveTo(x - 2 * scale, y + 3 * scale, x - 14 * scale, y + 9 * scale);
    ctx.quadraticCurveTo(x - 6 * scale, y - 2 * scale, x + 16 * scale, y - lift);
    ctx.closePath();
    ctx.fill();
  }

  /**
   * Draw one frame.
   * @param {CanvasRenderingContext2D} ctx Canvas context.
   * @param {number} frame Frame index.
   * @param {number} w Canvas width.
   * @param {number} h Canvas height.
   * @returns {void}
   */
  function draw(ctx, frame, w, h) {
    if (!built || built.w !== w || built.h !== h) built = build(w, h);
    const time = frame / 24;
    ctx.save();
    ctx.fillStyle = cfg.BIRD_COLOR;
    for (const bird of built.birds) {
      const t = time - bird.delay;
      if (t < 0) continue;
      const x = w + 120 - t * bird.speed;
      if (x < -120 || x > w + 160) continue;
      const arc = Math.sin((x / w) * Math.PI) * cfg.ARC * h;
      const y = h * cfg.HEIGHT + arc + bird.offset + Math.sin(time * 2.1 + bird.phase) * bird.bob;
      const glide = Math.sin(t * 0.7 + bird.phase) > 0 ? 1 : 0;
      const flap = t * cfg.WING_FLAP + bird.phase * (1 - glide);
      ctx.globalAlpha = 0.85;
      drawBird(ctx, x, y, bird.scale, glide ? 0.6 : flap);
    }
    ctx.restore();
  }

  return { draw: draw };
  }
