import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  extractShotCameras,
  classifyShotSize,
  classifyAngle,
  analyzeAngle,
  auditShotLanguage,
} from './shot_language_audit.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_MANIFEST = [
  path.resolve(HERE, '../../codefilm/qinghua_detail_film/film.manifest.json'),
  'D:/projects/doubao_nezha_lab/codefilm/qinghua_detail_film/film.manifest.json',
].find((p) => fs.existsSync(p));

function readRealManifest() {
  assert.ok(REAL_MANIFEST, '找不到真实旧片 film.manifest.json');
  return JSON.parse(fs.readFileSync(REAL_MANIFEST, 'utf8'));
}

function assertValidSuggestedCamera(cam) {
  assert.ok(cam && typeof cam === 'object', 'suggested_camera 必须是对象');
  for (const key of ['pos', 'look']) {
    assert.ok(Array.isArray(cam[key]) && cam[key].length === 3, `${key} 必须是 3 元数组`);
    for (const v of cam[key]) {
      assert.ok(typeof v === 'number' && Number.isFinite(v), `${key} 每项必须是有效数值`);
    }
  }
  assert.ok(typeof cam.fov === 'number' && Number.isFinite(cam.fov), 'fov 必须是数值');
  assert.ok(cam.fov >= 5 && cam.fov <= 120, `fov 必须在 5~120 之间，实际 ${cam.fov}`);
  assert.ok(cam.pos[1] > 0.2, `pos.y 必须 > 0.2 防止穿模，实际 ${cam.pos[1]}`);
  const d = Math.hypot(
    cam.pos[0] - cam.look[0],
    cam.pos[1] - cam.look[1],
    cam.pos[2] - cam.look[2],
  );
  assert.ok(d > 0.05, 'pos 与 look 不能重合');
}

function makeManifest(cameras, shots) {
  return {
    schema: 'functionforge/film@2',
    id: 'synthetic_film',
    title: '合成测试片',
    fps: 30,
    duration: shots[shots.length - 1].end,
    timeline: {
      camera: cameras.map((c) => ({ t: c.t, pos: c.pos, look: c.look, fov: c.fov })),
    },
    shots: shots.map((s, i) => ({
      id: s.id ?? `sh_${i}`,
      start: s.start,
      end: s.end,
    })),
  };
}

test('1) extractShotCameras 解析真实旧片：5 个镜头、左闭右开起幅、中点插值、visibleH 公式', () => {
  assert.ok(REAL_MANIFEST, '真实旧片 manifest 应存在');
  const manifest = readRealManifest();
  const cams = extractShotCameras(manifest);

  assert.equal(cams.length, 5);
  assert.deepEqual(cams.map((c) => c.id), ['sh_0', 'sh_1', 'sh_2', 'sh_3', 'sh_4']);
  assert.deepEqual(cams.map((c) => c.index), [0, 1, 2, 3, 4]);

  // 镜头 0 的起幅是 t=0 关键帧（而不是 t=8.088 的收幅帧）
  const sh0 = cams[0];
  assert.ok(Math.abs(sh0.start - 0) < 1e-9 && Math.abs(sh0.end - 8.09) < 1e-9);
  assert.ok(Math.abs(sh0.dur - 8.09) < 1e-9);
  assert.deepEqual(sh0.pos.map((v) => +v.toFixed(4)), [-1.2444, 1.1646, 2.795]);
  assert.deepEqual(sh0.look.map((v) => +v.toFixed(4)), [0, 0.68, 0]);
  assert.equal(sh0.fov, 30);

  // 镜头 1 起幅应是 t=8.09 的成对关键帧（不是 t=8.088）
  const sh1 = cams[1];
  assert.ok(Math.abs(sh1.start - 8.09) < 1e-9 && Math.abs(sh1.end - 16.49) < 1e-9);
  assert.deepEqual(sh1.pos.map((v) => +v.toFixed(4)), [0.5342, 1.3624, 1.8631]);
  assert.deepEqual(sh1.look.map((v) => +v.toFixed(4)), [0, 1.09, 0]);
  assert.equal(sh1.fov, 18);

  // dist / visibleH 公式校验
  for (const c of cams) {
    const dist = Math.hypot(c.pos[0] - c.look[0], c.pos[1] - c.look[1], c.pos[2] - c.look[2]);
    assert.ok(Math.abs(c.dist - dist) < 1e-9);
    const expectedVisibleH = 2 * dist * Math.tan((c.fov * Math.PI) / 360);
    assert.ok(Math.abs(c.visibleH - expectedVisibleH) < 1e-9);
  }

  // 中幅机位：镜头 0 中点 4.045 应在 t=0 与 t=8.088 两个关键帧之间线性插值
  const frac = 4.045 / 8.088;
  const expectX = -1.2444 + (-0.4978 - -1.2444) * frac;
  assert.ok(Math.abs(sh0.midPos[0] - expectX) < 0.01, `midPos.x=${sh0.midPos[0]} 期望≈${expectX}`);
  assert.ok(sh0.midPos[2] > 2.795 && sh0.midPos[2] < 2.8232);
  assert.ok(Math.abs(sh0.midFov - 30) < 1e-9);
});

test('2) extractShotCameras 兼容 shots[].dur 写法', () => {
  const manifest = {
    timeline: {
      camera: [
        { t: 0, pos: [0, 1, 3], look: [0, 0.6, 0], fov: 30 },
        { t: 4, pos: [0, 1.1, 2.5], look: [0, 0.6, 0], fov: 30 },
        { t: 5, pos: [1, 1.2, 2], look: [0, 0.8, 0], fov: 24 },
      ],
    },
    shots: [
      { id: 'a', start: 0, dur: 5 },
      { id: 'b', start: 5, dur: 3 },
    ],
  };
  const cams = extractShotCameras(manifest);
  assert.equal(cams.length, 2);
  assert.equal(cams[0].end, 5);
  assert.equal(cams[0].dur, 5);
  assert.equal(cams[1].end, 8);
  assert.equal(cams[1].dur, 3);
  assert.deepEqual(cams[1].pos, [1, 1.2, 2]);
  assert.equal(cams[1].fov, 24);
});

test('3) classifyShotSize 阈值与 classifyAngle 俯仰/水平方位标签', () => {
  const mk = (visibleH) => ({ visibleH });
  assert.equal(classifyShotSize(mk(1.65), 1.0), 'wide'); // >1.6
  assert.equal(classifyShotSize(mk(1.6), 1.0), 'medium'); // 1.0~1.6
  assert.equal(classifyShotSize(mk(1.0), 1.0), 'medium');
  assert.equal(classifyShotSize(mk(0.99), 1.0), 'close'); // 0.5<ratio<1.0
  assert.equal(classifyShotSize(mk(0.51), 1.0), 'close');
  assert.equal(classifyShotSize(mk(0.5), 1.0), 'macro'); // <=0.5（按契约边界归 macro）
  assert.equal(classifyShotSize(mk(0.49), 1.0), 'macro');

  const high = classifyAngle([0, 3, 1], [0, 0, 0]);
  assert.match(high, /^high/);
  assert.match(high, /俯拍/);
  const low = classifyAngle([0, 0.3, 2], [0, 1, 0]);
  assert.match(low, /^low/);
  assert.match(low, /仰拍/);
  const eye = classifyAngle([1, 1.05, 2.5], [0, 0.65, 0]);
  assert.match(eye, /^eye/);
  assert.match(eye, /平视/);

  const detail = analyzeAngle([2, 1.7, 0], [0, 0.65, 0]);
  assert.equal(detail.label, 'high');
  assert.equal(detail.azimuthLabel, '右侧');
  assert.ok(detail.pitchDeg > 12);
  assert.ok(detail.azimuthDeg > 67.5 && detail.azimuthDeg < 112.5);
});

test('4) auditShotLanguage 真实旧片：5 镜景别分类、非空问题/建议、suggested_camera 全部合法', () => {
  const manifest = readRealManifest();
  const report = auditShotLanguage(manifest, { subjectHeight: 1.3 });

  assert.equal(report.shots_summary.length, 5);
  const sizes = report.shots_summary.map((s) => s.shotSize);
  assert.deepEqual(sizes, ['medium', 'macro', 'close', 'wide', 'close']);
  for (const s of report.shots_summary) {
    assert.ok(['wide', 'medium', 'close', 'macro'].includes(s.shotSize));
    assert.equal(typeof s.angle, 'string');
    assert.ok(s.angleDetail && ['high', 'low', 'eye'].includes(s.angleDetail.label));
    assert.ok(s.pos.length === 3 && s.look.length === 3);
  }
  assert.equal(report.size_distribution.wide, 1);
  assert.equal(report.size_distribution.medium, 1);
  assert.equal(report.size_distribution.close, 2);
  assert.equal(report.size_distribution.macro, 1);
  assert.equal(report.size_coverage_ratio, 0.4);
  assert.equal(report.pass, false);

  // 旧片问题/建议必须非空（景别跳切 / 机位角度单调）
  assert.ok(report.issues.length > 0, '真实旧片应至少给出一条问题');
  assert.ok(report.suggestions.length > 0, '真实旧片应至少给出一条建议');

  for (const sg of report.suggestions) {
    assert.ok(Number.isInteger(sg.shot_index) && sg.shot_index >= 0 && sg.shot_index < 5);
    assert.equal(typeof sg.reason, 'string');
    assert.ok(sg.reason.length > 0);
    assertValidSuggestedCamera(sg.suggested_camera);
    assert.equal(sg.suggested_camera.look.length, 3);
    assert.ok(sg.expected && ['wide', 'medium', 'close', 'macro'].includes(sg.expected.shotSize));
  }

  // summary_md 列出每镜景别、伪切镜列、建议机位数值
  assert.equal(typeof report.summary_md, 'string');
  assert.ok(report.summary_md.includes('镜头清单'));
  assert.ok(report.summary_md.includes('suggested_camera'));
  for (const s of report.shots_summary) {
    assert.ok(report.summary_md.includes(s.id));
    assert.ok(report.summary_md.includes(s.shotSize));
  }
});

test('5) 两个完全相同相机参数的 shots 被识别为 redundant_cuts 并给出可用替换机位', () => {
  const sameCam = { pos: [0, 1.2, 3], look: [0, 0.65, 0], fov: 30 };
  const manifest = makeManifest(
    [
      { t: 0, ...sameCam },
      { t: 5, ...sameCam },
      { t: 10, ...sameCam },
    ],
    [
      { id: 's0', start: 0, end: 5 },
      { id: 's1', start: 5, end: 10 },
    ],
  );
  const report = auditShotLanguage(manifest, { subjectHeight: 1.3 });

  assert.equal(report.shots_summary.length, 2);
  assert.equal(report.redundant_cuts.length, 1);
  const cut = report.redundant_cuts[0];
  assert.equal(cut.from_index, 0);
  assert.equal(cut.to_index, 1);
  assert.equal(cut.redundant, true);
  assert.equal(cut.posDist, 0);
  assert.equal(cut.angleDeg, 0);
  assert.equal(cut.fovDelta, 0);
  assert.equal(report.shots_summary[1].is_redundant_cut, true);
  assert.equal(report.pass, false);

  const cutSuggestions = report.suggestions.filter((s) => s.issue_type === 'redundant_cut');
  assert.equal(cutSuggestions.length, 1);
  assert.equal(cutSuggestions[0].shot_index, 1);
  assertValidSuggestedCamera(cutSuggestions[0].suggested_camera);
  // 建议机位必须真正改变景别，不能再与前一镜头同为 medium
  assert.notEqual(cutSuggestions[0].expected.shotSize, report.shots_summary[0].shotSize);

  // 写回建议机位后，两镜头不再是伪切镜
  const rewriteManifest = makeManifest(
    [
      { t: 0, ...sameCam },
      { t: 5, ...cutSuggestions[0].suggested_camera },
    ],
    [
      { id: 's0', start: 0, end: 5 },
      { id: 's1', start: 5, end: 10 },
    ],
  );
  const fixed = auditShotLanguage(rewriteManifest, { subjectHeight: 1.3 });
  assert.equal(fixed.redundant_cuts.length, 0, '写回建议机位后不应再判为伪切镜');
});

test('6) 景别明显交替 wide→macro→medium 不误判 redundant_cuts', () => {
  // subjectHeight = 1.5
  // wide  : visibleH≈3.30 (ratio≈2.2)
  // macro : visibleH≈0.526 (ratio≈0.35)
  // medium: visibleH≈1.95 (ratio≈1.3)
  const manifest = makeManifest(
    [
      { t: 0, pos: [0, 0.75, 4.5333], look: [0, 0.75, 0], fov: 40 },
      { t: 1.5, pos: [0.25, 0.75, 1.16], look: [0, 0.75, 0], fov: 25 },
      { t: 3, pos: [-1.5, 0.85, 2.7], look: [0, 0.75, 0], fov: 35 },
    ],
    [
      { id: 'w', start: 0, end: 1.5 },
      { id: 'm', start: 1.5, end: 3 },
      { id: 'md', start: 3, end: 4.5 },
    ],
  );
  const report = auditShotLanguage(manifest, { subjectHeight: 1.5 });

  assert.deepEqual(report.shots_summary.map((s) => s.shotSize), ['wide', 'macro', 'medium']);
  assert.equal(report.redundant_cuts.length, 0);
  assert.equal(report.cuts.length, 2);
  assert.equal(report.shots_summary.every((s) => s.is_redundant_cut === false), true);
  // 景别分布分散，不应触发景别单调 tell
  assert.ok(report.size_coverage_ratio < 0.8);
  assert.equal(report.issues.some((it) => it.type === 'monotone_shot_size'), false);

  // 验证建议机位（若存在）全部合法
  for (const sg of report.suggestions) {
    assertValidSuggestedCamera(sg.suggested_camera);
  }
});

test('7) CLI 真实生成 sample_shot_language_report.json 与 .md（含每镜景别/伪切镜/建议机位数值）', () => {
  assert.ok(REAL_MANIFEST, '真实旧片 manifest 应存在');
  const cli = path.join(HERE, 'shot_language_audit.mjs');
  const outJson = path.join(HERE, 'sample_shot_language_report.json');
  const outMd = path.join(HERE, 'sample_shot_language_report.md');

  const res = spawnSync(
    process.execPath,
    [cli, '--manifest', REAL_MANIFEST, '--subject-height', '1.3', '--out', 'sample_shot_language_report.json'],
    { cwd: HERE, encoding: 'utf8' },
  );
  assert.equal(res.status, 0, `CLI 退出码应为 0，stderr: ${res.stderr}`);
  assert.ok(fs.existsSync(outJson), '应生成 sample_shot_language_report.json');
  assert.ok(fs.existsSync(outMd), '应生成 sample_shot_language_report.md');

  const report = JSON.parse(fs.readFileSync(outJson, 'utf8'));
  assert.equal(report.shots_summary.length, 5);
  assert.ok(report.issues.length > 0 || report.suggestions.length > 0);
  assert.ok(Array.isArray(report.redundant_cuts));
  assert.equal(typeof report.pass, 'boolean');
  assert.equal(report.shots_summary.length, Object.values(report.size_distribution).reduce((a, b) => a + b, 0));

  const md = fs.readFileSync(outMd, 'utf8');
  assert.ok(md.includes('镜头语言与伪切镜审计报告'));
  assert.ok(md.includes('景别'));
  assert.ok(md.includes('伪切镜'));
  assert.ok(md.includes('suggested_camera'));
  for (const s of report.shots_summary) {
    assert.ok(md.includes(s.id), `Markdown 应列出镜头 ${s.id}`);
    assert.ok(md.includes(s.shotSize), `Markdown 应列出景别 ${s.shotSize}`);
  }
  for (const sg of report.suggestions) {
    assert.ok(md.includes(JSON.stringify(sg.suggested_camera.pos)), 'Markdown 应列出建议机位 pos 数值');
    assert.ok(md.includes(JSON.stringify(sg.suggested_camera.look)), 'Markdown 应列出建议机位 look 数值');
    assert.ok(md.includes(String(sg.suggested_camera.fov)), 'Markdown 应列出建议机位 fov 数值');
    assertValidSuggestedCamera(sg.suggested_camera);
  }
});
