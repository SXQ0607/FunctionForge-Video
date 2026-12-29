/**
 * @file The 3D scene: parts, surfaces, relief and lights, all driven by data.
 *
 * Nothing here knows what a sand table is. A scene plan says which palette
 * role each part borrows, which procedural surface it wears, how far it is
 * pushed around, and how the lights are placed. Change the plan and the same
 * geometry becomes a different picture; point it at another model and the
 * engine draws that instead.
 *
 * @module functionforge/engine/scene
 */

import * as THREE from 'three';
import { addBoxUV, addPlanarUV, bakeContactShade, displaceSurface, makeSurface } from './look.js';
import { colorToken } from '../../skills/code-frame-video/scripts/tokens.js';
import {
  LIGHT_RIG, PART_FINISH, PART_RELIEF, PART_ROLE, PART_SURFACE, SURFACES, resolveScenePlan,
} from './plan.js';

/**
 * Read a colour token, or undefined when the palette does not define it.
 * @param {string} palette Palette name.
 * @param {string} name Token name.
 * @returns {string|undefined} Hex colour.
 */
function tryColor(palette, name) {
  try {
    return colorToken(palette, 'scene', name);
  } catch {
    return undefined;
  }
}

/**
 * Read a colour token that every palette must have.
 * @param {string} palette Palette name.
 * @param {string} name Token name.
 * @returns {string} Hex colour.
 */
function requireColor(palette, name) {
  const value = tryColor(palette, name);
  if (!value) {
    throw new Error('palette ' + palette + ' has no scene colour ' + name);
  }
  return value;
}

/**
 * Materials for a scene, resolved from the plan and the palette.
 * @param {object} plan Resolved plan.
 * @returns {Record<string, object>} Material recipe per part.
 */
export function buildMaterials(plan) {
  const materials = {};
  for (const [part, role] of Object.entries(plan.roles)) {
    const finish = plan.finishes[part] || { roughness: 0.88, metalness: 0 };
    const emissive = finish.emissive ? tryColor(plan.palette, finish.emissive) : undefined;
    materials[part] = {
      color: colorToken(plan.palette, 'scene', role),
      roughness: finish.roughness,
      metalness: finish.metalness || 0,
      emissive: emissive || '#000000',
      emissiveIntensity: emissive ? (finish.emissiveIntensity || 1) : 0,
    };
  }
  return materials;
}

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
    positions[i * 3] = source[i * 3] - cx;
    positions[i * 3 + 1] = source[i * 3 + 2];
    positions[i * 3 + 2] = source[i * 3 + 1] - cz;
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
 * Build the scene of a model.
 * @param {object} manifest Geometry manifest.
 * @param {string} palette Palette name.
 * @param {object} plan Scene plan from the film manifest.
 * @param {object} [ao] Baked per-vertex AO: part → number[] (0..1), from tools/bake_ao.mjs.
 * @returns {{group: THREE.Group, center: {x: number, z: number}, parts: object}} The scene.
 */
export function buildSandTable(manifest, palette, plan, ao) {
  const group = new THREE.Group();
  const resolved = resolveScenePlan(plan, palette || 'night');
  const bbox = manifest.bbox;
  const cx = (bbox[0] + bbox[3]) / 2;
  const cz = (bbox[1] + bbox[4]) / 2;
  const surfaces = {};
  for (const [name, recipe] of Object.entries(SURFACES)) {
    surfaces[name] = makeSurface(recipe);
  }
  const recipes = buildMaterials(resolved);
  const parts = {};
  for (const [name, part] of Object.entries(manifest.parts)) {
    const recipe = recipes[name] || {
    color: requireColor(palette, 'fallback'), roughness: 0.85, metalness: 0,
    emissive: '#000000', emissiveIntensity: 0,
  };
    const material = new THREE.MeshStandardMaterial({
      color: recipe.color,
      roughness: recipe.roughness,
      metalness: recipe.metalness,
      emissive: recipe.emissive,
      emissiveIntensity: recipe.emissiveIntensity,
    });
    const geometry = makeGeometry(part, cx, cz);
    const surfaceName = resolved.surfaces[name];
    if (surfaceName && SURFACES[surfaceName]) {
      const surface = surfaces[surfaceName];
      const repeat = SURFACES[surfaceName].repeat;
      // Imported assets arrived without an authored UV set (OBJ/GLB never
      // carries one through obj2asset); planar XZ collapses vertical walls
      // into vertical stripes, so they get box (triplanar-style) mapping.
      // The generated sand table keeps its existing planar mapping.
      if (manifest.imported) {
        addBoxUV(geometry, repeat[0], repeat[1]);
      } else {
        addPlanarUV(geometry, repeat[0], repeat[1]);
      }
      material.map = surface.map;
      material.normalMap = surface.normalMap;
      material.roughnessMap = surface.roughnessMap;
      material.normalScale = new THREE.Vector2(0.85, 0.85);
      material.envMapIntensity = 0.45;
      const relief = resolved.relief[name] || 0;
      if (relief) displaceSurface(geometry, relief, name.startsWith('terrace_low') ? 150 : 90, 11 + name.length * 7);
      const finish = resolved.finishes[name];
      if (finish && finish.ao) {
        bakeContactShade(geometry, 26, finish.ao);
        material.vertexColors = true;
      }
      // Real path-traced AO (tools/bake_ao.mjs) beats the neighbour-average
      // contact shade: it sees the whole scene's crevices and building bases,
      // not just this part's own vertices. Multiplied into the same vertex
      // colour channel, so the two never fight over the same material.
      // ao is the baked asset ({rays, maxDistance, parts}); accept a bare part
      // map as well so callers can pass either shape.
      const baked = ao && (ao.parts ? ao.parts[name] : ao[name]);
      if (Array.isArray(baked) && baked.length === geometry.getAttribute('position').count) {
        const count = geometry.getAttribute('position').count;
        const colors = geometry.getAttribute('color')
          ? geometry.getAttribute('color').array.slice()
          : new Float32Array(count * 3).fill(1);
        for (let i = 0; i < count; i += 1) {
          const k = Math.max(0, Math.min(1, baked[i]));
          colors[i * 3] *= k;
          colors[i * 3 + 1] *= k;
          colors[i * 3 + 2] *= k;
        }
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        material.vertexColors = true;
      }
      material.needsUpdate = true;
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.setScalar(0.01);
    mesh.castShadow = name !== 'bed';
    mesh.receiveShadow = true;
    group.add(mesh);
    parts[name] = mesh;
  }
  return { group, center: { x: cx, z: cz }, parts };
}

/**
 * Create the light rig of a scene.
 * @param {THREE.Scene} scene Scene to light.
 * @param {string} palette Palette name.
 * @param {object} plan Scene plan from the film manifest.
 * @returns {object} Light handles.
 */
/**
 * Build a small procedural studio/sky environment for PBR reflections (PMREM).
 * Without scene.environment, metallic PBR surfaces reflect a black void.
 *
 * @param {THREE.WebGLRenderer} renderer Renderer owning the PMREM generator.
 * @param {string} palette Palette name.
 * @returns {THREE.Texture} Environment texture.
 */
export function createEnvironment(renderer, palette) {
  const envScene = new THREE.Scene();
  const geometry = new THREE.SphereGeometry(10, 32, 16);
  const position = geometry.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  const top = new THREE.Color(colorToken(palette, 'ui', 'void')).lerp(new THREE.Color(colorToken(palette, 'scene', 'hemiSky')), 0.45);
  const bottom = new THREE.Color(colorToken(palette, 'scene', 'floor'));
  const tmp = new THREE.Color();
  for (let i = 0; i < position.count; i += 1) {
    const k = Math.max(0, Math.min(1, position.getY(i) / 10 * 0.5 + 0.5));
    tmp.copy(bottom).lerp(top, k);
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const sphere = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
  envScene.add(sphere);
  // Bright soft panel representing the key light so glossy edges catch a highlight.
  const panel = new THREE.Mesh(
    new THREE.PlaneGeometry(5, 3),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(colorToken(palette, 'scene', 'keyLight')).multiplyScalar(2.2), side: THREE.DoubleSide }),
  );
  panel.position.set(-4, 6, 5);
  panel.lookAt(0, 0, 0);
  envScene.add(panel);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(envScene, 0.05);
  pmrem.dispose();
  geometry.dispose();
  sphere.material.dispose();
  panel.geometry.dispose();
  panel.material.dispose();
  return target.texture;
}

/**
 * Create the light rig of a scene.
 * @param {THREE.Scene} scene Scene to light.
 * @param {string} palette Palette name.
 * @param {object} plan Scene plan from the film manifest.
 * @returns {object} Light handles.
 */
export function createLights(scene, palette, plan) {
  const resolved = resolveScenePlan(plan, palette || 'night');
  const rig = resolved.lights;
  const name = palette || 'night';
  const hemiSpec = rig.hemi || LIGHT_RIG.hemi;
  const hemi = new THREE.HemisphereLight(
    requireColor(name, hemiSpec.sky),
    requireColor(name, hemiSpec.ground),
    hemiSpec.intensity === undefined ? 0.55 : hemiSpec.intensity,
  );
  scene.add(hemi);

  const keySpec = rig.key || LIGHT_RIG.key;
  const key = new THREE.DirectionalLight(requireColor(name, keySpec.color), keySpec.intensity);
  key.position.set(keySpec.position[0], keySpec.position[1], keySpec.position[2]);
  if (keySpec.shadow !== false) {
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
  }
  scene.add(key);

  const fillSpec = rig.fill || LIGHT_RIG.fill;
  const fill = new THREE.DirectionalLight(requireColor(name, fillSpec.color), fillSpec.intensity);
  fill.position.set(fillSpec.position[0], fillSpec.position[1], fillSpec.position[2]);
  scene.add(fill);

  const rimSpec = rig.rim || LIGHT_RIG.rim;
  const rim = new THREE.DirectionalLight(requireColor(name, rimSpec.color), rimSpec.intensity);
  rim.position.set(rimSpec.position[0], rimSpec.position[1], rimSpec.position[2]);
  scene.add(rim);

  const sweepSpec = rig.sweep || LIGHT_RIG.sweep;
  const sweep = new THREE.SpotLight(
    requireColor(name, sweepSpec.color),
    0, 26, sweepSpec.angle, sweepSpec.penumbra, sweepSpec.decay,
  );
  sweep.position.set(0, sweepSpec.height, 1.6);
  scene.add(sweep);
  scene.add(sweep.target);

  return { hemi, key, fill, rim, sweep };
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
    (x - center.x) * 0.01,
    z * 0.01,
    (y - center.z) * 0.01,
  );
}
