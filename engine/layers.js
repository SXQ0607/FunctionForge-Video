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
import { buildSandTable, createLights, createEnvironment, toWorld } from './modules/scene.js';
import { createRoute } from './modules/route.js';
import { createHud } from './modules/hud.js';
import { gradeFrame } from './modules/look.js';
import { drawTerminal } from './modules/terminal.js';
import { createGenart } from './modules/genart/index.js';
import { createPrimitive } from './modules/genart/factory.js';
import { drawData } from './modules/data.js';
import { sampleFromGeometry, cameraFrom, projectSplats, rasterizeSplats } from './modules/splat.js';
import { createMist } from './modules/mist.js';
import { colorToken } from '../../skills/code-frame-video/scripts/tokens.js';
import { drawIcon, ICONS } from './modules/icons.js';
import { story3d } from './modules/story.js';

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
  if (!scene.environment && context.renderer) {
    scene.environment = createEnvironment(context.renderer, palette);
  }
  const table = buildSandTable(assets.geometry, palette, plan, assets.ao);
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
      const dur = manifest.duration || 18;
      const fadeIn = params.sweepFadeIn || [0.8, 2.4];
      const fadeOut = params.sweepFadeOut || [dur - 1.8, dur - 0.2];
      const envelope = Math.min(1, Math.max(0, (t - fadeIn[0]) / (fadeIn[1] - fadeIn[0] || 1)))
        * (1 - Math.min(1, Math.max(0, (t - fadeOut[0]) / (fadeOut[1] - fadeOut[0] || 1))));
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
      const stormWindow = params.stormWindow || [6.0, 10.5];
      const storm = Math.min(1, Math.max(0, (t - stormWindow[0]) / (stormWindow[1] - stormWindow[0] || 1)));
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
  const { ctx, width, height, timeline, manifest } = context;
  const overlay = createHud({ width, height }, timeline, manifest.palette || 'night', params);
  const markers = context.assets.markers || [];
  const reveal = params.markerReveal || (manifest.route && manifest.route.reveal) || [3.4, 9.6];
  const hideAt = params.markerHideAt === undefined ? (manifest.duration - 2.4) : params.markerHideAt;
  return {
    pass: 'frame',
    update(t, state) {
      const mode = params.mode || 'minimal';
      const projected = mode === 'minimal' && !params.showMarkers ? [] : markers.map((marker) => {
        const world = context.project(marker);
        const show = state.progress > (marker.fraction || 0) - 0.02;
        const start = reveal[0] + (reveal[1] - reveal[0]) * (marker.fraction || 0);
        const fade = show ? state.smooth(t, start, start + 0.5) : 0;
        return {
          code: marker.code,
          label: marker.label,
          x: world.x,
          y: world.y,
          visible: world.visible,
          alpha: fade * (1 - state.smooth(t, hideAt, hideAt + 1.2)),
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
      if (params.post !== false) overlay.postOverlay(ctx, Math.round(t * timeline.FPS), t);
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
      const g = params.saturate === undefined ? gradeParams
        : Object.assign({}, gradeParams, { saturate: Number(params.saturate) });
      gradeFrame(ctx, source, width, height, g, {
        aberration: gradeParams.aberration,
        bloomStrength: params.bloom === undefined ? (gradeParams.bloomStrength || 0) * 0.35 : params.bloom,
      });
    },
  };
}

/**
 * Volumetric light: a visible beam of light through haze.
 *
 * The engine already has a SpotLight (the sweep) but a light in three.js only
 * lights surfaces — there is no visible shaft. This layer adds the shaft itself:
 * a cone mesh with additive, view-faded material, parented to a light-ish rig
 * and driven by the same clock, so the beam can breathe, sweep and fade. It is
 * a real volumetric approximation (not a real participating-media integrator),
 * cheap enough to run in the browser and reproducible frame to frame.
 * @param {object} params Layer parameters.
 * @param {object} context Player context.
 * @returns {object} Layer handle.
 */
function volumetric(params, context) {
  const { scene, manifest, THREE: T } = context;
  const palette = manifest.palette || 'night';
  const color = params.color
    ? colorToken(palette, 'ui', params.color)
    : colorToken(palette, 'scene', 'sweepLight');
  const height = params.height === undefined ? 9 : params.height;
  const radius = params.radius === undefined ? 2.4 : params.radius;
  const topRadius = params.topRadius === undefined ? 0.12 : params.topRadius;
  const baseAngle = params.angle === undefined ? 0.32 : params.angle;
  const baseAlpha = params.opacity === undefined ? 0.20 : params.opacity;
  const originY = params.y === undefined ? height : params.y;
  const originX = params.x === undefined ? 0 : params.x;
  const originZ = params.z === undefined ? 0 : params.z;

  // A cone with its apex at the light and its base on the floor. The apex is
  // closed by a tiny top radius so the mesh is a clean truncated cone.
  const geometry = new T.CylinderGeometry(topRadius, radius, height, 48, 1, true);
  geometry.translate(0, -height / 2, 0);

  // Soft edges: fade the shaft with a view-normal (fresnel-like) term so the
  // silhouette dissolves instead of reading as a hard triangle. uv.x wraps
  // around the cone (seam at ±180°), so it must not be used for a radial mask.
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    uniforms: {
      uColor: { value: new T.Color(color) },
      uAlpha: { value: baseAlpha },
      uPower: { value: 1.35 },
      uEdge: { value: 2.2 },
    },
    vertexShader: [
      'varying vec2 vUv;',
      'varying vec3 vNormalV;',
      'varying vec3 vViewPos;',
      'void main() {',
      '  vUv = uv;',
      '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
      '  vViewPos = mv.xyz;',
      '  vNormalV = normalize(normalMatrix * normal);',
      '  gl_Position = projectionMatrix * mv;',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform vec3 uColor;',
      'uniform float uAlpha;',
      'uniform float uPower;',
      'uniform float uEdge;',
      'varying vec2 vUv;',
      'varying vec3 vNormalV;',
      'varying vec3 vViewPos;',
      'void main() {',
      '  float t = clamp(vUv.y, 0.0, 1.0);',
      '  float fall = pow(t, uPower);',
      '  vec3 viewDir = normalize(-vViewPos);',
      '  float ndv = abs(dot(normalize(vNormalV), viewDir));',
      '  float edge = pow(ndv, uEdge);',
      '  float a = uAlpha * edge * fall;',
      '  gl_FragColor = vec4(uColor, a);',
      '}',
    ].join('\n'),
  });

  const beam = new T.Mesh(geometry, material);
  beam.position.set(originX, originY, originZ);
  beam.renderOrder = 2;
  scene.add(beam);

  let t0 = null;
  return {
    pass: 'scene',
    update(t, state) {
      if (t0 === null) t0 = t;
      const k = state ? state.smooth : (a, b, c) => (c === undefined ? 0 : Math.min(1, Math.max(0, (c - a) / (b - a))));
      const fadeIn = params.fadeIn === undefined ? 0.6 : params.fadeIn;
      const fadeOut = params.fadeOut === undefined ? 1.2 : params.fadeOut;
      const dur = manifest.duration || 18;
      const appear = Math.min(1, Math.max(0, (t - t0) / Math.max(0.001, fadeIn)));
      const vanish = 1 - Math.min(1, Math.max(0, (t - (dur - fadeOut)) / Math.max(0.001, fadeOut)));
      const breathe = 0.9 + 0.1 * Math.sin(t * 0.7);
      material.uniforms.uAlpha.value = baseAlpha * appear * vanish * breathe;
      const sway = (params.sway === undefined ? 0.35 : params.sway);
      beam.rotation.z = Math.sin(t * 0.23) * sway;
      beam.rotation.x = Math.cos(t * 0.19) * sway * 0.8;
    },
    dispose() {
      scene.remove(beam);
      geometry.dispose();
      material.dispose();
    },
  };
}

/**
 * Splat layer: render the scene model as a 3D Gaussian-splat point cloud.
 *
 * Splats are sampled once from the geometry asset (no new asset needed), then
 * every frame they are projected with the film camera, depth-sorted and
 * rasterized into a small RGBA buffer that is scaled up onto the overlay.
 * This is a software implementation of the real splatting pipeline (see
 * engine/modules/splat.js) — deterministic, zero GPU state.
 * @param {object} params Layer parameters.
 * @param {object} context Player context.
 * @returns {object} Layer handle.
 */
function splat(params, context) {
  const { ctx, width, height, assets, manifest, camera } = context;
  if (!assets.geometry) return { pass: 'frame', update() {} };
  const palette = manifest.palette || 'night';
  const colors = (params.colors || ['ink', 'amber', 'dim']).map((role) => {
    try {
      const hex = colorToken(palette, 'ui', role);
      return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
    } catch {
      return [206, 220, 235];
    }
  });
  const splats = sampleFromGeometry(assets.geometry, {
    stride: params.stride || 2,
    scale: params.scale || 0.06,
    alpha: params.alpha === undefined ? 0.75 : params.alpha,
    colors,
  });

  // The splat buffer can be lower resolution than the frame: the diamond/ellipse
  // splats are soft, so a 540x960 buffer scaled 2x is indistinguishable and 4x
  // cheaper to rasterize.
  const scaleDown = params.downsample || 2;
  const bw = Math.max(64, Math.round(width / scaleDown));
  const bh = Math.max(64, Math.round(height / scaleDown));
  const buffer = new Uint8ClampedArray(bw * bh * 4);
  const canvas = document.createElement('canvas');
  canvas.width = bw;
  canvas.height = bh;
  const cctx = canvas.getContext('2d');
  const image = cctx.createImageData(bw, bh);

  const fov = (camera && camera.fov) || 40;
  return {
    pass: 'frame',
    update(t, state) {
      const pos = camera.position;
      // Look target: derive from the live camera's forward vector so the splat
      // camera always matches the 3D camera without threading extra state.
      const dir = new THREE.Vector3();
      camera.getWorldDirection(dir);
      const look = [pos.x + dir.x * 10, pos.y + dir.y * 10, pos.z + dir.z * 10];
      const cam = cameraFrom([pos.x, pos.y, pos.z], look, fov, bw, bh);
      const projected = projectSplats(splats, cam);
      buffer.fill(0);
      rasterizeSplats(projected, bw, bh, buffer);
      image.data.set(buffer);
      cctx.putImageData(image, 0, 0);
      ctx.save();
      ctx.globalAlpha = params.layerOpacity === undefined ? 1 : params.layerOpacity;
      ctx.globalCompositeOperation = params.blend || 'source-over';
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(canvas, 0, 0, width, height);
      ctx.restore();
    },
    dispose() {},
  };
}

/**
 * Fog cards: layered translucent mist planes in the 3D scene.
 * @param {object} params Layer parameters.
 * @param {object} context Player context.
 * @returns {object} Layer handle.
 */
function mistLayer(params, context) {
  return createMist(params, context);
}

/**
 * Every layer type a film may use.
 * @type {Record<string, (params: object, context: object) => object>}
 */
/**
 * Programmatic vector icons: the marks a manifest places on the frame.
 *
 * The layer window is in seconds (at, endAt, fade); the position of each
 * icon is normalised, 0 to 1, across the frame. Icons fade in and out on an
 * eased curve computed from the frame number, so a frame is still a pure
 * function of its time.
 *
 * @param {object} params Layer parameters.
 * @param {object} context Player context.
 * @returns {object} Layer handle.
 */
function icons(params, context) {
  const { ctx, width, height, manifest, timeline } = context;
  const palette = manifest.palette || 'night';
  const fps = timeline.FPS || 30;
  const known = Object.keys(ICONS);
  const items = (params.icons || []).filter((item) => item && known.indexOf(item.name) !== -1);
  const start = params.at === undefined ? (params.startAt || 0) : params.at;
  const end = params.endAt === undefined ? Infinity : params.endAt;
  const fade = params.fade === undefined ? 0.4 : params.fade;
  const mono = 'Consolas, "Microsoft YaHei", monospace';
  return {
    pass: 'frame',
    update(t, state) {
      const frame = state && state.frame !== undefined ? state.frame : Math.round(t * fps);
      const startFrame = start * fps;
      const endFrame = end * fps;
      if (frame < startFrame || frame > endFrame) return;
      const fadeFrames = Math.max(0, fade * fps);
      const appear = fadeFrames > 0
        ? smooth(frame, startFrame, startFrame + fadeFrames)
        : (frame >= startFrame ? 1 : 0);
      const vanish = endFrame === Infinity || fadeFrames <= 0
        ? 1
        : 1 - smooth(frame, endFrame - fadeFrames, endFrame);
      const alpha = appear * vanish * (params.opacity === undefined ? 1 : params.opacity);
      if (alpha <= 0.001) return;
      for (const item of items) {
        const place = iconPosition(item, width, height);
        const size = item.size === undefined ? 48 : item.size;
        const color = iconRole(palette, item.color);
        ctx.save();
        ctx.globalAlpha = alpha;
        drawIcon(ctx, item.name, place.x, place.y, size, color, item.options);
        if (item.label) {
          ctx.font = '400 ' + Math.max(12, Math.round(size * 0.3)) + 'px ' + mono;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = color;
          ctx.fillText(item.label, place.x + size * 0.62, place.y);
        }
        ctx.restore();
      }
    },
  };
}

export const LAYERS = {
  scene3d, route, snow, hud, grade, terminal, genart, field, data, volumetric, splat, mist: mistLayer,
  icons, story3d,
};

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
