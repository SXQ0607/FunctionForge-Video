/**
 * @file Composition judgement: where the eye lands, and how much the frame gives away.
 *
 * 构图不是"看着舒服"，是可以量的：主体落在哪个三分点、占多大画面、
 * 视线从主体走向哪里、上方留了多少气。本模块把这些量算成纯函数，
 * Node 与浏览器都能 import，不依赖 three，也不碰 DOM，
 * 检查器因此可以离线核对每一部片子的构图。
 *
 * @module functionforge/engine/composition
 */

import { LAYOUT_RULES, SAFE_AREAS } from '../../skills/code-frame-video/scripts/tokens.js';

/**
 * 构图阈值：竖屏上中部安全带、三分点容差、上下留白带与视线通道下限。
 * @type {{upperMiddleY: number, safeBandTop: number, safeBandBottom: number,
 *   thirdToleranceX: number, thirdToleranceY: number, minHeadroom: number,
 *   maxHeadroom: number, minScanRatio: number, symmetryTolerance: number,
 *   thirdGridX: number[], thirdGridY: number[]}}
 */
export const COMPOSITION_RULES = {
  upperMiddleY: 0.38,
  safeBandTop: 0.28,
  safeBandBottom: 0.52,
  thirdToleranceX: 0.08,
  thirdToleranceY: 0.1,
  minHeadroom: 0.08,
  maxHeadroom: 0.45,
  minScanRatio: 0.15,
  symmetryTolerance: 0.05,
  thirdGridX: [1 / 3, 0.5, 2 / 3],
  thirdGridY: [1 / 3, 0.5, 2 / 3],
};

/**
 * 画幅尺寸。
 * @param {string} format 格式键，h 或 v。
 * @returns {{width: number, height: number}} 画幅像素尺寸。
 */
export function frameSize(format) {
  return format === 'h' ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 };
}

/**
 * 安全区矩形：平台 UI 不会盖住的那块画面。
 * @param {string} format 格式键，h 或 v。
 * @returns {{x: number, y: number, w: number, h: number}} 安全区矩形，像素。
 */
export function safeBox(format) {
  const size = frameSize(format);
  const safe = SAFE_AREAS[format] || SAFE_AREAS.v;
  return {
    x: size.width * safe.left,
    y: size.height * safe.top,
    w: size.width * (1 - safe.left - safe.right),
    h: size.height * (1 - safe.top - safe.bottom),
  };
}

/**
 * 三分点网格：3x3 九个视觉重心落点。
 * 横竖各取 1/3、1/2、2/3，中间的 1/2 留给对称构图。
 * @param {{width: number, height: number}} size 画幅尺寸。
 * @returns {{x: number, y: number}[]} 九个三分点，像素坐标。
 */
export function thirdsPoints(size) {
  const points = [];
  for (const fy of COMPOSITION_RULES.thirdGridY) {
    for (const fx of COMPOSITION_RULES.thirdGridX) {
      points.push({ x: size.width * fx, y: size.height * fy });
    }
  }
  return points;
}

/**
 * 主体框的中心。
 * @param {{x: number, y: number, w: number, h: number}} focus 主体框。
 * @returns {{x: number, y: number}} 中心点，像素。
 */
function focusCentre(focus) {
  return { x: focus.x + focus.w / 2, y: focus.y + focus.h / 2 };
}

/**
 * 离给定点最近的三分点。
 * @param {{x: number, y: number}} point 参考点，像素。
 * @param {{width: number, height: number}} size 画幅尺寸。
 * @returns {{x: number, y: number}} 最近的三分点，像素。
 */
function nearestThirdPoint(point, size) {
  let best = null;
  let bestDistance = Infinity;
  for (const candidate of thirdsPoints(size)) {
    const distance = Math.hypot(candidate.x - point.x, candidate.y - point.y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }
  return best;
}

/**
 * 一个点到最近三分点的距离。
 * @param {{x: number, y: number}} point 参考点，像素。
 * @param {{width: number, height: number}} size 画幅尺寸。
 * @returns {number} 最近距离，像素。
 */
export function nearestThirdDistance(point, size) {
  const nearest = nearestThirdPoint(point, size);
  return Math.hypot(nearest.x - point.x, nearest.y - point.y);
}

/**
 * 一组焦点点的加权重心，也就是这片画面的视觉重心。
 * @param {{x: number, y: number, weight?: number}[]} points 焦点，weight 默认 1。
 * @returns {{x: number, y: number}|null} 加权重心，空列表或零权重返回 null。
 */
export function visualCentroid(points) {
  const list = points || [];
  let sumX = 0;
  let sumY = 0;
  let sumWeight = 0;
  for (const point of list) {
    const weight = point.weight === undefined ? 1 : point.weight;
    sumX += point.x * weight;
    sumY += point.y * weight;
    sumWeight += weight;
  }
  if (sumWeight === 0) return null;
  return { x: sumX / sumWeight, y: sumY / sumWeight };
}

/**
 * 主体框占画幅的面积比。
 * @param {{x: number, y: number, w: number, h: number}} focus 主体框。
 * @param {{width: number, height: number}} size 画幅尺寸。
 * @returns {number} 面积比，0..1。
 */
export function focusRatio(focus, size) {
  return (focus.w * focus.h) / (size.width * size.height);
}

/**
 * 主体中心相对画面上中部（x=0.5, y=0.38）的偏移。
 * x 为正表示偏右，y 为正表示偏下，负值表示偏上偏左。
 * @param {{x: number, y: number, w: number, h: number}} focus 主体框。
 * @param {{width: number, height: number}} size 画幅尺寸。
 * @returns {{x: number, y: number, magnitude: number}} 归一化偏移，带方向。
 */
export function upperMiddleBias(focus, size) {
  const centre = focusCentre(focus);
  const x = centre.x / size.width - 0.5;
  const y = centre.y / size.height - COMPOSITION_RULES.upperMiddleY;
  return { x, y, magnitude: Math.hypot(x, y) };
}

/**
 * 视线终点，可以是一个点，也可以是一个框（取框的中心）。
 * @param {{x: number, y: number, w?: number, h?: number}} target 目标。
 * @returns {{x: number, y: number}} 终点，像素。
 */
function targetPoint(target) {
  if (!target) return { x: 0, y: 0 };
  if (target.w !== undefined && target.h !== undefined) {
    return { x: target.x + target.w / 2, y: target.y + target.h / 2 };
  }
  return { x: target.x, y: target.y };
}

/**
 * 视线通道：主体指向目标的那条线。
 * 起点取主体框朝目标方向的边缘，终点先夹进画幅，视线不会走出画面。
 * @param {{x: number, y: number, w: number, h: number}} focus 主体框。
 * @param {{width: number, height: number}} size 画幅尺寸。
 * @param {{x: number, y: number, w?: number, h?: number}} target 视线终点。
 * @returns {{from: {x: number, y: number}, to: {x: number, y: number},
 *   length: number, direction: {x: number, y: number}}} 通道。
 */
export function scanPath(focus, size, target) {
  const wanted = targetPoint(target);
  const to = {
    x: clamp(wanted.x, 0, size.width),
    y: clamp(wanted.y, 0, size.height),
  };
  const from = {
    x: clamp(to.x, focus.x, focus.x + focus.w),
    y: clamp(to.y, focus.y, focus.y + focus.h),
  };
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  const direction = length === 0 ? { x: 0, y: 0 } : { x: dx / length, y: dy / length };
  return { from, to, length, direction };
}

/**
 * 通道得分：通道长度相对下限的达成率，太短就没有方向感。
 * @param {{x: number, y: number, w: number, h: number}} focus 主体框。
 * @param {{width: number, height: number}} size 画幅尺寸。
 * @param {{x: number, y: number, w?: number, h?: number}} target 视线终点。
 * @returns {number} 0..1 的方向性得分。
 */
function channelScore(focus, size, target) {
  const path = scanPath(focus, size, target);
  const floor = Math.min(size.width, size.height) * COMPOSITION_RULES.minScanRatio;
  return clamp01(path.length / floor);
}

/**
 * 留白带得分：落在带内满分，越界按比例扣。
 * @param {number} headroom 上方留白比例。
 * @returns {number} 0..1 的得分。
 */
function headroomScore(headroom) {
  if (headroom < COMPOSITION_RULES.minHeadroom) {
    return clamp01(headroom / COMPOSITION_RULES.minHeadroom);
  }
  if (headroom > COMPOSITION_RULES.maxHeadroom) {
    return clamp01(COMPOSITION_RULES.maxHeadroom / headroom);
  }
  return 1;
}

/**
 * 主体占比得分：超过上限后按比例扣。
 * @param {number} share 主体占比。
 * @returns {number} 0..1 的得分。
 */
function shareScore(share) {
  if (share <= LAYOUT_RULES.maxDominantRatio) return 1;
  return clamp01(LAYOUT_RULES.maxDominantRatio / share);
}

/**
 * 给一个画面的构图打分。
 * balance 越小越稳，thirdAlignment、channel 越大越贴，
 * subjectShare 与 headroom 是量出来的比例，不是分数。
 * @param {{x: number, y: number, w: number, h: number}} focus 主体框。
 * @param {{width: number, height: number}} size 画幅尺寸。
 * @param {{target?: object, focalPoints?: object[], format?: string}} options 选项。
 * @returns {{balance: number, thirdAlignment: number, subjectShare: number,
 *   headroom: number, channel: number, overall: number, centre: {x: number, y: number},
 *   visual: {x: number, y: number}, nearestThird: {x: number, y: number},
 *   bias: {x: number, y: number, magnitude: number}}} 评分。
 */
export function compositionScore(focus, size, options = {}) {
  const format = options.format || (size.height > size.width ? 'v' : 'h');
  const centre = focusCentre(focus);
  const centroid = options.focalPoints ? visualCentroid(options.focalPoints) : null;
  const visual = centroid || centre;
  const anchorY = format === 'v' ? COMPOSITION_RULES.upperMiddleY : 0.5;
  const dx = visual.x / size.width - 0.5;
  const dy = visual.y / size.height - anchorY;
  const balance = clamp01(Math.hypot(dx / 0.5, dy / 0.5));
  const nearest = nearestThirdPoint(centre, size);
  const offX = Math.abs(centre.x / size.width - nearest.x / size.width);
  const offY = Math.abs(centre.y / size.height - nearest.y / size.height);
  const fit = Math.max(
    offX / COMPOSITION_RULES.thirdToleranceX,
    offY / COMPOSITION_RULES.thirdToleranceY,
  );
  // 落在容差内给 0.7 到 1.0 的梯度，出了容差按距离往下扣。
  let thirdAlignment = fit <= 1 ? 0.7 + 0.3 * (1 - fit) : clamp01(0.7 * (2 - fit));
  // 对称构图是另一种成立的落点，给一个例外分。
  const symmetric = Math.abs(centre.x / size.width - 0.5) <= COMPOSITION_RULES.symmetryTolerance;
  if (symmetric) thirdAlignment = Math.max(thirdAlignment, 0.8);
  const subjectShare = focusRatio(focus, size);
  const headroom = clamp01(focus.y / size.height);
  const channel = options.target ? channelScore(focus, size, options.target) : 1;
  const overall = 0.28 * (1 - balance)
    + 0.24 * thirdAlignment
    + 0.16 * shareScore(subjectShare)
    + 0.12 * headroomScore(headroom)
    + 0.2 * channel;
  return {
    balance: round(balance, 3),
    thirdAlignment: round(thirdAlignment, 3),
    subjectShare: round(subjectShare, 3),
    headroom: round(headroom, 3),
    channel: round(channel, 3),
    overall: round(overall, 3),
    centre: { x: round(centre.x, 1), y: round(centre.y, 1) },
    visual: { x: round(visual.x, 1), y: round(visual.y, 1) },
    nearestThird: { x: round(nearest.x, 1), y: round(nearest.y, 1) },
    bias: {
      x: round(dx, 3),
      y: round(dy, 3),
      magnitude: round(Math.hypot(dx, dy), 3),
    },
  };
}

/**
 * 把 manifest 里的 composition 变成一张问题清单。
 * 规则：a 竖屏重心在上中部、b 贴三分点或对称、c 主体占比、
 * d 留白下限、e 视线通道长度、f 上方留白带。
 * @param {object} manifest 片子 manifest。
 * @param {{skip?: string[]}} options 选项，skip 里的规则不报。
 * @returns {string[]} 问题清单，空数组表示通过。
 */
export function evaluateComposition(manifest, options = {}) {
  const skip = new Set(options.skip || []);
  const problems = [];
  const composition = (manifest && manifest.composition) || {};
  const focus = composition.focus;
  if (!focus) {
    if (!skip.has('focus')) {
      problems.push('no composition focus rect to judge: say where the subject is');
    }
    return problems;
  }
  const format = manifest.format || 'v';
  const size = frameSize(format);
  const centroid = composition.focalPoints ? visualCentroid(composition.focalPoints) : null;
  const centre = focusCentre(focus);
  const visual = centroid || centre;
  const centreY = visual.y / size.height;
  const centreX = centre.x / size.width;
  if (!skip.has('upperMiddle') && format === 'v') {
    if (centreY > COMPOSITION_RULES.safeBandBottom) {
      problems.push('the subject sits too low: centre y is ' + fixed2(centreY)
        + ', the safe band is 0.28–0.52');
    } else if (centreY < COMPOSITION_RULES.safeBandTop) {
      problems.push('the subject sits too high: centre y is ' + fixed2(centreY)
        + ', the safe band is 0.28–0.52');
    }
  }
  if (!skip.has('thirdPoint')) {
    const nearest = nearestThirdPoint(centre, size);
    const offX = Math.abs(centreX - nearest.x / size.width);
    const offY = Math.abs(centreY - nearest.y / size.height);
    const onGrid = offX <= COMPOSITION_RULES.thirdToleranceX
      && offY <= COMPOSITION_RULES.thirdToleranceY;
    const symmetric = Math.abs(centreX - 0.5) <= COMPOSITION_RULES.symmetryTolerance;
    if (!onGrid && !symmetric) {
      problems.push('the subject misses the thirds grid: centre is ' + fixed2(centreX)
        + '/' + fixed2(centreY) + ', the nearest point is '
        + fixed2(nearest.x / size.width) + '/' + fixed2(nearest.y / size.height)
        + ', tolerance is 8% across and 10% down');
    }
  }
  if (!skip.has('subjectShare')) {
    const ratio = focusRatio(focus, size);
    if (ratio > LAYOUT_RULES.maxDominantRatio) {
      problems.push('the subject covers ' + Math.round(ratio * 100) + '% of the frame, over the '
        + Math.round(LAYOUT_RULES.maxDominantRatio * 100) + '% limit');
    }
  }
  if (!skip.has('whitespace') && composition.whitespace !== undefined
    && composition.whitespace < LAYOUT_RULES.minWhitespaceRatio) {
    problems.push('whitespace ' + Math.round(composition.whitespace * 100) + '% is under the '
      + Math.round(LAYOUT_RULES.minWhitespaceRatio * 100) + '% floor');
  }
  if (!skip.has('scanPath') && composition.target) {
    const path = scanPath(focus, size, composition.target);
    const floor = Math.min(size.width, size.height) * COMPOSITION_RULES.minScanRatio;
    if (path.length < floor) {
      problems.push('the sight line is too short: ' + Math.round(path.length)
        + 'px, the floor is ' + Math.round(floor) + 'px (15% of the short side)');
    }
  }
  if (!skip.has('headroom')) {
    const headroom = focus.y / size.height;
    if (headroom < COMPOSITION_RULES.minHeadroom) {
      problems.push('the headroom is ' + Math.round(headroom * 100) + '%, the band is 8%–45%');
    } else if (headroom > COMPOSITION_RULES.maxHeadroom) {
      problems.push('the headroom is ' + Math.round(headroom * 100) + '%, the band is 8%–45%');
    }
  }
  return problems;
}

/**
 * 夹住一个数。
 * @param {number} value 数值。
 * @param {number} low 下界。
 * @param {number} high 上界。
 * @returns {number} 夹好的数。
 */
function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

/**
 * 夹住一个比例到 0..1。
 * @param {number} value 数值。
 * @returns {number} 0..1 的数。
 */
function clamp01(value) {
  return clamp(value, 0, 1);
}

/**
 * 保留小数位。
 * @param {number} value 数值。
 * @param {number} digits 小数位数。
 * @returns {number} 处理后的数。
 */
function round(value, digits) {
  const factor = Math.pow(10, digits);
  return Math.round(value * factor) / factor;
}

/**
 * 固定两位小数，给消息用。
 * @param {number} value 数值。
 * @returns {string} 两位小数的字符串。
 */
function fixed2(value) {
  return value.toFixed(2);
}
