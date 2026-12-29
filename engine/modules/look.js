/**
 * @file The look: procedural materials, baked contact shading and the grade.
 *
 * Three things separate "shapes on a canvas" from "a picture":
 *   1. surfaces that carry detail (procedural grain, tile, wood, rock)
 *   2. contact shading, so objects sit on the ground instead of floating
 *   3. a grade: one look applied to every frame of a film
 *
 * Everything here is generated in code, so it stays free and reproducible.
 *
 * @module code-frame-v5/look
 */

import * as THREE from 'three';
import { computeBoxUV, computePlanarUV } from './uv.js';

/**
 * Deterministic value noise, seeded.
 * @param {number} seed Seed value.
 * @returns {(x: number, y: number) => number} Noise in 0..1.
 */
export function valueNoise(seed) {
  const size = 256;
  const table = new Float32Array(size * size);
  let state = seed >>> 0;
  for (let i = 0; i < table.length; i += 1) {
    state = (state * 1664525 + 1013904223) >>> 0;
    table[i] = state / 4294967296;
  }
  const at = (x, y) => table[((y & 255) << 8) + (x & 255)];
  const smooth = (t) => t * t * (3 - 2 * t);
  /**
   * Sample the noise field.
   * @param {number} x X in 0..256.
   * @param {number} y Y in 0..256.
   * @returns {number} Value in 0..1.
   */
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const tx = smooth(x - xi);
    const ty = smooth(y - yi);
    const a = at(xi, yi);
    const b = at(xi + 1, yi);
    const c = at(xi, yi + 1);
    const d = at(xi + 1, yi + 1);
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  };
}

/**
 * Fractal noise built from value noise.
 * @param {number} seed Seed value.
 * @param {number} octaves Octave count.
 * @returns {(x: number, y: number) => number} Value in 0..1.
 */
export function fractalNoise(seed, octaves = 4) {
  const noise = valueNoise(seed);
  /**
   * Sample the fractal field.
   * @param {number} x X coordinate.
   * @param {number} y Y coordinate.
   * @returns {number} Value in 0..1.
   */
  return (x, y) => {
    let value = 0;
    let amplitude = 0.5;
    let frequency = 1;
    for (let i = 0; i < octaves; i += 1) {
      value += noise(x * frequency, y * frequency) * amplitude;
      frequency *= 2.03;
      amplitude *= 0.5;
    }
    return value / (1 - Math.pow(0.5, octaves)) * (1 - Math.pow(0.5, octaves));
  };
}

/**
 * Build a texture set from a height field: albedo, roughness and normal.
 * @param {object} spec Texture recipe.
 * @param {number} spec.size Texture size in pixels.
 * @param {number} spec.seed Noise seed.
 * @param {string} spec.base Base colour as hex.
 * @param {string} spec.dark Darker colour as hex.
 * @param {number} spec.grain Surface grain strength.
 * @param {number} spec.scale Noise frequency.
 * @param {number} spec.contrast Height contrast for the normal map.
 * @returns {{map: THREE.Texture, normalMap: THREE.Texture, roughnessMap: THREE.Texture}} Texture set.
 */
export function makeSurface(spec) {
  const size = spec.size || 256;
  const field = fractalNoise(spec.seed || 1, 4);
  const albedo = document.createElement('canvas');
  albedo.width = size;
  albedo.height = size;
  const ac = albedo.getContext('2d');
  const aimg = ac.createImageData(size, size);
  const height = new Float32Array(size * size);
  const floor = spec.floor ?? 0.68;
  const span = spec.span ?? 0.32;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const n = field((x / size) * (spec.scale || 8), (y / size) * (spec.scale || 8));
      const fine = field((x / size) * 64, (y / size) * 64) * (spec.grain ?? 0.25);
      const mix = Math.max(0, Math.min(1, n * 0.8 + fine * (spec.grain ?? 0.25)));
      const value = Math.round(255 * Math.max(0, Math.min(1, floor + span * mix)));
      const index = (y * size + x) * 4;
      aimg.data[index] = value;
      aimg.data[index + 1] = value;
      aimg.data[index + 2] = value;
      aimg.data[index + 3] = 255;
      height[y * size + x] = mix;
    }
  }
  ac.putImageData(aimg, 0, 0);

  const rough = document.createElement('canvas');
  rough.width = size;
  rough.height = size;
  const rc = rough.getContext('2d');
  const rimg = rc.createImageData(size, size);
  for (let i = 0; i < size * size; i += 1) {
    const value = Math.round(255 * (0.72 + 0.24 * height[i]));
    rimg.data[i * 4] = value;
    rimg.data[i * 4 + 1] = value;
    rimg.data[i * 4 + 2] = value;
    rimg.data[i * 4 + 3] = 255;
  }
  rc.putImageData(rimg, 0, 0);

  const normal = document.createElement('canvas');
  normal.width = size;
  normal.height = size;
  const nc = normal.getContext('2d');
  const nimg = nc.createImageData(size, size);
  const strength = spec.contrast ?? 2.2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const left = height[y * size + ((x - 1 + size) % size)];
      const right = height[y * size + ((x + 1) % size)];
      const up = height[((y - 1 + size) % size) * size + x];
      const down = height[((y + 1) % size) * size + x];
      const dx = (left - right) * strength;
      const dy = (up - down) * strength;
      const length = Math.hypot(dx, dy, 1);
      const index = (y * size + x) * 4;
      nimg.data[index] = Math.round(255 * (dx / length * 0.5 + 0.5));
      nimg.data[index + 1] = Math.round(255 * (dy / length * 0.5 + 0.5));
      nimg.data[index + 2] = Math.round(255 * (1 / length * 0.5 + 0.5));
      nimg.data[index + 3] = 255;
    }
  }
  nc.putImageData(nimg, 0, 0);

  const map = new THREE.CanvasTexture(albedo);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const normalMap = new THREE.CanvasTexture(normal);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = 8;
  const roughnessMap = new THREE.CanvasTexture(rough);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 8;
  return { map, normalMap, roughnessMap };
}

/**
 * Push every vertex along Y with a noise field.
 *
 * A real sand table is sculpted; a flat plate reads as plastic. The same
 * noise drives every vertex of a part, so shared edges never tear.
 *
 * @param {THREE.BufferGeometry} geometry Geometry to push.
 * @param {number} amplitude Peak displacement in model units.
 * @param {number} scale Noise frequency.
 * @param {number} seed Noise seed.
 * @returns {void}
 */
export function displaceSurface(geometry, amplitude, scale, seed) {
  const position = geometry.getAttribute('position');
  if (!position || !amplitude) return;
  const field = fractalNoise(seed, 3);
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const height = (field(x / scale, z / scale) - 0.5) * 2 * amplitude;
    position.setY(i, position.getY(i) + height);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
}

/**
 * Project a mesh onto a planar UV set.
 *
 * The agentcad meshes carry no texture coordinates, and the sand table is seen
 * from above, so a top-down projection is both sufficient and honest.
 *
 * @param {THREE.BufferGeometry} geometry Geometry to project.
 * @param {number} repeatU Texture repeats across the model.
 * @param {number} repeatV Texture repeats along the model.
 * @returns {void}
 */
export function addPlanarUV(geometry, repeatU = 1, repeatV = 1) {
  const position = geometry.getAttribute('position');
  if (!position) return;
  geometry.computeBoundingBox();
  const uv = computePlanarUV(position.array, position.count, repeatU, repeatV);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/**
 * Box (triplanar-style) UVs: project each vertex along its dominant normal
 * axis onto the two other axes, tiled in world units.
 *
 * Planar UV in XZ is fine for the sand table (nearly flat terraces) but
 * stretches any vertical face: a wall's whole height collapses onto a single
 * UV row, so the texture reads as vertical stripes. Box mapping picks XZ for
 * up/down faces, XY for front/back, ZY for left/right — the standard cheap
 * stand-in when there is no authored UV set (imported GLB/OBJ models).
 *
 * @param {THREE.BufferGeometry} geometry Geometry to map.
 * @param {number} [repeatU] Tiles across the largest part extent in U.
 * @param {number} [repeatV] Tiles across the largest part extent in V.
 * @param {number} [scale] World units per model unit (0.01 for millimetre assets).
 * @returns {void}
 */
export function addBoxUV(geometry, repeatU = 1, repeatV = 1, scale = 0.01) {
  const position = geometry.getAttribute('position');
  if (!position) return;
  const normal = geometry.getAttribute('normal');
  const uv = computeBoxUV(position.array, normal ? normal.array : null, position.count, repeatU, repeatV, scale);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/**
 * Bake a cheap contact shade into vertex colours.
 *
 * A vertex that sits lower than the average of its neighbours is in a pocket,
 * so it darkens. It is not real ambient occlusion, but it removes the "floating
 * on a flat plane" look for a few lines of maths.
 *
 * @param {THREE.BufferGeometry} geometry Geometry to shade.
 * @param {number} radius Neighbour radius in world units.
 * @param {number} strength How dark the pockets get.
 * @returns {void}
 */
export function bakeContactShade(geometry, radius = 0.12, strength = 0.45) {
  const position = geometry.getAttribute('position');
  if (!position) return;
  const count = position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    let sum = 0;
    let hits = 0;
    for (let j = 0; j < count; j += 1) {
      if (j === i) continue;
      const dx = position.getX(j) - x;
      const dy = position.getY(j) - y;
      const dz = position.getZ(j) - z;
      if (dx * dx + dy * dy + dz * dz <= radius * radius) {
        sum += position.getY(j);
        hits += 1;
      }
    }
    const average = hits ? sum / hits : y;
    const drop = Math.max(0, Math.min(1, (average - y) / (radius || 1)));
    const shade = 1 - drop * strength;
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

/**
 * Apply a grade and a bloom pass to a rendered frame.
 *
 * The grade uses native canvas filters, so it costs one composite rather than
 * a per-pixel pass in JavaScript.
 *
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {HTMLCanvasElement} source Rendered frame.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @param {object} grade Grade parameters.
 * @param {object} state Live state (bloom strength, aberration).
 * @returns {void}
 */
export function gradeFrame(ctx, source, width, height, grade, state) {
  ctx.save();
  ctx.filter = 'saturate(' + grade.saturate + ') contrast(' + grade.contrast + ') brightness(' + grade.brightness + ')';
  ctx.drawImage(source, 0, 0, width, height);
  ctx.filter = 'none';

  // Split tone: cool shadows, warm highlights.
  const shade = ctx.createLinearGradient(0, 0, 0, height);
  shade.addColorStop(0, 'rgba(120,170,220,0)');
  shade.addColorStop(1, 'rgba(40,70,120,' + grade.shadowTint + ')');
  ctx.globalCompositeOperation = 'soft-light';
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createLinearGradient(0, 0, 0, height);
  glow.addColorStop(0, 'rgba(255,190,120,' + grade.highlightTint + ')');
  glow.addColorStop(0.55, 'rgba(255,170,90,0)');
  glow.addColorStop(1, 'rgba(60,90,140,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();

  if (state.aberration > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(0.12, state.aberration * 0.5);
    ctx.filter = 'blur(0.6px)';
    ctx.drawImage(source, -state.aberration, 0, width, height);
    ctx.drawImage(source, state.aberration, 0, width, height);
    ctx.restore();
  }

  // Soft highlight bloom (canvas-native blur, no per-frame JS pixel loop).
  const bloomStrength = state.bloomStrength === undefined ? 0 : state.bloomStrength;
  if (bloomStrength > 0.005) {
    const bw = Math.max(1, Math.round(width / 4));
    const bh = Math.max(1, Math.round(height / 4));
    let bloomCanvas = gradeFrame._bloomCanvas;
    if (!bloomCanvas) {
      bloomCanvas = document.createElement('canvas');
      gradeFrame._bloomCanvas = bloomCanvas;
    }
    if (bloomCanvas.width !== bw || bloomCanvas.height !== bh) {
      bloomCanvas.width = bw;
      bloomCanvas.height = bh;
    }
    const bctx = bloomCanvas.getContext('2d');
    bctx.clearRect(0, 0, bw, bh);
    bctx.filter = 'contrast(1.55) brightness(1.25) blur(2px)';
    bctx.drawImage(ctx.canvas, 0, 0, bw, bh);
    bctx.filter = 'none';
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = Math.min(0.4, bloomStrength);
    ctx.drawImage(bloomCanvas, 0, 0, width, height);
    ctx.restore();
  }
}
