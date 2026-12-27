  /**
   * @file Plum branch overlay: ink-style branches, opening blossoms, drifting petals.
   *
   * Branches grow from the bottom edge, curve as they split, and sway in the
   * wind. Blossoms open along the branches, and a few petals fall through the
   * frame. The background stays transparent so the layer can sit over a scene.
   *
   * @module functionforge/engine/genart/blossom
   */

  /** Default art direction. */
export const DEFAULTS = {
  BRANCH_COUNT: 4,
  BRANCH_COLOR: '#3f332b',
  BRANCH_WIDTH: 9,
  GROWTH_SPEED: 0.5,
  MAX_DEPTH: 4,
  SPREAD_MIN: 0.2,
  SPREAD_MAX: 0.42,
  BLOOM_COLOR: '#e6aebc',
  BLOOM_CORE: '#f7dcac',
  BLOOM_SIZE: 14,
  BLOOM_DELAY: 1.2,
  BLOOM_CHANCE: 0.7,
  SWAY_AMPLITUDE: 8,
  SWAY_FREQUENCY: 0.6,
  PETALS: 22,
  PETAL_COLOR: '#f0c6d0',
  SEED: 20261224,
};

  /**
   * Small deterministic random generator so re-renders are identical.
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
   * Create a blossom branch sketch.
   * @param {Partial<typeof DEFAULTS>} [overrides] Art direction overrides.
   * @returns {{draw: (ctx: CanvasRenderingContext2D, frame: number, w: number, h: number) => void}} Sketch.
   */
export function createSketch(overrides = {}) {
  const cfg = { ...DEFAULTS, ...overrides };
  let built = null;

  /**
   * Build the branch tree and the petal table.
   * @param {number} w Canvas width.
   * @param {number} h Canvas height.
   * @returns {object} Precomputed tables.
   */
  function build(w, h) {
    const random = mulberry32(cfg.SEED);
    const branches = [];
    const blooms = [];
    for (let i = 0; i < cfg.BRANCH_COUNT; i += 1) {
      const x = w * (0.22 + (0.56 * (i + 0.5)) / cfg.BRANCH_COUNT) + (random() - 0.5) * w * 0.06;
      grow({
        x: x, y: h + 14,
        angle: -Math.PI / 2 + (random() - 0.5) * 0.22,
        length: h * (0.17 + random() * 0.1),
        width: cfg.BRANCH_WIDTH * (1.2 - i * 0.1),
        depth: 0, start: random() * 1.2, duration: 1.6 + random() * 0.5,
      });
    }

    /**
     * Grow one branch and queue its children.
     * @param {object} branch Branch descriptor.
     * @returns {void}
     */
    function grow(branch) {
      branches.push(branch);
      if (branch.depth >= cfg.MAX_DEPTH || random() < cfg.BLOOM_CHANCE) {
        blooms.push({
          x: branch.x, y: branch.y,
          at: branch.start + branch.duration + cfg.BLOOM_DELAY * (0.4 + random() * 0.6),
          size: cfg.BLOOM_SIZE * (0.72 + random() * 0.55),
          tilt: random() * Math.PI,
        });
      }
      if (branch.depth >= cfg.MAX_DEPTH) {
        return;
      }
      const children = random() > 0.28 ? 2 : 1;
      for (let c = 0; c < children; c += 1) {
        const side = c === 0 ? -1 : 1;
        const spread = side * (cfg.SPREAD_MIN + random() * (cfg.SPREAD_MAX - cfg.SPREAD_MIN));
        const angle = branch.angle + spread;
        grow({
          x: branch.x + Math.cos(angle) * branch.length * 0.66,
          y: branch.y + Math.sin(angle) * branch.length * 0.66,
          angle: angle - 0.05,
          length: branch.length * (0.66 + random() * 0.12),
          width: Math.max(1.2, branch.width * 0.68),
          depth: branch.depth + 1,
          start: branch.start + branch.duration * 0.5,
          duration: branch.duration * 0.74,
        });
      }
    }

    const petals = [];
    for (let i = 0; i < cfg.PETALS; i += 1) {
      petals.push({
        x: random() * w, y: random() * h, phase: random() * Math.PI * 2,
        fall: 14 + random() * 26, size: 4 + random() * 5, spin: (random() - 0.5) * 1.6,
      });
    }
    return { w: w, h: h, branches: branches, blooms: blooms, petals: petals };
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

    /**
     * Horizontal wind offset for a point.
     * @param {number} x Point on the x axis.
     * @param {number} y Point on the y axis.
     * @returns {number} Offset in pixels.
     */
    const sway = (x, y) => {
      const phase = time * cfg.SWAY_FREQUENCY + x * 0.004;
      return Math.sin(phase) * cfg.SWAY_AMPLITUDE * (1 - y / h);
    };

    ctx.save();
    ctx.strokeStyle = cfg.BRANCH_COLOR;
    ctx.lineCap = 'round';
    for (const branch of built.branches) {
      const grown = Math.max(0, Math.min(1, (time - branch.start) * cfg.GROWTH_SPEED / branch.duration));
      if (grown <= 0) continue;
      const ex = branch.x + Math.cos(branch.angle) * branch.length * grown;
      const ey = branch.y + Math.sin(branch.angle) * branch.length * grown;
      const sx = branch.x + sway(branch.x, branch.y);
      const sy = branch.y;
      const tx = ex + sway(ex, ey);
      const ty = ey;
      const mx = (sx + tx) / 2 - Math.sin(branch.angle) * branch.length * 0.16;
      const my = (sy + ty) / 2 + Math.cos(branch.angle) * branch.length * 0.16;
      ctx.globalAlpha = 0.94;
      ctx.lineWidth = branch.width * grown;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(mx, my, tx, ty);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    for (const bloom of built.blooms) {
      const age = time - bloom.at;
      if (age < 0) continue;
      const open = Math.min(1, age * 2.4);
      const size = bloom.size * open;
      const x = bloom.x + sway(bloom.x, bloom.y);
      const y = bloom.y;
      ctx.globalAlpha = Math.min(1, open * 1.5);
      for (let p = 0; p < 5; p += 1) {
        const angle = bloom.tilt + (p / 5) * Math.PI * 2;
        ctx.fillStyle = p % 2 === 0 ? cfg.BLOOM_COLOR : cfg.BLOOM_CORE;
        ctx.beginPath();
        ctx.ellipse(x + Math.cos(angle) * size * 0.44, y + Math.sin(angle) * size * 0.44,
          size * 0.48, size * 0.3, angle, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    ctx.save();
    ctx.fillStyle = cfg.PETAL_COLOR;
    for (const petal of built.petals) {
      const y = (petal.y + time * petal.fall) % (h + 40) - 20;
      const x = petal.x + Math.sin(time * 0.6 + petal.phase) * 22;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.ellipse(x, y, petal.size, petal.size * 0.62,
        petal.spin + Math.sin(time + petal.phase) * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  return { draw: draw };
  }
