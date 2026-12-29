/**
 * @file Scene plans: what every part wears, and how the lights are placed.
 *
 * A plan is pure data, so the validator can check it without a browser or a
 * renderer. The scene module turns a plan into geometry, lights and materials.
 *
 * @module functionforge/engine/plan
 */

import { colorToken } from '../../skills/code-frame-video/scripts/tokens.js';

/**
 * Default role of every known part.
 * @type {Record<string, string>}
 */
export const PART_ROLE = {
  bed: 'bed',
  rim_0: 'frame', rim_1: 'frame', rim_2: 'frame', rim_3: 'frame',
  terrace_low: 'terraceLow', terrace_mid: 'terraceMid', terrace_ridge: 'terraceRidge',
  terrace_peak: 'terracePeak', terrace_east: 'terraceEast', terrace_east_peak: 'terraceEastPeak',
  river: 'river', road: 'road',
  bridge_deck: 'bridge', bridge_pier_0: 'bridge', bridge_pier_1: 'bridge',
  village: 'village', village_roofs: 'roofs', forest: 'forest', outposts: 'outpost',
  chips: 'chips', tufts: 'tufts', stakes: 'stakes',
};

/**
 * Default surface finish per part.
 * @type {Record<string, object>}
 */
export const PART_FINISH = {
  bed: { roughness: 0.97, metalness: 0 },
  river: { roughness: 0.24, metalness: 0.08, emissive: 'riverGlow', emissiveIntensity: 0.75 },
  road: { roughness: 0.8, metalness: 0 },
  outposts: { roughness: 0.55, metalness: 0.12 },
  stakes: { roughness: 0.6, metalness: 0.12 },
  terrace_low: { roughness: 0.92, metalness: 0, ao: 0.45 },
  terrace_mid: { roughness: 0.9, metalness: 0, ao: 0.45 },
  terrace_ridge: { roughness: 0.88, metalness: 0, ao: 0.4 },
  terrace_peak: { roughness: 0.86, metalness: 0, ao: 0.4 },
  terrace_east: { roughness: 0.9, metalness: 0, ao: 0.4 },
  terrace_east_peak: { roughness: 0.88, metalness: 0, ao: 0.4 },
  village: { roughness: 0.8, metalness: 0, ao: 0.35 },
};

/**
 * The procedural surfaces a scene can wear.
 *
 * Albedo maps stay near neutral (0.84..0.98) so multiplying them by the palette
 * base colour modulates texture grain instead of crushing scene albedo into mud.
 * Detail comes mainly from normal and roughness maps.
 *
 * @type {Record<string, object>}
 */
export const SURFACES = {
  sand: { grain: 0.34, scale: 11, contrast: 3.0, floor: 0.86, span: 0.12, repeat: [7, 5] },
  rock: { grain: 0.26, scale: 15, contrast: 3.8, floor: 0.84, span: 0.14, repeat: [4, 3] },
  plaster: { grain: 0.16, scale: 18, contrast: 1.2, floor: 0.9, span: 0.08, repeat: [3, 3] },
  roof: { grain: 0.24, scale: 22, contrast: 2.8, floor: 0.86, span: 0.12, repeat: [4, 4] },
  wood: { grain: 0.3, scale: 9, contrast: 2.0, floor: 0.86, span: 0.12, repeat: [5, 1] },
  water: { grain: 0.12, scale: 6, contrast: 1.4, floor: 0.9, span: 0.08, repeat: [5, 2] },
  asphalt: { grain: 0.2, scale: 20, contrast: 1.6, floor: 0.86, span: 0.12, repeat: [6, 2] },
  foliage: { grain: 0.26, scale: 16, contrast: 1.8, floor: 0.85, span: 0.13, repeat: [2, 2] },
  metal: { grain: 0.1, scale: 10, contrast: 1.2, floor: 0.9, span: 0.1, repeat: [2, 2] },
  snow: { grain: 0.3, scale: 26, contrast: 2.2, floor: 0.9, span: 0.1, repeat: [5, 4] },
};

/**
 * Which surface each part wears by default.
 * @type {Record<string, string>}
 */
export const PART_SURFACE = {
  bed: 'sand',
  rim_0: 'wood', rim_1: 'wood', rim_2: 'wood', rim_3: 'wood',
  terrace_low: 'rock', terrace_mid: 'rock', terrace_ridge: 'rock',
  terrace_peak: 'rock', terrace_east: 'rock', terrace_east_peak: 'rock',
  river: 'water', road: 'asphalt',
  bridge_deck: 'metal', bridge_pier_0: 'metal', bridge_pier_1: 'metal',
  village: 'plaster', village_roofs: 'roof', forest: 'foliage', outposts: 'metal',
  chips: 'rock', tufts: 'foliage', stakes: 'metal',
};

/**
 * How far each part is pushed around, in model units.
 * @type {Record<string, number>}
 */
export const PART_RELIEF = {
  bed: 0,
  terrace_low: 9, terrace_mid: 6, terrace_ridge: 4, terrace_peak: 2.5,
  terrace_east: 6, terrace_east_peak: 3,
};

/**
 * The default light rig.
 * @type {object}
 */
export const LIGHT_RIG = {
  hemi: { sky: 'hemiSky', ground: 'hemiGround', intensity: 0.55 },
  key: { color: 'keyLight', intensity: 1.5, position: [-5.5, 7.2, 4.0], shadow: true },
  fill: { color: 'fillLight', intensity: 0.34, position: [4.6, 1.9, 2.2] },
  rim: { color: 'rimLight', intensity: 0.62, position: [0.6, 2.4, -5.2] },
  sweep: { color: 'sweepLight', intensity: 2.3, angle: 0.3, penumbra: 0.88, decay: 1.25, height: 7.2 },
};

/**
 * Resolve a scene plan: what the manifest overrides, what the defaults keep.
 * @param {object} plan Scene plan from the manifest.
 * @param {string} palette Palette name.
 * @returns {{roles: object, finishes: object, surfaces: object, relief: object, lights: object}} Plan.
 */
export function resolveScenePlan(plan, palette) {
  const source = plan || {};
  return {
    roles: Object.assign({}, PART_ROLE, source.roles || {}),
    finishes: Object.assign({}, PART_FINISH, source.finish || {}),
    surfaces: Object.assign({}, PART_SURFACE, source.surfaces || {}),
    relief: Object.assign({}, PART_RELIEF, source.relief || {}),
    lights: Object.fromEntries(Object.keys(LIGHT_RIG).map((key) => [
      key, Object.assign({}, LIGHT_RIG[key], (source.lights && source.lights[key]) || {}),
    ])),
    palette,
  };
}

/**
 * Check a scene plan against the palette and the surface library.
 * @param {object} plan Scene plan.
 * @param {string} palette Palette name.
 * @returns {string[]} Problems, empty when the plan is sound.
 */
export function validateScenePlan(plan, palette) {
  const problems = [];
  const source = plan || {};
  for (const [part, role] of Object.entries(source.roles || {})) {
    try {
      colorToken(palette, 'scene', role);
    } catch {
      problems.push('part ' + part + ' wants role ' + role + ', which palette ' + palette + ' does not have');
    }
  }
  for (const [part, surface] of Object.entries(source.surfaces || {})) {
    if (!SURFACES[surface]) {
      problems.push('part ' + part + ' wants surface ' + surface + ', which does not exist');
    }
  }
  for (const [name, rig] of Object.entries(source.lights || {})) {
    if (!rig || typeof rig !== 'object') {
      problems.push('light ' + name + ' override must be an object');
      continue;
    }
    for (const key of ['color', 'sky', 'ground']) {
      if (rig[key] !== undefined) {
        try {
          colorToken(palette, 'scene', rig[key]);
        } catch {
          problems.push('light ' + name + ' wants ' + key + ' colour ' + rig[key]
            + ', which palette ' + palette + ' does not have');
        }
      }
    }
    if (rig.position !== undefined
      && (!Array.isArray(rig.position) || rig.position.length !== 3 || rig.position.some((n) => typeof n !== 'number'))) {
      problems.push('light ' + name + ' position must be 3 numbers');
    }
  }
  return problems;
}
