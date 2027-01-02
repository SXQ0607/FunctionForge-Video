/**
 * @file Tests for tools/candidate_director.mjs (WB 2027-01-02).
 * Uses node:test — run with `node --test tools/test_candidate_director.mjs`
 * (also works via plain `node tools/test_candidate_director.mjs`).
 *
 * Covers: 3 distinct candidates per real shot (qinghua_detail_film, read-only), geometry of the
 * three setups (macro 0.4x / medium 1.25x / close 0.85x), safe apply (other shots untouched,
 * timeline sorted, input manifest immutable), middle-shot seam intact, subjectHeight scaling,
 * lightingPatch merge (non-destructive), CLI (never overwrites the manifest).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  proposeShotCandidates,
  applyCandidateToManifest,
  sampleCameraAt,
} from './candidate_director.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const QINGHUA = 'D:/projects/doubao_nezha_lab/codefilm/qinghua_detail_film/film.manifest.json';
const readManifest = () => JSON.parse(fs.readFileSync(QINGHUA, 'utf8'));

function shotDefs(manifest) {
  const out = [];
  let cursor = 0;
  for (let i = 0; i < manifest.shots.length; i += 1) {
    const s = manifest.shots[i];
    let start; let end;
    if (Number.isFinite(Number(s.start)) && Number.isFinite(Number(s.end))) {
      start = Number(s.start); end = Number(s.end);
    } else if (Number.isFinite(Number(s.start)) && s.dur !== undefined) {
      start = Number(s.start); end = start + Number(s.dur);
    } else {
      start = cursor; end = start + Number(s.dur || 0);
    }
    out.push({ id: s.id, start, end });
    cursor = end;
  }
  return out;
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const visibleH = (k) => 2 * dist(k.pos, k.look) * Math.tan((k.fov * Math.PI) / 360);

test('every shot of the old film gets 3 distinct candidates with valid keys inside [start,end]', () => {
  assert.ok(fs.existsSync(QINGHUA), 'qinghua manifest missing: ' + QINGHUA);
  const man = readManifest();
  const defs = shotDefs(man);
  for (let i = 0; i < defs.length; i += 1) {
    const { start, end } = defs[i];
    const cands = proposeShotCandidates(man, i);
    assert.equal(cands.length, 3, 'shot ' + i + ' must have 3 candidates');
    assert.deepEqual(cands.map((c) => c.id), ['A', 'B', 'C']);
    for (const c of cands) {
      assert.ok(typeof c.label === 'string' && c.label.length > 0, 'label');
      assert.ok(typeof c.rationale === 'string' && c.rationale.length > 10, 'rationale');
      assert.ok(Array.isArray(c.cameraKeys) && c.cameraKeys.length >= 2, 'at least 2 keys');
      let prevT = -Infinity;
      for (const k of c.cameraKeys) {
        assert.ok(Number.isFinite(k.t), 'key.t finite');
        assert.ok(k.t >= start - 1e-6 && k.t <= end + 1e-6, `t=${k.t} outside [${start},${end}] for shot ${i} ${c.id}`);
        assert.ok(k.t >= prevT - 1e-9, 'candidate key times must be increasing');
        prevT = k.t;
        for (const vec of [k.pos, k.look]) {
          assert.ok(Array.isArray(vec) && vec.length === 3 && vec.every((x) => Number.isFinite(x)), 'vec finite');
        }
        assert.ok(Number.isFinite(k.fov) && k.fov >= 14 && k.fov <= 135, 'fov range ' + k.fov);
      }
    }
    // candidates must be clearly different from each other at their mid key
    const mid = (c) => c.cameraKeys[Math.floor(c.cameraKeys.length / 2)];
    const [a, b, c] = cands.map(mid);
    assert.ok(dist(a.pos, b.pos) > 0.2, 'A vs B camera too close');
    assert.ok(dist(b.pos, c.pos) > 0.2, 'B vs C camera too close');
    assert.ok(dist(a.pos, c.pos) > 0.2, 'A vs C camera too close');
  }
});

test('geometry: macro / medium / close visible-height ratios + angles', () => {
  const man = readManifest();
  const H = 1.3;
  const cands = proposeShotCandidates(man, 0);
  const [A, B, C] = cands.map((c) => c.cameraKeys[0]);
  const rA = visibleH(A) / H;
  const rB = visibleH(B) / H;
  const rC = visibleH(C) / H;
  assert.ok(Math.abs(rA - 0.4) < 0.03, 'A macro ratio ~0.4, got ' + rA);
  assert.ok(Math.abs(rB - 1.25) < 0.05, 'B medium ratio ~1.25, got ' + rB);
  assert.ok(Math.abs(rC - 0.85) < 0.05, 'C close ratio ~0.85, got ' + rC);
  // A: fov within 18..24, low angle (below look), side-back azimuth offset
  assert.ok(A.fov >= 18 && A.fov <= 24, 'A fov');
  assert.ok(A.pos[1] < A.look[1], 'A should be a low camera');
  const az = (k) => Math.atan2(k.pos[0] - k.look[0], k.pos[2] - k.look[2]);
  const baseCam = sampleCameraAt(man.timeline.camera, 4.0);
  const dAzA = Math.abs(((az(A) - az(baseCam) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
  assert.ok(dAzA > 20 * Math.PI / 180, 'A azimuth should move off the original axis, got ' + (dAzA * 180 / Math.PI).toFixed(1));
  // C: elevated camera looking down, look raised toward shoulder/neck
  assert.ok(C.pos[1] > C.look[1], 'C should look down from above');
  assert.ok(C.look[1] > baseCam.look[1], 'C look target raised');
});

test('apply shot 0: other shots untouched, timeline sorted, input manifest not mutated', () => {
  const man = readManifest();
  const snapshot = JSON.stringify(man);
  const defs = shotDefs(man);
  const cand = proposeShotCandidates(man, 0)[0];
  const out = applyCandidateToManifest(man, 0, cand);

  assert.equal(JSON.stringify(man), snapshot, 'input manifest was mutated!');
  assert.deepEqual(out.shots.map((s) => s.id), man.shots.map((s) => s.id));
  assert.equal(out.shots.length, man.shots.length);

  // every key NOT in shot 0's [start,end) must keep its exact pos/look/fov
  const keySig = (k) => JSON.stringify([k.t, k.pos, k.look, k.fov]);
  const keptOrig = man.timeline.camera.filter((k) => k.t >= defs[0].end - 1e-6 || k.t < defs[0].start - 1e-6);
  const outKeys = out.timeline.camera;
  for (const ok of keptOrig) {
    const hit = outKeys.find((k) => Math.abs(k.t - ok.t) < 1e-9);
    assert.ok(hit, 'original key lost: t=' + ok.t);
    assert.equal(keySig(hit), keySig(ok), 'outside-shot key changed at t=' + ok.t);
  }
  // timeline sorted non-decreasing and inside [0, duration]
  for (let i = 1; i < outKeys.length; i += 1) {
    assert.ok(outKeys[i].t >= outKeys[i - 1].t - 1e-9, 'timeline.camera not sorted at ' + i);
  }
  for (const k of outKeys) {
    assert.ok(k.t >= 0 && k.t <= man.duration + 1e-6, 'key out of [0,duration]: ' + k.t);
  }
  // other shots' effective camera (sampled at shot mid) unchanged
  for (let i = 1; i < defs.length; i += 1) {
    const midT = (defs[i].start + defs[i].end) / 2;
    const before = sampleCameraAt(man.timeline.camera, midT);
    const after = sampleCameraAt(out.timeline.camera, midT);
    assert.deepEqual(after.pos, before.pos, 'shot ' + i + ' pos changed');
    assert.deepEqual(after.look, before.look, 'shot ' + i + ' look changed');
    assert.ok(Math.abs(after.fov - before.fov) < 1e-9, 'shot ' + i + ' fov changed');
  }
});

test('apply middle shot (index 2): seams keep both neighbours and start has a valid camera', () => {
  const man = readManifest();
  const defs = shotDefs(man);
  const cand = proposeShotCandidates(man, 2)[1]; // candidate B
  const out = applyCandidateToManifest(man, 2, cand);
  const keys = out.timeline.camera;
  const { start, end } = defs[2];

  // previous shot's last key kept, next shot's start key kept
  assert.ok(keys.some((k) => Math.abs(k.t - (start - 0.002)) < 1e-6), 'previous shot end key (16.488) lost');
  assert.ok(keys.some((k) => Math.abs(k.t - end) < 1e-6), 'next shot start key (24.56) lost');
  // at the cut start there is a valid camera frame equal to the candidate's first key
  const atStart = keys.find((k) => Math.abs(k.t - start) < 1e-6);
  assert.ok(atStart, 'no key at shot start ' + start);
  assert.deepEqual(atStart.pos, cand.cameraKeys[0].pos);
  const sampled = sampleCameraAt(keys, start);
  assert.ok(sampled && sampled.pos.every((x) => Number.isFinite(x)), 'no valid camera at start');
  // old shot-2 keys (16.49 / 24.558) were replaced by the candidate keys
  assert.deepEqual(keys.filter((k) => k.t > start - 1e-6 && k.t < end - 1e-6).map((k) => k.t),
    cand.cameraKeys.map((k) => k.t));
  // monotonic overall
  for (let i = 1; i < keys.length; i += 1) assert.ok(keys[i].t >= keys[i - 1].t - 1e-9);
});

test('options.subjectHeight scales close-up camera distance proportionally', () => {
  const man = readManifest();
  const a1 = proposeShotCandidates(man, 0, { subjectHeight: 1.3 })[0].cameraKeys[0];
  const a2 = proposeShotCandidates(man, 0, { subjectHeight: 2.6 })[0].cameraKeys[0];
  const d1 = dist(a1.pos, a1.look);
  const d2 = dist(a2.pos, a2.look);
  assert.ok(Math.abs(d2 / d1 - 2.0) < 0.02, 'A distance should double with subjectHeight, got ' + (d2 / d1));
  const c1 = proposeShotCandidates(man, 0, { subjectHeight: 1.3 })[2].cameraKeys[0];
  const c2 = proposeShotCandidates(man, 0, { subjectHeight: 2.6 })[2].cameraKeys[0];
  assert.ok(Math.abs(dist(c2.pos, c2.look) / dist(c1.pos, c1.look) - 2.0) < 0.02, 'C distance should scale too');
});

test('lightingPatch merges into story3d params without destroying keyPos/rimPos', () => {
  const man = readManifest();
  const s3before = man.layers.find((l) => l.type === 'story3d');
  assert.ok(s3before && s3before.params, 'qinghua film should have story3d params');
  const cand = proposeShotCandidates(man, 1)[0];
  assert.ok(cand.lightingPatch && Array.isArray(cand.lightingPatch.rimLevel), 'candidate has lightingPatch');
  const out = applyCandidateToManifest(man, 1, cand);
  const s3after = out.layers.find((l) => l.type === 'story3d');
  assert.deepEqual(s3after.params.rimLevel, cand.lightingPatch.rimLevel);
  assert.deepEqual(s3after.params.keyLevel, cand.lightingPatch.keyLevel);
  assert.deepEqual(s3after.params.keyPos, s3before.params.keyPos, 'keyPos must survive');
  assert.deepEqual(s3after.params.rimPos, s3before.params.rimPos, 'rimPos must survive');
  assert.deepEqual(s3after.params.gltfActors, s3before.params.gltfActors, 'gltfActors must survive');
  // protected fields in a patch are ignored, other unknown keys would merge non-destructively
  const probe = { ...proposeShotCandidates(man, 1)[0], lightingPatch: { keyPos: [[0, [9, 9, 9]]], rimLevel: [[0, 5.0], [1, 6.0]] } };
  const out2 = applyCandidateToManifest(man, 1, probe);
  const p2 = out2.layers.find((l) => l.type === 'story3d').params;
  assert.deepEqual(p2.keyPos, s3before.params.keyPos, 'protected keyPos must not be overwritten');
  assert.deepEqual(p2.rimLevel, [[0, 5.0], [1, 6.0]]);
});

test('CLI writes candidates JSON to --out without touching the manifest', () => {
  const manBytes = fs.readFileSync(QINGHUA);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cand_cli_'));
  const script = path.join(here, 'candidate_director.mjs');
  const r = spawnSync(process.execPath, [script, '--manifest', QINGHUA, '--shot', '1', '--out', tmp], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  const outFile = path.join(tmp, 'candidate_shot1.json');
  assert.ok(fs.existsSync(outFile), 'candidate json missing');
  const payload = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  assert.equal(payload.shotIndex, 1);
  assert.equal(payload.candidates.length, 3);
  assert.equal(payload.shot.start, 8.09);
  // manifest file byte-identical
  assert.ok(manBytes.equals(fs.readFileSync(QINGHUA)), 'manifest file was modified by CLI!');
  // --apply writes a NEW manifest next to the candidates, still not the original
  const r2 = spawnSync(process.execPath, [script, '--manifest', QINGHUA, '--shot', '1', '--out', tmp, '--apply', 'B'], { encoding: 'utf8' });
  assert.equal(r2.status, 0, r2.stderr || r2.stdout);
  const applied = JSON.parse(fs.readFileSync(path.join(tmp, 'manifest_shot1_B.json'), 'utf8'));
  assert.deepEqual(applied.shots.map((s) => s.id), readManifest().shots.map((s) => s.id));
  assert.ok(manBytes.equals(fs.readFileSync(QINGHUA)), 'manifest file modified by --apply!');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('guards: out-of-range shot throws, empty candidate throws', () => {
  const man = readManifest();
  assert.throws(() => proposeShotCandidates(man, 99), RangeError);
  assert.throws(() => applyCandidateToManifest(man, -1, { cameraKeys: [{ t: 0, pos: [0, 0, 1], look: [0, 0, 0], fov: 30 }] }), RangeError);
  assert.throws(() => applyCandidateToManifest(man, 0, { cameraKeys: [] }), TypeError);
});
