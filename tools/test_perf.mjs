/**
 * @file Guard the performance measurement tool.
 *
 * The capability comparison quotes numbers from this tool, so the tool has to
 * keep working and keep reporting the same fields. A benchmark that silently
 * breaks is worse than no benchmark.
 *
 * @module tools/test_perf
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const toolPath = path.join(here, 'perf', 'run.mjs');

test('perf: the tool file is where the docs say it is', () => {
  assert.ok(fs.existsSync(toolPath), 'the measurement tool must exist at tools/perf/run.mjs');
});

test('perf: the CLI accepts a manifest and reports the four cost groups', () => {
  const source = fs.readFileSync(toolPath, 'utf8');
  assert.match(source, /--manifest/);
  assert.match(source, /--runs/);
  assert.match(source, /--frames/);
  assert.match(source, /--json/);
});

test('perf: it measures startup, draw, capture and the checks', () => {
  const source = fs.readFileSync(toolPath, 'utf8');
  assert.match(source, /coldSeconds/);
  assert.match(source, /warmSeconds/);
  assert.match(source, /drawPerFrameMs/);
  assert.match(source, /perFrameMs/);
  assert.match(source, /checksSeconds/);
});

test('perf: the draw cost is measured in-page with the GPU drained', () => {
  // Without the drain the number would be queued work, not real work.
  const source = fs.readFileSync(toolPath, 'utf8');
  assert.match(source, /readPixels/);
  assert.match(source, /__setT/);
});

test('perf: the capture cost is differenced from two frame counts', () => {
  const source = fs.readFileSync(toolPath, 'utf8');
  assert.match(source, /options\.frames - 1/);
  assert.match(source, /median/);
});

test('perf: it refuses to run without a manifest', () => {
  const source = fs.readFileSync(toolPath, 'utf8');
  assert.match(source, /usage: node tools\/perf\/run\.mjs/);
});

test('perf: the tool accepts environment variables as well as flags', () => {
  // Some hosts cannot forward command-line arguments to a child process.
  const source = fs.readFileSync(toolPath, 'utf8');
  assert.match(source, /FF_PERF_MANIFEST/);
  assert.match(source, /FF_PERF_RUNS/);
});

test('perf: the docs point at the command that produces the numbers', () => {
  const doc = fs.readFileSync(path.join(root, 'docs', 'benchmark.md'), 'utf8');
  assert.match(doc, /tools\/perf\/run\.mjs --manifest/);
});

test('perf: the saved measurements are in the repository', () => {
  for (const name of ['rain', 'v5']) {
    const file = path.join(root, 'reports', 'perf', name + '.json');
    assert.ok(fs.existsSync(file), 'missing measurement: ' + file);
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(data.capture.perFrameMs > 0, name + ': capture cost must be positive');
    assert.ok(data.startup.drawPerFrameMs > 0, name + ': draw cost must be positive');
  }
});
