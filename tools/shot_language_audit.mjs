#!/usr/bin/env node
/**
 * 镜头语言与伪切镜审计模块 shot_language_audit.mjs
 *
 * 融合本地 Nano Code2Video 的构图 / 相机评审卡（compose.md、frame.md、motion.md、lens.md、
 * CAMJ.md、LINEUP.md）的核心判断：
 *   镜头切换必须在景别、机位角度或信息焦点上产生明显推进，否则就是无效重复镜头（伪切镜）。
 *
 * 纯 Node ESM，零外部 npm 依赖（只用 node:fs / node:path / node:url）。
 * CLI:
 *   node shot_language_audit.mjs --manifest <path> --subject-height 1.3 --out <report.json> [--md <report.md>]
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_SUBJECT_HEIGHT = 1.3;
const SIZE_CLASSES = ['wide', 'medium', 'close', 'macro'];
const SIZE_ZH = {
  wide: '远景/全景',
  medium: '中景',
  close: '近景/特写',
  macro: '微距/大特写',
};
const ANGLE_ZH = { high: '俯拍', low: '仰拍', eye: '平视' };
const AZIMUTH_SECTORS = ['正面', '右前方', '右侧', '右后方', '背面', '左后方', '左侧', '左前方'];

const MIN_CAMERA_Y = 0.25; // 相机高度下限，防止掉到地面以下穿模（要求 > 0.2）
const TIME_EPS = 1e-6;
const REDUNDANT_POS_DIST = 0.35; // m
const REDUNDANT_ANGLE_DEG = 8; // 度
const REDUNDANT_FOV_DELTA = 5; // 度
const MONOTONE_SHARE = 0.8;
const SIZE_JUMP_FACTOR = 2.8; // 相邻景别视场占比跨度倍数（近似跳切阈值）
const HIGH_PITCH_DEG = 12;
const LOW_PITCH_DEG = -12;

// ---------------------------------------------------------------------------
// 基础向量 / 数值工具
// ---------------------------------------------------------------------------

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function round(v, digits = 4) {
  if (!Number.isFinite(v)) return v;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function clamp(v, lo, hi) {
  return Math.min(Math.max(v, lo), hi);
}

function toVec3(v, name) {
  if (!Array.isArray(v) || v.length !== 3 || !v.every((x) => isNum(Number(x)))) {
    throw new TypeError(`${name} 必须是含 3 个有效数值的数组`);
  }
  return v.map(Number);
}

function vecSub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function vecAdd(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function vecScale(a, k) {
  return [a[0] * k, a[1] * k, a[2] * k];
}

function vecLen(a) {
  return Math.hypot(a[0], a[1], a[2]);
}

function vecNorm(a) {
  const l = vecLen(a);
  if (!Number.isFinite(l) || l < 1e-12) return null;
  return [a[0] / l, a[1] / l, a[2] / l];
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function dist3(a, b) {
  return vecLen(vecSub(a, b));
}

const rad2deg = (r) => (r * 180) / Math.PI;
const deg2rad = (d) => (d * Math.PI) / 180;

function roundVec4(v) {
  return v.map((x) => round(x, 4));
}

function normAzimuth(deg) {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return a;
}

function lerp(a, b, f) {
  return a + (b - a) * f;
}

function lerpVec3(a, b, f) {
  return [lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f)];
}

// ---------------------------------------------------------------------------
// 相机解析与插值
// ---------------------------------------------------------------------------

function normalizeCameraKeys(manifest) {
  const raw =
    manifest?.timeline?.camera ??
    manifest?.timeline?.cameras ??
    manifest?.camera ??
    manifest?.cameras ??
    [];
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((k) => k && Number.isFinite(Number(k.t)) && Array.isArray(k.pos) && Array.isArray(k.look))
    .map((k, i) => ({
      t: Number(k.t),
      pos: toVec3(k.pos, 'timeline.camera[].pos'),
      look: toVec3(k.look, 'timeline.camera[].look'),
      fov: Number.isFinite(Number(k.fov)) ? Number(k.fov) : 30,
      order: i,
    }))
    .sort((a, b) => a.t - b.t || a.order - b.order);
}

function cloneCam(k) {
  return { pos: k.pos.slice(), look: k.look.slice(), fov: k.fov };
}

function sampleCameraAt(keys, t) {
  if (!keys.length) return null;
  if (t <= keys[0].t) return cloneCam(keys[0]);
  const last = keys[keys.length - 1];
  if (t >= last.t) return cloneCam(last);
  let hi = keys.findIndex((k) => k.t > t + 1e-9);
  if (hi <= 0) return cloneCam(keys[0]);
  const b = keys[hi];
  const a = keys[hi - 1];
  const span = b.t - a.t;
  const f = span > 1e-12 ? clamp((t - a.t) / span, 0, 1) : 0;
  return {
    pos: lerpVec3(a.pos, b.pos, f),
    look: lerpVec3(a.look, b.look, f),
    fov: lerp(a.fov, b.fov, f),
  };
}

function normalizeShotDefs(manifest, keys) {
  const rawShots = Array.isArray(manifest?.shots)
    ? manifest.shots
    : Array.isArray(manifest?.timeline?.shots)
      ? manifest.timeline.shots
      : [];
  if (!rawShots.length) {
    if (!keys.length) return [];
    const start = keys[0].t;
    const end = Number.isFinite(Number(manifest?.duration))
      ? Number(manifest.duration)
      : keys[keys.length - 1].t;
    return [{ id: manifest?.id ? `${manifest.id}_sh_0` : 'sh_0', start, end, order: 0 }];
  }
  const defs = rawShots.map((s, i) => {
    const start = Number.isFinite(Number(s?.start)) ? Number(s.start) : 0;
    let end;
    if (Number.isFinite(Number(s?.end))) {
      end = Number(s.end);
    } else if (Number.isFinite(Number(s?.dur))) {
      end = start + Number(s.dur);
    } else if (i < rawShots.length - 1 && Number.isFinite(Number(rawShots[i + 1]?.start))) {
      end = Number(rawShots[i + 1].start);
    } else if (keys.length) {
      end = Math.max(keys[keys.length - 1].t, start);
    } else {
      end = start;
    }
    if (end < start) end = start;
    return {
      id: s?.id !== undefined && s?.id !== null ? String(s.id) : `sh_${i}`,
      start,
      end,
      order: i,
    };
  });
  return defs
    .map((d, i) => ({ ...d, _idx: i }))
    .sort((a, b) => a.start - b.start || a.order - b.order)
    .map((d, i) => ({ ...d, index: i }));
}

function visibleHeightOf(pos, look, fov) {
  const d = dist3(pos, look);
  return 2 * d * Math.tan((fov * Math.PI) / 360);
}

/**
 * 解析每镜头的起幅相机（[start, end) 左闭右开区间内第一个关键帧），
 * 同时给出区间中点插值机位（中幅机位）。
 *
 * @param {object} manifest film.manifest.json 对象
 * @returns {Array<{index:number,id:string,start:number,end:number,dur:number,pos:number[],look:number[],fov:number,dist:number,visibleH:number,midPos:number[],midLook:number[],midFov:number}>}
 */
export function extractShotCameras(manifest) {
  if (!manifest || typeof manifest !== 'object') {
    throw new TypeError('manifest 必须是对象');
  }
  const keys = normalizeCameraKeys(manifest);
  const defs = normalizeShotDefs(manifest, keys);
  const fallback = { pos: [0, 1.3, 3], look: [0, 0.65, 0], fov: 30 };

  return defs.map((def) => {
    const { start, end } = def;
    const dur = Math.max(0, end - start);
    // 起幅：落在 [start, end) 左闭右开区间内的第一个关键帧
    const inside = keys.filter((k) => k.t >= start - TIME_EPS && k.t < end - TIME_EPS);
    const startCam = inside.length ? cloneCam(inside[0]) : sampleCameraAt(keys, start) ?? cloneCam({
      t: start, pos: fallback.pos, look: fallback.look, fov: fallback.fov, order: -1,
    });
    const midCam = sampleCameraAt(keys, (start + end) / 2) ?? cloneCam({
      t: (start + end) / 2, pos: startCam.pos, look: startCam.look, fov: startCam.fov, order: -1,
    });
    const dist = dist3(startCam.pos, startCam.look);
    const visibleH = visibleHeightOf(startCam.pos, startCam.look, startCam.fov);
    return {
      index: def.index,
      id: def.id,
      start,
      end,
      dur,
      pos: startCam.pos,
      look: startCam.look,
      fov: startCam.fov,
      dist,
      visibleH,
      midPos: midCam.pos,
      midLook: midCam.look,
      midFov: midCam.fov,
    };
  });
}

// ---------------------------------------------------------------------------
// 景别分类（按视场高度占比）与机位角度分类
// ---------------------------------------------------------------------------

function resolveVisibleH(cam) {
  if (!cam || typeof cam !== 'object') throw new TypeError('cam 必须是相机对象');
  if (isNum(cam.visibleH)) return cam.visibleH;
  const pos = toVec3(cam.pos, 'cam.pos');
  const look = toVec3(cam.look, 'cam.look');
  const fov = Number.isFinite(Number(cam.fov)) ? Number(cam.fov) : 30;
  if (isNum(cam.dist)) return 2 * cam.dist * Math.tan((fov * Math.PI) / 360);
  return visibleHeightOf(pos, look, fov);
}

function classifyByRatio(ratio) {
  if (ratio > 1.6) return 'wide';
  if (ratio >= 1.0) return 'medium';
  if (ratio > 0.5) return 'close';
  return 'macro';
}

/**
 * 按视场高度占比 ratio = visibleH / subjectHeight 判定景别：
 *   ratio > 1.6            -> 'wide'    远景/全景
 *   1.0 <= ratio <= 1.6    -> 'medium'  中景
 *   0.5 < ratio < 1.0      -> 'close'   近景/特写
 *   ratio <= 0.5           -> 'macro'   微距/大特写
 */
export function classifyShotSize(cam, subjectHeight = DEFAULT_SUBJECT_HEIGHT) {
  const h = Number(subjectHeight);
  if (!Number.isFinite(h) || h <= 0) throw new RangeError('subjectHeight 必须为正数');
  const ratio = resolveVisibleH(cam) / h;
  return classifyByRatio(ratio);
}

/**
 * 机位角度的结构化解析。
 * 方向向量 v = pos - look（相机相对被摄主体中心的位置）：
 *   v.y 越高 => 俯拍(high)，越低(低于主体) => 仰拍(low)，接近水平 => 平视(eye)
 *   azimuth = atan2(v.x, v.z)：0° 正面(+z)，+90° 右侧(+x)，±180° 背面(-z)，-90° 左侧(-x)
 */
export function analyzeAngle(pos, look) {
  const p = toVec3(pos, 'pos');
  const l = toVec3(look, 'look');
  const v = vecSub(p, l);
  const horiz = Math.hypot(v[0], v[2]);
  const pitchDeg = rad2deg(Math.atan2(v[1], horiz));
  let label = 'eye';
  if (pitchDeg >= HIGH_PITCH_DEG) label = 'high';
  else if (pitchDeg <= LOW_PITCH_DEG) label = 'low';
  const azimuthDeg = normAzimuth(rad2deg(Math.atan2(v[0], v[2])));
  const sectorIdx = ((Math.round(azimuthDeg / 45) % 8) + 8) % 8;
  const azimuthLabel = AZIMUTH_SECTORS[sectorIdx];
  return {
    label,
    verticalZh: ANGLE_ZH[label],
    pitchDeg: round(pitchDeg, 2),
    heightDiff: round(v[1], 4),
    horizontalDist: round(horiz, 4),
    azimuthDeg: round(azimuthDeg, 2),
    azimuthLabel,
    text: `${label} ${ANGLE_ZH[label]} / ${azimuthLabel}`,
  };
}

/** 返回机位角度标签字符串，如 "high 俯拍 / 右前方"、"eye 平视 / 正面"。 */
export function classifyAngle(pos, look) {
  return analyzeAngle(pos, look).text;
}

// ---------------------------------------------------------------------------
// suggested_camera 生成器
// ---------------------------------------------------------------------------

/**
 * 基于现有镜头相机生成一个可直接写回的合法替换相机。
 * 保持 look 不变，按需绕 look 调整方位角 / 俯仰角，并沿视线缩放距离把
 * visibleH = 2 * dist * tan(fov/2) 调到 targetRatio * subjectHeight；
 * 最后强制 pos.y >= MIN_CAMERA_Y(0.25m)，避免相机掉到地面以下穿模。
 */
function buildSuggestedCamera(cam, subjectHeight, opts = {}) {
  const look = toVec3(cam.look, 'cam.look');
  const pos0 = toVec3(cam.pos, 'cam.pos');
  const fov = clamp(Number.isFinite(Number(opts.fov)) ? Number(opts.fov) : cam.fov, 5, 120);

  let dir = vecNorm(vecSub(pos0, look));
  if (!dir) dir = [0, 0.2, 0.98];
  const azRad = Math.atan2(dir[0], dir[2]);
  const origPitchRad = Math.asin(clamp(dir[1], -1, 1));
  const pitchRad = opts.pitchDeg !== undefined && Number.isFinite(Number(opts.pitchDeg))
    ? deg2rad(clamp(Number(opts.pitchDeg), -85, 85))
    : origPitchRad;
  const az2 = azRad + deg2rad(Number.isFinite(Number(opts.azDeltaDeg)) ? Number(opts.azDeltaDeg) : 0);

  const dir2 = [
    Math.sin(az2) * Math.cos(pitchRad),
    Math.sin(pitchRad),
    Math.cos(az2) * Math.cos(pitchRad),
  ];

  let targetRatio = Number(opts.targetRatio);
  if (!Number.isFinite(targetRatio) || targetRatio <= 0) {
    targetRatio = Math.max(1e-4, (2 * vecLen(vecSub(pos0, look)) * Math.tan((fov * Math.PI) / 360)) / subjectHeight);
  }
  const targetVisibleH = targetRatio * subjectHeight;
  let distTarget = targetVisibleH / (2 * Math.tan((fov * Math.PI) / 360));
  distTarget = clamp(distTarget, 0.05, 200);

  let newPos = vecAdd(look, vecScale(dir2, distTarget));
  if (newPos[1] < MIN_CAMERA_Y) newPos[1] = MIN_CAMERA_Y;

  // 极端情况下防止相机与 look 重合
  if (dist3(newPos, look) < 0.05) {
    newPos = vecAdd(look, vecScale(dir2, 0.05));
    if (newPos[1] < MIN_CAMERA_Y) newPos[1] = MIN_CAMERA_Y;
  }

  const newDist = dist3(newPos, look);
  const newVisibleH = 2 * newDist * Math.tan((fov * Math.PI) / 360);
  const newRatio = newVisibleH / subjectHeight;
  const angleInfo = analyzeAngle(newPos, look);
  return {
    camera: {
      pos: roundVec4(newPos),
      look: roundVec4(look),
      fov: round(fov, 2),
    },
    predicted_size: classifyByRatio(newRatio),
    predicted_ratio: round(newRatio, 4),
    predicted_visibleH: round(newVisibleH, 4),
    predicted_angle: {
      label: angleInfo.label,
      text: angleInfo.text,
      pitchDeg: angleInfo.pitchDeg,
      azimuthDeg: angleInfo.azimuthDeg,
    },
  };
}

function nextSizeRatio(ratio) {
  if (ratio > 1.6) return 1.25; // wide -> medium
  if (ratio >= 1.0) return 0.75; // medium -> close
  if (ratio > 0.5) return 0.35; // close -> macro（visibleH ≈ 0.35 * subjectHeight）
  return 0.78; // macro -> close（拉远交代环境）
}

function alternateRatios(size) {
  switch (size) {
    case 'wide': return [1.25, 0.35, 0.75];
    case 'medium': return [0.35, 2.1, 0.8];
    case 'close': return [2.1, 0.35, 1.25];
    case 'macro': return [1.25, 0.8, 2.1];
    default: return [1.2, 0.35];
  }
}

function bridgeRatio(a, b) {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  if (lo <= 0) return b;
  const geo = Math.sqrt(lo * hi);
  if (hi / lo <= 2.6) return geo;
  return lo * 2.6; // 把后一个镜头拉到距前镜头 2.6 倍以内
}

// ---------------------------------------------------------------------------
// 审计主流程
// ---------------------------------------------------------------------------

/**
 * 镜头语言与伪切镜审计。
 *
 * @param {object} manifest film.manifest.json
 * @param {{subjectHeight?: number}} options
 * @returns {object} report
 */
export function auditShotLanguage(manifest, options = {}) {
  const subjectHeight = Number.isFinite(Number(options?.subjectHeight)) && Number(options.subjectHeight) > 0
    ? Number(options.subjectHeight)
    : DEFAULT_SUBJECT_HEIGHT;

  const cams = extractShotCameras(manifest);
  const n = cams.length;

  const shots = cams.map((cam) => {
    const rawRatio = cam.visibleH / subjectHeight;
    const shotSize = classifyByRatio(rawRatio);
    const angleInfo = analyzeAngle(cam.pos, cam.look);
    return {
      ...cam,
      rawRatio,
      shotSize,
      angleInfo,
    };
  });

  const cuts = [];
  const redundantCuts = [];
  const issues = [];
  const suggestions = [];

  for (let i = 1; i < shots.length; i += 1) {
    const a = shots[i - 1];
    const b = shots[i];
    const posDist = dist3(a.pos, b.pos);
    const dirA = vecNorm(vecSub(a.pos, a.look));
    const dirB = vecNorm(vecSub(b.pos, b.look));
    let angleDeg = 0;
    if (dirA && dirB) {
      angleDeg = rad2deg(Math.acos(clamp(dot(dirA, dirB), -1, 1)));
    }
    const fovDelta = Math.abs(b.fov - a.fov);
    const sizeSame = a.shotSize === b.shotSize;
    const redundant = sizeSame
      && (posDist < REDUNDANT_POS_DIST || angleDeg < REDUNDANT_ANGLE_DEG)
      && fovDelta < REDUNDANT_FOV_DELTA;

    const cut = {
      cut_index: i - 1,
      from_index: a.index,
      to_index: b.index,
      from_id: a.id,
      to_id: b.id,
      posDist: round(posDist, 4),
      angleDeg: round(angleDeg, 2),
      fovDelta: round(fovDelta, 2),
      from_size: a.shotSize,
      to_size: b.shotSize,
      redundant,
    };
    cuts.push(cut);

    if (redundant) {
      const reason = `相邻镜头 ${a.index}→${b.index} 景别同为 ${b.shotSize}（${SIZE_ZH[b.shotSize]}），`
        + `机位位移仅 ${cut.posDist}m、方向夹角 ${cut.angleDeg}°、焦距差 ${cut.fovDelta}°，`
        + '景别/机位角度/焦距均无有效推进，属于伪切镜（无效重复镜头）。';
      redundantCuts.push({ ...cut, reason });
      issues.push({
        type: 'redundant_cut',
        severity: 'error',
        shots: [a.index, b.index],
        message: reason,
        data: {
          posDist: cut.posDist,
          angleDeg: cut.angleDeg,
          fovDelta: cut.fovDelta,
          shotSize: b.shotSize,
        },
      });

      const targetRatio = nextSizeRatio(a.rawRatio);
      const azDelta = b.index % 2 === 1 ? 28 : -28;
      const built = buildSuggestedCamera(b, subjectHeight, { targetRatio, azDeltaDeg: azDelta });
      suggestions.push({
        shot_index: b.index,
        issue_type: 'redundant_cut',
        reason: `镜头 ${b.index}(${b.id}) 与镜头 ${a.index}(${a.id}) 构成伪切镜；`
          + `建议改为 ${built.predicted_size}（${SIZE_ZH[built.predicted_size]}，visibleH≈${built.predicted_visibleH}m，`
          + `占比 ${built.predicted_ratio}），并把机位绕主体水平侧移 ${azDelta}° 改变方位角。`,
        suggested_camera: built.camera,
        expected: {
          shotSize: built.predicted_size,
          ratio: built.predicted_ratio,
          visibleH: built.predicted_visibleH,
          angle: built.predicted_angle,
        },
      });
    }

    // 相邻景别跨度过大：容易形成跳切/PPT 式展示
    const loR = Math.min(a.rawRatio, b.rawRatio);
    const hiR = Math.max(a.rawRatio, b.rawRatio);
    const factor = loR > 0 ? hiR / loR : Infinity;
    if (factor >= SIZE_JUMP_FACTOR) {
      const reason = `相邻镜头 ${a.index}→${b.index} 景别跨度过大：`
        + `${a.shotSize}(${round(a.rawRatio, 3)}) → ${b.shotSize}(${round(b.rawRatio, 3)})，`
        + `视场占比相差 ${round(factor, 2)} 倍，缺少过渡景别，容易产生跳切/ PPT 式切换。`;
      issues.push({
        type: 'size_jump',
        severity: 'warning',
        shots: [a.index, b.index],
        message: reason,
        data: { fromRatio: round(a.rawRatio, 4), toRatio: round(b.rawRatio, 4), factor: round(factor, 2) },
      });
      const targetRatio = bridgeRatio(a.rawRatio, b.rawRatio);
      const built = buildSuggestedCamera(b, subjectHeight, { targetRatio, azDeltaDeg: 0 });
      suggestions.push({
        shot_index: b.index,
        issue_type: 'size_jump',
        reason: `镜头 ${b.index}(${b.id}) 与前一镜头景别跨度 ${round(factor, 2)} 倍（${a.shotSize}→${b.shotSize}）；`
          + `建议把机位${targetRatio > b.rawRatio ? '推远（拉远）' : '拉近（推近）'}到 ${built.predicted_size}`
          + `（${SIZE_ZH[built.predicted_size]}，visibleH≈${built.predicted_visibleH}m，占比 ${built.predicted_ratio}），作为过渡景别。`,
        suggested_camera: built.camera,
        expected: {
          shotSize: built.predicted_size,
          ratio: built.predicted_ratio,
          visibleH: built.predicted_visibleH,
          angle: built.predicted_angle,
        },
      });
    }
  }

  // 景别分布
  const size_distribution = { wide: 0, medium: 0, close: 0, macro: 0 };
  for (const s of shots) size_distribution[s.shotSize] += 1;
  const dominantSize = n > 0
    ? SIZE_CLASSES.reduce((best, c) => (size_distribution[c] > size_distribution[best] ? c : best), SIZE_CLASSES[0])
    : null;
  const dominantSizeCount = dominantSize ? size_distribution[dominantSize] : 0;
  const size_coverage_ratio = n > 0 ? dominantSizeCount / n : 0;

  // 景别单调 tell 1：全片 >=80% 镜头同属一个景别
  if (n >= 2 && size_coverage_ratio >= MONOTONE_SHARE) {
    const sharePct = round(size_coverage_ratio * 100, 1);
    const reason = `全片 ${dominantSizeCount}/${n}（${sharePct}%）镜头同为 ${dominantSize}（${SIZE_ZH[dominantSize]}），`
      + '景别单调重复，如同 PPT 轮播。';
    issues.push({
      type: 'monotone_shot_size',
      severity: 'error',
      shots: shots.map((s) => s.index),
      message: reason,
      data: { dominantSize, dominantCount: dominantSizeCount, share: round(size_coverage_ratio, 4) },
    });
    const dominantShots = shots.filter((s) => s.shotSize === dominantSize);
    const toChange = dominantShots.slice(1).filter((_, k) => k % 2 === 0);
    const cycle = alternateRatios(dominantSize);
    toChange.forEach((s, k) => {
      const targetRatio = cycle[k % cycle.length];
      const azDelta = s.index % 2 === 1 ? 18 : -18;
      const built = buildSuggestedCamera(s, subjectHeight, { targetRatio, azDeltaDeg: azDelta });
      suggestions.push({
        shot_index: s.index,
        issue_type: 'monotone_shot_size',
        reason: `全片景别单调（${sharePct}% 为 ${dominantSize}）；建议把镜头 ${s.index}(${s.id}) 改为 `
          + `${built.predicted_size}（${SIZE_ZH[built.predicted_size]}，visibleH≈${built.predicted_visibleH}m，`
          + `占比 ${built.predicted_ratio}）并侧移机位 ${azDelta}°，制造景别推进。`,
        suggested_camera: built.camera,
        expected: {
          shotSize: built.predicted_size,
          ratio: built.predicted_ratio,
          visibleH: built.predicted_visibleH,
          angle: built.predicted_angle,
        },
      });
    });
  }

  // 景别单调 tell 2：全片没有 macro / close 细节镜头
  if (n > 0 && size_distribution.macro === 0 && size_distribution.close === 0) {
    const reason = '全片没有 macro/close 细节镜头（视场占比均 > 1.0），缺少材质与局部细节的推进。';
    issues.push({
      type: 'missing_detail_shot',
      severity: 'error',
      shots: shots.map((s) => s.index),
      message: reason,
      data: { size_distribution: { ...size_distribution } },
    });
    let targetShot = shots[0];
    for (const s of shots) {
      if (s.rawRatio < targetShot.rawRatio) targetShot = s;
    }
    const built = buildSuggestedCamera(targetShot, subjectHeight, { targetRatio: 0.35, azDeltaDeg: 12 });
    suggestions.push({
      shot_index: targetShot.index,
      issue_type: 'missing_detail_shot',
      reason: `全片缺少细节镜头；建议把最接近主体中心的镜头 ${targetShot.index}(${targetShot.id}) 拉近为微距`
        + `（visibleH≈0.35×主体高度=${round(built.predicted_visibleH, 3)}m，预期 ${built.predicted_size}）。`,
      suggested_camera: built.camera,
      expected: {
        shotSize: built.predicted_size,
        ratio: built.predicted_ratio,
        visibleH: built.predicted_visibleH,
        angle: built.predicted_angle,
      },
    });
  }

  // 机位角度单调 tell：>=80% 镜头使用同一俯仰角度（如全是平视 tourist 机位）
  const angle_distribution = { high: 0, low: 0, eye: 0 };
  for (const s of shots) angle_distribution[s.angleInfo.label] += 1;
  const angleLabels = ['high', 'low', 'eye'];
  const dominantAngle = n > 0
    ? angleLabels.reduce((best, c) => (angle_distribution[c] > angle_distribution[best] ? c : best), angleLabels[0])
    : null;
  const dominantAngleCount = dominantAngle ? angle_distribution[dominantAngle] : 0;
  const angleShare = n > 0 ? dominantAngleCount / n : 0;
  if (n >= 3 && angleShare >= MONOTONE_SHARE) {
    const sharePct = round(angleShare * 100, 1);
    const reason = `全片 ${dominantAngleCount}/${n}（${sharePct}%）镜头机位同为 ${dominantAngle}`
      + `（${ANGLE_ZH[dominantAngle]}），高度角度缺乏变化，画面像同一机位 PPT 展示。`;
    issues.push({
      type: 'monotone_camera_angle',
      severity: 'warning',
      shots: shots.filter((s) => s.angleInfo.label === dominantAngle).map((s) => s.index),
      message: reason,
      data: { dominantAngle, dominantCount: dominantAngleCount, share: round(angleShare, 4) },
    });
    const dominantAngleShots = shots.filter((s) => s.angleInfo.label === dominantAngle);
    const toChange = dominantAngleShots.slice(1).filter((_, k) => k % 2 === 0);
    toChange.forEach((s, k) => {
      const candidates = s.index % 2 === 1 ? [-18, 26, 32] : [24, -16, 30];
      let built = null;
      for (const pitchDeg of candidates) {
        const b = buildSuggestedCamera(s, subjectHeight, {
          targetRatio: s.rawRatio,
          pitchDeg,
          azDeltaDeg: s.index % 2 === 1 ? 10 : -10,
        });
        if (b.predicted_angle.label !== dominantAngle) {
          built = b;
          break;
        }
      }
      if (!built) {
        built = buildSuggestedCamera(s, subjectHeight, { targetRatio: s.rawRatio, pitchDeg: 26 });
      }
      suggestions.push({
        shot_index: s.index,
        issue_type: 'monotone_camera_angle',
        reason: `全片 ${sharePct}% 镜头为 ${dominantAngle}（${ANGLE_ZH[dominantAngle]}）机位；`
          + `建议把镜头 ${s.index}(${s.id}) 改为 ${built.predicted_angle.label}（${ANGLE_ZH[built.predicted_angle.label]}，`
          + `俯仰角 ${built.predicted_angle.pitchDeg}°）角度，保持 ${built.predicted_size} 景别不变。`,
        suggested_camera: built.camera,
        expected: {
          shotSize: built.predicted_size,
          ratio: built.predicted_ratio,
          visibleH: built.predicted_visibleH,
          angle: built.predicted_angle,
        },
      });
    });
  }

  // 镜头清单汇总
  const redundantTargets = new Set(redundantCuts.map((c) => c.to_index));
  const cutByToIndex = new Map(cuts.map((c) => [c.to_index, c]));

  const shots_summary = shots.map((s) => {
    const change = cutByToIndex.get(s.index);
    return {
      index: s.index,
      id: s.id,
      start: round(s.start, 3),
      end: round(s.end, 3),
      dur: round(s.dur, 3),
      pos: roundVec4(s.pos),
      look: roundVec4(s.look),
      fov: round(s.fov, 2),
      dist: round(s.dist, 4),
      visibleH: round(s.visibleH, 4),
      sizeRatio: round(s.rawRatio, 4),
      shotSize: s.shotSize,
      shotSizeZh: SIZE_ZH[s.shotSize],
      angle: s.angleInfo.text,
      angleDetail: {
        label: s.angleInfo.label,
        verticalZh: s.angleInfo.verticalZh,
        pitchDeg: s.angleInfo.pitchDeg,
        azimuthDeg: s.angleInfo.azimuthDeg,
        azimuthLabel: s.angleInfo.azimuthLabel,
      },
      mid: {
        pos: roundVec4(s.midPos),
        look: roundVec4(s.midLook),
        fov: round(s.midFov, 2),
      },
      is_redundant_cut: redundantTargets.has(s.index),
      changes_from_prev: change
        ? {
            posDist: change.posDist,
            angleDeg: change.angleDeg,
            fovDelta: change.fovDelta,
            redundant: change.redundant,
          }
        : null,
    };
  });

  const errorCount = issues.filter((it) => it.severity === 'error').length;
  const warningCount = issues.filter((it) => it.severity === 'warning').length;
  const pass = issues.length === 0;

  const report = {
    pass,
    film: {
      id: manifest?.id ?? null,
      title: manifest?.title ?? null,
      fps: manifest?.fps ?? null,
      duration: manifest?.duration ?? null,
      shot_count: n,
      subject_height: subjectHeight,
    },
    subject_height: subjectHeight,
    redundant_cuts: redundantCuts,
    cuts,
    shots_summary,
    size_distribution,
    size_coverage_ratio: round(size_coverage_ratio, 4),
    size_diversity_ratio: round(n > 0 ? new Set(shots.map((s) => s.shotSize)).size / SIZE_CLASSES.length : 0, 4),
    angle_distribution,
    issues,
    suggestions,
    counts: { error: errorCount, warning: warningCount, issue_total: issues.length, suggestion_total: suggestions.length },
    summary_md: '',
  };

  report.summary_md = renderSummaryMd(report);
  return report;
}

// ---------------------------------------------------------------------------
// Markdown 报告
// ---------------------------------------------------------------------------

function fmtVec(v) {
  return JSON.stringify(v);
}

function renderSummaryMd(report) {
  const lines = [];
  const film = report.film || {};
  const n = film.shot_count ?? report.shots_summary.length;
  const errCount = report.counts?.error ?? report.issues.filter((i) => i.severity === 'error').length;
  const warnCount = report.counts?.warning ?? report.issues.filter((i) => i.severity === 'warning').length;

  lines.push('# 镜头语言与伪切镜审计报告');
  lines.push('');
  lines.push(`- 影片：${film.id ? `\`${film.id}\`` : '（未知）'}${film.title ? ` — ${film.title}` : ''}`);
  lines.push(`- 主体高度 subjectHeight：${report.subject_height} m｜镜头数：${n}${film.fps ? `｜FPS：${film.fps}` : ''}`);
  lines.push(`- 结论：**${report.pass ? '通过' : '不通过'}**（问题 ${report.issues.length} 条：error ${errCount} / warning ${warnCount}；建议 ${report.suggestions.length} 条）`);
  const dist = report.size_distribution;
  const coveredClasses = SIZE_CLASSES.filter((c) => dist[c] > 0).length;
  lines.push(`- 景别分布：wide×${dist.wide}、medium×${dist.medium}、close×${dist.close}、macro×${dist.macro}（主景别占比 ${(report.size_coverage_ratio * 100).toFixed(1)}%，景别覆盖 ${coveredClasses}/${SIZE_CLASSES.length} 类）`);
  lines.push('');

  lines.push('## 镜头清单');
  lines.push('');
  lines.push('| # | 镜头ID | 起止(s) | 景别 | 视场占比(visibleH/主体) | 机位角度 | pos | look | fov | 伪切镜 |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|');
  for (const s of report.shots_summary) {
    lines.push(
      `| ${s.index} | ${s.id} | ${s.start.toFixed(3)}–${s.end.toFixed(3)} | ${s.shotSize} ${s.shotSizeZh} | `
      + `${s.sizeRatio.toFixed(3)} (${s.visibleH.toFixed(3)}m) | ${s.angle} | ${fmtVec(s.pos)} | ${fmtVec(s.look)} | ${s.fov} | ${s.is_redundant_cut ? '**是**' : '否'} |`,
    );
  }
  lines.push('');

  lines.push('## 相邻镜头变化量');
  lines.push('');
  lines.push('| 切点 | posDist(m) | angleDeg(°) | fovDelta(°) | 景别 | 判定 |');
  lines.push('|---|---|---|---|---|---|');
  for (const c of report.cuts) {
    lines.push(
      `| ${c.from_index}→${c.to_index} | ${c.posDist.toFixed(3)} | ${c.angleDeg.toFixed(2)} | ${c.fovDelta.toFixed(2)} | `
      + `${c.from_size}→${c.to_size} | ${c.redundant ? '**伪切镜 redundant_cut**' : '正常推进'} |`,
    );
  }
  lines.push('');

  lines.push('## 问题清单');
  lines.push('');
  if (!report.issues.length) {
    lines.push('- 无');
  } else {
    report.issues.forEach((it, i) => {
      lines.push(`${i + 1}. **[${it.severity}] ${it.type}**（镜头 ${Array.isArray(it.shots) ? it.shots.join(', ') : '-'}）— ${it.message}`);
    });
  }
  lines.push('');

  lines.push('## 建议替换机位（suggested_camera）');
  lines.push('');
  if (!report.suggestions.length) {
    lines.push('- 无');
  } else {
    report.suggestions.forEach((sg, i) => {
      const cam = sg.suggested_camera;
      const ex = sg.expected || {};
      lines.push(`### ${i + 1}. 镜头 ${sg.shot_index} — ${sg.issue_type}`);
      lines.push('');
      lines.push(`- 原因：${sg.reason}`);
      lines.push(`- \`pos\`: ${fmtVec(cam.pos)}`);
      lines.push(`- \`look\`: ${fmtVec(cam.look)}`);
      lines.push(`- \`fov\`: ${cam.fov}`);
      if (ex.shotSize) {
        lines.push(`- 预期：景别 ${ex.shotSize}（${SIZE_ZH[ex.shotSize] || ''}），视场占比 ${ex.ratio}，可见高度 ${ex.visibleH}m，机位角度 ${ex.angle?.text || ''}`);
      }
      lines.push('');
    });
  }

  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    if (a === '--help') {
      out.help = true;
      continue;
    }
    const eq = a.indexOf('=');
    if (eq !== -1) {
      out[a.slice(2, eq)] = a.slice(eq + 1);
    } else {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        out[key] = next;
        i += 1;
      } else {
        out[key] = true;
      }
    }
  }
  return out;
}

/**
 * CLI 入口（可在测试中直接调用）。
 * @returns {number} 退出码
 */
export function runCli(argv = process.argv.slice(2), cwd = process.cwd()) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log('用法: node shot_language_audit.mjs --manifest <path> [--subject-height 1.3] [--out <report.json>] [--md <report.md>]');
    return 0;
  }
  if (!args.manifest || args.manifest === true) {
    console.error('缺少 --manifest <path>');
    console.error('用法: node shot_language_audit.mjs --manifest <path> [--subject-height 1.3] [--out <report.json>] [--md <report.md>]');
    return 1;
  }
  const manifestPath = path.resolve(cwd, String(args.manifest));
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  let subjectHeight = DEFAULT_SUBJECT_HEIGHT;
  const shRaw = args['subject-height'] !== undefined ? args['subject-height'] : args.subjectHeight;
  if (shRaw !== undefined && Number.isFinite(Number(shRaw)) && Number(shRaw) > 0) {
    subjectHeight = Number(shRaw);
  }

  const report = auditShotLanguage(manifest, { subjectHeight });

  const outArg = args.out && args.out !== true ? String(args.out) : 'sample_shot_language_report.json';
  const outPath = path.resolve(cwd, outArg);
  let mdPath;
  if (args.md && args.md !== true) {
    mdPath = path.resolve(cwd, String(args.md));
  } else {
    mdPath = /\.json$/i.test(outPath) ? outPath.replace(/\.json$/i, '.md') : `${outPath}.md`;
  }

  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  fs.writeFileSync(mdPath, report.summary_md, 'utf8');

  console.log(`[shot_language_audit] pass=${report.pass} shots=${report.shots_summary.length} `
    + `redundant_cuts=${report.redundant_cuts.length} issues=${report.issues.length} suggestions=${report.suggestions.length}`);
  console.log(`[shot_language_audit] JSON: ${outPath}`);
  console.log(`[shot_language_audit] MD:   ${mdPath}`);
  return 0;
}

const invokedDirectly = (() => {
  try {
    return Boolean(process.argv[1]) && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
  } catch {
    return false;
  }
})();

if (invokedDirectly) {
  try {
    process.exitCode = runCli(process.argv.slice(2), process.cwd());
  } catch (err) {
    console.error(`[shot_language_audit] 失败: ${err?.stack || err}`);
    process.exitCode = 1;
  }
}
