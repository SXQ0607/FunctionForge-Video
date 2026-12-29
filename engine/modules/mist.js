/**
 * @file "Fog cards": layered translucent mist planes inside the 3D scene.
 *
 * three.js only offers a global exponential fog (`FogExp2`) — uniform density
 * everywhere, no rolling ground mist, no light interaction. Real volumetric
 * fog is a participating medium; the standard realtime stand-in is a stack of
 * alpha-mapped billboards ("fog cards") at different heights, each drifting at
 * its own rate so the stack reads as rolling mist instead of a flat haze.
 *
 * The cards are generated procedurally (seeded value noise on a canvas), so
 * there is no texture asset to ship, and the drift is a pure function of time.
 *
 * @module functionforge/engine/mist
 */

import * as THREE from 'three';
import { colorToken } from '../../skills/code-frame-video/scripts/tokens.js';

/**
 * Seeded value-noise canvas for one fog card.
 * @param {number} seed Noise seed.
 * @param {number} width Canvas width.
 * @param {number} height Canvas height.
 * @returns {HTMLCanvasElement} Canvas with an alpha-only fog texture.
 */
function fogTexture(seed, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(width, height);
  let state = seed >>> 0;
  const rand = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  // Coarse lattice, bilinearly upsampled: low-frequency cloud shapes.
  const gw = 24;
  const gh = 12;
  const grid = new Float32Array(gw * gh);
  for (let i = 0; i < grid.length; i += 1) grid[i] = rand();
  const smooth = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const u = (x / width) * (gw - 1);
      const v = (y / height) * (gh - 1);
      const x0 = Math.floor(u), y0 = Math.floor(v);
      const fu = smooth(u - x0), fv = smooth(v - y0);
      const a = grid[y0 * gw + x0], b = grid[y0 * gw + x0 + 1];
      const c = grid[(y0 + 1) * gw + x0], d = grid[(y0 + 1) * gw + x0 + 1];
      const top = a + (b - a) * fu;
      const bot = c + (d - c) * fu;
      const n = top + (bot - top) * fv;
      // Fade at the borders so cards never show a hard rectangle edge.
      const edgeX = Math.min(1, Math.min(x, width - 1 - x) / (width * 0.18));
      const edgeY = Math.min(1, Math.min(y, height - 1 - y) / (height * 0.3));
      const alpha = Math.max(0, Math.min(1, (n - 0.42) * 2.2)) * edgeX * edgeY;
      const i = (y * width + x) * 4;
      image.data[i] = 255; image.data[i + 1] = 255; image.data[i + 2] = 255;
      image.data[i + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/**
 * Build the fog-card stack.
 * @param {object} params Layer parameters.
 * @param {object} context Player context.
 * @returns {object} Layer handle.
 */
export function createMist(params, context) {
  const { scene, manifest, palette } = context;
  const count = Math.max(1, Math.round(params.layers === undefined ? 4 : params.layers));
  const width = params.width === undefined ? 26 : params.width;
  const depth = params.depth === undefined ? 18 : params.depth;
  const height = params.height === undefined ? 1.4 : params.height;
  const baseY = params.y === undefined ? 0.15 : params.y;
  const opacity = params.opacity === undefined ? 0.16 : params.opacity;

  const group = new THREE.Group();
  const cards = [];
  for (let i = 0; i < count; i += 1) {
    const canvas = fogTexture((params.seed || 3) + i * 17, 128, 48);
    const texture = new THREE.CanvasTexture(canvas);
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      opacity: 0,
      color: new THREE.Color(colorOf(palette, params.color)),
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = baseY + i * (height / Math.max(1, count - 1 || 1)) * 0.9;
    mesh.renderOrder = 1;
    group.add(mesh);
    cards.push({ mesh, material, phase: i * 1.7, speed: 0.12 + i * 0.05 });
  }
  scene.add(group);

  return {
    pass: 'scene',
    update(t) {
      for (const card of cards) {
        card.mesh.position.x = Math.sin(t * card.speed + card.phase) * 3.2;
        card.mesh.position.z = Math.cos(t * card.speed * 0.7 + card.phase) * 1.8;
        card.mesh.rotation.z = Math.sin(t * card.speed * 0.5 + card.phase) * 0.12;
        // Breathe the density so the mist thickens and thins.
        card.material.opacity = opacity * (0.75 + 0.25 * Math.sin(t * 0.5 + card.phase));
      }
    },
    dispose() {
      scene.remove(group);
      for (const card of cards) {
        card.mesh.geometry.dispose();
        card.material.map.dispose();
        card.material.dispose();
      }
    },
  };
}

/**
 * Resolve a palette token to a colour (defaults to the film's snow tone).
 * @param {string} palette Palette name.
 * @param {string} role Token role.
 * @returns {string} Hex colour.
 */
function colorOf(palette, role) {
  try {
    return colorToken(palette, 'scene', role || 'snow');
  } catch {
    try {
      return colorToken(palette, 'ui', 'ink');
    } catch {
      return '#FFFFFF';
    }
  }
}
