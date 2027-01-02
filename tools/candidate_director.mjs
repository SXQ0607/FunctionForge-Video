/**
 * @file candidate_director.mjs — parameter-level candidate camera director for FF manifests (WB 2027-01-02).
 *
 * Nano Code2Video's DP role proposes several camera setups per shot, judges them blind, then keeps
 * one. This module is the parameter-only version: it reads a film manifest, proposes 2..3 clearly
 * different camera setups for one shot (camera keyframes inside timeline.camera + optional
 * story3d light patch), and can write one candidate back into a NEW manifest without touching the
 * input manifest object.
 *
 * No Blender / no renderer needed — only the manifest's timeline.camera keys and story3d light
 * tracks (keyLevel / rimLevel).
 *
 * Exports:
 *   proposeShotCandidates(manifest, shotIndex, options) -> Array<{id,label,rationale,cameraKeys,lightingPatch?}>
 *   applyCandidateToManifest(manifest, shotIndex, candidate, options) -> new manifest (deep copy)
 *   sampleCameraAt(keys, t) — small helper (linear interpolation, clamped at ends)
 *
 * CLI:
 *   node tools/candidate_director.mjs --manifest <path> --shot <index> [--out <dir>] [--subject-height N]
 *        [--apply <candidateId>]
 *   Writes candidates JSON to <out>/candidate_shot<index>.json (default out: <manifest dir>/candidates);
 *   never overwrites the manifest. With --apply it also writes the merged manifest to the out dir.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEG = Math.PI / 180;
const EPS = 1e-6;
const DEFAULT_SUBJECT_HEIGHT = 1.3;
const DEFAULT_FOV = 30;

// Story3d params a lightingPatch must never touch (structure / other lights' positions).
const PROTECTED_STORY3D_KEYS = new Set(['keyPos', 'rimPos', 'gltfActors', 'studioEnv', 'museumBackdrop']);

/* ------------------------------------------------------------------ */
/* small numeric helpers                                              */
/* ------------------------------------------------------------------ */
function num(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}
function round3(v) {
  return Math.round(v * 1000) / 1000;
}
function round3v(v) {
  return Array.isArray(v) ? v.map(round3) : v;
}
function toVec3(v, fallback) {
  if (Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every((x) => Number.isFinite(Number(x)))) {
    return [Number(v[0]), Number(v[1]), Number(v[2])];
  }
  return fallback ? [...fallback] : [0, 0, 0];
}
function dist3(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}
function lerp(a, b, u) {
  return a + (b - a) * u;
}
function lerp3(a, b, u) {
  return [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)];
}
function visibleHeightOf(pos, look, fov) {
  return 2 * dist3(pos, look) * Math.tan((num(fov, DEFAULT_FOV) * Math.PI) / 360);
}
function relOf(pos, look) {
  const dx = pos[0] - look[0];
  const dy = pos[1] - look[1];
  const dz = pos[2] - look[2];
  const rh = Math.hypot(dx, dz);
  return {
    dist: Math.hypot(dx, dy, dz),
    rh,
    az: Math.atan2(dx, dz),
    el: Math.atan2(dy, rh),
  };
}
function posFromRel(look, az, el, dist) {
  const ch = Math.cos(el) * dist;
  return [look[0] + Math.sin(az) * ch, look[1] + Math.sin(el) * dist, look[2] + Math.cos(az) * ch];
}

/* ------------------------------------------------------------------ */
/* manifest parsing: shots + camera keys                              */
/* ------------------------------------------------------------------ */
/**
 * Normalise shots to absolute [start, end) intervals. Supports both FF styles:
 * shots[].dur (cumulative) and old-film shots[].start/end.
 * @param {object} manifest Film manifest.
 * @returns {Array<{index:number,id:string,start:number,end:number,dur:number}>}
 */
function normalizeShotDefs(manifest) {
  const shots = Array.isArray(manifest && manifest.shots) ? manifest.shots : [];
  const out = [];
  let cursor = 0;
  for (let i = 0; i < shots.length; i += 1) {
    const s = shots[i] || {};
    const hasStart = Number.isFinite(Number(s.start));
    const hasEnd = Number.isFinite(Number(s.end));
    const rawDur = s.dur !== undefined ? s.dur : s.duration;
    const hasDur = rawDur !== undefined && Number.isFinite(Number(rawDur)) && Number(rawDur) > 0;
    let start;
    let end;
    if (hasStart && hasEnd && Number(s.end) >= Number(s.start)) {
      start = Number(s.start);
      end = Number(s.end);
    } else if (hasStart && hasDur) {
      start = Number(s.start);
      end = start + Number(rawDur);
    } else if (hasDur) {
      start = cursor;
      end = start + Number(rawDur);
    } else if (hasStart) {
      start = Number(s.start);
      end = start;
    } else {
      start = cursor;
      end = cursor;
    }
    out.push({ index: i, id: s.id !== undefined ? String(s.id) : `sh_${i}`, start, end, dur: Math.max(0, end - start) });
    cursor = Math.max(cursor, end);
  }
  return out;
}

/**
 * Read camera keys from manifest.timeline.camera, numeric-normalised and in time order.
 * @param {object} manifest Film manifest.
 * @returns {Array<{t:number,pos:number[],look:number[],fov:number}>}
 */
function cameraKeysOf(manifest) {
  const arr = (manifest && manifest.timeline && Array.isArray(manifest.timeline.camera))
    ? manifest.timeline.camera : [];
  return arr
    .filter((k) => k && Number.isFinite(Number(k.t)))
    .map((k) => ({
      t: Number(k.t),
      pos: toVec3(k.pos, [0, 1.3, 3]),
      look: toVec3(k.look, [0, 0.65, 0]),
      fov: clamp(num(k.fov, DEFAULT_FOV), 1, 179),
    }))
    .sort((a, b) => a.t - b.t);
}

function cloneCam(cam) {
  return { t: cam.t, pos: [...cam.pos], look: [...cam.look], fov: cam.fov };
}

/**
 * Sample the camera track at time t (linear interpolation, clamped at both ends).
 * @param {Array<{t:number,pos:number[],look:number[],fov:number}>} keys Sorted camera keys.
 * @param {number} t Time in seconds.
 * @returns {{t:number,pos:number[],look:number[],fov:number}|null}
 */
export function sampleCameraAt(keys, t) {
  if (!Array.isArray(keys) || keys.length === 0) return null;
  const sorted = keys.slice().sort((a, b) => a.t - b.t);
  if (t <= sorted[0].t) return cloneCam(sorted[0]);
  const last = sorted[sorted.length - 1];
  if (t >= last.t) return cloneCam(last);
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (t >= a.t && t <= b.t) {
      const u = b.t === a.t ? 0 : (t - a.t) / (b.t - a.t);
      return { t, pos: lerp3(a.pos, b.pos, u), look: lerp3(a.look, b.look, u), fov: lerp(a.fov, b.fov, u) };
    }
  }
  return cloneCam(last);
}

/** First camera key inside [start, end) — start-of-shot framing; falls back to sampling. */
function startCameraOf(keys, start, end) {
  const inside = keys.filter((k) => k.t >= start - EPS && k.t < end - EPS);
  if (inside.length) return cloneCam(inside[0]);
  return sampleCameraAt(keys, start) || { t: start, pos: [0, 1.3, 3], look: [0, 0.65, 0], fov: DEFAULT_FOV };
}

/** Last original camera key strictly inside [start, end) (its t is the natural end key of this shot). */
function lastInsideKeyTime(keys, start, end) {
  const inside = keys.filter((k) => k.t >= start - EPS && k.t < end - EPS);
  if (!inside.length) return null;
  return inside[inside.length - 1].t;
}

/* ------------------------------------------------------------------ */
/* story3d light sampling (for lightingPatch defaults)                */
/* ------------------------------------------------------------------ */
function sampleTrackValue(track, t, fallback) {
  if (!Array.isArray(track) || track.length === 0) return fallback;
  const rows = track.filter((r) => Array.isArray(r) && r.length >= 2 && Number.isFinite(Number(r[0])));
  if (!rows.length) return fallback;
  if (t <= Number(rows[0][0])) return num(rows[0][1], fallback);
  const last = rows[rows.length - 1];
  if (t >= Number(last[0])) return num(last[1], fallback);
  for (let i = 0; i < rows.length - 1; i += 1) {
    const a = rows[i];
    const b = rows[i + 1];
    const ta = Number(a[0]);
    const tb = Number(b[0]);
    if (t >= ta && t <= tb) {
      const u = tb === ta ? 0 : (t - ta) / (tb - ta);
      return lerp(num(a[1], fallback), num(b[1], fallback), u);
    }
  }
  return fallback;
}

function story3dOf(manifest) {
  const layers = Array.isArray(manifest && manifest.layers) ? manifest.layers : [];
  return layers.find((l) => l && typeof l === 'object' && l.type === 'story3d') || null;
}

/* ------------------------------------------------------------------ */
/* candidate proposal                                                 */
/* ------------------------------------------------------------------ */
/**
 * Propose 3 clearly different camera setups for one shot (Nano Code2Video DP pattern, parameter-only).
 *
 * @param {object} manifest Film manifest (not modified).
 * @param {number} shotIndex Shot index in manifest.shots.
 * @param {object} [options]
 * @param {number} [options.subjectHeight=1.3] Subject height in metres (drives close-up distances).
 * @returns {Array<{id:string,label:string,rationale:string,cameraKeys:Array<{t:number,pos:number[],look:number[],fov:number}>,lightingPatch?:object}>}
 */
export function proposeShotCandidates(manifest, shotIndex, options = {}) {
  if (!manifest || typeof manifest !== 'object') throw new TypeError('manifest must be an object');
  const defs = normalizeShotDefs(manifest);
  const idx = Number(shotIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= defs.length) {
    throw new RangeError(`shotIndex out of range: ${shotIndex} (shots=${defs.length})`);
  }
  const shot = defs[idx];
  const duration = num(manifest.duration, defs.length ? defs[defs.length - 1].end : 0);
  const H = Number.isFinite(Number(options.subjectHeight)) && Number(options.subjectHeight) > 0
    ? Number(options.subjectHeight) : DEFAULT_SUBJECT_HEIGHT;
  const keys = cameraKeysOf(manifest);

  const start = shot.start;
  const end = shot.end;
  const span = Math.max(0, end - start);
  // camera key times: start, mid, lastKeyT (slightly before end, mirroring the manifest's own
  // paired cut-point keys e.g. 3.19 / 3.2); always inside [start, end].
  let tEnd = lastInsideKeyTime(keys, start, end);
  if (tEnd === null || tEnd <= start + 1e-3) tEnd = Math.max(start + Math.min(1e-3, span / 2), end - 0.002);
  tEnd = clamp(tEnd, start, end);
  const tMid = start + (tEnd - start) / 2;
  const times = tEnd > start + 1e-3 ? [start, tMid, tEnd] : [start, start];

  const midCam = sampleCameraAt(keys, start + span / 2) || startCameraOf(keys, start, end);
  const baseLook = [...midCam.look];
  const rel = relOf(midCam.pos, baseLook);
  const baseFov = clamp(num(midCam.fov, DEFAULT_FOV), 12, 135);
  const baseVisible = visibleHeightOf(midCam.pos, baseLook, baseFov);
  const baseKey = sampleTrackValue((story3dOf(manifest) || {}).params && story3dOf(manifest).params.keyLevel, start + span / 2, 2.2);
  const baseRim = sampleTrackValue((story3dOf(manifest) || {}).params && story3dOf(manifest).params.rimLevel, start + span / 2, 2.4);

  const f3 = (v) => round3v(v);
  const mkKeys = (list) => list.map((k) => ({ t: round3(k.t), pos: f3(k.pos), look: f3(k.look), fov: round3(k.fov) }));

  // ---- A: low-angle side-back-lit macro close-up (slow push-in) ----------------
  const fovA = 22; // within 18..24
  const distA = (0.4 * H) / (2 * Math.tan((fovA * DEG) / 2)); // visible height ~= 0.4 * subject
  const azA = rel.az + 40 * DEG;
  const elA = -7 * DEG;
  const pushFactors = [1.05, 1.0, 0.96];
  const keysA = mkKeys(times.map((t, i) => ({
    t,
    pos: posFromRel(baseLook, azA, elA, distA * pushFactors[Math.min(i, pushFactors.length - 1)]),
    look: baseLook,
    fov: fovA,
  })));

  // ---- B: three-quarter side orbit medium shot ---------------------------------
  const fovB = clamp(baseFov, 24, 40);
  const distB = (1.25 * H) / (2 * Math.tan((fovB * DEG) / 2)); // medium: visible height ~1.25 * subject
  const azB = rel.az + 42 * DEG;
  const elB = clamp(rel.el, -8 * DEG, 18 * DEG);
  const sweep = [-5.5 * DEG, 0, 5.5 * DEG];
  const keysB = mkKeys(times.map((t, i) => ({
    t,
    pos: posFromRel(baseLook, azB + sweep[Math.min(i, sweep.length - 1)], elB, distB),
    look: baseLook,
    fov: fovB,
  })));

  // ---- C: high three-quarter silhouette close shot (crane tilt on shoulder/neck) --
  const fovC = 26;
  const distC = (0.85 * H) / (2 * Math.tan((fovC * DEG) / 2)); // close: visible height ~0.85 * subject
  const azC = rel.az - 28 * DEG;
  const lookC = [baseLook[0], baseLook[1] + 0.12 * H, baseLook[2]];
  const elC = [18 * DEG, 22 * DEG, 26 * DEG];
  const keysC = mkKeys(times.map((t, i) => ({
    t,
    pos: posFromRel(lookC, azC, elC[Math.min(i, elC.length - 1)], distC * (i === 2 ? 0.98 : 1.0)),
    look: lookC,
    fov: fovC,
  })));

  const tFirst = round3(times[0]);
  const tLast = round3(times[times.length - 1]);

  return [
    {
      id: 'A',
      label: '低机位侧逆光微距特写（缓推）',
      rationale: `机位压低到中心下方 7°、向右后侧偏 40° 取轮廓光，fov ${fovA}° 收到微距（可见高度≈主体 ${(0.4).toFixed(2)} 倍），镜头由远到近轻推 9%，细节与包浆占满画面。`,
      cameraKeys: keysA,
      lightingPatch: {
        rimLevel: [[tFirst, round3(baseRim * 1.15)], [tLast, round3(baseRim * 1.45)]],
        keyLevel: [[tFirst, round3(baseKey * 0.90)], [tLast, round3(baseKey * 0.85)]],
      },
    },
    {
      id: 'B',
      label: '侧向 42° 环绕中景',
      rationale: `机位绕主体侧移 42° 取中景（可见高度≈主体 1.25 倍），沿弧线左右各 ±5.5° 缓扫，交代器物与所在空间的立体关系。`,
      cameraKeys: keysB,
      lightingPatch: {
        rimLevel: [[tFirst, round3(baseRim)], [tLast, round3(baseRim * 1.08)]],
        keyLevel: [[tFirst, round3(baseKey)], [tLast, round3(baseKey * 1.05)]],
      },
    },
    {
      id: 'C',
      label: '斜俯视轮廓近景（抬升凝视）',
      rationale: `机位抬高到中心上方 18°→26° 斜俯视，视线上移到器型肩颈过渡处，fov ${fovC}° 近景（可见高度≈主体 0.85 倍）并略拉远，突出肩腹曲线与口沿层次。`,
      cameraKeys: keysC,
      lightingPatch: {
        rimLevel: [[tFirst, round3(baseRim * 1.05)], [tLast, round3(baseRim * 1.15)]],
        keyLevel: [[tFirst, round3(baseKey * 1.10)], [tLast, round3(baseKey * 1.22)]],
      },
    },
  ].map((c) => ({
    ...c,
    cameraKeys: c.cameraKeys.map((k) => ({
      t: clamp(k.t, 0, duration > 0 ? duration : k.t),
      pos: k.pos,
      look: k.look,
      fov: clamp(k.fov, 14, 135),
    })),
    // expose a tiny bit of debug provenance for reviewers (ignored by apply)
    meta: { baseFov: round3(baseFov), baseVisibleH: round3(baseVisible), subjectHeight: H, shot: { id: shot.id, start: shot.start, end: shot.end } },
  }));
}

/* ------------------------------------------------------------------ */
/* apply one candidate into a NEW manifest                            */
/* ------------------------------------------------------------------ */
function normalizeCandidateKey(k) {
  return {
    t: Number(k.t),
    pos: toVec3(k.pos, [0, 1.3, 3]),
    look: toVec3(k.look, [0, 0.65, 0]),
    fov: clamp(num(k.fov, DEFAULT_FOV), 14, 135),
  };
}

/**
 * Deep-copy the manifest and merge one candidate's camera keys (and optional story3d lighting
 * patch) for the given shot. The input manifest object is never modified.
 *
 * Replacement rule for existing camera keys (matches the manifest's own paired cut-point keys,
 * e.g. 8.088 / 8.09):
 *   - keys inside [start, end) (t >= start - 1e-6 && t < end - 1e-6) are replaced;
 *   - keys before start or at/after end (the next shot's start key) are kept — a key sitting
 *     exactly on the cut point `start` is replaced by the candidate's first key at `start`.
 * The merged camera array is sorted by t (non-decreasing) and every t lies in [0, duration].
 *
 * @param {object} manifest Film manifest (read-only input).
 * @param {number} shotIndex Target shot index.
 * @param {object} candidate Candidate from proposeShotCandidates (or same shape).
 * @param {object} [options] Reserved.
 * @returns {object} New manifest.
 */
export function applyCandidateToManifest(manifest, shotIndex, candidate, options = {}) {
  if (!manifest || typeof manifest !== 'object') throw new TypeError('manifest must be an object');
  if (!candidate || !Array.isArray(candidate.cameraKeys) || candidate.cameraKeys.length === 0) {
    throw new TypeError('candidate.cameraKeys must be a non-empty array');
  }
  const defs = normalizeShotDefs(manifest);
  const idx = Number(shotIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= defs.length) {
    throw new RangeError(`shotIndex out of range: ${shotIndex} (shots=${defs.length})`);
  }
  const { start, end } = defs[idx];
  const duration = num(manifest.duration, defs.length ? defs[defs.length - 1].end : end);

  const out = JSON.parse(JSON.stringify(manifest));
  if (!out.timeline || typeof out.timeline !== 'object') out.timeline = {};
  const origKeys = Array.isArray(out.timeline.camera) ? out.timeline.camera.slice() : [];

  // keys inside [start, end) are replaced; keys before start or at/after end are kept.
  const kept = origKeys.filter((k) => {
    const t = Number(k && k.t);
    if (!Number.isFinite(t)) return false;
    return t < start - EPS || t >= end - EPS;
  });

  // candidate keys: normalised, clamped into [start, end] ∩ [0, duration], strictly non-decreasing.
  const cand = candidate.cameraKeys
    .filter((k) => k && Number.isFinite(Number(k.t)))
    .map(normalizeCandidateKey)
    .sort((a, b) => a.t - b.t)
    .map((k) => ({
      t: clamp(k.t, Math.max(0, start), Math.min(end, duration > 0 ? duration : end)),
      pos: k.pos,
      look: k.look,
      fov: k.fov,
    }));
  for (let i = 1; i < cand.length; i += 1) {
    if (cand[i].t < cand[i - 1].t) cand[i].t = cand[i - 1].t;
  }

  // stable merge: kept keys first at equal t (so a next-shot key at the cut point still wins),
  // then sort by t non-decreasing.
  const merged = kept.concat(cand).map((k) => ({
    t: Number(k.t),
    pos: toVec3(k.pos, [0, 1.3, 3]),
    look: toVec3(k.look, [0, 0.65, 0]),
    fov: clamp(num(k.fov, DEFAULT_FOV), 14, 135),
  }));
  merged.sort((a, b) => a.t - b.t); // Array.prototype.sort is stable in Node >= 12

  out.timeline.camera = merged;

  // optional non-destructive story3d lighting patch
  if (candidate.lightingPatch && typeof candidate.lightingPatch === 'object') {
    const layers = Array.isArray(out.layers) ? out.layers : [];
    const s3 = layers.find((l) => l && typeof l === 'object' && l.type === 'story3d');
    if (s3) {
      if (!s3.params || typeof s3.params !== 'object') s3.params = {};
      for (const [key, value] of Object.entries(candidate.lightingPatch)) {
        if (value === undefined || value === null) continue;
        if (PROTECTED_STORY3D_KEYS.has(key)) continue; // never overwrite light positions / env
        s3.params[key] = JSON.parse(JSON.stringify(value));
      }
    }
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* CLI                                                                */
/* ------------------------------------------------------------------ */
function parseArgs(argv) {
  const opts = { manifest: '', shot: null, out: '', subjectHeight: undefined, apply: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--manifest') { opts.manifest = argv[++i] || ''; } else if (a === '--shot') { opts.shot = Number(argv[++i]); } else if (a === '--out') { opts.out = argv[++i] || ''; } else if (a === '--subject-height') { opts.subjectHeight = Number(argv[++i]); } else if (a === '--apply') { opts.apply = argv[++i] || ''; } else if (a === '--help' || a === '-h') { opts.help = true; }
  }
  return opts;
}

function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help || !opts.manifest || !Number.isInteger(opts.shot)) {
    console.error('usage: node tools/candidate_director.mjs --manifest <film.manifest.json> --shot <index> [--out <dir>] [--subject-height N] [--apply A|B|C]');
    return 2;
  }
  const manifestPath = path.resolve(opts.manifest);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const defs = normalizeShotDefs(manifest);
  if (opts.shot < 0 || opts.shot >= defs.length) {
    console.error(`shot index out of range: ${opts.shot} (shots=${defs.length})`);
    return 2;
  }
  const options = {};
  if (Number.isFinite(opts.subjectHeight)) options.subjectHeight = opts.subjectHeight;
  const candidates = proposeShotCandidates(manifest, opts.shot, options);
  const outDir = opts.out ? path.resolve(opts.out) : path.join(path.dirname(manifestPath), 'candidates');
  fs.mkdirSync(outDir, { recursive: true });
  const shot = defs[opts.shot];
  const payload = {
    manifest: manifestPath,
    filmId: manifest.id || '',
    shotIndex: opts.shot,
    shot: { id: shot.id, start: shot.start, end: shot.end },
    generatedBy: 'tools/candidate_director.mjs',
    candidates,
  };
  const outFile = path.join(outDir, `candidate_shot${opts.shot}.json`);
  fs.writeFileSync(outFile, JSON.stringify(payload, null, 2), 'utf8');
  console.log(`candidates -> ${outFile}`);
  for (const c of candidates) {
    console.log(`  [${c.id}] ${c.label}  keys=${c.cameraKeys.length} fov=${c.cameraKeys[0].fov} t=${c.cameraKeys[0].t}..${c.cameraKeys[c.cameraKeys.length - 1].t}`);
  }
  if (opts.apply) {
    const picked = candidates.find((c) => c.id === opts.apply);
    if (!picked) {
      console.error(`--apply: candidate id not found: ${opts.apply}`);
      return 2;
    }
    const next = applyCandidateToManifest(manifest, opts.shot, picked);
    const appliedFile = path.join(outDir, `manifest_shot${opts.shot}_${picked.id}.json`);
    fs.writeFileSync(appliedFile, JSON.stringify(next, null, 2), 'utf8');
    console.log(`applied -> ${appliedFile}`);
  }
  return 0;
}

const isCli = (() => {
  try {
    const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
    const self = fileURLToPathSafe(import.meta.url);
    return entry && self && entry.toLowerCase() === self.toLowerCase();
  } catch (e) {
    return false;
  }
})();

function fileURLToPathSafe(u) {
  try {
    return decodeURIComponent(new URL(u).pathname.replace(/^\/([A-Za-z]:)/, '$1')).replace(/\//g, path.sep);
  } catch (e) {
    return '';
  }
}

if (isCli) {
  const code = main();
  if (code) process.exitCode = code;
}
