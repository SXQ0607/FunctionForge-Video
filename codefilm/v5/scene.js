/**
 * @file Builds the sand table out of the agentcad geometry manifest.
 *
 * style-palette: night
 * style-format: v
 *
 * The manifest stores every part as flat position / normal arrays plus an
 * index list. Model space is millimetres with Z up; the film works in metres
 * with Y up, so the geometry is swapped and recentred once, here.
 */

import * as THREE from 'three';
import { addPlanarUV, bakeContactShade, displaceSurface, makeSurface } from './look.js';

/** Model millimetres per world unit. */
export const MODEL_SCALE = 0.01;

/**
 * Material recipe for every part of the table.
 * @type {Record<string, object>}
 */
export const MATERIALS = {
  bed: { color: 0x403A30, roughness: 0.97 },
  rim_0: { color: 0x3A2C20, roughness: 0.66 },
  rim_1: { color: 0x3A2C20, roughness: 0.66 },
  rim_2: { color: 0x3A2C20, roughness: 0.66 },
  rim_3: { color: 0x3A2C20, roughness: 0.66 },
  terrace_low: { color: 0x2F3843, roughness: 0.92 },
  terrace_mid: { color: 0x3B4653, roughness: 0.9 },
  terrace_ridge: { color: 0x485464, roughness: 0.88 },
  terrace_peak: { color: 0x57657A, roughness: 0.86 },
  terrace_east: { color: 0x404B59, roughness: 0.9 },
  terrace_east_peak: { color: 0x4E5A69, roughness: 0.88 },
  river: { color: 0x123049, roughness: 0.12, metalness: 0.4, emissive: 0x0B2334, emissiveIntensity: 0.85 },
  road: { color: 0x2A2F37, roughness: 0.8 },
  bridge_deck: { color: 0x3E434C, roughness: 0.66 },
  bridge_pier_0: { color: 0x3E434C, roughness: 0.66 },
  bridge_pier_1: { color: 0x3E434C, roughness: 0.66 },
  village: { color: 0xCDC1A4, roughness: 0.8 },
  village_roofs: { color: 0x5C3A2E, roughness: 0.74 },
  chips: { color: 0x7A8492, roughness: 0.88 },
  tufts: { color: 0x2B4C3A, roughness: 0.9 },
  stakes: { color: 0x8A96A2, roughness: 0.6, metalness: 0.2 },
  forest: { color: 0x23402F, roughness: 0.9 },
  outposts: { color: 0x8A96A2, roughness: 0.55, metalness: 0.2 },
};

/**
 * Swap axes, recentre and scale one part into world space.
 * @param {object} part Manifest part.
 * @param {number} cx Centre of the table in model X.
 * @param {number} cz Centre of the table in model Y.
 * @returns {THREE.BufferGeometry} Geometry ready for rendering.
 */
function makeGeometry(part, cx, cz) {
  const source = part.positions;
  const count = source.length / 3;
  const positions = new Float32Array(source.length);
  const normals = new Float32Array(part.normals.length);
  for (let i = 0; i < count; i += 1) {
    const x = source[i * 3] - cx;
    const y = source[i * 3 + 1] - cz;
    const z = source[i * 3 + 2];
    positions[i * 3] = x;
    positions[i * 3 + 1] = z;
    positions[i * 3 + 2] = y;
    normals[i * 3] = part.normals[i * 3];
    normals[i * 3 + 1] = part.normals[i * 3 + 2];
    normals[i * 3 + 2] = part.normals[i * 3 + 1];
  }
  const sourceIndex = part.indices;
  const index = new Uint32Array(sourceIndex.length);
  for (let i = 0; i < sourceIndex.length; i += 3) {
    index[i] = sourceIndex[i];
    index[i + 1] = sourceIndex[i + 2];
    index[i + 2] = sourceIndex[i + 1];
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return geometry;
}

/**
 * Surface recipes per material family: albedo, grain and relief.
 * @type {Record<string, object>}
 */
export const SURFACES = {
  sand: { grain: 0.34, scale: 11, contrast: 3.4, floor: 0.58, span: 0.42, repeat: [9, 6] },
  rock: { grain: 0.26, scale: 15, contrast: 4.2, floor: 0.55, span: 0.45, repeat: [5, 3.5] },
  plaster: { grain: 0.16, scale: 18, contrast: 1.4, floor: 0.72, span: 0.28, repeat: [3, 3] },
  roof: { grain: 0.24, scale: 22, contrast: 3.2, floor: 0.6, span: 0.4, repeat: [4, 4] },
  wood: { grain: 0.3, scale: 9, contrast: 2.0, floor: 0.62, span: 0.38, repeat: [8, 1] },
  water: { grain: 0.12, scale: 6, contrast: 1.1, floor: 0.8, span: 0.2, repeat: [6, 2] },
  asphalt: { grain: 0.2, scale: 20, contrast: 1.6, floor: 0.66, span: 0.34, repeat: [8, 2] },
  foliage: { grain: 0.26, scale: 16, contrast: 1.8, floor: 0.58, span: 0.42, repeat: [2, 2] },
  metal: { grain: 0.1, scale: 10, contrast: 1.2, floor: 0.78, span: 0.22, repeat: [2, 2] },
};

/**
 * Which surface each part uses, and how strongly it is shaded.
 * @type {Record<string, {surface: string, repeat?: number[], ao?: number}>}
 */
export const PART_SURFACE = {
  bed: { surface: 'sand', ao: 0, relief: 3.2 },
  rim_0: { surface: 'wood' },
  rim_1: { surface: 'wood' },
  rim_2: { surface: 'wood' },
  rim_3: { surface: 'wood' },
  terrace_low: { surface: 'rock', ao: 0.5, relief: 9 },
  terrace_mid: { surface: 'rock', ao: 0.5, relief: 6 },
  terrace_ridge: { surface: 'rock', ao: 0.5, relief: 4 },
  terrace_peak: { surface: 'rock', ao: 0.5, relief: 2.5 },
  terrace_east: { surface: 'rock', ao: 0.5, relief: 6 },
  terrace_east_peak: { surface: 'rock', ao: 0.5, relief: 3 },
  river: { surface: 'water' },
  road: { surface: 'asphalt' },
  bridge_deck: { surface: 'metal' },
  bridge_pier_0: { surface: 'metal' },
  bridge_pier_1: { surface: 'metal' },
  village: { surface: 'plaster', ao: 0.45 },
  village_roofs: { surface: 'roof' },
  forest: { surface: 'foliage' },
  outposts: { surface: 'metal' },
  chips: { surface: 'rock' },
  tufts: { surface: 'foliage' },
  stakes: { surface: 'metal' },
};

/**
 * Build the whole sand table.
 * @param {object} manifest Geometry manifest from objpack.
 * @returns {{group: THREE.Group, center: {x: number, z: number}, parts: object}} Table group.
 */
export function buildSandTable(manifest) {
  const group = new THREE.Group();
  const surfaces = {};
  for (const [name, recipe] of Object.entries(SURFACES)) {
    surfaces[name] = makeSurface(recipe);
  }
  const bbox = manifest.bbox;
  const cx = (bbox[0] + bbox[3]) / 2;
  const cz = (bbox[1] + bbox[4]) / 2;
  const parts = {};
  for (const [name, part] of Object.entries(manifest.parts)) {
    const recipe = MATERIALS[name] || { color: 0x7A8492, roughness: 0.85 };
    const material = new THREE.MeshStandardMaterial({
      color: recipe.color,
      roughness: recipe.roughness,
      metalness: recipe.metalness || 0,
      emissive: recipe.emissive || 0x000000,
      emissiveIntensity: recipe.emissiveIntensity || 0,
      flatShading: false,
    });
    const geometry = makeGeometry(part, cx, cz);
    const plan = PART_SURFACE[name];
    if (plan && plan.relief) {
      displaceSurface(geometry, plan.relief, name.startsWith('terrace_low') ? 150 : 90, 11 + name.length * 7);
    }
    if (plan) {
      const surface = surfaces[plan.surface];
      const [repeatU, repeatV] = plan.repeat || SURFACES[plan.surface].repeat;
      addPlanarUV(geometry, repeatU, repeatV);
      material.map = surface.map;
      material.normalMap = surface.normalMap;
      material.roughnessMap = surface.roughnessMap;
      material.normalScale = new THREE.Vector2(1.15, 1.15);
      if (plan.ao) {
        bakeContactShade(geometry, 26, plan.ao);
        material.vertexColors = true;
      }
      material.needsUpdate = true;
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.setScalar(MODEL_SCALE);
    mesh.castShadow = name !== 'bed';
    mesh.receiveShadow = true;
    group.add(mesh);
    parts[name] = mesh;

    // Contour rings: thin amber edges turn the terraces into a topo map.
    if (name.startsWith('terrace')) {
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geometry, 24),
        new THREE.LineBasicMaterial({
          color: 0xFFC98A, transparent: true, opacity: 0.22, depthWrite: false,
        }),
      );
      edges.scale.setScalar(MODEL_SCALE);
      group.add(edges);
    }
  }
  return { group, center: { x: cx, z: cz }, parts };
}

/**
 * Convert a model point into world space.
 * @param {number} x Model X in millimetres.
 * @param {number} y Model Y (depth) in millimetres.
 * @param {number} z Model Z (height) in millimetres.
 * @param {{x: number, z: number}} center Table centre in model space.
 * @returns {THREE.Vector3} World position.
 */
export function toWorld(x, y, z, center) {
  return new THREE.Vector3(
    (x - center.x) * MODEL_SCALE,
    z * MODEL_SCALE,
    (y - center.z) * MODEL_SCALE,
  );
}

/**
 * Create the lighting rig: cold ambience, warm key, cool fill and a rim.
 * @param {THREE.Scene} scene Scene to light.
 * @returns {object} Handles for animation.
 */
export function createLights(scene) {
  const hemi = new THREE.HemisphereLight(0x3E5F88, 0x0A0E16, 0.55);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xFFD8A6, 1.5);
  key.position.set(-5.5, 7.2, 4.0);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -7.5;
  key.shadow.camera.right = 7.5;
  key.shadow.camera.top = 7.5;
  key.shadow.camera.bottom = -7.5;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 30;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.02;
  scene.add(key);

  const fill = new THREE.DirectionalLight(0x86A9D6, 0.34);
  fill.position.set(4.6, 1.9, 2.2);
  scene.add(fill);

  const rim = new THREE.DirectionalLight(0xCFE6FF, 0.62);
  rim.position.set(0.6, 2.4, -5.2);
  scene.add(rim);

  const sweep = new THREE.SpotLight(0xFFE0B4, 0, 26, 0.3, 0.88, 1.25);
  sweep.position.set(-4, 7, 2);
  scene.add(sweep);
  scene.add(sweep.target);

  return { hemi, key, fill, rim, sweep };
}
