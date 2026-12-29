/**
 * @file Pure UV projection maths (no three.js import, so Node tests can run it).
 *
 * Two mappings the engine uses for meshes that arrive without an authored UV
 * set:
 *   - planar (XZ): fine for the nearly-flat sand table; a vertical wall
 *     collapses to one UV row and reads as stripes.
 *   - box (triplanar-style): pick the two axes orthogonal to the dominant
 *     normal component per vertex, so vertical faces get a real V span.
 *
 * @module functionforge/engine/uv
 */

/**
 * Planar XZ UVs normalised to the part's bounding box.
 * @param {ArrayLike<number>} positions Flat xyz.
 * @param {number} count Vertex count.
 * @param {number} repeatU Tiles in U.
 * @param {number} repeatV Tiles in V.
 * @returns {Float32Array} UV pairs.
 */
export function computePlanarUV(positions, count, repeatU = 1, repeatV = 1) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < count; i += 1) {
    const x = positions[i * 3];
    const z = positions[i * 3 + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const spanX = Math.max(1e-6, maxX - minX);
  const spanZ = Math.max(1e-6, maxZ - minZ);
  const uv = new Float32Array(count * 2);
  for (let i = 0; i < count; i += 1) {
    uv[i * 2] = ((positions[i * 3] - minX) / spanX) * repeatU;
    uv[i * 2 + 1] = ((positions[i * 3 + 2] - minZ) / spanZ) * repeatV;
  }
  return uv;
}

/**
 * Box (triplanar-style) UVs: project along the dominant normal axis and tile
 * in world units, so a wall gets as much texture per metre as a floor.
 * @param {ArrayLike<number>} positions Flat xyz.
 * @param {ArrayLike<number>} normals Flat xyz.
 * @param {number} count Vertex count.
 * @param {number} repeatU Tiles across the largest part extent.
 * @param {number} repeatV Tiles across the largest part extent.
 * @param {number} [scale] World units per model unit (0.01 for millimetre assets).
 * @returns {Float32Array} UV pairs.
 */
export function computeBoxUV(positions, normals, count, repeatU = 1, repeatV = 1, scale = 0.01) {
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < count; i += 1) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const spanX = Math.max(1e-6, (maxX - minX) * scale);
  const spanY = Math.max(1e-6, (maxY - minY) * scale);
  const spanZ = Math.max(1e-6, (maxZ - minZ) * scale);
  const tiles = Math.max(1, Math.max(repeatU, repeatV));
  const tile = Math.max(0.05, Math.max(spanX, spanY, spanZ) / tiles);
  const uv = new Float32Array(count * 2);
  for (let i = 0; i < count; i += 1) {
    const nx = Math.abs(normals[i * 3]);
    const ny = Math.abs(normals[i * 3 + 1]);
    const nz = Math.abs(normals[i * 3 + 2]);
    const px = positions[i * 3] * scale;
    const py = positions[i * 3 + 1] * scale;
    const pz = positions[i * 3 + 2] * scale;
    let u;
    let v;
    if (ny >= nx && ny >= nz) { u = px; v = pz; }       // up/down → XZ
    else if (nx >= nz) { u = pz; v = py; }              // left/right → ZY
    else { u = px; v = py; }                            // front/back → XY
    uv[i * 2] = u / tile;
    uv[i * 2 + 1] = v / tile;
  }
  return uv;
}
