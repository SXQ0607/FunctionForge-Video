/**
 * @file Space modelling: turn any OBJ file into a geometry asset the engine reads.
 *
 * The pipeline so far could only render the one sandbox the python generator
 * emits. This CLI closes the loop: give it any OBJ (exported from Blender,
 * SketchUp, agentcad, a downloaded model) and it writes the same flat JSON the
 * film assets use — positions / normals / indices per part — plus `bbox` and
 * an `autoRoles` map so the scene plan can colour parts it has never seen.
 *
 * No dependencies: the OBJ subset handled is v / vn / vt / f (triangles and
 * fans, quads triangulated), which is what every exporter writes by default.
 *
 * Usage:
 *   node tools/obj2asset.mjs --in model.obj --out codefilm/myfilm/assets/model.json \
 *     --part mymodel --up y --scale 0.001
 *
 * @module tools/obj2asset
 */

import fs from 'node:fs';
import path from 'node:path';
import { readGlb } from '../engine/modules/glb.js';

/**
 * Parse one OBJ file into flat arrays.
 * @param {string} text OBJ text.
 * @returns {{positions: number[], normals: number[], indices: number[]}} Raw arrays.
 */
export function parseObj(text) {
  const positions = [];
  const normals = [];
  const texcoords = [];
  const indexMap = new Map();
  const outPos = [];
  const outNrm = [];
  const indices = [];
  // Faces without vn get their geometric normal filled in a second pass.
  /** @type {{slot: number, tri: [number, number, number]}[]} */
  const computed = [];
  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts[0] === 'v') {
      positions.push(Number(parts[1]), Number(parts[2]), Number(parts[3]));
    } else if (parts[0] === 'vn') {
      normals.push(Number(parts[1]), Number(parts[2]), Number(parts[3]));
    } else if (parts[0] === 'vt') {
      texcoords.push(Number(parts[1]), Number(parts[2]));
    } else if (parts[0] === 'f') {
      // Fan-triangulate the face (handles triangles, quads and n-gons).
      const refs = parts.slice(1).map((token) => {
        const bits = token.split('/');
        return {
          v: parseInt(bits[0], 10) - 1,
          vt: bits[1] ? parseInt(bits[1], 10) - 1 : -1,
          vn: bits[2] ? parseInt(bits[2], 10) - 1 : -1,
        };
      });
      if (refs.length < 3) continue;
      for (let i = 1; i < refs.length - 1; i += 1) {
        const face = [refs[0], refs[i], refs[i + 1]];
        let triSlots = [];
        for (const r of face) {
          const key = r.v + '|' + r.vn + '|' + r.vt;
          let slot = indexMap.get(key);
          if (slot === undefined) {
            slot = outPos.length / 3;
            indexMap.set(key, slot);
            outPos.push(positions[r.v * 3], positions[r.v * 3 + 1], positions[r.v * 3 + 2]);
            if (r.vn >= 0) outNrm.push(normals[r.vn * 3], normals[r.vn * 3 + 1], normals[r.vn * 3 + 2]);
            else outNrm.push(0, 1, 0);
          }
          triSlots.push({ slot, v: r.v });
          indices.push(slot);
        }
        if (face.some((r) => r.vn < 0)) {
          computed.push({ slots: triSlots, face });
        }
      }
    }
  }
  // Second pass: geometric face normal for faces that had no vn. The engine's
  // model convention is Z-up (scene.js maps model z → world Y, model y → world
  // Z), so "up" here is +Z. Orient toward +Z so a face is never lit from below
  // whichever winding the exporter used.
  for (const entry of computed) {
    const p = entry.face.map((r) => [positions[r.v * 3], positions[r.v * 3 + 1], positions[r.v * 3 + 2]]);
    const u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
    const v = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(n[0], n[1], n[2]) || 1;
    n = n.map((c) => c / len);
    if (n[2] < 0) n = n.map((c) => -c);
    for (const s of entry.slots) {
      const r = entry.face.find((f) => f.v === s.v) || entry.face[0];
      if (r.vn >= 0) continue;
      outNrm[s.slot * 3] = n[0];
      outNrm[s.slot * 3 + 1] = n[1];
      outNrm[s.slot * 3 + 2] = n[2];
    }
  }
  void texcoords;
  return { positions: outPos, normals: outNrm, indices };
}

/**
 * Convert a raw part into the asset contract (mm units, Y-up, bbox included).
 * @param {object} raw Parser output.
 * @param {object} options { scale, up }.
 * @returns {{positions: number[], normals: number[], indices: number[]}} Normalised part.
 */
export function normalisePart(raw, options = {}) {
  const scale = options.scale === undefined ? 100 : options.scale;
  // toWorld maps model (x, y, z) -> world (x, z, y), so the asset stores
  // model-space data with the same axes the sandbox generator uses.
  const up = options.up || 'y';
  const pos = raw.positions.slice();
  if (up === 'z') {
    // Z-up (Blender / CAD) → Y-up: rotate -90° about X.
    for (let i = 0; i < pos.length; i += 3) {
      const y = pos[i + 1];
      const z = pos[i + 2];
      pos[i + 1] = -z;
      pos[i + 2] = y;
    }
  }
  if (scale !== 1) for (let i = 0; i < pos.length; i += 1) pos[i] *= scale;

  const bbox = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) {
    if (pos[i] < bbox[0]) bbox[0] = pos[i];
    if (pos[i + 1] < bbox[1]) bbox[1] = pos[i + 1];
    if (pos[i + 2] < bbox[2]) bbox[2] = pos[i + 2];
    if (pos[i] > bbox[3]) bbox[3] = pos[i];
    if (pos[i + 1] > bbox[4]) bbox[4] = pos[i + 1];
    if (pos[i + 2] > bbox[5]) bbox[5] = pos[i + 2];
  }
  if (!bbox.every(Number.isFinite)) bbox.splice(0, 6, 0, 0, 0, 0, 0, 0);
  return { positions: pos, normals: raw.normals.slice(), indices: raw.indices.slice(), bbox };
}

/**
 * The palette roles a newly imported part may borrow (the scene plan enum).
 * @returns {string[]} Role names from plan.js PART_ROLE values.
 */
export function defaultRoles() {
  return ['bed', 'frame', 'terraceLow', 'terraceMid', 'terraceRidge', 'terracePeak',
    'terraceEast', 'terraceEastPeak', 'river', 'road', 'bridge', 'village', 'roofs',
    'forest', 'outpost', 'chips', 'tufts', 'stakes'];
}

/**
 * Entry point. Accepts .obj or .glb/.gltf-binary; the output is always the
 * same flat asset the engine reads.
 * @returns {void}
 */
function main() {
  const options = { in: '', out: '', part: '', scale: 100, up: 'y' };
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 1) {
    const f = argv[i];
    if (f === '--in') options.in = argv[++i];
    else if (f === '--out') options.out = argv[++i];
    else if (f === '--part') options.part = argv[++i];
    else if (f === '--scale') options.scale = Number(argv[++i]);
    else if (f === '--up') options.up = argv[++i];
  }
  if (!options.in || !options.out) {
    console.error('usage: node tools/obj2asset.mjs --in <model.obj|model.glb> --out <assets/model.json> [--part name] [--scale 100] [--up y|z]');
    process.exitCode = 2;
    return;
  }
  const inputPath = path.resolve(options.in);
  const ext = path.extname(inputPath).toLowerCase();
  const asset = {
    schema: 'agentcad/1',
    units: 'mm',
    source: path.basename(inputPath),
    imported: true,
  };
  if (ext === '.glb') {
    // GLB is already Y-up metres; readGlb does the axis swap + ×1000 to mm.
    const parsed = readGlb(fs.readFileSync(inputPath), { partName: options.part || undefined });
    asset.bbox = parsed.bbox;
    asset.parts = parsed.parts;
    fs.mkdirSync(path.dirname(path.resolve(options.out)), { recursive: true });
    fs.writeFileSync(path.resolve(options.out), JSON.stringify(asset), 'utf8');
    console.log('imported ' + options.in + ' -> ' + options.out
      + '  parts=' + parsed.info.parts + '  verts=' + parsed.info.vertices
      + '  tris=' + parsed.info.triangles
      + '  bbox=' + parsed.bbox.map((n) => Number(n.toFixed(2))).join(','));
    return;
  }
  const text = fs.readFileSync(inputPath, 'utf8');
  const raw = parseObj(text);
  const part = normalisePart(raw, { scale: options.scale, up: options.up });
  const name = options.part || path.basename(inputPath, ext);
  asset.bbox = part.bbox;
  asset.parts = { [name]: { positions: part.positions, normals: part.normals, indices: part.indices } };
  fs.mkdirSync(path.dirname(path.resolve(options.out)), { recursive: true });
  fs.writeFileSync(path.resolve(options.out), JSON.stringify(asset), 'utf8');
  console.log('imported ' + options.in + ' -> ' + options.out
    + '  part=' + name + '  verts=' + part.positions.length / 3
    + '  tris=' + part.indices.length / 3
    + '  bbox=' + part.bbox.map((n) => Number(n.toFixed(2))).join(','));
}

if (process.argv[1] && process.argv[1].endsWith('obj2asset.mjs')) {
  main();
}
