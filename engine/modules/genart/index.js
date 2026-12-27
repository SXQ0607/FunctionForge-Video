/**
 * @file The generative-art sketch registry.
 *
 * Sketches are pure functions of the frame: the same frame always draws the
 * same picture, so a film can be re-rendered and still match. A layer picks a
 * sketch by name and overrides its parameters, including the colours, which
 * come from the palette rather than from the sketch.
 *
 * @module functionforge/engine/genart
 */

import { createSketch as rainCreate, DEFAULTS as RAIN_DEFAULTS } from './rain.js';
import { createSketch as blossomCreate, DEFAULTS as BLOSSOM_DEFAULTS } from './blossom.js';
import { createSketch as swallowCreate, DEFAULTS as SWALLOW_DEFAULTS } from './swallow.js';

/**
 * Every sketch the engine can draw.
 * @type {Record<string, {create: Function, defaults: object, label: string, colors: string[]}>}
 */
export const TEMPLATES = {
  rain: {
    create: rainCreate,
    defaults: RAIN_DEFAULTS,
    label: '雨帘',
    colors: ['COLOR'],
  },
  blossom: {
    create: blossomCreate,
    defaults: BLOSSOM_DEFAULTS,
    label: '梅枝',
    colors: ['BRANCH_COLOR', 'BLOOM_COLOR', 'BLOOM_CORE', 'PETAL_COLOR'],
  },
  swallow: {
    create: swallowCreate,
    defaults: SWALLOW_DEFAULTS,
    label: '燕群',
    colors: ['BIRD_COLOR'],
  },
};

/**
 * Create a sketch by name.
 * @param {string} name Sketch name.
 * @param {object} overrides Parameter overrides.
 * @returns {{draw: Function}} The sketch.
 */
export function createGenart(name, overrides) {
  const template = TEMPLATES[name];
  if (!template) throw new Error('unknown sketch: ' + name);
  return template.create(overrides || {});
}

/**
 * List the sketches, for the CLI and the tests.
 * @returns {{name: string, label: string, params: string[]}[]} Sketch list.
 */
export function listTemplates() {
  return Object.entries(TEMPLATES).map(([name, template]) => ({
    name,
    label: template.label,
    params: Object.keys(template.defaults),
  }));
}
