/**
 * @file 剪辑节奏与细节镜头切分导演（edit_rhythm_director.mjs）。
 *
 * 目标：治好「PPT 展示感」——把 8 秒一镜到底的慢推长镜头，切成一串 2~4 秒的
 * 细节跳切镜头组（全景定调 → 微距局部 → 侧向中近景 → 近景收束），并在切点处
 * 真正做到「硬切跳机位」。
 *
 * 关键实现依据（已实读 FunctionForge-Video 源码，不是猜的）：
 * - engine/modules/camera.js 的 cameraAt(keys, t)：先在关键帧数组里找第一个
 *   满足 t >= keys[i].t && t <= keys[i+1].t 的区间，再用 easeInOutCubic 在该区间
 *   内插值；t 超出末尾时退化到最后一对关键帧。注意它是按 t 线性扫描第一个命中
 *   区间，因此同一时刻出现两组不同 pos 会直接导致插值混乱。
 * - 该模块的相机轨字段名是 t / pos / look / fov（timeline.camera）；
 *   keyPos 是 story3d 灯光轨（layers[].params.keyPos，形如 [[t,[x,y,z]],...]），
 *   不是相机字段，不能当相机别名用。
 * - 字幕 cue 的真实字段名是 at / until / text（engine/modules/hud.js 里的
 *   CUES: cue.at / cue.until / cue.text），并非 start / end。
 *
 * 硬切布点法（本模块采用，且被测试实测验证）：
 *   切点 c 处放两个关键帧 —— t = c - 1/fps 用前一机位尾态，t = c 用后一机位首帧。
 *   由于 cameraAt 命中的是第一个区间，t = c - 2/fps 仍落在前一机位自己的区间里
 *   （关键帧序列为 ... (segStart, 前机位) (c - 1/fps, 前机位尾态) (c, 后机位) ...），
 *   画面在 cut-2/fps 到 cut-1/fps 之间只有段内微动，c 那一帧直接换成新机位，
 *   跳切在一帧内完成，不会提前插值漂移。
 *
 * 纯 ESM、零 npm 依赖、纯函数（不改入参），CLI 不覆盖原 manifest。
 */

import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 导演模块版本号。 */
export const DIRECTOR_VERSION = 'edit_rhythm_director@1.0.0';
/** 默认帧率（FunctionForge manifest 的 fps 字段同值）。 */
export const DEFAULT_FPS = 30;
/** 默认「长镜头」阈值：超过即认为像幻灯片停留。 */
export const DEFAULT_LONG_SHOT_SEC = 4.5;
/** 细节跳切的最短单镜时长。 */
export const DEFAULT_MIN_CUT_SEC = 2;
/** 细节跳切的最长单镜时长。 */
export const DEFAULT_MAX_CUT_SEC = 4;
/** 单个原镜头最多切成几段（细节跳切组设计上限）。 */
export const DEFAULT_MAX_SHOTS_PER_SHOT = 4;
/** 硬切前置关键帧的帧数：t = cut - 1/fps 放前一机位。 */
export const HARD_CUT_LEAD_FRAMES = 1;
/** Windows 子进程隐藏黑框标志（CREATE_NO_WINDOW）。 */
export const HIDE_WINDOW_FLAG = 0x08000000;

const EPS = 1e-6;
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

/** camera.js 在无关键帧时的兜底机位。 */
const FALLBACK_CAMERA = Object.freeze({ pos: [0, 2, 6], look: [0, 0, 0], fov: 40 });

/** 阶段机位元信息：每个细节镜看的是哪一块。 */
const STAGE_META = {
  wide: { label: '全景定调', intent: '先用原视角交代器型全貌与釉色基调，让观众知道这是哪件器物' },
  macro: { label: '微距局部', intent: '贴身微距拍口沿/肩颈转折，开片、积釉与高光细节占满画面' },
  side: { label: '侧向中近景', intent: '侧向拉开半步，用转折高光交代肩线与器身弧线，换一个视线角度' },
  near: { label: '主体近景', intent: '回到主体近景收住视线，给一个干净的落幅' },
};

// ---------------------------------------------------------------------------
// 基础数学 / 相机采样（cameraAt 是 engine/modules/camera.js 的逐行移植）
// ---------------------------------------------------------------------------

/**
 * 夹到 0..1。
 * @param {number} x 值。
 * @returns {number} 0..1。
 */
export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * 线性插值。
 * @param {number} a 起点。
 * @param {number} b 终点。
 * @param {number} k 混合系数。
 * @returns {number} 插值结果。
 */
export const lerp = (a, b, k) => a + (b - a) * k;

/**
 * Cubic ease-in-out（与 camera.js 完全一致）。
 * @param {number} k 原始进度。
 * @returns {number} 缓动结果。
 */
export function easeInOutCubic(k) {
  const x = clamp01(k);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/**
 * 在某一时刻采样相机机位。
 * 逐行移植 engine/modules/camera.js 的 cameraAt：第一个命中区间 + easeInOutCubic。
 * @param {Array<{t:number,pos:number[],look:number[],fov:number}>} keys 关键帧。
 * @param {number} t 时间（秒）。
 * @returns {{pos:number[],look:number[],fov:number}} 机位。
 */
export function cameraAt(keys, t) {
  if (!keys || !keys.length) return { pos: FALLBACK_CAMERA.pos.slice(), look: FALLBACK_CAMERA.look.slice(), fov: FALLBACK_CAMERA.fov };
  let index = 0;
  for (let i = 0; i < keys.length - 1; i += 1) {
    if (t >= keys[i].t && t <= keys[i + 1].t) {
      index = i;
      break;
    }
    if (t > keys[keys.length - 1].t) index = keys.length - 2;
  }
  const a = keys[index];
  const b = keys[index + 1] || a;
  const k = easeInOutCubic((t - a.t) / ((b.t - a.t) || 1));
  return {
    pos: [lerp(a.pos[0], b.pos[0], k), lerp(a.pos[1], b.pos[1], k), lerp(a.pos[2], b.pos[2], k)],
    look: [lerp(a.look[0], b.look[0], k), lerp(a.look[1], b.look[1], k), lerp(a.look[2], b.look[2], k)],
    fov: lerp(a.fov, b.fov, k),
  };
}

/**
 * 三维距离。
 * @param {number[]} a 点。
 * @param {number[]} b 点。
 * @returns {number} 距离。
 */
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * 数值夹取。
 * @param {number} v 值。
 * @param {number} lo 下限。
 * @param {number} hi 上限。
 * @returns {number} 夹取结果。
 */
const clampNum = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/**
 * 平均值。
 * @param {number[]} list 数字数组。
 * @returns {number} 平均值（空数组为 0）。
 */
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);

/**
 * 对齐到 1/fps 整数倍帧格。
 * @param {number} t 时间。
 * @param {number} fps 帧率。
 * @returns {number} 帧格时间。
 */
export const snapToFrame = (t, fps) => Math.round(t * fps) / fps;

/**
 * 深拷贝（结构化克隆，兜底 JSON）。
 * @param {*} value 任意可序列化值。
 * @returns {*} 拷贝。
 */
export function deepClone(value) {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

// ---------------------------------------------------------------------------
// manifest 读取：shots 时间轴 + 相机轨 + 字幕 cues
// ---------------------------------------------------------------------------

/**
 * 读取镜头时间轴，兼容 shots[].start/end 与 shots[].dur 两种写法。
 * 缺 start/end 时按 dur 累加推算。
 * @param {object} manifest 影片 manifest。
 * @returns {Array<{index:number,id:string,start:number,end:number,dur:number,raw:object}>} 镜头行。
 */
export function readShotTimeline(manifest) {
  const shots = Array.isArray(manifest?.shots) ? manifest.shots : [];
  const rows = [];
  let cursor = 0;
  shots.forEach((raw, index) => {
    const hasRange = Number.isFinite(raw?.start) && Number.isFinite(raw?.end);
    const hasDur = Number.isFinite(raw?.dur);
    let start;
    let end;
    if (hasRange) {
      start = raw.start;
      end = raw.end;
    } else if (hasDur) {
      start = cursor;
      end = cursor + raw.dur;
    } else {
      start = cursor;
      end = cursor;
    }
    rows.push({ index, id: raw?.id ?? 'sh_' + index, start, end, dur: Math.max(0, end - start), raw: raw || {} });
    cursor = end;
  });
  return rows;
}

/**
 * 读取 timeline.camera 轨道（只认 t / pos / look / fov，camera.js 的真实字段）。
 * @param {object} manifest 影片 manifest。
 * @returns {Array<{t:number,pos:number[],look:number[],fov:number}>} 排序去重后的关键帧。
 */
export function readCameraTrack(manifest) {
  const raw = Array.isArray(manifest?.timeline?.camera) ? manifest.timeline.camera : [];
  const keys = raw
    .filter((k) => k && Number.isFinite(k.t) && Array.isArray(k.pos) && Array.isArray(k.look) && Number.isFinite(k.fov))
    .map((k) => ({ t: k.t, pos: [k.pos[0], k.pos[1], k.pos[2]], look: [k.look[0], k.look[1], k.look[2]], fov: k.fov }))
    .sort((a, b) => a.t - b.t);
  const dedup = [];
  for (const k of keys) {
    const tail = dedup[dedup.length - 1];
    if (tail && Math.abs(tail.t - k.t) < 1e-9) dedup[dedup.length - 1] = k;
    else dedup.push(k);
  }
  return dedup;
}

/**
 * 归一化字幕 cue（hud.js 真实字段是 at/until/text；也兼容 start/end 写法）。
 * @param {*} cue 原始 cue。
 * @returns {{text:string,start:number,end:number}|null} 归一化结果。
 */
function normalizeCue(cue) {
  if (!cue) return null;
  const start = Number.isFinite(cue.at) ? cue.at : (Number.isFinite(cue.start) ? cue.start : null);
  const end = Number.isFinite(cue.until) ? cue.until : (Number.isFinite(cue.end) ? cue.end : start);
  if (start === null || end === null) return null;
  return { text: String(cue.text ?? ''), start, end: Math.max(start, end) };
}

/**
 * 汇集字幕分句：options.cues → manifest.cues → timeline.cues → hud 层 cues → shots[].captions。
 * @param {object} manifest 影片 manifest。
 * @param {object} options 选项（cues）。
 * @returns {Array<{text:string,start:number,end:number}>} cue 列表。
 */
export function collectCues(manifest, options = {}) {
  const buckets = [];
  if (Array.isArray(options.cues)) buckets.push(options.cues);
  if (Array.isArray(manifest?.cues)) buckets.push(manifest.cues);
  if (Array.isArray(manifest?.timeline?.cues)) buckets.push(manifest.timeline.cues);
  for (const layer of Array.isArray(manifest?.layers) ? manifest.layers : []) {
    if (layer && (layer.type === 'hud' || layer.type === 'subtitle' || layer.type === 'caption')) {
      if (Array.isArray(layer.cues)) buckets.push(layer.cues);
      if (Array.isArray(layer.params?.cues)) buckets.push(layer.params.cues);
    }
  }
  for (const shot of Array.isArray(manifest?.shots) ? manifest.shots : []) {
    if (Array.isArray(shot?.captions) && shot.captions.length) buckets.push(shot.captions);
  }
  const out = [];
  for (const bucket of buckets) {
    for (const cue of bucket) {
      const norm = normalizeCue(cue);
      if (norm && norm.end - norm.start > 1e-6) out.push(norm);
    }
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}

/**
 * 单个镜头区间内的相机运动量（用于识别「一镜慢推」）。
 * @param {Array<object>} keys 相机轨。
 * @param {number} start 镜头起点。
 * @param {number} end 镜头终点。
 * @param {number} fps 帧率。
 * @returns {object} 运动量统计。
 */
export function cameraTravel(keys, start, end, fps) {
  const a = cameraAt(keys, start);
  const b = cameraAt(keys, end);
  const inner = keys.filter((k) => k.t > start + 1e-9 && k.t < end - 1e-9);
  let internalHardCuts = 0;
  for (let i = 1; i < inner.length; i += 1) {
    const dt = inner[i].t - inner[i - 1].t;
    if (dt <= (1.5 / fps) + EPS && dist3(inner[i].pos, inner[i - 1].pos) > 0.15) internalHardCuts += 1;
  }
  return {
    posDelta: dist3(a.pos, b.pos),
    lookDelta: dist3(a.look, b.look),
    fovDelta: Math.abs(b.fov - a.fov),
    keyCount: inner.length,
    internalHardCuts,
    startPose: a,
    endPose: b,
  };
}

// ---------------------------------------------------------------------------
// analyzeEditRhythm
// ---------------------------------------------------------------------------

/**
 * 审计剪辑节奏：找出偏长的长镜头、像静止图的镜头，并指出「单镜头内部长推拉、无切点」问题。
 * @param {object} manifest 影片 manifest（只读）。
 * @param {object} [options] 选项：longShotThresholdSec / fps / slowTravelSec / staticTravelSec。
 * @returns {object} 审计报告。
 */
export function analyzeEditRhythm(manifest, options = {}) {
  const fps = Number.isFinite(options.fps) ? options.fps : (Number.isFinite(manifest?.fps) ? manifest.fps : DEFAULT_FPS);
  const rows = readShotTimeline(manifest);
  const keys = readCameraTrack(manifest);
  const threshold = Number.isFinite(options.longShotThresholdSec) ? options.longShotThresholdSec : DEFAULT_LONG_SHOT_SEC;
  const slowTravel = Number.isFinite(options.slowTravelSec) ? options.slowTravelSec : 0.6;
  const staticTravel = Number.isFinite(options.staticTravelSec) ? options.staticTravelSec : 0.12;
  const duration = Number.isFinite(manifest?.duration) ? manifest.duration : (rows.length ? rows[rows.length - 1].end : 0);

  const shots = rows.map((row) => {
    const travel = cameraTravel(keys, row.start, row.end, fps);
    return {
      index: row.index,
      id: row.id,
      start: row.start,
      end: row.end,
      dur: row.dur,
      title: row.raw.title,
      intent: row.raw.intent,
      posDelta: travel.posDelta,
      lookDelta: travel.lookDelta,
      fovDelta: travel.fovDelta,
      keyCount: travel.keyCount,
      internalHardCuts: travel.internalHardCuts,
      cutless: travel.internalHardCuts === 0,
    };
  });

  const longShots = shots
    .filter((s) => s.dur > threshold + EPS)
    .map((s) => ({
      index: s.index,
      id: s.id,
      start: s.start,
      end: s.end,
      dur: s.dur,
      reason:
        '镜头时长 ' + s.dur.toFixed(2) + 's 超过阈值 ' + threshold.toFixed(2) + 's，内部 ' +
        s.internalHardCuts + ' 个切点，相机位移 ' + s.posDelta.toFixed(2) + 'm / fov 变化 ' +
        s.fovDelta.toFixed(1) + '°，一镜一路推拉 = 幻灯片式缓慢放大',
      posDelta: s.posDelta,
      fovDelta: s.fovDelta,
      cutless: s.cutless,
    }));

  const staticSceneShots = shots
    .filter((s) => s.posDelta < staticTravel && Math.abs(s.fovDelta) < 1.5)
    .map((s) => ({
      index: s.index,
      id: s.id,
      start: s.start,
      end: s.end,
      dur: s.dur,
      reason: '镜头内部相机位移仅 ' + s.posDelta.toFixed(3) + 'm，等于一张静止图停留 ' + s.dur.toFixed(2) + 's',
      posDelta: s.posDelta,
      fovDelta: s.fovDelta,
    }));

  const avgDur = mean(shots.map((s) => s.dur));
  const issues = [];
  if (shots.length < 6 || avgDur > threshold * 0.6) {
    issues.push({
      code: 'slow-rhythm',
      level: 'warn',
      message: '全片 ' + shots.length + ' 个镜头、平均 ' + avgDur.toFixed(2) + 's/镜，切点太稀，观感像 PPT 逐页展示',
      shotCount: shots.length,
      avgDur,
    });
  }
  for (const s of shots) {
    if (s.dur > threshold + EPS) {
      issues.push({
        code: 'long-shot',
        level: 'warn',
        shotIndex: s.index,
        shotId: s.id,
        message: '镜头 ' + s.id + ' 长达 ' + s.dur.toFixed(2) + 's，缺少 2~4s 级细节跳切',
      });
    }
    if (s.cutless && (s.posDelta > slowTravel || Math.abs(s.fovDelta) > 6)) {
      issues.push({
        code: 'single-shot-travel',
        level: 'warn',
        shotIndex: s.index,
        shotId: s.id,
        message: '镜头 ' + s.id + ' 内部无切点却连续推拉 ' + s.posDelta.toFixed(2) + 'm / fov ' + s.fovDelta.toFixed(1) + '度，细节被慢慢放大糊掉了',
      });
    }
    if (s.posDelta < staticTravel && Math.abs(s.fovDelta) < 1.5) {
      issues.push({
        code: 'static-scene',
        level: 'info',
        shotIndex: s.index,
        shotId: s.id,
        message: '镜头 ' + s.id + ' 几乎静止，像一张图停留 ' + s.dur.toFixed(2) + 's',
      });
    }
  }

  return {
    schema: 'edit_rhythm/audit@1',
    version: DIRECTOR_VERSION,
    fps,
    duration,
    threshold: { longShotThresholdSec: threshold, slowTravelSec: slowTravel, staticTravelSec: staticTravel },
    shotCount: shots.length,
    avgDur,
    totalDur: shots.reduce((sum, s) => sum + s.dur, 0),
    longShotCount: longShots.length,
    longShots,
    staticSceneShots,
    issues,
    shots,
  };
}

// ---------------------------------------------------------------------------
// 机位设计：细节跳切组的四机位库
// ---------------------------------------------------------------------------

/**
 * 以镜头起点机位为基准，算出方位角 / 距离 / 仰角，供机位生成使用。
 * @param {object} row 镜头行。
 * @param {object} ctx 上下文。
 * @returns {object} 机位基准。
 */
function shotFrame(row, ctx) {
  const startPose = cameraAt(ctx.keys, row.start);
  const lookBase = startPose.look.slice();
  const dx = startPose.pos[0] - lookBase[0];
  const dz = startPose.pos[2] - lookBase[2];
  const dy = startPose.pos[1] - lookBase[1];
  const dh = Math.hypot(dx, dz) || 1.5;
  return {
    startPose,
    lookBase,
    subjectHeight: ctx.subjectHeight,
    azimuth: Math.atan2(dx, dz),
    distance: Math.hypot(dh, dy) || 3,
    elevation: Math.atan2(dy, dh),
  };
}

/**
 * 由视线目标 + 方位角 + 仰角 + 距离 + fov 生成机位。
 * @param {number[]} look 视线目标。
 * @param {number} azimuth 方位角（弧度）。
 * @param {number} elevation 仰角（弧度）。
 * @param {number} distance 距离。
 * @param {number} fov 视场角。
 * @returns {{pos:number[],look:number[],fov:number}} 机位。
 */
function orbitPose(look, azimuth, elevation, distance, fov) {
  const dh = distance * Math.cos(elevation);
  const dv = distance * Math.sin(elevation);
  return {
    pos: [look[0] + Math.sin(azimuth) * dh, look[1] + dv, look[2] + Math.cos(azimuth) * dh],
    look: [look[0], look[1], look[2]],
    fov,
  };
}

/**
 * 保持距离与仰角，绕视线目标旋转方位角（用于拉开相邻镜头机位差）。
 * @param {object} pose 机位。
 * @param {number} delta 方位角增量（弧度）。
 * @returns {object} 新机位。
 */
function rotatePose(pose, delta) {
  const dx = pose.pos[0] - pose.look[0];
  const dz = pose.pos[2] - pose.look[2];
  const dy = pose.pos[1] - pose.look[1];
  const dh = Math.hypot(dx, dz);
  const azimuth = Math.atan2(dx, dz) + delta;
  return {
    pos: [pose.look[0] + Math.sin(azimuth) * dh, pose.look[1] + dy, pose.look[2] + Math.cos(azimuth) * dh],
    look: pose.look.slice(),
    fov: pose.fov,
  };
}

/**
 * 按段数给出机位阶梯（2 段：全景+近景；3 段：全景+微距+近景；4 段：全景+微距+侧向+近景）。
 * @param {number} count 段数。
 * @returns {string[]} 阶段名数组。
 */
function stageLadder(count) {
  if (count <= 1) return ['wide'];
  if (count === 2) return ['wide', 'near'];
  if (count === 3) return ['wide', 'macro', 'near'];
  const middles = [];
  for (let i = 0; i < count - 2; i += 1) middles.push(i % 2 === 0 ? 'macro' : 'side');
  return ['wide'].concat(middles, ['near']);
}

/**
 * 生成某个阶段的机位。微距 fov 落在 18~22，侧向方位角偏转 25~40 度，视线沿器型高度偏移。
 * @param {string} stage 阶段名。
 * @param {object} frame 机位基准。
 * @param {object} ctx 上下文。
 * @param {object} anchorPose 全景阶段使用的原构图采样机位。
 * @returns {{pos:number[],look:number[],fov:number}} 机位。
 */
function stagePose(stage, frame, ctx, anchorPose) {
  if (stage === 'wide') {
    return { pos: anchorPose.pos.slice(), look: anchorPose.look.slice(), fov: anchorPose.fov };
  }
  const lookBase = frame.lookBase;
  if (stage === 'macro') {
    const distance = clampNum(frame.distance * 0.45, 0.45, 2.0);
    const look = [lookBase[0], lookBase[1] + frame.subjectHeight * 0.28, lookBase[2]];
    return orbitPose(look, frame.azimuth + 0.1, 0.18, distance, clampNum(ctx.macroFov, 18, 22));
  }
  if (stage === 'side') {
    const distance = clampNum(frame.distance * 0.78, 0.5, 3.2);
    const look = [lookBase[0], lookBase[1] + frame.subjectHeight * 0.12, lookBase[2]];
    return orbitPose(look, frame.azimuth + 0.55, 0.1, distance, ctx.sideFov);
  }
  const distance = clampNum(frame.distance * 0.72, 0.5, 3.2);
  const look = [lookBase[0], lookBase[1] + frame.subjectHeight * 0.05, lookBase[2]];
  return orbitPose(look, frame.azimuth - 0.18, 0.12, distance, ctx.nearFov);
}

/**
 * 段内微动：沿视线方向轻推一点并微收 fov，保留「镜头是活的」但绝不回到慢推。
 * @param {object} pose 段首机位。
 * @param {number} segDur 段时长。
 * @returns {{pos:number[],look:number[],fov:number}} 段尾机位。
 */
function driftPose(pose, segDur) {
  const vx = pose.look[0] - pose.pos[0];
  const vy = pose.look[1] - pose.pos[1];
  const vz = pose.look[2] - pose.pos[2];
  const len = Math.hypot(vx, vy, vz) || 1;
  const step = 0.04 + 0.02 * segDur;
  return {
    pos: [pose.pos[0] + (vx / len) * step, pose.pos[1] + (vy / len) * step, pose.pos[2] + (vz / len) * step],
    look: [pose.look[0], pose.look[1] + 0.008 * segDur, pose.look[2]],
    fov: clampNum(pose.fov - 0.5, 8, 60),
  };
}

// ---------------------------------------------------------------------------
// 切点规划
// ---------------------------------------------------------------------------

/**
 * 按「2~4 秒一段」算出等分切点，强制对齐 1/fps 帧格，并保证每段不短于 minDur。
 * @param {object} row 镜头行。
 * @param {number} count 段数。
 * @param {object} ctx 上下文。
 * @returns {number[]} 切点时间数组。
 */
function equalSplitCutTimes(row, count, ctx) {
  const fps = ctx.fps;
  const minDur = ctx.minDur;
  const cuts = [];
  for (let i = 1; i < count; i += 1) {
    const target = row.start + ((row.end - row.start) * i) / count;
    const prev = cuts.length ? cuts[cuts.length - 1] : row.start;
    const lo = prev + minDur;
    const hi = row.end - (count - i) * minDur;
    const loFrame = Math.ceil(lo * fps - 1e-9) / fps;
    const hiFrame = Math.floor(hi * fps + 1e-9) / fps;
    let t = snapToFrame(target, fps);
    if (loFrame <= hiFrame + EPS) t = clampNum(t, loFrame, hiFrame);
    else t = target;
    cuts.push(t);
  }
  return cuts;
}

/**
 * 按字幕分句边界算切点：±cueTolerance 内找最近帧格；距离不满足 2~4s 的候选丢弃，
 * 若句间空档仍超过 maxDur 则在空档内补细节切点。
 * @param {object} row 镜头行。
 * @param {object} ctx 上下文。
 * @returns {number[]} 切点时间数组。
 */
function narrationCutTimes(row, ctx) {
  const fps = ctx.fps;
  const minDur = ctx.minDur;
  const maxDur = ctx.maxDur;
  const candidates = [];
  for (const cue of ctx.cues) {
    for (const boundary of [cue.start, cue.end]) {
      if (!(boundary > row.start + minDur - EPS && boundary < row.end - minDur + EPS)) continue;
      const t = snapToFrame(boundary, fps);
      if (Math.abs(t - boundary) > ctx.cueTolerance + EPS) continue;
      if (candidates.some((c) => Math.abs(c - t) < 0.05)) continue;
      candidates.push(t);
    }
  }
  candidates.sort((a, b) => a - b);
  const picked = [];
  for (const t of candidates) {
    const prev = picked.length ? picked[picked.length - 1] : row.start;
    if (t - prev < minDur - EPS) continue;
    if (row.end - t < minDur - EPS) continue;
    picked.push(t);
  }
  const filled = [];
  let prev = row.start;
  const all = picked.concat([row.end]);
  for (const t of all) {
    const span = t - prev;
    if (span > maxDur + EPS) {
      const extra = Math.ceil(span / maxDur) - 1;
      for (let k = 1; k <= extra; k += 1) {
        const mid = snapToFrame(prev + (span * k) / (extra + 1), fps);
        const last = filled.length ? filled[filled.length - 1] : row.start;
        if (mid - last >= minDur - EPS && t - mid >= minDur - EPS) filled.push(mid);
      }
    }
    if (t < row.end - EPS) filled.push(t);
    prev = t;
  }
  return filled.sort((a, b) => a - b);
}

/**
 * 长镜头切成几段：段数尽量贴近 2s 的细节跳切，且不超过 maxDur / maxShotsPerShot。
 * @param {number} dur 原镜头时长。
 * @param {object} ctx 上下文。
 * @returns {number} 段数。
 */
function segmentCount(dur, ctx) {
  let n = Math.max(1, Math.floor(dur / ctx.minDur));
  n = Math.min(n, ctx.maxShotsPerShot);
  while (n < ctx.maxShotsPerShot + 4 && dur / n > ctx.maxDur + EPS) n += 1;
  return Math.max(1, n);
}

// ---------------------------------------------------------------------------
// 片段生成
// ---------------------------------------------------------------------------

/**
 * 为一个长镜头生成细节跳切片段（含机位）。
 * @param {object} row 镜头行。
 * @param {number[]} cutTimes 切点。
 * @param {object} ctx 上下文。
 * @returns {object[]} 片段数组。
 */
function buildSegments(row, cutTimes, ctx) {
  const bounds = [row.start].concat(cutTimes, [row.end]);
  const count = bounds.length - 1;
  const stages = stageLadder(count);
  const frame = shotFrame(row, ctx);
  const anchorT = clampNum(row.start + 0.4 * (bounds[1] - row.start), row.start, row.end);
  const anchorPose = cameraAt(ctx.keys, anchorT);
  const poses = stages.map((stage) => stagePose(stage, frame, ctx, anchorPose));
  for (let i = 1; i < poses.length; i += 1) {
    let attempts = 0;
    while (dist3(poses[i - 1].pos, poses[i].pos) < ctx.minJump && attempts < 2) {
      poses[i] = rotatePose(poses[i], 0.35);
      attempts += 1;
    }
  }
  const segments = [];
  for (let i = 0; i < count; i += 1) {
    const start = bounds[i];
    const end = bounds[i + 1];
    const startPose = poses[i];
    const isFilmEnd = Math.abs(end - ctx.duration) < 1e-9;
    const endPose = isFilmEnd ? cameraAt(ctx.keys, ctx.duration) : driftPose(startPose, end - start);
    const meta = STAGE_META[stages[i]];
    const suffix = LETTERS[i] || String(i + 1);
    const parentTitle = row.raw && row.raw.title;
    segments.push({
      id: row.id + '_' + suffix,
      parentShotId: row.id,
      parentShotIndex: row.index,
      stage: stages[i],
      title: parentTitle ? parentTitle + '·' + meta.label : row.id + '·' + meta.label,
      intent: meta.intent,
      start,
      end,
      dur: end - start,
      captions: Array.isArray(row.raw && row.raw.captions) ? row.raw.captions : [],
      poseStart: startPose,
      poseEnd: endPose,
    });
  }
  return segments;
}

/**
 * 契约自检：连续性、总和、切点帧对齐、相机轨有序且在范围内。
 * @param {object} ctx 上下文。
 * @param {object} data 组装数据。
 * @returns {object} 自检结果。
 */
function validatePlan(ctx, data) {
  const fps = ctx.fps;
  const duration = ctx.duration;
  const shots = data.shots;
  const camera = data.camera;
  const cutTimes = data.cutTimes;
  const segDurs = data.segDurs;
  const boundaryJumps = data.boundaryJumps;
  const problems = [];
  const sum = shots.reduce((acc, s) => acc + s.dur, 0);
  if (Math.abs(sum - duration) > 0.01) problems.push('镜头时长总和 ' + sum.toFixed(4) + 's 与原片 duration ' + duration.toFixed(4) + 's 不一致');
  const gaps = [];
  const overlaps = [];
  for (let i = 0; i < shots.length - 1; i += 1) {
    const delta = shots[i + 1].start - shots[i].end;
    if (Math.abs(delta) > 1e-9) {
      if (delta > 0) gaps.push({ at: shots[i].end, size: delta });
      else overlaps.push({ at: shots[i].start, size: -delta });
    }
  }
  if (gaps.length) problems.push('shots 之间存在 ' + gaps.length + ' 处空洞');
  if (overlaps.length) problems.push('shots 之间存在 ' + overlaps.length + ' 处重叠');
  const startFirst = shots.length ? shots[0].start : 0;
  const endLast = shots.length ? shots[shots.length - 1].end : 0;
  if (Math.abs(startFirst) > 1e-9) problems.push('首个镜头起点不是 0');
  if (Math.abs(endLast - duration) > 1e-6) problems.push('末个镜头终点不等于 duration');
  const alignedCuts = cutTimes.filter((t) => Math.abs(t * fps - Math.round(t * fps)) < EPS);
  if (alignedCuts.length !== cutTimes.length) problems.push('存在未对齐 1/' + fps + ' 帧格的切点');
  if (segDurs.some((d) => d < ctx.minDur - 1e-6 || d > ctx.maxDur + 1e-6)) {
    problems.push('存在超出 ' + ctx.minDur + '~' + ctx.maxDur + 's 区间的小段');
  }
  let cameraSorted = true;
  let duplicateTimes = 0;
  for (let i = 1; i < camera.length; i += 1) {
    if (camera[i].t < camera[i - 1].t - EPS) cameraSorted = false;
    if (Math.abs(camera[i].t - camera[i - 1].t) < 1e-9) duplicateTimes += 1;
  }
  const cameraInRange = camera.every((k) => k.t >= -EPS && k.t <= duration + EPS);
  if (!cameraSorted) problems.push('相机关键帧 t 非递减被破坏');
  if (duplicateTimes > 0) problems.push('相机关键帧出现同一时刻多组关键帧');
  if (!cameraInRange) problems.push('相机关键帧时间越界');
  return {
    fps,
    shotCount: shots.length,
    avgShotDur: mean(shots.map((s) => s.dur)),
    totalDur: sum,
    durationPreserved: Math.abs(sum - duration) <= 0.01,
    contiguous: gaps.length === 0 && overlaps.length === 0,
    gaps,
    overlaps,
    cutCount: cutTimes.length,
    alignedCutCount: alignedCuts.length,
    cutFrameAligned: alignedCuts.length === cutTimes.length,
    minSegmentDur: segDurs.length ? Math.min.apply(null, segDurs) : 0,
    maxSegmentDur: segDurs.length ? Math.max.apply(null, segDurs) : 0,
    cameraKeyCount: camera.length,
    cameraSorted,
    cameraInRange,
    duplicateCameraTimes: duplicateTimes,
    hardCutLeadFrames: HARD_CUT_LEAD_FRAMES,
    boundaryCount: boundaryJumps.length,
    boundaryMinJump: boundaryJumps.length ? Math.min.apply(null, boundaryJumps.map((b) => b.posJump)) : 0,
    boundaryMeanJump: mean(boundaryJumps.map((b) => b.posJump)),
    hardCutCount: boundaryJumps.filter((b) => b.isHardCut).length,
    problems,
  };
}

/**
 * 组装候选方案：把片段写成 shots、写出硬切关键帧轨道、并做契约自检。
 * @param {object} ctx 上下文。
 * @param {string} strategy 策略名。
 * @param {Array<object>} entries 逐镜头条目（segments 为 null 表示该镜头不动）。
 * @param {number} narrationHits 切点命中字幕分句边界的数量。
 * @returns {object} 候选方案。
 */
function assembleCandidate(ctx, strategy, entries, narrationHits) {
  const fps = ctx.fps;
  const duration = ctx.duration;
  const lead = HARD_CUT_LEAD_FRAMES / fps;
  const shots = [];
  const camera = [];
  const cuts = [];
  const cutTimes = [];
  const segDurs = [];
  for (const entry of entries) {
    const row = entry.row;
    const segments = entry.segments;
    if (!segments) {
      shots.push(Object.assign({}, row.raw, { id: row.id, start: row.start, end: row.end, dur: row.dur }));
      for (const key of ctx.keys) {
        if (key.t >= row.start - EPS && key.t < row.end - EPS) {
          camera.push({ t: key.t, pos: key.pos.slice(), look: key.look.slice(), fov: key.fov });
        }
      }
      continue;
    }
    const times = segments.slice(1).map((seg) => seg.start);
    cutTimes.push.apply(cutTimes, times);
    for (const seg of segments) segDurs.push(seg.dur);
    cuts.push({
      shotIndex: row.index,
      shotId: row.id,
      start: row.start,
      end: row.end,
      dur: row.dur,
      cutTimes: times,
      segments: segments.map((seg) => ({
        id: seg.id,
        stage: seg.stage,
        title: seg.title,
        intent: seg.intent,
        start: seg.start,
        end: seg.end,
        dur: seg.dur,
        fov: seg.poseStart.fov,
        pos: seg.poseStart.pos,
        look: seg.poseStart.look,
      })),
    });
    for (const seg of segments) {
      shots.push({
        id: seg.id,
        title: seg.title,
        intent: seg.intent,
        start: seg.start,
        end: seg.end,
        dur: seg.dur,
        stage: seg.stage,
        shotType: 'detail-cut',
        parentShotId: seg.parentShotId,
        parentShotIndex: seg.parentShotIndex,
        captions: seg.captions,
      });
      camera.push({ t: seg.start, pos: seg.poseStart.pos.slice(), look: seg.poseStart.look.slice(), fov: seg.poseStart.fov });
      const leadT = seg.end - lead;
      if (leadT > seg.start + EPS) {
        camera.push({ t: leadT, pos: seg.poseEnd.pos.slice(), look: seg.poseEnd.look.slice(), fov: seg.poseEnd.fov });
      }
    }
  }
  const tail = camera[camera.length - 1];
  if (!tail || Math.abs(tail.t - duration) > EPS) {
    const endPose = cameraAt(ctx.keys, duration);
    camera.push({ t: duration, pos: endPose.pos.slice(), look: endPose.look.slice(), fov: endPose.fov });
  }
  camera.sort((a, b) => a.t - b.t);
  const boundaryJumps = cutTimes
    .slice()
    .sort((a, b) => a - b)
    .map((c) => {
      const pre = cameraAt(camera, c - lead);
      const post = cameraAt(camera, c);
      const pre2 = cameraAt(camera, c - 2 * lead);
      return {
        t: c,
        posJump: dist3(pre.pos, post.pos),
        fovJump: Math.abs(post.fov - pre.fov),
        lookJump: dist3(pre.look, post.look),
        beforeDrift: dist3(pre2.pos, pre.pos),
        isHardCut: dist3(pre.pos, post.pos) > 0.3 || Math.abs(post.fov - pre.fov) > 3,
      };
    });
  const validation = validatePlan(ctx, { shots, camera, cutTimes, segDurs, boundaryJumps });
  const score = 100
    - Math.abs(mean(segDurs) - 2.5) * 3
    + Math.min(mean(boundaryJumps.map((b) => b.posJump)), 2.5) * 8
    + narrationHits * 2
    - validation.problems.length * 25;
  return { strategy, shots, camera, cuts, cutTimes, validation, boundaryJumps, score, segDurs };
}

// ---------------------------------------------------------------------------
// proposeCutPlan
// ---------------------------------------------------------------------------

/**
 * 生成切分方案：长镜头切成 2~4 秒细节跳切组（自动在「细节跳切」与「字幕对齐切」之间择优）。
 * @param {object} manifest 影片 manifest（只读）。
 * @param {object} [options] 选项：longShotThresholdSec / minCutSec / maxCutSec / maxShotsPerShot /
 *   strategy('auto'|'detail'|'narration') / cues / subjectHeight / macroFov / sideFov / nearFov / fps / onlyShots。
 * @returns {object} 切分方案（含新 shots、新相机轨、自检结果）。
 */
export function proposeCutPlan(manifest, options = {}) {
  const fps = Number.isFinite(options.fps) ? options.fps : (Number.isFinite(manifest && manifest.fps) ? manifest.fps : DEFAULT_FPS);
  const rows = readShotTimeline(manifest);
  const keys = readCameraTrack(manifest);
  const duration = Number.isFinite(manifest && manifest.duration)
    ? manifest.duration
    : (rows.length ? rows[rows.length - 1].end : 0);
  const minDur = Math.max(1.2, Number.isFinite(options.minCutSec) ? options.minCutSec : DEFAULT_MIN_CUT_SEC);
  const maxDur = Math.max(minDur, Number.isFinite(options.maxCutSec) ? options.maxCutSec : DEFAULT_MAX_CUT_SEC);
  const threshold = Number.isFinite(options.longShotThresholdSec) ? options.longShotThresholdSec : DEFAULT_LONG_SHOT_SEC;
  const ctx = {
    manifest,
    fps,
    keys,
    duration,
    minDur,
    maxDur,
    threshold,
    maxShotsPerShot: Number.isFinite(options.maxShotsPerShot) ? options.maxShotsPerShot : DEFAULT_MAX_SHOTS_PER_SHOT,
    subjectHeight: Number.isFinite(options.subjectHeight) ? options.subjectHeight : 1.3,
    macroFov: Number.isFinite(options.macroFov) ? options.macroFov : 19,
    sideFov: Number.isFinite(options.sideFov) ? options.sideFov : 24,
    nearFov: Number.isFinite(options.nearFov) ? options.nearFov : 26,
    minJump: Number.isFinite(options.minJump) ? options.minJump : 0.35,
    cueTolerance: Number.isFinite(options.cueTolerance) ? options.cueTolerance : 0.3,
    cues: collectCues(manifest, options),
  };
  const onlyShots = Array.isArray(options.onlyShots) ? new Set(options.onlyShots) : null;
  const shouldCut = (row) => row.dur > threshold + EPS && (!onlyShots || onlyShots.has(row.index));
  const buildEntries = (cutPlanner) => {
    const entries = [];
    for (const row of rows) {
      if (!shouldCut(row)) {
        entries.push({ row, segments: null });
        continue;
      }
      let times = cutPlanner(row);
      if (!times.length) times = equalSplitCutTimes(row, segmentCount(row.dur, ctx), ctx);
      entries.push({ row, segments: buildSegments(row, times, ctx) });
    }
    return entries;
  };
  const countNarrationHits = (entries) => {
    const boundaries = ctx.cues.reduce((acc, cue) => acc.concat([cue.start, cue.end]), []);
    return entries.reduce((acc, entry) => {
      if (!entry.segments) return acc;
      return acc + entry.segments.slice(1).filter((seg) => boundaries.some((b) => Math.abs(seg.start - b) <= 0.3 + EPS)).length;
    }, 0);
  };
  const detailEntries = buildEntries((row) => equalSplitCutTimes(row, segmentCount(row.dur, ctx), ctx));
  const candidates = [assembleCandidate(ctx, 'detail', detailEntries, 0)];
  if (ctx.cues.length) {
    const narrationEntries = buildEntries((row) => narrationCutTimes(row, ctx));
    candidates.push(assembleCandidate(ctx, 'narration', narrationEntries, countNarrationHits(narrationEntries)));
  }
  const wanted = String(options.strategy || 'auto');
  let chosen = candidates[0];
  if (wanted === 'narration') {
    chosen = candidates.find((c) => c.strategy === 'narration') || candidates[0];
  } else if (wanted === 'auto') {
    for (const candidate of candidates) if (candidate.score > chosen.score) chosen = candidate;
  }
  const notes = [
    '硬切布点：每个切点 c 放两帧关键帧 —— t = c - 1/' + fps + 's 用前机位尾态，t = c 用后机位首帧。' +
      'camera.js 的 cameraAt 只取「第一个满足 t 落在 [keys[i].t, keys[i+1].t]」的区间做 easeInOutCubic，' +
      '因此 c - 2/' + fps + 's 仍落在前机位自己的区间、画面不提前漂移，c 那一帧直接换成新机位，跳切在一帧内完成。',
    '切点全部对齐到 1/' + fps + 's 帧格；镜头外部边界沿用原时间轴，所以每段时长之和与原镜头时长完全相等（误差 0）。',
    '机位阶梯：全景（原构图 40% 处采样）→ 微距（fov ' + ctx.macroFov + '，距离 0.45 倍，视线抬到肩颈）→' +
      ' 侧向中近景（方位角 +25~40 度，fov ' + ctx.sideFov + '）→ 近景收束（fov ' + ctx.nearFov + '）。',
    '每段内部只留 0.04~0.1m 级微推，保证镜头是活的但绝不回到 8 秒一路慢推。',
  ];
  return {
    schema: 'edit_rhythm/cutplan@1',
    version: DIRECTOR_VERSION,
    strategy: chosen.strategy,
    fps,
    duration,
    threshold,
    cutConfig: { minCutSec: minDur, maxCutSec: maxDur, maxShotsPerShot: ctx.maxShotsPerShot, subjectHeight: ctx.subjectHeight },
    cueCount: ctx.cues.length,
    cuts: chosen.cuts,
    shots: chosen.shots,
    camera: chosen.camera,
    boundaryJumps: chosen.boundaryJumps,
    validation: chosen.validation,
    alternatives: candidates.map((c) => ({
      strategy: c.strategy,
      score: Number(c.score.toFixed(2)),
      shotCount: c.shots.length,
      avgShotDur: Number(c.validation.avgShotDur.toFixed(3)),
      boundaryMeanJump: Number(c.validation.boundaryMeanJump.toFixed(3)),
    })),
    notes,
  };
}

// ---------------------------------------------------------------------------
// applyCutPlan
// ---------------------------------------------------------------------------

/**
 * 把切分方案写回 manifest：深拷贝返回新对象，绝不改入参；保留所有无关字段。
 * @param {object} manifest 原 manifest（只读）。
 * @param {object} cutPlan proposeCutPlan 的结果。
 * @param {object} [options] 选项（保留位，可传 log 回调）。
 * @returns {object} 新 manifest。
 */
function normalizeShotCardsForManifest(next) {
  const shots = Array.isArray(next.shots) ? next.shots : [];
  const cues = (next.timeline && Array.isArray(next.timeline.cues)) ? next.timeline.cues : [];
  // 先把字幕按时间中点映射给 detail-cut 子镜头（未切分镜头保持原 captions 不动）
  return shots.map((sh) => {
    if (sh.shotType !== 'detail-cut') return Object.assign({}, sh);
    const st = Number(sh.start) || 0;
    const en = Number.isFinite(sh.end) ? Number(sh.end) : st + (Number(sh.dur) || 0);
    const assigned = [];
    for (const cue of cues) {
      if (!cue || typeof cue.text !== 'string') continue;
      const mid = (Number(cue.at) + Number(cue.until)) / 2;
      if (mid >= st - 1e-6 && mid < en - 1e-6) assigned.push(cue.text);
    }
    // 若片尾刚好有一条 cue 中点等于 duration 则归最后一个 detail-cut 子镜头
    if (!assigned.length && shots.length && shots[shots.length - 1] === sh) {
      for (const cue of cues) {
        if (!cue || typeof cue.text !== 'string') continue;
        const mid = (Number(cue.at) + Number(cue.until)) / 2;
        if (Math.abs(mid - en) <= 1e-6) assigned.push(cue.text);
      }
    }
    const out = Object.assign({}, sh);
    out.name = (typeof out.name === 'string' && out.name.trim()) ? out.name : (out.title ? String(out.title).slice(0, 20) : String(out.id));
    out.intent = (typeof out.intent === 'string' && out.intent.trim()) ? String(out.intent).slice(0, 20) : '细节镜头展示';
    out.art = (typeof out.art === 'string' && out.art.trim()) ? out.art : '器物细节光影与构图变化';
    out.dur = Number(out.dur) || Math.max(0, en - st);
    out.captions = assigned;
    out.sfx = Array.isArray(out.sfx) ? out.sfx : [];
    out.hooks = Array.isArray(out.hooks) ? out.hooks : [];
    return out;
  });
}

export function applyCutPlan(manifest, cutPlan, options = {}) {
  const next = deepClone(manifest || {});
  const planShots = Array.isArray(cutPlan && cutPlan.shots) ? cutPlan.shots : [];
  if (!planShots.length) return next;
  next.shots = deepClone(planShots);
  const timeline = next.timeline && typeof next.timeline === 'object' ? next.timeline : {};
  next.timeline = Object.assign({}, timeline, { camera: deepClone(cutPlan.camera || []) });
  if (!Number.isFinite(next.duration)) {
    next.duration = next.shots.reduce((sum, s) => sum + (Number.isFinite(s.dur) ? s.dur : 0), 0);
  }
  if (options && typeof options.log === 'function') {
    options.log('applyCutPlan: ' + next.shots.length + ' shots, ' + next.timeline.camera.length + ' camera keys');
  }
  next.shots = normalizeShotCardsForManifest(next);
  return next;
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

/**
 * 子进程统一入口：Windows 下必须带 creationflags=0x08000000（隐藏黑框），并带超时保护。
 * @param {string} command 可执行文件。
 * @param {string[]} args 参数。
 * @param {object} [opts] 选项：timeoutMs / cwd。
 * @returns {Promise<{code:number,stdout:string,stderr:string}>} 结果。
 */
export function spawnExternal(command, args, opts = {}) {
  return new Promise((done) => {
    const child = spawn(command, args, {
      cwd: opts.cwd,
      windowsHide: true,
      creationflags: process.platform === 'win32' ? HIDE_WINDOW_FLAG : 0,
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill(), Number.isFinite(opts.timeoutMs) ? opts.timeoutMs : 20000);
    child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('error', (err) => { clearTimeout(timer); done({ code: -1, stdout, stderr: String(err) }); });
    child.on('close', (code) => { clearTimeout(timer); done({ code: code === null ? -1 : code, stdout, stderr }); });
  });
}

/**
 * 解析 CLI 参数。
 * @param {string[]} argv 参数数组。
 * @returns {object} 参数对象。
 */
function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      out[key] = true;
    } else {
      out[key] = next;
      i += 1;
    }
  }
  return out;
}

/**
 * CLI 主流程：读原 manifest → 审计 → 切分 → 写审计 JSON 与新 manifest JSON（不覆盖原文件）。
 * @param {string[]} [argv] 参数数组。
 * @returns {{reportPath:string,manifestOut:string,report:object,next:object}} 结果。
 */
export function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (!args.manifest) {
    throw new Error('缺少 --manifest <path>（用法：node edit_rhythm_director.mjs --manifest <path> --out <reportJsonPath> [--subject-height 1.3]）');
  }
  const manifestPath = resolve(String(args.manifest));
  const raw = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const outArg = args.out ? resolve(String(args.out)) : join(dirname(manifestPath), 'edit_rhythm_report.json');
  const options = {};
  if (args['subject-height']) options.subjectHeight = Number(args['subject-height']);
  if (args['long-shot-threshold']) options.longShotThresholdSec = Number(args['long-shot-threshold']);
  if (args.threshold) options.longShotThresholdSec = Number(args.threshold);
  if (args['min-cut']) options.minCutSec = Number(args['min-cut']);
  if (args['max-cut']) options.maxCutSec = Number(args['max-cut']);
  if (args.strategy) options.strategy = String(args.strategy);
  if (args.fps) options.fps = Number(args.fps);
  const audit = analyzeEditRhythm(raw, options);
  const plan = proposeCutPlan(raw, options);
  const next = applyCutPlan(raw, plan);
  const manifestOut = outArg.replace(/\.json$/i, '') + '_new_manifest.json';
  const report = {
    schema: 'edit_rhythm/report@1',
    version: DIRECTOR_VERSION,
    generatedAt: new Date().toISOString(),
    manifestPath,
    manifestOut,
    audit,
    plan: {
      strategy: plan.strategy,
      fps: plan.fps,
      duration: plan.duration,
      threshold: plan.threshold,
      cutConfig: plan.cutConfig,
      cueCount: plan.cueCount,
      cuts: plan.cuts,
      validation: plan.validation,
      boundaryJumps: plan.boundaryJumps,
      alternatives: plan.alternatives,
      notes: plan.notes,
    },
    before: { shotCount: audit.shotCount, avgDur: audit.avgDur, longShotCount: audit.longShotCount },
    after: { shotCount: next.shots.length, avgDur: plan.validation.avgShotDur },
  };
  mkdirSync(dirname(outArg), { recursive: true });
  writeFileSync(outArg, JSON.stringify(report, null, 2) + '\n', 'utf8');
  writeFileSync(manifestOut, JSON.stringify(next, null, 2) + '\n', 'utf8');
  const lines = [
    '[edit_rhythm_director] 原片：' + audit.shotCount + ' 个镜头，平均 ' + audit.avgDur.toFixed(2) + 's，长镜头 ' + audit.longShotCount + ' 个',
    '[edit_rhythm_director] 切分策略：' + plan.strategy + '，切后 ' + next.shots.length + ' 个镜头，平均 ' + plan.validation.avgShotDur.toFixed(2) + 's',
    '[edit_rhythm_director] 切点 ' + plan.validation.cutCount + ' 个，相邻机位平均跳 ' + plan.validation.boundaryMeanJump.toFixed(2) + 'm，最小 ' + plan.validation.boundaryMinJump.toFixed(2) + 'm',
    '[edit_rhythm_director] 自检问题：' + (plan.validation.problems.length ? plan.validation.problems.join('；') : '无'),
    '[edit_rhythm_director] 审计报告 -> ' + outArg,
    '[edit_rhythm_director] 新 manifest -> ' + manifestOut,
  ];
  for (const line of lines) console.log(line);
  return { reportPath: outArg, manifestOut, report, next };
}

const invoked = process.argv[1] ? resolve(process.argv[1]) : '';
if (invoked && invoked === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error('[edit_rhythm_director] 失败：' + (error && error.message ? error.message : error));
    process.exitCode = 1;
  }
}
