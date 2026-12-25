/**
 * @file Snow, airborne haze and the sweeping key beam.
 *
 * style-palette: night
 * style-format: v
 *
 * Every position is recomputed from the film time, never accumulated, so a
 * frame rendered twice looks exactly the same.
 */

import * as THREE from 'three';

/**
 * Deterministic pseudo random generator.
 * @param {number} seed Seed value.
 * @returns {() => number} Generator returning 0..1.
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Soft round sprite used for snow flakes and haze.
 * @param {number} size Texture size in pixels.
 * @param {string} inner Colour of the hot centre.
 * @returns {THREE.Texture} Texture.
 */
function softSprite(size, inner) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, inner);
  gradient.addColorStop(0.28, 'rgba(210,230,255,0.42)');
  gradient.addColorStop(1, 'rgba(170,205,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Create the weather rig.
 * @param {THREE.Scene} scene Scene to add to.
 * @param {object} lights Light handles from the scene module.
 * @returns {object} Weather handles with an update method.
 */
export function createWeather(scene, lights) {
  const group = new THREE.Group();
  scene.add(group);

  const COUNT = 2200;
  const rand = mulberry32(20260321);
  const base = new Float32Array(COUNT * 3);
  const positions = new Float32Array(COUNT * 3);
  const speed = new Float32Array(COUNT);
  const phase = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i += 1) {
    base[i * 3] = (rand() - 0.5) * 20;
    base[i * 3 + 1] = rand() * 12;
    base[i * 3 + 2] = (rand() - 0.5) * 18;
    speed[i] = 0.25 + rand() * 0.85;
    phase[i] = rand() * Math.PI * 2;
  }
  const snowGeometry = new THREE.BufferGeometry();
  snowGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const snowMaterial = new THREE.PointsMaterial({
    size: 0.05,
    map: softSprite(64, 'rgba(255,255,255,0.95)'),
    color: 0xCFE2FF,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  const snow = new THREE.Points(snowGeometry, snowMaterial);
  group.add(snow);

  // A second, coarser layer reads as depth in the beam.
  const COUNT_FAR = 700;
  const baseFar = new Float32Array(COUNT_FAR * 3);
  const positionsFar = new Float32Array(COUNT_FAR * 3);
  const speedFar = new Float32Array(COUNT_FAR);
  const phaseFar = new Float32Array(COUNT_FAR);
  for (let i = 0; i < COUNT_FAR; i += 1) {
    baseFar[i * 3] = (rand() - 0.5) * 26;
    baseFar[i * 3 + 1] = rand() * 14;
    baseFar[i * 3 + 2] = (rand() - 0.5) * 22;
    speedFar[i] = 0.12 + rand() * 0.4;
    phaseFar[i] = rand() * Math.PI * 2;
  }
  const farGeometry = new THREE.BufferGeometry();
  farGeometry.setAttribute('position', new THREE.BufferAttribute(positionsFar, 3));
  const farMaterial = new THREE.PointsMaterial({
    size: 0.16,
    map: softSprite(64, 'rgba(255,240,220,0.7)'),
    color: 0xFFE0B8,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  const farSnow = new THREE.Points(farGeometry, farMaterial);
  group.add(farSnow);

  // Haze blobs stand in for volumetric shafts without a hard cone edge.
  const hazeTexture = softSprite(256, 'rgba(255,225,190,0.55)');
  const haze = new THREE.Sprite(new THREE.SpriteMaterial({
    map: hazeTexture, color: 0xFFD9A8, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  haze.scale.set(13, 13, 1);
  group.add(haze);

  const hazeLow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: hazeTexture, color: 0xFFC98A, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  hazeLow.scale.set(6, 6, 1);
  group.add(hazeLow);

  /**
   * Advance the weather to a point in time.
   * @param {number} t Time in seconds.
   * @returns {void}
   */
  function update(t) {
    for (let i = 0; i < COUNT; i += 1) {
      const fall = base[i * 3 + 1] - speed[i] * t;
      positions[i * 3] = base[i * 3] + Math.sin(t * 0.45 + phase[i]) * 0.42;
      positions[i * 3 + 1] = ((fall % 12) + 12) % 12;
      positions[i * 3 + 2] = base[i * 3 + 2] + Math.cos(t * 0.38 + phase[i] * 1.7) * 0.34;
    }
    snowGeometry.attributes.position.needsUpdate = true;
    for (let i = 0; i < COUNT_FAR; i += 1) {
      const fall = baseFar[i * 3 + 1] - speedFar[i] * t;
      positionsFar[i * 3] = baseFar[i * 3] + Math.sin(t * 0.3 + phaseFar[i]) * 0.6;
      positionsFar[i * 3 + 1] = ((fall % 14) + 14) % 14;
      positionsFar[i * 3 + 2] = baseFar[i * 3 + 2] + Math.cos(t * 0.26 + phaseFar[i]) * 0.5;
    }
    farGeometry.attributes.position.needsUpdate = true;

    const storm = Math.min(1, Math.max(0, (t - 6.0) / 4.5));
    snowMaterial.opacity = 0.3 + 0.5 * storm;
    snowMaterial.size = 0.045 + 0.02 * storm;
    farMaterial.opacity = 0.08 + 0.16 * storm;

    const sweepX = Math.sin(t * 0.34) * 5.6;
    const sweepZ = 1.6 + Math.cos(t * 0.21) * 2.8;
    const envelope = Math.min(1, Math.max(0, (t - 0.8) / 1.6)) * (1 - Math.max(0, (t - 16.2) / 1.6));
    lights.sweep.position.set(sweepX, 7.2, sweepZ + 1.6);
    lights.sweep.target.position.set(sweepX * 0.8, 0.1, sweepZ * 0.8);
    lights.sweep.target.updateMatrixWorld();
    lights.sweep.intensity = 2.3 * envelope * (0.9 + 0.1 * Math.sin(t * 5.3));

    haze.position.set(sweepX * 0.9, 2.6, sweepZ * 0.9);
    haze.material.opacity = 0.16 * envelope * (0.85 + 0.15 * Math.sin(t * 1.7));
    hazeLow.position.set(sweepX * 0.85, 0.9, sweepZ * 0.85);
    hazeLow.material.opacity = 0.2 * envelope * (0.85 + 0.15 * Math.sin(t * 2.3));
  }

  return { group, update, snow, farSnow, haze };
}
