/**
 * @file Bake per-vertex ambient occlusion into an asset file the player reads.
 *
 * The realtime scene only has a directional shadow map — no bounce light, no
 * crevice darkening. This runs the offline path tracer's BVH over the model's
 * vertices, shoots cosine-weighted hemisphere rays from each vertex and writes
 * the escape fraction as `assets.ao`, which `scene3d` multiplies into vertex
 * colour. Buildings now sit on the ground, walls shade each other, and the
 * village reads as a place instead of a flat cut-out.
 *
 * Output is deterministic (seeded, fixed ray count), so the bake is repeatable
 * and can be committed next to the geometry.
 *
 * Usage:
 *   node tools/bake_ao.mjs --manifest codefilm/v5/film.manifest.json \
 *     --out codefilm/v5/assets/sandbox_parts_ao.json --rays 12
 *
 * @module tools/bake_ao
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bakeVertexAO } from '../engine/modules/pathtrace.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

/**
 * Parse command line options.
 * @param {string[]} argv Arguments.
 * @returns {object} Options.
 */
function parseArgs(argv) {
  const options = { manifest: '', out: '', rays: 12, maxDistance: 0.35, strength: 1, seed: 1 };
  for (let i = 0; i < argv.length; i += 1) {
    const f = argv[i];
    if (f === '--manifest') options.manifest = argv[++i];
    else if (f === '--out') options.out = argv[++i];
    else if (f === '--rays') options.rays = Number(argv[++i]);
    else if (f === '--max-distance') options.maxDistance = Number(argv[++i]);
    else if (f === '--strength') options.strength = Number(argv[++i]);
    else if (f === '--seed') options.seed = Number(argv[++i]);
  }
  return options;
}

const options = parseArgs(process.argv.slice(2));
if (!options.manifest || !options.out) {
  console.error('usage: node tools/bake_ao.mjs --manifest <film.manifest.json> --out <ao.json> [--rays 12] [--max-distance 0.35]');
  process.exitCode = 2;
} else {
  const manifestPath = path.resolve(root, options.manifest);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const geometryPath = manifest.assets && manifest.assets.geometry;
  if (!geometryPath) {
    console.error('manifest has no assets.geometry');
    process.exitCode = 1;
  } else {
    const geometry = JSON.parse(fs.readFileSync(path.resolve(root, geometryPath), 'utf8'));
    const t0 = Date.now();
    const ao = bakeVertexAO(geometry, {
      rays: options.rays,
      maxDistance: options.maxDistance,
      strength: options.strength,
      seed: options.seed,
    });
    // Round to 3 decimals: the value is multiplied into vertex colour, and a
    // shorter file diffs cleanly in git.
    const packed = {};
    let min = 1, max = 0, sum = 0, n = 0;
    for (const [name, values] of Object.entries(ao)) {
      packed[name] = values.map((v) => Math.round(v * 1000) / 1000);
      for (const v of packed[name]) { if (v < min) min = v; if (v > max) max = v; sum += v; n += 1; }
    }
    const outPath = path.resolve(root, options.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify({ rays: options.rays, maxDistance: options.maxDistance, parts: packed }), 'utf8');
    console.log('ao -> ' + options.out + '  parts=' + Object.keys(packed).length
      + '  verts=' + n + '  range=' + min.toFixed(2) + '..' + max.toFixed(2)
      + '  mean=' + (sum / Math.max(1, n)).toFixed(3) + '  ' + (Date.now() - t0) + 'ms');
  }
}
