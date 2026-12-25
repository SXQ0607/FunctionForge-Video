/**
 * @file The glowing pipeline route: a tube along the road with a hot head.
 *
 * style-palette: night
 * style-format: v
 */

import * as THREE from 'three';

const VERTEX = `
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewDir;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormalView = normalize(normalMatrix * normal);
  vViewDir = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const FRAGMENT = `
uniform float uProgress;
uniform float uTime;
uniform vec3 uWarm;
uniform vec3 uHot;
uniform float uGain;
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewDir;
void main() {
  float head = uProgress;
  float behind = 1.0 - smoothstep(head - 0.012, head + 0.004, vUv.x);
  if (behind <= 0.001) discard;
  float glow = exp(-pow((vUv.x - head) / 0.035, 2.0));
  float pulse = 0.55 + 0.45 * sin(vUv.x * 46.0 - uTime * 2.6);
  float fresnel = pow(1.0 - abs(dot(normalize(vNormalView), normalize(vViewDir))), 2.2);
  vec3 color = mix(uWarm, uHot, clamp(glow * 1.4, 0.0, 1.0));
  float alpha = behind * (0.70 + 0.45 * fresnel + 0.9 * glow) * pulse * uGain;
  gl_FragColor = vec4(color * (1.35 + 1.8 * glow), clamp(alpha, 0.0, 1.0));
}`;

const HALO_FRAGMENT = `
uniform float uProgress;
uniform vec3 uWarm;
uniform float uGain;
varying vec2 vUv;
void main() {
  float behind = 1.0 - smoothstep(uProgress - 0.02, uProgress + 0.01, vUv.x);
  if (behind <= 0.001) discard;
  float fade = smoothstep(0.0, 0.05, vUv.x) * (0.35 + 0.65 * behind);
  gl_FragColor = vec4(uWarm, 0.12 * fade * uGain);
}`;

/**
 * Build a soft radial sprite texture.
 * @param {number} size Texture size in pixels.
 * @returns {THREE.Texture} Sprite texture.
 */
function radialSprite(size) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.28, 'rgba(255,225,180,0.75)');
  gradient.addColorStop(1, 'rgba(255,190,120,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Create the route tube, its halo and the moving head sprite.
 * @param {THREE.Vector3[]} points World-space centre line.
 * @returns {object} Route handles with an update method.
 */
export function createRoute(points) {
  const group = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.35);

  const uniforms = {
    uProgress: { value: 0 },
    uTime: { value: 0 },
    uWarm: { value: new THREE.Color(0xFF8A2B) },
    uHot: { value: new THREE.Color(0xFFF3D6) },
    uGain: { value: 1.1 },
  };
  const tube = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 300, 0.022, 10, false),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  group.add(tube);

  const haloUniforms = {
    uProgress: uniforms.uProgress,
    uWarm: { value: new THREE.Color(0xFF7A22) },
    uGain: uniforms.uGain,
  };
  const halo = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 300, 0.055, 10, false),
    new THREE.ShaderMaterial({
      uniforms: haloUniforms,
      vertexShader: VERTEX,
      fragmentShader: HALO_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  group.add(halo);

  const head = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radialSprite(256),
    color: 0xFFE0B0,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }));
  head.scale.setScalar(0.85);
  group.add(head);

  const headGlow = new THREE.PointLight(0xFFB35C, 0, 5.0, 2);
  group.add(headGlow);

  /**
   * Move the head along the curve and fade the whole route in.
   * @param {number} t Time in seconds.
   * @param {number} progress Reveal progress in 0..1.
   * @returns {void}
   */
  function update(t, progress) {
    uniforms.uTime.value = t;
    uniforms.uProgress.value = progress;
    const point = curve.getPointAt(Math.min(0.999, Math.max(0.001, progress)));
    head.position.copy(point);
    headGlow.position.copy(point);
    const pulse = 0.86 + 0.14 * Math.sin(t * 7.0);
    head.scale.setScalar(0.8 * pulse);
    headGlow.intensity = 3.2 * pulse;
  }

  return { group, update, curve };
}
