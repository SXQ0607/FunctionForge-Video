/**
 * @file The terminal body: real command output typeset into the frame.
 *
 * The terminal draws on the overlay canvas and uses palette tokens with role
 * fallbacks, so it works on light as well as dark palettes.
 */

import { colorToken } from '../../skills/code-frame-video/scripts/tokens.js';

/**
 * Convert a '#RRGGBB' token to an 'rgba(r,g,b,' prefix.
 * Concatenating '0.45)' onto a hex string produces invalid CSS ('#FFB35C0.45)'),
 * which canvas silently ignores. Always build a real rgba() string.
 *
 * @param {string} hex Hex colour.
 * @returns {string} Rgba prefix.
 */
export function rgbaPrefix(hex) {
  const value = parseInt(String(hex).slice(1, 7), 16);
  if (Number.isNaN(value)) return 'rgba(255,255,255,';
  return 'rgba(' + ((value >> 16) & 255) + ',' + ((value >> 8) & 255) + ',' + (value & 255) + ',';
}

/**
 * Resolve the first existing token from a list of role names.
 * @param {string} palette Palette name.
 * @param {string[]} names Role candidates, most specific first.
 * @param {string} fallback Hex fallback.
 * @returns {string} Rgba prefix.
 */
function tokenPrefix(palette, names, fallback) {
  for (const name of names) {
    try {
      return rgbaPrefix(colorToken(palette, 'ui', name));
    } catch {
      continue;
    }
  }
  return rgbaPrefix(fallback);
}

/**
 * Draw a terminal panel.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {object} data Terminal payload from the manifest asset.
 * @param {object} params Layer parameters.
 * @param {number} t Time in seconds.
 * @param {string} palette Palette name.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @returns {void}
 */
export function drawTerminal(ctx, data, params, t, palette, width, height) {
  const startAt = params.startAt || 0;
  if (t < startAt) return;
  if (!data || !data.lines || !data.lines.length) return;

  const x = params.x || 64;
  const y = params.y || Math.round(height * 0.62);
  const panelWidth = params.width || Math.round(width * 0.86);
  const fontSize = params.fontSize || 20;
  const lineHeight = params.lineHeight || Math.round(fontSize * 1.45);
  const accent = tokenPrefix(palette, ['amber', 'accent'], '#FFB35C');
  const ink = tokenPrefix(palette, ['ink'], '#EEF2F6');
  const dim = tokenPrefix(palette, ['dim', 'ink2', 'faint'], '#A0AAB5');
  const chrome = tokenPrefix(palette, ['panel', 'dark', 'void'], '#070B10');
  const title = params.title || data.title || '';
  const panelHeight = lineHeight * (data.lines.length + 2) + 22;
  const fadeIn = Math.min(1, Math.max(0, (t - startAt) / 0.3));

  ctx.save();
  ctx.globalAlpha = (params.opacity === undefined ? 0.94 : params.opacity) * fadeIn;
  ctx.fillStyle = chrome + '0.92)';
  ctx.fillRect(x, y, panelWidth, panelHeight);
  ctx.strokeStyle = accent + '0.45)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, panelWidth - 1, panelHeight - 1);

  ctx.font = '400 ' + Math.round(fontSize * 0.78) + 'px Consolas, "Microsoft YaHei", monospace';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = accent + '0.9)';
  ctx.fillText(title, x + 20, y + 26, panelWidth - 120);
  ctx.fillStyle = dim + '0.85)';
  ctx.textAlign = 'right';
  ctx.fillText('exit ' + data.exitCode, x + panelWidth - 20, y + 26);

  // Clip body text so long command lines can never bleed outside the panel.
  ctx.beginPath();
  ctx.rect(x + 10, y + 34, panelWidth - 20, panelHeight - 42);
  ctx.clip();

  ctx.textAlign = 'left';
  ctx.font = '400 ' + fontSize + 'px Consolas, "Microsoft YaHei", monospace';
  const charsPerSecond = params.charsPerSecond || 90;
  const budget = Math.floor(Math.max(0, t - startAt) * charsPerSecond);
  let used = 0;
  for (let i = 0; i < data.lines.length; i += 1) {
    const line = data.lines[i];
    const remaining = budget - used;
    const shown = remaining <= 0 ? '' : line.slice(0, remaining);
    used += line.length + 1;
    ctx.fillStyle = i === 0 ? ink + '0.95)' : ink + '0.76)';
    const baseline = y + 26 + lineHeight * (i + 1);
    ctx.fillText(shown, x + 20, baseline, panelWidth - 40);
    if (i === data.lines.length - 1 && budget < used) {
      const textWidth = Math.min(panelWidth - 60, ctx.measureText(shown).width);
      ctx.fillStyle = accent + '0.9)';
      ctx.fillRect(x + 24 + textWidth, baseline - fontSize * 0.78, fontSize * 0.5, fontSize * 0.9);
    }
  }
  ctx.restore();
}
