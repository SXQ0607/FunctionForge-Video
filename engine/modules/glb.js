/**
 * @file Read an untextured GLB (glTF 2.0 binary) into the engine's flat asset.
 *
 * The engine only ever reads one shape: `{ parts: { name: { positions, normals,
 * indices } }, bbox }` in millimetres with the model's Z-up convention. This
 * module takes the other shape the world actually exports — a .glb file — and
 * flattens it into that contract, node transforms included.
 *
 * Scope (deliberately small, and documented): triangle meshes only; no
 * materials, no textures, no skinning, no morph targets, no Draco. When a glb
 * has UVs they are dropped (the engine derives planar/triplanar UVs from the
 * geometry anyway). That is everything a matte model needs and nothing else.
 *
 * @module functionforge/engine/glb
 */

/**
 * Read a little-endian integer from a buffer.
 * @param {DataView} view Data view.
 * @param {number} offset Byte offset.
 * @param {number} size Byte width.
 * @param {boolean} unsigned Unsigned flag.
 * @returns {number} Value.
 */
function readInt(view, offset, size, unsigned) {
  if (size === 1) return unsigned ? view.getUint8(offset) : view.getInt8(offset);
  if (size === 2) return unsigned ? view.getUint16(offset, true) : view.getInt16(offset, true);
  if (size === 4) return unsigned ? view.getUint32(offset, true) : view.getInt32(offset, true);
  return unsigned ? view.getUint32(offset, true) : view.getInt32(offset, true);
}

/**
 * Read a little-endian float.
 * @param {DataView} view Data view.
 * @param {number} offset Byte offset.
 * @returns {number} Value.
 */
function readFloat(view, offset) {
  return view.getFloat32(offset, true);
}

/**
 * Decode one glTF accessor into a flat array of components.
 * @param {object} gltf Parsed JSON.
 * @param {DataView} view Buffer view over the whole GLB.
 * @param {object} buffers { binOffset, binLength }.
 * @param {number} accessorIndex Accessor index.
 * @returns {number[]} Components.
 */
function readAccessor(gltf, view, buffers, accessorIndex) {
  const accessor = gltf.accessors[accessorIndex];
  const bufferView = gltf.bufferViews[accessor.bufferView];
  const componentCount = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[accessor.type] || 1;
  const componentSize = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[accessor.componentType] || 4;
  const stride = bufferView.byteStride || componentCount * componentSize;
  // byteOffset is optional on both the accessor and the bufferView (absent = 0).
  const base = buffers.binOffset + (bufferView.byteOffset || 0) + (accessor.byteOffset || 0);
  const out = new Array(accessor.count * componentCount);
  for (let i = 0; i < accessor.count; i += 1) {
    const at = base + i * stride;
    for (let c = 0; c < componentCount; c += 1) {
      if (accessor.componentType === 5126) {
        out[i * componentCount + c] = readFloat(view, at + c * componentSize);
      } else {
        out[i * componentCount + c] = readInt(view, at + c * componentSize, componentSize,
          accessor.componentType !== 5120 && accessor.componentType !== 5122);
      }
    }
  }
  return out;
}

/**
 * Multiply two 4x4 column-major matrices.
 * @param {number[]} a Left.
 * @param {number[]} b Right.
 * @returns {number[]} Product.
 */
function mul4(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) sum += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = sum;
    }
  }
  return o;
}

/**
 * Build a node's local matrix from TRS (glTF stores quaternions xyzw).
 * @param {object} node glTF node.
 * @returns {number[]} 4x4 column-major matrix.
 */
function nodeMatrix(node) {
  if (node.matrix) return node.matrix.slice();
  const t = node.translation || [0, 0, 0];
  const q = node.rotation || [0, 0, 0, 1];
  const s = node.scale || [1, 1, 1];
  const [x, y, z, w] = q;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  return [
    (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
    (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
    (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}

/**
 * Transform a point by a 4x4 column-major matrix.
 * @param {number[]} m Matrix.
 * @param {number[]} p Point.
 * @returns {number[]} Transformed point.
 */
function xf(m, p) {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

/**
 * Transform a direction by a 4x4 matrix (ignores translation).
 * @param {number[]} m Matrix.
 * @param {number[]} v Direction.
 * @returns {number[]} Transformed direction.
 */
function xfDir(m, v) {
  return [
    m[0] * v[0] + m[4] * v[1] + m[8] * v[2],
    m[1] * v[0] + m[5] * v[1] + m[9] * v[2],
    m[2] * v[0] + m[6] * v[1] + m[10] * v[2],
  ];
}

/**
 * Parse a .glb buffer into the engine's asset contract.
 *
 * glTF is Y-up, metres; the engine's assets are millimetres, Z-up model space
 * (scene.js maps model (x,y,z) → world ((x-cx)*0.01, z*0.01, (y-cz)*0.01)).
 * One glTF axis conversion is applied here: (x, y, z) → (x, -z, y) — Y-up
 * metres becomes Z-up metres, then ×1000 to millimetres.
 *
 * @param {Buffer|Uint8Array} bytes GLB file bytes.
 * @param {object} [options] Options.
 * @param {string} [options.partName] Force one part name instead of node names.
 * @param {number} [options.scale] Extra scale after mm conversion (default 1).
 * @returns {{parts: object, bbox: number[], info: object}} Flat asset pieces.
 */
export function readGlb(bytes, options = {}) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== 0x46546c67) throw new Error('not a GLB: bad magic');
  const version = view.getUint32(4, true);
  if (version !== 2) throw new Error('unsupported GLB version ' + version);
  const totalLength = view.getUint32(8, true);
  if (totalLength > bytes.byteLength) throw new Error('truncated GLB');

  let offset = 12;
  let gltf = null;
  let binOffset = 0;
  let binLength = 0;
  while (offset < totalLength) {
    const chunkLength = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const chunkStart = offset + 8;
    if (chunkType === 0x4e4f534a) { // JSON
      const jsonText = new TextDecoder('utf-8').decode(new Uint8Array(bytes.buffer, bytes.byteOffset + chunkStart, chunkLength));
      gltf = JSON.parse(jsonText);
    } else if (chunkType === 0x004e4942) { // BIN
      binOffset = chunkStart;
      binLength = chunkLength;
    }
    offset = chunkStart + chunkLength;
  }
  if (!gltf) throw new Error('GLB has no JSON chunk');
  if (!gltf.meshes || !gltf.accessors) throw new Error('GLB has no meshes');

  const buffers = { binOffset, binLength };
  const parts = {};
  const nodes = gltf.nodes || [{ mesh: 0 }];
  const sceneIndex = gltf.scene === undefined ? 0 : gltf.scene;
  const roots = (gltf.scenes && gltf.scenes[sceneIndex] && gltf.scenes[sceneIndex].nodes) || nodes.map((_, i) => i);
  const parentOf = new Map();
  (gltf.nodes || []).forEach((node, i) => (node.children || []).forEach((c) => parentOf.set(c, i)));

  // World matrix per node = parent chain × local.
  const worldMatrix = new Map();
  const walk = (index, parentMatrix) => {
    const node = nodes[index];
    if (!node) return;
    const local = nodeMatrix(node);
    const world = parentMatrix ? mul4(parentMatrix, local) : local;
    worldMatrix.set(index, world);
    for (const child of node.children || []) walk(child, world);
  };
  for (const r of roots) walk(r, null);

  const scale = (options.scale === undefined ? 1 : options.scale) * 1000;
  for (const [nodeIndex, matrix] of worldMatrix) {
    const node = nodes[nodeIndex];
    if (node.mesh === undefined) continue;
    const mesh = gltf.meshes[node.mesh];
    const name = options.partName || node.name || mesh.name || ('mesh_' + node.mesh);
    if (!parts[name]) parts[name] = { positions: [], normals: [], indices: [] };
    const part = parts[name];
    for (const primitive of mesh.primitives || []) {
      if ((primitive.mode === undefined ? 4 : primitive.mode) !== 4) continue;
      const pos = readAccessor(gltf, view, buffers, primitive.attributes.POSITION);
      const nrm = primitive.attributes.NORMAL === undefined
        ? null : readAccessor(gltf, view, buffers, primitive.attributes.NORMAL);
      const base = part.positions.length / 3;
      for (let i = 0; i < pos.length / 3; i += 1) {
        // glTF (x, y, z) Y-up metres → model (x, -z, y) Z-up mm.
        const w = xf(matrix, [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]);
        part.positions.push(w[0] * scale, -w[2] * scale, w[1] * scale);
        if (nrm) {
          const n = xfDir(matrix, [nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]]);
          part.normals.push(n[0], -n[2], n[1]);
        } else {
          part.normals.push(0, 0, 1);
        }
      }
      if (primitive.indices !== undefined) {
        const idx = readAccessor(gltf, view, buffers, primitive.indices);
        for (const value of idx) part.indices.push(base + value);
      } else {
        for (let i = 0; i < pos.length / 3; i += 1) part.indices.push(base + i);
      }
    }
  }

  // Normalise normals (node rotation/scale can change length).
  let skew = 0;
  for (const part of Object.values(parts)) {
    for (let i = 0; i < part.normals.length; i += 3) {
      const nx = part.normals[i], ny = part.normals[i + 1], nz = part.normals[i + 2];
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-9) { part.normals[i] = 0; part.normals[i + 1] = 0; part.normals[i + 2] = 1; skew += 1; continue; }
      part.normals[i] = nx / len; part.normals[i + 1] = ny / len; part.normals[i + 2] = nz / len;
    }
  }

  const bbox = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const part of Object.values(parts)) {
    for (let i = 0; i < part.positions.length; i += 3) {
      for (let c = 0; c < 3; c += 1) {
        const v = part.positions[i + c];
        if (v < bbox[c]) bbox[c] = v;
        if (v > bbox[c + 3]) bbox[c + 3] = v;
      }
    }
  }
  if (!bbox.every(Number.isFinite)) bbox.splice(0, 6, 0, 0, 0, 0, 0, 0);

  return {
    parts,
    bbox,
    info: {
      parts: Object.keys(parts).length,
      triangles: Object.values(parts).reduce((n, p) => n + p.indices.length / 3, 0),
      vertices: Object.values(parts).reduce((n, p) => n + p.positions.length / 3, 0),
      skewNormals: skew,
    },
  };
}
