/**
 * @file Bake a stable-fluids dye playback into a compact frame cache.
 *
 * Running a 2D fluid solve inside the player costs CPU every frame and makes
 * seeking expensive (the field must be replayed from t=0). Baking it offline
 * once, like a flipbook, turns playback into a pure array lookup — the same
 * "pre-simulate, replay by table" approach the rigid cache uses.
 *
 * Output is a small JSON: per frame, the dye field quantised to 8-bit alpha at
 * a coarse grid (the player scales it up with bilinear smoothing, which is what
 * makes it read as smoke rather than pixels).
 *
 * Usage:
 *   node tools/bake_fluid.mjs --out codefilm/v5/assets/fluid_flipbook.json \
 *     --grid 48 --fps 24 --seconds 6
 *
 * @module tools/bake_fluid
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Fluid } from '../engine/modules/fluid.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

/**
 * Parse command line options.
 * @param {string[]} argv Arguments.
 * @returns {object} Options.
 */
function parseArgs(argv) {
  const options = {
    out: '', grid: 44, fps: 24, seconds: 6, seed: 7, sources: 6,
    wind: 2.2, dissipation: 0.12, viscosity: 0.00004,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const f = argv[i];
    if (f === '--out') options.out = argv[++i];
    else if (f === '--grid') options.grid = Number(argv[++i]);
    else if (f === '--fps') options.fps = Number(argv[++i]);
    else if (f === '--seconds') options.seconds = Number(argv[++i]);
    else if (f === '--seed') options.seed = Number(argv[++i]);
    else if (f === '--sources') options.sources = Number(argv[++i]);
    else if (f === '--wind') options.wind = Number(argv[++i]);
    else if (f === '--dissipation') options.dissipation = Number(argv[++i]);
  }
  return options;
}

/**
 * Simulate once and collect per-frame alpha grids.
 * @param {object} options Options.
 * @returns {object} Flipbook cache.
 */
export function bake(options) {
  const fluid = new Fluid({
    width: options.grid,
    height: options.grid,
    seed: options.seed,
    viscosity: options.viscosity,
    diffusion: 0.00002,
    dissipation: options.dissipation,
  });
  fluid.seedField(options.sources);
  const frames = Math.max(1, Math.round(options.seconds * options.fps));
  const dt = 1 / options.fps;
  const out = [];
  for (let f = 0; f < frames; f += 1) {
    // Gentle wind keeps the dye drifting across the frame.
    fluid.addForce(fluid.w * 0.5, fluid.h * 0.5, options.wind * 0.04, 0, Math.max(3, fluid.w * 0.18));
    fluid.step(dt);
    // 8-bit alpha with a gamma lift (same curve as Fluid.toRGBA): the dye
    // spreads thin and would otherwise vanish on a linear scale.
    const alpha = Buffer.alloc(fluid.n);
    for (let i = 0; i < fluid.n; i += 1) {
      const v = Math.pow(Math.min(1, Math.max(0, fluid.d[i])), 0.55);
      alpha[i] = Math.round(v * 255);
    }
    out.push(alpha.toString('base64'));
  }
  return {
    grid: options.grid,
    width: fluid.w,
    height: fluid.h,
    fps: options.fps,
    frames: out.length,
    // One base64 blob per frame; decode to width*height bytes of alpha.
    data: out,
  };
}

/**
 * Entry point, guarded so tests can import `bake` without running the CLI.
 * @returns {void}
 */
function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!options.out) {
    console.error('usage: node tools/bake_fluid.mjs --out <fluid_flipbook.json> [--grid 44 --fps 24 --seconds 6]');
    process.exitCode = 2;
    return;
  }
  const t0 = Date.now();
  const cache = bake(options);
  const outPath = path.resolve(root, options.out);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(cache), 'utf8');
  console.log('fluid flipbook -> ' + options.out + '  grid=' + cache.width + 'x' + cache.height
    + '  frames=' + cache.frames + '  bytes=' + fs.statSync(outPath).size + '  ' + (Date.now() - t0) + 'ms');
}

if (process.argv[1] && process.argv[1].endsWith('bake_fluid.mjs')) {
  main();
}
