/**
 * @file Locate playwright-core and a Chromium binary without hardcoded user paths.
 *
 * Resolution order:
 *   1. FF_PLAYWRIGHT / FF_CHROMIUM environment variables (explicit overrides)
 *   2. Local node_modules (npm install playwright-core)
 *   3. Global NODE_PATH / npm global folder
 *   4. Playwright browser cache (~/.cache/ms-playwright or %LOCALAPPDATA%/ms-playwright)
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/**
 * Load the playwright browser API.
 * @returns {object} Playwright module.
 */
export function loadPlaywright() {
  const candidates = [];
  if (process.env.FF_PLAYWRIGHT) candidates.push(process.env.FF_PLAYWRIGHT);
  candidates.push('playwright-core', 'playwright');
  for (const entry of (process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean)) {
    candidates.push(path.join(entry, 'playwright-core'));
  }
  const globalModules = process.env.APPDATA ? path.join(process.env.APPDATA, 'npm', 'node_modules') : '';
  if (globalModules) candidates.push(path.join(globalModules, 'playwright-core'));

  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch {
      continue;
    }
  }
  throw new Error('playwright-core was not found. Run "npm install" or set FF_PLAYWRIGHT to its module path.');
}

/**
 * Locate a local Chromium (or Chrome / Edge) executable.
 * @returns {string|undefined} Executable path, or undefined to let Playwright resolve its default.
 */
export function findChromium() {
  if (process.env.FF_CHROMIUM && fs.existsSync(process.env.FF_CHROMIUM)) return process.env.FF_CHROMIUM;
  const bases = [
    path.join(process.env.LOCALAPPDATA || '', 'ms-playwright'),
    path.join(os.homedir(), '.cache', 'ms-playwright'),
  ];
  for (const base of bases) {
    if (!base || !fs.existsSync(base)) continue;
    const builds = fs.readdirSync(base)
      .filter((name) => name.startsWith('chromium-'))
      .sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)));
    for (const build of builds) {
      for (const rel of ['chrome-win64/chrome.exe', 'chrome-linux/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']) {
        const exe = path.join(base, build, ...rel.split('/'));
        if (fs.existsSync(exe)) return exe;
      }
    }
  }
  const systemBrowsers = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ];
  for (const exe of systemBrowsers) {
    if (fs.existsSync(exe)) return exe;
  }
  return undefined;
}
