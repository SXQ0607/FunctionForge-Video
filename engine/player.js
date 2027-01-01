/**
 * @file The engine player: one manifest in, one film out.
 *
 * The player owns the clock, the renderer and the layer stack. Everything a
 * film shows is declared in its manifest, so making a new film means writing
 * a manifest and dropping in assets, never writing another page.
 *
 * Usage:
 *   /engine/player.html?manifest=/codefilm/v5/film.manifest.json
 */

import * as THREE from 'three';
import { GLTFLoader } from './vendor/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from './vendor/jsm/utils/SkeletonUtils.js';
import { createLayer } from './layers.js';
import { cameraAt, smooth, range, lerp } from './modules/camera.js';
import { toWorld } from './modules/scene.js';
import { colorToken, gradeToken } from '../skills/code-frame-video/scripts/tokens.js';
import { metricsFromImageData, findTextBoxOverlaps, boxesOutside, parseCssColor, contrastRatio, compositeOver, evaluateMetrics } from './modules/audit.js';

const query = new URLSearchParams(location.search);
const manifestPath = query.get('manifest') || '/codefilm/v5/film.manifest.json';
const manifest = await fetch('/' + manifestPath.replace(/^\/+/, '')).then(async (response) => {
  if (!response.ok) throw new Error('manifest load failed: HTTP ' + response.status + ' ' + manifestPath);
  return response.json();
});

const WIDTH = manifest.format === 'h' ? 1920 : 1080;
const HEIGHT = manifest.format === 'h' ? 1080 : 1920;

const glCanvas = document.getElementById('gl');
glCanvas.width = WIDTH;
glCanvas.height = HEIGHT;
const overlay = document.getElementById('c');
overlay.width = WIDTH;
overlay.height = HEIGHT;
const ctx = overlay.getContext('2d');

const scene = new THREE.Scene();
const PALETTE = manifest.palette || 'night';
const uiColor = (name) => colorToken(PALETTE, 'ui', name);
const sceneColor = (name) => colorToken(PALETTE, 'scene', name);
scene.background = new THREE.Color(uiColor('void'));
scene.fog = new THREE.FogExp2(uiColor('fog'), 0.062);
const camera = new THREE.PerspectiveCamera(40, WIDTH / HEIGHT, 0.1, 120);
const renderer = new THREE.WebGLRenderer({
  canvas: glCanvas, antialias: true, alpha: false, preserveDrawingBuffer: true,
});
renderer.setPixelRatio(1);
renderer.setSize(WIDTH, HEIGHT, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = manifest.exposure ?? 0.94;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

/**
 * Load one asset declared by the manifest.
 * @param {string} path Path from the server root.
 * @returns {Promise<object>} Parsed JSON.
 */
async function loadAsset(path) {
  if (!path) return null;
  const response = await fetch('/' + path.replace(/^\/+/, ''));
  if (!response.ok) return null;
  return response.json();
}

const assetPaths = manifest.assets || {};
const [geometry, route, narration, terminalData, ao] = await Promise.all([
  loadAsset(assetPaths.geometry),
  loadAsset(assetPaths.route),
  loadAsset(assetPaths.narration),
  loadAsset(assetPaths.terminal),
  loadAsset(assetPaths.ao),
]);

// Preload external GLB/glTF assets declared in assets.gltf ({ id: repoRelativePath })
// before any layer is constructed so story3d layer factories and updates stay synchronous.
const gltfModels = {};
if (assetPaths.gltf && typeof assetPaths.gltf === 'object') {
  const gltfLoader = new GLTFLoader();
  await Promise.all(Object.entries(assetPaths.gltf).map(async ([id, p]) => {
    if (typeof p !== 'string' || !p.trim()) return;
    const url = '/' + p.replace(/^\/+/, '');
    try {
      gltfModels[id] = await gltfLoader.loadAsync(url);
    } catch (err) {
      const msg = (err && err.message) ? err.message : String(err);
      throw new Error('gltf load failed for "' + id + '" (' + url + '): ' + msg);
    }
  }));
}
// Deep-clone an already-loaded GLTF scene graph with skeletons correctly rebound
// to the cloned bones so multiple actor instances animate independently.
function cloneGltfAsset(id) {
  const src = gltfModels[id];
  if (!src) throw new Error('gltf asset not loaded: ' + id);
  return { root: skeletonClone(src.scene), animations: src.animations || [] };
}

const markers = (geometry && geometry.markers) || [];
const routePoints = (route && route.route) || [];
for (const marker of markers) {
  let bestIndex = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < routePoints.length; i += 1) {
    const dx = routePoints[i][0] - marker.x;
    const dy = routePoints[i][1] - marker.y;
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = i;
    }
  }
  marker.fraction = routePoints.length ? bestIndex / (routePoints.length - 1) : 0;
}

const narrationWords = {};
for (const line of (narration && narration.lines) || []) narrationWords[line.text] = line.words;

const tlSpec = manifest.timeline || {};
const timeline = Object.assign({}, tlSpec, {
  FPS: manifest.fps,
  DURATION: manifest.duration,
  CHAPTERS: tlSpec.chapters || [],
  CUES: tlSpec.cues || [],
  TOTAL_KM: tlSpec.totalKm || 0,
  shots: (manifest.shots && manifest.shots.length) || (tlSpec.camera || []).length || 1,
});
const cameraKeys = (manifest.timeline && manifest.timeline.camera) || [];

const bbox = (geometry && geometry.bbox) || [0, 0, 0, 0, 0, 0];
const center = { x: (bbox[0] + bbox[3]) / 2, z: (bbox[1] + bbox[4]) / 2 };

const context = {
  THREE, scene, camera, renderer, ctx, width: WIDTH, height: HEIGHT,
  manifest, timeline, grade: gradeToken(manifest.palette), source: glCanvas,
  assets: { geometry, route: routePoints, markers, narrationWords, terminal: terminalData, ao, gltf: gltfModels },
  cloneGltf: cloneGltfAsset,
  center,
  cameraAt: (t) => cameraAt(cameraKeys, t),
  smooth, range, lerp,
  /**
   * Project a marker onto the screen.
   * @param {object} marker Marker with model coordinates.
   * @returns {{x: number, y: number, visible: boolean}} Screen position.
   */
  project(marker) {
    const world = toWorld(marker.x, marker.y, marker.z, center);
    const vector = world.clone().project(camera);
    return {
      x: (vector.x * 0.5 + 0.5) * WIDTH,
      y: (-vector.y * 0.5 + 0.5) * HEIGHT,
      visible: vector.z < 1 && vector.z > -1 && vector.x > -1.2 && vector.x < 1.2
        && vector.y > -1.1 && vector.y < 1.1,
    };
  },
};

const layers = (manifest.layers || []).map((layer) => createLayer(layer.type, layer.params, context));
const sceneLayers = layers.filter((layer) => layer.pass === 'scene');
const frameLayers = layers.filter((layer) => layer.pass === 'frame');

// ---------------------------------------------------------------------------
// Visual gate: record every text box the overlay draws so the audit can prove
// overlap / overflow / contrast instead of trusting a human eyeball.
// ---------------------------------------------------------------------------
const textBoxes = [];
let textProbeEnabled = true;
const rawFillText = ctx.fillText.bind(ctx);
ctx.fillText = function patchedFillText(text, x, y, maxWidth) {
  // Capture the state BEFORE the draw: the HUD often multiplies globalAlpha to 0
  // to hide an element and then resets it inside the same function, a formatter
  // leaves "rgba(r,g,b,0)" behind — recording that as "ink" yields a false 1:1.
  const paintAlpha = Number(ctx.globalAlpha);
  const paintStyle = typeof ctx.fillStyle === 'string' ? ctx.fillStyle : '#000000';
  rawFillText(text, x, y, maxWidth);
  if (!textProbeEnabled) return;
  try {
    const t = String(text);
    if (!t.trim()) return;
    if (!(paintAlpha > 0.02)) return;
    const styleColor = parseCssColor(paintStyle);
    if (styleColor && styleColor.a !== undefined && styleColor.a <= 0.02) return;
    const m = ctx.measureText(t);
    const fontSize = parseFloat(ctx.font) || 16;
    const asc = m.actualBoundingBoxAscent === undefined ? fontSize * 0.82 : m.actualBoundingBoxAscent;
    const desc = m.actualBoundingBoxDescent === undefined ? fontSize * 0.18 : m.actualBoundingBoxDescent;
    const w = m.width;
    let bx = x;
    if (ctx.textAlign === 'center') bx = x - w / 2;
    else if (ctx.textAlign === 'right' || ctx.textAlign === 'end') bx = x - w;
    const box = {
      text: t.slice(0, 40),
      x: Math.round(bx), y: Math.round(y - asc), w: Math.round(w), h: Math.round(asc + desc),
      color: paintStyle,
      alpha: paintAlpha > 0 ? paintAlpha : 1,
    };
    // Subtitles draw a dark shadow copy under the ink copy (offset +2,+3). Keep one:
    // prefer the brighter (ink) copy, drop the dark shadow duplicate.
    const lumaOf = (css) => {
      const c = parseCssColor(css);
      return c ? (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) : 0;
    };
    const dupIndex = textBoxes.findIndex((other) => other.text === box.text
      && Math.abs(other.x - box.x) <= 4 && Math.abs(other.y - box.y) <= 5);
    if (dupIndex >= 0) {
      if (lumaOf(box.color) > lumaOf(textBoxes[dupIndex].color)) textBoxes[dupIndex] = box;
    } else {
      textBoxes.push(box);
    }
  } catch (error) {
    // Never let the probe break a frame.
  }
};

/**
 * Per-character reveal draws each glyph with its own fillText call. Without
 * this, a subtitle is recorded as N boxes that may slightly overlap each other
 * and flag a false "text overlap". Wrap a run of per-glyph calls in one box.
 * @param {string} text Full subtitle text.
 * @param {number} x Start x of the first glyph.
 * @param {number} y Baseline.
 * @param {string} color Ink colour (rgba prefix or css).
 * @param {number} alpha Opacity for the whole run.
 * @param {() => void} draw Runs the per-glyph drawing.
 * @returns {void}
 */
window.__withGlyphRun = (text, x, y, color, alpha, draw) => {
  textProbeEnabled = false;
  try {
    draw();
  } finally {
    textProbeEnabled = true;
  }
  try {
    const m = ctx.measureText(text);
    const fontSize = parseFloat(ctx.font) || 16;
    const asc = m.actualBoundingBoxAscent === undefined ? fontSize * 0.82 : m.actualBoundingBoxAscent;
    const desc = m.actualBoundingBoxDescent === undefined ? fontSize * 0.18 : m.actualBoundingBoxDescent;
    textBoxes.push({
      text: String(text).slice(0, 40),
      x: Math.round(x), y: Math.round(y - asc), w: Math.round(m.width), h: Math.round(asc + desc),
      color: color || '#FFFFFF', alpha: Number(alpha) || 1,
    });
  } catch (error) {
    // ignore
  }
};

/**
 * Draw one frame of the film.
 * @param {number} t Time in seconds.
 * @returns {void}
 */
function drawFrame(t) {
  textBoxes.length = 0;
  const reveal = (manifest.route && manifest.route.reveal) || [0, 1];
  const progress = smooth(t, reveal[0], reveal[1]);
  let shot = 1;
  for (let i = 0; i < cameraKeys.length; i += 1) {
    if (t >= cameraKeys[i].t) shot = i + 1;
  }
  const state = { t, frame: Math.round(t * timeline.FPS), progress, shot, cameraAt: context.cameraAt, smooth, range, lerp };
  const cam = cameraAt(cameraKeys, t);
  camera.position.set(cam.pos[0], cam.pos[1], cam.pos[2]);
  camera.fov = cam.fov;
  camera.updateProjectionMatrix();
  camera.lookAt(cam.look[0], cam.look[1], cam.look[2]);
  if (typeof manifest.fog === 'number' && Number.isFinite(manifest.fog)) {
    scene.fog.density = manifest.fog;
  } else {
    const fog = Array.isArray(manifest.fog) ? manifest.fog : [0.062, 0.019, 0.1, 3.2];
    const f0 = Number.isFinite(fog[0]) ? fog[0] : 0.062;
    const f1 = Number.isFinite(fog[1]) ? fog[1] : f0;
    const t0 = Number.isFinite(fog[2]) ? fog[2] : 0.1;
    const t1 = Number.isFinite(fog[3]) ? fog[3] : 3.2;
    scene.fog.density = f0 + (f1 - f0) * smooth(t, t0, t1);
  }
  for (const layer of sceneLayers) layer.update(t, state);
  if (sceneLayers.length) renderer.render(scene, camera);
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  for (const layer of frameLayers) layer.update(t, state);
  lastT = t;
}

// ---------------------------------------------------------------------------
// window.__auditFrame(t): composite #gl + #c, read pixels, judge text boxes.
// Zero external dependencies; pure canvas + the pure helpers in modules/audit.js.
// ---------------------------------------------------------------------------
const auditCanvas = document.createElement('canvas');
const auditCtx = auditCanvas.getContext('2d', { willReadFrequently: true });

/**
 * Measure the composited frame (WebGL + overlay) plus its measured text.
 * @param {number} [t] Time in seconds; defaults to the last drawn time.
 * @param {object} [options] { scale: downscale factor, limits }.
 * @returns {object} Audit JSON.
 */
window.__auditFrame = (t, options = {}) => {
  if (t !== undefined) window.__setT(t);
  const scale = Math.max(2, Math.round(options.scale || 4));
  const cw = Math.max(1, Math.round(WIDTH / scale));
  const ch = Math.max(1, Math.round(HEIGHT / scale));
  if (auditCanvas.width !== cw || auditCanvas.height !== ch) {
    auditCanvas.width = cw;
    auditCanvas.height = ch;
  }
  auditCtx.clearRect(0, 0, cw, ch);
  // Mirror the pipeline (tools/genart/render.mjs): fill the page background first,
  // then #gl, then the overlay #c. Without the background, films whose WebGL
  // canvas never rendered (pure-2D films) composite over transparent black and
  // read far brighter than the encoded video.
  // The base fill is the palette's own void colour (same as scene.background),
  // never a literal: hardcoding one hex would fail the style linter for every
  // palette that does not happen to contain it.
  const bodyBg = getComputedStyle(document.body).backgroundColor;
  auditCtx.fillStyle = (bodyBg && bodyBg !== 'rgba(0, 0, 0, 0)') ? bodyBg : uiColor('void');
  auditCtx.fillRect(0, 0, cw, ch);
  auditCtx.drawImage(glCanvas, 0, 0, cw, ch);
  auditCtx.drawImage(overlay, 0, 0, cw, ch);
  const pixels = metricsFromImageData(auditCtx.getImageData(0, 0, cw, ch));

  // Background under a text box: median luminance of a thin ring just outside
  // the glyph box. Sampling inside the box would average the glyph itself in
  // (bright ink lifts its own "background"); sampling the whole frame is wrong
  // for small text on a dark plate. The ring, median-filtered, matches what a
  // viewer actually sees behind the letters, and ignores stray rain streaks.
  const bgSample = (box) => {
    const pad = Math.max(3, Math.round(6 / scale));
    const x0 = Math.max(0, Math.floor((box.x - pad) / scale));
    const y0 = Math.max(0, Math.floor((box.y - pad) / scale));
    const x1 = Math.min(cw - 1, Math.ceil((box.x + box.w + pad) / scale));
    const y1 = Math.min(ch - 1, Math.ceil((box.y + box.h + pad) / scale));
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    if (w <= 0 || h <= 0) return { r: 0, g: 0, b: 0 };
    const data = auditCtx.getImageData(x0, y0, w, h).data;
    const ring = [];
    const ix0 = Math.max(0, Math.floor((box.x + 1) / scale) - x0);
    const iy0 = Math.max(0, Math.floor((box.y + 1) / scale) - y0);
    const ix1 = Math.min(w - 1, Math.ceil((box.x + box.w) / scale) - x0);
    const iy1 = Math.min(h - 1, Math.ceil((box.y + box.h) / scale) - y0);
    for (let yy = 0; yy < h; yy += 1) {
      for (let xx = 0; xx < w; xx += 1) {
        const inside = xx >= ix0 && xx <= ix1 && yy >= iy0 && yy <= iy1;
        if (inside) continue;
        const i = (yy * w + xx) * 4;
        ring.push({ r: data[i], g: data[i + 1], b: data[i + 2], y: 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2] });
      }
    }
    if (!ring.length) return { r: 0, g: 0, b: 0 };
    ring.sort((a, b) => a.y - b.y);
    return ring[Math.floor(ring.length / 2)];
  };

  // Text that is mid-fade (globalAlpha < minTextAlpha) is not a legible text
  // frame at all — judging its contrast scores a 3% opacity glyph as "1:1".
  // Such boxes stay in the list (so overlap/overflow still see them) but are
  // excluded from the contrast verdict.
  const minTextAlpha = options.minTextAlpha === undefined ? 0.15 : Number(options.minTextAlpha);
  // Ink that is itself translucent is only a real contrast failure once it is
  // more than half-way faded in: a HUD fading up over 1.5s is invisible at 0.24
  // opacity by design, and scoring it reads 1.56:1 for a label nobody can see.
  const minInkAlpha = options.minInkAlpha === undefined ? 0.5 : Number(options.minInkAlpha);
  const measured = textBoxes.map((box) => {
    const fg = parseCssColor(box.color);
    let contrast = null;
    let bg = null;
    const inkAlpha = (fg ? (fg.a === undefined ? 1 : fg.a) : 1) * box.alpha;
    if (fg && box.alpha >= minTextAlpha && inkAlpha >= minInkAlpha) {
      bg = bgSample(box);
      const composed = compositeOver({ ...fg, a: fg.a === undefined ? box.alpha : fg.a * box.alpha }, bg);
      const ratio = contrastRatio(composed, bg);
      contrast = Number(ratio.toFixed(2));
    }
    return { text: box.text, x: box.x, y: box.y, w: box.w, h: box.h, contrast, color: box.color, alpha: Number(box.alpha.toFixed(2)), bg };
  });

  const safe = (manifest.composition && manifest.composition.safe) || null;
  const safeRect = safe || (WIDTH > HEIGHT
    ? { x: Math.round(WIDTH * 0.04), y: Math.round(HEIGHT * 0.05), w: Math.round(WIDTH * 0.92), h: Math.round(HEIGHT * 0.9) }
    : { x: Math.round(WIDTH * 0.045), y: Math.round(HEIGHT * 0.055), w: Math.round(WIDTH * 0.91), h: Math.round(HEIGHT * 0.88) });
  const text = {
    count: measured.length,
    overlaps: findTextBoxOverlaps(measured),
    outside: boxesOutside(measured, safeRect),
    lowContrast: measured.filter((b) => (b.contrast !== null) && b.contrast < ((b.h >= 24) ? 3 : 4.5))
      .map((b) => ({ text: b.text, contrast: b.contrast, h: b.h })),
    boxes: measured,
  };
  const problems = [];
  problems.push(...evaluateMetrics(pixels, options.limits || manifest.visualGate || {}));
  for (const hit of text.overlaps) problems.push('文字重叠 «' + hit.a + '» × «' + hit.b + '» ' + hit.area + 'px²');
  for (const hit of text.outside) problems.push('文字越界 «' + hit.text + '» ' + hit.out + 'px');
  for (const hit of text.lowContrast) problems.push('对比度不足 ' + hit.contrast + ':1 «' + hit.text + '»');
  return { ok: problems.length === 0, t: lastT, scale, pixels, text, problems };
};

let lastT = 0;

window.__setT = (t) => drawFrame(Math.min(t, timeline.DURATION));
window.__manifest = manifest;
window.__scene = scene;
window.__camera = camera;
window.__auditReady = true;
window.__setT(0);
window.__ready = true;
