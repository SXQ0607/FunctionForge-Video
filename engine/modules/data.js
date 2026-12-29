/**
 * @file The data layer: figures, bars and lines drawn from a manifest spec.
 *
 * Numbers are the hardest thing to fake and the easiest to get right: they come
 * from the manifest, they count up on a real clock, and the axis, the labels
 * and the units are drawn from the same palette as everything else.
 *
 * @module functionforge/engine/data
 */

import { categoricalPalette, colorToken, safeArea, typeRoles } from '../../skills/code-frame-video/scripts/tokens.js';

/**
 * Resolve a palette role into a colour.
 * @param {string} palette Palette name.
 * @param {string} role Role name.
 * @param {string} fallback Role to use when the first one is unknown.
 * @returns {string} Hex colour.
 */
function role(palette, name, fallback) {
  try {
    return colorToken(palette, 'ui', name);
  } catch {
    return colorToken(palette, 'ui', fallback);
  }
}

/**
 * Clamp a number into 0..1.
 * @param {number} x Value.
 * @returns {number} Clamped value.
 */
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * Draw a data visual.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {object} spec Data spec from the manifest.
 * @param {object} params Layer parameters.
 * @param {number} t Time in seconds.
 * @param {string} palette Palette name.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @returns {void}
 */
export function drawData(ctx, spec, params, t, palette, width, height) {
  if (!spec) return;
  const start = params.startAt || 0;
  const duration = params.duration === undefined ? 1.6 : params.duration;
  const progress = clamp01((t - start) / (duration || 1));
  const eased = 1 - Math.pow(1 - progress, 3);
  const rect = spec.rect || { x: 80, y: Math.round(height * 0.38), w: width - 160, h: Math.round(height * 0.3) };
  const ink = role(palette, params.inkRole || 'ink', 'ink');
  const dim = role(palette, params.dimRole || 'dim', 'faint');
  const accent = role(palette, params.accentRole || 'amber', 'accent');
  const mono = 'Consolas, "Microsoft YaHei", monospace';
  const ROLES = typeRoles(palette, height > width ? 'v' : 'h');
  const rf = (role, fallback) => (ROLES[role] && ROLES[role].size ? ROLES[role].size : fallback) + 'px';
  const serif = 'FilmSerif, "Noto Serif SC", serif';
  const darkBg = palette !== 'paper' && palette !== 'dawn';
  const ramp = categoricalPalette(spec.palette || 'okabeIto', darkBg);
  /**
   * Colour of one series: an explicit role wins, otherwise the categorical ramp.
   * @param {number} index Series index.
   * @returns {string} Hex colour.
   */
  const seriesColor = (index) => {
    const named = (spec.colors || [])[index];
    if (named) {
      try {
        return colorToken(palette, 'ui', named);
      } catch {
        return ramp[index % ramp.length];
      }
    }
    return ramp[index % ramp.length];
  };

  if (spec.kind === 'figure') {
    const value = (spec.value || 0) * eased;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = ink;
    ctx.font = '600 ' + (spec.fontSize || (ROLES.hero && ROLES.hero.size) || 176) + 'px ' + serif;
    const text = spec.format ? spec.format(value) : formatNumber(value, spec.decimals);
    ctx.fillText(text, spec.cx === undefined ? width / 2 : spec.cx, spec.cy === undefined ? rect.y + (spec.fontSize || 180) : spec.cy);
    if (spec.unit) {
      ctx.font = '400 ' + rf('body', 32) + ' ' + mono;
      ctx.fillStyle = dim;
      ctx.fillText(spec.unit, spec.cx === undefined ? width / 2 : spec.cx, (spec.cy === undefined ? rect.y + (spec.fontSize || 180) : spec.cy) + 52);
    }
    if (spec.caption) {
      ctx.font = '400 ' + rf('caption', 22) + ' ' + mono;
      ctx.fillStyle = accent;
      ctx.fillText(spec.caption, spec.cx === undefined ? width / 2 : spec.cx, (spec.cy === undefined ? rect.y + (spec.fontSize || 180) : spec.cy) + 104);
    }
    ctx.restore();
    return;
  }

  const series = spec.series || [];
  if (!series.length) return;
  const max = spec.max || Math.max.apply(null, series.map((item) => item.value)) * 1.15;

  if (spec.kind === 'bars') {
    const slotWidth = rect.w / series.length;
    const barWidth = Math.min(slotWidth * 0.68, spec.barWidth || 160);
    // Reserve space below axisY for label + note (106px) and subtitle plate (~200px).
    const subtitleTop = height * (1 - safeArea(height > width ? 'v' : 'h').bottom) - 158 - 46;
    const axisY = Math.min(rect.y + rect.h, subtitleTop - 48 - 68);
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    // Reference gridlines and scale labels so bars have a readable y-scale.
    for (let step = 0; step <= 4; step += 1) {
      const gy = axisY - (rect.h * step) / 4;
      ctx.strokeStyle = dim;
      ctx.globalAlpha = step === 0 ? 0.45 : 0.16;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(rect.x, gy);
      ctx.lineTo(rect.x + rect.w, gy);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.font = '400 ' + rf('code', 20) + ' ' + mono;
      ctx.fillStyle = dim;
      ctx.textAlign = 'right';
      ctx.fillText(formatNumber((max * step) / 4, spec.decimals), rect.x - 14, gy + 6);
    }
    for (let i = 0; i < series.length; i += 1) {
      const item = series[i];
      const barHeight = Math.max(0, (rect.h * (item.value / max)) * eased);
      const x = rect.x + slotWidth * i + (slotWidth - barWidth) / 2;
      const y = axisY - barHeight;
      const base = seriesColor(i);
      const gradient = ctx.createLinearGradient(0, y, 0, axisY);
      gradient.addColorStop(0, base);
      gradient.addColorStop(1, base + '55');
      ctx.fillStyle = gradient;
      ctx.fillRect(x, y, barWidth, barHeight);
      ctx.font = '500 ' + rf('body', 32) + ' ' + mono;
      ctx.fillStyle = ink;
      ctx.textAlign = 'center';
      ctx.fillText(formatNumber(item.value * eased, spec.decimals), x + barWidth / 2, y - 16);
      ctx.font = '400 ' + rf('caption', 22) + ' ' + mono;
      ctx.fillStyle = ink;
      ctx.fillText(item.label, x + barWidth / 2, axisY + 38);
      if (item.note) {
        ctx.font = '400 ' + rf('code', 20) + ' ' + mono;
        ctx.fillStyle = dim;
        ctx.fillText(item.note, x + barWidth / 2, axisY + 68);
      }
    }
    ctx.restore();
    return;
  }

  if (spec.kind === 'line') {
    const points = series.map((item, index) => ({
      x: rect.x + (rect.w * index) / Math.max(1, series.length - 1),
      y: rect.y + rect.h - (rect.h * (item.value / max)) * eased,
      item,
    }));
    ctx.save();
    ctx.beginPath();
    points.forEach((point, index) => {
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.lineTo(points[points.length - 1].x, rect.y + rect.h);
    ctx.lineTo(points[0].x, rect.y + rect.h);
    ctx.closePath();
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.globalAlpha = 1;
    for (const point of points) {
      ctx.beginPath();
      ctx.arc(point.x, point.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = seriesColor(points.indexOf(point));
      ctx.fill();
      ctx.font = '400 ' + rf('caption', 22) + ' ' + mono;
      ctx.fillStyle = dim;
      ctx.textAlign = 'center';
      ctx.fillText(point.item.label, point.x, rect.y + rect.h + 38);
      ctx.fillStyle = ink;
      ctx.font = '400 ' + rf('caption', 22) + ' ' + mono;
      ctx.fillText(formatNumber(point.item.value * eased, spec.decimals), point.x, point.y - 20);
    }
    ctx.restore();
  }
}

/**
 * Format a number with the given precision.
 * @param {number} value Value.
 * @param {number} [decimals] Decimal places.
 * @returns {string} Formatted number.
 */
export function formatNumber(value, decimals) {
  const places = decimals === undefined ? 1 : decimals;
  return Number(value).toFixed(places);
}
