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
import { findPython } from './ffbin.mjs';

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

test('selftest: pure logic 29 checks pass via python', () => {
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

console.log('\ntest_sfx_mix: ' + passed + ' passed');
