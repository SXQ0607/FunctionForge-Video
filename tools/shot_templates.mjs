/**
 * @file Shot master library: finished, locked compositions a film can start from.
 *
 * A primitive (rain, stars, wash…) is a small piece; a master is a whole shot:
 * layers, palette, safe composition rect, caption cadence and grade are decided
 * once by a human, and the caller only fills in copy / data / subject params.
 * That is the difference between "let the model improvise a layout" (where
 * taste fails) and "pick a master and feed it".
 *
 * Every master returns a partial manifest that must be validated with
 * `tools/manifest.mjs validate` after `applyTemplate` — the masters are *data*,
 * so a new one is a new entry in this file, not a new renderer.
 *
 * Usage:
 *   node tools/shot_templates.mjs list
 *   node tools/shot_templates.mjs apply <id> <out.manifest.json> [--palette dawn] [--copy "一句"] [--value 21.2] [--unit FPS]
 *
 * @module tools/shot_templates
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

/**
 * Frame geometry for a format.
 * @param {'v'|'h'} format Format key.
 * @returns {{W: number, H: number, safe: {x: number, y: number, w: number, h: number}}} Geometry.
 */
function geo(format) {
  const W = format === 'h' ? 1920 : 1080;
  const H = format === 'h' ? 1080 : 1920;
  // Same safe area the layout checker (tools/audit_layout.mjs) and the pixel
  // gate (engine/player.js __auditFrame) use: tokens.safeArea(format).
  const s = format === 'h'
    ? { top: 0.1, bottom: 0.22, left: 0.08, right: 0.08 }
    : { top: 0.15, bottom: 0.15, left: 0.1, right: 0.1 };
  return {
    W, H,
    safe: {
      x: Math.round(W * s.left),
      y: Math.round(H * s.top),
      w: Math.round(W * (1 - s.left - s.right)),
      h: Math.round(H * (1 - s.top - s.bottom)),
    },
  };
}

/**
 * Base manifest skeleton a master fills in.
 * @param {object} o Options.
 * @returns {object} Partial manifest.
 */
function base(o) {
  const g = geo(o.format || 'v');
  const duration = o.duration || 8;
  return {
    schema: 'functionforge/film@2',
    id: o.id || 'new-film',
    title: o.title || '新片子',
    engine: 'engine/player.html',
    palette: o.palette || 'night',
    format: o.format || 'v',
    fps: 30,
    duration,
    timeline: {
      totalKm: 0,
      title: o.title || '新片子',
      distanceLabel: '',
      camera: [
        { t: 0, pos: [0, 0, 4], look: [0, 0, 0], fov: 40 },
        { t: duration, pos: [0, 0, 4], look: [0, 0, 0], fov: 40 },
      ],
      chapters: [{ at: 0, label: o.subject || 'SHOT' }],
      cues: [],
    },
    shots: [{
      id: 's1', name: o.name || '开篇', dur: duration, intent: o.intent || '一句话说清这一镜',
      art: { sketch: o.sketch || 'rain', params: o.sketchParams || {} },
      captions: o.copy ? [o.copy] : [],
      sfx: [],
      hooks: o.hooks || ['首帧封面', '动作切入', '进度承诺'],
    }],
    layers: [],
    composition: { focus: { x: g.safe.x + 40, y: g.safe.y + Math.round(g.safe.h * 0.18), w: g.safe.w - 80, h: Math.round(g.safe.h * 0.5) }, whitespace: 0.45 },
    assets: {},
    output: {
      video: 'out/' + (o.id || 'new-film') + '.mp4',
      cover: 'covers/' + (o.id || 'new-film') + '.png',
      frames: 'shots/' + (o.id || 'new-film') + '_frames',
      reportDir: 'reports/' + (o.id || 'new-film'),
    },
    stages: ['validate', 'render', 'encode', 'check'],
    checks: ['shots', 'layout', 'visual'],
  };
}

/**
 * Fill the one cue + its matching shot caption so validateManifest's
 * "cues must equal captions" rule holds by construction.
 * @param {object} manifest Manifest.
 * @param {string} text Caption.
 * @param {number} at Start.
 * @param {number} until End.
 * @returns {object} Manifest.
 */
function withCue(manifest, text, at, until) {
  if (!text) return manifest;
  manifest.timeline.cues = [{ at, until, text }];
  manifest.shots[0].captions = [text];
  return manifest;
}

/**
 * LOCKED MASTERS. Each one decides: palette role, layer stack, focus rect,
 * whitespace share, caption length limit. Callers only fill `copy`, `value`,
 * `unit`, and (for the 3D ones) an asset path.
 * @type {Record<string, {description: string, palette: string, supportsFormats: string[], build: (o: object) => object}>}
 */
export const MASTERS = {
  'dark-subtitle': {
    description: '深底纯字幕空镜：细噪点 + 氛围光池 + 一条字幕，无主体无数据（最克制）',
    palette: 'night',
    supportsFormats: ['v', 'h'],
    build(o) {
      const m = base({ ...o, id: o.id || 'dark-subtitle', name: '空镜' });
      m.layers = [
        { type: 'field', params: { kind: 'wash', params: { count: 3, radius: 0.72, seed: 91 }, color: 'amber', opacity: 0.52 } },
        { type: 'field', params: { kind: 'stars', params: { density: 60 }, color: 'dim', opacity: 0.5 } },
        { type: 'grade', params: {} },
        { type: 'hud', params: {} },
      ];
      m.composition = { focus: { x: 140, y: 760, w: 800, h: 400 }, whitespace: 0.56 };
      return withCue(m, o.copy || '一句话说清一件事', 1.2, m.duration - 1.6);
    },
  },

  'data-figure': {
    description: '极简数据大字卡：一个数字 + 单位 + 说明，暗底光池，适合单点数据冲击',
    palette: 'night',
    supportsFormats: ['v', 'h'],
    build(o) {
      const m = base({ ...o, id: o.id || 'data-figure', name: '数据卡' });
      m.layers = [
        { type: 'field', params: { kind: 'wash', params: { count: 3, radius: 0.55, seed: 91 }, color: 'amber', opacity: 0.34 } },
        { type: 'grade', params: {} },
        { type: 'data', params: {
          spec: {
            kind: 'figure', value: o.value === undefined ? 21.2 : Number(o.value), decimals: o.decimals === undefined ? 1 : Number(o.decimals),
            unit: o.unit || 'FPS', caption: o.copy || '本机实测', fontSize: 176, cy: 660,
          },
          startAt: 0.6, duration: 1.6, endAt: m.duration - 1.2,
        } },
        { type: 'hud', params: {} },
      ];
      m.composition = { focus: { x: 108, y: 480, w: 864, h: 460 }, whitespace: 0.52 };
      return m;
    },
  },

  'data-bars': {
    description: '极简双柱对比卡：两根柱 + 数值 + 标签，适合「本机 vs 基线」对比',
    palette: 'night',
    supportsFormats: ['v', 'h'],
    build(o) {
      const format = o.format || 'v';
      const m = base({ ...o, id: o.id || 'data-bars', name: '柱图', format });
      // The chart has to sit in the upper-middle of the frame, not on the floor:
      // the subtitle plate owns the bottom, and a subject parked at 0.57 of the
      // frame height falls out of the vertical safe band (0.28-0.52). The rect
      // is derived from the format's safe box so both orientations hold.
      const chart = format === 'h'
        ? { rect: { x: 460, y: 150, w: 1000, h: 330 }, focus: { x: 460, y: 150, w: 1000, h: 380 } }
        : { rect: { x: 108, y: 520, w: 864, h: 420 }, focus: { x: 108, y: 500, w: 864, h: 520 } };
      m.layers = [
        { type: 'field', params: { kind: 'wash', params: { count: 3, radius: 0.55, seed: 91 }, color: 'amber', opacity: 0.34 } },
        { type: 'grade', params: {} },
        { type: 'data', params: {
          spec: {
            kind: 'bars', max: o.max === undefined ? 25 : Number(o.max),
            series: [
              { label: o.leftLabel || '本机', value: o.left === undefined ? 21.2 : Number(o.left) },
              { label: o.rightLabel || '基线', value: o.right === undefined ? 4.9 : Number(o.right), note: o.rightNote || '' },
            ],
            rect: chart.rect,
          },
          startAt: 0.6, duration: 1.6, endAt: m.duration - 1.2,
        } },
        { type: 'hud', params: {} },
      ];
      m.composition = { focus: chart.focus, whitespace: 0.44 };
      return withCue(m, o.copy || '对比一句话', 1.2, m.duration - 1.4);
    },
  },

  'math-grid': {
    description: '深底网格知识卡：网格 + 扫光 + 一条知识字幕，适合讲一个反直觉事实',
    palette: 'night',
    supportsFormats: ['v', 'h'],
    build(o) {
      const m = base({ ...o, id: o.id || 'math-grid', name: '知识卡' });
      m.layers = [
        { type: 'field', params: { kind: 'wash', params: { count: 3, radius: 0.6, seed: 91 }, color: 'amber', opacity: 0.34 } },
        { type: 'field', params: { kind: 'grid', params: { spacing: 54, scroll: true, speed: 0.4 }, color: 'dim', opacity: 0.55 } },
        { type: 'field', params: { kind: 'sweep', params: { width: 180, speed: 1.1 }, color: 'dim', opacity: 0.10 } },
        { type: 'grade', params: {} },
        { type: 'hud', params: {} },
      ];
      m.composition = { focus: { x: 120, y: 560, w: 840, h: 520 }, whitespace: 0.50 };
      return withCue(m, o.copy || '一个反直觉的事实', 1.2, m.duration - 1.6);
    },
  },

  '3d-push': {
    description: '无 HUD 3D 慢推镜头：scene3d 主体 + 推镜 + 轻雾/光柱，文案只走字幕',
    palette: 'night',
    supportsFormats: ['v', 'h'],
    build(o) {
      const m = base({ ...o, id: o.id || '3d-push', name: '3D 慢推', sketch: 'rain', duration: o.duration || 10 });
      const g = geo(o.format || 'v');
      m.assets = { geometry: o.geometry || 'codefilm/v5/assets/sandbox.json' };
      m.timeline.camera = [
        { t: 0, pos: [1, 13.5, 18], look: [0, -0.6, 0.4], fov: 40 },
        { t: m.duration, pos: [2.2, 11.4, 15.2], look: [0, -0.5, 0.5], fov: 38 },
      ];
      m.layers = [
        { type: 'scene3d', params: {} },
        { type: 'grade', params: {} },
        { type: 'volumetric', params: { x: 0.6, y: 8, z: 2, height: 8, radius: 1.5, opacity: 0.19, sway: 0.1 } },
        { type: 'mist', params: { layers: 3, opacity: 0.07, y: 0.35, height: 1.2 } },
        { type: 'hud', params: { titleCard: false } },
      ];
      // Focus rect stays inside the safe area on both formats.
      const fh = Math.min(Math.round(g.H * 0.5), g.safe.h - 40);
      m.composition = { focus: { x: g.safe.x + 60, y: g.safe.y + 20, w: g.safe.w - 120, h: fh }, whitespace: 0.42 };
      m.layers = m.layers.map((l) => (l.type === 'hud' ? { type: 'hud', params: { titleCard: false } } : l));
      return withCue(m, o.copy || '一句话说清这一镜', 1.4, m.duration - 2.2);
    },
  },

  'paper-big-title': {
    description: '浅底衬线大标题：纸色底 + 单主体 + 大字标题，适合开篇/章节页',
    palette: 'dawn',
    supportsFormats: ['v', 'h'],
    build(o) {
      const m = base({ ...o, id: o.id || 'paper-big-title', name: '大标题', sketch: 'rain', palette: o.palette || 'dawn' });
      m.layers = [
        { type: 'field', params: { kind: 'wash', params: { count: 3, radius: 0.6, seed: 17 }, color: 'soft', opacity: 0.5 } },
        { type: 'grade', params: {} },
        { type: 'hud', params: { titleCard: true } },
      ];
      m.timeline.title = o.title || '大标题';
      m.timeline.titleAt = 0.6;
      m.composition = { focus: { x: 120, y: 560, w: 840, h: 560 }, whitespace: 0.52 };
      return withCue(m, o.copy || '一句话说清这一镜', 1.2, m.duration - 1.8);
    },
  },

  'fluid-mist': {
    description: '流体染料空镜：2D 稳定流体做主体，适合抽象/氛围/片头',
    palette: 'night',
    supportsFormats: ['v', 'h'],
    build(o) {
      const m = base({ ...o, id: o.id || 'fluid-mist', name: '流体验证' });
      m.layers = [
        { type: 'field', params: { kind: 'fluid', params: { grid: 56, seed: 7, sources: 9, wind: 3.2, dissipation: 0.02 }, color: 'ink', opacity: 1.0 } },
        { type: 'grade', params: {} },
        { type: 'hud', params: {} },
      ];
      m.composition = { focus: { x: 120, y: 420, w: 840, h: 900 }, whitespace: 0.46 };
      return withCue(m, o.copy || '一句话说清这一镜', 1.2, m.duration - 1.6);
    },
  },

  'splat-cloud': {
    description: '高斯泼溅点云主体：把模型渲成 3DGS 点云，适合展示模型与「算出来的画面」',
    palette: 'night',
    supportsFormats: ['v', 'h'],
    build(o) {
      const m = base({ ...o, id: o.id || 'splat-cloud', name: '点云', sketch: 'rain' });
      m.assets = { geometry: o.geometry || 'codefilm/v5/assets/sandbox.json' };
      m.timeline.camera = [
        { t: 0, pos: [1, 13.5, 18], look: [0, -0.6, 0.4], fov: 40 },
        { t: m.duration, pos: [2.0, 12.4, 16.6], look: [0, -0.6, 0.4], fov: 40 },
      ];
      m.layers = [
        { type: 'field', params: { kind: 'wash', params: { count: 3, radius: 0.6, seed: 91 }, color: 'amber', opacity: 0.42 } },
        { type: 'splat', params: { stride: 1, scale: 0.045, alpha: 0.8, downsample: 2 } },
        { type: 'grade', params: {} },
        { type: 'hud', params: {} },
      ];
      m.composition = { focus: { x: 110, y: 560, w: 860, h: 700 }, whitespace: 0.46 };
      return withCue(m, o.copy || '一句话说清这一镜', 1.2, m.duration - 1.6);
    },
  },

  // 案例来源：nexu-io/html-video templates/frame-swiss-grid（Apache-2.0，commit 016f888f1947）
  // 抽的是配方不是代码：72px 细网格 + 无衬线大数字 + 单一强调色。原案例是浅底（#F2F2F2），
  // 本引擎的纯 2D 图层没有「铺满画布的浅色底」（浅色底靠 scene3d 的 scene.background 出），
  // 所以先落成暗底白网格版；浅底版等 backdrop 图层有了再用 paper/dawn 色板补。
  'swiss-grid': {
    description: '瑞士网格：全画幅 72px 细网格 + 无衬线大数字 + 单一强调色，编辑式数据镜头（案例：html-video frame-swiss-grid）',
    palette: 'night',
    supportsFormats: ['v', 'h'],
    build(o) {
      const m = base({ ...o, id: o.id || 'swiss-grid', name: '瑞士网格', palette: o.palette || 'night' });
      m.layers = [
        { type: 'field', params: { kind: 'grid', params: { spacing: 72, scroll: false }, color: 'dim', opacity: 0.5 } },
        { type: 'field', params: { kind: 'wash', params: { count: 3, radius: 0.62, seed: 5 }, color: 'amber', opacity: 0.42 } },
        { type: 'grade', params: {} },
        { type: 'data', params: {
          spec: {
            kind: 'figure', value: o.value === undefined ? 163 : Number(o.value), decimals: o.decimals === undefined ? 0 : Number(o.decimals),
            unit: o.unit || 'STYLES', caption: o.copy || '案例库：163 条竖屏风格', fontSize: 176, cy: 660,
          },
          startAt: 0.6, duration: 1.6, endAt: m.duration - 1.2,
        } },
        { type: 'hud', params: { titleCard: false } },
      ];
      m.composition = { focus: { x: 108, y: 480, w: 864, h: 460 }, whitespace: 0.52 };
      return withCue(m, o.copy || '案例库：163 条竖屏风格', 1.2, m.duration - 1.6);
    },
  },
};

/**
 * List masters for the CLI and the docs.
 * @returns {{id: string, description: string, palette: string}[]} List.
 */
export function listMasters() {
  return Object.entries(MASTERS).map(([id, master]) => ({
    id, description: master.description, palette: master.palette,
  }));
}

/**
 * Apply a master, returning a complete manifest.
 * @param {string} id Master id.
 * @param {object} options { id, palette, copy, value, unit, ... }.
 * @returns {object} Manifest.
 */
export function applyMaster(id, options = {}) {
  const master = MASTERS[id];
  if (!master) throw new Error('unknown master: ' + id + ' (known: ' + Object.keys(MASTERS).join(', ') + ')');
  return master.build({ palette: master.palette, ...options });
}

const isMain = process.argv[1] && process.argv[1].endsWith('shot_templates.mjs');
if (isMain) {
  const [command, first, second, ...rest] = process.argv.slice(2);
  if (command === 'list') {
    for (const master of listMasters()) {
      console.log(master.id.padEnd(18) + master.palette.padEnd(8) + master.description);
    }
  } else if (command === 'apply' && first && second) {
    const options = { id: path.basename(second).replace(/\.manifest\.json$/i, '').replace(/\.json$/i, '') };
    for (let i = 0; i < rest.length; i += 1) {
      const f = rest[i];
      if (f === '--palette') options.palette = rest[++i];
      else if (f === '--copy') options.copy = rest[++i];
      else if (f === '--value') options.value = Number(rest[++i]);
      else if (f === '--unit') options.unit = rest[++i];
      else if (f === '--title') options.title = rest[++i];
      else if (f === '--geometry') options.geometry = rest[++i];
      else if (f === '--duration') options.duration = Number(rest[++i]);
    }
    const manifest = applyMaster(first, options);
    fs.mkdirSync(path.dirname(path.resolve(second)), { recursive: true });
    fs.writeFileSync(path.resolve(second), JSON.stringify(manifest, null, 2), 'utf8');
    console.log('manifest -> ' + second + '  (master ' + first + ')');
  } else {
    console.error('usage: node tools/shot_templates.mjs list | apply <master> <out.manifest.json> [--palette name] [--copy text]');
    process.exitCode = 2;
  }
}
