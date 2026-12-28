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
import { createLayer } from './layers.js';
import { cameraAt, smooth, range, lerp } from './modules/camera.js';
import { toWorld } from './modules/scene.js';
import { colorToken, gradeToken } from '../skills/code-frame-video/scripts/tokens.js';

const query = new URLSearchParams(location.search);
const manifestPath = query.get('manifest') || '/codefilm/v5/film.manifest.json';
const manifest = await fetch('/' + manifestPath.replace(/^\/+/, '')).then((response) => response.json());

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
const [geometry, route, narration, terminalData] = await Promise.all([
  loadAsset(assetPaths.geometry),
  loadAsset(assetPaths.route),
  loadAsset(assetPaths.narration),
  loadAsset(assetPaths.terminal),
]);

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

const timeline = {
  FPS: manifest.fps,
  DURATION: manifest.duration,
  CHAPTERS: (manifest.timeline && manifest.timeline.chapters) || [],
  CUES: (manifest.timeline && manifest.timeline.cues) || [],
  TOTAL_KM: (manifest.timeline && manifest.timeline.totalKm) || 0,
  shots: (manifest.timeline && manifest.timeline.camera || []).length,
};
const cameraKeys = (manifest.timeline && manifest.timeline.camera) || [];

const bbox = (geometry && geometry.bbox) || [0, 0, 0, 0, 0, 0];
const center = { x: (bbox[0] + bbox[3]) / 2, z: (bbox[1] + bbox[4]) / 2 };

const context = {
  THREE, scene, camera, renderer, ctx, width: WIDTH, height: HEIGHT,
  manifest, timeline, grade: gradeToken(manifest.palette), source: glCanvas,
  assets: { geometry, route: routePoints, markers, narrationWords, terminal: terminalData },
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
      visible: vector.z < 1 && vector.x > -1.2 && vector.x < 1.2,
    };
  },
};

const layers = (manifest.layers || []).map((layer) => createLayer(layer.type, layer.params, context));
const sceneLayers = layers.filter((layer) => layer.pass === 'scene');
const frameLayers = layers.filter((layer) => layer.pass === 'frame');

/**
 * Draw one frame of the film.
 * @param {number} t Time in seconds.
 * @returns {void}
 */
function drawFrame(t) {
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
  const fog = manifest.fog || [0.062, 0.019, 0.1, 3.2];
  scene.fog.density = fog[0] + (fog[1] - fog[0]) * smooth(t, fog[2], fog[3]);
  for (const layer of sceneLayers) layer.update(t, state);
  if (sceneLayers.length) renderer.render(scene, camera);
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  for (const layer of frameLayers) layer.update(t, state);
}

window.__setT = (t) => drawFrame(Math.min(t, timeline.DURATION));
window.__manifest = manifest;
window.__ready = true;
drawFrame(0);
