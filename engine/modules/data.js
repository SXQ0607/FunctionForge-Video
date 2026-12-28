/**
 * @file The data layer: figures, bars and lines drawn from a manifest spec.
 *
 * Numbers are the hardest thing to fake and the easiest to get right: they come
 * from the manifest, they count up on a real clock, and the axis, the labels
 * and the units are drawn from the same palette as everything else.
 *
 * @module functionforge/engine/data
 */

import { categoricalPalette, colorToken } from '../../skills/code-frame-video/scripts/tokens.js';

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
  const serif = 'FilmSerif, "Noto Serif SC", serif';
  const ramp = categoricalPalette(spec.palette || 'okabeIto', true);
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
    ctx.font = '600 ' + (spec.fontSize || 176) + 'px ' + serif;
    const text = spec.format ? spec.format(value) : formatNumber(value, spec.decimals);
    ctx.fillText(text, spec.cx === undefined ? width / 2 : spec.cx, spec.cy === undefined ? rect.y + (spec.fontSize || 180) : spec.cy);
    if (spec.unit) {
      ctx.font = '400 32px ' + mono;
      ctx.fillStyle = dim;
      ctx.fillText(spec.unit, spec.cx === undefined ? width / 2 : spec.cx, (spec.cy === undefined ? rect.y + (spec.fontSize || 180) : spec.cy) + 52);
    }
    if (spec.caption) {
      ctx.font = '400 22px ' + mono;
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
    const gap = rect.w * 0.04;
    const barWidth = (rect.w - gap * (series.length + 1)) / series.length;
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    for (let i = 0; i < series.length; i += 1) {
      const item = series[i];
      const barHeight = (rect.h * (item.value / max)) * eased;
      const x = rect.x + gap + i * (barWidth + gap);
      const y = rect.y + rect.h - barHeight;
      const base = seriesColor(i);
      const gradient = ctx.createLinearGradient(0, y, 0, rect.y + rect.h);
      gradient.addColorStop(0, base);
      gradient.addColorStop(1, base + '22');
      ctx.fillStyle = gradient;
      ctx.fillRect(x, y, barWidth, barHeight);
      ctx.font = '500 32px ' + mono;
      ctx.fillStyle = ink;
      ctx.textAlign = 'center';
      ctx.fillText(formatNumber(item.value * eased, spec.decimals), x + barWidth / 2, y - 18);
      ctx.font = '400 24px ' + mono;
      ctx.fillStyle = dim;
      ctx.fillText(item.label, x + barWidth / 2, rect.y + rect.h + 40);
      if (item.note) {
        ctx.font = '400 20px ' + mono;
        ctx.fillStyle = dim;
        ctx.fillText(item.note, x + barWidth / 2, rect.y + rect.h + 70);
      }
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rect.x, rect.y + rect.h);
    ctx.lineTo(rect.x + rect.w, rect.y + rect.h);
    ctx.stroke();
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
      ctx.font = '400 22px ' + mono;
      ctx.fillStyle = dim;
      ctx.textAlign = 'center';
      ctx.fillText(point.item.label, point.x, rect.y + rect.h + 38);
      ctx.fillStyle = ink;
      ctx.font = '400 24px ' + mono;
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
