/**
 * @file One-command high-aesthetic vessel reel generator for FunctionForge.
 *
 * Purpose: let a CHEAP / SMALL model (e.g. DeepSeek, local Qwen/7B) produce an
 * attractive 3D vessel short film reliably by ONLY supplying semantic choices
 * (model template names or Chinese vessel names + optional short lines).
 * All technical routes that used to make weak models fail are locked here:
 *   - PBR-preserving `story3d` + `assets.gltf` (never the untextured `scene3d` sandbox)
 *   - Studio softbox environment (`studioEnv`) + museum backdrop (`museumBackdrop`)
 *   - One-vessel-per-shot visibility windows (`windows`) -> camera NEVER flies into a neighbor
 *   - Proven camera keyframes with hard safety distance gates (never too close, never inside mesh)
 *   - Concise captions + concise narration cues -> edge-tts runs at a calm, natural pace
 *     (rate default +5% instead of cramming 30 chars into 3s at +30% speed)
 *   - Official `ff.mjs build` pipeline (validate / voice / render / encode / mix / check).
 *
 * Usage:
 *   node tools/vessel_reel.mjs --json '{"models":["li_censer","gui_censer","dan_ping"]}' --out codefilm/my_reel
 *   node tools/vessel_reel.mjs --spec my_spec.json --out codefilm/my_reel --build
 *   node tools/vessel_reel.mjs --prompt "做一条鬲炉、粉青簋炉和胆瓶的短片" --out codefilm/my_reel --build
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(HERE, '..');

/** Default K1 machine-checked (AO-baked, PBR-textured) GLBs for official template names. */
export const OFFICIAL_GLB_MAP = {
  li_censer: 'D:/projects/k1_modeling_drafts/outbox/tpl_li_censer_gilt/tpl_li_censer_gilt.glb',
  tripod_ding: 'D:/projects/k1_modeling_drafts/outbox/tpl_tripod_ding_gilt/tpl_tripod_ding_gilt.glb',
  gui_censer: 'D:/projects/k1_modeling_drafts/outbox/tpl_gui_censer_celadon/tpl_gui_censer_celadon.glb',
  gui_censer_gilt: 'D:/projects/k1_modeling_drafts/outbox/tpl_li_censer_gilt/tpl_li_censer_gilt.glb',
  zun_gu: 'D:/projects/k1_modeling_drafts/outbox/tpl_zun_gu_gilt/tpl_zun_gu_gilt.glb',
  dan_ping: 'D:/projects/k1_modeling_drafts/outbox/tpl_dan_ping_ge_v2/tpl_dan_ping_ge_v2.glb',
  dan_ping_celadon: 'D:/projects/k1_modeling_drafts/outbox/tpl_gui_censer_celadon/tpl_gui_censer_celadon.glb',
  xiang_lian: 'D:/projects/k1_modeling_drafts/outbox/tpl_xiang_lian_gilt/tpl_xiang_lian_gilt.glb',
  guaner_ping: 'D:/projects/k1_modeling_drafts/outbox/tpl_guaner_ping_ge/tpl_guaner_ping_ge.glb',
  guaner_ping_celadon: 'D:/projects/k1_modeling_drafts/outbox/tpl_guaner_ping_celadon/tpl_guaner_ping_celadon.glb',
};

/** Chinese / fuzzy aliases so a small model returning Chinese names still resolves correctly. */
const NAME_ALIASES = [
  [['guaner_ping_celadon', '粉青贯耳'], ['guaner_ping_celadon']],
  [['guaner_ping', 'guaner', '贯耳', '双耳管瓶'], ['guaner_ping']],
  [['li_censer', 'li_censer', '鬲式', '鬲炉', '三乳足炉', '乳足炉'], ['li_censer']],
  [['tripod_ding', 'ding', '青铜鼎', '圆鼎', '三足鼎', '鼎式'], ['tripod_ding']],
  [['gui_censer', 'gui_censer', '簋式', '簋炉', '粉青簋'], ['gui_censer']],
  [['zun_gu', 'zun_gu', '花觚', '觚'], ['zun_gu']],
  [['dan_ping', 'dan_ping', '胆式', '胆瓶', '哥窑'], ['dan_ping']],
  [['xiang_lian', 'xiang_lian', '香奁', '香熏炉', '博山', '宝珠钮'], ['xiang_lian']],
];

/** Curated short lines: <=10 chars caption & <=12 chars spoken line -> calm TTS pacing. */
const DEFAULT_LINES = {
  li_censer: { caption: '折沿温润，古金流光', voice: '折沿温润，古金流光。', name: '鬲式鎏金炉' },
  tripod_ding: { caption: '圆腹柱足，威仪自生', voice: '圆腹柱足，威仪自生。', name: '圆腹青铜鼎' },
  gui_censer: { caption: '粉青厚釉，温润如玉', voice: '粉青厚釉，温润如玉。', name: '龙泉粉青簋炉' },
  zun_gu: { caption: '撇口细腰，挺拔古拙', voice: '撇口细腰，挺拔古拙。', name: '青铜花觚' },
  dan_ping: { caption: '胆式垂腹，金丝铁线', voice: '胆式垂腹，金丝铁线。', name: '哥窑胆式瓶' },
  xiang_lian: { caption: '宝钮圆盖，三足稳重', voice: '宝钮圆盖，三足稳重。', name: '三足香奁炉' },
  guaner_ping: { caption: '贯耳高立，开片清朗', voice: '贯耳高立，开片清朗。', name: '官窑贯耳瓶' },
  guaner_ping_celadon: { caption: '贯耳粉青，玉润生光', voice: '贯耳粉青，玉润生光。', name: '粉青贯耳瓶' },
};

/** Metallic vs glazed defaults for matAdjust & envMapIntensity. */
const FINISH_STYLE = {
  li_censer: { metal: true, env: 1.12 },
  tripod_ding: { metal: true, env: 1.1 },
  gui_censer: { metal: false, env: 1.05 },
  zun_gu: { metal: true, env: 1.12 },
  dan_ping: { metal: false, env: 0.96 },
  xiang_lian: { metal: true, env: 1.12 },
  guaner_ping: { metal: false, env: 0.95 },
  guaner_ping_celadon: { metal: false, env: 1.0 },
};

/**
 * Clean a line to at most maxLen visible chars, preferring to cut at punctuation.
 * Prevents small models from stuffing long verbose sentences that force rushed speech.
 */
export function sanitizeShortLine(raw, maxLen = 10, fallback = '器韵自生') {
  let s = String(raw || '').replace(/\s+/g, '').replace(/[「」"“”]/g, '').trim();
  if (!s) s = fallback;
  s = s.replace(/[。！？；;!?]+$/g, '');
  if (s.length <= maxLen) return s;
  // Cut at the LAST punctuation before maxLen (only if we keep at least 4 chars)
  const sub = s.slice(0, maxLen);
  let cut = -1;
  for (let i = sub.length - 1; i >= 3; i -= 1) {
    if ('，,、：:'.includes(sub[i])) { cut = i; break; }
  }
  if (cut >= 3) return sub.slice(0, cut);
  return sub;
}

/**
 * Resolve arbitrary model spec (official key, Chinese name, or explicit .glb path) into a normalized entry.
 */
export function resolveModelEntry(rawModel, warnings = []) {
  if (rawModel && typeof rawModel === 'object') {
    const base = resolveModelEntry(rawModel.model || rawModel.name || rawModel.template || '', warnings);
    return {
      ...base,
      caption: rawModel.caption !== undefined ? sanitizeShortLine(rawModel.caption, 10, base.caption) : base.caption,
      voiceLine: rawModel.voiceLine !== undefined || rawModel.voice !== undefined
        ? sanitizeShortLine(rawModel.voiceLine || rawModel.voice, 13, base.voiceLine) + '。'
        : base.voiceLine,
    };
  }
  const str = String(rawModel || '').trim();
  // 1) Direct GLB file path
  if (str.toLowerCase().endsWith('.glb')) {
    const abs = path.resolve(str.replace(/\//g, path.sep));
    const key = path.basename(abs, '.glb');
    const known = DEFAULT_LINES[key];
    return {
      key, assetId: key, glbPath: abs,
      caption: known ? known.caption : '器物肌理，近看生光',
      voiceLine: (known ? known.voice : '器物肌理，近看生光。'),
      name: known ? known.name : key, customPath: true,
    };
  }
  // 2) Exact official map key
  if (OFFICIAL_GLB_MAP[str]) {
    return makeOfficialEntry(str);
  }
  // 3) Case-insensitive exact key
  const lower = str.toLowerCase();
  for (const k of Object.keys(OFFICIAL_GLB_MAP)) {
    if (k.toLowerCase() === lower) return makeOfficialEntry(k);
  }
  // 4) Fuzzy Chinese / alias matching
  for (const [keys, targets] of NAME_ALIASES) {
    if (keys.some((k) => lower.includes(k.toLowerCase()))) {
      // disambiguate 粉青/哥窑 variants when matched by broad alias
      let target = targets[0];
      if (target === 'guaner_ping' && !lower.includes('粉青') && !lower.includes('celadon')) target = 'guaner_ping';
      if (target === 'dan_ping' && lower.includes('粉青')) { /* keep default ge ware unless explicit */ }
      return makeOfficialEntry(target);
    }
  }
  warnings.push('Unrecognized model "' + str + '", fallback to li_censer');
  return makeOfficialEntry('li_censer');
}

function makeOfficialEntry(key) {
  const baseKey = key.startsWith('guaner_ping') ? 'guaner_ping' : key;
  const lines = DEFAULT_LINES[key] || DEFAULT_LINES[baseKey] || { caption: '古器之美，近看自知', voice: '古器之美，近看自知。', name: key };
  return {
    key, assetId: key, glbPath: OFFICIAL_GLB_MAP[key],
    caption: lines.caption, voiceLine: lines.voice, name: lines.name, customPath: false,
  };
}

/** Extract simple model names from a natural-language sentence (no LLM needed for known vessels). */
export function parseModelsFromText(text) {
  const s = String(text || '');
  const found = [];
  for (const [keys, targets] of NAME_ALIASES) {
    if (keys.some((k) => s.toLowerCase().includes(k.toLowerCase()))) {
      const t = targets[0];
      if (!found.includes(t)) found.push(t);
    }
  }
  return found;
}

/** Camera preset library (all world units, vessel targetHeight ~ 2.4 sitting on y=0). */
function cameraPairForShot(shotKind, t0, t1) {
  const lerpN = (a, b, k) => Number((a + (b - a) * k).toFixed(3));
  const presets = {
    rim_ear: [
      { pos: [0.85, 2.45, 4.45], look: [0.45, 1.72, 0.06], fov: 40 },
      { pos: [1.15, 2.3, 3.95], look: [0.52, 1.7, 0.05], fov: 38 },
    ],
    low_legs: [
      { pos: [3.4, 0.68, 3.6], look: [0.26, 0.9, 0.06], fov: 38 },
      { pos: [3.7, 0.82, 3.1], look: [0.24, 0.92, 0.06], fov: 36 },
    ],
    orbit_glaze: [
      { pos: [-1.95, 1.82, 3.85], look: [0, 1.22, 0], fov: 39 },
      { pos: [2.1, 1.92, 3.5], look: [0, 1.24, 0], fov: 38 },
    ],
    surface_scan: [
      { pos: [-0.75, 1.2, 4.4], look: [0, 1.05, 0], fov: 34 },
      { pos: [0.75, 1.15, 4.4], look: [0, 1.05, 0], fov: 34 },
    ],
    hero_pull: [
      { pos: [1.95, 1.62, 5.4], look: [0, 0.95, 0], fov: 36 },
      { pos: [2.45, 1.82, 6.5], look: [0, 0.92, 0], fov: 36 },
    ],
  };
  const p = presets[shotKind] || presets.orbit_glaze;
  const out = [
    { t: Number(t0.toFixed(3)), pos: p[0].pos, look: p[0].look, fov: p[0].fov },
    { t: Number(t1.toFixed(3)), pos: p[1].pos, look: p[1].look, fov: p[1].fov },
  ];
  for (const k of out) {
    const dx = k.pos[0] - k.look[0];
    const dy = k.pos[1] - k.look[1];
    const dz = k.pos[2] - k.look[2];
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dist < 2.4 || dist > 7.5) {
      throw new Error('camera safety gate violated: distance=' + dist.toFixed(2));
    }
  }
  return out;
}

/**
 * Pure builder: turn a loose semantic spec into a strict FunctionForge film manifest + sidecar config.
 */
export function buildVesselManifest(spec = {}) {
  const warnings = [];
  let itemsRaw = [];
  if (Array.isArray(spec.items) && spec.items.length) itemsRaw = spec.items;
  else if (Array.isArray(spec.models) && spec.models.length) itemsRaw = spec.models;
  else if (typeof spec.prompt === 'string') itemsRaw = parseModelsFromText(spec.prompt);
  else if (typeof spec.models === 'string') itemsRaw = spec.models.split(/[,，、\s]+/).filter(Boolean);

  if (!itemsRaw.length) {
    itemsRaw = ['li_censer', 'gui_censer', 'dan_ping'];
    warnings.push('No models supplied; defaulted to [li_censer, gui_censer, dan_ping]');
  }
  // Clamp count 2..5 for pacing quality (single item -> create close + full pair so it still has two shots!)
  if (itemsRaw.length === 1) {
    itemsRaw = [itemsRaw[0], itemsRaw[0]];
    warnings.push('Only 1 model supplied; duplicated into close-detail + full-view shot pair');
  }
  if (itemsRaw.length > 5) {
    itemsRaw = itemsRaw.slice(0, 5);
    warnings.push('Trimmed model list to first 5 items for concise pacing');
  }

  const resolved = itemsRaw.map((it) => resolveModelEntry(it, warnings));
  const perShot = Number(Math.max(3.0, Math.min(5.0, Number(spec.secondsPerItem) || 4.2)).toFixed(2));
  const duration = Number((resolved.length * perShot).toFixed(2));
  const fps = 30;

  const outDir = String(spec.outDir || 'codefilm/vessel_reel_auto').replace(/\\/g, '/').replace(/\/+$/, '');
  const filmId = String(spec.id || path.basename(outDir)).replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase() || 'vessel-reel';
  const mp4Name = String(spec.mp4Name || (filmId + '.mp4')).replace(/[^a-zA-Z0-9_.-]/g, '_');

  const gltfMap = {};
  const actors = [];
  const cameraKeys = [];
  const shots = [];
  const cues = [];

  const midKinds = ['low_legs', 'orbit_glaze', 'surface_scan'];
  resolved.forEach((it, idx) => {
    const t0 = Number((idx * perShot).toFixed(3));
    const t1 = Number(((idx + 1) * perShot).toFixed(3));
    const winEnd = Number((t1 - 0.01).toFixed(3));
    let shotKind = midKinds[(idx - 1) % midKinds.length];
    if (idx === 0) shotKind = 'rim_ear';
    if (idx === resolved.length - 1) shotKind = 'hero_pull';
    if (it.key === 'dan_ping' && shotKind === 'rim_ear') shotKind = 'surface_scan';

    gltfMap[it.assetId] = outDir + '/glb/' + path.basename(it.glbPath);
    const actor = {
      id: it.assetId + '_' + idx,
      asset: it.assetId,
      targetHeight: Number(spec.targetHeight) > 0 ? Number(spec.targetHeight) : 2.4,
      pos: [0, 0, 0],
      windows: [[t0, winEnd]],
      envMapIntensity: (FINISH_STYLE[it.key] && FINISH_STYLE[it.key].env) || 1.05,
    };
    if (FINISH_STYLE[it.key] && FINISH_STYLE[it.key].metal) {
      actor.matAdjust = { saturation: Number(spec.metalSaturation) || 0.68 };
    }
    // Subtle rotation on orbit shot for living parallax
    if (shotKind === 'orbit_glaze') {
      actor.rotKeys = [[t0, -6], [winEnd, 12]];
    }
    actors.push(actor);

    cameraKeys.push(...cameraPairForShot(shotKind, t0, winEnd));

    // Subtitle text MUST equal spoken cue text (manifest.mjs cross-checks exact match)
    const lineText = sanitizeShortLine(it.voiceLine || it.caption, 11, it.caption);
    shots.push({
      id: 's' + (idx + 1),
      name: (it.name || '器物') + '·' + shotKind,
      dur: perShot,
      intent: shotKind === 'rim_ear' ? '上部折沿立耳微距' : shotKind === 'hero_pull' ? '全身拉远定场' : shotKind === 'low_legs' ? '低角度腹足特写' : '斜侧环绕质感',
      art: { sketch: 'sandbox', params: {} },
      captions: [lineText],
      sfx: [],
      hooks: idx === 0 ? ['首帧封面', '动作切入', '进度承诺'] : (idx === resolved.length - 1 ? ['定格标注', '进度承诺'] : (idx % 2 === 1 ? ['动作切入'] : ['原声开场'])),
    });
    cues.push({
      at: Number((t0 + 0.18).toFixed(3)),
      until: Number((t1 - 0.35).toFixed(3)),
      text: lineText,
    });
  });

  const manifest = {
    schema: 'functionforge/film@2',
    id: filmId,
    title: String(spec.title || '古器细节叙事'),
    engine: 'engine/player.html',
    palette: spec.palette || 'night',
    format: 'v',
    fps,
    duration,
    exposure: Number(spec.exposure) || 0.9,
    fog: [0.018, 0.018, 0.1, 2.4],
    // WB-2027-01-02: caps unified closer to house defaults (0.18/0.06/0.12): 3D PBR gloss gets a
    // modest allowance (deadBlack +0.02, blownWhite +0.02, highSat 0.12->0.20 instead of 0.34).
    visualGate: { deadBlack: 0.20, blownWhite: 0.08, highSat: 0.20, minRange: 24 },
    timeline: {
      duration,
      fps,
      chapters: [],
      cues,
      totalKm: 0,
      camera: cameraKeys,
    },
    assets: {
      gltf: gltfMap,
      narration: outDir + '/assets/narration.json',
    },
    layers: [
      {
        type: 'story3d',
        params: {
          studioEnv: true,
          museumBackdrop: true,
          museumBgRGB: [0.085, 0.08, 0.074],
          museumFogDensity: 0.015,
          shadowExtent: 12,
          keyLevel: [[0, 2.0]],
          lightLevel: [[0, 0.6]],
          hemiLevel: [[0, 0.8]],
          rimLevel: [[0, 0.9]],
          keyPos: [[0, -5.0, 7.0, 8.0]],
          rimPos: [[0, 3.0, 5.0, -8.0]],
          ocean: { enabled: false },
          gltfActors: actors,
        },
      },
      { type: 'grade', params: { saturate: 0.88, bloom: 0.1 } },
      { type: 'hud', params: { mode: 'minimal', titleCard: false, topBar: false, wordReveal: false } },
    ],
    shots,
    audio: {
      voice: 'tools/tts_voiceover.py',
      bed: outDir + '/make_audio.py',
      ttsVoice: String(spec.voice || 'zh-CN-YunxiNeural'),
      ttsRate: Number(spec.ttsRate !== undefined ? spec.ttsRate : 5),
    },
    stages: ['validate', 'voice', 'render', 'encode', 'mix', 'check'],
    checks: ['shots', 'layout', 'visual'],
    composition: { focus: { x: 140, y: 470, w: 800, h: 760 }, whitespace: 0.45 },
    output: {
      video: outDir + '/' + mp4Name,
      frames: 'shots/' + filmId + '_frames',
      reportDir: 'reports/' + filmId,
    },
    sources: ['tools/vessel_reel.mjs'],
  };

  return { manifest, outDir, filmId, mp4Name, duration, resolved, warnings };
}

/** Write GLB copies, make_audio.py (duration-aware), and film.manifest.json to disk. */
export function materializeVesselReel(spec = {}, projectRoot = PROJECT_ROOT) {
  const built = buildVesselManifest(spec);
  const { manifest, outDir, duration } = built;
  const absOut = path.resolve(projectRoot, outDir);
  fs.mkdirSync(path.join(absOut, 'glb'), { recursive: true });
  fs.mkdirSync(path.join(absOut, 'assets'), { recursive: true });

  for (const [assetId, repoRel] of Object.entries(manifest.assets.gltf)) {
    const entry = built.resolved.find((r) => r.assetId === assetId);
    const src = entry.glbPath;
    if (!fs.existsSync(src)) throw new Error('source GLB not found: ' + src);
    const dst = path.resolve(projectRoot, repoRel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }

  // Clean, self-contained ambient bed + voiceover mux script with exact duration
  const bedDur = duration;
  const fadeOutStart = Number(Math.max(0.5, duration - 1.4).toFixed(2));
  const makeAudioPy = [
    '"""Generated by tools/vessel_reel.mjs — ambient museum bed + narration mux."""',
    'import argparse, os, shutil, subprocess',
    '',
    'def find_ffmpeg():',
    '    found = shutil.which("ffmpeg")',
    '    if found: return found',
    '    import imageio_ffmpeg',
    '    return imageio_ffmpeg.get_ffmpeg_exe()',
    '',
    'FF = find_ffmpeg()',
    `DURATION = ${bedDur}`,
    `FADE_OUT = ${fadeOutStart}`,
    '',
    'def main():',
    '    ap = argparse.ArgumentParser()',
    '    ap.add_argument("--video", required=True)',
    '    ap.add_argument("--out", default=None)',
    '    a = ap.parse_args()',
    '    video = os.path.abspath(a.video)',
    '    out = os.path.abspath(a.out) if a.out else video',
    '    d = os.path.dirname(video)',
    '    wav_dir = os.path.join(d, "audio")',
    '    os.makedirs(wav_dir, exist_ok=True)',
    '    wav = os.path.join(wav_dir, "bed.wav")',
    '    fc = ("[0]volume=0.05,tremolo=f=0.12:d=0.3[a0];[1]volume=0.035,lowpass=f=520,highpass=f=65[a1];" +',
    '          "[2]volume=0.008[a2];[a0][a1][a2]amix=inputs=3:duration=longest:normalize=0," +',
    '          "afade=t=in:st=0:d=1.2,afade=t=out:st=%.2f:d=1.4,alimiter=limit=0.9[out]" % FADE_OUT)',
    '    cmd = [FF, "-y", "-loglevel", "error",',
    '           "-f", "lavfi", "-i", "sine=frequency=55:duration=%g:sample_rate=48000" % DURATION,',
    '           "-f", "lavfi", "-i", "anoisesrc=color=brown:duration=%g:sample_rate=48000:amplitude=0.5" % DURATION,',
    '           "-f", "lavfi", "-i", "sine=frequency=220:duration=%g:sample_rate=48000" % DURATION,',
    '           "-filter_complex", fc, "-map", "[out]", "-t", str(DURATION), "-ac", "2", "-ar", "48000", wav]',
    '    if subprocess.run(cmd).returncode: raise SystemExit("bed synth failed")',
    '    voice = os.path.join(wav_dir, "narration.wav")',
    '    mix_wav = os.path.join(wav_dir, "final.wav")',
    '    if os.path.exists(voice):',
    '        mcmd = [FF, "-y", "-loglevel", "error", "-i", wav, "-i", voice, "-filter_complex",',
    '                "[0]volume=0.38[bed];[1]volume=1.25,highpass=f=90,lowpass=f=9500[vo];[bed][vo]amix=inputs=2:duration=longest:normalize=0[mix]",',
    '                "-map", "[mix]", "-t", str(DURATION), "-ac", "2", "-ar", "48000", mix_wav]',
    '    else:',
    '        mcmd = [FF, "-y", "-loglevel", "error", "-i", wav, "-c", "copy", mix_wav]',
    '    if subprocess.run(mcmd).returncode: raise SystemExit("mix failed")',
    '    tmp = out + ".mux.mp4"',
    '    if subprocess.run([FF, "-y", "-loglevel", "error", "-i", video, "-i", mix_wav, "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-t", str(DURATION), "-movflags", "+faststart", tmp]).returncode:',
    '        raise SystemExit("mux failed")',
    '    os.replace(tmp, out)',
    '',
    'if __name__ == "__main__": main()',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(absOut, 'make_audio.py'), makeAudioPy, 'utf8');

  const manifestPath = path.join(absOut, 'film.manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  return { ...built, manifestPath, absOut };
}

function parseCli(argv) {
  const opts = { json: '', spec: '', out: '', prompt: '', build: false, skipAudio: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') { opts.json = argv[++i]; }
    else if (a === '--spec') { opts.spec = argv[++i]; }
    else if (a === '--out') { opts.out = argv[++i]; }
    else if (a === '--prompt') { opts.prompt = argv[++i]; }
    else if (a === '--build') { opts.build = true; }
    else if (a === '--skip-audio') { opts.skipAudio = true; }
  }
  return opts;
}

function main() {
  const opts = parseCli(process.argv.slice(2));
  let spec = {};
  if (opts.json) spec = JSON.parse(opts.json);
  else if (opts.spec) spec = JSON.parse(fs.readFileSync(opts.spec, 'utf8'));
  else if (opts.prompt) spec = { prompt: opts.prompt };
  else spec = { models: ['li_censer', 'gui_censer', 'dan_ping'] };
  if (opts.out) spec.outDir = opts.out;

  const res = materializeVesselReel(spec);
  const relManifest = path.relative(PROJECT_ROOT, res.manifestPath).replace(/\\/g, '/');

  // Always pre-validate manifest contract via ff.mjs validate stage (fast, no render)
  const vArgs = ['tools/ff.mjs', 'check', '--manifest', relManifest, '--allow-missing-media', '--skip-audio'];
  const vr = spawnSync(process.execPath, vArgs, { cwd: PROJECT_ROOT, encoding: 'utf8', shell: false });
  if (vr.status !== 0) {
    console.log(JSON.stringify({ ok: false, stage: 'precheck', manifest: res.manifestPath, error: ((vr.stdout || '') + (vr.stderr || '')).slice(-1800), warnings: res.warnings }));
    process.exit(1);
  }

  if (opts.build) {
    // Run production pipeline with chosen voice & calm speech rate
    const bArgs = ['tools/ff.mjs', 'build', '--manifest', relManifest];
    if (opts.skipAudio) bArgs.push('--skip-audio');
    const env = Object.assign({}, process.env, {
      FF_TTS_VOICE: String(spec.voice || 'zh-CN-YunxiNeural'),
      FF_TTS_RATE: String(Number(spec.ttsRate !== undefined ? spec.ttsRate : 5)),
    });
    const br = spawnSync(process.execPath, bArgs, { cwd: PROJECT_ROOT, encoding: 'utf8', shell: false, env, timeout: 900000 });
    const videoAbs = path.resolve(PROJECT_ROOT, res.manifest.output.video);
    const ok = br.status === 0 && fs.existsSync(videoAbs) && fs.statSync(videoAbs).size > 100000;
    console.log(JSON.stringify({
      ok, manifest: res.manifestPath, video: ok ? videoAbs : '', duration: res.duration,
      warnings: res.warnings,
      tail: ((br.stdout || '') + (br.stderr || '')).slice(-1200),
    }));
    process.exit(ok ? 0 : 1);
  }

  console.log(JSON.stringify({ ok: true, manifest: res.manifestPath, outDir: res.absOut, duration: res.duration, warnings: res.warnings }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
