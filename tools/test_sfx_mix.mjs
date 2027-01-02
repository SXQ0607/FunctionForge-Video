/**
 * @file Unit tests for tools/sfx_mix.py (WB 2027-01-02 新建).
 * 全部用本机 python 真实执行：自检 / 真实样片 dry-run / 带 SFX 的临时片真渲染（响度达标）/ 缺人声诚实告警。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findPython, findFfmpeg } from './ffbin.mjs';
import { STAGES } from './stages.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const SCRIPT = path.join(here, 'sfx_mix.py');
const LAB = path.join(repoRoot, 'codefilm', 'labor_shot_lab');
const PY = findPython();

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log('  ok - ' + name);
}

function runPy(args, timeout = 120000) {
  return spawnSync(PY, [SCRIPT, ...args], { encoding: 'utf8', timeout, maxBuffer: 8 * 1024 * 1024 });
}

test('selftest: pure logic checks pass via python', () => {
  const r = runPy(['--selftest'], 30000);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /selftest: \d+ checks passed/);
});

test('dry-run on real film labor_shot_lab reports timeline and alignment', () => {
  const r = runPy(['--root', LAB, '--dry-run'], 30000);
  assert.equal(r.status, 0, r.stderr);
  const d = JSON.parse(r.stdout);
  assert.equal(d.ok, true);
  assert.equal(d.dry_run, true);
  assert.equal(d.film.duration, 16.2);
  assert.equal(d.film.shots, 5);
  assert.equal(d.tracks.voice.lines, 5);
  assert.equal(d.tracks.voice.has_wav, true);
  // lag of the last cue from the real narration.json should stay under 0.5s
  assert.ok(d.alignment.max_lag < 0.5, 'max_lag=' + d.alignment.max_lag);
  assert.equal(d.alignment.lines.length, 5);
});

test('dry-run counts sfx from shots[].sfx and audio.sfx, flags unknown names', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfx_mix_dry_'));
  const manifest = {
    title: 'sfx unit', duration: 10.0,
    shots: [
      { id: 's1', dur: 5.0, sfx: ['ceramic_tap@0.5', 'bogus_fx'] },
      { id: 's2', dur: 5.0, sfx: [{ name: 'low_thump', at: 1.0, gain: 0.4 }] },
    ],
    audio: { sfx: [{ name: 'whoosh_soft', at: 9.0, abs: true }] },
    timeline: { cues: [] },
  };
  fs.writeFileSync(path.join(tmp, 'film.manifest.json'), JSON.stringify(manifest), 'utf8');
  const r = runPy(['--root', tmp, '--dry-run'], 30000);
  assert.equal(r.status, 0, r.stderr);
  const d = JSON.parse(r.stdout);
  assert.equal(d.tracks.sfx.count, 3, JSON.stringify(d.tracks.sfx));
  const ats = d.tracks.sfx.items.map((x) => x.at).sort((a, b) => a - b);
  assert.deepEqual(ats, [0.5, 6.0, 9.0]);
  assert.ok(d.warnings.some((w) => w.includes('unknown_sfx:bogus_fx')), JSON.stringify(d.warnings));
  assert.ok(d.warnings.some((w) => w.includes('no_narration_wav')));
});

test('real render on temp copy: 3 tracks mixed, loudness reaches target, duration preserved', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfx_mix_render_'));
  fs.mkdirSync(path.join(tmp, 'assets'));
  fs.mkdirSync(path.join(tmp, 'audio'));
  const srcManifest = JSON.parse(fs.readFileSync(path.join(LAB, 'film.manifest.json'), 'utf8'));
  srcManifest.shots[0].sfx = ['ceramic_tap@0.9', 'whoosh_soft@0.0'];
  srcManifest.shots[1].sfx = [{ name: 'low_thump', at: 0.05, gain: 0.5 }];
  srcManifest.shots[3].sfx = ['ink_crackle@1.1'];
  fs.writeFileSync(path.join(tmp, 'film.manifest.json'), JSON.stringify(srcManifest), 'utf8');
  fs.copyFileSync(path.join(LAB, 'assets', 'narration.json'), path.join(tmp, 'assets', 'narration.json'));
  fs.copyFileSync(path.join(LAB, 'audio', 'narration.wav'), path.join(tmp, 'audio', 'narration.wav'));

  const r = runPy(['--root', tmp], 180000);
  assert.equal(r.status, 0, (r.stdout || '') + (r.stderr || ''));
  const d = JSON.parse(r.stdout);
  assert.equal(d.ok, true, JSON.stringify(d));
  assert.equal(d.tracks.sfx.count, 4);
  assert.ok(fs.existsSync(path.join(tmp, 'audio', 'final.wav')));
  assert.ok(fs.existsSync(path.join(tmp, 'audio', 'mix_report.json')));
  // target -16 LUFS ±1.5, true peak <= -1.0
  assert.ok(Math.abs(d.loudness.output_i - (-16)) <= 1.5, 'output_i=' + d.loudness.output_i);
  assert.ok(d.loudness.output_tp <= -1.0, 'output_tp=' + d.loudness.output_tp);
  // duration preserved (within 0.15s)
  assert.ok(Math.abs(d.loudness.final_sec - 16.2) <= 0.15, 'final_sec=' + d.loudness.final_sec);
  // no warnings for a clean film
  assert.equal(d.warnings.length, 0, JSON.stringify(d.warnings));
  // report: alignment lines present + sidechain info
  assert.equal(d.alignment.lines.length, 5);
  assert.equal(d.tracks.bed.ducked_by.includes('sidechaincompress'), true);
  fs.rmSync(tmp, { recursive: true, force: true });
});

function _writeWav(file, seconds = 1.0, rate = 48000) {
  const n = Math.round(seconds * rate);
  const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i += 1) {
    const v = Math.round(Math.sin(2 * Math.PI * 440 * i / rate) * 8000);
    data.writeInt16LE(v, i * 2);
  }
  const hdr = Buffer.alloc(44);
  hdr.write('RIFF', 0); hdr.writeUInt32LE(36 + data.length, 4); hdr.write('WAVE', 8);
  hdr.write('fmt ', 12); hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(1, 20);
  hdr.writeUInt16LE(1, 22); hdr.writeUInt32LE(rate, 24); hdr.writeUInt32LE(rate * 2, 28);
  hdr.writeUInt16LE(2, 32); hdr.writeUInt16LE(16, 34); hdr.write('data', 36);
  hdr.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([hdr, data]));
}

function runPyEnv(args, env, timeout = 120000) {
  return spawnSync(PY, [SCRIPT, ...args], {
    encoding: 'utf8', timeout, maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
}

test('FF_SFX_BANK env: bank wav replaces lavfi synth, dur reported from bank, missing falls back', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfx_bank_'));
  const wav = path.join(tmp, 'ceramic_tap.wav');
  _writeWav(wav, 1.0);
  const map = path.join(tmp, 'bank.json');
  fs.writeFileSync(map, JSON.stringify({ ceramic_tap: wav, ghost_fx: path.join(tmp, 'nope.wav') }), 'utf8');
  const manifest = {
    title: 'bank unit', duration: 6.0,
    shots: [{ id: 's1', dur: 6.0, sfx: ['ceramic_tap@1.0', 'low_thump@2.0'] }],
    timeline: { cues: [] },
  };
  fs.writeFileSync(path.join(tmp, 'film.manifest.json'), JSON.stringify(manifest), 'utf8');

  const r = runPyEnv(['--root', tmp, '--dry-run'], { FF_SFX_BANK: map }, 30000);
  assert.equal(r.status, 0, r.stderr);
  const d = JSON.parse(r.stdout);
  const items = d.tracks.sfx.items;
  const tap = items.find((x) => x.name === 'ceramic_tap');
  const thump = items.find((x) => x.name === 'low_thump');
  assert.ok(tap, JSON.stringify(items));
  assert.equal(tap.source, 'bank');
  assert.ok(Math.abs(tap.dur - 1.0) < 0.05, 'dur from bank wav expected 1.0, got ' + tap.dur);
  assert.ok(thump && thump.source === 'lavfi', JSON.stringify(items));
  assert.ok(d.warnings.some((w) => w.includes('sfx_bank_missing_file:ghost_fx')), JSON.stringify(d.warnings));
  assert.ok(d.tracks.sfx.bank === map, 'bank path echoed in report');

  // real render with bank env should succeed
  const r2 = runPyEnv(['--root', tmp], { FF_SFX_BANK: map }, 180000);
  assert.equal(r2.status, 0, (r2.stdout || '') + (r2.stderr || ''));
  const rep = JSON.parse(fs.readFileSync(path.join(tmp, 'audio', 'mix_report.json'), 'utf8'));
  assert.equal(rep.ok, true, JSON.stringify(rep));
  assert.equal(rep.tracks.sfx.items.find((x) => x.name === 'ceramic_tap').source, 'bank');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('stageMix prefers manifest.audio.mix (sfx_mix.py) and keeps legacy bed path', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfx_stage_'));
  const ff = findFfmpeg();
  const mp4 = path.join(tmp, 'out.mp4');
  const rv = spawnSync(ff, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi',
    '-i', 'color=c=black:s=320x240:d=2:r=15', '-c:v', 'mpeg4', '-q:v', '5', mp4],
  { encoding: 'utf8' });
  assert.equal(rv.status, 0, rv.stderr || '');

  const manifest = {
    id: 'mix_unit', title: 'mix unit', duration: 2.0, format: 'v',
    shots: [{ id: 's1', start: 0, end: 2.0, sfx: ['ceramic_tap@0.5'] }],
    timeline: { cues: [] },
    audio: { mix: path.join(here, 'sfx_mix.py') },
    output: { video: mp4 },
  };
  fs.writeFileSync(path.join(tmp, 'film.manifest.json'), JSON.stringify(manifest), 'utf8');
  const logs = [];
  const ctx = {
    root: repoRoot, manifestPath: path.join(tmp, 'film.manifest.json'), manifest,
    options: {}, say: (m) => logs.push(m),
  };
  const code = STAGES.mix.run(ctx);
  assert.equal(code, 0, logs.join('\n'));
  const repPath = path.join(tmp, 'audio', 'mix_report.json');
  assert.ok(fs.existsSync(repPath), 'mix_report.json missing');
  const rep = JSON.parse(fs.readFileSync(repPath, 'utf8'));
  assert.equal(rep.ok, true, JSON.stringify(rep));
  assert.equal(rep.tracks.sfx.count, 1);
  assert.equal(rep.tracks.sfx.items[0].name, 'ceramic_tap');

  // legacy bed script still receives the --video argument exactly as before
  const bed = path.join(tmp, 'bed_stub.py');
  fs.writeFileSync(bed, 'import sys, pathlib\n'
    + 'pathlib.Path(__file__).with_name("bed_ran.txt").write_text(" ".join(sys.argv[1:]), encoding="utf-8")\n', 'utf8');
  const manifest2 = { ...manifest, audio: { bed } };
  const ctx2 = {
    root: repoRoot, manifestPath: path.join(tmp, 'film.manifest.json'), manifest: manifest2,
    options: {}, say: () => {},
  };
  assert.equal(STAGES.mix.run(ctx2), 0);
  const argtxt = fs.readFileSync(path.join(tmp, 'bed_ran.txt'), 'utf8');
  assert.ok(argtxt.includes('--video') && argtxt.includes('out.mp4'), argtxt);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('FF_SFX_BANK variant lists rotate per occurrence, per-key counters, deterministic', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfx_variants_'));
  let mapPath = 'D:/projects/doubao_nezha_lab/quality_infra/audio/ff_sfx_bank_variants_map.json';
  if (!fs.existsSync(mapPath)) {
    // fallback: build our own 4-variant map so the test also runs without the shared bank
    const wavs = [];
    for (let i = 0; i < 4; i += 1) {
      const w = path.join(tmp, 'tap' + i + '.wav');
      _writeWav(w, 0.4 + i * 0.05);
      wavs.push(w);
    }
    mapPath = path.join(tmp, 'variants.json');
    fs.writeFileSync(mapPath, JSON.stringify({
      ceramic_tap: wavs,
      low_thump: [wavs[1], wavs[2]],
    }), 'utf8');
  }
  const manifest = {
    title: 'variants unit', duration: 9.0,
    shots: [{ id: 's1', dur: 9.0, sfx: [
      'ceramic_tap@0.2', 'ceramic_tap@1.0', 'low_thump@2.0',
      'ceramic_tap@3.0', 'ceramic_tap@4.0', 'ceramic_tap@5.0',
    ] }],
    timeline: { cues: [] },
  };
  fs.writeFileSync(path.join(tmp, 'film.manifest.json'), JSON.stringify(manifest), 'utf8');
  const r1 = runPyEnv(['--root', tmp, '--dry-run'], { FF_SFX_BANK: mapPath }, 30000);
  assert.equal(r1.status, 0, r1.stderr);
  const d1 = JSON.parse(r1.stdout);
  const taps = d1.tracks.sfx.items.filter((x) => x.name === 'ceramic_tap');
  assert.equal(taps.length, 5);
  // first 4 occurrences -> 4 DIFFERENT wav files (Nano FOLEY anti-repeat), 5th wraps to #0
  assert.equal(new Set(taps.slice(0, 4).map((t) => t.wav)).size, 4, JSON.stringify(taps));
  assert.equal(taps[4].wav, taps[0].wav);
  assert.deepEqual(taps.map((t) => t.variant), [0, 1, 2, 3, 0]);
  assert.ok(taps.every((t) => t.source === 'bank'), JSON.stringify(taps));
  // low_thump has its own occurrence counter -> variant 0 for its first (only) hit
  const thump = d1.tracks.sfx.items.find((x) => x.name === 'low_thump');
  assert.equal(thump.variant, 0);
  assert.notEqual(thump.wav, taps[0].wav);
  // rerun is deterministic (same manifest -> same wav per event)
  const r2 = runPyEnv(['--root', tmp, '--dry-run'], { FF_SFX_BANK: mapPath }, 30000);
  const d2 = JSON.parse(r2.stdout);
  assert.deepEqual(d2.tracks.sfx.items.map((x) => x.wav), d1.tracks.sfx.items.map((x) => x.wav));
  fs.rmSync(tmp, { recursive: true, force: true });
});

console.log('\ntest_sfx_mix: ' + passed + ' passed');
