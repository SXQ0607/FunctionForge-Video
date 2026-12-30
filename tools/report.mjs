/**
 * @file The self-check report: one file that says whether a film may ship.
 *
 * A film is not done when the mp4 exists. It is done when the style linter,
 * the shot-card linter, the manifest contract and the media itself all agree.
 * This module runs those checks, probes the encoded file, and writes one JSON
 * plus one Markdown report that a human or a CI job can read.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { findFfmpeg } from './ffbin.mjs';
import { auditLayout } from './audit_layout.mjs';

/**
 * Run a command and capture binary stdout (for raw pixel sampling).
 */
function runBinary(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, maxBuffer: 16 * 1024 * 1024 });
  return { code: result.status === null ? 1 : result.status, out: result.stdout || Buffer.alloc(0) };
}

/**
 * Run a command and capture its output.
 * @param {string} command Executable.
 * @param {string[]} args Arguments.
 * @param {string} cwd Working directory.
 * @returns {{code: number, out: string}} Result.
 */
function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8' });
  const out = (result.stdout || '') + (result.stderr || '');
  return { code: result.status === null || result.status === undefined ? 1 : result.status, out };
}

/**
 * Probe an encoded film: duration, streams, loudness and black frames.
 * @param {string} file Absolute path of the mp4.
 * @returns {object} Probe result.
 */
export function probeMedia(file, root, expected = {}) {
  const ffmpeg = findFfmpeg();
  const info = { file: root ? path.relative(root, file) : file, ok: false, problems: [] };
  if (!fs.existsSync(file)) {
    info.error = 'file not found';
    info.problems.push('成片文件不存在');
    return info;
  }
  const probe = run(ffmpeg, ['-hide_banner', '-i', file], path.dirname(file));
  const text = probe.out;
  const duration = /Duration: (\d+):(\d+):([\d.]+)/.exec(text);
  if (duration) {
    info.duration = Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]);
  }
  const size = /Video:.*?, (\d+)x(\d+)/.exec(text);
  if (size) {
    info.width = Number(size[1]);
    info.height = Number(size[2]);
  }
  const rate = /([\d.]+) fps/.exec(text);
  if (rate) info.fps = Number(rate[1]);
  info.hasVideo = /Stream #.*Video:/.test(text);
  info.hasAudio = /Stream #.*Audio:/.test(text);
  const volume = run(ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-af', 'volumedetect', '-f', 'null', 'NUL'],
    path.dirname(file));
  const mean = /mean_volume: (-?[\d.]+) dB/.exec(volume.out);
  const max = /max_volume: (-?[\d.]+) dB/.exec(volume.out);
  if (mean) info.meanVolume = Number(mean[1]);
  if (max) info.maxVolume = Number(max[1]);
  const black = run(ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-vf', 'blackdetect=d=0.4:pix_th=0.02', '-f', 'null', 'NUL'],
    path.dirname(file));
  const blackText = (black.out || '').toString();
  const segments = blackText.match(/black_start:[\d.]+ black_end:[\d.]+/g) || [];
  info.blackSegments = segments.length;

  // Sample the middle frame's actual pixels (64x64 downscale) so an all-black
  // or blank output can never pass just because an mp4 container exists.
  if (info.hasVideo && info.duration > 0.2) {
    const raw = runBinary(ffmpeg, [
      '-hide_banner', '-loglevel', 'error', '-ss', (info.duration * 0.5).toFixed(2),
      '-i', file, '-frames:v', '1', '-vf', 'scale=64:64', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-',
    ], path.dirname(file)).out;
    if (raw.length >= 64 * 64 * 3) {
      let sum = 0;
      for (let i = 0; i < 64 * 64; i += 1) {
        sum += 0.2126 * raw[i * 3] + 0.7152 * raw[i * 3 + 1] + 0.0722 * raw[i * 3 + 2];
      }
      info.midFrameMeanLuma = Number((sum / (64 * 64)).toFixed(2));
    }
  }

  if (!info.hasVideo) info.problems.push('没有视频流');
  if (expected.width && info.width !== expected.width || expected.height && info.height !== expected.height) {
    info.problems.push('分辨率 ' + info.width + 'x' + info.height + ' 不等于目标 '
      + expected.width + 'x' + expected.height);
  }
  if (expected.duration) {
    const tol = Math.max(0.3, 2 / (expected.fps || 30));
    if (info.duration === undefined || Math.abs(info.duration - expected.duration) > tol) {
      info.problems.push('时长 ' + info.duration + 's 偏离目标 ' + expected.duration + 's');
    }
  }
  if (expected.expectAudio && !info.hasAudio) info.problems.push('缺少音轨（本支片子声明了音频）');
  if (segments.length > 0) info.problems.push('检测到 ' + segments.length + ' 段黑屏（≥0.4s）');
  if (info.midFrameMeanLuma !== undefined && info.midFrameMeanLuma < 4) {
    info.problems.push('中段帧几乎全黑（平均亮度 ' + info.midFrameMeanLuma + '/255）');
  }
  info.ok = info.problems.length === 0;
  return info;
}

/**
 * Run one checker as a child process.
 * @param {object} spec Checker description.
 * @returns {object} Check result.
 */
function runChecker(spec) {
  const result = run(spec.command, spec.args, spec.cwd);
  const output = (result.out || '').trim();
  const failed = result.code !== 0;
  const lines = output.split(/\r?\n/).filter((line) => line.trim().length);
  const problems = lines.filter((line) => line.startsWith('FAIL'));
  const okJson = lines.some((line) => line.includes('"ok": true'));
  return {
    name: spec.name,
    status: failed ? 'fail' : 'pass',
    detail: okJson && !failed ? 'manifest 契约与素材文件检查通过'
      : problems.length
      ? problems.slice(0, 5).join(' | ')
      : (failed ? (lines.filter((l) => /error|missing|unknown|must|differs/i.test(l)).slice(0, 4).join(' | ')
        || lines.slice(-2).join(' | ')) : (lines.slice(-1)[0] || 'ok')),
    output: lines.slice(-12).join('\n'),
  };
}

/**
 * Run every check a film declares and build the report.
 * @param {object} manifest Film manifest.
 * @param {object} options Runtime options.
 * @param {string} options.root Project root.
 * @param {string[]} options.sources Source files to lint.
 * @param {string} options.template Absolute path of the film page.
 * @param {string} options.video Absolute path of the encoded film.
 * @returns {object} The report.
 */
export function buildReport(manifest, options) {
  const root = options.root;
  const checks = [];

  const manifestPath = options.manifestPath || path.join(root, 'film.manifest.json');
  const manifestCheck = runChecker({
    name: 'manifest',
    command: process.execPath,
    args: [path.join(root, 'tools', 'manifest.mjs'), 'validate', manifestPath, '--root', root],
    cwd: root,
  });
  checks.push(manifestCheck);

  if (manifest.checks && manifest.checks.includes('style') && options.sources.length) {
    const args = [path.join(root, 'skills', 'code-frame-video', 'scripts', 'audit_style.mjs'),
      '--palette=' + (manifest.palette || 'paper'), '--format=' + (manifest.format || 'v')];
    for (const source of options.sources) args.push(source);
    checks.push(runChecker({ name: 'style', command: process.execPath, args, cwd: root }));
  }

  if (manifest.checks && manifest.checks.includes('shots') && options.template) {
    const args = [path.join(root, 'tools', 'audit_shots.mjs'), manifestPath,
      options.template, '--palette=' + (manifest.palette || 'paper')];
    checks.push(runChecker({ name: 'shots', command: process.execPath, args, cwd: root }));
    if (manifest.checks && manifest.checks.includes('contrast')) {
      const contrastPath = options.manifestPath || path.join(root, 'film.manifest.json');
      checks.push(runChecker({
        name: 'contrast',
        command: process.execPath,
        args: [path.join(root, 'tools', 'audit_contrast.mjs'), contrastPath],
        cwd: root,
      }));
    }
  }

  if (manifest.checks && manifest.checks.includes('layout')) {
    const problems = auditLayout(manifest);
    checks.push({
      name: 'layout',
      status: problems.length ? 'fail' : 'pass',
      detail: problems.length ? problems.join(' | ') : '构图与排版合规',
      output: problems.join('\n'),
    });
  }

  if (manifest.checks && manifest.checks.includes('visual')) {
    // The pixel + text gate: renders real frames in headless Chromium and
    // judges tonal range, saturation, dead black, text contrast, overlap and
    // safe-area overflow. Slow (a browser per film) but it is the only check
    // that sees the actual picture.
    const args = [path.join(root, 'tools', 'audit_visual.mjs'), '--manifest', manifestPath];
    const result = run(process.execPath, args, root);
    const lines = (result.out || '').split(/\r?\n/).filter((line) => line.trim().length);
    const failedFrames = lines.filter((line) => line.includes('[FAIL]'));
    const problems = lines.filter((line) => line.trim().startsWith('- ')).map((line) => line.trim().slice(2));
    if (result.code === 3) {
      // No browser on this machine: a missing tool is a skip, not a bad film.
      checks.push({ name: 'visual', status: 'skip', detail: lines.slice(-1)[0] || '本机无 Chromium，跳过像素门禁', output: lines.slice(-4).join('\n') });
    } else {
      const passed = result.code === 0;
      checks.push({
        name: 'visual',
        status: passed ? 'pass' : 'fail',
        detail: passed ? (lines[lines.length - 1] || 'VISUAL OK')
          : (problems.slice(0, 4).join(' | ') || failedFrames.slice(0, 3).join(' | ') || lines.slice(-2).join(' | ')),
        output: lines.slice(-16).join('\n'),
      });
    }
  }

  if (options.video && fs.existsSync(options.video)) {
    const expectedSize = manifest.format === 'h' ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 };
    const probe = probeMedia(options.video, root, {
      ...expectedSize, duration: manifest.duration, fps: manifest.fps, expectAudio: Boolean(options.expectAudio),
    });
    checks.push({
      name: 'media',
      status: probe.ok ? 'pass' : 'fail',
      detail: probe.ok
        ? probe.width + 'x' + probe.height + ' · ' + probe.duration + 's · '
          + (probe.hasAudio ? 'audio ' + probe.meanVolume + 'dB' : 'no audio')
          + (probe.midFrameMeanLuma !== undefined ? ' · mid luma ' + probe.midFrameMeanLuma : '')
        : probe.problems.join('；') || probe.error,
      output: JSON.stringify(probe),
    });
  } else if (options.video) {
    const rel = path.relative(root, options.video);
    checks.push({
      name: 'media',
      status: options.requireMedia ? 'fail' : 'skip',
      detail: (options.requireMedia ? '缺少成片，不能判定可发布：' : '还没成片（预出片检查跳过 media）：') + rel,
      output: '',
    });
  }

  const failed = checks.filter((check) => check.status === 'fail');
  return {
    id: manifest.id,
    title: manifest.title,
    palette: manifest.palette,
    format: manifest.format,
    fps: manifest.fps,
    duration: manifest.duration,
    status: failed.length ? 'fail' : 'pass',
    skipped: checks.filter((check) => check.status === 'skip').length,
    checks,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Render a report as Markdown.
 * @param {object} report The report.
 * @returns {string} Markdown text.
 */
export function renderMarkdown(report) {
  const lines = [];
  lines.push('# 出片体检报告 · ' + report.title);
  lines.push('');
  lines.push('- 片子：' + report.id);
  lines.push('- 色板/画幅：' + report.palette + ' / ' + report.format);
  lines.push('- 结论：**' + (report.status !== 'pass' ? '不通过，先修' : (report.skipped ? '预检查通过（有跳过项，未看成片）' : '通过，可以出片')) + '**');
  lines.push('- 时间：' + report.generatedAt);
  lines.push('');
  lines.push('| 检查项 | 结果 | 说明 |');
  lines.push('|---|---|---|');
  for (const check of report.checks) {
    const mark = check.status === 'pass' ? '✅' : (check.status === 'skip' ? '⏭️' : '❌');
    lines.push('| ' + check.name + ' | ' + mark + ' | '
      + String(check.detail).replace(/\|/g, '/') + ' |');
  }
  lines.push('');
  const failed = report.checks.filter((check) => check.status === 'fail');
  if (failed.length) {
    lines.push('## 失败详情');
    lines.push('');
    for (const check of failed) {
      lines.push('### ' + check.name);
      lines.push('');
      lines.push('    ' + check.output.split('\n').join('\n    '));
      lines.push('');
    }
  }
  return lines.join('\n');
}

/**
 * Write the report to disk as JSON and Markdown.
 * @param {object} report The report.
 * @param {string} outDir Directory to write into.
 * @returns {{json: string, markdown: string}} Written paths.
 */
export function writeReport(report, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const json = path.join(outDir, 'report.json');
  const markdown = path.join(outDir, 'report.md');
  fs.writeFileSync(json, JSON.stringify(report, null, 2), 'utf8');
  fs.writeFileSync(markdown, renderMarkdown(report), 'utf8');
  return { json, markdown };
}
