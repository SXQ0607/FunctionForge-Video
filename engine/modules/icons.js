/**
 * @file The icon set: programmatic vector marks, drawn with Canvas2D only.
 *
 * A film needs pointers, counters, locks and gauges, but it owns no image
 * files at all. So every mark here is a pure drawing function: given a
 * context, a centre, a size and one colour, it lays down the same lines
 * every time. The look is drafting line work rather than cartoon iconography:
 * one colour, geometric, restrained, round caps, nothing that snaps.
 *
 * Usage:
 *   import { drawIcon } from './modules/icons.js';
 *   drawIcon(ctx, 'pin', 240, 320, 48, '#FFB35C');
 *
 * @module functionforge/engine/icons
 */

/**
 * Line weight, as a share of the icon size. Every weight stays between
 * 0.08 and 0.12 of the mark, so a small icon and a large one read alike.
 * @type {{thin: number, base: number, bold: number}}
 */
const LINE = { thin: 0.08, base: 0.1, bold: 0.12 };

/**
 * Prepare a context for line work: one colour, one weight, round ends.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} size Icon size in pixels.
 * @param {string} color Stroke colour.
 * @param {number} [ratio] Weight ratio, a share of the size.
 * @returns {void}
 */
function prepare(ctx, size, color, ratio) {
  ctx.strokeStyle = color;
  ctx.lineWidth = size * (ratio === undefined ? LINE.base : ratio);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

/**
 * Trace a rounded rectangle into the current path.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} x Left edge.
 * @param {number} y Top edge.
 * @param {number} w Width.
 * @param {number} h Height.
 * @param {number} r Corner radius.
 * @returns {void}
 */
function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

/**
 * An arrow: a shaft and a head, pointing right unless it is told otherwise.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} x Centre x.
 * @param {number} y Centre y.
 * @param {number} size Outer size in pixels.
 * @param {string} color Stroke colour.
 * @param {{angle?: number}} [options] Draw options; angle is in radians.
 * @returns {void}
 */
export function drawArrow(ctx, x, y, size, color, options) {
  const angle = options && options.angle ? options.angle : 0;
  ctx.save();
  ctx.translate(x, y);
  if (angle) ctx.rotate(angle);
  prepare(ctx, size, color, LINE.base);
  ctx.beginPath();
  ctx.moveTo(-0.44 * size, 0);
  ctx.lineTo(0.14 * size, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0.44 * size, -0.3 * size);
  ctx.lineTo(0.14 * size, 0);
  ctx.lineTo(0.44 * size, 0.3 * size);
  ctx.stroke();
  ctx.restore();
}

/**
 * A clock face with hands: the instrument read-out of the timeline.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} x Centre x.
 * @param {number} y Centre y.
 * @param {number} size Outer size in pixels.
 * @param {string} color Stroke colour.
 * @param {{hours?: number, minutes?: number}} [options] Draw options; the hand positions.
 * @returns {void}
 */
export function drawClock(ctx, x, y, size, color, options) {
  const hours = options && options.hours !== undefined ? options.hours : 10;
  const minutes = options && options.minutes !== undefined ? options.minutes : 10;
  const radius = 0.42 * size;
  prepare(ctx, size, color, LINE.base);
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.stroke();
  const quarter = radius * 0.86;
  prepare(ctx, size, color, LINE.thin);
  ctx.beginPath();
  for (let i = 0; i < 4; i += 1) {
    const angle = (Math.PI / 2) * i - Math.PI / 2;
    const inner = radius * 0.74;
    ctx.moveTo(x + Math.cos(angle) * inner, y + Math.sin(angle) * inner);
    ctx.lineTo(x + Math.cos(angle) * quarter, y + Math.sin(angle) * quarter);
  }
  ctx.stroke();
  const hourAngle = (((hours % 12) + minutes / 60) / 12) * Math.PI * 2 - Math.PI / 2;
  const minuteAngle = (minutes / 60) * Math.PI * 2 - Math.PI / 2;
  prepare(ctx, size, color, LINE.base);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + Math.cos(hourAngle) * radius * 0.48, y + Math.sin(hourAngle) * radius * 0.48);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + Math.cos(minuteAngle) * radius * 0.72, y + Math.sin(minuteAngle) * radius * 0.72);
  ctx.stroke();
}

/**
 * An odometer: a counter housing with digit cells and a reading cursor.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} x Centre x.
 * @param {number} y Centre y.
 * @param {number} size Outer size in pixels.
 * @param {string} color Stroke colour.
 * @param {{value?: number}} [options] Draw options; value is the cursor, 0 to 1.
 * @returns {void}
 */
export function drawOdometer(ctx, x, y, size, color, options) {
  const value = options && options.value !== undefined ? options.value : 0;
  const halfW = 0.44 * size;
  const top = y - 0.3 * size;
  const bottom = y + 0.28 * size;
  const inner = halfW * 0.82;
  prepare(ctx, size, color, LINE.base);
  roundRect(ctx, x - halfW, top, halfW * 2, bottom - top, 0.08 * size);
  ctx.stroke();
  const shelf = top + (bottom - top) * 0.58;
  prepare(ctx, size, color, LINE.thin);
  ctx.beginPath();
  ctx.moveTo(x - inner, shelf);
  ctx.lineTo(x + inner, shelf);
  ctx.stroke();
  const cells = 5;
  for (let i = 1; i < cells; i += 1) {
    const cx = x - inner + (inner * 2 * i) / cells;
    ctx.beginPath();
    ctx.moveTo(cx, top + 0.06 * size);
    ctx.lineTo(cx, shelf);
    ctx.stroke();
  }
  const cursor = x - inner + inner * 2 * Math.min(1, Math.max(0, value));
  prepare(ctx, size, color, LINE.base);
  ctx.beginPath();
  ctx.moveTo(cursor, bottom);
  ctx.lineTo(cursor, bottom + 0.12 * size);
  ctx.stroke();
}

/**
 * A map pin: a circle that tapers to a point below.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} x Centre x.
 * @param {number} y Centre y.
 * @param {number} size Outer size in pixels.
 * @param {string} color Stroke colour.
 * @param {object} [options] Unused, kept for a uniform signature.
 * @returns {void}
 */
export function drawPin(ctx, x, y, size, color, options) {
  const radius = 0.3 * size;
  const cy = y - 0.05 * size;
  const apex = y + 0.48 * size;
  const reach = apex - cy;
  const alpha = Math.acos(Math.min(1, radius / reach));
  prepare(ctx, size, color, LINE.base);
  ctx.beginPath();
  ctx.arc(x, cy, radius, Math.PI / 2 + alpha, Math.PI / 2 - alpha + Math.PI * 2);
  ctx.lineTo(x, apex);
  ctx.closePath();
  ctx.stroke();
  prepare(ctx, size, color, LINE.thin);
  ctx.beginPath();
  ctx.arc(x, cy, radius * 0.3, 0, Math.PI * 2);
  ctx.stroke();
}

/**
 * A wave: the sine of a signal, sampled as a single polyline.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} x Centre x.
 * @param {number} y Centre y.
 * @param {number} size Outer size in pixels.
 * @param {string} color Stroke colour.
 * @param {{cycles?: number}} [options] Draw options; cycles is how many waves fit.
 * @returns {void}
 */
export function drawWave(ctx, x, y, size, color, options) {
  const cycles = options && options.cycles ? options.cycles : 2;
  const amplitude = 0.3 * size;
  const halfW = 0.44 * size;
  const steps = 48;
  prepare(ctx, size, color, LINE.base);
  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const k = i / steps;
    const px = x - halfW + halfW * 2 * k;
    const py = y - Math.sin(k * Math.PI * 2 * cycles) * amplitude;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
}

/**
 * A square: the plainest shape of the set.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} x Centre x.
 * @param {number} y Centre y.
 * @param {number} size Outer size in pixels.
 * @param {string} color Stroke colour.
 * @param {object} [options] Unused, kept for a uniform signature.
 * @returns {void}
 */
export function drawSquare(ctx, x, y, size, color, options) {
  const half = 0.36 * size;
  prepare(ctx, size, color, LINE.base);
  ctx.beginPath();
  ctx.rect(x - half, y - half, half * 2, half * 2);
  ctx.stroke();
}

/**
 * A circle with a centre mark, the way a draft marks a pivot.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} x Centre x.
 * @param {number} y Centre y.
 * @param {number} size Outer size in pixels.
 * @param {string} color Stroke colour.
 * @param {object} [options] Unused, kept for a uniform signature.
 * @returns {void}
 */
export function drawCircle(ctx, x, y, size, color, options) {
  prepare(ctx, size, color, LINE.base);
  ctx.beginPath();
  ctx.arc(x, y, 0.42 * size, 0, Math.PI * 2);
  ctx.stroke();
  prepare(ctx, size, color, LINE.thin);
  ctx.beginPath();
  ctx.moveTo(x - 0.08 * size, y);
  ctx.lineTo(x + 0.08 * size, y);
  ctx.moveTo(x, y - 0.08 * size);
  ctx.lineTo(x, y + 0.08 * size);
  ctx.stroke();
}

/**
 * A triangle, sitting on its base.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} x Centre x.
 * @param {number} y Centre y.
 * @param {number} size Outer size in pixels.
 * @param {string} color Stroke colour.
 * @param {object} [options] Unused, kept for a uniform signature.
 * @returns {void}
 */
export function drawTriangle(ctx, x, y, size, color, options) {
  prepare(ctx, size, color, LINE.base);
  ctx.beginPath();
  ctx.moveTo(x, y - 0.42 * size);
  ctx.lineTo(x + 0.42 * size, y + 0.3 * size);
  ctx.lineTo(x - 0.42 * size, y + 0.3 * size);
  ctx.closePath();
  ctx.stroke();
}

/**
 * A check mark: two strokes, the second longer.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} x Centre x.
 * @param {number} y Centre y.
 * @param {number} size Outer size in pixels.
 * @param {string} color Stroke colour.
 * @param {object} [options] Unused, kept for a uniform signature.
 * @returns {void}
 */
export function drawCheck(ctx, x, y, size, color, options) {
  prepare(ctx, size, color, LINE.base);
  ctx.beginPath();
  ctx.moveTo(x - 0.36 * size, y + 0.02 * size);
  ctx.lineTo(x - 0.1 * size, y + 0.3 * size);
  ctx.lineTo(x + 0.38 * size, y - 0.3 * size);
  ctx.stroke();
}

/**
 * A cross: two strokes through the centre.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} x Centre x.
 * @param {number} y Centre y.
 * @param {number} size Outer size in pixels.
 * @param {string} color Stroke colour.
 * @param {object} [options] Unused, kept for a uniform signature.
 * @returns {void}
 */
export function drawCross(ctx, x, y, size, color, options) {
  prepare(ctx, size, color, LINE.base);
  ctx.beginPath();
  ctx.moveTo(x - 0.32 * size, y - 0.32 * size);
  ctx.lineTo(x + 0.32 * size, y + 0.32 * size);
  ctx.moveTo(x - 0.32 * size, y + 0.32 * size);
  ctx.lineTo(x + 0.32 * size, y - 0.32 * size);
  ctx.stroke();
}

/**
 * A lock: a shackle over a body with a keyhole.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} x Centre x.
 * @param {number} y Centre y.
 * @param {number} size Outer size in pixels.
 * @param {string} color Stroke colour.
 * @param {object} [options] Unused, kept for a uniform signature.
 * @returns {void}
 */
export function drawLock(ctx, x, y, size, color, options) {
  const bodyW = 0.62 * size;
  const bodyH = 0.44 * size;
  const bodyTop = y - 0.04 * size;
  const shackle = 0.19 * size;
  prepare(ctx, size, color, LINE.base);
  roundRect(ctx, x - bodyW / 2, bodyTop, bodyW, bodyH, 0.08 * size);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, bodyTop, shackle, Math.PI, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - shackle, bodyTop);
  ctx.lineTo(x - shackle, bodyTop + 0.07 * size);
  ctx.moveTo(x + shackle, bodyTop);
  ctx.lineTo(x + shackle, bodyTop + 0.07 * size);
  ctx.stroke();
  prepare(ctx, size, color, LINE.thin);
  ctx.beginPath();
  ctx.arc(x, bodyTop + bodyH * 0.42, 0.07 * size, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, bodyTop + bodyH * 0.42 + 0.07 * size);
  ctx.lineTo(x, bodyTop + bodyH * 0.72);
  ctx.stroke();
}

/**
 * An eye: two arcs over a pupil, the mark of something being watched.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} x Centre x.
 * @param {number} y Centre y.
 * @param {number} size Outer size in pixels.
 * @param {string} color Stroke colour.
 * @param {object} [options] Unused, kept for a uniform signature.
 * @returns {void}
 */
export function drawEye(ctx, x, y, size, color, options) {
  const halfW = 0.45 * size;
  const halfH = 0.2 * size;
  const offset = (halfW * halfW - halfH * halfH) / (2 * halfH);
  const radius = halfH + offset;
  const beta = Math.atan2(offset, halfW);
  prepare(ctx, size, color, LINE.base);
  ctx.beginPath();
  ctx.arc(x, y + offset, radius, Math.PI + beta, Math.PI * 2 - beta);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y - offset, radius, beta, Math.PI - beta);
  ctx.stroke();
  prepare(ctx, size, color, LINE.thin);
  ctx.beginPath();
  ctx.arc(x, y, 0.12 * size, 0, Math.PI * 2);
  ctx.stroke();
}

/**
 * Frame corners: the four brackets of a composition guide.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} x Centre x.
 * @param {number} y Centre y.
 * @param {number} size Outer size in pixels.
 * @param {string} color Stroke colour.
 * @param {object} [options] Unused, kept for a uniform signature.
 * @returns {void}
 */
export function drawFrame(ctx, x, y, size, color, options) {
  const half = 0.42 * size;
  const arm = 0.18 * size;
  prepare(ctx, size, color, LINE.base);
  ctx.beginPath();
  const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  for (const corner of corners) {
    const cx = x + corner[0] * half;
    const cy = y + corner[1] * half;
    ctx.moveTo(cx - corner[0] * arm, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy - corner[1] * arm);
  }
  ctx.stroke();
}

/**
 * A rule: a bar with the ticks of a scale, the measuring mark of the set.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} x Centre x.
 * @param {number} y Centre y.
 * @param {number} size Outer size in pixels.
 * @param {string} color Stroke colour.
 * @param {{ticks?: number}} [options] Draw options; ticks is how many divisions.
 * @returns {void}
 */
export function drawRule(ctx, x, y, size, color, options) {
  const ticks = options && options.ticks ? options.ticks : 6;
  const halfW = 0.46 * size;
  const halfH = 0.17 * size;
  prepare(ctx, size, color, LINE.base);
  ctx.beginPath();
  ctx.rect(x - halfW, y - halfH, halfW * 2, halfH * 2);
  ctx.stroke();
  prepare(ctx, size, color, LINE.thin);
  for (let i = 1; i < ticks; i += 1) {
    const tx = x - halfW + (halfW * 2 * i) / ticks;
    const length = i % 3 === 0 ? halfH : halfH * 0.55;
    ctx.beginPath();
    ctx.moveTo(tx, y - halfH);
    ctx.lineTo(tx, y - halfH + length);
    ctx.stroke();
  }
}

/**
 * Every icon the engine can draw.
 * @type {Record<string, {label: string, draw: Function}>}
 */
export const ICONS = {
  arrow: { label: '箭头', draw: drawArrow },
  clock: { label: '时钟', draw: drawClock },
  odometer: { label: '里程表', draw: drawOdometer },
  pin: { label: '定位标记', draw: drawPin },
  wave: { label: '波形', draw: drawWave },
  square: { label: '方形', draw: drawSquare },
  circle: { label: '圆形', draw: drawCircle },
  triangle: { label: '三角形', draw: drawTriangle },
  check: { label: '对勾', draw: drawCheck },
  cross: { label: '叉号', draw: drawCross },
  lock: { label: '锁', draw: drawLock },
  eye: { label: '注视', draw: drawEye },
  frame: { label: '画框角标', draw: drawFrame },
  rule: { label: '标尺', draw: drawRule },
};

/**
 * List the icon names, in registry order.
 * @returns {string[]} Icon names.
 */
export function iconNames() {
  return Object.keys(ICONS);
}

/**
 * List the icons with their Chinese labels, for the CLI and the tests.
 * @returns {{name: string, label: string}[]} Icon entries.
 */
export function listIcons() {
  return iconNames().map((name) => ({ name, label: ICONS[name].label }));
}

/**
 * Draw one icon by name.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {string} name Icon name.
 * @param {number} x Centre x.
 * @param {number} y Centre y.
 * @param {number} size Outer size in pixels.
 * @param {string} color Stroke colour.
 * @param {object} [options] Icon specific draw options.
 * @returns {{label: string, draw: Function}} The icon entry that was drawn.
 */
export function drawIcon(ctx, name, x, y, size, color, options) {
  const icon = ICONS[name];
  if (!icon) {
    throw new Error('unknown icon: ' + name + ' (known icons: ' + iconNames().join(', ') + ')');
  }
  icon.draw(ctx, x, y, size, color, options || {});
  return icon;
}
