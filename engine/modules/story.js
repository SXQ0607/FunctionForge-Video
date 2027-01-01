/**
 * @file Generic keyframed story scene layer (story3d).
 *
 * Turns a manifest story spec into a living 3D scene without per-film pages:
 *   - imported k1cad / OBJ part meshes animated by keyframe tracks and parented
 *     to rig bones or world space;
 *   - articulated stylised humanoid puppets with joint-angle tracks;
 *   - serpentine dragons with parametric undulating / coiling spines, dorsal
 *     fins, K1 horns, whiskers, mane and jaw tracks;
 *   - silk ribbons flowing between anchors or coiling around a dragon spine;
 *   - parametric sea surface (swell, storm envelope, vortex funnel, parted-sea
 *     canyon) with crest foam vertex colours;
 *   - deterministic closed-form particle bursts, shockwave rings, crescent
 *     slashes and lightning bolts.
 *
 * Every frame is a pure function of t: no incremental state, no wall clock, no
 * unseeded randomness, and every colour comes from palette tokens.
 *
 * @module functionforge/engine/story
 */

import { colorToken } from '../../skills/code-frame-video/scripts/tokens.js';
import {
  clipLocalTime, resolveGltfClipName, defaultGltfBoneAliases, resolveBoneAlias, activeAnimSegment,
} from './gltf_util.js';

// ---------------------------------------------------------------------------
// Pure deterministic helpers (unit-tested in Node without a browser)
// ---------------------------------------------------------------------------

export function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export function smoothstep(x) {
  const k = clamp01(x);
  return k * k * (3 - 2 * k);
}

export function lerpNum(a, b, k) {
  return a + (b - a) * k;
}

/**
 * Extract numeric values from a track row written either as [t, x, y, ...] (flat)
 * or [t, [x, y, ...]] (nested vector). Always returns a fresh array.
 */
function trackRowValues(r) {
  if (Array.isArray(r[1])) return r[1].slice();
  return r.slice(1);
}

/**
 * Sample a numeric or vector keyframe track of rows [t, ...values] or [t, [x,y,z]].
 * @param {number[][]} keys Track rows sorted by time.
 * @param {number} t Time in seconds.
 * @param {string} mode 'smooth' or 'linear'.
 * @returns {number[]} Interpolated values (empty array when keys empty).
 */
export function sampleTrack(keys, t, mode = 'smooth') {
  if (!keys || !keys.length) return [];
  if (t <= keys[0][0]) return trackRowValues(keys[0]);
  const last = keys[keys.length - 1];
  if (t >= last[0]) return trackRowValues(last);
  let i = 0;
  for (let k = 0; k < keys.length - 1; k += 1) {
    if (t >= keys[k][0] && t <= keys[k + 1][0]) { i = k; break; }
  }
  const va = trackRowValues(keys[i]);
  const vb = trackRowValues(keys[i + 1]);
  const ta = keys[i][0], tb = keys[i + 1][0];
  const raw = tb === ta ? 1 : (t - ta) / (tb - ta);
  const u = mode === 'linear' ? raw : smoothstep(raw);
  const n = Math.min(va.length, vb.length);
  const out = [];
  for (let j = 0; j < n; j += 1) out.push(lerpNum(va[j], vb[j], u));
  return out;
}

/**
 * Deterministic seeded PRNG (mulberry32, decimal constants).
 * @param {number} seed Integer seed.
 * @returns {() => number} Generator in 0..1.
 */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 1831565813) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Window visibility: empty windows means always visible.
 * @param {number} t Time.
 * @param {number[][]} windows List of [start, end] intervals.
 * @returns {boolean} Visible flag.
 */
export function activeInWindows(t, windows) {
  if (!windows || !windows.length) return true;
  for (const w of windows) {
    if (t >= w[0] && t <= w[1]) return true;
  }
  return false;
}

/**
 * Closed-form ocean surface height at world (x, z) and time t.
 * Combines directional swell with a storm envelope, a vortex funnel and a
 * parted-sea canyon (walls rise away from a central trench along Z).
 * @param {number} x World X.
 * @param {number} z World Z.
 * @param {number} t Time in seconds.
 * @param {object} state Resolved ocean state for this frame.
 * @returns {number} Surface elevation in world units.
 */
export function seaHeightAt(x, z, t, state) {
  const s = state.storm;
  const cx = state.centerX || 0;
  const cz = state.centerZ || 0;
  const dx = x - cx;
  const dz = z - cz;
  let h =
    Math.sin(x * 0.36 + z * 0.28 - t * 1.5) * 0.23 * s +
    Math.sin(x * -0.25 + z * 0.44 - t * 1.8 + 1.3) * 0.18 * s +
    Math.sin(x * 0.85 - z * 0.72 + t * 2.6 + 2.1) * 0.085 * (0.4 + 0.6 * s) +
    Math.sin(x * 1.95 + z * 1.65 - t * 3.8) * 0.04 * (0.5 + 0.5 * s) +
    Math.sin(x * 0.11 + z * 0.15 - t * 0.8) * 0.28 * s;

  // Radial vortex funnel around (cx, cz): swirl depression + raised rim
  if (state.vortex > 0.001) {
    const r = Math.sqrt(dx * dx + dz * dz) + 0.001;
    const funnel = -Math.exp(-(r * r) / 13) * 3.8 * state.vortex;
    const rim = Math.exp(-Math.pow(r - 5.8, 2) / 2.6) * 1.15 * state.vortex;
    const spiral = Math.sin(Math.atan2(dz, dx) * 3 + r * 1.35 - t * 5.5) * 0.36 * state.vortex * Math.exp(-r / 14);
    h += funnel + rim + spiral;
  }

  // Parted sea: central trench along Z centred at splitX, two towering walls
  if (state.split > 0.001) {
    const d = Math.abs(x - (state.splitX || 0));
    const halfGap = state.splitHalfGap || 3.2;
    const wallCenter = halfGap + 2.2;
    const wall = Math.exp(-Math.pow(d - wallCenter, 2) / 2.8) * 3.6 * state.split;
    const trench = -Math.exp(-Math.pow(d / halfGap, 2) * 1.8) * 2.6 * state.split;
    const ripple = Math.sin(z * 0.8 - t * 4.0 + (x > (state.splitX || 0) ? 0 : Math.PI)) * 0.35 * state.split;
    h += wall + trench + ripple;
  }
  return h;
}

/**
 * Compute an undulating / coiling serpent spine in world space from pure inputs.
 * @param {object} args Head position, right/up/forward unit basis and shape params.
 * @returns {number[][]} Array of [x, y, z] spine points from head (u=0) to tail (u=1).
 */
export function serpentSpine(args) {
  const {
    head, right, up, forward, t, length, segments, radiusWave = 1,
    waveAmp = 0.9, waveFreq = 1.4, upAmp = 0.55, droop = 1.4,
    coilAmt = 0, coilCenter = [0, 0, 0], coilRadius = 4, coilTurns = 1.6,
    coilHeight = 4, coilDrop = 4, spinSpeed = 0.8, phase = 0,
  } = args;
  const pts = [];
  for (let i = 0; i <= segments; i += 1) {
    const u = i / segments;
    const s = u * length;
    const fall = Math.pow(u, 0.72);
    const lx = Math.sin(s * waveFreq - t * 3.4 + phase) * waveAmp * fall * radiusWave;
    const ly = Math.sin(s * waveFreq * 0.83 - t * 2.9 + 1.1 + phase) * upAmp * fall - droop * u * u;
    let x = head[0] + right[0] * lx + up[0] * ly + forward[0] * (-s);
    let y = head[1] + right[1] * lx + up[1] * ly + forward[1] * (-s);
    let z = head[2] + right[2] * lx + up[2] * ly + forward[2] * (-s);
    if (coilAmt > 0.001) {
      const theta = u * coilTurns * Math.PI * 2 + t * spinSpeed + phase;
      const rr = coilRadius * (1 - 0.35 * u);
      const cx = coilCenter[0] + Math.cos(theta) * rr;
      const cy = coilCenter[1] + coilHeight - u * coilDrop + Math.sin(theta * 2) * 0.25;
      const cz = coilCenter[2] + Math.sin(theta) * rr;
      const k = clamp01(coilAmt);
      x = lerpNum(x, cx, k);
      y = lerpNum(y, cy, k);
      z = lerpNum(z, cz, k);
    }
    pts.push([x, y, z]);
  }
  return pts;
}

// ---------------------------------------------------------------------------
// Runtime layer factory (uses context.THREE so Node tests never import three)
// ---------------------------------------------------------------------------

export function createStoryLayer(params, context) {
  const T = context.THREE;
  const { scene, camera, renderer, manifest, ctx, width, height } = context;
  const palette = manifest.palette || 'night';
  const dur = manifest.duration || 48;

  function tok(role, group = 'scene') {
    try { return colorToken(palette, group, role); } catch (_) { /* next */ }
    try { return colorToken(palette, 'scene', role); } catch (_) { /* next */ }
    try { return colorToken(palette, 'ui', role); } catch (_) { /* next */ }
    return colorToken(palette, 'ui', 'ink');
  }

  function rgbaOf(css, a) {
    const n = parseInt(css.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function mixColor(aCss, bCss, k) {
    const c = new T.Color(aCss).lerp(new T.Color(bCss), clamp01(k));
    return c;
  }

  const root = new T.Group();
  scene.add(root);
  const disposables = [];
  function trackGeo(g) { disposables.push(g); return g; }
  function trackMat(m) { disposables.push(m); return m; }

  function stdMat(role, opts = {}) {
    const col = tok(role);
    const emissiveRole = opts.emissiveRole;
    const m = new T.MeshStandardMaterial({
      color: col,
      roughness: opts.roughness === undefined ? 0.55 : opts.roughness,
      metalness: opts.metalness === undefined ? 0.1 : opts.metalness,
      emissive: emissiveRole ? tok(emissiveRole) : tok('floor'),
      emissiveIntensity: emissiveRole ? (opts.emissiveIntensity === undefined ? 0.5 : opts.emissiveIntensity) : 0,
      side: opts.doubleSide ? T.DoubleSide : T.FrontSide,
      transparent: opts.transparent === true || opts.opacity !== undefined,
      opacity: opts.opacity === undefined ? 1 : opts.opacity,
    });
    if (renderer && opts.envMap !== false) {
      m.envMapIntensity = opts.envMapIntensity === undefined ? 0.85 : opts.envMapIntensity;
    }
    return trackMat(m);
  }

  // Environment map (PMREM studio softboxes for realism, or default sky).
  if (renderer && (!scene.environment || params.studioEnv)) {
    if (params.studioEnv) {
      const envScene = new T.Scene();
      const roomGeo = new T.SphereGeometry(14, 24, 16);
      const roomMat = new T.MeshBasicMaterial({ color: new T.Color().setRGB(0.12, 0.11, 0.10), side: T.BackSide });
      envScene.add(new T.Mesh(roomGeo, roomMat));
      const boxes = [
        { pos: [0, 10, 1], size: [11, 8], c: [5.2, 5.0, 4.7] },
        { pos: [-8, 3.5, 5], size: [3.2, 10], c: [6.0, 5.7, 5.1] },
        { pos: [8, 4.5, -5], size: [2.8, 10], c: [5.0, 4.8, 4.5] },
        { pos: [7.5, 3.0, 6], size: [4.5, 6], c: [1.7, 1.62, 1.5] },
        { pos: [-2, 2.0, -9], size: [9, 5], c: [3.2, 3.05, 2.8] },
      ];
      const disposables = [roomGeo, roomMat];
      for (const b of boxes) {
        const bg = new T.PlaneGeometry(b.size[0], b.size[1]);
        const bm = new T.MeshBasicMaterial({ color: new T.Color().setRGB(b.c[0], b.c[1], b.c[2]), side: T.DoubleSide });
        const pm = new T.Mesh(bg, bm);
        pm.position.set(b.pos[0], b.pos[1], b.pos[2]);
        pm.lookAt(0, 1, 0);
        envScene.add(pm);
        disposables.push(bg, bm);
      }
      const pmrem = new T.PMREMGenerator(renderer);
      const rt = pmrem.fromScene(envScene, 0.035);
      scene.environment = rt.texture;
      pmrem.dispose();
      for (const d of disposables) d.dispose();
    } else {
    const envScene = new T.Scene();
    const sphereGeo = new T.SphereGeometry(10, 24, 14);
    const posAttr = sphereGeo.getAttribute('position');
    const cols = new Float32Array(posAttr.count * 3);
    const topC = new T.Color(tok('riverGlow'));
    const midC = new T.Color(tok('fillLight')).multiplyScalar(0.7);
    const botC = new T.Color(tok('floor'));
    const tmpC = new T.Color();
    for (let i = 0; i < posAttr.count; i += 1) {
      const y = posAttr.getY(i) / 10;
      if (y >= 0) tmpC.copy(midC).lerp(topC, clamp01(1 - y));
      else tmpC.copy(botC).lerp(midC, clamp01(1 + y));
      cols[i * 3] = tmpC.r; cols[i * 3 + 1] = tmpC.g; cols[i * 3 + 2] = tmpC.b;
    }
    sphereGeo.setAttribute('color', new T.BufferAttribute(cols, 3));
    const skyM = new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide });
    envScene.add(new T.Mesh(sphereGeo, skyM));
    const panelM = new T.MeshBasicMaterial({ color: new T.Color(tok('keyLight')).multiplyScalar(2.4), side: T.DoubleSide });
    const panel = new T.Mesh(new T.PlaneGeometry(6, 3.5), panelM);
    panel.position.set(-4, 6, 5);
    panel.lookAt(0, 0, 0);
    envScene.add(panel);
    const pmrem = new T.PMREMGenerator(renderer);
    const rt = pmrem.fromScene(envScene, 0.05);
    scene.environment = rt.texture;
    pmrem.dispose();
    sphereGeo.dispose();
    skyM.dispose();
    panel.geometry.dispose();
    panelM.dispose();
    }
  }

  scene.background = new T.Color(tok('void', 'ui'));
  if (scene.fog) {
    scene.fog.color.set(tok('fog', 'ui'));
    if (params.fogDensity !== undefined) scene.fog.density = params.fogDensity;
  }
  if (params.museumBackdrop) {
    scene.background = new T.Color().setRGB(
      params.museumBgRGB ? params.museumBgRGB[0] : 0.105,
      params.museumBgRGB ? params.museumBgRGB[1] : 0.098,
      params.museumBgRGB ? params.museumBgRGB[2] : 0.090,
    );
    if (scene.fog) scene.fog.density = 0;
  }

  // Sky dome with animated horizon/zenith colours (storm -> ember -> golden dawn)
  const skyGeo = trackGeo(new T.SphereGeometry(85, 32, 20));
  const skyMat = trackMat(new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new T.Color(tok('void', 'ui')) },
      uHorizon: { value: new T.Color(tok('riverGlow')) },
      uGlow: { value: 0.2 },
    },
    vertexShader: [
      'varying vec3 vPos;',
      'void main() {',
      '  vPos = position;',
      '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform vec3 uTop;',
      'uniform vec3 uHorizon;',
      'uniform float uGlow;',
      'varying vec3 vPos;',
      'void main() {',
      '  float h = clamp(normalize(vPos).y, 0.0, 1.0);',
      '  vec3 col = mix(uHorizon, uTop, pow(h, 0.55));',
      '  float band = exp(-pow((h - 0.06) / 0.12, 2.0));',
      '  col += uHorizon * band * uGlow;',
      '  gl_FragColor = vec4(col, 1.0);',
      '}',
    ].join('\n'),
  }));
  const skyDome = new T.Mesh(skyGeo, skyMat);
  skyDome.renderOrder = -10;
  root.add(skyDome);

  // Sun disc with soft additive halo so it reads as glowing sun, not a grey disc
  const sunMat = trackMat(new T.MeshBasicMaterial({
    color: new T.Color(tok('snowWarm')), fog: false, transparent: true, opacity: 0.85, depthWrite: false,
  }));
  const sunDisc = new T.Mesh(trackGeo(new T.SphereGeometry(2.4, 24, 16)), sunMat);
  root.add(sunDisc);
  const haloCanvas = document.createElement('canvas');
  haloCanvas.width = 128; haloCanvas.height = 128;
  const hctx = haloCanvas.getContext('2d');
  const hg = hctx.createRadialGradient(64, 64, 6, 64, 64, 64);
  hg.addColorStop(0, 'rgba(255,235,190,0.85)');
  hg.addColorStop(0.35, 'rgba(255,195,120,0.32)');
  hg.addColorStop(1, 'rgba(255,170,90,0)');
  hctx.fillStyle = hg; hctx.fillRect(0, 0, 128, 128);
  const haloTex = new T.CanvasTexture(haloCanvas);
  const sunHaloMat = trackMat(new T.SpriteMaterial({
    map: haloTex, color: tok('sweepLight'), transparent: true, opacity: 0.7,
    blending: T.AdditiveBlending, depthWrite: false, fog: false,
  }));
  const sunHalo = new T.Sprite(sunHaloMat);
  sunHalo.scale.set(22, 22, 1);
  sunDisc.renderOrder = 1;
  sunHalo.renderOrder = 2;
  root.add(sunHalo);

  // Light rig
  const hemi = new T.HemisphereLight(tok('hemiSky'), tok('hemiGround'), 0.7);
  scene.add(hemi);
  const key = new T.DirectionalLight(tok('keyLight'), 2.2);
  key.position.set(-8, 14, 10);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  const shExt = params.shadowExtent !== undefined ? Number(params.shadowExtent) : 20;
  key.shadow.camera.left = -shExt;
  key.shadow.camera.right = shExt;
  key.shadow.camera.top = shExt;
  key.shadow.camera.bottom = -shExt;
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 70;
  key.shadow.bias = params.shadowExtent !== undefined ? -0.0003 : -0.0005;
  key.shadow.normalBias = params.shadowExtent !== undefined ? 0.008 : 0.03;
  scene.add(key);
  const fill = new T.DirectionalLight(tok('fillLight'), 0.55);
  fill.position.set(10, 6, 8);
  scene.add(fill);
  const rim = new T.DirectionalLight(tok('rimLight'), 1.6);
  rim.position.set(3, 7, -12);
  scene.add(rim);
  const fireLight = new T.PointLight(tok('accent', 'ui'), 0, 18, 1.4);
  scene.add(fireLight);
  const flashLight = new T.PointLight(tok('snow'), 0, 45, 1.1);
  flashLight.position.set(0, 12, -6);
  scene.add(flashLight);

  // -------------------------------------------------------------------------
  // K1 / imported geometry library: canonicalise each part around its own centre
  // K1 (mm, Z-up) -> Three local metres (100mm = 1 unit), Y-up: (x, z, y) with
  // reversed triangle winding so outward normals stay correct.
  // -------------------------------------------------------------------------
  const partLib = {};
  const rawParts = (context.assets.geometry && context.assets.geometry.parts) || {};
  for (const [name, part] of Object.entries(rawParts)) {
    const src = part.positions;
    const nrm = part.normals || [];
    const cnt = src.length / 3;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < cnt; i += 1) {
      const x = src[i * 3], y = src[i * 3 + 1], z = src[i * 3 + 2];
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
    const positions = new Float32Array(cnt * 3);
    const normals = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i += 1) {
      positions[i * 3] = (src[i * 3] - cx) * 0.01;
      positions[i * 3 + 1] = (src[i * 3 + 2] - cz) * 0.01;
      positions[i * 3 + 2] = (src[i * 3 + 1] - cy) * 0.01;
      const nx = nrm[i * 3] || 0, ny = nrm[i * 3 + 1] || 0, nz = nrm[i * 3 + 2] || 1;
      normals[i * 3] = nx; normals[i * 3 + 1] = nz; normals[i * 3 + 2] = ny;
    }
    const srcIdx = part.indices;
    const idx = new Uint32Array(srcIdx.length);
    for (let i = 0; i < srcIdx.length; i += 3) {
      idx[i] = srcIdx[i]; idx[i + 1] = srcIdx[i + 2]; idx[i + 2] = srcIdx[i + 1];
    }
    const geo = trackGeo(new T.BufferGeometry());
    geo.setAttribute('position', new T.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new T.BufferAttribute(normals, 3));
    geo.setIndex(new T.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    partLib[name] = { geometry: geo, span: [(maxX - minX) * 0.01, (maxZ - minZ) * 0.01, (maxY - minY) * 0.01] };
  }

  // -------------------------------------------------------------------------
  // Ocean surface with vertex-colour foam crests
  // -------------------------------------------------------------------------
  const oceanSpec = params.ocean || {};
  const seaSize = oceanSpec.size || 110;
  const seaSeg = oceanSpec.segments || 108;
  const seaGeo = trackGeo(new T.PlaneGeometry(seaSize, seaSize, seaSeg, seaSeg));
  seaGeo.rotateX(-Math.PI / 2);
  const seaPos = seaGeo.getAttribute('position');
  const baseXZ = new Float32Array(seaPos.count * 2);
  for (let i = 0; i < seaPos.count; i += 1) {
    baseXZ[i * 2] = seaPos.getX(i);
    baseXZ[i * 2 + 1] = seaPos.getZ(i);
  }
  const seaCols = new Float32Array(seaPos.count * 3);
  seaGeo.setAttribute('color', new T.BufferAttribute(seaCols, 3));
  const seaMat = trackMat(new T.MeshStandardMaterial({
    vertexColors: true, roughness: 0.62, metalness: 0.04, envMapIntensity: 0.05,
  }));
  const seaMesh = new T.Mesh(seaGeo, seaMat);
  seaMesh.position.set(oceanSpec.centerX || 0, oceanSpec.y || 0, oceanSpec.centerZ || 0);
  seaMesh.receiveShadow = true;
  if (oceanSpec.enabled === false) seaMesh.visible = false;
  root.add(seaMesh);
  const deepCol = new T.Color(tok(oceanSpec.deepRole || 'riverGlow'));
  const midCol = new T.Color(tok(oceanSpec.midRole || 'river')).lerp(deepCol, 0.55);
  const foamCol = new T.Color(tok(oceanSpec.foamRole || 'snowWarm')).lerp(new T.Color(tok('snow')), 0.35);
  const vortexDeepCol = new T.Color(tok(oceanSpec.vortexRole || 'riverGlow'));

  function oceanStateAt(t) {
    return {
      storm: sampleTrack(oceanSpec.stormKeys, t)[0] !== undefined
        ? sampleTrack(oceanSpec.stormKeys, t)[0] : (oceanSpec.storm === undefined ? 1 : oceanSpec.storm),
      vortex: sampleTrack(oceanSpec.vortexKeys, t)[0] || 0,
      split: sampleTrack(oceanSpec.splitKeys, t)[0] || 0,
      splitX: oceanSpec.splitX || 0,
      splitHalfGap: oceanSpec.splitHalfGap || 3.0,
      centerX: sampleTrack(oceanSpec.vortexCenterKeys, t, 'linear')[0] ?? (oceanSpec.vortexCenter ? oceanSpec.vortexCenter[0] : 0),
      centerZ: sampleTrack(oceanSpec.vortexCenterKeys, t, 'linear')[2] ?? (oceanSpec.vortexCenter ? oceanSpec.vortexCenter[2] : 0),
    };
  }

  function updateOcean(t, state) {
    if (oceanSpec.enabled !== false) {
      const os = oceanStateAt(t);
      const arr = seaPos.array;
      const c = new T.Color();
      for (let i = 0; i < seaPos.count; i += 1) {
        const x = baseXZ[i * 2] + seaMesh.position.x;
        const z = baseXZ[i * 2 + 1] + seaMesh.position.z;
        const h = seaHeightAt(x, z, t, os);
        arr[i * 3 + 1] = h;
        const spanH = 1.4 + 2.4 * os.split + 2.0 * os.vortex;
        const crest = clamp01((h - 0.48) / 0.95);
        // Crisp small whitecap flecks on topmost crests only (deep jade sea elsewhere)
        const lace = 0.5 + 0.5 * Math.sin(x * 7.3 + z * 5.9 + t * 4.2) * Math.cos(z * 6.7 - x * 5.1 - t * 3.1);
        const foamBand = smoothstep((crest - 0.35) * 3.2) * smoothstep((lace - 0.56) * 3.6) * clamp01(0.25 + 0.75 * os.storm);
        c.copy(deepCol).lerp(midCol, clamp01((h + 0.8) / 2.4)).lerp(foamCol, foamBand * 0.85);
        if (os.vortex > 0.01) {
          const dx = x - os.centerX, dz = z - os.centerZ;
          const r = Math.sqrt(dx * dx + dz * dz);
          if (r < 15) {
            const theta = Math.atan2(dz, dx);
            const armPhase = Math.sin(theta * 3 + r * 1.35 - t * 5.5);
            const arm = smoothstep((armPhase - 0.35) * 2.2) * Math.exp(-r / 10.5) * os.vortex;
            c.lerp(foamCol, arm * 0.85);
            if (r < 3.6) c.lerp(vortexDeepCol, (1 - r / 3.6) * 0.85 * os.vortex);
          }
        }
        seaCols[i * 3] = c.r; seaCols[i * 3 + 1] = c.g; seaCols[i * 3 + 2] = c.b;
      }
      seaPos.needsUpdate = true;
      seaGeo.attributes.color.needsUpdate = true;
      seaGeo.computeVertexNormals();
    }
    // Storm intensity on fill light
    fill.intensity = (params.lightLevel ? sampleTrack(params.lightLevel, t)[0] : 0.55);
    key.intensity = params.keyLevel ? sampleTrack(params.keyLevel, t)[0] : 2.2;
    hemi.intensity = params.hemiLevel ? sampleTrack(params.hemiLevel, t)[0] : 0.65;
    if (params.keyPos) {
      const kp = sampleTrack(params.keyPos, t, 'linear');
      key.position.set(kp[0], kp[1], kp[2]);
      key.target.position.set(0, 0.12, 0);
      key.target.updateMatrixWorld();
    }
    if (params.rimLevel) rim.intensity = sampleTrack(params.rimLevel, t)[0];
    if (params.rimPos) {
      const rp = sampleTrack(params.rimPos, t, 'linear');
      rim.position.set(rp[0], rp[1], rp[2]);
    }
    // Sky dome warm horizon band
    const skyHorizonMix = params.skyWarm ? sampleTrack(params.skyWarm, t)[0] : 0.15;
    skyMat.uniforms.uTop.value.copy(new T.Color(tok('void', 'ui'))).lerp(new T.Color(tok('riverGlow')), 0.22);
    skyMat.uniforms.uHorizon.value.copy(mixColor(tok('river'), tok('rimLight'), clamp01(skyHorizonMix * 0.85)))
      .lerp(new T.Color(tok('sweepLight')), clamp01(skyHorizonMix) * 0.3);
    skyMat.uniforms.uGlow.value = 0.15 + skyHorizonMix * 0.35;
    const sunPos = params.sunPos ? sampleTrack(params.sunPos, t, 'linear') : [-18, 12, -42];
    sunDisc.position.set(sunPos[0], sunPos[1], sunPos[2]);
    sunMat.opacity = params.sunAlpha ? sampleTrack(params.sunAlpha, t)[0] : 0.35;
    sunHalo.position.copy(sunDisc.position);
    sunHaloMat.opacity = sunMat.opacity * 0.85;
    sunDisc.visible = sunMat.opacity > 0.03;
    sunHalo.visible = sunMat.opacity > 0.03;
    if (params.museumBackdrop) {
      skyDome.visible = false;
      sunDisc.visible = false;
      sunHalo.visible = false;
      if (scene.fog) {
        scene.fog.color.copy(scene.background);
        scene.fog.density = params.museumFogDensity !== undefined ? params.museumFogDensity : 0.075;
      }
    }
    void state;
  }

  // -------------------------------------------------------------------------
  // Rocks and distant mountains (seeded displaced icosahedra)
  // -------------------------------------------------------------------------
  const rockGeos = [];
  for (let v = 0; v < 4; v += 1) {
    const g = trackGeo(new T.IcosahedronGeometry(1, 1));
    const p = g.getAttribute('position');
    const rng = makeRng(991 + v * 37);
    const jit = [];
    for (let i = 0; i < p.count; i += 1) jit.push(0.78 + rng() * 0.44);
    for (let i = 0; i < p.count; i += 1) {
      const s = jit[i];
      p.setXYZ(i, p.getX(i) * s, p.getY(i) * s * 0.85, p.getZ(i) * s);
    }
    g.computeVertexNormals();
    rockGeos.push(g);
  }
  const rockMeshes = (params.rocks || []).map((r, idx) => {
    const m = new T.Mesh(rockGeos[idx % rockGeos.length], stdMat(r.role || 'bed', { roughness: 0.92, metalness: 0.02 }));
    m.castShadow = true; m.receiveShadow = true;
    root.add(m);
    return { spec: r, mesh: m };
  });

  // -------------------------------------------------------------------------
  // Articulated stylised humanoid figures
  // -------------------------------------------------------------------------
  const bones = {}; // name -> Object3D
  function capsuleLimb(r, len, mat, radial = 12) {
    const g = trackGeo(new T.CapsuleGeometry(r, len, 4, radial));
    g.translate(0, -(len / 2 + r), 0);
    const m = new T.Mesh(g, mat);
    m.castShadow = true;
    return m;
  }

  function makeFigure(spec) {
    const isYaksha = spec.kind === 'yaksha';
    const skinMat = stdMat(spec.skinRole || (isYaksha ? 'river' : 'village'), { roughness: 0.52, metalness: isYaksha ? 0.2 : 0.05 });
    const clothMat = stdMat(spec.clothRole || (isYaksha ? 'frame' : 'roofs'), { roughness: 0.5, metalness: 0.12 });
    const armorMat = stdMat(spec.armorRole || (isYaksha ? 'terraceRidge' : 'contour'), { roughness: 0.34, metalness: isYaksha ? 0.35 : 0.62 });
    const darkMat = stdMat(isYaksha ? 'void' : 'frame', { roughness: 0.68, metalness: 0.05 });
    const trimMat = stdMat(spec.trimRole || 'contour', { roughness: 0.28, metalness: 0.78 });
    clothMat.color.multiplyScalar(0.82);

    const fRoot = new T.Group();
    root.add(fRoot);
    const body = new T.Group(); // pelvis pivot
    fRoot.add(body);

    // Pelvis + belt
    const pelvis = new T.Mesh(trackGeo(new T.CylinderGeometry(0.17, 0.18, 0.2, 14)), clothMat);
    pelvis.position.y = 0.02; pelvis.castShadow = true;
    body.add(pelvis);
    const belt = new T.Mesh(trackGeo(new T.TorusGeometry(0.175, 0.022, 8, 28)), trimMat);
    belt.rotation.x = Math.PI / 2; belt.position.y = 0.12;
    body.add(belt);

    // Torso joint pivots at chest base
    const torso = new T.Group();
    torso.position.y = 0.12;
    body.add(torso);
    const chest = new T.Mesh(trackGeo(new T.CylinderGeometry(0.205, 0.15, 0.48, 16)), clothMat);
    chest.position.y = 0.24; chest.castShadow = true;
    torso.add(chest);
    // Breastplate front & gold medallion
    const plate = new T.Mesh(trackGeo(new T.CylinderGeometry(0.214, 0.16, 0.32, 16, 1, false, -Math.PI * 0.42, Math.PI * 0.84)), armorMat);
    plate.position.set(0, 0.28, 0.01); plate.castShadow = true;
    torso.add(plate);
    const med = new T.Mesh(trackGeo(new T.TorusGeometry(0.055, 0.016, 8, 20)), trimMat);
    med.position.set(0, 0.3, 0.192);
    torso.add(med);
    const collarRing = new T.Mesh(trackGeo(new T.TorusGeometry(0.118, 0.024, 8, 20)), isYaksha ? trimMat : clothMat);
    collarRing.rotation.x = Math.PI / 2; collarRing.position.set(0, 0.52, 0);
    torso.add(collarRing);
    // Skirt / tassets around waist
    const skirtCount = isYaksha ? 6 : 10;
    for (let i = 0; i < skirtCount; i += 1) {
      const a = (i / skirtCount) * Math.PI * 2;
      const sg = trackGeo(new T.ConeGeometry(0.095, 0.34, 4));
      const sg2 = trackGeo(new T.ConeGeometry(0.1, 0.4, 4));
      void sg;
      const sm = new T.Mesh(sg2, i % 2 === 0 ? clothMat : armorMat);
      sm.position.set(Math.sin(a) * 0.19, -0.13, Math.cos(a) * 0.19);
      sm.rotation.set(Math.cos(a) * 0.2, a, -Math.sin(a) * 0.2);
      sm.scale.set(1, 1, 0.42);
      sm.castShadow = true;
      torso.add(sm);
    }

    // Neck & head
    const head = new T.Group();
    head.position.y = 0.54;
    torso.add(head);
    const neck = new T.Mesh(trackGeo(new T.CylinderGeometry(0.06, 0.07, 0.12, 10)), skinMat);
    neck.position.y = 0.02;
    head.add(neck);
    const skull = new T.Mesh(trackGeo(new T.SphereGeometry(isYaksha ? 0.165 : 0.14, 20, 16)), skinMat);
    skull.scale.set(0.95, 1.12, 0.98); skull.position.y = 0.15; skull.castShadow = true;
    head.add(skull);
    // Eyes (two dark beads + brows so face reads at close-up)
    const eyeMat = isYaksha
      ? stdMat('accent', { emissiveRole: 'accent', emissiveIntensity: 1.8, roughness: 0.3 })
      : darkMat;
    for (const sx of [-1, 1]) {
      const eye = new T.Mesh(trackGeo(new T.SphereGeometry(isYaksha ? 0.022 : 0.016, 10, 8)), eyeMat);
      eye.position.set(sx * 0.05, 0.16, 0.128);
      head.add(eye);
    }
    // Hair / helmet cap
    const hair = new T.Mesh(trackGeo(new T.SphereGeometry(0.145, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.56)), darkMat);
    hair.position.set(0, 0.165, -0.012); hair.rotation.x = -0.25;
    head.add(hair);
    // Eyebrows (fiercer on yaksha)
    for (const sx of [-1, 1]) {
      const br = new T.Mesh(trackGeo(new T.BoxGeometry(0.048, 0.012, 0.014)), darkMat);
      br.position.set(sx * 0.05, 0.193, 0.13);
      br.rotation.z = sx * (isYaksha ? -0.36 : -0.1);
      head.add(br);
    }
    if (!isYaksha) {
      // Gold fillet headband (金箍) + twin hair buns with crimson ties
      const fillet = new T.Mesh(trackGeo(new T.TorusGeometry(0.142, 0.015, 8, 26)), trimMat);
      fillet.rotation.x = Math.PI / 2 + 0.16;
      fillet.position.set(0, 0.205, 0.006);
      head.add(fillet);
      for (const sx of [-1, 1]) {
        const bun = new T.Mesh(trackGeo(new T.SphereGeometry(0.08, 14, 12)), darkMat);
        bun.position.set(sx * 0.135, 0.295, -0.01); bun.castShadow = true;
        head.add(bun);
        const tie = new T.Mesh(trackGeo(new T.TorusGeometry(0.062, 0.016, 8, 20)), clothMat);
        tie.rotation.x = Math.PI / 2 - 0.4;
        tie.position.set(sx * 0.118, 0.25, -0.005);
        head.add(tie);
      }
    } else {
      // Yaksha horns & fangs
      for (const sx of [-1, 1]) {
        const hg = trackGeo(new T.ConeGeometry(0.042, 0.28, 10));
        hg.translate(0, 0.14, 0);
        const hm = new T.Mesh(hg, trimMat);
        hm.position.set(sx * 0.105, 0.26, 0.0);
        hm.rotation.z = -sx * 0.42;
        hm.rotation.x = -0.18;
        head.add(hm);
        const fg = trackGeo(new T.ConeGeometry(0.015, 0.06, 6));
        fg.rotateZ(Math.PI);
        const fm = new T.Mesh(fg, stdMat('snowWarm', { roughness: 0.4 }));
        fm.position.set(sx * 0.045, 0.065, 0.136);
        head.add(fm);
      }
    }

    // Arms and legs
    const joints = { torso, head };
    const mounts = {};
    // Character faces +Z: its left is +X (cross(up,Y, fwd,Z)=+X)
    for (const side of ['L', 'R']) {
      const sx = side === 'L' ? 1 : -1;
      const sh = new T.Group();
      sh.position.set(sx * 0.255, 0.47, 0);
      torso.add(sh);
      // Shoulder guard
      const pad = new T.Mesh(trackGeo(new T.SphereGeometry(0.105, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6)), armorMat);
      pad.position.y = 0.02;
      sh.add(pad);
      sh.add(capsuleLimb(0.05, 0.23, clothMat));
      const el = new T.Group();
      el.position.y = -0.32;
      sh.add(el);
      el.add(capsuleLimb(0.043, 0.2, skinMat));
      // Wrist cuff (gold bracer)
      const cuff = new T.Mesh(trackGeo(new T.CylinderGeometry(0.056, 0.05, 0.08, 12)), trimMat);
      cuff.position.y = -0.24;
      el.add(cuff);
      const hand = new T.Group();
      hand.position.y = -0.3;
      el.add(hand);
      const fist = new T.Mesh(trackGeo(new T.SphereGeometry(0.052, 12, 10)), skinMat);
      hand.add(fist);
      const mount = new T.Group();
      mount.position.set(0, -0.03, 0.02);
      hand.add(mount);

      const hip = new T.Group();
      hip.position.set(sx * 0.115, -0.04, 0);
      body.add(hip);
      hip.add(capsuleLimb(0.075, 0.26, isYaksha ? darkMat : clothMat));
      const knee = new T.Group();
      knee.position.y = -0.37;
      hip.add(knee);
      knee.add(capsuleLimb(0.062, 0.25, darkMat));
      const foot = new T.Group();
      foot.position.y = -0.35;
      knee.add(foot);
      const boot = new T.Mesh(trackGeo(new T.BoxGeometry(0.11, 0.09, 0.22)), darkMat);
      boot.position.set(0, -0.03, 0.05); boot.castShadow = true;
      foot.add(boot);
      const wheelMount = new T.Group();
      wheelMount.position.set(0, -0.1, 0.04);
      foot.add(wheelMount);

      joints['sh' + side] = sh; joints['el' + side] = el;
      joints['hip' + side] = hip; joints['knee' + side] = knee;
      mounts['hand' + side] = mount; mounts['foot' + side] = wheelMount;
      mounts['wrist' + side] = el;
    }
    mounts.neck = head; mounts.back = torso;
    mounts.headTop = new T.Group();
    mounts.headTop.position.y = 0.34;
    head.add(mounts.headTop);

    // Register bone paths for manifest references
    const fid = spec.id;
    bones[fid] = fRoot;
    bones[fid + '.root'] = fRoot;
    for (const [k, obj] of Object.entries(joints)) bones[fid + '.' + k] = obj;
    // Friendly aliases used in manifests
    if (joints.shL) bones[fid + '.armL.sh'] = joints.shL;
    if (joints.elL) bones[fid + '.armL.el'] = joints.elL;
    if (joints.shR) bones[fid + '.armR.sh'] = joints.shR;
    if (joints.elR) bones[fid + '.armR.el'] = joints.elR;
    if (joints.hipL) bones[fid + '.legL.hip'] = joints.hipL;
    if (joints.kneeL) bones[fid + '.legL.knee'] = joints.kneeL;
    if (joints.hipR) bones[fid + '.legR.hip'] = joints.hipR;
    if (joints.kneeR) bones[fid + '.legR.knee'] = joints.kneeR;
    for (const [k, obj] of Object.entries(mounts)) bones[fid + '.' + k] = obj;

    const deg = Math.PI / 180;
    return {
      spec, group: fRoot, joints,
      update(t) {
        const vis = activeInWindows(t, spec.windows);
        fRoot.visible = vis;
        if (!vis) return;
        const pos = spec.posKeys ? sampleTrack(spec.posKeys, t) : (spec.pos || [0, 0, 0]);
        const rot = spec.rotKeys ? sampleTrack(spec.rotKeys, t) : (spec.rot || [0, 0, 0]);
        const bob = spec.hoverAmp ? Math.sin(t * (spec.hoverFreq || 2.4)) * spec.hoverAmp : 0;
        fRoot.position.set(pos[0], pos[1] + bob, pos[2]);
        fRoot.rotation.set(rot[0] * deg, rot[1] * deg, rot[2] * deg);
        const sc = spec.scale === undefined ? 1 : spec.scale;
        fRoot.scale.setScalar(sc);
        for (const [jname, keys] of Object.entries(spec.joints || {})) {
          const j = joints[jname];
          if (!j) continue;
          const a = sampleTrack(keys, t);
          if (a.length >= 3) j.rotation.set(a[0] * deg, a[1] * deg, a[2] * deg);
        }
        fRoot.updateMatrixWorld(true);
      },
    };
  }

  function darkMatForEyes() { return stdMat('void', { roughness: 0.3 }); }

  const figures = (params.figures || []).map(makeFigure);

  // -------------------------------------------------------------------------
  // External GLB / glTF actors (Tripo exports or CC0/CC-BY models cleaned by
  // Blender): real bone animation clips, morph-target facial expressions, and
  // K1 prop attachment points mounted onto named bones.
  // All sampling is closed-form in t (deterministic for random access frames).
  // -------------------------------------------------------------------------
  function makeGltfActor(spec) {
    const inst = typeof context.cloneGltf === 'function' ? context.cloneGltf(spec.asset) : null;
    if (!inst || !inst.root) {
      throw new Error('gltfActors: asset "' + spec.asset + '" not preloaded (declare it in manifest.assets.gltf)');
    }
    const inner = new T.Group();
    inner.add(inst.root);
    const rootG = new T.Group();
    rootG.add(inner);
    root.add(rootG);

    inst.root.updateMatrixWorld(true);
    const bbox = new T.Box3().setFromObject(inst.root, true);
    const bsize = new T.Vector3();
    const bcenter = new T.Vector3();
    bbox.getSize(bsize);
    bbox.getCenter(bcenter);
    let rootScale = 1;
    if (typeof spec.scale === 'number') rootScale = spec.scale;
    if (spec.targetHeight) rootScale = Number(spec.targetHeight) / Math.max(bsize.y, 1e-4);
    if (Array.isArray(spec.scale)) rootG.scale.set(spec.scale[0], spec.scale[1], spec.scale[2]);
    else rootG.scale.setScalar(rootScale);
    // Ground-center: local (0,0,0) of rootG sits on ground under actor centre
    inner.position.set(-bcenter.x, -(bbox.min.y || 0), -bcenter.z);

    // Non-mesh bone/empty nodes take priority over same-named rigid child meshes
    // so track bindings and bone mounts always land on actual skeleton bones.
    const nodeMap = {};
    const nodeNames = [];
    const registerNodes = (onlyBonesFirstPass) => {
      inst.root.traverse((o) => {
        const isNonMesh = !o.isMesh;
        if ((onlyBonesFirstPass && !isNonMesh) || (!onlyBonesFirstPass && isNonMesh)) return;
        if (o.name && !(o.name in nodeMap)) {
          nodeMap[o.name] = o;
          nodeNames.push(o.name);
        }
        if (o.name) {
          const key = spec.id + '.' + o.name;
          if (!(key in bones)) bones[key] = o;
        }
      });
    };
    registerNodes(true);
    registerNodes(false);

    const morphTargetsList = [];
    const matAdjustList = [];
    const procUniforms = [];
    const seenMats = new Set();
    inst.root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = spec.castShadow !== false;
        o.receiveShadow = spec.receiveShadow !== false;
        o.frustumCulled = false;
        if (o.morphTargetDictionary && o.morphTargetInfluences) {
          morphTargetsList.push({ dict: o.morphTargetDictionary, influences: o.morphTargetInfluences });
        }
        if ((spec.matAdjust || spec.envMapIntensity !== undefined || spec.processKeys) && o.material) {
          // Clone materials per actor instance so shared GLTF materials never bleed adjustments
          o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (!m || seenMats.has(m.uuid)) continue;
            seenMats.add(m.uuid);
            matAdjustList.push(m);
          }
        }
      }
    });
    if (matAdjustList.length && spec.envMapIntensity !== undefined) {
      for (const m of matAdjustList) {
        if (m && m.envMapIntensity !== undefined && Number.isFinite(Number(spec.envMapIntensity))) m.envMapIntensity = Number(spec.envMapIntensity);
      }
    }
    if (matAdjustList.length && spec.matAdjust) {
      const adj = spec.matAdjust;
      const hsl = { h: 0, s: 0, l: 0 };
      for (const m of matAdjustList) {
        if (m.color && adj.saturation !== undefined && Number.isFinite(Number(adj.saturation))) {
          m.color.getHSL(hsl);
          m.color.setHSL(hsl.h, clamp01(hsl.s * Number(adj.saturation)), hsl.l);
        }
        if (adj.roughness !== undefined && Number.isFinite(Number(adj.roughness))) m.roughness = clamp01(Number(adj.roughness));
        if (adj.metalness !== undefined && Number.isFinite(Number(adj.metalness))) m.metalness = clamp01(Number(adj.metalness));
      }
    }

    // Native material process evolution (porcelain bisque -> cobalt brush painting -> kiln vitrification).
    // Deterministic closed-form f(t): pure shader uniform driven by processKeys [[t, progress0to1], ...].
    if (Array.isArray(spec.processKeys) && spec.processKeys.length && matAdjustList.length) {
      const ps = spec.processSpec || {};
      const rawCol = Array.isArray(ps.rawColorRGB) && ps.rawColorRGB.length >= 3 ? ps.rawColorRGB : [0.58, 0.49, 0.38];
      const rawRough = Number.isFinite(Number(ps.rawRoughness)) ? Number(ps.rawRoughness) : 0.88;
      const finRough = Number.isFinite(Number(ps.finalRoughness)) ? Number(ps.finalRoughness) : 0.17;
      for (const m of matAdjustList) {
        if (!m || !m.isMeshStandardMaterial) continue;
        if (m.userData.__ffProcU) {
          procUniforms.push(m.userData.__ffProcU);
          continue;
        }
        const u = {
          uProc: { value: 0.0 },
          uKilnGlow: { value: 0.0 },
          uRawColor: { value: new T.Color(rawCol[0], rawCol[1], rawCol[2]) },
          uRawRough: { value: rawRough },
          uFinalRough: { value: finRough },
        };
        m.userData.__ffProcU = u;
        m.customProgramCacheKey = () => 'ff-proc-v1';
        m.onBeforeCompile = (shader) => {
          shader.uniforms.uProc = u.uProc;
          shader.uniforms.uKilnGlow = u.uKilnGlow;
          shader.uniforms.uRawColor = u.uRawColor;
          shader.uniforms.uRawRough = u.uRawRough;
          shader.uniforms.uFinalRough = u.uFinalRough;
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec2 vProcUv;')
            .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\n  vProcUv = uv;\n#else\n  vProcUv = vec2(0.0);\n#endif');
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform float uProc;\nuniform float uKilnGlow;\nuniform vec3 uRawColor;\nuniform float uRawRough;\nuniform float uFinalRough;\nvarying vec2 vProcUv;')
            .replace('#include <map_fragment>', [
              '#include <map_fragment>',
              'float pLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));',
              'float inkMask = clamp((0.84 - pLum) * 4.5, 0.0, 1.0);',
              'float front = smoothstep(0.24, 0.62, uProc) * 1.25;',
              'float paintedArea = clamp((front - fract(vProcUv.x + 0.0) * 0.98) * 14.0, 0.0, 1.0);',
              'vec3 wetCobaltOnBisque = mix(uRawColor * 0.94, diffuseColor.rgb * 0.76 + vec3(0.02, 0.03, 0.07), inkMask);',
              'vec3 beforeFire = mix(uRawColor * (0.96 + 0.04 * sin(vProcUv.y * 260.0)), wetCobaltOnBisque, paintedArea);',
              'float fired = smoothstep(0.62, 0.96, uProc);',
              'diffuseColor.rgb = mix(beforeFire, diffuseColor.rgb, fired);',
            ].join('\n'))
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(uRawRough, uFinalRough, smoothstep(0.60, 0.97, uProc));')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.36, 0.10) * uKilnGlow * 0.13;');
        };
        m.needsUpdate = true;
        procUniforms.push(u);
      }
    }

    // Friendly bone mount aliases -> small child mount Groups on real bones.
    // User spec.boneMap can map an alias to an explicit bone name or custom candidate array.
    const aliases = defaultGltfBoneAliases();
    const userMap = spec.boneMap || {};
    const aliasKeys = Array.from(new Set(Object.keys(aliases).concat(Object.keys(userMap))));
    for (const alias of aliasKeys) {
      const overrideVal = userMap[alias];
      const explicitName = typeof overrideVal === 'string' ? overrideVal : null;
      const cands = Array.isArray(overrideVal) ? overrideVal : (Array.isArray(aliases[alias]) ? aliases[alias] : []);
      const foundName = resolveBoneAlias(nodeNames, cands, explicitName);
      if (!foundName || !nodeMap[foundName]) continue;
      const boneObj = nodeMap[foundName];
      const mountG = new T.Group();
      mountG.name = '';
      const mOff = (spec.mountOffsets && spec.mountOffsets[alias]) || {};
      const mp = mOff.pos || [0, 0, 0];
      const mr = mOff.rot || [0, 0, 0];
      mountG.position.set(mp[0] || 0, mp[1] || 0, mp[2] || 0);
      mountG.rotation.set((mr[0] || 0) * Math.PI / 180, (mr[1] || 0) * Math.PI / 180, (mr[2] || 0) * Math.PI / 180);
      boneObj.add(mountG);
      mountG.userData.mountedTo = foundName;
      bones[spec.id + '.mount.' + alias] = mountG;
      const simpleKey = spec.id + '.' + alias;
      if (!(simpleKey in bones)) bones[simpleKey] = mountG;
    }

    // Animation actions: all kept in active list via play() at init; per-frame pose
    // selects enabled action and sets exact local clip time then evaluates with dt=0.
    const mixer = new T.AnimationMixer(inst.root);
    const entries = [];
    const byName = {};
    for (let i = 0; i < (inst.animations || []).length; i += 1) {
      const clip = inst.animations[i];
      const action = mixer.clipAction(clip);
      action.play();
      action.enabled = false;
      action.paused = false;
      action.setEffectiveWeight(0);
      const e = { name: clip.name, lower: String(clip.name || '').toLowerCase(), clip, action, index: i };
      entries.push(e);
      if (!(clip.name in byName)) byName[clip.name] = e;
      if (!(e.lower in byName)) byName[e.lower] = e;
    }
    const animNames = entries.map((e) => e.name);
    const fallbackClip = resolveGltfClipName(animNames, spec.clip) || animNames[0] || null;
    const morphSpec = spec.morphKeys || {};

    const deg = Math.PI / 180;
    return {
      spec, root: rootG, inner, rawRoot: inst.root,
      update(t) {
        const vis = activeInWindows(t, spec.windows);
        rootG.visible = vis;
        if (!vis) return;
        const pos = spec.posKeys ? sampleTrack(spec.posKeys, t, spec.posMode || 'smooth') : (spec.pos || [0, 0, 0]);
        const rot = spec.rotKeys ? sampleTrack(spec.rotKeys, t, spec.rotMode || 'linear') : (spec.rot || [0, 0, 0]);
        const bob = spec.hoverAmp ? Math.sin(t * (spec.hoverFreq || 2.4)) * spec.hoverAmp : 0;
        rootG.position.set(pos[0] || 0, (pos[1] || 0) + bob, pos[2] || 0);
        rootG.rotation.set((rot[0] || 0) * deg, (rot[1] || 0) * deg, (rot[2] || 0) * deg);
        if (Array.isArray(spec.scaleKeys) && spec.scaleKeys.length) {
          const sv = sampleTrack(spec.scaleKeys, t, spec.scaleMode || 'smooth');
          if (sv.length >= 3) rootG.scale.set(rootScale * (sv[0] || 1), rootScale * (sv[1] || 1), rootScale * (sv[2] || 1));
        }

        if (entries.length) {
          const seg = activeAnimSegment(t, spec.animKeys, {
            clip: fallbackClip, clipStart: spec.clipStart || 0, offset: spec.offset || 0,
            playbackRate: spec.playbackRate === undefined ? 1 : spec.playbackRate,
          });
          const cname = resolveGltfClipName(animNames, seg.clip) || fallbackClip;
          const entry = cname ? (byName[cname] || byName[cname.toLowerCase()]) : null;
          for (const e of entries) {
            e.action.enabled = false;
            e.action.setEffectiveWeight(0);
            e.action._startTime = null;
          }
          if (entry) {
            const a = entry.action;
            const loopMode = spec.loop || 'repeat';
            const lt = clipLocalTime(t, seg.tStart, seg.offset, seg.rate, entry.clip.duration || 1, loopMode);
            a.loop = loopMode === 'once' ? T.LoopOnce : T.LoopRepeat;
            a.clampWhenFinished = loopMode === 'once';
            a.enabled = true;
            a.paused = false;
            a.timeScale = 1;
            a.setEffectiveWeight(1);
            mixer.time = t;
            a.time = lt;
            mixer.update(0);
          } else {
            mixer.time = t;
            mixer.update(0);
          }
        }

        if (procUniforms.length) {
          const pv = sampleTrack(spec.processKeys, t, 'linear')[0] || 0;
          const baseGlow = (pv > 0.64 && pv < 0.90) ? Math.sin(((pv - 0.64) / 0.26) * Math.PI) : 0;
          for (const u of procUniforms) {
            u.uProc.value = pv;
            u.uKilnGlow.value = baseGlow * (0.86 + 0.14 * Math.sin(t * 17.0));
          }
        }

        if (morphTargetsList.length) {
          for (const mt of morphTargetsList) {
            for (let k = 0; k < mt.influences.length; k += 1) mt.influences[k] = 0;
            for (const [mName, track] of Object.entries(morphSpec)) {
              let idx = mt.dict[mName];
              if (idx === undefined) {
                const low = String(mName).toLowerCase();
                for (const [dk, di] of Object.entries(mt.dict)) {
                  if (dk.toLowerCase() === low) { idx = di; break; }
                }
              }
              if (idx !== undefined) {
                const raw = Array.isArray(track) && Array.isArray(track[0]) ? sampleTrack(track, t)[0] : Number(track);
                mt.influences[idx] = clamp01(Number.isFinite(raw) ? raw : 0);
              }
            }
          }
        }
        rootG.updateMatrixWorld(true);
      },
    };
  }
  const gltfActors = (params.gltfActors || []).map(makeGltfActor);

  // -------------------------------------------------------------------------
  // Dragons (serpentine parametric spine + K1 horns + whiskers + mane + jaw)
  // -------------------------------------------------------------------------
  function makeDragon(spec) {
    const segs = spec.segments || 64;
    const radial = 14;
    // Scale bump texture shared by dragon bodies (procedural scalloped scales)
    if (!createStoryLayer._scaleTex) {
      const sc = document.createElement('canvas');
      sc.width = 128; sc.height = 128;
      const g2 = sc.getContext('2d');
      g2.fillStyle = 'rgb(60,60,60)'; g2.fillRect(0, 0, 128, 128);
      for (let row = -1; row < 9; row += 1) {
        for (let col = -1; col < 9; col += 1) {
          const cx = col * 16 + (row % 2 ? 8 : 0), cy = row * 16;
          const gr = g2.createRadialGradient(cx, cy + 5, 1, cx, cy, 11);
          gr.addColorStop(0, 'rgb(240,240,240)');
          gr.addColorStop(0.7, 'rgb(165,165,165)');
          gr.addColorStop(1, 'rgb(45,45,45)');
          g2.fillStyle = gr;
          g2.beginPath(); g2.arc(cx, cy, 10.5, 0, Math.PI * 2); g2.fill();
        }
      }
      const tex = new T.CanvasTexture(sc);
      tex.wrapS = T.RepeatWrapping; tex.wrapT = T.RepeatWrapping;
      createStoryLayer._scaleTex = tex;
    }
    const geo = trackGeo(new T.BufferGeometry());
    const vcount = (segs + 1) * radial;
    const posArr = new Float32Array(vcount * 3);
    const colArr = new Float32Array(vcount * 3);
    const uvArr = new Float32Array(vcount * 2);
    const indices = [];
    const backC = new T.Color(tok(spec.role || 'forest'));
    const bellyC = new T.Color(tok(spec.bellyRole || 'contour'));
    for (let i = 0; i <= segs; i += 1) {
      for (let j = 0; j < radial; j += 1) {
        const phi = (j / radial) * Math.PI * 2;
        const k = smoothstep((Math.sin(phi) + 0.35) * 0.72);
        const c = bellyC.clone().lerp(backC, k);
        const vi = i * radial + j;
        colArr[vi * 3] = c.r; colArr[vi * 3 + 1] = c.g; colArr[vi * 3 + 2] = c.b;
        uvArr[vi * 2] = (i / segs) * (spec.uvRepeatU || 26);
        uvArr[vi * 2 + 1] = (j / radial) * 2;
      }
      if (i < segs) {
        for (let j = 0; j < radial; j += 1) {
          const a = i * radial + j;
          const b = i * radial + ((j + 1) % radial);
          const c = (i + 1) * radial + j;
          const d = (i + 1) * radial + ((j + 1) % radial);
          indices.push(a, c, b, b, c, d);
        }
      }
    }
    geo.setAttribute('position', new T.BufferAttribute(posArr, 3));
    geo.setAttribute('color', new T.BufferAttribute(colArr, 3));
    geo.setAttribute('uv', new T.BufferAttribute(uvArr, 2));
    geo.setIndex(indices);
    const mat = trackMat(new T.MeshStandardMaterial({
      vertexColors: true, roughness: spec.roughness === undefined ? 0.34 : spec.roughness,
      metalness: spec.metalness === undefined ? 0.36 : spec.metalness, side: T.DoubleSide,
      bumpMap: createStoryLayer._scaleTex, bumpScale: 0.12,
    }));
    const mesh = new T.Mesh(geo, mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    root.add(mesh);

    // Dorsal spines instanced along the spine
    const spineGeo = trackGeo(new T.ConeGeometry(1, 1, 5));
    spineGeo.translate(0, 0.5, 0);
    const spineMat = stdMat(spec.finRole || 'contour', { roughness: 0.38, metalness: 0.45 });
    const spines = new T.InstancedMesh(spineGeo, spineMat, segs);
    spines.frustumCulled = false;
    root.add(spines);

    // Head group in local frame: forward = +Z, up = +Y
    const headG = new T.Group();
    root.add(headG);
    const headScale = spec.headScale || 1;
    const headInner = new T.Group();
    headInner.scale.setScalar(headScale);
    headG.add(headInner);
    const skinM = stdMat(spec.role || 'forest', { roughness: 0.32, metalness: 0.38 });
    const bellyM = stdMat(spec.bellyRole || 'contour', { roughness: 0.42, metalness: 0.4 });
    const goldM = stdMat(spec.hornRole || 'contour', { roughness: 0.26, metalness: 0.8 });
    const maneM = stdMat(spec.maneRole || 'roofs', { roughness: 0.42, metalness: 0.2, emissiveRole: spec.maneEmissive ? spec.maneRole || 'roofs' : undefined, emissiveIntensity: 0.2 });

    const skull = new T.Mesh(trackGeo(new T.SphereGeometry(0.4, 20, 16)), skinM);
    skull.scale.set(0.9, 0.78, 1.3); skull.position.set(0, 0.08, 0.06); skull.castShadow = true;
    headInner.add(skull);
    const snout = new T.Mesh(trackGeo(new T.CylinderGeometry(0.18, 0.3, 0.88, 12)), skinM);
    snout.rotation.x = Math.PI / 2 - 0.05; snout.position.set(0, 0.03, 0.62); snout.scale.set(1.18, 1, 0.85); snout.castShadow = true;
    headInner.add(snout);
    const nose = new T.Mesh(trackGeo(new T.SphereGeometry(0.19, 14, 10)), skinM);
    nose.scale.set(1.18, 0.78, 0.85); nose.position.set(0, 0.06, 1.04);
    headInner.add(nose);
    // Brow ridges + glowing eyes
    const eyeM = stdMat('sweepLight', { emissiveRole: 'sweepLight', emissiveIntensity: 2.2, roughness: 0.2 });
    for (const sx of [-1, 1]) {
      const eye = new T.Mesh(trackGeo(new T.SphereGeometry(0.072, 12, 10)), eyeM);
      eye.position.set(sx * 0.285, 0.22, 0.42);
      headInner.add(eye);
      const pupil = new T.Mesh(trackGeo(new T.SphereGeometry(0.03, 8, 6)), darkMatForEyes(T, trackMat));
      pupil.position.set(sx * 0.335, 0.22, 0.46);
      headInner.add(pupil);
      const brow = new T.Mesh(trackGeo(new T.ConeGeometry(0.1, 0.52, 6)), maneM);
      brow.position.set(sx * 0.3, 0.32, 0.36);
      brow.rotation.set(Math.PI / 2 + 0.25, 0, sx * -0.22);
      headInner.add(brow);
    }
    // Upper teeth along both jaws
    for (const sx of [-1, 1]) {
      for (let k = 0; k < 4; k += 1) {
        const tg = trackGeo(new T.ConeGeometry(0.028, 0.1, 6));
        tg.rotateZ(Math.PI);
        const tooth = new T.Mesh(tg, bellyM);
        tooth.position.set(sx * 0.16, -0.09, 0.5 + k * 0.14);
        headInner.add(tooth);
      }
    }
    // Lower jaw pivot (longer hinged jaw for profile silhouette)
    const jaw = new T.Group();
    jaw.position.set(0, -0.12, 0.2);
    headInner.add(jaw);
    const chin = new T.Mesh(trackGeo(new T.BoxGeometry(0.34, 0.1, 0.82)), skinM);
    chin.position.set(0, -0.02, 0.34);
    jaw.add(chin);
    for (const sx of [-1, 1]) {
      for (let k = 0; k < 3; k += 1) {
        const tg = trackGeo(new T.ConeGeometry(0.024, 0.085, 6));
        const tooth = new T.Mesh(tg, bellyM);
        tooth.position.set(sx * 0.13, 0.06, 0.32 + k * 0.15);
        jaw.add(tooth);
      }
    }
    // Beard tuft under chin
    const beard = new T.Mesh(trackGeo(new T.ConeGeometry(0.11, 0.42, 7)), maneM);
    beard.position.set(0, -0.22, 0.36); beard.rotation.x = Math.PI - 0.35;
    jaw.add(beard);

    // K1 horns (from models.json part 'horn') or cone fallback
    for (const sx of [-1, 1]) {
      let hornMesh;
      if (partLib.horn) {
        hornMesh = new T.Mesh(partLib.horn.geometry, goldM);
        hornMesh.scale.setScalar(0.62);
      } else {
        const hg = trackGeo(new T.ConeGeometry(0.11, 0.9, 10));
        hg.translate(0, 0.45, 0);
        hornMesh = new T.Mesh(hg, goldM);
      }
      hornMesh.castShadow = true;
      hornMesh.position.set(sx * 0.24, 0.38, -0.28);
      hornMesh.rotation.set(-1.2, sx * 0.22, -sx * 0.26);
      headInner.add(hornMesh);
    }
    // Mane ring of flame-shaped cones sweeping back around skull
    for (let i = 0; i < 16; i += 1) {
      const a = (i / 16) * Math.PI * 2;
      const mg = trackGeo(new T.ConeGeometry(0.11, 0.9, 6));
      mg.translate(0, 0.45, 0);
      const mm = new T.Mesh(mg, i % 4 === 0 ? goldM : maneM);
      mm.position.set(Math.cos(a) * 0.34, Math.sin(a) * 0.32 + 0.06, -0.3);
      const dir = new T.Vector3(Math.cos(a) * 0.65, Math.sin(a) * 0.65, -1.0).normalize();
      mm.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir);
      headInner.add(mm);
    }
    // Long whiskers (curved tubes sweeping out & back)
    const whiskers = [];
    for (const sx of [-1, 1]) {
      const curve = new T.CatmullRomCurve3([
        new T.Vector3(sx * 0.24, -0.02, 0.78),
        new T.Vector3(sx * 0.62, -0.14, 0.65),
        new T.Vector3(sx * 0.98, -0.06, 0.1),
        new T.Vector3(sx * 1.18, 0.22, -0.65),
        new T.Vector3(sx * 1.32, 0.12, -1.25),
      ]);
      const wg = trackGeo(new T.TubeGeometry(curve, 28, 0.02, 6, false));
      const wm = new T.Mesh(wg, goldM);
      headInner.add(wm);
      whiskers.push({ mesh: wm, sx });
    }

    const d = {
      spec, group: headG, lastPts: [], lastBasis: null,
      spineAt(u, t) {
        const b = basisAt(t);
        const pts = computeSpine(t, b);
        const f = clamp01(u) * segs;
        const i = Math.min(segs - 1, Math.floor(f));
        const k = f - i;
        const p0 = pts[i], p1 = pts[i + 1];
        const px = lerpNum(p0[0], p1[0], k), py = lerpNum(p0[1], p1[1], k), pz = lerpNum(p0[2], p1[2], k);
        // Tangent along body (toward tail)
        const tx = p1[0] - p0[0], ty = p1[1] - p0[1], tz = p1[2] - p0[2];
        const tl = Math.hypot(tx, ty, tz) || 1;
        const Tt = [tx / tl, ty / tl, tz / tl];
        let rx = Tt[2], ry = 0, rz = -Tt[0];
        const rl = Math.hypot(rx, ry, rz) || 1;
        rx /= rl; rz /= rl;
        // up = cross(T, right)? Ensure right-handed with forward = -T:
        // forward = -T; right computed so cross(right, up)=forward with up=[0,1,0]-ish
        let ux = Tt[1] * rz - Tt[2] * ry;
        let uy = Tt[2] * rx - Tt[0] * rz;
        let uz = Tt[0] * ry - Tt[1] * rx;
        // Simplify via vectors below in frameAt for exact basis
        void ux; void uy; void uz;
        const fVec = [-Tt[0], -Tt[1], -Tt[2]];
        const upRef = [0, 1, 0];
        let rX = upRef[1] * fVec[2] - upRef[2] * fVec[1];
        let rY = upRef[2] * fVec[0] - upRef[0] * fVec[2];
        let rZ = upRef[0] * fVec[1] - upRef[1] * fVec[0];
        const rL = Math.hypot(rX, rY, rZ) || 1;
        rX /= rL; rY /= rL; rZ /= rL;
        // upV = cross(fVec, rVec)
        const uX = fVec[1] * rZ - fVec[2] * rY;
        const uY = fVec[2] * rX - fVec[0] * rZ;
        const uZ = fVec[0] * rY - fVec[1] * rX;
        return { pos: [px, py, pz], tangent: Tt, right: [rX, rY, rZ], up: [uX, uY, uZ] };
      },
    };

    function basisAt(t) {
      const yaw = (spec.yawKeys ? sampleTrack(spec.yawKeys, t)[0] : (spec.yaw || 0)) * Math.PI / 180;
      const pitch = (spec.pitchKeys ? sampleTrack(spec.pitchKeys, t)[0] : (spec.pitch || 0)) * Math.PI / 180;
      const F = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
      // right = cross(up, F) -> at yaw=0, F=+Z => right=(1,0,0)
      let R = [F[2], 0, -F[0]];
      const rl = Math.hypot(R[0], R[1], R[2]) || 1;
      R = [R[0] / rl, 0, R[2] / rl];
      // up = cross(F, right): at F=(0,0,1), R=(1,0,0) -> U=(0,1,0)
      const U = [
        F[1] * R[2] - F[2] * R[1],
        F[2] * R[0] - F[0] * R[2],
        F[0] * R[1] - F[1] * R[0],
      ];
      return { F, R, U };
    }

    function computeSpine(t, b) {
      const head = spec.posKeys ? sampleTrack(spec.posKeys, t) : (spec.pos || [0, 4, 0]);
      return serpentSpine({
        head, right: b.R, up: b.U, forward: b.F, t,
        length: spec.length || 11, segments: segs,
        waveAmp: spec.waveAmp === undefined ? 1.1 : spec.waveAmp,
        waveFreq: spec.waveFreq === undefined ? 1.5 : spec.waveFreq,
        upAmp: spec.upAmp === undefined ? 0.7 : spec.upAmp,
        droop: spec.droop === undefined ? 1.8 : spec.droop,
        coilAmt: spec.coilKeys ? sampleTrack(spec.coilKeys, t)[0] : 0,
        coilCenter: spec.coilCenterKeys ? sampleTrack(spec.coilCenterKeys, t) : (spec.coilCenter || [0, 0, 0]),
        coilRadius: spec.coilRadius || 4.5,
        coilTurns: spec.coilTurns || 1.5,
        coilHeight: spec.coilHeight || 4,
        coilDrop: spec.coilDrop || 4,
        spinSpeed: spec.spinSpeed === undefined ? 0.6 : spec.spinSpeed,
        phase: spec.phase || 0,
      });
    }

    const dummy = new T.Object3D();
    const upAxis = new T.Vector3(0, 1, 0);
    const tmpDir = new T.Vector3();
    const mat4 = new T.Matrix4();
    const vR = new T.Vector3(), vU = new T.Vector3(), vF = new T.Vector3(), vP = new T.Vector3();

    d.update = function updateDragon(t) {
      const vis = activeInWindows(t, spec.windows);
      mesh.visible = vis; spines.visible = vis; headG.visible = vis;
      if (!vis) return;
      const b = basisAt(t);
      const pts = computeSpine(t, b);
      d.lastPts = pts;
      const arr = geo.attributes.position.array;
      const rBase = spec.radius || 0.55;
      for (let i = 0; i <= segs; i += 1) {
        const u = i / segs;
        // Body taper: neck slightly slim, strong chest, long tapering tail
        const neckF = 0.72 + 0.38 * smoothstep(u / 0.14);
        const tailF = 1 - 0.92 * smoothstep((u - 0.45) / 0.55);
        const rr = rBase * neckF * tailF;
        const pPrev = pts[Math.max(0, i - 1)];
        const pNext = pts[Math.min(segs, i + 1)];
        let tx = pNext[0] - pPrev[0], ty = pNext[1] - pPrev[1], tz = pNext[2] - pPrev[2];
        const tl = Math.hypot(tx, ty, tz) || 1;
        tx /= tl; ty /= tl; tz /= tl; // along body toward tail
        // right = cross(upRef, -t) etc: build stable frame using b.R projected
        let rx = b.R[0] - tx * (b.R[0] * tx + b.R[1] * ty + b.R[2] * tz);
        let ry = b.R[1] - ty * (b.R[0] * tx + b.R[1] * ty + b.R[2] * tz);
        let rz = b.R[2] - tz * (b.R[0] * tx + b.R[1] * ty + b.R[2] * tz);
        const rl = Math.hypot(rx, ry, rz) || 1;
        rx /= rl; ry /= rl; rz /= rl;
        // up along body = cross(towardTail, right)? forward = -t; right as above; up = cross(right, -t)? check:
        // want cross(right, up) = forward = -t  => up = cross(forward, right)? At forward=Z,right=X -> cross(F,R)=(0,1,0). Yes up=cross(-t, right).
        const fx = -tx, fy = -ty, fz = -tz;
        const ux = fy * rz - fz * ry, uy = fz * rx - fx * rz, uz = fx * ry - fy * rx;
        for (let j = 0; j < radial; j += 1) {
          // phi measured so sin(phi)=1 is top (belly at sin=-1 matched color above? sin=1 -> k=1 -> backC. good: cos on right, sin on up)
          const phi = (j / radial) * Math.PI * 2;
          const cx = Math.cos(phi) * rr * 1.04;
          const cy = Math.sin(phi) * rr * 0.9;
          const vi = (i * radial + j) * 3;
          arr[vi] = pts[i][0] + rx * cx + ux * cy;
          arr[vi + 1] = pts[i][1] + ry * cx + uy * cy;
          arr[vi + 2] = pts[i][2] + rz * cx + uz * cy;
        }
        if (i < segs) {
          // Dorsal spine on top of this ring
          dummy.position.set(pts[i][0] + ux * rr * 0.86, pts[i][1] + uy * rr * 0.86, pts[i][2] + uz * rr * 0.86);
          tmpDir.set(ux * 0.8 - tx * 0.5, uy * 0.8 - ty * 0.5, uz * 0.8 - tz * 0.5).normalize();
          dummy.quaternion.setFromUnitVectors(upAxis, tmpDir);
          const h = rr * (1.5 - 0.45 * u);
          dummy.scale.set(rr * 0.62, h, rr * 0.36);
          dummy.updateMatrix();
          spines.setMatrixAt(i, dummy.matrix);
        }
      }
      geo.attributes.position.needsUpdate = true;
      geo.computeVertexNormals();
      spines.instanceMatrix.needsUpdate = true;

      // Head placement at spine[0] with forward = -tangent
      const p0 = pts[0], p1 = pts[1];
      vF.set(p0[0] - p1[0], p0[1] - p1[1], p0[2] - p1[2]).normalize();
      vR.set(0, 1, 0).cross(vF).normalize();
      if (vR.lengthSq() < 0.01) vR.set(1, 0, 0);
      vU.copy(vF).cross(vR).normalize();
      mat4.makeBasis(vR, vU, vF);
      headG.quaternion.setFromRotationMatrix(mat4);
      headG.position.set(p0[0], p0[1], p0[2]);
      // Scale neck root of head to blend into tube
      headInner.scale.setScalar((spec.headScale || 1) * (rBase / 0.55) * 0.85);

      const jawDeg = spec.jawKeys ? sampleTrack(spec.jawKeys, t)[0] : (spec.jaw || 6);
      jaw.rotation.x = jawDeg * Math.PI / 180;
      for (const w of whiskers) {
        w.mesh.rotation.z = w.sx * Math.sin(t * 2.6 + (w.sx > 0 ? 0 : 1.1)) * 0.12;
        w.mesh.rotation.y = Math.sin(t * 1.9 + w.sx) * 0.06;
      }
      headG.updateMatrixWorld(true);
    };
    return d;
  }

  const dragons = (params.dragons || []).map(makeDragon);
  const dragonById = {};
  for (const d of dragons) dragonById[d.spec.id] = d;

  // -------------------------------------------------------------------------
  // Soft teardrop flame texture (warm core -> orange tip -> transparent)
  let flameTex = createStoryLayer._flameTex;
  if (!flameTex) {
    const fc = document.createElement('canvas');
    fc.width = 64; fc.height = 128;
    const fctx = fc.getContext('2d');
    fctx.clearRect(0, 0, 64, 128);
    const lg = fctx.createLinearGradient(0, 0, 0, 128);
    lg.addColorStop(0.0, 'rgba(255,140,40,0)');
    lg.addColorStop(0.22, 'rgba(255,120,30,0.28)');
    lg.addColorStop(0.55, 'rgba(255,190,80,0.78)');
    lg.addColorStop(0.88, 'rgba(255,235,180,0.95)');
    lg.addColorStop(1.0, 'rgba(255,250,230,1)');
    fctx.fillStyle = lg;
    fctx.fillRect(0, 0, 64, 128);
    flameTex = new T.CanvasTexture(fc);
    createStoryLayer._flameTex = flameTex;
  }

  // Props: K1 imported parts and primitive geometry, keyframed and parentable
  // -------------------------------------------------------------------------
  function makePrimitiveMesh(spec, mat) {
    const p = spec.primitive;
    const kind = p.kind || 'sphere';
    const a = p.args || [];
    let g;
    if (kind === 'box') g = new T.BoxGeometry(a[0] || 1, a[1] || 1, a[2] || 1);
    else if (kind === 'cylinder') g = new T.CylinderGeometry(a[0] || 0.5, a[1] === undefined ? (a[0] || 0.5) : a[1], a[2] || 1, 24);
    else if (kind === 'cone') { g = new T.ConeGeometry(a[0] || 0.5, a[1] || 1, 20); g.translate(0, (a[1] || 1) / 2, 0); }
    else if (kind === 'torus') g = new T.TorusGeometry(a[0] || 0.5, a[1] || 0.06, 12, 48);
    else g = new T.SphereGeometry(a[0] || 0.5, 20, 14);
    trackGeo(g);
    const m = new T.Mesh(g, mat);
    m.castShadow = true;
    return m;
  }

  const props = (params.props || []).map((spec) => {
    const mat = stdMat(spec.role || 'contour', {
      roughness: spec.roughness, metalness: spec.metalness,
      emissiveRole: spec.emissiveRole, emissiveIntensity: spec.emissiveIntensity,
      transparent: true, opacity: 1,
    });
    if (Array.isArray(spec.colorRGB) && spec.colorRGB.length >= 3) {
      mat.color.setRGB(Number(spec.colorRGB[0]), Number(spec.colorRGB[1]), Number(spec.colorRGB[2]));
    }
    if (spec.envMapIntensity !== undefined && Number.isFinite(Number(spec.envMapIntensity))) {
      mat.envMapIntensity = Number(spec.envMapIntensity);
    }
    let mesh;
    if (spec.part && partLib[spec.part]) {
      mesh = new T.Mesh(partLib[spec.part].geometry, mat);
      mesh.castShadow = spec.castShadow !== false;
      mesh.receiveShadow = true;
    } else {
      mesh = makePrimitiveMesh(spec, mat);
    }
    const holder = new T.Group();
    holder.add(mesh);
    let parentObj = root;
    if (spec.parent && bones[spec.parent]) parentObj = bones[spec.parent];
    parentObj.add(holder);
    bones['prop.' + spec.id] = holder;

    // Optional deterministic flame attachments (spear tip or wheel rim)
    const flameCones = [];
    let flameGroup = null;
    if (spec.flame) {
      flameGroup = new T.Group();
      holder.add(flameGroup);
      const fSpec = typeof spec.flame === 'string' ? { mode: spec.flame } : spec.flame;
      const fMatA = trackMat(new T.MeshBasicMaterial({
        map: flameTex, color: tok(fSpec.glowRole || 'accent', 'ui'), transparent: true, opacity: 0.85,
        blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide,
      }));
      const fMatB = trackMat(new T.MeshBasicMaterial({
        map: flameTex, color: tok(fSpec.role || 'snowWarm'), transparent: true, opacity: 0.95,
        blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide,
      }));
      if ((fSpec.mode || 'tip') === 'wheel') {
        const rimR = spec.part && partLib[spec.part] ? partLib[spec.part].span[0] * 0.48 : 0.6;
        for (let i = 0; i < 12; i += 1) {
          const a = (i / 12) * Math.PI * 2;
          const h = fSpec.length || 0.32;
          const cg = trackGeo(new T.ConeGeometry(0.09, h, 8));
          cg.translate(0, h / 2, 0);
          const cm = new T.Mesh(cg, i % 2 === 0 ? fMatA : fMatB);
          cm.position.set(Math.cos(a) * rimR, 0, Math.sin(a) * rimR);
          const outDir = new T.Vector3(Math.cos(a), -0.25, Math.sin(a)).normalize();
          cm.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), outDir);
          flameGroup.add(cm);
          flameCones.push({ mesh: cm, baseY: 1, phase: i * 1.7, baseS: 1 });
        }
      } else {
        const tipY = spec.part && partLib[spec.part] ? partLib[spec.part].span[1] * 0.5 : 0.5;
        const fh = fSpec.length || 1.1;
        const layers = [
          { r: fh * 0.22, h: fh * 0.95, m: fMatA, y: tipY - fh * 0.1, bend: 0.22 },
          { r: fh * 0.14, h: fh * 0.76, m: fMatB, y: tipY - fh * 0.07, bend: -0.16 },
          { r: fh * 0.08, h: fh * 0.55, m: fMatB, y: tipY - fh * 0.04, bend: 0.12 },
        ];
        layers.forEach((l, i) => {
          const cg = trackGeo(new T.ConeGeometry(l.r, l.h, 14, 8));
          cg.translate(0, l.h / 2, 0);
          const cp = cg.getAttribute('position');
          for (let vi = 0; vi < cp.count; vi += 1) {
            const yy = cp.getY(vi) / l.h;
            cp.setX(vi, cp.getX(vi) + yy * yy * l.h * l.bend);
            cp.setZ(vi, cp.getZ(vi) * (1 - 0.25 * yy));
          }
          cg.computeVertexNormals();
          const cm = new T.Mesh(cg, l.m);
          cm.position.set(0, l.y, 0);
          flameGroup.add(cm);
          flameCones.push({ mesh: cm, baseY: l.y, phase: i * 2.1, baseS: 1 });
        });
      }
      if (fSpec.light !== false) {
        const pl = new T.PointLight(tok('accent', 'ui'), fSpec.lightIntensity || 4.5, fSpec.lightDistance || 12, 1.5);
        if ((fSpec.mode || 'tip') !== 'wheel') {
          const tipY2 = spec.part && partLib[spec.part] ? partLib[spec.part].span[1] * 0.5 : 0.5;
          pl.position.set(0, tipY2 + (fSpec.length || 1.1) * 0.25, 0);
        }
        flameGroup.add(pl);
        flameGroup.userData.light = pl;
      }
      bones['prop.' + spec.id + '.flame'] = flameGroup;
    }

    const deg = Math.PI / 180;
    const compScaleTmp = new T.Vector3();
    const compQuatTmp = new T.Quaternion();
    const compPosTmp = new T.Vector3();
    const worldEulerTmp = new T.Euler();
    const worldQuatTmp = new T.Quaternion();
    return {
      spec, holder, mesh, mat, flameGroup,
      update(t) {
        const vis = activeInWindows(t, spec.windows);
        holder.visible = vis;
        if (!vis) return;
        const pos = spec.posKeys ? sampleTrack(spec.posKeys, t, spec.posMode || 'smooth') : (spec.pos || [0, 0, 0]);
        const rot = spec.rotKeys ? sampleTrack(spec.rotKeys, t, spec.rotMode || 'linear') : (spec.rot || [0, 0, 0]);
        let sc = spec.scale === undefined ? 1 : spec.scale;
        if (spec.scaleKeys) {
          const sv = sampleTrack(spec.scaleKeys, t);
          sc = sv;
        }
        holder.position.set(pos[0], pos[1], pos[2]);
        holder.rotation.set(rot[0] * deg, rot[1] * deg, rot[2] * deg);
        if (Array.isArray(sc)) {
          const sx = Number(sc[0]) || 1;
          const sy = sc.length > 1 && Number.isFinite(Number(sc[1])) ? Number(sc[1]) : sx;
          const sz = sc.length > 2 && Number.isFinite(Number(sc[2])) ? Number(sc[2]) : sx;
          holder.scale.set(sx, sy, sz);
        } else holder.scale.setScalar(Number(sc) || 1);
        if (spec.compensateParentScale) {
          parentObj.updateWorldMatrix(true, false);
          parentObj.getWorldScale(compScaleTmp);
          parentObj.getWorldQuaternion(compQuatTmp);
          // pos expressed in world metres relative to parent origin, exact under rotation+scale:
          // p_local = S^-1 * R^-1 * v_world
          compPosTmp.set(pos[0], pos[1], pos[2]).divide(compScaleTmp).applyQuaternion(compQuatTmp.invert());
          holder.position.copy(compPosTmp);
          holder.scale.set(
            holder.scale.x / (compScaleTmp.x || 1),
            holder.scale.y / (compScaleTmp.y || 1),
            holder.scale.z / (compScaleTmp.z || 1),
          );
          if (spec.worldRot) {
            worldEulerTmp.set(spec.worldRot[0] * deg, spec.worldRot[1] * deg, spec.worldRot[2] * deg);
            worldQuatTmp.setFromEuler(worldEulerTmp);
            parentObj.getWorldQuaternion(compQuatTmp).invert();
            holder.quaternion.copy(compQuatTmp).multiply(worldQuatTmp);
          }
        }
        const op = spec.opacityKeys ? sampleTrack(spec.opacityKeys, t)[0] : (spec.opacity === undefined ? 1 : spec.opacity);
        mat.opacity = op;
        mat.transparent = op < 0.995;
        mesh.castShadow = spec.castShadow !== false && op > 0.6;
        if (flameGroup) {
          flameGroup.visible = activeInWindows(t, spec.flameWindows || spec.windows);
          for (const fc of flameCones) {
            const flick = 0.85 + 0.25 * Math.sin(t * 29 + fc.phase) + 0.12 * Math.sin(t * 47 + fc.phase * 2);
            fc.mesh.scale.set(1 / Math.sqrt(flick), flick, 1 / Math.sqrt(flick));
          }
          if (flameGroup.userData.light) {
            flameGroup.userData.light.intensity = (spec.flame.intensity || 4.5) * (0.85 + 0.15 * Math.sin(t * 23));
          }
        }
      },
    };
  });

  // -------------------------------------------------------------------------
  // Ribbons (混天绫 silk with folded cross-section and twist)
  // -------------------------------------------------------------------------
  const crossProfile = [[-0.5, 0], [-0.25, 0.18], [0, 0.24], [0.25, 0.18], [0.5, 0]];
  function makeRibbon(spec) {
    const segs = spec.segments || 80;
    const cn = crossProfile.length;
    const geo = trackGeo(new T.BufferGeometry());
    const indices = [];
    for (let i = 0; i < segs; i += 1) {
      for (let j = 0; j < cn - 1; j += 1) {
        const a = i * cn + j, b = a + 1, c = (i + 1) * cn + j, d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
    geo.setIndex(indices);
    const posArr = new Float32Array((segs + 1) * cn * 3);
    geo.setAttribute('position', new T.BufferAttribute(posArr, 3));
    const mat = stdMat(spec.role || 'roofs', {
      roughness: spec.roughness === undefined ? 0.36 : spec.roughness,
      metalness: spec.metalness === undefined ? 0.12 : spec.metalness,
      doubleSide: true, emissiveRole: spec.emissiveRole || spec.role || 'roofs',
      emissiveIntensity: spec.emissiveIntensity === undefined ? 0.2 : spec.emissiveIntensity,
    });
    const mesh = new T.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    root.add(mesh);

    const tmpV = new T.Vector3();
    function anchorPos(ref, t) {
      if (typeof ref === 'string' && bones[ref]) {
        bones[ref].getWorldPosition(tmpV);
        return [tmpV.x, tmpV.y, tmpV.z];
      }
      if (Array.isArray(ref)) return ref;
      if (ref && ref.keys) return sampleTrack(ref.keys, t, 'linear');
      return [0, 1, 0];
    }

    function centerPoint(u, t) {
      const wAmp = spec.waveAmp === undefined ? 0.35 : spec.waveAmp;
      const wFreq = spec.waveFreq === undefined ? 2.2 : spec.waveFreq;
      const wSpeed = spec.waveSpeed === undefined ? 4.5 : spec.waveSpeed;
      if (spec.mode === 'coilDragon' && dragonById[spec.dragonId]) {
        const d = dragonById[spec.dragonId];
        const wrap = spec.wrapKeys ? sampleTrack(spec.wrapKeys, t)[0] : 1;
        const span = clamp01(wrap) * (spec.spineSpan || 0.62) + 0.02;
        const s = u * span;
        const info = d.spineAt(s, t);
        const theta = u * (spec.turns || 5.5) * Math.PI * 2 * (0.35 + 0.65 * clamp01(wrap)) - t * (spec.spinSpeed === undefined ? 2.2 : spec.spinSpeed);
        const rad = (d.spec.radius || 0.55) * (spec.radiusScale || 1.32);
        const hx = info.pos[0] + info.right[0] * Math.cos(theta) * rad + info.up[0] * Math.sin(theta) * rad;
        const hy = info.pos[1] + info.right[1] * Math.cos(theta) * rad + info.up[1] * Math.sin(theta) * rad;
        const hz = info.pos[2] + info.right[2] * Math.cos(theta) * rad + info.up[2] * Math.sin(theta) * rad;
        const from = anchorPos(spec.from || (spec.fromAnchor), t);
        const lead = smoothstep(u / 0.2);
        const slack = (1 - lead) * wAmp * 1.8;
        return [
          lerpNum(from[0], hx, lead) + Math.sin(u * 15 - t * wSpeed) * slack,
          lerpNum(from[1], hy, lead) + Math.sin(lead * Math.PI) * (spec.leadLift || 0.8) + Math.cos(u * 12 - t * wSpeed) * slack * 0.6,
          lerpNum(from[2], hz, lead) + Math.cos(u * 13 - t * wSpeed * 0.8) * slack,
        ];
      }
      // Default 'flow' between two anchors / tracks with arch, wave & optional vortex corkscrew
      const from = spec.fromKeys ? sampleTrack(spec.fromKeys, t, 'linear') : anchorPos(spec.from, t);
      const to = spec.toKeys ? sampleTrack(spec.toKeys, t, 'linear') : anchorPos(spec.to, t);
      const lift = spec.lift === undefined ? 1.6 : spec.lift;
      const arch = Math.sin(u * Math.PI) * lift;
      const env = Math.sin(u * Math.PI * (0.6 + 0.4 * u));
      const wx = Math.sin(u * wFreq * Math.PI * 2 - t * wSpeed) * wAmp * env;
      const wy = Math.cos(u * wFreq * Math.PI * 1.7 - t * wSpeed * 1.1) * wAmp * 0.7 * env;
      const wz = Math.cos(u * wFreq * Math.PI * 2 - t * wSpeed) * wAmp * 0.8 * env;
      let swx = 0, swz = 0;
      if (spec.swirlTurns) {
        const sr = u * u * (spec.swirlR || 1.8) + Math.sin(u * Math.PI) * (spec.swirlMid || 0.8);
        const sa = u * spec.swirlTurns * Math.PI * 2 - t * (spec.swirlSpeed || 6.5);
        swx = Math.cos(sa) * sr;
        swz = Math.sin(sa) * sr;
      }
      return [
        lerpNum(from[0], to[0], u) + wx + swx,
        lerpNum(from[1], to[1], u) + arch + wy,
        lerpNum(from[2], to[2], u) + wz + swz,
      ];
    }

    return {
      spec, mesh,
      update(t) {
        const vis = activeInWindows(t, spec.windows);
        mesh.visible = vis;
        if (!vis) return;
        const arr = geo.attributes.position.array;
        const widthR = spec.width || 0.24;
        const pts = [];
        for (let i = 0; i <= segs; i += 1) pts.push(centerPoint(i / segs, t));
        for (let i = 0; i <= segs; i += 1) {
          const u = i / segs;
          const pPrev = pts[Math.max(0, i - 1)];
          const pNext = pts[Math.min(segs, i + 1)];
          let tx = pNext[0] - pPrev[0], ty = pNext[1] - pPrev[1], tz = pNext[2] - pPrev[2];
          const tl = Math.hypot(tx, ty, tz) || 1;
          tx /= tl; ty /= tl; tz /= tl;
          // Reference binormal stable against vertical tangents
          const upRef = Math.abs(ty) > 0.92 ? [1, 0, 0] : [0, 1, 0];
          let sx = ty * upRef[2] - tz * upRef[1];
          let sy = tz * upRef[0] - tx * upRef[2];
          let sz = tx * upRef[1] - ty * upRef[0];
          const sl = Math.hypot(sx, sy, sz) || 1;
          sx /= sl; sy /= sl; sz /= sl;
          // Binormal normal direction = cross(t, side)
          const nx = ty * sz - tz * sy, ny = tz * sx - tx * sz, nz = tx * sy - ty * sx;
          const twist = u * (spec.twist || 5.5) - t * (spec.twistSpeed || 1.8);
          const ct = Math.cos(twist), st = Math.sin(twist);
          const taper = (spec.taper === false ? 1 : (0.35 + 0.65 * Math.sin(Math.PI * clamp01(u * 0.92 + 0.04)))) * widthR;
          for (let j = 0; j < crossProfile.length; j += 1) {
            const [fx, fy] = crossProfile[j];
            const wOff = fx * taper;
            const fOff = fy * taper * (0.6 + 0.4 * Math.sin(u * 22 + t * 3));
            const ox = (sx * ct + nx * st) * wOff + (nx * ct - sx * st) * fOff;
            const oy = (sy * ct + ny * st) * wOff + (ny * ct - sy * st) * fOff;
            const oz = (sz * ct + nz * st) * wOff + (nz * ct - sz * st) * fOff;
            const vi = (i * crossProfile.length + j) * 3;
            arr[vi] = pts[i][0] + ox;
            arr[vi + 1] = pts[i][1] + oy;
            arr[vi + 2] = pts[i][2] + oz;
          }
        }
        geo.attributes.position.needsUpdate = true;
        geo.computeVertexNormals();
      },
    };
  }

  const ribbons = (params.ribbons || []).map(makeRibbon);

  // -------------------------------------------------------------------------
  // FX: particle bursts, shockwave rings, crescent slashes, lightning
  // -------------------------------------------------------------------------
  // Soft radial sprite texture for particles (alpha mask, colour from token)
  const spriteCanvas = document.createElement('canvas');
  spriteCanvas.width = 64; spriteCanvas.height = 64;
  const sctx = spriteCanvas.getContext('2d');
  const grad = sctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.75)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 64, 64);
  const spriteTex = new T.CanvasTexture(spriteCanvas);

  function resolveStaticOrKeys(specObj, keyName, posKeyName, t, anchorFallback) {
    if (specObj[posKeyName]) return sampleTrack(specObj[posKeyName], t, 'linear');
    const ref = specObj[keyName];
    if (typeof ref === 'string' && bones[ref]) {
      const v = new T.Vector3();
      bones[ref].getWorldPosition(v);
      return [v.x, v.y, v.z];
    }
    if (Array.isArray(ref)) return ref;
    return anchorFallback || [0, 0, 0];
  }

  const bursts = (params.bursts || []).map((spec) => {
    const count = spec.count || 260;
    const interval = spec.interval || 0; // if >0, repeat burst every interval seconds
    const rng = makeRng(spec.seed || 1234);
    const dirs = new Float32Array(count * 4); // dir xyz, speedFactor
    const lifes = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      // Spherical cap around +Y with spread
      const theta = rng() * Math.PI * 2;
      const spread = (spec.spread === undefined ? 1.1 : spec.spread);
      const r = Math.sqrt(rng()) * spread;
      dirs[i * 4] = Math.cos(theta) * r;
      dirs[i * 4 + 1] = 0.55 + rng() * 0.85;
      dirs[i * 4 + 2] = Math.sin(theta) * r;
      dirs[i * 4 + 3] = 0.35 + rng() * 0.85;
      lifes[i] = interval > 0
        ? interval * (0.5 + rng() * 0.48)
        : (spec.duration || 1.8) * (0.55 + rng() * 0.55);
    }
    const geo = trackGeo(new T.BufferGeometry());
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(count * 3), 3));
    const mat = trackMat(new T.PointsMaterial({
      size: spec.size || 0.14, map: spriteTex, color: tok(spec.role || 'snow'),
      transparent: true, opacity: 0, depthWrite: false,
      blending: spec.additive ? T.AdditiveBlending : T.NormalBlending,
    }));
    const pts = new T.Points(geo, mat);
    pts.frustumCulled = false;
    root.add(pts);
    return {
      update(t) {
        let localT = t - spec.at;
        if (interval > 0 && localT >= 0) localT = localT % interval;
        const lifeMax = interval > 0 ? interval : (spec.duration || 1.8);
        if (localT < 0 || localT > lifeMax) { pts.visible = false; return; }
        pts.visible = true;
        const origin = resolveStaticOrKeys(spec, 'origin', 'originKeys', t, [0, 0, 0]);
        const arr = geo.attributes.position.array;
        const speed = spec.speed || 5;
        const grav = spec.gravity === undefined ? 6.5 : spec.gravity;
        const drag = spec.drag || 0;
        for (let i = 0; i < count; i += 1) {
          const life = lifes[i];
          if (localT > life) {
            arr[i * 3] = 0; arr[i * 3 + 1] = -600; arr[i * 3 + 2] = 0;
            continue;
          }
          const age = localT;
          const damp = drag > 0 ? (1 - Math.exp(-drag * age)) / drag : age;
          const spd = speed * dirs[i * 4 + 3];
          arr[i * 3] = origin[0] + dirs[i * 4] * spd * damp;
          arr[i * 3 + 1] = origin[1] + dirs[i * 4 + 1] * spd * damp - 0.5 * grav * age * age;
          arr[i * 3 + 2] = origin[2] + dirs[i * 4 + 2] * spd * damp;
        }
        geo.attributes.position.needsUpdate = true;
        const k = clamp01(localT / lifeMax);
        mat.opacity = (1 - Math.pow(k, 1.6)) * (spec.opacity === undefined ? 0.9 : spec.opacity);
      },
    };
  });

  const ringsFx = (params.ringsFx || []).map((spec) => {
    const geo = trackGeo(new T.TorusGeometry(1, spec.tube || 0.0085, 10, 96));
    const mat = trackMat(new T.MeshBasicMaterial({
      color: tok(spec.role || 'sweepLight'), transparent: true, opacity: 0,
      blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide,
    }));
    const mesh = new T.Mesh(geo, mat);
    root.add(mesh);
    return {
      update(t) {
        const age = t - spec.at;
        const d = spec.duration || 1.4;
        if (age < 0 || age > d) { mesh.visible = false; return; }
        mesh.visible = true;
        const k = clamp01(age / d);
        const ease = 1 - Math.pow(1 - k, 2.4);
        const origin = resolveStaticOrKeys(spec, 'origin', 'originKeys', t, [0, 0, 0]);
        mesh.position.set(origin[0], origin[1], origin[2]);
        const s = lerpNum(spec.fromScale || 0.3, spec.toScale || 5, ease);
        mesh.scale.setScalar(s);
        if (spec.billboard !== false) mesh.quaternion.copy(camera.quaternion);
        else mesh.rotation.set(Math.PI / 2, 0, 0);
        mat.opacity = Math.pow(1 - k, 2.3) * (spec.opacity || 0.62);
      },
    };
  });

  function makeSlash(spec) {
    const segs = 56;
    const buildLayer = (widthMul, role, peakAlpha) => {
      const geo = trackGeo(new T.BufferGeometry());
      geo.setAttribute('position', new T.BufferAttribute(new Float32Array((segs + 1) * 2 * 3), 3));
      const idx = [];
      for (let i = 0; i < segs; i += 1) {
        const a = i * 2, b = a + 1, c = (i + 1) * 2, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
      geo.setIndex(idx);
      const mat = trackMat(new T.MeshBasicMaterial({
        color: tok(role), transparent: true, opacity: 0,
        blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide,
      }));
      const mesh = new T.Mesh(geo, mat);
      mesh.frustumCulled = false;
      return { geo, mat, mesh, widthMul, peakAlpha };
    };
    const outer = buildLayer(1.65, spec.glowRole || 'accent', 0.38);
    const core = buildLayer(1.0, spec.role || 'snowWarm', 0.95);
    const group = new T.Group();
    group.add(outer.mesh); group.add(core.mesh);
    root.add(group);
    const deg = Math.PI / 180;
    return {
      update(t) {
        const age = t - spec.at;
        const d = spec.duration || 1.3;
        if (age < 0 || age > d) { group.visible = false; return; }
        group.visible = true;
        const reveal = clamp01(age / (d * 0.32));
        const fade = age < d * 0.32 ? 1 : Math.pow(1 - clamp01((age - d * 0.32) / (d * 0.68)), 1.5);
        const pos = spec.posKeys ? sampleTrack(spec.posKeys, t, 'linear') : (spec.pos || [0, 3, 0]);
        const rot = spec.rot || [0, 0, 0];
        group.position.set(pos[0], pos[1], pos[2]);
        group.rotation.set(rot[0] * deg, rot[1] * deg, rot[2] * deg);
        const radius = spec.radius || 3.2;
        const arcRad = (spec.arc || 125) * deg;
        const startA = (spec.startAngle === undefined ? -62 : spec.startAngle) * deg;
        for (const layer of [outer, core]) {
          const arr = layer.geo.attributes.position.array;
          for (let i = 0; i <= segs; i += 1) {
            const u = (i / segs) * reveal;
            const a = startA + u * arcRad;
            const env = Math.pow(Math.sin(Math.PI * clamp01(u * 0.96 + 0.02)), 0.7);
            const w = (spec.width || 0.42) * layer.widthMul * env;
            const r0 = radius - w * 0.5, r1 = radius + w * 0.5;
            const i0 = i * 6;
            arr[i0] = Math.cos(a) * r0; arr[i0 + 1] = Math.sin(a) * r0; arr[i0 + 2] = 0;
            arr[i0 + 3] = Math.cos(a) * r1; arr[i0 + 4] = Math.sin(a) * r1; arr[i0 + 5] = 0;
          }
          layer.geo.attributes.position.needsUpdate = true;
          layer.mat.opacity = layer.peakAlpha * fade;
        }
      },
    };
  }
  const slashes = (params.slashes || []).map(makeSlash);

  // Lightning bolts (seeded polyline jitter per tick)
  const lightnings = (params.lightning || []).map((spec) => {
    const bolts = spec.count || 3;
    const branches = 22;
    const linesPerBolt = 3;
    const ptsPerBolt = branches * linesPerBolt * 2;
    const geo = trackGeo(new T.BufferGeometry());
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(bolts * ptsPerBolt * 3), 3));
    const mat = trackMat(new T.LineBasicMaterial({
      color: tok(spec.role || 'snowWarm'), transparent: true, opacity: 0.85,
      blending: T.AdditiveBlending, depthWrite: false,
    }));
    const lines = new T.LineSegments(geo, mat);
    lines.frustumCulled = false;
    root.add(lines);
    return {
      update(t) {
        const winOn = activeInWindows(t, spec.windows);
        // Sub-flicker duty cycle so lightning flashes rather than staying solid
        const tick = Math.floor(t * 15);
        const duty = ((tick * 7919) % 13) < 8;
        lines.visible = winOn && duty;
        if (!lines.visible) return;
        const arr = geo.attributes.position.array;
        const from = spec.from || [0, 20, -10];
        const to = spec.to || [0, 0, -10];
        let ptr = 0;
        for (let b = 0; b < bolts; b += 1) {
          const rng = makeRng((spec.seed || 77) * 1000 + tick * 31 + b * 101);
          const ox = (b - (bolts - 1) / 2) * (spec.spreadX || 7);
          let prev = null;
          const chain = [];
          for (let s = 0; s <= branches; s += 1) {
            const u = s / branches;
            const jx = s === 0 || s === branches ? 0 : (rng() - 0.5) * 1.45;
            const jz = s === 0 || s === branches ? 0 : (rng() - 0.5) * 1.1;
            chain.push([
              lerpNum(from[0] + ox, to[0] + ox, u) + jx,
              lerpNum(from[1], to[1], u),
              lerpNum(from[2], to[2], u) + jz,
            ]);
          }
          for (const p of chain) {
            if (prev) {
              for (let l = 0; l < linesPerBolt; l += 1) {
                const o = (l - 1) * 0.07;
                arr[ptr++] = prev[0] + o; arr[ptr++] = prev[1]; arr[ptr++] = prev[2];
                arr[ptr++] = p[0] + o; arr[ptr++] = p[1]; arr[ptr++] = p[2];
              }
            }
            prev = p;
          }
        }
        geo.attributes.position.needsUpdate = true;
        mat.opacity = 0.55 + 0.4 * rngDuty(t);
      },
    };
  });

  function rngDuty(t) {
    const f = Math.floor(t * 15);
    return ((f * 2654435761) >>> 0) / 4294967296;
  }

  // Optional point light attached to a bone or track (e.g., ring glow / spear fire)
  const glowLights = (params.glowLights || []).map((spec) => {
    const light = new T.PointLight(tok(spec.role || 'accent', 'ui'), spec.intensity || 4, spec.distance || 14, 1.5);
    scene.add(light);
    return { spec, light };
  });

  const tmpVecA = new T.Vector3();
  // Main per-frame update (order matters: figures -> props -> dragons -> ribbons -> fx)
  return {
    pass: 'scene',
    update(t, state) {
      updateOcean(t, state);
      for (const r of rockMeshes) {
        const s = r.spec;
        r.mesh.visible = activeInWindows(t, s.windows);
        if (!r.mesh.visible) continue;
        const p = s.pos || [0, -0.5, 0];
        const bob = s.bobAmp ? Math.sin(t * (s.bobFreq || 1.4)) * s.bobAmp : 0;
        r.mesh.position.set(p[0], p[1] + bob, p[2]);
        if (Array.isArray(s.scale)) r.mesh.scale.set(s.scale[0], s.scale[1], s.scale[2]);
        else r.mesh.scale.setScalar(s.scale || 1);
        r.mesh.rotation.set(0, (s.yaw || 0) * Math.PI / 180, 0);
      }
      for (const f of figures) f.update(t);
      for (const ga of gltfActors) ga.update(t);
      scene.updateMatrixWorld(true);
      for (const p of props) p.update(t);
      for (const d of dragons) d.update(t);
      for (const r of ribbons) r.update(t);
      root.updateMatrixWorld(true);
      for (const b of bursts) b.update(t);
      for (const r of ringsFx) r.update(t);
      for (const s of slashes) s.update(t);
      let flash = 0;
      for (const l of lightnings) l.update(t);
      for (const ls of (params.lightning || [])) {
        if (activeInWindows(t, ls.windows)) {
          const tick = Math.floor(t * 15);
          if (((tick * 7919) % 13) < 4) flash = Math.max(flash, 1.4);
        }
      }
      flashLight.intensity = flash;

      // Track fire light to first active glow source or explicit track
      const fireTracks = params.fireLight;
      if (fireTracks) {
        const fp = fireTracks.posKeys ? sampleTrack(fireTracks.posKeys, t, 'linear') : fireTracks.pos;
        const fi = fireTracks.intensityKeys ? sampleTrack(fireTracks.intensityKeys, t)[0] : (fireTracks.intensity || 0);
        fireLight.position.set(fp[0], fp[1], fp[2]);
        fireLight.intensity = fi * (0.88 + 0.12 * Math.sin(t * 23));
      }
      for (const gl of glowLights) {
        const s = gl.spec;
        const vis = activeInWindows(t, s.windows);
        gl.light.visible = vis;
        if (!vis) continue;
        if (s.anchor && bones[s.anchor]) {
          bones[s.anchor].getWorldPosition(tmpVecA);
          gl.light.position.copy(tmpVecA);
        } else {
          const p = s.posKeys ? sampleTrack(s.posKeys, t, 'linear') : (s.pos || [0, 2, 0]);
          gl.light.position.set(p[0], p[1], p[2]);
        }
        gl.light.intensity = (s.intensityKeys ? sampleTrack(s.intensityKeys, t)[0] : (s.intensity || 4)) * (0.85 + 0.15 * Math.sin(t * 17));
      }
    },
    dispose() {
      scene.remove(root);
      scene.remove(hemi); scene.remove(key); scene.remove(fill); scene.remove(rim);
      scene.remove(fireLight); scene.remove(flashLight);
      for (const gl of glowLights) scene.remove(gl.light);
      for (const g of disposables) g.dispose();
    },
  };
}

export function story3d(params, context) {
  return createStoryLayer(params || {}, context);
}
