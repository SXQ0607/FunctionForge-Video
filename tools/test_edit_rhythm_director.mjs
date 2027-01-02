import * as fs from 'node:fs';
/**
 * @file edit_rhythm_director 的 node:test 测试。
 *
 * 除单元契约外，本文件会**真实 import** FunctionForge-Video 的
 * engine/modules/camera.js（只读，不写任何 FF 文件），用它真正的 cameraAt 采样
 * 新相机轨，证明「切点前后确实是两个机位（硬切）而不是更碎的匀速慢推」。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  analyzeEditRhythm,
  proposeCutPlan,
  applyCutPlan,
  cameraAt,
  readCameraTrack,
} from './edit_rhythm_director.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FPS = 30;
const FILM_PATH = 'D:/projects/doubao_nezha_lab/codefilm/qinghua_detail_film/film.manifest.json';
const FF_CAMERA_PATH = 'D:/projects/FunctionForge-Video/engine/modules/camera.js';
const FILM = JSON.parse(readFileSync(FILM_PATH, 'utf8'));

let realCameraAt = null;
if (existsSync(FF_CAMERA_PATH)) {
  try {
    const mod = await import(pathToFileURL(FF_CAMERA_PATH).href);
    realCameraAt = typeof mod.cameraAt === 'function' ? mod.cameraAt : null;
  } catch {
    realCameraAt = null;
  }
}

const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mean = (list) => (list.length ? list.reduce((x, y) => x + y, 0) / list.length : 0);
const azimuthOf = (pose) => Math.atan2(pose.pos[0] - pose.look[0], pose.pos[2] - pose.look[2]);
const angleDeg = (a, b) => {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return Math.abs(d) * 180 / Math.PI;
};

/** 3 秒不动 + 8 秒长镜头的小样，兼容 start/end 与 dur 两种写法。 */
function makeFixture(durOnly) {
  const shots = durOnly
    ? [{ id: 'sh_0', dur: 3 }, { id: 'sh_1', dur: 8 }]
    : [{ id: 'sh_0', start: 0, end: 3 }, { id: 'sh_1', start: 3, end: 11 }];
  return {
    schema: 'functionforge/film@2',
    id: 'rhythm_unit_fixture',
    palette: 'studio',
    fps: 30,
    duration: 11,
    timeline: {
      title: '',
      camera: [
        { t: 0, pos: [-1.2, 1.16, 2.8], look: [0, 0.68, 0], fov: 30 },
        { t: 1.5, pos: [-1.0, 1.16, 2.7], look: [0, 0.68, 0], fov: 30 },
        { t: 3, pos: [0.53, 1.3624, 1.8631], look: [0, 1.09, 0], fov: 18 },
        { t: 7, pos: [0.79, 1.47, 1.62], look: [0, 1.12, 0], fov: 18 },
        { t: 11, pos: [-0.96, 1.285, 2.96], look: [0, 0.68, 0], fov: 30 },
      ],
    },
    shots,
    layers: [{ type: 'grade', pass: 'frame', params: { bloom: 0.06, saturate: 0.96 } }],
    output: { video: 'rhythm_unit_fixture.mp4' },
  };
}

test('旧片审计：5 个约 8 秒的镜头全部被判为偏长，并指出一镜慢推', () => {
  const audit = analyzeEditRhythm(FILM);
  assert.equal(audit.shotCount, 5);
  assert.equal(audit.longShots.length, 5);
  assert.ok(Math.abs(audit.avgDur - 7.86) < 0.05, '平均镜头时长应约 7.86s，实际 ' + audit.avgDur);
  for (const shot of audit.longShots) {
    assert.ok(shot.dur > 4.5, '长镜头阈值 4.5s');
    assert.ok(shot.dur > 6 && shot.dur < 9, '每镜约 8s，实际 ' + shot.dur);
    assert.equal(typeof shot.reason, 'string');
    assert.ok(shot.reason.length > 10, 'reason 要写清为什么偏长');
  }
  const codes = new Set(audit.issues.map((issue) => issue.code));
  assert.ok(codes.has('slow-rhythm'), '应指出全片节奏过慢');
  assert.ok(codes.has('long-shot'), '应逐个点名长镜头');
  assert.ok(audit.longShots[0].posDelta > 0.5, '第一镜内部确有长距离推拉');
  assert.deepEqual(audit.staticSceneShots, []);
});

test('切分：镜头数从 5 增到 >=10，平均时长降到 4.5s 以下，且每段落在 2~4s', () => {
  const plan = proposeCutPlan(FILM, { subjectHeight: 1.3 });
  assert.ok(plan.shots.length >= 10, '切后镜头数应 >=10，实际 ' + plan.shots.length);
  assert.ok(plan.validation.avgShotDur < 4.5, '平均镜头时长应 <4.5s，实际 ' + plan.validation.avgShotDur);
  for (const shot of plan.shots) {
    assert.ok(shot.dur >= 2 - 1e-6 && shot.dur <= 4 + 1e-6, shot.id + ' 时长越界: ' + shot.dur);
    assert.equal(typeof shot.title, 'string');
    assert.equal(typeof shot.intent, 'string');
    assert.ok(shot.title.length > 0 && shot.intent.length > 0, '每个细节镜都要写清看哪一块');
  }
  assert.equal(new Set(plan.shots.map((s) => s.id)).size, plan.shots.length, '镜头 id 必须唯一');
  assert.deepEqual(plan.validation.problems, []);
  assert.ok(plan.strategy === 'detail' || plan.strategy === 'narration');
});

test('时间轴：连续无空洞无重叠，总和等于原片 duration，每原镜头切后时长不变', () => {
  const plan = proposeCutPlan(FILM);
  const shots = plan.shots;
  assert.ok(Math.abs(shots[0].start) < 1e-9, '首镜起点应为 0');
  assert.ok(Math.abs(shots[shots.length - 1].end - FILM.duration) < 1e-6, '末镜终点应等于 duration');
  for (let i = 0; i < shots.length - 1; i += 1) {
    assert.ok(Math.abs(shots[i + 1].start - shots[i].end) < 1e-9, '镜头间不得有空洞或重叠: ' + shots[i].id);
  }
  const sum = shots.reduce((acc, s) => acc + s.dur, 0);
  assert.ok(Math.abs(sum - FILM.duration) < 0.01, '总时长应等于 ' + FILM.duration + '，实际 ' + sum);
  assert.equal(plan.cuts.length, 5, '5 个长镜头都要被切');
  for (const cut of plan.cuts) {
    const segSum = cut.segments.reduce((acc, seg) => acc + seg.dur, 0);
    assert.ok(Math.abs(segSum - cut.dur) < 1e-4, cut.shotId + ' 切分前后时长不一致: ' + segSum + ' vs ' + cut.dur);
  }
});

test('相机轨：t 非递减、全部在 [0,duration]、无重复时刻，切点对齐 1/30 帧格', () => {
  const plan = proposeCutPlan(FILM);
  const keys = plan.camera;
  assert.ok(keys.length > 20, '切点多了，关键帧也该跟着多起来');
  for (let i = 1; i < keys.length; i += 1) {
    assert.ok(keys[i].t >= keys[i - 1].t - 1e-9, '关键帧 t 必须非递减');
  }
  for (const key of keys) {
    assert.ok(key.t >= -1e-9 && key.t <= FILM.duration + 1e-9, '关键帧时间越界: ' + key.t);
    assert.equal(key.pos.length, 3);
    assert.equal(key.look.length, 3);
    assert.equal(typeof key.fov, 'number');
  }
  const tics = keys.map((k) => Math.round(k.t * 1e6));
  assert.equal(new Set(tics).size, keys.length, '同一时刻不允许两组关键帧');
  const cutTimes = plan.cuts.reduce((acc, cut) => acc.concat(cut.cutTimes), []);
  assert.ok(cutTimes.length >= 10);
  for (const t of cutTimes) {
    assert.ok(Math.abs(t * FPS - Math.round(t * FPS)) < 1e-6, '切点必须对齐 1/30s: ' + t);
    assert.ok(keys.some((k) => Math.abs(k.t - t) < 1e-9), '切点 c=' + t + ' 缺后机位关键帧');
    assert.ok(keys.some((k) => Math.abs(k.t - (t - 1 / FPS)) < 1e-9), '切点 c=' + t + ' 缺 c-1/30 前机位关键帧');
  }
});

test('硬切实测（camera.js 真插值）：切点前后机位大跳，切前两帧不提前乱飘', () => {
  const sample = realCameraAt || cameraAt;
  const plan = proposeCutPlan(FILM);
  const lead = 1 / FPS;
  const cutTimes = plan.cuts.reduce((acc, cut) => acc.concat(cut.cutTimes), []);
  const jumps = [];
  for (const c of cutTimes) {
    const pre = sample(plan.camera, c - lead);
    const post = sample(plan.camera, c);
    const before = sample(plan.camera, c - 2 * lead);
    const jump = dist3(pre.pos, post.pos);
    const fovJump = Math.abs(post.fov - pre.fov);
    jumps.push(jump);
    assert.ok(jump > 0.3 || fovJump > 3, '切点 ' + c + ' 跳变不足: pos ' + jump.toFixed(3) + 'm, fov ' + fovJump.toFixed(2));
    const drift = dist3(before.pos, pre.pos);
    assert.ok(drift < Math.max(0.12, jump * 0.15), '切点 ' + c + ' 前两帧提前漂移了: ' + drift.toFixed(4) + 'm（跳变 ' + jump.toFixed(2) + 'm）');
  }
  assert.ok(mean(jumps) > 0.5, '相邻切点平均机位跳变应超过 0.5m，实际 ' + mean(jumps));
});

test('本模块 cameraAt 与 FunctionForge camera.js 逐点一致（移植可信）', (t) => {
  if (!realCameraAt) {
    t.skip('FunctionForge-Video/engine/modules/camera.js 不可读');
    return;
  }
  const plan = proposeCutPlan(FILM);
  const samples = [];
  for (let i = 0; i <= Math.round(FILM.duration * FPS); i += 7) samples.push(i / FPS);
  for (const c of plan.cuts.reduce((acc, cut) => acc.concat(cut.cutTimes), [])) {
    samples.push(c, c - 1 / FPS, c - 2 / FPS, c + 1 / FPS);
  }
  for (const time of samples) {
    const mine = cameraAt(plan.camera, time);
    const theirs = realCameraAt(plan.camera, time);
    assert.ok(dist3(mine.pos, theirs.pos) < 1e-9, 't=' + time + ' pos 与 FF 不一致');
    assert.ok(dist3(mine.look, theirs.look) < 1e-9, 't=' + time + ' look 与 FF 不一致');
    assert.ok(Math.abs(mine.fov - theirs.fov) < 1e-9, 't=' + time + ' fov 与 FF 不一致');
  }
});

test('applyCutPlan 深拷贝：不污染入参，layers/palette 等无关字段原样保留', () => {
  const snapshot = JSON.parse(JSON.stringify(FILM));
  const plan = proposeCutPlan(FILM);
  const next = applyCutPlan(FILM, plan);
  assert.deepEqual(FILM, snapshot, '入参 manifest 被改动了');
  assert.notEqual(next, FILM);
  assert.notEqual(next.shots, FILM.shots);
  assert.notEqual(next.timeline, FILM.timeline);
  assert.deepEqual(next.layers, FILM.layers);
  assert.deepEqual(next.assets, FILM.assets);
  assert.deepEqual(next.output, FILM.output);
  assert.equal(next.palette, FILM.palette);
  assert.equal(next.duration, FILM.duration, 'duration 不得变');
  assert.equal(next.shots.length, plan.shots.length);
  assert.deepEqual(next.timeline.camera, plan.camera);
  assert.equal(next.timeline.titleAt, FILM.timeline.titleAt);
});

test('切分后镜头组语义：全景→微距局部→侧向中近景→近景，微距 fov 18~22、侧向偏转 25~40 度', () => {
  const plan = proposeCutPlan(FILM, { subjectHeight: 1.3 });
  const first = plan.cuts[0];
  assert.deepEqual(first.segments.map((s) => s.stage), ['wide', 'macro', 'side', 'near']);
  const macro = first.segments[1];
  assert.ok(macro.fov >= 18 && macro.fov <= 22, '微距 fov 应在 18~22，实际 ' + macro.fov);
  const side = first.segments[2];
  const parentPose = cameraAt(readCameraTrack(FILM), first.start);
  const turned = angleDeg(azimuthOf(side), azimuthOf(parentPose));
  assert.ok(turned >= 25 && turned <= 40, '侧向应偏转 25~40 度，实际 ' + turned.toFixed(1));
  const macroLift = macro.look[1] - parentPose.look[1];
  assert.ok(macroLift > 0, '微距视线应沿器型高度上移到口沿/肩颈');
});

test('不丢其他镜头机位：未被切分的镜头关键帧与字段原样保留', () => {
  const fixture = makeFixture(false);
  const plan = proposeCutPlan(fixture);
  assert.equal(plan.cuts.length, 1, '只有 8s 那一镜该被切');
  assert.equal(plan.cuts[0].shotId, 'sh_1');
  const next = applyCutPlan(fixture, plan);
  const kept = fixture.timeline.camera.filter((k) => k.t < 3);
  assert.equal(kept.length, 2);
  for (const key of kept) {
    const found = next.timeline.camera.find((x) => Math.abs(x.t - key.t) < 1e-9);
    assert.ok(found, 't=' + key.t + ' 的机位被吃掉了');
    assert.deepEqual(found.pos, key.pos);
    assert.deepEqual(found.look, key.look);
    assert.equal(found.fov, key.fov);
  }
  const keptShot = next.shots.find((s) => s.id === 'sh_0');
  assert.deepEqual(keptShot, { id: 'sh_0', start: 0, end: 3, dur: 3 });
  assert.ok(Math.abs(next.shots.reduce((a, s) => a + s.dur, 0) - 11) < 1e-9);
});

test('applyCutPlan 幂等，且 shots 的 start/end 与 dur 两种输入格式结果一致', () => {
  const once = applyCutPlan(FILM, proposeCutPlan(FILM));
  const replan = proposeCutPlan(once);
  assert.deepEqual(replan.cuts, [], '已经全是短镜头，不该再切');
  const twice = applyCutPlan(once, replan);
  assert.deepEqual(twice.shots, once.shots);
  assert.deepEqual(twice.timeline.camera, once.timeline.camera);

  const explicit = makeFixture(false);
  const durOnly = makeFixture(true);
  const auditExplicit = analyzeEditRhythm(explicit);
  const auditDurOnly = analyzeEditRhythm(durOnly);
  assert.equal(auditDurOnly.shotCount, auditExplicit.shotCount);
  assert.deepEqual(auditDurOnly.longShots.map((s) => [s.id, s.start, s.end]), auditExplicit.longShots.map((s) => [s.id, s.start, s.end]));

  const appliedExplicit = applyCutPlan(explicit, proposeCutPlan(explicit));
  const appliedDurOnly = applyCutPlan(durOnly, proposeCutPlan(durOnly));
  assert.deepEqual(appliedDurOnly.shots, appliedExplicit.shots);
  assert.deepEqual(appliedDurOnly.timeline.camera, appliedExplicit.timeline.camera);
  for (const shot of appliedDurOnly.shots) {
    assert.equal(typeof shot.start, 'number');
    assert.equal(typeof shot.end, 'number');
    assert.equal(typeof shot.dur, 'number');
    assert.ok(Math.abs(shot.end - shot.start - shot.dur) < 1e-9);
  }
});

test('CLI 真实运行：生成审计报告与新 manifest 两个 JSON，且不覆盖原 manifest', () => {
  const outDir = join(HERE, '_cli_out');
  const outPath = join(outDir, 'rhythm_report.json');
  const before = readFileSync(FILM_PATH, 'utf8');
  const result = spawnSync(process.execPath, ['edit_rhythm_director.mjs', '--manifest', FILM_PATH, '--out', outPath, '--subject-height', '1.3'], {
    cwd: HERE,
    encoding: 'utf8',
    timeout: 120000,
    creationflags: process.platform === 'win32' ? 0x08000000 : 0,
  });
  assert.equal(result.status, 0, 'CLI 退出码应 0，stderr: ' + result.stderr);
  assert.ok(result.stdout.indexOf('新 manifest') >= 0, 'CLI 应打印产物路径');
  const report = JSON.parse(readFileSync(outPath, 'utf8'));
  const newManifestPath = join(outDir, 'rhythm_report_new_manifest.json');
  const newManifest = JSON.parse(readFileSync(newManifestPath, 'utf8'));
  assert.equal(report.audit.shotCount, 5);
  assert.equal(report.audit.longShotCount, 5);
  assert.ok(report.after.shotCount >= 10);
  assert.ok(newManifest.shots.length >= 10);
  assert.equal(newManifest.shots.length, report.after.shotCount);
  assert.ok(Math.abs(newManifest.duration - FILM.duration) < 1e-9);
  assert.equal(newManifest.timeline.camera.length, report.plan.validation.cameraKeyCount);
  assert.deepEqual(report.plan.validation.problems, []);
  assert.equal(readFileSync(FILM_PATH, 'utf8'), before, '原 manifest 不得被覆盖');
});


// ---------------------------------------------------------------- 追加：applyCutPlan 输出必须通过 FF 真实 validateManifest 契约
test('契约：青花瓷旧片切分后 applyCutPlan 输出 100% 通过 FF validateManifest', async () => {
  const { pathToFileURL } = await import('node:url');
  const modPath = pathToFileURL('D:/projects/FunctionForge-Video/tools/manifest.mjs').href;
  const { validateManifest } = await import(modPath);
  const filmPath = 'D:/projects/doubao_nezha_lab/codefilm/qinghua_detail_film/film.manifest.json';
  const raw = JSON.parse(fs.readFileSync(filmPath, 'utf8'));
  const plan = proposeCutPlan(raw, { subjectHeight: 1.3 });
  const next = applyCutPlan(raw, plan);
  const v = validateManifest(next);
  assert.equal(v.ok, true, 'validateManifest errors: ' + JSON.stringify(v.errors));
  assert.equal(next.duration, raw.duration);
});

test('契约：带 timeline.cues 的片切分后字幕卡与 cues 文本顺序一一相等', async () => {
  const { pathToFileURL } = await import('node:url');
  const modPath = pathToFileURL('D:/projects/FunctionForge-Video/tools/manifest.mjs').href;
  const { validateManifest } = await import(modPath);
  const filmPath = 'D:/projects/FunctionForge-Video/codefilm/labor_shot_lab/film.manifest.json';
  if (!fs.existsSync(filmPath)) return;
  const raw = JSON.parse(fs.readFileSync(filmPath, 'utf8'));
  // 把每镜拉长成 6 秒长镜头以触发切分
  const durSum = 30;
  raw.duration = durSum;
  raw.shots = raw.shots.slice(0, 5).map((sh, i) => Object.assign({}, sh, { start: i * 6, end: (i + 1) * 6, dur: 6 }));
  const plan = proposeCutPlan(raw, { longShotThresholdSec: 4.5, subjectHeight: 1.0 });
  const next = applyCutPlan(raw, plan);
  const v = validateManifest(next);
  assert.equal(v.ok, true, 'labor_shot_lab validateManifest errors: ' + JSON.stringify(v.errors));
  const cardTexts = next.shots.flatMap((s) => s.captions || []);
  const cueTexts = (next.timeline.cues || []).map((c) => c.text);
  assert.deepEqual(cardTexts, cueTexts);
});
