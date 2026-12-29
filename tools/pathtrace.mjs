/**
 * @file Render a path-traced plate from a geometry asset to a PNG file.
 *
 * The realtime engine is a rasteriser: it lights surfaces but never bounces
 * light. This CLI is the offline half — it builds a BVH over the film's
 * geometry and traces real cosine-weighted hemisphere bounce paths, so the
 * output carries genuine ambient occlusion, soft contact shadows and colour
 * bleed (the "GI" the rasteriser cannot do).
 *
 * Output is a linear plate tonemapped to 8-bit sRGB PNG, written with a tiny
 * built-in encoder (zlib deflate + PNG chunks — no image dependencies).
 *
 * Usage:
 *   node tools/pathtrace.mjs --manifest codefilm/v5/film.manifest.json \
 *     --out shots/gi_plate.png --width 135 --height 240 --spp 4
 *
 * @module tools/pathtrace
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { renderPlate, tonemap } from '../engine/modules/pathtrace.js';
import { PART_ROLE } from '../engine/modules/plan.js';
import { colorToken } from '../skills/code-frame-video/scripts/tokens.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

/**
 * Resolve a hex colour to linear RGB for the path tracer.
 * @param {string} hex '#RRGGBB'.
 * @returns {number[]} Linear [r, g, b] in 0..1.
 */
function linearOf(hex) {
  const v = parseInt(hex.slice(1), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]
    .map((c) => Math.pow(c, 2.2));
}

/**
 * Albedo per part from the manifest's scene plan + palette (so the GI plate is
 * in the film's own colours instead of a flat default grey).
 * @param {object} manifest Film manifest.
 * @param {object} geometry Geometry asset.
 * @returns {Record<string, number[]>} Part name → linear albedo.
 */
function partAlbedos(manifest, geometry) {
  const palette = manifest.palette || 'night';
  const roles = Object.assign({}, PART_ROLE, (manifest.scene && manifest.scene.roles) || {});
  const out = {};
  for (const name of Object.keys(geometry.parts || {})) {
    const role = roles[name];
    try {
      out[name] = linearOf(colorToken(palette, 'scene', role || 'fallback'));
    } catch {
      out[name] = [0.45, 0.48, 0.52];
    }
  }
  return out;
}

/**
 * Write an RGBA buffer as a PNG (8-bit RGBA, no filtering).
 * @param {string} file Output path.
 * @param {number} width Image width.
 * @param {number} height Image height.
 * @param {Uint8ClampedArray} rgba RGBA pixels.
 * @returns {void}
 */
export function writePng(file, width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter type 0 (none)
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });

  const crcTable = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body), 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // colour type: RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, png);
}

/**
 * Read a manifest and resolve the geometry asset.
 * @param {string} manifestPath Manifest file.
 * @returns {object} Manifest.
 */
function loadManifest(manifestPath) {
  return JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
}

const options = {
  manifest: '', out: '', width: 135, height: 240, spp: 4, seed: 1,
  depth: 2, exposure: 1.6, time: 0,
};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 1) {
  const f = argv[i];
  if (f === '--manifest') { options.manifest = argv[++i]; }
  else if (f === '--out') { options.out = argv[++i]; }
  else if (f === '--width') { options.width = Number(argv[++i]); }
  else if (f === '--height') { options.height = Number(argv[++i]); }
  else if (f === '--spp') { options.spp = Number(argv[++i]); }
  else if (f === '--seed') { options.seed = Number(argv[++i]); }
  else if (f === '--depth') { options.depth = Number(argv[++i]); }
  else if (f === '--exposure') { options.exposure = Number(argv[++i]); }
  else if (f === '--time') { options.time = Number(argv[++i]); }
}

if (!options.manifest || !options.out) {
  console.error('usage: node tools/pathtrace.mjs --manifest <film.manifest.json> --out <plate.png> [--width N --height N --spp N]');
  process.exitCode = 2;
} else {
  const manifestPath = path.resolve(root, options.manifest);
  const manifest = loadManifest(manifestPath);
  const geometryPath = manifest.assets && manifest.assets.geometry;
  if (!geometryPath) {
    console.error('manifest has no assets.geometry; a path-traced plate needs the model');
    process.exitCode = 1;
  } else {
    const geometry = JSON.parse(fs.readFileSync(path.resolve(root, geometryPath), 'utf8'));
    // Camera: interpolate the manifest camera keys at --time.
    const keys = (manifest.timeline && manifest.timeline.camera) || [];
    let cam = { pos: [1, 13.5, 18], look: [0, -0.6, 0.4], fov: 40 };
    if (keys.length) {
      let a = keys[0], b = keys[0];
      for (let i = 0; i < keys.length; i += 1) {
        if (keys[i].t <= options.time) a = keys[i];
        if (keys[i].t >= options.time) { b = keys[i]; break; }
      }
      const span = (b.t - a.t) || 1;
      const k = Math.min(1, Math.max(0, (options.time - a.t) / span));
      const lerp3 = (p, q) => p.map((v, i) => v + (q[i] - v) * k);
      cam = { pos: lerp3(a.pos, b.pos), look: lerp3(a.look, b.look), fov: a.fov + (b.fov - a.fov) * k };
    }
    const colors = {};
    const roles = process.env.FF_PLATE_COLORS ? JSON.parse(process.env.FF_PLATE_COLORS) : {};
    Object.assign(colors, roles);
    // Palette-driven albedo (unless the caller overrode FF_PLATE_COLORS).
    if (!Object.keys(colors).length) Object.assign(colors, partAlbedos(manifest, geometry));
    // Sky + light colour from the palette so the plate matches the film grade.
    const skyHex = colorToken(manifest.palette || 'night', 'ui', 'void');
    const lightHex = colorToken(manifest.palette || 'night', 'scene', 'keyLight');
    const sky = linearOf(skyHex);
    const lightColor = linearOf(lightHex);
    const t0 = Date.now();
    const plate = renderPlate(geometry, {
      width: options.width, height: options.height, spp: options.spp, seed: options.seed,
      maxDepth: options.depth, position: cam.pos, target: cam.look, fov: cam.fov, colors,
      lightColor,
      sky,
      skyTop: sky.map((c) => c * 0.55),
      lightStrength: 2.4,
      skyStrength: 1.4,
    });
    const rgba = tonemap(plate, options.exposure);
    writePng(path.resolve(root, options.out), options.width, options.height, rgba);
    console.log('path-traced plate -> ' + options.out + '  ' + options.width + 'x' + options.height
      + '  spp=' + options.spp + '  depth=' + options.depth + '  ' + (Date.now() - t0) + 'ms');
  }
}
