/**
 * @file Software 3D Gaussian splatting: project, depth-sort and rasterize.
 *
 * This follows the real 3D Gaussian-splatting math (Kerbl et al. 2023) in its
 * screen-space form:
 *   - every splat carries a 3D covariance Σ = R S Sᵀ Rᵀ (rotation R, scale S)
 *   - the perspective projection linearises to a 2x2 screen covariance
 *     Σ₂ᴅ = (J Σ Jᵀ)[:2,:2] via the Jacobian J of the camera projection
 *   - the 2x2 covariance is eigen-decomposed into an ellipse (axes + angle)
 *   - splats are sorted back-to-front and composited with per-splat alpha
 *
 * No WebGL and no GPU: the rasterizer is a plain loop over an RGBA buffer, so
 * the whole thing runs identically in Node (testable) and in the browser.
 *
 * @module functionforge/engine/splat
 */

/**
 * Multiply two 3x3 matrices (row-major arrays of 9).
 * @param {number[]} a Left.
 * @param {number[]} b Right.
 * @returns {number[]} Product.
 */
function mul3(a, b) {
  const o = new Array(9);
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    }
  }
  return o;
}

/**
 * Multiply a 3x3 matrix by a 3-vector.
 * @param {number[]} a Matrix.
 * @param {number[]} v Vector.
 * @returns {number[]} Result.
 */
function mul3v(a, v) {
  return [
    a[0] * v[0] + a[1] * v[1] + a[2] * v[2],
    a[3] * v[0] + a[4] * v[1] + a[5] * v[2],
    a[6] * v[0] + a[7] * v[1] + a[8] * v[2],
  ];
}

/**
 * Transpose a 3x3 matrix.
 * @param {number[]} a Matrix.
 * @returns {number[]} Transpose.
 */
function transpose3(a) {
  return [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
}

/**
 * Rotate a vector by Euler angles (XYZ order) into a 3x3 rotation matrix.
 * @param {number} rx Radians.
 * @param {number} ry Radians.
 * @param {number} rz Radians.
 * @returns {number[]} Rotation matrix.
 */
export function eulerToMatrix(rx, ry, rz) {
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);
  // R = Rz * Ry * Rx
  return [
    cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx,
    sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx,
    -sy, cy * sx, cy * cx,
  ];
}

/**
 * 3D covariance from rotation and per-axis scale: Σ = R diag(s²) Rᵀ.
 * @param {number[]} rot Rotation matrix.
 * @param {number[]} scale [sx, sy, sz].
 * @returns {number[]} Covariance 3x3.
 */
export function covarianceFrom(rot, scale) {
  const r = rot;
  const s2 = [scale[0] * scale[0], scale[1] * scale[1], scale[2] * scale[2]];
  // R S
  const rs = [
    r[0] * s2[0], r[1] * s2[1], r[2] * s2[2],
    r[3] * s2[0], r[4] * s2[1], r[5] * s2[2],
    r[6] * s2[0], r[7] * s2[1], r[8] * s2[2],
  ];
  return mul3(rs, transpose3(r));
}

/**
 * Project a 3D covariance into a 2x2 screen covariance using the Jacobian of
 * the perspective divide at the projected point.
 * @param {number[]} cov Covariance 3x3.
 * @param {number[]} p Camera-space point [x, y, z].
 * @param {number} fx Focal length x in pixels.
 * @param {number} fy Focal length y in pixels.
 * @returns {number[]} [a, b, c] for Σ2D = [[a, b], [b, c]].
 */
export function projectCovariance(cov, p, fx, fy) {
  const [x, y, z] = p;
  const invZ = 1 / (z || 1e-6);
  // J = [[fx/z, 0, -fx*x/z²], [0, fy/z, -fy*y/z²]]
  const j00 = fx * invZ, j01 = 0, j02 = -fx * x * invZ * invZ;
  const j10 = 0, j11 = fy * invZ, j12 = -fy * y * invZ * invZ;
  // tmp = J Σ  (2x3)
  const t00 = j00 * cov[0] + j01 * cov[3] + j02 * cov[6];
  const t01 = j00 * cov[1] + j01 * cov[4] + j02 * cov[7];
  const t02 = j00 * cov[2] + j01 * cov[5] + j02 * cov[8];
  const t10 = j10 * cov[0] + j11 * cov[3] + j12 * cov[6];
  const t11 = j10 * cov[1] + j11 * cov[4] + j12 * cov[7];
  const t12 = j10 * cov[2] + j11 * cov[5] + j12 * cov[8];
  // J Σ Jᵀ = [[row0·j0row, row0·j1row], [row1·j0row, row1·j1row]]
  //        = [[t00*j00+t01*j01+t02*j02, t00*j10+t01*j11+t02*j12],
  //           [t10*j00+t11*j01+t12*j02, t10*j10+t11*j11+t12*j12]]
  const a = t00 * j00 + t01 * j01 + t02 * j02;
  const b = t00 * j10 + t01 * j11 + t02 * j12;
  const c = t10 * j10 + t11 * j11 + t12 * j12;
  return [a, b, c];
}

/**
 * Eigen-decompose a symmetric 2x2 matrix [[a, b], [b, c]].
 * @param {number} a Top-left.
 * @param {number} b Off-diagonal.
 * @param {number} c Bottom-right.
 * @returns {{major: number, minor: number, angle: number}} Axes (std devs) and rotation.
 */
export function eigen2(a, b, c) {
  const trace = a + c;
  const det = a * c - b * b;
  const disc = Math.max(0, trace * trace / 4 - det);
  const root = Math.sqrt(disc);
  const l1 = trace / 2 + root;
  const l2 = trace / 2 - root;
  const angle = Math.abs(b) < 1e-9 ? (a >= c ? 0 : Math.PI / 2) : Math.atan2(l1 - a, b);
  return { major: Math.sqrt(Math.max(0, l1)), minor: Math.sqrt(Math.max(0, l2)), angle };
}

/**
 * Project a list of 3D splats into screen space.
 *
 * Splats are plain objects: { x, y, z, color:[r,g,b], alpha, scale:[sx,sy,sz],
 * rotation?:[rx,ry,rz] } in world space. The projection mirrors a pinhole
 * camera looking down -Z, matching the three.js camera convention.
 *
 * @param {object[]} splats World-space splats.
 * @param {object} camera Camera description.
 * @param {number[]} camera.position Eye position [x, y, z].
 * @param {number[]} camera.target Look-at point [x, y, z].
 * @param {number} camera.fx Focal length x (pixels).
 * @param {number} camera.fy Focal length y (pixels).
 * @param {number} camera.cx Principal point x (pixels).
 * @param {number} camera.cy Principal point y (pixels).
 * @param {number} camera.near Near plane.
 * @returns {object[]} Projected splats, depth-sorted far to near.
 */
export function projectSplats(splats, camera) {
  const { position, target, fx, fy, cx, cy } = camera;
  const near = camera.near === undefined ? 0.1 : camera.near;
  const forward = normalize([target[0] - position[0], target[1] - position[1], target[2] - position[2]]);
  const right = normalize(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  // Camera space: x right, y up, z into the scene (positive in front).
  const view = [
    right[0], right[1], right[2], 0,
    up[0], up[1], up[2], 0,
    forward[0], forward[1], forward[2], 0,
    -dot(right, position), -dot(up, position), -dot(forward, position), 1,
  ];

  const out = [];
  // Cache: isotropic splats (the common case — no rotation, equal scale) share
  // one covariance matrix, so the 3x3 math runs once instead of once per point.
  let isoCov = null;
  for (const s of splats) {
    const w = s.w || [s.x, s.y, s.z];
    const camX = dot(right, w) - dot(right, position);
    const camY = dot(up, w) - dot(up, position);
    const camZ = dot(forward, w) - dot(forward, position);
    if (camZ < near) continue;

    // Screen-space position (also lets us cull everything off-frame before the
    // expensive covariance projection).
    const px = cx + (camX / camZ) * fx;
    const py = cy - (camY / camZ) * fy;

    const isIso = !s.rotation && s.scale && s.scale[0] === s.scale[1] && s.scale[1] === s.scale[2];
    let cov;
    if (isIso) {
      if (!isoCov) isoCov = covarianceFrom(eulerToMatrix(0, 0, 0), s.scale);
      cov = isoCov;
    } else {
      const rot = eulerToMatrix(
        s.rotation ? s.rotation[0] : 0,
        s.rotation ? s.rotation[1] : 0,
        s.rotation ? s.rotation[2] : 0,
      );
      cov = covarianceFrom(rot, s.scale || [0.1, 0.1, 0.1]);
    }
    const [a, b, c] = projectCovariance(cov, [camX, camY, camZ], fx, fy);
    const ell = eigen2(a, b, c);
    const radius = Math.max(ell.major, ell.minor);
    if (!isFinite(radius) || radius <= 0.1) continue;
    // Off-frame cull: the splat covers at most 3σ around (px, py).
    const ext = 3 * radius;
    if (px + ext < 0 || px - ext > cx * 2 || py + ext < 0 || py - ext > cy * 2) continue;
    out.push({
      x: px, y: py, depth: camZ,
      rx: Math.max(0.6, ell.major), ry: Math.max(0.6, ell.minor), angle: ell.angle,
      color: s.color || [255, 255, 255], alpha: s.alpha === undefined ? 1 : s.alpha,
      // 3-sigma cutoff is the standard splatting extent.
      extent: ext,
    });
  }
  out.sort((p, q) => q.depth - p.depth);
  return out;
}

/**
 * Precomputed Gaussian falloff table: GAUSS[q] = exp(-0.5 * q) for q in 0..9.
 * Evaluating exp() once per pixel per splat dominated the frame (≈1M calls at
 * 4k splats); a 9.0/1024 LUT turns it into one array read.
 */
const GAUSS_N = 1024;
const GAUSS_STEP = 9 / (GAUSS_N - 1);
const GAUSS = new Float32Array(GAUSS_N + 1);
for (let i = 0; i <= GAUSS_N; i += 1) GAUSS[i] = Math.exp(-0.5 * i * GAUSS_STEP);

/**
 * Rasterize projected splats into an RGBA buffer (alpha-blended, back to front).
 *
 * The quadratic form q = A·dx² + B·dx·dy + C·dy² is precomputed per splat, so
 * the inner loop has no trig and no exp — it is ~3x faster than the naive
 * per-pixel ellipse evaluation.
 * @param {object[]} projected Output of projectSplats (already sorted).
 * @param {number} width Buffer width.
 * @param {number} height Buffer height.
 * @param {Uint8ClampedArray} out RGBA output, length width*height*4.
 * @returns {number} Splats actually drawn.
 */
export function rasterizeSplats(projected, width, height, out) {
  let drawn = 0;
  const alphaCut = 0.002;
  for (const s of projected) {
    const R = s.extent;
    if (R < 0.5) continue;
    const x0 = Math.max(0, Math.floor(s.x - R));
    const x1 = Math.min(width - 1, Math.ceil(s.x + R));
    const y0 = Math.max(0, Math.floor(s.y - R));
    const y1 = Math.min(height - 1, Math.ceil(s.y + R));
    if (x1 < x0 || y1 < y0) continue;
    const invRx = 1 / (s.rx * s.rx);
    const invRy = 1 / (s.ry * s.ry);
    // Cache rotation for this one splat only (not per pixel).
    const cosA = Math.cos(-s.angle);
    const sinA = Math.sin(-s.angle);
    const c2 = cosA * cosA;
    const s2 = sinA * sinA;
    const cs = cosA * sinA;
    const A = c2 * invRx + s2 * invRy;
    const C = s2 * invRx + c2 * invRy;
    const B = 2 * cs * (invRy - invRx);
    const cr = s.color[0];
    const cg = s.color[1];
    const cb = s.color[2];
    const alpha = s.alpha;
    const maxW = alpha;
    let touched = false;
    for (let y = y0; y <= y1; y += 1) {
      const dy = y - s.y;
      const dy2 = dy * dy;
      const rowBase = y * width * 4;
      for (let x = x0; x <= x1; x += 1) {
        const dx = x - s.x;
        const q = A * dx * dx + B * dx * dy + C * dy2;
        if (q >= 9) continue;
        let w = GAUSS[(q * (1 / GAUSS_STEP)) | 0] * alpha;
        if (w < alphaCut) continue;
        if (w > maxW) w = maxW;
        touched = true;
        const i = rowBase + x * 4;
        const a = w > 1 ? 1 : w;
        out[i] += (cr - out[i]) * a;
        out[i + 1] += (cg - out[i + 1]) * a;
        out[i + 2] += (cb - out[i + 2]) * a;
        const av = (a * 255) | 0;
        if (av > out[i + 3]) out[i + 3] = av;
      }
    }
    if (touched) drawn += 1;
  }
  return drawn;
}

/**
 * Sample a point cloud from a geometry asset (the flat `parts` JSON the engine
 * already ships) so any model can be splatted without new assets.
 * @param {object} geometry Sandbox geometry with parts {positions, normals}.
 * @param {object} options Sampling options.
 * @param {number} [options.stride] Take every Nth vertex.
 * @param {number} [options.scale] Splat world size.
 * @param {object[]} [options.colors] Palette colours cycled per part.
 * @returns {object[]} World-space splats.
 */
export function sampleFromGeometry(geometry, options = {}) {
  const stride = Math.max(1, options.stride || 3);
  const scale = options.scale || 0.09;
  const colors = options.colors || [[206, 220, 235]];
  const bbox = geometry.bbox || [0, 0, 0, 0, 0, 0];
  // Geometry positions are millimetres (see engine/modules/scene.js toWorld):
  // world = ((x - cx) * 0.01, z * 0.01, (y - cz) * 0.01) — the Y-up world swaps
  // the model's Y and Z axes. Sampling must mirror that or the cloud lands at
  // -471 world units and projects to nothing.
  const cx = (bbox[0] + bbox[3]) / 2;
  const cz = (bbox[1] + bbox[4]) / 2;
  const splats = [];
  const parts = geometry.parts || {};
  let partIndex = 0;
  for (const name of Object.keys(parts)) {
    const part = parts[name];
    const pos = part.positions || [];
    const col = colors[partIndex % colors.length];
    partIndex += 1;
    for (let i = 0; i < pos.length / 3; i += stride) {
      const wx = (pos[i * 3] - cx) * 0.01;
      const wy = pos[i * 3 + 2] * 0.01;
      const wz = (pos[i * 3 + 1] - cz) * 0.01;
      // Slight per-point size jitter (deterministic on the index) so the cloud
      // reads as volume instead of a regular lattice.
      const jitter = 0.7 + ((i * 37) % 11) / 18;
      splats.push({
        x: wx, y: wy, z: wz,
        color: col,
        alpha: options.alpha === undefined ? 0.75 : options.alpha,
        scale: [scale * jitter, scale * jitter, scale * jitter],
      });
    }
  }
  return splats;
}

/**
 * A camera basis from position + target, matching the engine's camera keys.
 * @param {number[]} position Eye [x, y, z].
 * @param {number[]} target Look-at [x, y, z].
 * @param {number} fovDeg Vertical field of view.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @returns {object} Camera description for projectSplats.
 */
export function cameraFrom(position, target, fovDeg, width, height) {
  const f = (height / 2) / Math.tan((fovDeg * Math.PI / 180) / 2);
  return { position, target, fx: f, fy: f, cx: width / 2, cy: height / 2, near: 0.05 };
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function normalize(a) {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
