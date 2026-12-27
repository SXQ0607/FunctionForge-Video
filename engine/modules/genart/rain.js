  /**
   * @file Rain curtain overlay for compositing over rendered footage.
   *
   * Parallel wind-blown rain streaks in three parallax layers. Each streak is
   * drawn as a soft gradient line that fades out at both ends, so the rain
   * reads as motion-blurred water instead of dashes. Optional splash rings on
   * a ground line and slow refraction blobs can be added for exterior shots.
   *
   * The background stays transparent so the layer can sit over a scene, and
   * the sketch is a pure function of the frame index so re-renders match.
   *
   * @module functionforge/engine/genart/rain
   */

  /** Default art direction. */
export const DEFAULTS = {
  LAYERS: 3,
  DENSITY: 160,
  SPEED: 900,
  ANGLE: 7,
  LENGTH: 130,
  WIDTH: 1.2,
  COLOR: '#c9d8ea',
  OPACITY: 0.3,
  SOFT: 3.6,
  SPLASH_RATE: 0,
  SPLASH_COLOR: '#eef3fa',
  BLOBS: 4,
  BLOB_OPACITY: 0.12,
  WIND: 0.3,
  GUST: 0.16,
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
   * Parse a hex colour into an rgb triple.
   * @param {string} hex Colour such as '#c9d8ea'.
   * @returns {number[]} Red, green and blue values.
   */
function parseColor(hex) {
  const value = hex.replace('#', '');
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
  }

  /**
   * Create a rain sketch.
   * @param {Partial<typeof DEFAULTS>} [overrides] Art direction overrides.
   * @returns {{draw: (ctx: CanvasRenderingContext2D, frame: number, w: number, h: number) => void}} Sketch.
   */
export function createSketch(overrides = {}) {
  const cfg = { ...DEFAULTS, ...overrides };
  const rgb = parseColor(cfg.COLOR);
  let built = null;

  /**
   * Build the streak, splash and blob tables for a canvas size.
   * @param {number} w Canvas width.
   * @param {number} h Canvas height.
   * @returns {object} Precomputed tables.
   */
  function build(w, h) {
    const random = mulberry32(cfg.SEED);
    const layers = [];
    for (let index = 0; index < cfg.LAYERS; index += 1) {
      const depth = (index + 1) / cfg.LAYERS;
      const count = Math.round(cfg.DENSITY * (0.5 + depth * 0.8));
      const streaks = [];
      for (let i = 0; i < count; i += 1) {
        streaks.push({
          x: random() * (w + 340) - 170,
          y: random() * (h + 300) - 150,
          speed: cfg.SPEED * (0.62 + depth * 0.62),
          length: cfg.LENGTH * (0.45 + depth * 0.95),
          width: cfg.WIDTH * (0.5 + depth * 0.9),
          alpha: cfg.OPACITY * (0.35 + depth * 0.85),
        });
      }
      layers.push({ depth: depth, streaks: streaks });
    }
    const splashes = [];
    const total = Math.max(1, Math.round(cfg.SPLASH_RATE * 60));
    for (let i = 0; i < total * 120; i += 1) {
      splashes.push({
        at: (i / total) * (total * 0.5) + random() * 0.4,
        x: random() * w,
        size: 5 + random() * 12,
        life: 0.45 + random() * 0.4,
      });
    }
    const blobs = [];
    for (let i = 0; i < cfg.BLOBS; i += 1) {
      blobs.push({
        x: random() * w, y: random() * h, r: 30 + random() * 90,
        phase: random() * Math.PI * 2, speed: 0.05 + random() * 0.1,
      });
    }
    return { w: w, h: h, layers: layers, splashes: splashes, blobs: blobs };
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
    const gust = Math.sin(time * 0.63) * cfg.GUST + Math.sin(time * 1.7 + 1.2) * cfg.GUST * 0.35;
    const theta = (cfg.ANGLE + gust * 22) * Math.PI / 180;
    const dx = Math.sin(theta);
    const dy = Math.cos(theta);
    const drift = Math.sin(time * 0.45) * 26 * cfg.WIND;

    ctx.save();
    ctx.lineCap = 'round';
    for (const layer of built.layers) {
      for (const streak of layer.streaks) {
        const fall = (streak.y + time * streak.speed) % (h + 300) - 150;
        const x = streak.x + drift;
        if (x < -260 || x > w + 260) continue;
        const ex = x + dx * streak.length;
        const ey = fall + dy * streak.length;
        const alpha = streak.alpha;
        const gradient = ctx.createLinearGradient(x, fall, ex, ey);
        gradient.addColorStop(0, 'rgba(' + rgb.join(',') + ',0)');
        gradient.addColorStop(0.3, 'rgba(' + rgb.join(',') + ',' + alpha + ')');
        gradient.addColorStop(0.7, 'rgba(' + rgb.join(',') + ',' + alpha + ')');
        gradient.addColorStop(1, 'rgba(' + rgb.join(',') + ',0)');
        ctx.strokeStyle = gradient;
        ctx.globalAlpha = 1;
        ctx.lineWidth = streak.width * cfg.SOFT;
        ctx.beginPath();
        ctx.moveTo(x, fall);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.lineWidth = streak.width;
        ctx.beginPath();
        ctx.moveTo(x, fall);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
    }
    ctx.restore();

    if (cfg.SPLASH_RATE > 0) {
      const ground = h * 0.94;
      ctx.save();
      ctx.strokeStyle = cfg.SPLASH_COLOR;
      for (const splash of built.splashes) {
        const age = time - splash.at;
        if (age < 0 || age > splash.life) continue;
        const k = age / splash.life;
        ctx.globalAlpha = (1 - k) * 0.5;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.ellipse(splash.x, ground, splash.size * k, splash.size * k * 0.32, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.save();
    for (const blob of built.blobs) {
      const x = blob.x + Math.sin(time * blob.speed + blob.phase) * 24;
      const y = blob.y + Math.cos(time * blob.speed * 0.8 + blob.phase) * 12;
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, blob.r);
      gradient.addColorStop(0, 'rgba(226,236,248,' + cfg.BLOB_OPACITY + ')');
      gradient.addColorStop(1, 'rgba(226,236,248,0)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.ellipse(x, y, blob.r, blob.r * 1.25, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  return { draw: draw };
  }
