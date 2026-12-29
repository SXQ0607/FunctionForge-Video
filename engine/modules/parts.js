/**
 * @file Parametric component library: real parts with structure, plus placement.
 *
 * The sandbox model is 8-vertex boxes and single cones. That is why the frame
 * reads as "a diagram" instead of "a place". This module gives the scene a
 * small library of *structured* parts — houses with eaves, a door and window
 * insets, trees with a trunk and layered canopy — generated from parameters,
 * and the placement queries the engine needs so nothing floats or overlaps:
 *
 *   groundHeight(surface, x, z)   the surface height at a point
 *   snapToGround(part, x, z)      lift a part so its base sits on the ground
 *   canPlace(boxes, box, margin)  reject overlaps against already-placed parts
 *
 * Everything is in the same millimetre / Z-up model space the geometry assets
 * use (scene.js maps model (x,y,z) to world ((x-cx)*0.01, z*0.01, (y-cz)*0.01)).
 *
 * @module functionforge/engine/parts
 */

/**
 * Push a quad (two triangles) into a mesh.
 * @param {object} mesh { positions: number[], normals: number[], indices: number[] }.
 * @param {number[][]} a First corner.
 * @param {number[][]} b Second.
 * @param {number[][]} c Third.
 * @param {number[][]} d Fourth.
 * @param {number[]} n Face normal.
 * @returns {void}
 */
function quad(mesh, a, b, c, d, n) {
  const base = mesh.positions.length / 3;
  for (const p of [a, b, c, d]) {
    mesh.positions.push(p[0], p[1], p[2]);
    mesh.normals.push(n[0], n[1], n[2]);
  }
  mesh.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/**
 * Append an axis-aligned box (optionally inset) to a mesh.
 * @param {object} mesh Target mesh.
 * @param {number} x0 Min x.
 * @param {number} y0 Min y.
 * @param {number} z0 Min z.
 * @param {number} x1 Max x.
 * @param {number} y1 Max y.
 * @param {number} z1 Max z.
 * @returns {void}
 */
function box(mesh, x0, y0, z0, x1, y1, z1) {
  quad(mesh, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
  quad(mesh, [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [0, 0, -1]);
  quad(mesh, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]);
  quad(mesh, [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0]);
  quad(mesh, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]);
  quad(mesh, [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0]);
}

/**
 * A house with real structure: walls, a raised plinth, a roof with eaves, a
 * door and window insets (drawn as thin recessed panels on the wall faces),
 * and a ridge line. All sizes in millimetres.
 * @param {object} [o] Options.
 * @param {number} [o.w] Footprint width (x).
 * @param {number} [o.d] Footprint depth (y).
 * @param {number} [o.h] Wall height (z).
 * @param {number} [o.eave] Eave overhang.
 * @param {number} [o.roof] Roof height.
 * @returns {{positions: number[], normals: number[], indices: number[]}} Part mesh.
 */
export function makeHouse(o = {}) {
  const w = o.w === undefined ? 46 : o.w;
  const d = o.d === undefined ? 36 : o.d;
  const h = o.h === undefined ? 30 : o.h;
  const eave = o.eave === undefined ? 3.5 : o.eave;
  const roofH = o.roof === undefined ? 27 : o.roof;
  const mesh = { positions: [], normals: [], indices: [] };
  const hw = w / 2;
  const hd = d / 2;

  // Plinth (a slightly larger base slab so the wall sits on the ground).
  box(mesh, -hw - 2, -hd - 2, 0, hw + 2, hd + 2, 3);
  // Walls.
  box(mesh, -hw, -hd, 3, hw, hd, h);
  // Roof: a 4-sided pyramid with eaves (a squat cone with radius = half-diagonal).
  const r = Math.hypot(hw + eave, hd + eave);
  const apex = [0, 0, h + roofH];
  const corners = [
    [-hw - eave, -hd - eave, h],
    [hw + eave, -hd - eave, h],
    [hw + eave, hd + eave, h],
    [-hw - eave, hd + eave, h],
  ];
  for (let i = 0; i < 4; i += 1) {
    const a = corners[i];
    const b = corners[(i + 1) % 4];
    const base = mesh.positions.length / 3;
    // Outward normal of this roof face.
    const u = [b[0] - a[0], b[1] - a[1], 0];
    const v = [apex[0] - a[0], apex[1] - a[1], apex[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const nl = Math.hypot(n[0], n[1], n[2]) || 1;
    n = [n[0] / nl, n[1] / nl, n[2] / nl];
    if (n[2] < 0) n = [-n[0], -n[1], -n[2]];
    for (const p of [a, b, apex]) {
      mesh.positions.push(p[0], p[1], p[2]);
      mesh.normals.push(n[0], n[1], n[2]);
    }
    mesh.indices.push(base, base + 1, base + 2);
  }
  // Door: a recessed panel on the -y face.
  const doorW = Math.min(12, w * 0.28);
  const doorH = Math.min(20, h * 0.66);
  box(mesh, -doorW / 2, -hd - 0.8, 3, doorW / 2, -hd, 3 + doorH);
  // Windows: two small panels on the +x face.
  const winW = Math.min(9, d * 0.28);
  const winH = Math.min(10, h * 0.36);
  for (const sx of [-1, 1]) {
    const cy = sx * (d * 0.24);
    box(mesh, hw, cy - winW / 2, 3 + h * 0.32, hw + 0.8, cy + winW / 2, 3 + h * 0.32 + winH);
  }
  // Chimney: a small box on the roof slope.
  box(mesh, hw * 0.42, -hd * 0.3, h + roofH * 0.35, hw * 0.42 + 5, -hd * 0.3 + 5, h + roofH + 6);
  void r;
  return mesh;
}

/**
 * A tree with a trunk and layered canopy (three stacked cones), so it reads as
 * a conifer at a distance instead of a single triangle.
 * @param {object} [o] Options.
 * @param {number} [o.h] Total height.
 * @param {number} [o.r] Canopy base radius.
 * @param {number} [o.layers] Canopy layers.
 * @returns {{positions: number[], normals: number[], indices: number[]}} Part mesh.
 */
export function makeTree(o = {}) {
  const h = o.h === undefined ? 34 : o.h;
  const r = o.r === undefined ? 10 : o.r;
  const layers = o.layers === undefined ? 3 : o.layers;
  const seg = 10;
  const mesh = { positions: [], normals: [], indices: [] };

  // Trunk: a tapered cylinder.
  const trunkH = h * 0.34;
  const trunkR = Math.max(1.2, r * 0.22);
  for (let i = 0; i < seg; i += 1) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const p0 = [Math.cos(a0) * trunkR, Math.sin(a0) * trunkR, 0];
    const p1 = [Math.cos(a1) * trunkR, Math.sin(a1) * trunkR, 0];
    const q0 = [Math.cos(a0) * trunkR * 0.8, Math.sin(a0) * trunkR * 0.8, trunkH];
    const q1 = [Math.cos(a1) * trunkR * 0.8, Math.sin(a1) * trunkR * 0.8, trunkH];
    const n = [Math.cos((a0 + a1) / 2), Math.sin((a0 + a1) / 2), 0];
    quad(mesh, p0, p1, q1, q0, n);
  }

  // Canopy: stacked cones, each narrower and higher.
  for (let l = 0; l < layers; l += 1) {
    const k = l / Math.max(1, layers - 1 || 1);
    const baseZ = trunkH * 0.7 + (h - trunkH * 0.7) * (l / layers) * 0.86;
    const layerR = r * (1 - 0.32 * l);
    const layerH = (h - baseZ) * 0.62;
    const apex = [0, 0, baseZ + layerH];
    for (let i = 0; i < seg; i += 1) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      const p0 = [Math.cos(a0) * layerR, Math.sin(a0) * layerR, baseZ];
      const p1 = [Math.cos(a1) * layerR, Math.sin(a1) * layerR, baseZ];
      const base = mesh.positions.length / 3;
      const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
      const v = [apex[0] - p0[0], apex[1] - p0[1], apex[2] - p0[2]];
      let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const nl = Math.hypot(n[0], n[1], n[2]) || 1;
      n = [n[0] / nl, n[1] / nl, n[2] / nl];
      if (n[2] < 0) n = [-n[0], -n[1], -n[2]];
      for (const p of [p0, p1, apex]) {
        mesh.positions.push(p[0], p[1], p[2]);
        mesh.normals.push(n[0], n[1], n[2]);
      }
      mesh.indices.push(base, base + 1, base + 2);
    }
    void k;
  }
  return mesh;
}

/**
 * Move a part mesh to a world position (translate + yaw), returning a new mesh.
 * @param {object} mesh Source mesh.
 * @param {number} x World x (model space, mm).
 * @param {number} y World y (model space, mm).
 * @param {number} z World z (model space, mm).
 * @param {number} [yaw] Rotation about Z in degrees.
 * @returns {{positions: number[], normals: number[], indices: number[]}} Placed mesh.
 */
export function place(mesh, x, y, z, yaw = 0) {
  const a = (yaw * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const positions = new Array(mesh.positions.length);
  const normals = new Array(mesh.normals.length);
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const px = mesh.positions[i];
    const py = mesh.positions[i + 1];
    const pz = mesh.positions[i + 2];
    positions[i] = px * c - py * s + x;
    positions[i + 1] = px * s + py * c + y;
    positions[i + 2] = pz + z;
    const nx = mesh.normals[i];
    const ny = mesh.normals[i + 1];
    const nz = mesh.normals[i + 2];
    normals[i] = nx * c - ny * s;
    normals[i + 1] = nx * s + ny * c;
    normals[i + 2] = nz;
  }
  return { positions, normals, indices: mesh.indices.slice() };
}

/**
 * Merge several meshes into one part (with index offsets).
 * @param {object[]} meshes Meshes to merge.
 * @returns {{positions: number[], normals: number[], indices: number[]}} Merged mesh.
 */
export function merge(meshes) {
  const out = { positions: [], normals: [], indices: [] };
  for (const m of meshes) {
    const offset = out.positions.length / 3;
    for (const v of m.positions) out.positions.push(v);
    for (const v of m.normals) out.normals.push(v);
    for (const i of m.indices) out.indices.push(i + offset);
  }
  return out;
}

/**
 * Compute a bounding box for a mesh list.
 * @param {object[]} meshes Meshes.
 * @returns {number[]} [minX, minY, minZ, maxX, maxY, maxZ].
 */
export function boundsOf(meshes) {
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const m of meshes) {
    for (let i = 0; i < m.positions.length; i += 3) {
      for (let c = 0; c < 3; c += 1) {
        const v = m.positions[i + c];
        if (v < b[c]) b[c] = v;
        if (v > b[c + 3]) b[c + 3] = v;
      }
    }
  }
  if (!b.every(Number.isFinite)) return [0, 0, 0, 0, 0, 0];
  return b;
}

/**
 * Height of the ground surface at a model-space point.
 *
 * The terrain is a list of superellipse terraces; the top-most containing
 * terrace wins. Pass `[]` for a flat bed at `base`.
 * @param {Array<{cx: number, cy: number, rx: number, ry: number, exponent: number, top: number}>} terraces
 * @param {number} x Model x (mm).
 * @param {number} y Model y (mm).
 * @param {number} [base] Fallback height.
 * @returns {number} Surface z (mm).
 */
export function groundHeight(terraces, x, y, base = 8) {
  let height = base;
  for (const t of terraces || []) {
    const dx = Math.abs(x - t.cx) / t.rx;
    const dy = Math.abs(y - t.cy) / t.ry;
    const v = Math.pow(dx, t.exponent) + Math.pow(dy, t.exponent);
    if (v <= 1) height = Math.max(height, t.top);
  }
  return height;
}

/**
 * Drop a footprint onto the ground: return the z offset that puts the part's
 * base on the surface (so nothing floats).
 * @param {number[]} bbox Part bbox [minX, minY, minZ, ...].
 * @param {number} surfaceZ Ground height at the part's origin.
 * @returns {number} z offset to add.
 */
export function snapToGround(bbox, surfaceZ) {
  return surfaceZ - bbox[2];
}

/**
 * Footprint overlap test in plan view (x/y), with a margin.
 * @param {number[]} a Bbox A [minX, minY, minZ, maxX, maxY, maxZ].
 * @param {number[]} b Bbox B.
 * @param {number} [margin] Extra clearance.
 * @returns {boolean} True when the two footprints overlap.
 */
export function overlaps(a, b, margin = 0) {
  return !(a[3] + margin <= b[0] || b[3] + margin <= a[0]
    || a[4] + margin <= b[1] || b[4] + margin <= a[1]);
}

/**
 * Can this footprint be placed without hitting an existing one?
 * @param {number[][]} placed Existing footprints.
 * @param {number[]} candidate Candidate footprint.
 * @param {number} [margin] Clearance.
 * @returns {boolean} True when free.
 */
export function canPlace(placed, candidate, margin = 0) {
  for (const box of placed) {
    if (overlaps(box, candidate, margin)) return false;
  }
  return true;
}

/**
 * Pack parts into the geometry asset the engine reads.
 * @param {Record<string, object>} parts Part name → mesh.
 * @param {object} [meta] Extra fields (units, route, markers, table).
 * @returns {object} Geometry asset.
 */
export function packAsset(parts, meta = {}) {
  const meshes = Object.values(parts);
  const bbox = boundsOf(meshes);
  return {
    schema: 'agentcad/1',
    units: 'mm',
    parts,
    bbox,
    route: meta.route || [],
    routeLength: meta.routeLength || 0,
    markers: meta.markers || [],
    table: meta.table || null,
  };
}
