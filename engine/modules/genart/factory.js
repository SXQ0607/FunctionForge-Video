/**
 * @file The primitive factory: many small, parameterised pictures from one file.
 *
 * A hand-drawn sketch is one picture. A primitive is a *family* of pictures:
 * rain with any density, any angle, any length. Because every primitive is a
 * pure function of the frame, the library grows by writing one small function
 * instead of one whole template.
 *
 * @module functionforge/engine/genart/factory
 */

import { createParticles } from '../physics.js';
import { Fluid } from '../fluid.js';

/**
 * Deterministic pseudo random generator.
 * @param {number} seed Seed value.
 * @returns {() => number} Generator returning 0..1.
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Draw wind blown streaks.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} frame Frame index.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @param {object} p Primitive parameters.
 * @returns {void}
 */
function rain(ctx, frame, width, height, p) {
  const rand = mulberry32(p.seed || 11);
  const angle = (p.angle || 0) * Math.PI / 180;
  const speed = p.speed === undefined ? 9 : p.speed;
  const length = p.length || 90;
  const count = Math.round((p.density || 120) * (width * height) / (1080 * 1920));
  ctx.save();
  ctx.strokeStyle = p.color;
  ctx.globalAlpha = p.opacity === undefined ? 0.55 : p.opacity;
  ctx.lineWidth = p.width || 1.6;
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i += 1) {
    const x = rand() * width;
    const y0 = rand() * height;
    const phase = rand();
    const y = ((y0 + frame * speed * (0.6 + phase * 0.8)) % (height + length * 2)) - length;
    const dx = Math.sin(angle) * length;
    const dy = Math.cos(angle) * length;
    const gradient = ctx.createLinearGradient(x, y, x + dx, y + dy);
    gradient.addColorStop(0, 'rgba(0,0,0,0)');
    gradient.addColorStop(0.5, p.color);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.strokeStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y + dy);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draw drifting flakes.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} frame Frame index.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @param {object} p Primitive parameters.
 * @returns {void}
 */
function snow(ctx, frame, width, height, p) {
  const rand = mulberry32(p.seed || 23);
  const count = Math.round((p.density || 90) * (width * height) / (1080 * 1920));
  const size = p.size || 3;
  ctx.save();
  ctx.fillStyle = p.color;
  for (let i = 0; i < count; i += 1) {
    const x = rand() * width;
    const y = rand() * height;
    const phase = rand() * Math.PI * 2;
    const fall = (p.speed === undefined ? 1.2 : p.speed);
    const py = ((y + frame * fall * (0.5 + rand() * 0.4)) % (height + 40)) - 20;
    const px = x + Math.sin(frame * 0.02 + phase) * (p.sway || 18);
    ctx.globalAlpha = (p.opacity === undefined ? 0.7 : p.opacity) * (0.4 + 0.6 * rand());
    ctx.beginPath();
    ctx.arc(px, py, size * (0.5 + rand()), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draw slow airborne motes.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} frame Frame index.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @param {object} p Primitive parameters.
 * @returns {void}
 */
function dust(ctx, frame, width, height, p) {
  const rand = mulberry32(p.seed || 37);
  const count = Math.round((p.density || 160) * (width * height) / (1080 * 1920));
  ctx.save();
  ctx.fillStyle = p.color;
  for (let i = 0; i < count; i += 1) {
    const x = rand() * width;
    const y = rand() * height;
    const drift = (p.speed === undefined ? 0.35 : p.speed);
    const py = ((y - frame * drift * (0.3 + rand())) % height + height) % height;
    const px = x + Math.sin(frame * 0.008 + i) * 10;
    ctx.globalAlpha = (p.opacity === undefined ? 0.35 : p.opacity) * (0.3 + 0.7 * rand());
    ctx.beginPath();
    ctx.arc(px, py, (p.size || 1.6) * (0.4 + rand()), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draw a twinkling star field.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} frame Frame index.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @param {object} p Primitive parameters.
 * @returns {void}
 */
function stars(ctx, frame, width, height, p) {
  const rand = mulberry32(p.seed || 53);
  const count = Math.round((p.density || 140) * (width * height) / (1080 * 1920));
  ctx.save();
  ctx.fillStyle = p.color;
  for (let i = 0; i < count; i += 1) {
    const x = rand() * width;
    const y = rand() * height;
    const phase = rand() * Math.PI * 2;
    const twinkle = 0.45 + 0.55 * Math.abs(Math.sin(frame * 0.03 + phase));
    ctx.globalAlpha = (p.opacity === undefined ? 0.8 : p.opacity) * twinkle;
    ctx.beginPath();
    ctx.arc(x, y, (p.size || 1.4) * (0.5 + rand()), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draw a technical grid.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} frame Frame index.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @param {object} p Primitive parameters.
 * @returns {void}
 */
function grid(ctx, frame, width, height, p) {
  const spacing = p.spacing || 60;
  const offset = (p.scroll ? frame * (p.speed || 0.6) : 0) % spacing;
  ctx.save();
  ctx.strokeStyle = p.color;
  ctx.globalAlpha = p.opacity === undefined ? 0.16 : p.opacity;
  ctx.lineWidth = p.width || 1;
  ctx.beginPath();
  for (let x = -spacing + offset; x < width + spacing; x += spacing) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let y = -spacing + offset; y < height + spacing; y += spacing) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Draw scan lines.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} frame Frame index.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @param {object} p Primitive parameters.
 * @returns {void}
 */
function scanlines(ctx, frame, width, height, p) {
  const spacing = p.spacing || 4;
  const offset = (frame * (p.speed || 0)) % spacing;
  ctx.save();
  ctx.strokeStyle = p.color;
  ctx.globalAlpha = p.opacity === undefined ? 0.1 : p.opacity;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let y = offset; y < height; y += spacing) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(width, y + 0.5);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Draw a halftone dot matrix.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} frame Frame index.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @param {object} p Primitive parameters.
 * @returns {void}
 */
function halftone(ctx, frame, width, height, p) {
  const spacing = p.spacing || 18;
  const radius = p.radius || 3;
  ctx.save();
  ctx.fillStyle = p.color;
  ctx.globalAlpha = p.opacity === undefined ? 0.25 : p.opacity;
  for (let y = spacing / 2; y < height; y += spacing) {
    for (let x = spacing / 2; x < width; x += spacing) {
      const wave = 0.5 + 0.5 * Math.sin(frame * 0.03 + (x + y) * 0.01);
      ctx.beginPath();
      ctx.arc(x, y, radius * wave, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/**
 * Draw soft out of focus circles.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} frame Frame index.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @param {object} p Primitive parameters.
 * @returns {void}
 */
function bokeh(ctx, frame, width, height, p) {
  const rand = mulberry32(p.seed || 71);
  const count = p.density || 12;
  ctx.save();
  for (let i = 0; i < count; i += 1) {
    const x = rand() * width;
    const y = rand() * height;
    const radius = (p.radius || 60) * (0.4 + rand());
    const drift = (p.speed === undefined ? 0.25 : p.speed);
    const px = x + Math.sin(frame * 0.01 + i) * 30;
    const py = ((y - frame * drift) % height + height) % height;
    const gradient = ctx.createRadialGradient(px, py, 0, px, py, radius);
    gradient.addColorStop(0, p.color);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = (p.opacity === undefined ? 0.18 : p.opacity);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draw a light bar sweeping across the frame.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} frame Frame index.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @param {object} p Primitive parameters.
 * @returns {void}
 */
function sweep(ctx, frame, width, height, p) {
  const speed = p.speed === undefined ? 1.2 : p.speed;
  const barWidth = p.width || 160;
  const period = width + barWidth * 2;
  const x = ((frame * speed) % period) - barWidth;
  const gradient = ctx.createLinearGradient(x, 0, x + barWidth, 0);
  gradient.addColorStop(0, 'rgba(0,0,0,0)');
  gradient.addColorStop(0.5, p.color);
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.globalAlpha = p.opacity === undefined ? 0.22 : p.opacity;
  ctx.fillStyle = gradient;
  ctx.fillRect(x, 0, barWidth, height);
  ctx.restore();
}

/**
 * Draw a ring of orbiting dots.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} frame Frame index.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @param {object} p Primitive parameters.
 * @returns {void}
 */
function orbit(ctx, frame, width, height, p) {
  const cx = p.cx === undefined ? width / 2 : p.cx;
  const cy = p.cy === undefined ? height / 2 : p.cy;
  const radius = p.radius || 180;
  const count = p.count || 18;
  const speed = p.speed === undefined ? 0.6 : p.speed;
  ctx.save();
  ctx.fillStyle = p.color;
  for (let i = 0; i < count; i += 1) {
    const angle = frame * speed * 0.01 + (i / count) * Math.PI * 2;
    const px = cx + Math.cos(angle) * radius;
    const py = cy + Math.sin(angle) * radius * 0.6;
    ctx.globalAlpha = (p.opacity === undefined ? 0.7 : p.opacity) * (0.3 + 0.7 * (0.5 + 0.5 * Math.sin(angle * 2)));
    ctx.beginPath();
    ctx.arc(px, py, p.size || 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draw expanding rings.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} frame Frame index.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @param {object} p Primitive parameters.
 * @returns {void}
 */
function pulse(ctx, frame, width, height, p) {
  const cx = p.cx === undefined ? width / 2 : p.cx;
  const cy = p.cy === undefined ? height / 2 : p.cy;
  const count = p.count || 4;
  const speed = p.speed === undefined ? 1.4 : p.speed;
  ctx.save();
  ctx.strokeStyle = p.color;
  ctx.lineWidth = p.width || 2;
  for (let i = 0; i < count; i += 1) {
    const phase = ((frame * speed * 0.01 + i / count) % 1);
    ctx.globalAlpha = (p.opacity === undefined ? 0.5 : p.opacity) * (1 - phase);
    ctx.beginPath();
    ctx.arc(cx, cy, phase * (p.radius || 300), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draw a waveform.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} frame Frame index.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @param {object} p Primitive parameters.
 * @returns {void}
 */
function waveform(ctx, frame, width, height, p) {
  const base = p.y === undefined ? height / 2 : p.y;
  const amplitude = p.amplitude || 60;
  const frequency = p.frequency || 0.02;
  const speed = p.speed === undefined ? 1 : p.speed;
  ctx.save();
  ctx.strokeStyle = p.color;
  ctx.globalAlpha = p.opacity === undefined ? 0.8 : p.opacity;
  ctx.lineWidth = p.width || 2;
  ctx.beginPath();
  for (let x = 0; x <= width; x += 3) {
    const y = base + Math.sin(x * frequency + frame * speed * 0.05) * amplitude
      + Math.sin(x * frequency * 2.7 + frame * speed * 0.03) * amplitude * 0.4;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Draw a scrolling text strip.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} frame Frame index.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @param {object} p Primitive parameters.
 * @returns {void}
 */
function marquee(ctx, frame, width, height, p) {
  const text = p.text || 'FUNCTIONFORGE · CODE-DRIVEN FILM';
  const fontSize = p.fontSize || 28;
  const speed = p.speed === undefined ? 1.6 : p.speed;
  ctx.save();
  ctx.font = '400 ' + fontSize + 'px Consolas, monospace';
  ctx.fillStyle = p.color;
  ctx.globalAlpha = p.opacity === undefined ? 0.5 : p.opacity;
  const step = ctx.measureText(text + '   ').width;
  const offset = (frame * speed) % step;
  const y = p.y === undefined ? height / 2 : p.y;
  ctx.textBaseline = 'middle';
  for (let x = -offset - step; x < width + step; x += step) {
    ctx.fillText(text + '   ', x, y);
  }
  ctx.restore();
}

/**
 * Draw soft atmosphere: a couple of huge, low-opacity radial light pools over
 * the dark base. A frame that is 90% one flat value has no tonal range and
 * looks like a black rectangle on a phone; the pools give the eye something to
 * read as "air" without lifting the blacks or touching text contrast.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} frame Frame index.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @param {object} p Primitive parameters.
 * @returns {void}
 */
function wash(ctx, frame, width, height, p) {
  const rand = mulberry32(p.seed || 91);
  const count = p.count || 3;
  const radius = p.radius || 0.55;
  // Multiply with whatever alpha the layer already set: assigning globalAlpha
  // here would silently discard the layer-level opacity (params.opacity).
  const layerAlpha = ctx.globalAlpha;
  ctx.save();
  ctx.globalCompositeOperation = p.blend || 'source-over';
  for (let i = 0; i < count; i += 1) {
    const cx = width * (0.18 + rand() * 0.64);
    const cy = height * (0.16 + rand() * 0.68);
    const drift = p.drift === undefined ? 0.06 : p.drift;
    const px = cx + Math.sin(frame * 0.004 + i * 2.1) * width * drift;
    const py = cy + Math.cos(frame * 0.003 + i * 1.7) * height * drift;
    const r = Math.max(width, height) * radius * (0.55 + rand() * 0.5);
    const grad = ctx.createRadialGradient(px, py, 0, px, py, r);
    grad.addColorStop(0, p.color);
    grad.addColorStop(0.42, p.color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = layerAlpha * (p.opacity === undefined ? 0.2 : p.opacity) * (0.65 + rand() * 0.35);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}

/**
 * Draw falling debris that obeys gravity, wind and bounces off the frame floor
 * and its solid boxes (see engine/modules/physics.js). Unlike the closed-form
 * `snow` primitive, these particles accelerate and react.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} frame Frame index.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @param {object} p Primitive parameters.
 * @returns {void}
 */
function debris(ctx, frame, width, height, p) {
  const count = p.count || 140;
  const size = p.size || 3;
  // Rebuild on (frame → time) so the primitive stays a pure function of the
  // clock: the simulator is cheap enough to step to any frame from the seed.
  const sim = createParticles({
    width, height, count, seed: p.seed || 13, size,
    gravity: p.gravity === undefined ? 1200 : p.gravity,
    wind: p.wind === undefined ? 160 : p.wind,
    drag: p.drag === undefined ? 0.35 : p.drag,
    restitution: p.restitution === undefined ? 0.42 : p.restitution,
    friction: p.friction === undefined ? 0.22 : p.friction,
    life: p.life || 6,
    floor: height * (p.floorRatio === undefined ? 0.86 : p.floorRatio),
    emitter: p.emitter || { x: width * 0.05, y: -height * 0.05, w: width * 0.9, h: height * 0.05 },
    velocity: { x: 0, y: 60 },
    colliders: p.colliders || [],
  });
  const t = frame / (p.fps || 30);
  const items = sim.at(t);
  ctx.save();
  ctx.fillStyle = p.color;
  for (const item of items) {
    const fade = p.life ? Math.max(0, 1 - item.age / (p.life * 1.25)) : 1;
    ctx.globalAlpha = (p.opacity === undefined ? 0.85 : p.opacity) * fade;
    ctx.beginPath();
    ctx.arc(item.x, item.y, item.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draw rigid bodies from a baked trajectory cache (tools/bake_rigid.mjs).
 *
 * The browser never runs physics: each body's [x, y, rotZ, rotW, size] per
 * frame was solved offline by Rapier at a fixed step. Playback is a pure
 * lookup, so it is deterministic and instant, and the bodies really tumble
 * and come to rest (positions and rotation both come from the cache).
 *
 * The cache is loaded asynchronously once per URL; until it arrives the
 * primitive draws nothing (a frame of empty ground, never a crash).
 *
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} frame Frame index.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @param {object} p Primitive parameters.
 * @returns {void}
 */
function rigid(ctx, frame, width, height, p) {
  const cache = rigidCache(p.src);
  if (!cache) return;
  const f = Math.max(0, Math.min(cache.frames - 1, Math.round(frame)));
  const row = cache.trajectory[f];
  if (!row) return;
  ctx.save();
  ctx.fillStyle = p.color;
  for (const body of row) {
    const [x, y, rz, rw, size] = body;
    // Quaternion z,w → 2D angle: theta = 2 atan2(z, w).
    const angle = 2 * Math.atan2(rz, rw);
    const alpha = (p.opacity === undefined ? 0.9 : p.opacity);
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    if ((p.shape || 'box') === 'box') {
      const hw = size, hh = size * 0.7;
      const c = Math.cos(angle), s = Math.sin(angle);
      const pts = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
      pts.forEach(([px, py], i) => {
        const rx = x + px * c - py * s;
        const ry = y + px * s + py * c;
        if (i === 0) ctx.moveTo(rx, ry); else ctx.lineTo(rx, ry);
      });
      ctx.closePath();
    } else {
      ctx.arc(x, y, size * 0.8, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Per-primitive rigid cache: URL → parsed cache (or null while loading).
 * @type {Map<string, object|null>}
 */
const rigidCaches = new Map();

/**
 * Fetch a rigid trajectory cache once (no-op in Node, where fetch of local
 * files is not available — the unit tests only check the cache shape).
 * @param {string} src URL path under the server root.
 * @returns {object|null} Cache or null.
 */
function rigidCache(src) {
  if (!src || typeof fetch !== 'function') return null;
  if (!rigidCaches.has(src)) {
    rigidCaches.set(src, null);
    fetch('/' + String(src).replace(/^\/+/, ''))
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => rigidCaches.set(src, data))
      .catch(() => rigidCaches.set(src, null));
  }
  return rigidCaches.get(src);
}

/**
 * Draw a 2D fluid dye field (stable-fluids simulation, see engine/modules/fluid.js).
 *
 * The simulation is stepped to the frame's time on a small grid, blitted into an
 * offscreen canvas and then scaled up smoothly over the frame — a real fluid,
 * not a fake gradient. It is deterministic (the same frame always redraws the
 * same field) because the simulator is seeded and stepped by frame index.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} frame Frame index.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @param {object} p Primitive parameters.
 * @returns {void}
 */
/**
 * Play back a baked fluid flipbook (tools/bake_fluid.mjs): per-frame base64
 * alpha grids, decoded to an ImageData and drawn scaled up with smoothing.
 *
 * Same trade as `rigid`: the expensive solve happened offline, so playback is
 * an array lookup — cheap and identical on every seek.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} frame Frame index.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @param {object} p Primitive parameters.
 * @returns {void}
 */
function fluidbook(ctx, frame, width, height, p) {
  const cache = fluidBookCache(p.src);
  if (!cache) return;
  const f = Math.max(0, cache.frames ? Math.min(cache.frames - 1, Math.round(frame * (cache.fps / (p.fps || 30)))) : 0, 0);
  const b64 = cache.data[Math.min(cache.data.length - 1, Math.round(f))];
  if (!b64) return;
  const bytes = base64Bytes(b64);
  const gw = cache.width;
  const gh = cache.height;
  let canvas = fluidBookCache.canvas;
  if (!canvas) {
    canvas = fluidBookCache.canvas = { c: null, img: null, gw: 0, gh: 0 };
  }
  if (!canvas.c || canvas.gw !== gw || canvas.gh !== gh) {
    canvas.c = document.createElement('canvas');
    canvas.c.width = gw;
    canvas.c.height = gh;
    canvas.gw = gw;
    canvas.gh = gh;
    canvas.img = canvas.c.getContext('2d').createImageData(gw, gh);
  }
  const image = canvas.img;
  const rgb = p.rgb || { r: 206, g: 220, b: 235 };
  for (let i = 0; i < gw * gh; i += 1) {
    const a = bytes[i] || 0;
    const o = i * 4;
    image.data[o] = rgb.r;
    image.data[o + 1] = rgb.g;
    image.data[o + 2] = rgb.b;
    image.data[o + 3] = a;
  }
  canvas.c.getContext('2d').putImageData(image, 0, 0);
  ctx.save();
  ctx.globalAlpha = p.opacity === undefined ? 0.95 : p.opacity;
  ctx.globalCompositeOperation = p.blend || 'screen';
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(canvas.c, 0, 0, width, height);
  ctx.restore();
}

/**
 * Per-URL flipbook cache.
 * @type {Map<string, object|null>}
 */
const fluidBookCaches = new Map();

/**
 * Fetch a fluid flipbook once.
 * @param {string} src URL path.
 * @returns {object|null} Cache or null while loading.
 */
function fluidBookCache(src) {
  if (!src || typeof fetch !== 'function') return null;
  if (!fluidBookCaches.has(src)) {
    fluidBookCaches.set(src, null);
    fetch('/' + String(src).replace(/^\/+/, ''))
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => fluidBookCaches.set(src, data))
      .catch(() => fluidBookCaches.set(src, null));
  }
  return fluidBookCaches.get(src);
}

/**
 * Decode base64 to bytes (works in the browser and in Node).
 * @param {string} b64 Base64 text.
 * @returns {Uint8Array} Bytes.
 */
function base64Bytes(b64) {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

function fluid(ctx, frame, width, height, p) {
  const grid = p.grid || 44;
  const simFps = p.simFps || 24;
  const aspect = width / height;
  const gw = aspect >= 1 ? grid : Math.max(12, Math.round(grid * aspect));
  const gh = aspect >= 1 ? Math.max(12, Math.round(grid / aspect)) : grid;

  // One simulator per primitive instance (keyed by the merged params object so
  // the state survives across frames); rewind/reset when the frame goes back.
  let state = fluidStates.get(p);
  if (!state) {
    const sim = new Fluid({
      width: gw, height: gh, seed: p.seed || 7,
      viscosity: p.viscosity === undefined ? 0.00004 : p.viscosity,
      diffusion: p.diffusion === undefined ? 0.00002 : p.diffusion,
      dissipation: p.dissipation === undefined ? 0.22 : p.dissipation,
    });
    sim.seedField(p.sources || 4);
    state = { sim, steps: 0, canvas: document.createElement('canvas') };
    fluidStates.set(p, state);
  }
  const sim = state.sim;
  const target = Math.round((frame / (p.fps || 30)) * simFps);
  if (target < state.steps) {
    // Rewind: rebuild from the same seed, then replay to the target.
    const fresh = new Fluid({
      width: gw, height: gh, seed: p.seed || 7,
      viscosity: p.viscosity === undefined ? 0.00004 : p.viscosity,
      diffusion: p.diffusion === undefined ? 0.00002 : p.diffusion,
      dissipation: p.dissipation === undefined ? 0.22 : p.dissipation,
    });
    fresh.seedField(p.sources || 4);
    state.sim = fresh;
    state.steps = 0;
  }
  const wind = p.wind === undefined ? 0 : p.wind;
  while (state.steps < target) {
    // A gentle constant wind keeps the dye drifting across the frame.
    state.sim.addForce(state.sim.w * 0.5, state.sim.h * 0.5, wind * 0.04, 0, Math.max(3, state.sim.w * 0.18));
    state.sim.step(1 / simFps);
    state.steps += 1;
  }
  const simNow = state.sim;
  const off = state.canvas;
  off.width = simNow.w;
  off.height = simNow.h;
  const octx = off.getContext('2d');
  const img = octx.createImageData(simNow.w, simNow.h);
  const color = p.rgb || parseHexColor(p.color) || { r: 206, g: 220, b: 235 };
  simNow.toRGBA(img.data, color);
  octx.putImageData(img, 0, 0);
  ctx.save();
  ctx.globalAlpha = (p.opacity === undefined ? 0.55 : p.opacity);
  ctx.globalCompositeOperation = p.blend || 'screen';
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, 0, 0, width, height);
  ctx.restore();
}

/** Per-primitive-instance fluid state (params object → live simulator). */
const fluidStates = new WeakMap();

/**
 * Parse a #RRGGBB colour into 0..255 channels.
 * @param {string} hex Colour string.
 * @returns {{r: number, g: number, b: number}|null} Channels or null.
 */
function parseHexColor(hex) {
  if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) return null;
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

/**
 * Every primitive the factory can draw.
 * @type {Record<string, {draw: Function, defaults: object, label: string}>}
 */
export const PRIMITIVES = {
  rain: { draw: rain, defaults: { density: 120, angle: 9, length: 90, speed: 9, width: 1.6 }, label: '雨丝' },
  snow: { draw: snow, defaults: { density: 90, size: 3, speed: 1.2, sway: 18 }, label: '雪' },
  dust: { draw: dust, defaults: { density: 160, size: 1.6, speed: 0.35 }, label: '浮尘' },
  stars: { draw: stars, defaults: { density: 140, size: 1.4 }, label: '星点' },
  grid: { draw: grid, defaults: { spacing: 60, width: 1 }, label: '网格' },
  scanlines: { draw: scanlines, defaults: { spacing: 4 }, label: '扫描线' },
  halftone: { draw: halftone, defaults: { spacing: 18, radius: 3 }, label: '半调网点' },
  bokeh: { draw: bokeh, defaults: { density: 12, radius: 60, speed: 0.25 }, label: '散景' },
  sweep: { draw: sweep, defaults: { width: 160, speed: 1.2 }, label: '扫光' },
  orbit: { draw: orbit, defaults: { radius: 180, count: 18, speed: 0.6, size: 3 }, label: '环绕点' },
  pulse: { draw: pulse, defaults: { count: 4, speed: 1.4, radius: 300, width: 2 }, label: '扩散环' },
  waveform: { draw: waveform, defaults: { amplitude: 60, frequency: 0.02, speed: 1, width: 2 }, label: '波形' },
  marquee: { draw: marquee, defaults: { fontSize: 28, speed: 1.6 }, label: '走字' },
  wash: { draw: wash, defaults: { count: 3, radius: 0.55, drift: 0.06, opacity: 0.2 }, label: '氛围光池' },
  debris: { draw: debris, defaults: { count: 140, size: 3, gravity: 1200, wind: 160, drag: 0.35, restitution: 0.42, friction: 0.22, life: 6, floorRatio: 0.86, fps: 30 }, label: '碰撞碎屑' },
  rigid: { draw: rigid, defaults: { src: '', shape: 'box', opacity: 0.9 }, label: '刚体回放' },
  fluid: { draw: fluid, defaults: { grid: 44, seed: 7, sources: 4, simFps: 24, wind: 0, dissipation: 0.22, opacity: 0.55, fps: 30 }, label: '流体染料' },
  fluidbook: { draw: fluidbook, defaults: { src: '', opacity: 0.95, fps: 30 }, label: '流体回放' },
};

/**
 * Create a primitive draw function with defaults applied.
 * @param {string} kind Primitive name.
 * @param {object} params Overrides.
 * @returns {Function} Draw function.
 */
export function createPrimitive(kind, params) {
  const primitive = PRIMITIVES[kind];
  if (!primitive) throw new Error('unknown primitive: ' + kind);
  const merged = Object.assign({}, primitive.defaults, params || {});
  return function draw(ctx, frame, width, height) {
    primitive.draw(ctx, frame, width, height, merged);
  };
}

/**
 * List the primitives, for the CLI and the tests.
 * @returns {{name: string, label: string, params: string[]}[]} Primitive list.
 */
export function listPrimitives() {
  return Object.entries(PRIMITIVES).map(([name, primitive]) => ({
    name,
    label: primitive.label,
    params: Object.keys(primitive.defaults),
  }));
}
