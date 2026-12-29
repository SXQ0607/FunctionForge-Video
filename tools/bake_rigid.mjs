/**
 * @file Pre-simulate rigid bodies with Rapier and bake a trajectory cache.
 *
 * The engine's particle layer (engine/modules/physics.js) is a hand-rolled
 * AABB bounce — fine for floating motes, wrong for real debris that tumbles,
 * stacks and settles. This tool runs a real rigid-body solver (Rapier, WASM)
 * once, offline, from t=0 at a fixed step, and writes each body's
 * position + quaternion per frame. Playback then only interpolates the cache
 * — the browser never runs physics, so playback is deterministic and instant.
 *
 * Bodies are seeded inside the frame area and dropped onto a floor; the
 * output is in frame pixels (y down) so the `debris` layer can draw them
 * without a projection step.
 *
 * Usage:
 *   node tools/bake_rigid.mjs --out codefilm/v5/assets/rigid.json \
 *     --count 24 --duration 6 --fps 30 --width 1080 --height 1920
 *
 * @module tools/bake_rigid
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import RAPIER from '@dimforge/rapier3d-compat';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

/**
 * Deterministic pseudo random generator (mulberry32).
 * @param {number} seed Seed.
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
 * Parse command line options.
 * @param {string[]} argv Arguments.
 * @returns {object} Options.
 */
function parseArgs(argv) {
  const options = {
    out: '', count: 24, duration: 6, fps: 30, width: 1080, height: 1920,
    seed: 7, gravity: 18, restitution: 0.35, friction: 0.7, floorRatio: 0.86,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const f = argv[i];
    if (f === '--out') options.out = argv[++i];
    else if (f === '--count') options.count = Number(argv[++i]);
    else if (f === '--duration') options.duration = Number(argv[++i]);
    else if (f === '--fps') options.fps = Number(argv[++i]);
    else if (f === '--width') options.width = Number(argv[++i]);
    else if (f === '--height') options.height = Number(argv[++i]);
    else if (f === '--seed') options.seed = Number(argv[++i]);
    else if (f === '--gravity') options.gravity = Number(argv[++i]);
    else if (f === '--restitution') options.restitution = Number(argv[++i]);
    else if (f === '--friction') options.friction = Number(argv[++i]);
    else if (f === '--floor-ratio') options.floorRatio = Number(argv[++i]);
  }
  return options;
}

/**
 * Run the simulation and build the trajectory cache.
 * @param {object} options Options.
 * @returns {object} Cache.
 */
async function simulate(options) {
  await RAPIER.init();
  const rng = mulberry32(options.seed);
  const width = options.width;
  const height = options.height;
  // Work in "metres" at 100 px per metre so Rapier's units stay human-scale.
  const PX_PER_M = 100;
  const worldW = width / PX_PER_M;
  const worldH = height / PX_PER_M;
  // Floor top sits at 1 - floorRatio from the frame's bottom, mirroring the
  // pixel-space `floor` field below. Note Rapier units: "metres" at 100 px/m,
  // so a gravity of 18 m/s² reads as ~1800 px/s² — deliberately snappy debris.
  const floorTop = worldH * (1 - options.floorRatio);
  const world = new RAPIER.World({ x: 0, y: -options.gravity, z: 0 });

  // Floor slab: top face at floorTop (y up).
  const floorBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(worldW / 2, floorTop - 0.2, 0));
  world.createCollider(RAPIER.ColliderDesc.cuboid(worldW / 2, 0.2, 1).setFriction(options.friction), floorBody);
  // Two side walls keep bodies inside the frame.
  for (const side of [-0.15, worldW + 0.15]) {
    const wall = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(side, worldH / 2, 0));
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.15, worldH / 2, 1), wall);
  }

  const bodies = [];
  for (let i = 0; i < options.count; i += 1) {
    const x = 0.3 + rng() * (worldW - 0.6);
    const y = worldH * 0.55 + rng() * worldH * 0.35;
    const size = 0.06 + rng() * 0.1;
    const rb = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, y, 0)
        .setRotation({ x: 0, y: 0, z: rng() * 0.6, w: 1 })
        .setAngvel({ x: 0, y: 0, z: (rng() - 0.5) * 9 })
        .setLinearDamping(0.15)
        .setAngularDamping(0.25),
    );
    const shape = i % 3 === 0
      ? RAPIER.ColliderDesc.ball(size * 0.8)
      : RAPIER.ColliderDesc.cuboid(size, size * 0.7, 0.02);
    world.createCollider(
      shape.setDensity(1).setRestitution(options.restitution).setFriction(options.friction),
      rb,
    );
    bodies.push({ rb, size, restY: y });
  }

  const frames = Math.round(options.duration * options.fps);
  // Rapier's default timestep is 1/60 s; step twice per film frame at 30 fps.
  const substeps = Math.max(1, Math.round(60 / options.fps));
  const track = body => bodies.map(({ rb, size }) => {
    const t = rb.translation();
    const r = rb.rotation();
    return [
      Math.round(t.x * PX_PER_M * 10) / 10,
      Math.round((worldH - t.y) * PX_PER_M * 10) / 10,
      Math.round(r.z * 1000) / 1000,
      Math.round(r.w * 1000) / 1000,
      Math.round(size * PX_PER_M * 10) / 10,
    ];
  });
  void track;
  const trajectory = [];
  trajectory.push(bodies.map(({ rb, size }) => {
    const t = rb.translation();
    const r = rb.rotation();
    return [
      Math.round(t.x * PX_PER_M * 10) / 10,
      Math.round((worldH - t.y) * PX_PER_M * 10) / 10,
      Math.round(r.z * 1000) / 1000,
      Math.round(r.w * 1000) / 1000,
      Math.round(size * PX_PER_M * 10) / 10,
    ];
  }));
  for (let f = 1; f < frames; f += 1) {
    for (let s = 0; s < substeps; s += 1) world.step();
    trajectory.push(bodies.map(({ rb, size }) => {
      const t = rb.translation();
      const r = rb.rotation();
      return [
        Math.round(t.x * PX_PER_M * 10) / 10,
        Math.round((worldH - t.y) * PX_PER_M * 10) / 10,
        Math.round(r.z * 1000) / 1000,
        Math.round(r.w * 1000) / 1000,
        Math.round(size * PX_PER_M * 10) / 10,
      ];
    }));
  }
  return {
    fps: options.fps,
    frames,
    width,
    height,
    floor: Math.round(height * options.floorRatio),
    count: options.count,
    // [x, y, rotZ, rotW, size] per body per frame.
    trajectory,
  };
}

/**
 * Entry point (guarded so the module can be imported by tests).
 * @returns {Promise<void>}
 */
async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!options.out) {
    console.error('usage: node tools/bake_rigid.mjs --out <rigid.json> [--count 24 --duration 6 --fps 30]');
    process.exitCode = 2;
    return;
  }
  const t0 = Date.now();
  const cache = await simulate(options);
  const outPath = path.resolve(root, options.out);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(cache), 'utf8');
  console.log('rigid -> ' + options.out + '  bodies=' + cache.count + '  frames=' + cache.frames
    + '  bytes=' + fs.statSync(outPath).size + '  ' + (Date.now() - t0) + 'ms');
}

if (process.argv[1] && process.argv[1].endsWith('bake_rigid.mjs')) {
  await main();
}

export { simulate };
