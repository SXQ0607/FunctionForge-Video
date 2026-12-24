  /**
   * @file Create the GitHub repository and push the prepared distribution.
   *
   * The credential is read from the GH_TOKEN environment variable only. It is
   * never written to a file, to git config, or into the remote URL: the push
   * uses a temporary askpass helper that reads the same environment variable.
   *
   * Usage (PowerShell):
   *   $env:GH_TOKEN = '<your token>'
   *   node tools/push_github.mjs
   */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const OWNER = 'SXQ0607';
const REPO = 'juzhimao-ledger-kit';
const API = 'https://api.github.com';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', 'dist', 'juzhimao-ledger-kit');

const token = process.env.GH_TOKEN;
if (!token) {
  console.error('set GH_TOKEN in the environment first');
  process.exit(1);
}
if (!fs.existsSync(path.join(repoRoot, '.git'))) {
  console.error('not a git repository: ' + repoRoot);
  process.exit(1);
}

const headers = {
  Authorization: 'Bearer ' + token,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'code-frame-video-publisher',
};

/**
 * Call the GitHub REST API.
 * @param {string} method HTTP method.
 * @param {string} url Absolute URL.
 * @param {object} [body] Optional JSON body.
 * @returns {Promise<{status: number, data: any}>} Status and parsed body.
 */
async function api(method, url, body) {
  const response = await fetch(url, {
    method: method,
    headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data: data };
}

/**
 * Entry point.
 * @returns {Promise<void>
 */
async function main() {
  const target = API + '/repos/' + OWNER + '/' + REPO;
  const existing = await api('GET', target);
  if (existing.status === 404) {
    const created = await api('POST', API + '/user/repos', {
      name: REPO,
      description: '爵士恏猫零成本产线：代码逐帧视频（生成艺术参数台 + 固定风格与检查器）与 3D 世界 Mini App。',
      private: true,
      auto_init: false,
    });
    if (created.status >= 300) {
      console.error('cannot create the repository: ' + JSON.stringify(created.data));
      process.exit(1);
    }
    console.log('created ' + created.data.full_name + ' (private)');
  } else if (existing.status >= 300) {
    console.error('cannot read the repository: ' + JSON.stringify(existing.data));
    process.exit(1);
  } else {
    console.log('repository exists: ' + existing.data.full_name + ' (' + existing.data.visibility + ')');
  }

  const askpass = path.join(os.tmpdir(), 'codefilm-askpass-' + process.pid + '.cmd');
  fs.writeFileSync(askpass, '@echo off\necho %GH_TOKEN%\n', 'utf8');
  try {
    const env = { ...process.env, GH_TOKEN: token, GIT_ASKPASS: askpass, GIT_TERMINAL_PROMPT: '0' };
    const run = (args) => execFileSync('git', args, { cwd: repoRoot, env: env, stdio: 'inherit' });
    try { run(['remote', 'remove', 'origin']); } catch { /* no remote yet */ }
    run(['remote', 'add', 'origin', 'https://' + OWNER + '@github.com/' + OWNER + '/' + REPO + '.git']);
    run(['push', '-u', 'origin', 'main']);
  } finally {
    fs.rmSync(askpass, { force: true });
  }
  console.log('pushed: https://github.com/' + OWNER + '/' + REPO);
}

main();
