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
export function probeMedia(file, root) {
  const ffmpeg = findFfmpeg();
  const info = { file: root ? path.relative(root, file) : file, ok: false };
  if (!fs.existsSync(file)) {
    info.error = 'file not found';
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
  const segments = black.out.match(/black_start:[\d.]+ black_end:[\d.]+/g) || [];
  info.blackSegments = segments.length;
  info.ok = true;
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
  const problems = lines.filter((line) => line.startsWith('FAIL') || line.includes(' 处问题') || line.includes(' 条风格问题'));
  const okLine = lines.find((line) => line.includes('"ok": true'));
  if (okLine) problems.length = 0;
  return {
    name: spec.name,
    status: failed ? 'fail' : 'pass',
    detail: problems.length ? problems.join(' | ') : (okLine ? 'ok' : (lines.slice(-1)[0] || 'ok')),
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
    args: [path.join(root, 'tools', 'manifest.mjs'), 'validate', manifestPath],
    cwd: root,
  });
  checks.push(manifestCheck);

  if (manifest.checks && manifest.checks.includes('style') && options.sources.length) {
    const args = [path.join(root, 'skills', 'code-frame-video', 'scripts', 'audit_style.mjs'),
      '--palette=' + (manifest.palette || 'paper')];
    for (const source of options.sources) args.push(source);
    checks.push(runChecker({ name: 'style', command: process.execPath, args, cwd: root }));
  }

  if (manifest.checks && manifest.checks.includes('shots') && options.template) {
    const args = [path.join(root, 'tools', 'audit_shots.mjs'), manifestPath,
      options.template, '--palette=' + (manifest.palette || 'paper')];
    checks.push(runChecker({ name: 'shots', command: process.execPath, args, cwd: root }));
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

  if (options.video && fs.existsSync(options.video)) {
    const probe = probeMedia(options.video, root);
    checks.push({
      name: 'media',
      status: probe.ok ? 'pass' : 'fail',
      detail: probe.ok
        ? probe.width + 'x' + probe.height + ' · ' + probe.duration + 's · '
          + (probe.hasAudio ? 'audio ' + probe.meanVolume + 'dB' : 'no audio')
          + (probe.blackSegments ? ' · ' + probe.blackSegments + ' black segments' : '')
        : probe.error,
      output: JSON.stringify(probe),
    });
  } else if (options.video) {
    checks.push({
      name: 'media',
      status: 'skip',
      detail: '还没有成片（' + path.relative(root, options.video) + '），先跑 ff build',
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
  lines.push('- 结论：**' + (report.status === 'pass' ? '通过，可以出片' : '不通过，先修') + '**');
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
