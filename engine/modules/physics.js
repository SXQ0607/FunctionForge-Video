/**
 * @file Deterministic particle physics: gravity, wind, drag and collisions.
 *
 * The engine used to fake every moving particle with a closed-form formula
 * (`y = base - speed * t`), which cannot do three things a real shot needs:
 * accelerate, get pushed sideways by wind, or hit something and bounce.
 * This module is a small, seeded, fixed-step simulator that does all three.
 *
 * Every value is a pure function of (seed, params, step count): stepping the
 * same number of steps always yields the same positions, so a re-render is
 * frame-identical and a seek backwards is a reset plus a fast-forward.
 *
 * @module functionforge/engine/physics
 */

/**
 * Deterministic pseudo random generator (mulberry32).
 * @param {number} seed Seed value.
 * @returns {() => number} Generator in 0..1.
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
 * A closed axis-aligned box in screen space.
 * @typedef {{x: number, y: number, w: number, h: number}} Box
 */

/**
 * Create a particle system.
 *
 * Coordinate space is the frame itself (0..width, 0..height), y down, so the
 * layer can draw straight onto the 2D overlay without a projection step.
 *
 * @param {object} p Parameters.
 * @param {number} p.width Frame width.
 * @param {number} p.height Frame height.
 * @param {number} [p.count] Particle count.
 * @param {number} [p.seed] Seed.
 * @param {{x: number, y: number, w: number, h: number}} [p.emitter] Spawn box.
 * @param {{x: number, y: number}} [p.velocity] Initial velocity range.
 * @param {number} [p.gravity] Downward acceleration per second squared.
 * @param {number} [p.wind] Horizontal acceleration per second squared.
 * @param {number} [p.drag] Linear drag coefficient (per second).
 * @param {number} [p.restitution] Bounce elasticity on collision (0..1).
 * @param {number} [p.friction] Tangential loss on collision (0..1).
 * @param {Box[]} [p.colliders] Solid boxes the particles bounce off.
 * @param {number} [p.life] Seconds a particle lives before respawning (0 = forever).
 * @param {number} [p.size] Draw radius.
 * @param {number} [p.floor] Y of the floor line (defaults to frame height).
 * @returns {object} Simulator handle.
 */
export function createParticles(p) {
  const width = p.width || 1080;
  const height = p.height || 1920;
  const count = Math.max(1, Math.round(p.count === undefined ? 180 : p.count));
  const seed = p.seed === undefined ? 1 : p.seed;
  const emitter = p.emitter || { x: width * 0.1, y: height * 0.02, w: width * 0.8, h: height * 0.06 };
  const vel = p.velocity || { x: 0, y: 0 };
  const gravity = p.gravity === undefined ? 900 : p.gravity;
  const wind = p.wind === undefined ? 0 : p.wind;
  const drag = p.drag === undefined ? 0.06 : p.drag;
  const restitution = p.restitution === undefined ? 0.32 : p.restitution;
  const friction = p.friction === undefined ? 0.14 : p.friction;
  const colliders = p.colliders || [];
  const life = p.life === undefined ? 0 : p.life;
  const size = p.size === undefined ? 2.2 : p.size;
  const floorY = p.floor === undefined ? height : p.floor;
  const dt = 1 / 60;

  /** @type {{x: number, y: number, vx: number, vy: number, age: number, size: number}[]} */
  const items = [];
  let step = 0;
  let respawnRand = mulberry32(seed ^ 0x9e3779b9);

  /**
   * Reset one particle at a fresh spawn point.
   * @param {object} item Particle record.
   * @param {() => number} rand Generator.
   * @returns {void}
   */
  function spawn(item, rand) {
    item.x = emitter.x + rand() * emitter.w;
    item.y = emitter.y + rand() * emitter.h;
    item.vx = vel.x * (0.4 + rand() * 0.8);
    item.vy = vel.y * (0.4 + rand() * 0.8);
    item.age = 0;
    item.size = size * (0.5 + rand() * 0.8);
  }

  /**
   * Rebuild the whole field from the seed (used at construction and on rewind).
   * @returns {void}
   */
  function reset() {
    items.length = 0;
    step = 0;
    respawnRand = mulberry32(seed ^ 0x9e3779b9);
    const rand = mulberry32(seed);
    for (let i = 0; i < count; i += 1) {
      const item = { x: 0, y: 0, vx: 0, vy: 0, age: 0, size };
      spawn(item, rand);
      // Desynchronise ages so the field does not pulse as one block.
      item.age = rand() * (life || 1);
      items.push(item);
    }
  }

  /**
   * Resolve one collision against a solid box (circle vs AABB, axis-aligned).
   * Pushes the particle out along the shallowest axis and reflects the normal
   * velocity with restitution; the tangential velocity keeps friction.
   * @param {object} item Particle record.
   * @param {Box} box Collider box.
   * @returns {boolean} True when a collision was resolved.
   */
  function collide(item, box) {
    const nearestX = Math.max(box.x, Math.min(item.x, box.x + box.w));
    const nearestY = Math.max(box.y, Math.min(item.y, box.y + box.h));
    const dx = item.x - nearestX;
    const dy = item.y - nearestY;
    const r = item.size;
    if (dx * dx + dy * dy > r * r) return false;

    const overlapLeft = item.x + r - box.x;
    const overlapRight = box.x + box.w - (item.x - r);
    const overlapTop = item.y + r - box.y;
    const overlapBottom = box.y + box.h - (item.y - r);
    const minOverlap = Math.min(overlapLeft, overlapRight, overlapTop, overlapBottom);

    if (minOverlap === overlapTop) {
      item.y = box.y - r;
      if (item.vy > 0) item.vy = -item.vy * restitution;
      item.vx *= 1 - friction;
    } else if (minOverlap === overlapBottom) {
      item.y = box.y + box.h + r;
      if (item.vy < 0) item.vy = -item.vy * restitution;
      item.vx *= 1 - friction;
    } else if (minOverlap === overlapLeft) {
      item.x = box.x - r;
      if (item.vx > 0) item.vx = -item.vx * restitution;
      item.vy *= 1 - friction;
    } else {
      item.x = box.x + box.w + r;
      if (item.vx < 0) item.vx = -item.vx * restitution;
      item.vy *= 1 - friction;
    }
    return true;
  }

  /**
   * Advance the simulation by exactly one fixed step.
   * @returns {void}
   */
  function advance() {
    step += 1;
    const damping = Math.max(0, 1 - drag * dt);
    for (const item of items) {
      item.vy += gravity * dt;
      item.vx += wind * dt;
      item.vx *= damping;
      item.vy *= damping;
      item.x += item.vx * dt;
      item.y += item.vy * dt;
      item.age += dt;

      for (const box of colliders) collide(item, box);

      if (item.y > floorY - item.size) {
        item.y = floorY - item.size;
        if (item.vy > 0) item.vy = -item.vy * restitution;
        item.vx *= 1 - friction;
      }
      // The world is a box: leaving left/right re-enters from the other side so
      // wind never empties the frame.
      if (item.x < -item.size) item.x = width + item.size;
      if (item.x > width + item.size) item.x = -item.size;

      if (life > 0 && item.age >= life) {
        spawn(item, respawnRand);
      }
    }
  }

  /**
   * Step forward to the requested simulation time.
   * Seeking backwards resets and replays, so any frame is reproducible.
   * @param {number} t Seconds.
   * @returns {object[]} Particle records.
   */
  function at(t) {
    const target = Math.max(0, Math.round(t / dt));
    if (target < step) reset();
    while (step < target) advance();
    return items;
  }

  reset();

  return {
    count,
    dt,
    at,
    /** Current step index. */
    get step() { return step; },
    /** Raw particle list (tests read positions off this). */
    items,
  };
}

/**
 * A collision-free analytic fall (tests and cheap layers that need one
 * trajectory without the simulator).
 * @param {number} t Seconds.
 * @param {{y0: number, v0: number, gravity: number}} p Initial state.
 * @returns {{y: number, vy: number}} Position and velocity.
 */
export function fallAt(t, p) {
  const g = p.gravity === undefined ? 900 : p.gravity;
  return { y: p.y0 + p.v0 * t + 0.5 * g * t * t, vy: p.v0 + g * t };
}
