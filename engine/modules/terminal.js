/**
 * @file The terminal body: real command output typeset into the frame.
 *
 * This is the layer that proves the film is running: it prints the output of a
 * command that really ran, typed out line by line, next to the picture.
 */

import { colorToken } from '../../skills/code-frame-video/scripts/tokens.js';

/**
 * Draw a terminal panel.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {object} data Terminal payload from the manifest asset.
 * @param {object} params Layer parameters.
 * @param {number} t Time in seconds.
 * @param {object} palette Palette name.
 * @param {number} width Frame width.
 * @param {number} height Frame height.
 * @returns {void}
 */
export function drawTerminal(ctx, data, params, t, palette, width, height) {
  if (!data || !data.lines || !data.lines.length) return;
  const x = params.x || 64;
  const y = params.y || Math.round(height * 0.62);
  const panelWidth = params.width || Math.round(width * 0.86);
  const fontSize = params.fontSize || 20;
  const lineHeight = params.lineHeight || Math.round(fontSize * 1.45);
  const chrome = colorToken(palette, 'ui', 'panel');
  const ink = colorToken(palette, 'ui', 'ink');
  const dim = colorToken(palette, 'ui', 'dim');
  const accent = colorToken(palette, 'ui', 'amber');
  const title = params.title || data.title || '';

  ctx.save();
  ctx.globalAlpha = params.opacity === undefined ? 0.94 : params.opacity;
  ctx.fillStyle = 'rgba(4,7,12,0.86)';
  ctx.fillRect(x, y, panelWidth, lineHeight * (data.lines.length + 2) + 22);
  ctx.strokeStyle = accent + '0.45)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, panelWidth - 1, lineHeight * (data.lines.length + 2) + 21);

  ctx.font = '400 ' + Math.round(fontSize * 0.78) + 'px Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = accent + '0.9)';
  ctx.fillText(title, x + 20, y + 26);
  ctx.fillStyle = dim + '0.8)';
  ctx.textAlign = 'right';
  ctx.fillText('exit ' + data.exitCode, x + panelWidth - 20, y + 26);

  ctx.textAlign = 'left';
  ctx.font = '400 ' + fontSize + 'px Consolas, monospace';
  const charsPerSecond = params.charsPerSecond || 90;
  const budget = Math.floor(Math.max(0, t - (params.startAt || 0)) * charsPerSecond);
  let used = 0;
  for (let i = 0; i < data.lines.length; i += 1) {
    const line = data.lines[i];
    const remaining = budget - used;
    const shown = remaining <= 0 ? '' : line.slice(0, remaining);
    used += line.length + 1;
    ctx.fillStyle = i === 0 ? ink + '0.95)' : ink + '0.72)';
    ctx.fillText(shown, x + 20, y + 26 + lineHeight * (i + 1));
    if (i === data.lines.length - 1 && budget < used) {
      ctx.fillStyle = accent + '0.9)';
      ctx.fillRect(x + 22 + ctx.measureText(shown).width, y + 26 + lineHeight * (i + 1) - fontSize * 0.78, fontSize * 0.5, fontSize * 0.9);
    }
  }
  ctx.restore();
}
