/**
 * @file Pixel and typography audit: the objective half of "does it look right".
 *
 * Every function here is pure so it can be unit tested in Node without a browser.
 * The browser side (player.js) collects the composited pixels and measured text
 * boxes, then calls these helpers to produce one JSON audit per frame.
 *
 * @module functionforge/engine/audit
 */

/**
 * Rec.709 luma of one 0..255 RGB triple.
 * @param {number} r Red.
 * @param {number} g Green.
 * @param {number} b Blue.
 * @returns {number} Luma 0..255.
 */
export function luma(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * HSV saturation of one 0..255 RGB triple.
 * @param {number} r Red.
 * @param {number} g Green.
 * @param {number} b Blue.
 * @returns {number} Saturation 0..1.
 */
export function saturation(r, g, b) {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  if (max <= 0) return 0;
  return (max - min) / max;
}

/**
 * Compute the pixel-level metrics used by the visual gate.
 *
 * @param {{data: Uint8ClampedArray|Uint8Array|number[], width: number, height: number}} image RGBA buffer.
 * @returns {{deadBlack: number, blownWhite: number, highSat: number, meanLuma: number,
 *            lumaP10: number, lumaP50: number, lumaP90: number, pixels: number}} Metrics.
 */
export function metricsFromImageData(image) {
  const { data, width, height } = image;
  const count = Math.floor(Math.min(data.length / 4, width * height));
  let dead = 0;
  let blown = 0;
  let saturated = 0;
  let sum = 0;
  const hist = new Uint32Array(256);
  for (let i = 0; i < count; i += 1) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const y = luma(r, g, b);
    hist[Math.max(0, Math.min(255, Math.round(y)))] += 1;
    sum += y;
    if (y < 6) dead += 1;
    if (y > 250) blown += 1;
    if (saturation(r, g, b) > 0.65 && y > 18) saturated += 1;
  }
  const pick = (q) => {
    const target = count * q;
    let acc = 0;
    for (let v = 0; v < 256; v += 1) {
      acc += hist[v];
      if (acc >= target) return v;
    }
    return 255;
  };
  const safe = count || 1;
  return {
    deadBlack: Number((dead / safe).toFixed(4)),
    blownWhite: Number((blown / safe).toFixed(4)),
    highSat: Number((saturated / safe).toFixed(4)),
    meanLuma: Number((sum / safe).toFixed(2)),
    lumaP10: pick(0.1),
    lumaP50: pick(0.5),
    lumaP90: pick(0.9),
    pixels: count,
  };
}

/**
 * Area of the intersection of two axis-aligned boxes.
 * @param {{x: number, y: number, w: number, h: number}} a First box.
 * @param {{x: number, y: number, w: number, h: number}} b Second box.
 * @returns {number} Overlap area in square pixels.
 */
export function overlapArea(a, b) {
  const left = Math.max(a.x, b.x);
  const right = Math.min(a.x + a.w, b.x + b.w);
  const top = Math.max(a.y, b.y);
  const bottom = Math.min(a.y + a.h, b.y + b.h);
  if (right <= left || bottom <= top) return 0;
  return (right - left) * (bottom - top);
}

/**
 * Find every pair of text boxes that overlap on screen.
 *
 * @param {Array<{text: string, x: number, y: number, w: number, h: number}>} boxes Text boxes.
 * @param {number} [minArea] Minimum overlapping area to report, in px².
 * @returns {Array<{a: string, b: string, area: number}>} Overlapping pairs.
 */
export function findTextBoxOverlaps(boxes, minArea = 12) {
  const hits = [];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const area = overlapArea(boxes[i], boxes[j]);
      if (area >= minArea) {
        hits.push({
          a: String(boxes[i].text).slice(0, 24),
          b: String(boxes[j].text).slice(0, 24),
          area: Math.round(area),
        });
      }
    }
  }
  return hits.sort((m, n) => n.area - m.area).slice(0, 12);
}

/**
 * Report boxes that reach outside the given rectangle.
 * @param {Array<{text: string, x: number, y: number, w: number, h: number}>} boxes Text boxes.
 * @param {{x: number, y: number, w: number, h: number}} rect Allowed rectangle.
 * @returns {Array<{text: string, out: number}>} Overflowing boxes with worst overflow px.
 */
export function boxesOutside(boxes, rect) {
  const hits = [];
  for (const box of boxes) {
    const over = Math.max(
      rect.x - box.x,
      rect.y - box.y,
      (box.x + box.w) - (rect.x + rect.w),
      (box.y + box.h) - (rect.y + rect.h),
    );
    if (over > 1) hits.push({ text: String(box.text).slice(0, 24), out: Math.round(over) });
  }
  return hits.slice(0, 10);
}

/**
 * Parse a CSS colour into RGBA channels.
 * @param {string} value CSS colour: #rgb, #rrggbb, rgb() or rgba().
 * @returns {{r: number, g: number, b: number, a: number}|null} Parsed colour.
 */
export function parseCssColor(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(text);
  if (m) {
    const h = m[1];
    return { r: parseInt(h[0] + h[0], 16), g: parseInt(h[1] + h[1], 16), b: parseInt(h[2] + h[2], 16), a: 1 };
  }
  m = /^#([0-9a-f]{6})$/.exec(text);
  if (m) {
    const h = m[1];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 };
  }
  m = /^rgba?\(([^)]+)\)$/.exec(text);
  if (m) {
    const parts = m[1].split(',').map((part) => parseFloat(part));
    if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
      return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 && Number.isFinite(parts[3]) ? parts[3] : 1 };
    }
  }
  return null;
}

/**
 * Relative luminance of one sRGB colour per WCAG 2.1.
 * @param {{r: number, g: number, b: number}} color Colour 0..255.
 * @returns {number} Relative luminance 0..1.
 */
export function relativeLuminance(color) {
  const ch = [color.r, color.g, color.b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/**
 * WCAG contrast ratio between two colours.
 * @param {{r: number, g: number, b: number}} a First colour.
 * @param {{r: number, g: number, b: number}} b Second colour.
 * @returns {number} Contrast ratio 1..21.
 */
export function contrastRatio(a, b) {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Composite a foreground colour with alpha over an opaque background.
 * @param {{r: number, g: number, b: number, a: number}} fg Foreground.
 * @param {{r: number, g: number, b: number}} bg Background.
 * @returns {{r: number, g: number, b: number}} Resulting colour.
 */
export function compositeOver(fg, bg) {
  const a = fg.a === undefined ? 1 : fg.a;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
  };
}

/**
 * Judge a frame's metrics against the house limits.
 * @param {object} metrics Result of metricsFromImageData.
 * @param {object} [limits] Optional overrides.
 * @returns {string[]} Human readable problems; empty when the frame passes.
 */
export function evaluateMetrics(metrics, limits = {}) {
  const maxDead = limits.deadBlack === undefined ? 0.18 : limits.deadBlack;
  const maxBlown = limits.blownWhite === undefined ? 0.06 : limits.blownWhite;
  const maxSat = limits.highSat === undefined ? 0.12 : limits.highSat;
  // WB-2027-01-02: visualGate.minRange used to be a dead parameter (hard-coded 24 below);
  // now a film's visualGate can actually tune the tonal-range floor.
  const minRange = limits.minRange === undefined ? 24 : Number(limits.minRange);
  const problems = [];
  if (metrics.deadBlack > maxDead) {
    problems.push('死黑像素占比 ' + Math.round(metrics.deadBlack * 100) + '% 超过上限 ' + Math.round(maxDead * 100) + '%');
  }
  if (metrics.blownWhite > maxBlown) {
    problems.push('过曝纯白占比 ' + Math.round(metrics.blownWhite * 100) + '% 超过上限 ' + Math.round(maxBlown * 100) + '%');
  }
  if (metrics.highSat > maxSat) {
    problems.push('高饱和像素占比 ' + Math.round(metrics.highSat * 100) + '% 超过上限 ' + Math.round(maxSat * 100) + '%');
  }
  if (metrics.lumaP90 - metrics.lumaP10 < minRange) {
    problems.push('明度层次不足（p10=' + metrics.lumaP10 + ' p90=' + metrics.lumaP90
      + '，下限 ' + minRange + '）');
  }
  return problems;
}

/**
 * Judge a text-box list: overlaps, safe-area overflow and low contrast.
 * @param {Array<object>} boxes Measured text boxes (see player.js fillText patch).
 * @param {{safe?: {x: number, y: number, w: number, h: number}, minContrast?: number}} [options] Options.
 * @returns {string[]} Problems; empty when clean.
 */
export function evaluateText(boxes, options = {}) {
  const problems = [];
  for (const hit of findTextBoxOverlaps(boxes)) {
    problems.push('文字重叠 «' + hit.a + '» × «' + hit.b + '» 面积 ' + hit.area + 'px²');
  }
  if (options.safe) {
    for (const hit of boxesOutside(boxes, options.safe)) {
      problems.push('文字超出安全区 «' + hit.text + '» 超出 ' + hit.out + 'px');
    }
  }
  const min = options.minContrast === undefined ? 3 : options.minContrast;
  for (const box of boxes) {
    if (box.contrast !== undefined && box.contrast !== null && box.contrast < min) {
      problems.push('文字对比度 ' + box.contrast.toFixed(2) + ':1 低于 ' + min + ':1 «'
        + String(box.text).slice(0, 18) + '»');
    }
  }
  return problems;
}
