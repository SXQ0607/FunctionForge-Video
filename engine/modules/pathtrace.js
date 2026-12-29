/**
 * @file A small CPU path tracer: real global illumination for baked plates.
 *
 * The realtime engine is a WebGL rasteriser — no bounce light, no soft shadows.
 * This module is the offline half: it takes the same triangles the scene layer
 * renders, builds a BVH, and traces cosine-weighted hemisphere paths with a
 * shadowed directional key light. Output is a linear HDR buffer, which the CLI
 * (tools/pathtrace.mjs) tonemaps and writes as a PNG plate.
 *
 * It is deliberately small (no texture sampling, no specular — the films are
 * matte sand tables) and deterministic: the same seed and sample count always
 * produce the same plate.
 *
 * @module functionforge/engine/pathtrace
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
 * Build a triangle list from the flat geometry asset.
 * @param {object} geometry { parts: { name: { positions, indices } }, bbox }.
 * @param {object} options { center: {x,z}, colors: { partName: [r,g,b] } }.
 * @returns {{tris: Float32Array, count: number, bounds: object}} Triangle soup.
 */
export function buildTriangles(geometry, options = {}) {
  const center = options.center || { x: 0, z: 0 };
  const colors = options.colors || {};
  const tris = [];
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const name of Object.keys(geometry.parts || {})) {
    const part = geometry.parts[name];
    const pos = part.positions || [];
    const idx = part.indices || [];
    const c = colors[name] || [0.7, 0.75, 0.8];
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3;
      const b = idx[i + 1] * 3;
      const d = idx[i + 2] * 3;
      // Same world transform as scene.js toWorld: mm → m, Y↔Z swap.
      const ax = (pos[a] - center.x) * 0.01, ay = pos[a + 2] * 0.01, az = (pos[a + 1] - center.z) * 0.01;
      const bx = (pos[b] - center.x) * 0.01, by = pos[b + 2] * 0.01, bz = (pos[b + 1] - center.z) * 0.01;
      const cx = (pos[d] - center.x) * 0.01, cy = pos[d + 2] * 0.01, cz = (pos[d + 1] - center.z) * 0.01;
      // Face normal from the winding, pointing up-ish for lighting sanity.
      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cx - ax, vy = cy - ay, vz = cz - az;
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
      tris.push(ax, ay, az, bx, by, bz, cx, cy, cz, nx, ny, nz, c[0], c[1], c[2]);
      for (const [x, y, z] of [[ax, ay, az], [bx, by, bz], [cx, cy, cz]]) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
    }
  }
  return {
    data: Float32Array.from(tris),
    count: tris.length / 15,
    bounds: { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] },
  };
}

/**
 * A flat BVH over the triangle soup (median split on the longest axis).
 */
class BVH {
  /**
   * @param {Float32Array} data Interleaved triangles, 15 floats each.
   * @param {number} count Triangle count.
   */
  constructor(data, count) {
    this.data = data;
    this.count = count;
    this.order = new Int32Array(count);
    for (let i = 0; i < count; i += 1) this.order[i] = i;
    this.nodes = [];
    this.build(0, count);
  }

  /**
   * Axis-aligned bounds of a triangle range.
   * @param {number} start Start index.
   * @param {number} end End index.
   * @returns {{min: number[], max: number[]}} Bounds.
   */
  boundsOf(start, end) {
    const d = this.data;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let k = start; k < end; k += 1) {
      const i = this.order[k] * 15;
      for (let v = 0; v < 3; v += 1) {
        for (let c = 0; c < 3; c += 1) {
          const val = d[i + v * 3 + c];
          if (val < min[c]) min[c] = val;
          if (val > max[c]) max[c] = val;
        }
      }
    }
    return { min, max };
  }

  /**
   * Recursively build the node tree.
   * @param {number} start Start index in order.
   * @param {number} end End index.
   * @returns {number} Node index.
   */
  build(start, end) {
    const b = this.boundsOf(start, end);
    const node = { min: b.min, max: b.max, start, end, left: -1, right: -1 };
    const index = this.nodes.length;
    this.nodes.push(node);
    if (end - start <= 6) return index;
    const size = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
    const axis = size[0] > size[1] ? (size[0] > size[2] ? 0 : 2) : (size[1] > size[2] ? 1 : 2);
    const mid = (start + end) >> 1;
    // Partial sort around the median by the chosen axis centroid.
    const d = this.data;
    const arr = Array.from(this.order.subarray(start, end));
    arr.sort((p, q) => {
      const pi = p * 15 + axis, qi = q * 15 + axis;
      return (d[pi] + d[pi + 3] + d[pi + 6]) - (d[qi] + d[qi + 3] + d[qi + 6]);
    });
    for (let k = start; k < end; k += 1) this.order[k] = arr[k - start];
    node.left = this.build(start, mid);
    node.right = this.build(mid, end);
    return index;
  }

  /**
   * Find the nearest hit for a ray.
   * @param {number[]} o Origin.
   * @param {number[]} dir Direction (normalised).
   * @param {number} maxT Current nearest distance.
   * @returns {object|null} { t, tri, nx, ny, nz, albedo } or null.
   */
  hit(o, dir, maxT = Infinity) {
    const stack = [0];
    let best = null;
    let bestT = maxT;
    const d = this.data;
    const inv = [1 / (dir[0] || 1e-9), 1 / (dir[1] || 1e-9), 1 / (dir[2] || 1e-9)];
    while (stack.length) {
      const ni = stack.pop();
      const node = this.nodes[ni];
      // Slab test.
      let tmin = 0, tmax = bestT;
      let ok = true;
      for (let c = 0; c < 3; c += 1) {
        let t1 = (node.min[c] - o[c]) * inv[c];
        let t2 = (node.max[c] - o[c]) * inv[c];
        if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) { ok = false; break; }
      }
      if (!ok) continue;
      if (node.left < 0) {
        for (let k = node.start; k < node.end; k += 1) {
          const triIndex = this.order[k];
          const i = triIndex * 15;
          const ax = d[i], ay = d[i + 1], az = d[i + 2];
          const bx = d[i + 3] - ax, by = d[i + 4] - ay, bz = d[i + 5] - az;
          const cx = d[i + 6] - ax, cy = d[i + 7] - ay, cz = d[i + 8] - az;
          const px = dir[1] * cz - dir[2] * cy;
          const py = dir[2] * cx - dir[0] * cz;
          const pz = dir[0] * cy - dir[1] * cx;
          const det = bx * px + by * py + bz * pz;
          if (Math.abs(det) < 1e-12) continue;
          const invDet = 1 / det;
          const tx = o[0] - ax, ty = o[1] - ay, tz = o[2] - az;
          const u = (tx * px + ty * py + tz * pz) * invDet;
          if (u < 0 || u > 1) continue;
          const qx = ty * bz - tz * by;
          const qy = tz * bx - tx * bz;
          const qz = tx * by - ty * bx;
          const v = (dir[0] * qx + dir[1] * qy + dir[2] * qz) * invDet;
          if (v < 0 || u + v > 1) continue;
          const t = (cx * qx + cy * qy + cz * qz) * invDet;
          if (t > 1e-5 && t < bestT) {
            bestT = t;
            best = { t, tri: triIndex, nx: d[i + 9], ny: d[i + 10], nz: d[i + 11], albedo: [d[i + 12], d[i + 13], d[i + 14]] };
          }
        }
      } else {
        stack.push(node.left, node.right);
      }
    }
    return best;
  }
}

/**
 * Cosine-weighted hemisphere sample around a normal.
 * @param {number} nx Normal x.
 * @param {number} ny Normal y.
 * @param {number} nz Normal z.
 * @param {() => number} rnd Random.
 * @returns {number[]} Sample direction.
 */
function hemisphere(nx, ny, nz, rnd) {
  const u1 = rnd();
  const u2 = rnd();
  const r = Math.sqrt(u1);
  const phi = 2 * Math.PI * u2;
  const lx = r * Math.cos(phi);
  const lz = r * Math.sin(phi);
  const ly = Math.sqrt(Math.max(0, 1 - u1));
  // Build an orthonormal basis around the normal.
  let ax = Math.abs(ny) < 0.9 ? 0 : 1;
  let bx = ax;
  const tx = ny * nz * ax, ty = ax === 0 ? 0 : -nz, tz = -ny;
  const tl = Math.hypot(tx, ty, tz) || 1;
  const t1 = [tx / tl, ty / tl, tz / tl];
  const t2 = [ny * t1[2] - nz * t1[1], nz * t1[0] - nx * t1[2], nx * t1[1] - ny * t1[0]];
  return [
    nx * ly + t1[0] * lx + t2[0] * lz,
    ny * ly + t1[1] * lx + t2[1] * lz,
    nz * ly + t1[2] * lx + t2[2] * lz,
  ];
}

/**
 * Trace one path sample.
 * @param {BVH} bvh BVH.
 * @param {object} scene Scene constants.
 * @param {number[]} o Origin.
 * @param {number[]} dir Direction.
 * @param {() => number} rnd Random.
 * @returns {number[]} Linear RGB.
 */
function traceOne(bvh, scene, o, dir, rnd) {
  const out = [0, 0, 0];
  const throughput = [1, 1, 1];
  const origin = [o[0], o[1], o[2]];
  const d = [dir[0], dir[1], dir[2]];
  for (let depth = 0; depth < scene.maxDepth; depth += 1) {
    const hit = bvh.hit(origin, d);
    if (!hit) {
      // Sky gradient.
      const sky = 0.5 * (d[1] + 1);
      out[0] += throughput[0] * (scene.sky[0] + (scene.skyTop[0] - scene.sky[0]) * sky) * scene.skyStrength;
      out[1] += throughput[1] * (scene.sky[1] + (scene.skyTop[1] - scene.sky[1]) * sky) * scene.skyStrength;
      out[2] += throughput[2] * (scene.sky[2] + (scene.skyTop[2] - scene.sky[2]) * sky) * scene.skyStrength;
      break;
    }
    const albedo = hit.albedo;
    // Direct key light with a shadow ray.
    const nl = Math.max(0, hit.nx * scene.lightDir[0] + hit.ny * scene.lightDir[1] + hit.nz * scene.lightDir[2]);
    if (nl > 0 && scene.lightColor) {
      const lx = hit.nx * 1e-4 + origin[0] + d[0] * hit.t;
      const ly = hit.ny * 1e-4 + origin[1] + d[1] * hit.t;
      const lz = hit.nz * 1e-4 + origin[2] + d[2] * hit.t;
      const shadow = bvh.hit([lx, ly, lz], scene.lightDir, 60);
      if (!shadow) {
        const k = nl * scene.lightStrength;
        out[0] += throughput[0] * albedo[0] * scene.lightColor[0] * k / Math.PI;
        out[1] += throughput[1] * albedo[1] * scene.lightColor[1] * k / Math.PI;
        out[2] += throughput[2] * albedo[2] * scene.lightColor[2] * k / Math.PI;
      }
    }
    // Indirect: cosine-weighted bounce.
    if (depth + 1 >= scene.maxDepth) break;
    const bounce = hemisphere(hit.nx, hit.ny, hit.nz, rnd);
    for (let c = 0; c < 3; c += 1) throughput[c] *= albedo[c] * 0.92;
    origin[0] = hit.nx * 1e-4 + origin[0] + d[0] * hit.t;
    origin[1] = hit.ny * 1e-4 + origin[1] + d[1] * hit.t;
    origin[2] = hit.nz * 1e-4 + origin[2] + d[2] * hit.t;
    d[0] = bounce[0]; d[1] = bounce[1]; d[2] = bounce[2];
  }
  return out;
}

/**
 * Render one plate.
 * @param {object} geometry Geometry asset.
 * @param {object} options Render options.
 * @param {number} options.width Output width.
 * @param {number} options.height Output height.
 * @param {number[]} options.position Camera position.
 * @param {number[]} options.target Camera target.
 * @param {number} options.fov Vertical field of view (degrees).
 * @param {number} [options.spp] Samples per pixel.
 * @param {number} [options.seed] Seed.
 * @param {number} [options.maxDepth] Max path depth.
 * @param {object} [options.colors] Part name → [r,g,b] linear albedo.
 * @param {number[]} [options.lightDir] Directional light direction (will be normalised).
 * @param {number[]} [options.lightColor] Light colour.
 * @returns {{data: Float32Array, width: number, height: number}} Linear HDR buffer.
 */
export function renderPlate(geometry, options) {
  const width = options.width || 270;
  const height = options.height || 480;
  const spp = options.spp || 8;
  const seed = options.seed || 1;
  const bbox = geometry.bbox || [0, 0, 0, 0, 0, 0];
  const center = { x: (bbox[0] + bbox[3]) / 2, z: (bbox[1] + bbox[4]) / 2 };
  const soup = buildTriangles(geometry, { center, colors: options.colors });
  const bvh = new BVH(soup.data, soup.count);

  const ld = options.lightDir || [-0.5, 0.8, 0.35];
  const ll = Math.hypot(ld[0], ld[1], ld[2]) || 1;
  const scene = {
    maxDepth: options.maxDepth === undefined ? 2 : options.maxDepth,
    lightDir: [ld[0] / ll, ld[1] / ll, ld[2] / ll],
    lightColor: options.lightColor || [1.0, 0.92, 0.82],
    lightStrength: options.lightStrength === undefined ? 2.2 : options.lightStrength,
    sky: options.sky || [0.05, 0.07, 0.10],
    skyTop: options.skyTop || [0.02, 0.03, 0.05],
    skyStrength: options.skyStrength === undefined ? 1 : options.skyStrength,
  };

  const f = (height / 2) / Math.tan((options.fov || 40) * Math.PI / 360);
  const pos = options.position;
  const tgt = options.target;
  const fw = normalize3([tgt[0] - pos[0], tgt[1] - pos[1], tgt[2] - pos[2]]);
  const rt = normalize3(cross3(fw, [0, 1, 0]));
  const up = cross3(rt, fw);

  const data = new Float32Array(width * height * 3);
  const rnd = mulberry32(seed);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let r = 0, g = 0, b = 0;
      for (let s = 0; s < spp; s += 1) {
        // Jittered sample inside the pixel.
        const jx = x + 0.25 + rnd() * 0.5;
        const jy = y + 0.25 + rnd() * 0.5;
        const sx = (jx - width / 2) / f;
        const sy = -(jy - height / 2) / f;
        const dir = normalize3([
          fw[0] + rt[0] * sx + up[0] * sy,
          fw[1] + rt[1] * sx + up[1] * sy,
          fw[2] + rt[2] * sx + up[2] * sy,
        ]);
        const c = traceOne(bvh, scene, pos, dir, rnd);
        r += c[0]; g += c[1]; b += c[2];
      }
      const i = (y * width + x) * 3;
      data[i] = r / spp;
      data[i + 1] = g / spp;
      data[i + 2] = b / spp;
    }
  }
  return { data, width, height };
}

/**
 * Tonemap a linear HDR buffer into 8-bit RGBA (ACES-ish, sRGB gamma).
 * @param {{data: Float32Array, width: number, height: number}} plate Linear buffer.
 * @param {number} exposure Exposure multiplier.
 * @returns {Uint8ClampedArray} RGBA bytes.
 */
export function tonemap(plate, exposure = 1) {
  const out = new Uint8ClampedArray(plate.width * plate.height * 4);
  const aces = (v) => {
    const x = Math.max(0, v * exposure);
    return (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  };
  for (let i = 0, j = 0; i < plate.data.length; i += 3, j += 4) {
    for (let c = 0; c < 3; c += 1) {
      const v = Math.min(1, Math.max(0, aces(plate.data[i + c])));
      out[j + c] = Math.round(Math.pow(v, 1 / 2.2) * 255);
    }
    out[j + 3] = 255;
  }
  return out;
}

function cross3(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function normalize3(a) {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

/**
 * Bake per-vertex ambient occlusion with the same BVH the path tracer uses.
 *
 * This is the "GI into the realtime scene" half: each vertex shoots K
 * cosine-weighted hemisphere rays (exactly the sampling the tracer does for its
 * first bounce) and keeps the fraction that escape. That scalar is written as
 * a vertex colour the material multiplies in — real occlusion in the creases
 * and around building bases, instead of the neighbour-average hack in
 * `bakeContactShade`.
 *
 * Returns one AO value per vertex, in the same vertex order the engine's
 * `makeGeometry` produces (per part: positions as stored; no reordering).
 *
 * @param {object} geometry Geometry asset (mm, model Z-up).
 * @param {object} [options] Bake options.
 * @param {number} [options.rays] Rays per vertex (default 12).
 * @param {number} [options.maxDistance] Occlusion distance in metres (default 0.35).
 * @param {number} [options.seed] Seed (deterministic).
 * @param {number} [options.strength] How strongly occlusion darkens (0..1).
 * @returns {Record<string, number[]>} Part name → per-vertex AO in 0..1.
 */
export function bakeVertexAO(geometry, options = {}) {
  const rays = Math.max(1, options.rays || 12);
  const maxDistance = options.maxDistance || 0.35;
  const strength = options.strength === undefined ? 1 : options.strength;
  const seed = options.seed || 1;
  const bbox = geometry.bbox || [0, 0, 0, 0, 0, 0];
  const center = { x: (bbox[0] + bbox[3]) / 2, z: (bbox[1] + bbox[4]) / 2 };
  const soup = buildTriangles(geometry, { center });
  const bvh = new BVH(soup.data, soup.count);

  const perVertex = {};
  let partIndex = 0;
  for (const name of Object.keys(geometry.parts || {})) {
    const part = geometry.parts[name];
    const pos = part.positions || [];
    const nrm = part.normals || [];
    const count = pos.length / 3;
    const ao = new Array(count);
    // Independent RNG per part so adding a part never shifts earlier results.
    const rnd = mulberry32((seed * 7919 + partIndex * 104729) >>> 0);
    partIndex += 1;

    for (let i = 0; i < count; i += 1) {
      // Same world transform as buildTriangles: mm → m, Y↔Z swap.
      const px = (pos[i * 3] - center.x) * 0.01;
      const py = pos[i * 3 + 2] * 0.01;
      const pz = (pos[i * 3 + 1] - center.z) * 0.01;
      let nx = nrm[i * 3], ny = nrm[i * 3 + 2], nz = nrm[i * 3 + 1];
      const nl = Math.hypot(nx, ny, nz);
      if (nl > 1e-9) { nx /= nl; ny /= nl; nz /= nl; } else { nx = 0; ny = 1; nz = 0; }
      const origin = [px + nx * 1e-4, py + ny * 1e-4, pz + nz * 1e-4];
      let occluded = 0;
      let total = 0;
      for (let r = 0; r < rays; r += 1) {
        const dir = hemisphere(nx, ny, nz, rnd);
        total += 1;
        const hit = bvh.hit(origin, dir, maxDistance);
        if (hit) occluded += 1;
      }
      // 1 = fully open (sky), 0 = fully occluded. Cosine-weighted sampling
      // gives the right weighted integral for a diffuse hemisphere.
      ao[i] = 1 - (occluded / total) * strength;
    }
    perVertex[name] = ao;
  }
  return perVertex;
}
