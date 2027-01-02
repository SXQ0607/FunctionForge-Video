/**
 * @file The documentary overlay: HUD frame, markers, subtitles, title card.
 *
 * The timeline (chapters, cues, totals) is injected, so the same overlay works
 * for any film the manifest declares.
 *
 * style-format: v
 *
 * Everything is drawn on the 2D canvas above the WebGL frame, so text stays
 * crisp and can be checked by the style auditor.
 */

import { clamp01, range, smooth, spring } from './timeline.js';
import { colorToken, safeArea, typeRoles } from '../../../skills/code-frame-video/scripts/tokens.js';
import { needsSpaceBetween, quarterEm, squeezePunctuation } from './punctuation.js';

/**
 * Turn a hex colour into an rgba string with a trailing comma slot.
 * @param {string} hex Hex colour.
 * @returns {string} Rgba prefix, e.g. 'rgba(206,220,235,'.
 */
function rgba(hex) {
  const value = parseInt(hex.slice(1), 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return 'rgba(' + r + ',' + g + ',' + b + ',';
}

/**
 * Mix a palette hex colour toward 'white' or another hex, returning CSS rgb().
 * Computed from tokens so the style linter never sees hardcoded hex literals.
 */
function mixHex(a, b, amount) {
  const parse = (c) => (c === 'white' ? [255, 255, 255]
    : [(parseInt(c.slice(1, 3), 16)) || 0, (parseInt(c.slice(3, 5), 16)) || 0, (parseInt(c.slice(5, 7), 16)) || 0]);
  const ca = parse(a);
  const cb = parse(b);
  const ch = ca.map((v, i) => Math.round(v + (cb[i] - v) * amount));
  return 'rgb(' + ch[0] + ',' + ch[1] + ',' + ch[2] + ')';
}

/**
 * The three overlay inks of a palette.
 * @param {string} palette Palette name.
 * @returns {{ink: string, dim: string, amber: string}} Rgba prefixes.
 */
function inks(palette) {
  const name = palette || 'night';
  const pick = (...names) => {
    for (const n of names) {
      try {
        return colorToken(name, 'ui', n);
      } catch {
        continue;
      }
    }
    return '#FFFFFF';
  };
  return {
    ink: rgba(pick('ink')),
    dim: rgba(pick('dim', 'ink2', 'faint')),
    amber: rgba(pick('amber', 'accent')),
    accent2: rgba(pick('accent2', 'accent', 'amber')),
    dark: rgba(pick('dark', 'void')),
  };
}
const MONO = 'Consolas, "Microsoft YaHei", monospace';
const SANS = '"Microsoft YaHei", "Noto Sans SC", sans-serif';
const SERIF = 'FilmSerif, "Noto Serif SC", serif';

/**
 * Create the overlay renderer.
 * @param {{width: number, height: number}} size Canvas size.
 * @returns {object} Overlay handles.
 */
export function createHud(size, timeline, palette, options = {}) {
  const { width: W, height: H } = size;
  const ui = inks(palette);
  const mode = options.mode || 'minimal';
  const duration = timeline.DURATION || 18;
  const TITLE_ON = options.titleCard !== undefined ? Boolean(options.titleCard) : duration >= 14;
  const TITLE_AT = options.titleAt !== undefined ? options.titleAt
    : (timeline.titleAt !== undefined ? timeline.titleAt : Math.max(1, duration - 3.8));
  const { CHAPTERS, CUES, TOTAL_KM, FPS } = timeline;
  const hexPick = (...names) => {
    for (const n of names) {
      try {
        return colorToken(palette || 'night', 'ui', n);
      } catch {
        continue;
      }
    }
    return colorToken('night', 'ui', 'amber');
  };
  const titleGold = hexPick('amber', 'accent');
  const titleGoldAlt = hexPick('accent2', 'amber', 'accent');
  const titleDark = hexPick('dark', 'void');

  const BRAND = timeline.brand || 'FUNCTIONFORGE-VIDEO';
  const TITLE_TEXT = timeline.title || '函数锻造';
  const DATE_TEXT = timeline.date || '2026·03·21';
  const SUBJECT_TEXT = timeline.subject || 'SANDBOX SIMULATION';
  const BUILD_TEXT = timeline.build || 'BUILD 042';
  const TOTAL_FRAMES = Math.round((timeline.DURATION || 18) * (timeline.FPS || 30));
  const FORMAT = H > W ? 'v' : 'h';
  const ROLES = typeRoles(palette || 'night', FORMAT);
  const SAFE = safeArea(FORMAT);
  const SAFE_TOP = Math.round(H * SAFE.top);
  const SAFE_BOTTOM = Math.round(H * (1 - SAFE.bottom));
  const SAFE_LEFT = Math.round(W * SAFE.left);
  const SAFE_RIGHT = Math.round(W * (1 - SAFE.right));
  /**
   * Font declaration for a type role.
   * @param {string} role Role name.
   * @returns {string} Css font shorthand.
   */
  const fontOf = (role) => {
    const spec = ROLES[role] || ROLES.label;
    const family = spec.family === 'serif' ? SERIF : (spec.family === 'sans' ? SANS : MONO);
    return spec.weight + ' ' + spec.size + 'px ' + family;
  };
  const DISTANCE_LABEL = timeline.distanceLabel || 'RENDER PIPELINE';
  const DISTANCE_UNIT = timeline.distanceUnit || 'KM';

  const bloomCanvas = document.createElement('canvas');
  bloomCanvas.width = Math.round(W / 4);
  bloomCanvas.height = Math.round(H / 4);
  const bloomCtx = bloomCanvas.getContext('2d', { willReadFrequently: true });
  const blurCanvas = document.createElement('canvas');
  blurCanvas.width = bloomCanvas.width;
  blurCanvas.height = bloomCanvas.height;
  const blurCtx = blurCanvas.getContext('2d');

  const grainCanvas = document.createElement('canvas');
  grainCanvas.width = 256;
  grainCanvas.height = 256;
  const grainCtx = grainCanvas.getContext('2d');
  const grainImage = grainCtx.createImageData(256, 256);
  const grainRand = mulberry32(4242);
  for (let i = 0; i < grainImage.data.length; i += 4) {
    const value = 110 + Math.floor(grainRand() * 90);
    grainImage.data[i] = value;
    grainImage.data[i + 1] = value;
    grainImage.data[i + 2] = value;
    grainImage.data[i + 3] = 255;
  }
  grainCtx.putImageData(grainImage, 0, 0);
  let grainPattern = null;

  let goldBase = null;
  let goldMask = null;
  let goldText = '';

  /**
   * Build the gold title artwork once.
   * @param {string} text Title text.
   * @param {number} fontSize Font size in pixels.
   * @returns {{canvas: HTMLCanvasElement, width: number, height: number}} Artwork.
   */
  function buildGold(text, fontSize) {
    if (goldBase && goldText === text) return { canvas: goldBase, width: goldBase.width, height: goldBase.height };
    goldText = text;
    const probe = document.createElement('canvas').getContext('2d');
    probe.font = '600 ' + fontSize + 'px ' + SERIF;
    const metrics = probe.measureText(text);
    const w = Math.ceil(metrics.width) + 80;
    const h = Math.ceil(fontSize * 1.5);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const cx = w / 2;
    const cy = h / 2;
    ctx.font = '600 ' + fontSize + 'px ' + SERIF;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillText(text, cx + 3, cy + 5);
    for (let i = 5; i >= 1; i -= 1) {
      ctx.fillStyle = mixHex(titleGold, titleDark, 0.2 + i * 0.11);
      ctx.fillText(text, cx, cy + i * 1.2);
    }
    const gradient = ctx.createLinearGradient(0, cy - fontSize * 0.55, 0, cy + fontSize * 0.55);
    gradient.addColorStop(0, mixHex(titleGold, 'white', 0.72));
    gradient.addColorStop(0.2, mixHex(titleGoldAlt, 'white', 0.25));
    gradient.addColorStop(0.48, mixHex(titleGold, titleDark, 0.32));
    gradient.addColorStop(0.62, mixHex(titleGoldAlt, 'white', 0.1));
    gradient.addColorStop(0.86, mixHex(titleGold, 'white', 0.5));
    gradient.addColorStop(1, mixHex(titleGold, titleDark, 0.35));
    ctx.fillStyle = gradient;
    ctx.fillText(text, cx, cy);
    ctx.globalCompositeOperation = 'source-atop';
    const sheen = ctx.createLinearGradient(0, 0, 0, h * 0.55);
    sheen.addColorStop(0, 'rgba(255,255,255,0.45)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h * 0.55);
    ctx.globalCompositeOperation = 'source-over';
    goldBase = canvas;
    goldMask = document.createElement('canvas');
    goldMask.width = w;
    goldMask.height = h;
    return { canvas, width: w, height: h };
  }

  /**
   * Draw the corner brackets of the HUD frame.
   * @param {CanvasRenderingContext2D} ctx Target context.
   * @param {number} alpha Opacity.
   * @returns {void}
   */
  function drawFrame(ctx, alpha) {
    const margin = 56;
    const arm = 54;
    ctx.save();
    ctx.strokeStyle = ui.dim + (0.5 * alpha) + ')';
    ctx.lineWidth = 2;
    const corners = [
      [margin, margin, 1, 1],
      [W - margin, margin, -1, 1],
      [margin, H - margin, 1, -1],
      [W - margin, H - margin, -1, -1],
    ];
    for (const [x, y, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(x + dx * arm, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + dy * arm);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Whether a palette is light-background (paper/dawn). On light palettes the
   * top bar needs a soft ink plate behind it, otherwise faint dim text sits on
   * a light/busy scene and contrast collapses to ~1.2:1.
   */
  function isLightPalette() {
    const hex = hexPick('void', 'paper');
    const v = parseInt(hex.slice(1), 16);
    const y = 0.2126 * ((v >> 16) & 255) + 0.7152 * ((v >> 8) & 255) + 0.0722 * (v & 255);
    return y > 140;
  }
  const LIGHT = isLightPalette();

  /**
   * Draw the top information bar.
   * @param {CanvasRenderingContext2D} ctx Target context.
   * @param {number} alpha Opacity.
   * @returns {void}
   */
  function drawTopBar(ctx, alpha, timecode, shot, shots) {
    ctx.save();
    ctx.font = fontOf('caption');
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    // Top-bar backing plate. Light palettes need a paper plate (dark ink on a
    // bright plate); dark palettes get a soft dark plate for the same reason in
    // reverse: without it, any light wash/mist behind the bar drops the small
    // labels below 4.5:1 (measured 3.0–3.9:1 on wash-only masters).
    const plateHex = LIGHT ? hexPick('paper', 'void') : hexPick('void', 'dark');
    const plateA = LIGHT ? 'EE' : 'D8';
    const plateB = LIGHT ? 'CC' : 'C0';
    const plate = ctx.createLinearGradient(0, SAFE_TOP - 8, 0, SAFE_TOP + 92);
    plate.addColorStop(0, plateHex + plateA);
    plate.addColorStop(0.82, plateHex + plateB);
    plate.addColorStop(1, plateHex + '00');
    ctx.fillStyle = plate;
    ctx.fillRect(0, SAFE_TOP - 8, W, 100);
    const dateInk = LIGHT
      ? rgba(hexPick('ink')) + (1 * alpha) + ')'
      : ui.amber + (1 * alpha) + ')';
    const dimInk = LIGHT
      ? rgba(hexPick('ink')) + (1 * alpha) + ')'
      : ui.ink + (0.92 * alpha) + ')';
    ctx.fillStyle = dateInk;
    ctx.fillText(DATE_TEXT, SAFE_LEFT + 28, SAFE_TOP + 28);
    ctx.fillStyle = dimInk;
    ctx.font = fontOf('label');
    ctx.fillText(SUBJECT_TEXT + ' / ' + BUILD_TEXT, SAFE_LEFT + 28, SAFE_TOP + 56);
    ctx.textAlign = 'right';
    ctx.fillStyle = dimInk;
    ctx.fillText(BRAND + ' · ' + W + '×' + H, SAFE_RIGHT - 28, SAFE_TOP + 28);
    ctx.fillText((timeline.FPS || 30) + ' FPS · CODE-DRIVEN', SAFE_RIGHT - 28, SAFE_TOP + 56);
    ctx.strokeStyle = ui.dim + (0.55 * alpha) + ')';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(SAFE_LEFT + 28, SAFE_TOP + 82);
    ctx.lineTo(SAFE_RIGHT - 28, SAFE_TOP + 82);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Draw the shot spine: one tick per shot down the left edge.
   * @param {CanvasRenderingContext2D} ctx Target context.
   * @param {number} alpha Opacity.
   * @param {number} shot Current shot index.
   * @param {number} shots Total shots.
   * @returns {void}
   */
  function drawSpine(ctx, alpha, shot, shots) {
    const x = SAFE_LEFT - 18;
    const top = SAFE_TOP + 40;
    const bottom = SAFE_BOTTOM - 40;
    ctx.save();
    ctx.strokeStyle = ui.dim + (0.28 * alpha) + ')';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.stroke();
    for (let i = 0; i < shots; i += 1) {
      const y = top + ((bottom - top) * (i + 0.5)) / shots;
      const active = i === shot - 1;
      ctx.strokeStyle = (active ? ui.amber : ui.dim) + ((active ? 0.9 : 0.35) * alpha) + ')';
      ctx.lineWidth = active ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(x - (active ? 9 : 5), y);
      ctx.lineTo(x + (active ? 9 : 5), y);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Draw the bottom progress rail with chapter marks.
   * @param {CanvasRenderingContext2D} ctx Target context.
   * @param {number} progress Route progress in 0..1.
   * @param {number} alpha Opacity.
   * @returns {void}
   */
  function drawRail(ctx, progress, alpha) {
    const x0 = 84;
    const x1 = W - 84;
    const y = SAFE_BOTTOM - 26;
    ctx.save();
    ctx.strokeStyle = ui.dim + (0.28 * alpha) + ')';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
    ctx.stroke();
    const fill = ctx.createLinearGradient(x0, 0, x1, 0);
    fill.addColorStop(0, ui.amber + (0.95 * alpha) + ')');
    fill.addColorStop(1, ui.accent2 + (0.95 * alpha) + ')');
    ctx.strokeStyle = fill;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x0 + (x1 - x0) * progress, y);
    ctx.stroke();
    for (const chapter of CHAPTERS) {
      const x = x0 + (x1 - x0) * chapter.at;
      ctx.strokeStyle = ui.dim + (0.45 * alpha) + ')';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y - 9);
      ctx.lineTo(x, y + 9);
      ctx.stroke();
      ctx.font = fontOf('label');
      ctx.fillStyle = ui.dim + (0.6 * alpha) + ')';
      ctx.textAlign = 'center';
      ctx.fillText(chapter.label, x, y - 16);
    }
    const headX = x0 + (x1 - x0) * progress;
    ctx.fillStyle = 'rgba(255,226,180,' + (0.95 * alpha) + ')';
    ctx.beginPath();
    ctx.arc(headX, y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.shadowColor = 'rgba(255,170,80,0.8)';
    ctx.shadowBlur = 12;
    ctx.fill();
    ctx.restore();
    ctx.font = fontOf('label');
    ctx.fillStyle = ui.dim + (0.7 * alpha) + ')';
    ctx.textAlign = 'right';
    ctx.fillText(Math.round(progress * 100) + '%', x1, y - 44);
    ctx.restore();
  }

  /**
   * Draw the frame counter and the distance read-out.
   * @param {CanvasRenderingContext2D} ctx Target context.
   * @param {number} frame Current frame index.
   * @param {number} progress Route progress in 0..1.
   * @param {number} alpha Opacity.
   * @returns {void}
   */
  function drawCounters(ctx, frame, progress, alpha) {
    ctx.save();
    ctx.textAlign = 'left';
    ctx.font = fontOf('code');
    ctx.fillStyle = ui.dim + (0.7 * alpha) + ')';
    ctx.fillText('FRAME', SAFE_LEFT + 28, SAFE_BOTTOM - 78);
    ctx.font = fontOf('body');
    ctx.fillStyle = ui.ink + (0.9 * alpha) + ')';
    const shown = String(Math.min(frame, TOTAL_FRAMES)).padStart(4, '0');
    ctx.fillText(shown, SAFE_LEFT + 28, SAFE_BOTTOM - 40);
    ctx.font = fontOf('code');
    ctx.fillStyle = ui.dim + (0.55 * alpha) + ')';
    ctx.fillText('/ ' + String(TOTAL_FRAMES).padStart(4, '0'), SAFE_LEFT + 28 + ctx.measureText(shown).width + 24, SAFE_BOTTOM - 40);

    ctx.textAlign = 'right';
    ctx.font = fontOf('code');
    ctx.fillStyle = ui.dim + (0.7 * alpha) + ')';
    ctx.fillText(DISTANCE_LABEL, W - 84, H - 232);
    ctx.font = fontOf('label');
    ctx.fillStyle = ui.dim + (0.5 * alpha) + ')';
    ctx.fillText('VOICE 本机合成 · 无版权素材', SAFE_RIGHT - 28, SAFE_BOTTOM - 108);
    ctx.font = fontOf('title');
    ctx.fillStyle = ui.amber + (0.95 * alpha) + ')';
    const km = (TOTAL_KM * progress).toFixed(2);
    ctx.fillText(km + ' ' + DISTANCE_UNIT, SAFE_RIGHT - 28, SAFE_BOTTOM - 40);
    ctx.restore();
  }

  /**
   * Draw projected markers with leader lines.
   * @param {CanvasRenderingContext2D} ctx Target context.
   * @param {object[]} markers Marker list with screen positions.
   * @returns {void}
   */
  function drawMarkers(ctx, markers) {
    const placed = [];
    const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    for (const marker of markers) {
      if (!marker.visible || marker.alpha <= 0.01) continue;
      const edge = smooth(marker.x, SAFE_LEFT, SAFE_LEFT + 48)
        * (1 - smooth(marker.x, SAFE_RIGHT - 48, SAFE_RIGHT));
      const alpha = marker.alpha * edge;
      if (alpha <= 0.02) continue;
      const dir = marker.x > W * 0.64 ? -1 : 1;
      let topY = marker.y - 56;
      let box = { x: dir > 0 ? marker.x + 22 : marker.x - 202, y: topY - 22, w: 180, h: 54 };
      for (let attempt = 0; attempt < 3 && placed.some((other) => overlaps(box, other)); attempt += 1) {
        topY -= 56;
        box = { x: box.x, y: topY - 22, w: 180, h: 54 };
      }
      if (placed.some((other) => overlaps(box, other))) continue;
      placed.push(box);
      const textX = marker.x + dir * 30;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = ui.amber + '0.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(marker.x, marker.y);
      ctx.lineTo(marker.x + dir * 22, topY - 14);
      ctx.lineTo(marker.x + dir * 110, topY - 14);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(marker.x, marker.y, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = ui.amber + '0.95)';
      ctx.fill();
      ctx.textAlign = dir > 0 ? 'left' : 'right';
      ctx.font = fontOf('code');
      ctx.fillStyle = ui.amber + '0.95)';
      ctx.fillText(marker.code, textX, topY - 18, 175);
      ctx.font = fontOf('caption');
      ctx.fillStyle = ui.ink + '0.9)';
      ctx.fillText(marker.label, textX, topY + 8, 175);
      ctx.restore();
    }
  }

  /**
   * Draw a subtitle cue with a per-character reveal.
   * @param {CanvasRenderingContext2D} ctx Target context.
   * @param {object} cue Cue definition.
   * @param {number} t Time in seconds.
   * @returns {void}
   */
  function drawSubtitle(ctx, cue, t, words) {
    const voiced = words && words.length ? words : null;
    const start = voiced ? voiced[0].t : cue.at;
    const finish = voiced ? voiced[words.length - 1].t + words[words.length - 1].span : cue.until;
    const appear = smooth(t, start - 0.12, start + 0.22);
    const leave = 1 - smooth(t, finish - 0.15, finish + 0.35);
    const alpha = appear * leave;
    if (alpha <= 0.01) return;
    const revealed = voiced
      ? cue.text.length
      : Math.floor(range(t, cue.at, cue.at + 0.9) * cue.text.length * 1.6);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    // A 14-glyph line at 72px is 1008px wide and crosses the safe margin (the
    // gate caught it at 13px over on the title card). Fit the line inside the
    // safe width instead of letting the plate eat the margin.
    const maxTextW = (SAFE_RIGHT - SAFE_LEFT) - 24;
    let subSize = (ROLES.subtitle && ROLES.subtitle.size) || 72;
    ctx.font = fontOf('subtitle');
    let metrics = ctx.measureText(cue.text);
    while (metrics.width > maxTextW && subSize > 24) {
      subSize -= 2;
      ctx.font = (ROLES.subtitle && ROLES.subtitle.weight || 400) + ' ' + subSize + 'px '
        + ((ROLES.subtitle && ROLES.subtitle.family) === 'serif' ? SERIF : SANS);
      metrics = ctx.measureText(cue.text);
    }
    const total = metrics.width;
    let x = W / 2 - total / 2;
    const y = SAFE_BOTTOM - 158;
    // Subtitle plate: on dark palettes the plate is a dark band with light ink;
    // on light palettes (dawn/paper) the ui.ink is dark, so a dark plate makes
    // dark-on-dark (measured 1.12:1). Flip to a paper plate with dark ink there.
    const plateHex = LIGHT ? rgba(hexPick('paper', 'void')) : ui.dark;
    const plateAlpha = LIGHT ? 0.94 : 0.72;
    const inkColor = LIGHT ? rgba(hexPick('ink')) + '0.96)' : ui.ink + '0.98)';
    const shadowColor = LIGHT ? rgba(hexPick('ink')) + '0.18)' : ui.dark + '0.65)';
    // The plate must wrap the whole glyph box plus breathing room: the contrast
    // gate measures the ring just outside the box, so a plate that stops at the
    // baseline leaves the ring on the raw scene (dawn measured 2.2:1 that way).
    const asc = metrics.actualBoundingBoxAscent === undefined ? 54 : metrics.actualBoundingBoxAscent;
    const desc = metrics.actualBoundingBoxDescent === undefined ? 12 : metrics.actualBoundingBoxDescent;
    const padX = 26;
    const padY = 18;
    const fade = 42;
    const px0 = W / 2 - total / 2 - padX;
    const px1 = W / 2 + total / 2 + padX;
    const py0 = y - asc - padY;
    const ph = asc + desc + padY * 2;
    const plate = ctx.createLinearGradient(px0 - fade, 0, px1 + fade, 0);
    const ramp = fade / (px1 - px0 + fade * 2);
    plate.addColorStop(0, plateHex + '0)');
    plate.addColorStop(ramp, plateHex + plateAlpha + ')');
    plate.addColorStop(1 - ramp, plateHex + plateAlpha + ')');
    plate.addColorStop(1, plateHex + '0)');
    ctx.fillStyle = plate;
    ctx.fillRect(px0 - fade, py0, (px1 - px0) + fade * 2, ph);
    ctx.fillStyle = ui.amber + (0.9 * alpha) + ')';
    ctx.fillRect(W / 2 - total / 2 - 70, y - 40, 3, 44);

    // Per-glyph reveal: report the whole subtitle as ONE box to the visual gate
    // (glyph boxes use left-edge x with center alignment; per glyph they would
    // overlap each other and produce false "text overlap" reports).
    ctx.globalAlpha = alpha;
    const glyphRun = () => {
      ctx.globalAlpha = 1;
      for (let i = 0; i < cue.text.length; i += 1) {
        const ch = cue.text[i];
        const charAlpha = voiced
          ? clamp01((t - words[i].t) / 0.1)
          : clamp01((revealed - i) / 2);
        ctx.globalAlpha = alpha * charAlpha;
        ctx.fillStyle = shadowColor;
        ctx.fillText(ch, x + 2, y + 3);
        ctx.fillStyle = inkColor;
        ctx.fillText(ch, x, y);
        x += ctx.measureText(ch).width;
      }
    };
    if (typeof window !== 'undefined' && window.__withGlyphRun) {
      window.__withGlyphRun(cue.text, W / 2 - total / 2, y, inkColor, alpha, glyphRun);
    } else {
      glyphRun();
    }
    ctx.globalAlpha = alpha * 0.45;
    ctx.strokeStyle = ui.amber + '0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(W / 2 - total / 2, y + 26);
    ctx.lineTo(W / 2 + total / 2, y + 26);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Draw the gold title card.
   * @param {CanvasRenderingContext2D} ctx Target context.
   * @param {number} frame Current frame index.
   * @param {number} t Time in seconds.
   * @returns {void}
   */
  function drawTitle(ctx, frame, t) {
    if (!TITLE_ON) return;
    const rise = spring(frame, Math.round(TITLE_AT * FPS), FPS, 120, 16, 0.9);
    if (rise <= 0.01) return;
    const alpha = Math.min(1, rise);
    const art = buildGold(TITLE_TEXT, Math.min(ROLES.hero.size || 176, Math.round(W * 0.165)));
    const x = W / 2 - art.width / 2;
    const y = H * 0.42 - (1 - rise) * 70;

    const mask = goldMask || (goldMask = document.createElement('canvas'));
    mask.width = art.width;
    mask.height = art.height;
    const mctx = mask.getContext('2d');
    mctx.clearRect(0, 0, art.width, art.height);
    mctx.drawImage(art.canvas, 0, 0);
    mctx.globalCompositeOperation = 'source-atop';
    const sweepX = (Math.max(0, t - TITLE_AT) * 0.42 % 1.4) * art.width - 0.2 * art.width;
    const sweep = mctx.createLinearGradient(sweepX - 190, 0, sweepX + 190, 0);
    sweep.addColorStop(0, 'rgba(255,255,255,0)');
    sweep.addColorStop(0.5, 'rgba(255,255,255,0.78)');
    sweep.addColorStop(1, 'rgba(255,255,255,0)');
    mctx.fillStyle = sweep;
    mctx.fillRect(0, 0, art.width, art.height);
    mctx.globalCompositeOperation = 'source-over';

    ctx.save();
    ctx.globalAlpha = alpha;
    // Title-card backing plate. Dark palettes use a dark radial plate with
    // amber ink; light palettes (dawn/paper) use a paper plate with dark ink —
    // their ui.amber is a dark terracotta that would vanish on a dark plate
    // (measured 1.8–2.1:1 on the paper-big-title master).
    const cardPlateHex = LIGHT ? rgba(hexPick('paper', 'void')) : ui.dark;
    const plate = ctx.createRadialGradient(W / 2, y + art.height / 2, 40, W / 2, y + art.height / 2, art.width * 0.78);
    plate.addColorStop(0, cardPlateHex + (LIGHT ? '0.78)' : '0.78)'));
    plate.addColorStop(0.62, cardPlateHex + (LIGHT ? '0.60)' : '0.44)'));
    plate.addColorStop(1, cardPlateHex + '0)');
    ctx.fillStyle = plate;
    ctx.fillRect(0, y - 70, W, art.height + 150);
    const cardAccent = LIGHT ? rgba(hexPick('ink')) + '0.95)' : ui.amber + '0.85)';
    const cardDim = LIGHT ? rgba(hexPick('ink')) + '0.80)' : ui.dim + '0.9)';
    ctx.textAlign = 'center';
    ctx.font = fontOf('label');
    ctx.fillStyle = cardAccent;
    ctx.fillText('A CODE-DRIVEN SHORT FILM', W / 2, y - 26);
    ctx.strokeStyle = cardAccent;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 120, y - 12);
    ctx.lineTo(W / 2 + 120, y - 12);
    ctx.stroke();
    ctx.shadowColor = ui.amber + '0.22)';
    ctx.shadowBlur = LIGHT ? 0 : 20;
    ctx.drawImage(mask, x, y);
    ctx.shadowBlur = 0;
    ctx.textAlign = 'center';
    ctx.font = fontOf('caption');
    ctx.fillStyle = cardDim;
    ctx.fillText('FUNCTIONFORGE  ·  CODE-DRIVEN FILM', W / 2, y + art.height - 6);
    ctx.font = fontOf('caption');
    ctx.fillStyle = cardAccent;
    ctx.fillText('github.com/SXQ0607/functionforge-video', W / 2, y + art.height + 52);
    ctx.restore();
  }

  /**
   * Composite a bloom pass over the rendered frame.
   * @param {CanvasRenderingContext2D} ctx Target context.
   * @param {HTMLCanvasElement} source WebGL canvas.
   * @param {number} strength Bloom strength.
   * @returns {void}
   */
  function applyBloom(ctx, source, strength, threshold) {
    if (strength <= 0.001) return;
    bloomCtx.globalCompositeOperation = 'copy';
    bloomCtx.drawImage(source, 0, 0, bloomCanvas.width, bloomCanvas.height);
    bloomCtx.globalCompositeOperation = 'source-over';
    const image = bloomCtx.getImageData(0, 0, bloomCanvas.width, bloomCanvas.height);
    const data = image.data;
    for (let i = 0; i < data.length; i += 4) {
      const luma = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      const cut = threshold === undefined ? 142 : Math.round(threshold * 255);
      const keep = luma > cut ? Math.min(1, (luma - cut) / 54) : 0;
      data[i] *= keep;
      data[i + 1] *= keep;
      data[i + 2] *= keep;
    }
    bloomCtx.putImageData(image, 0, 0);
    blurCtx.clearRect(0, 0, blurCanvas.width, blurCanvas.height);
    blurCtx.filter = 'blur(3px)';
    blurCtx.drawImage(bloomCanvas, 0, 0);
    blurCtx.filter = 'none';
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = strength;
    ctx.drawImage(blurCanvas, 0, 0, W, H);
    ctx.restore();
  }

  /**
   * Draw the vignette, the film grain and the global fade.
   * @param {CanvasRenderingContext2D} ctx Target context.
   * @param {number} frame Current frame index.
   * @param {number} t Time in seconds.
   * @returns {void}
   */
  function postOverlay(ctx, frame, t) {
    const vignette = ctx.createRadialGradient(W / 2, H * 0.48, H * 0.22, W / 2, H * 0.5, H * 0.76);
    vignette.addColorStop(0, ui.dark + '0)');
    vignette.addColorStop(0.7, ui.dark + '0.08)');
    vignette.addColorStop(1, ui.dark + '0.38)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, W, H);

    if (!grainPattern) {
      grainPattern = ctx.createPattern(grainCanvas, 'repeat');
    }
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.035;
    ctx.translate(-((frame * 37) % 256), -((frame * 53) % 256));
    ctx.fillStyle = grainPattern;
    ctx.fillRect(0, 0, W + 256, H + 256);
    ctx.restore();

    const fadeIn = 1 - smooth(t, 0.05, 0.85);
    const fadeOut = smooth(t, Math.max(0.9, duration - 0.8), duration);
    const darkness = Math.max(fadeIn, fadeOut);
    if (darkness > 0.001) {
      ctx.fillStyle = ui.dark + darkness.toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  /**
   * Draw the whole overlay for one frame.
   * @param {CanvasRenderingContext2D} ctx Target context.
   * @param {object} state Frame state.
   * @returns {void}
   */
  function draw(ctx, state) {
    const { t, frame, progress, markers, shot, shots } = state;
    const alpha = smooth(t, 0.5, 2.0);
    if (mode !== 'minimal') {
      drawFrame(ctx, alpha);
      drawSpine(ctx, alpha, shot, shots);
      drawRail(ctx, progress, alpha);
      drawCounters(ctx, frame, progress, alpha);
    }
    if (options.topBar !== false) drawTopBar(ctx, alpha, 0, shot, shots);
    const titleSuppress = TITLE_ON ? 1 - smooth(t, TITLE_AT - 0.1, TITLE_AT + 0.6) : 1;
    drawMarkers(ctx, markers.map((m) => Object.assign({}, m, { alpha: m.alpha * titleSuppress })));
    for (const cue of CUES) {
      // wordReveal:false keeps the whole line visible for its voiced span instead of
      // revealing glyph-by-glyph with the narration timings (steady subtitle).
      const words = options.wordReveal === false ? null : (state.narration && state.narration[cue.text]);
      const window = words
        ? [words[0].t, words[words.length - 1].t + words[words.length - 1].span]
        : [cue.at, cue.until];
      if (t >= window[0] - 0.3 && t <= window[1] + 0.4) drawSubtitle(ctx, cue, t, words);
    }
    drawTitle(ctx, frame, t);
  }

  return { draw, applyBloom, postOverlay };
}

/**
 * Deterministic pseudo random generator.
 * @param {number} seed Seed value.
 * @returns {() => number} Generator returning 0..1.
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
