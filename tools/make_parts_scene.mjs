/**
 * @file Rebuild the sandbox village and forest from structured parts.
 *
 * `tools/make_sandbox.py` produces 8-vertex boxes and single-cone trees, which
 * is why the frame reads as a diagram. This script keeps the same sand-table
 * layout (same terraces, same village centre, same seeded placement) but
 * swaps the village and the forest for the structured parts in
 * `engine/modules/parts.js` — houses with plinth, eaves, door, windows and a
 * chimney; conifers with a trunk and three canopy layers — placed with
 * `groundHeight` / `snapToGround` / `canPlace` so nothing floats or overlaps.
 *
 * Output is a geometry asset with the same contract the engine already reads.
 *
 * Usage:
 *   node tools/make_parts_scene.mjs --in codefilm/v5/assets/sandbox.json \
 *     --out codefilm/v5/assets/sandbox_parts.json
 *
 * @module tools/make_parts_scene
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  makeHouse, makeTree, place, merge, boundsOf, groundHeight, snapToGround, canPlace, packAsset,
} from '../engine/modules/parts.js';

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
 * The sand table's terrace stack, mirrored from tools/make_sandbox.py.
 * Each entry: { cx, cy, rx, ry, exponent, top } in model millimetres.
 */
export const TERRACES = [
  { cx: 450, cy: 310, rx: 424, ry: 284, exponent: 3.4, top: 15 },
  { cx: 248, cy: 438, rx: 252, ry: 150, exponent: 3.0, top: 28 },
  { cx: 232, cy: 468, rx: 148, ry: 86, exponent: 3.0, top: 45 },
  { cx: 210, cy: 484, rx: 60, ry: 34, exponent: 2.6, top: 58 },
  { cx: 726, cy: 168, rx: 132, ry: 86, exponent: 3.0, top: 31 },
  { cx: 734, cy: 162, rx: 60, ry: 36, exponent: 2.6, top: 42 },
];

/**
 * Build the structured village + forest meshes.
 * @param {object} [options] Options.
 * @returns {{parts: object, placed: number}} Parts and placement count.
 */
export function buildStructured(options = {}) {
  const seed = options.seed || 7;
  const rng = mulberry32(seed);
  const base = 8;
  const villageCx = 676;
  const villageCy = 432;
  const houses = [];
  const placed = [];
  const houseKinds = [
    { w: 46, d: 36, h: 30, roof: 27 },
    { w: 36, d: 30, h: 24, roof: 23 },
    { w: 58, d: 42, h: 40, roof: 33 },
  ];

  // 4x4 grid around the village centre, same cadence as make_sandbox.py.
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 4; col += 1) {
      const x = villageCx - 96 + col * 64 + (rng() - 0.5) * 18;
      const y = villageCy - 70 + row * 54 + (rng() - 0.5) * 18;
      const kind = houseKinds[Math.floor(rng() * houseKinds.length)];
      const yaw = (rng() - 0.5) * 48;
      const mesh = makeHouse(kind);
      const b = boundsOf([mesh]);
      const r = Math.max(Math.abs(b[0]), Math.abs(b[3]), Math.abs(b[1]), Math.abs(b[4]));
      const footprint = [-r, -r, 0, r, r, 0];
      const abs = [footprint[0] + x, footprint[1] + y, 0, footprint[3] + x, footprint[4] + y, 0];
      if (!canPlace(placed, abs, 8)) continue;
      placed.push(abs);
      const surface = groundHeight(TERRACES, x, y, base);
      const z = snapToGround(b, surface);
      houses.push(place(mesh, x, y, z, yaw));
    }
  }

  // Trees: conifers around the village, kept clear of the village and each
  // other; three canopy layers each.
  const trees = [];
  const treePlaced = placed.slice();
  for (let i = 0; i < 64; i += 1) {
    const x = 40 + rng() * 820;
    const y = 40 + rng() * 540;
    const dist = Math.hypot(x - villageCx, y - villageCy);
    if (dist < 118) continue;
    const scale = 0.7 + rng() * 0.7;
    const mesh = makeTree({ h: 34 * scale, r: 10 * scale, layers: 3 });
    const b = boundsOf([mesh]);
    const abs = [b[0] + x, b[1] + y, 0, b[3] + x, b[4] + y, 0];
    if (!canPlace(treePlaced, abs, 6)) continue;
    treePlaced.push(abs);
    const surface = groundHeight(TERRACES, x, y, base);
    trees.push(place(mesh, x, y, snapToGround(b, surface), rng() * 360));
  }

  return {
    parts: {
      village: merge(houses),
      forest: merge(trees),
    },
    houses: houses.length,
    trees: trees.length,
  };
}

const isMain = process.argv[1] && process.argv[1].endsWith('make_parts_scene.mjs');
if (isMain) {
  const argv = process.argv.slice(2);
  let input = '';
  let output = '';
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--in') input = argv[++i];
    else if (argv[i] === '--out') output = argv[++i];
  }
  if (!input || !output) {
    console.error('usage: node tools/make_parts_scene.mjs --in <sandbox.json> --out <sandbox_parts.json>');
    process.exitCode = 2;
  } else {
    const geometry = JSON.parse(fs.readFileSync(path.resolve(root, input), 'utf8'));
    const built = buildStructured({ seed: 7 });
    // Keep every non-village/forest part as-is; swap the two structural ones.
    const parts = Object.assign({}, geometry.parts, built.parts);
    const asset = packAsset(parts, {
      route: geometry.route,
      routeLength: geometry.routeLength,
      markers: geometry.markers,
      table: geometry.table,
    });
    fs.writeFileSync(path.resolve(root, output), JSON.stringify(asset), 'utf8');
    console.log('parts scene -> ' + output
      + '  houses=' + built.houses + ' trees=' + built.trees
      + '  parts=' + Object.keys(parts).length
      + '  tris=' + Object.values(parts).reduce((n, p) => n + p.indices.length / 3, 0));
  }
}
