/**
 * @file Run every test file in one go.
 *
 * Each area keeps its own test file so people can work in parallel without
 * touching one file. This runner discovers them all, so CI and a developer run
 * exactly the same thing.
 *
 * Usage:
 *   node tools/test_all.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Every test file in the tools folder.
 * @returns {string[]} Absolute paths.
 */
/**
 * Tests that belong to another project and need their own environment.
 * They stay in the repository but are not part of the film pipeline suite.
 */
const EXCLUDED = ['test_all.mjs', 'test_server.mjs', 'test_browser_boot.mjs'];

export function findTests() {
  return fs.readdirSync(here)
    .filter((name) => /^test_.*\.mjs$/.test(name))
    .filter((name) => !EXCLUDED.includes(name))
    .sort()
    .map((name) => path.join(here, name));
}

/**
 * Run every test file.
 * @returns {{passed: number, failed: number, files: object[]}} Summary.
 */
export function runAll() {
  const files = findTests();
  const results = [];
  let passed = 0;
  let failed = 0;
  for (const file of files) {
    const result = spawnSync(process.execPath, [file], { encoding: 'utf8' });
    const out = ((result.stdout || '') + (result.stderr || '')).trim();
    const ok = result.status === 0;
    if (ok) passed += 1;
    else failed += 1;
    results.push({ file: path.basename(file), ok, out: out.split(/\r?\n/).slice(-3).join(' | ') });
    console.log((ok ? 'PASS  ' : 'FAIL  ') + path.basename(file) + (ok ? '' : '  ' + results[results.length - 1].out));
  }
  return { passed, failed, files: results };
}

if (process.argv[1] && process.argv[1].endsWith('test_all.mjs')) {
  const summary = runAll();
  console.log('\n' + summary.passed + '/' + (summary.passed + summary.failed) + ' 个测试文件通过');
  if (summary.failed > 0) process.exitCode = 1;
}
