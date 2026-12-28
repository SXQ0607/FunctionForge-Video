/**
 * @file The layer registry: every visual element a film may put on screen.
 *
 * A film is a manifest, not a page. A layer is a typed factory with parameters
 * and a pass: 'scene' layers feed the 3D frame, 'frame' layers draw on the 2D
 * overlay. The player instantiates the layers a manifest declares and drives
 * them from one clock, so a new film is a new manifest, not a new codebase.
 *
 * @module functionforge/engine/layers
 */

import * as THREE from 'three';
import { buildSandTable, createLights, toWorld } from './modules/scene.js';
import { createRoute } from './modules/route.js';
import { createHud } from './modules/hud.js';
import { gradeFrame } from './modules/look.js';
import { drawTerminal } from './modules/terminal.js';
import { createGenart } from './modules/genart/index.js';
import { createPrimitive } from './modules/genart/factory.js';
import { drawData } from './modules/data.js';
import { colorToken } from '../../skills/code-frame-video/scripts/tokens.js';

/**
 * A 3D scene: a model plus a plan that says what every part wears.
 * @param {object} params Layer parameters.
 * @param {object} context Player context.
 * @returns {object} Layer handle.
 */
function scene3d(params, context) {
  const { scene, assets, manifest, THREE: T } = context;
  if (!assets.geometry) {
    return { pass: 'scene', update() {}, dispose() {} };
  }
  const palette = manifest.palette || 'night';
  const plan = manifest.scene || params.plan || {};
  const table = buildSandTable(assets.geometry, palette, plan);
  scene.add(table.group);
  const lights = createLights(scene, palette, plan);
  const floor = new T.Mesh(
    new T.PlaneGeometry(90, 90),
    new T.MeshStandardMaterial({
      color: colorToken(palette, 'scene', 'floor'), roughness: 1,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.03;
  floor.receiveShadow = true;
  scene.add(floor);
  const rig = plan.lights || {};
  const sweepSpec = rig.sweep || {};
  return {
    pass: 'scene',
    lights,
    update(t, state) {
      const envelope = Math.min(1, Math.max(0, (t - 0.8) / 1.6))
        * (1 - Math.max(0, (t - 16.2) / 1.6));
      const sweepX = Math.sin(t * 0.34) * 5.6;
      const sweepZ = 1.6 + Math.cos(t * 0.21) * 2.8;
      lights.sweep.position.set(sweepX, sweepSpec.height === undefined ? 7.2 : sweepSpec.height, sweepZ + 1.6);
      lights.sweep.target.position.set(sweepX * 0.8, 0.1, sweepZ * 0.8);
      lights.sweep.target.updateMatrixWorld();
      lights.sweep.intensity = (sweepSpec.intensity === undefined ? 2.3 : sweepSpec.intensity)
        * envelope * (0.9 + 0.1 * Math.sin(t * 5.3));
    },
    dispose() {
      scene.remove(table.group);
      scene.remove(floor);
    },
  };
}

/**
 * The glowing route: a tube along a path, revealed over time.
 * @param {object} params Layer parameters.
 * @param {object} context Player context.
 * @returns {object} Layer handle.
 */
function route(params, context) {
  const { scene, assets, manifest } = context;
  if (!assets.route || !assets.route.length || !context.center) {
    return { pass: 'scene', update() {}, dispose() {} };
  }
  const points = assets.route.map((point) => toWorld(point[0], point[1], point[2], context.center));
  const glow = createRoute(points);
  scene.add(glow.group);
  const reveal = params.reveal || (manifest.route && manifest.route.reveal) || [0, 1];
  return {
    pass: 'scene',
    update(t, state) {
      const progress = state.smooth(t, reveal[0], reveal[1]);
      glow.update(t, progress);
    },
    dispose() {
      scene.remove(glow.group);
    },
  };
}

/**
 * Snow, drawn inside the 3D scene.
 * @param {object} params Layer parameters.
 * @param {object} context Player context.
 * @returns {object} Layer handle.
 */
function snow(params, context) {
  const { scene, THREE: T } = context;
  const count = params.count || 2200;
  let state = 20260321;
  const rand = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const base = new Float32Array(count * 3);
  const positions = new Float32Array(count * 3);
  const speed = new Float32Array(count);
  const phase = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    base[i * 3] = (rand() - 0.5) * 20;
    base[i * 3 + 1] = rand() * 12;
    base[i * 3 + 2] = (rand() - 0.5) * 18;
    speed[i] = 0.25 + rand() * 0.85;
    phase[i] = rand() * Math.PI * 2;
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(positions, 3));
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const cc = canvas.getContext('2d');
  const gradient = cc.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,0.95)');
  gradient.addColorStop(0.35, 'rgba(210,230,255,0.45)');
  gradient.addColorStop(1, 'rgba(180,210,255,0)');
  cc.fillStyle = gradient;
  cc.fillRect(0, 0, 64, 64);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const material = new T.PointsMaterial({
    size: 0.05, map: texture,
    color: colorToken(context.manifest.palette || 'night', 'scene', 'snow'),
    transparent: true, opacity: 0.4,
    depthWrite: false, blending: T.AdditiveBlending, sizeAttenuation: true,
  });
  const points = new T.Points(geometry, material);
  scene.add(points);
  return {
    pass: 'scene',
    update(t) {
      const storm = Math.min(1, Math.max(0, (t - 6.0) / 4.5));
      material.opacity = 0.3 + 0.5 * storm;
      material.size = 0.045 + 0.02 * storm;
      for (let i = 0; i < count; i += 1) {
        const fall = base[i * 3 + 1] - speed[i] * t;
        positions[i * 3] = base[i * 3] + Math.sin(t * 0.45 + phase[i]) * 0.42;
        positions[i * 3 + 1] = ((fall % 12) + 12) % 12;
        positions[i * 3 + 2] = base[i * 3 + 2] + Math.cos(t * 0.38 + phase[i] * 1.7) * 0.34;
      }
      geometry.attributes.position.needsUpdate = true;
    },
    dispose() {
      scene.remove(points);
    },
  };
}

/**
 * The documentary overlay: frame, spine, read-outs, markers, subtitles.
 * @param {object} params Layer parameters.
 * @param {object} context Player context.
 * @returns {object} Layer handle.
 */
function hud(params, context) {
  const { ctx, width, height, timeline } = context;
  const overlay = createHud({ width, height }, timeline, context.manifest.palette || 'night');
  const markers = context.assets.markers || [];
  return {
    pass: 'frame',
    update(t, state) {
      const projected = markers.map((marker) => {
        const world = context.project(marker);
        const show = state.progress > marker.fraction - 0.02;
        const fade = show ? state.smooth(t, 3.4 + marker.fraction * 6.2, 3.9 + marker.fraction * 6.2) : 0;
        return {
          code: marker.code,
          label: marker.label,
          x: world.x,
          y: world.y,
          visible: world.visible,
          alpha: fade * (1 - state.smooth(t, 15.4, 16.6)),
        };
      });
      overlay.draw(ctx, {
        t,
        frame: Math.round(t * timeline.FPS),
        progress: state.progress,
        markers: projected,
        narration: context.assets.narrationWords || {},
        shot: state.shot,
        shots: timeline.shots || 1,
      });
    },
  };
}

/**
 * The terminal body: real command output, typed out, inside the frame.
 * @param {object} params Layer parameters.
 * @param {object} context Player context.
 * @returns {object} Layer handle.
 */
function terminal(params, context) {
  const { ctx, width, height } = context;
  const data = context.assets.terminal;
  const palette = context.manifest.palette || 'night';
  return {
    pass: 'frame',
    update(t) {
      drawTerminal(ctx, data, params, t, palette, width, height);
    },
  };
}

/**
 * A generative-art sketch: pure 2D, drawn straight onto the overlay.
 * @param {object} params Layer parameters.
 * @param {object} context Player context.
 * @returns {object} Layer handle.
 */
function genart(params, context) {
  const { ctx, width, height, timeline, manifest } = context;
  const palette = manifest.palette || 'night';
  const overrides = Object.assign({}, params.params || {});
  for (const [key, role] of Object.entries(params.colors || {})) {
    overrides[key] = colorToken(palette, 'ui', role);
  }
  const sketch = createGenart(params.template || 'rain', overrides);
  const fps = timeline.FPS || 30;
  const start = params.startAt || 0;
  const end = params.endAt === undefined ? Infinity : params.endAt;
  return {
    pass: 'frame',
    update(t) {
      if (t < start || t > end) return;
      ctx.save();
      ctx.globalAlpha = params.opacity === undefined ? 1 : params.opacity;
      if (params.blend) ctx.globalCompositeOperation = params.blend;
      sketch.draw(ctx, Math.round((t - start) * fps), width, height);
      ctx.restore();
    },
  };
}

/**
 * A primitive from the factory: one small picture family, fully parameterised.
 * @param {object} params Layer parameters.
 * @param {object} context Player context.
 * @returns {object} Layer handle.
 */
function field(params, context) {
  const { ctx, width, height, timeline, manifest } = context;
  const palette = manifest.palette || 'night';
  const overrides = Object.assign({}, params.params || {});
  if (params.color) overrides.color = colorToken(palette, 'ui', params.color);
  const draw = createPrimitive(params.kind || 'grid', overrides);
  const fps = timeline.FPS || 30;
  const start = params.startAt || 0;
  const end = params.endAt === undefined ? Infinity : params.endAt;
  return {
    pass: 'frame',
    update(t) {
      if (t < start || t > end) return;
      ctx.save();
      ctx.globalAlpha = params.opacity === undefined ? 1 : params.opacity;
      if (params.blend) ctx.globalCompositeOperation = params.blend;
      draw(ctx, Math.round((t - start) * fps), width, height);
      ctx.restore();
    },
  };
}

/**
 * A data visual: figure, bars or line, driven by the manifest.
 * @param {object} params Layer parameters.
 * @param {object} context Player context.
 * @returns {object} Layer handle.
 */
function data(params, context) {
  const { ctx, width, height, manifest } = context;
  const palette = manifest.palette || 'night';
  const start = params.startAt || 0;
  const end = params.endAt === undefined ? Infinity : params.endAt;
  return {
    pass: 'frame',
    update(t) {
      if (t < start || t > end) return;
      drawData(ctx, params.spec, params, t, palette, width, height);
    },
  };
}

/**
 * The grade: colour, split tone and bloom over the frame.
 * @param {object} params Layer parameters.
 * @param {object} context Player context.
 * @returns {object} Layer handle.
 */
function grade(params, context) {
  const { ctx, width, height, grade: gradeParams, source } = context;
  return {
    pass: 'frame',
    update(t) {
      gradeFrame(ctx, source, width, height, gradeParams, { aberration: gradeParams.aberration });
    },
  };
}

/**
 * Every layer type a film may use.
 * @type {Record<string, (params: object, context: object) => object>}
 */
export const LAYERS = { scene3d, route, snow, hud, grade, terminal, genart, field, data };

/**
 * Instantiate one layer.
 * @param {string} type Layer type.
 * @param {object} params Layer parameters.
 * @param {object} context Player context.
 * @returns {object} Layer handle.
 */
export function createLayer(type, params, context) {
  const factory = LAYERS[type];
  if (!factory) throw new Error('unknown layer type: ' + type);
  return factory(params || {}, context);
}

/**
 * List the layer types, for the CLI and the tests.
 * @returns {string[]} Type names.
 */
export function listLayerTypes() {
  return Object.keys(LAYERS);
}
