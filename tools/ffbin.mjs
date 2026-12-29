/**
 * @file Locate the local ffmpeg and python builds.
 *
 * Zero-cost means zero paid services, so the toolchain has to run on whatever
 * the machine already has. These helpers find ffmpeg and python once and fail
 * with a clear message instead of a cryptic spawn error.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Find a local ffmpeg executable.
 * @returns {string} Absolute path of the executable.
 */
export function findFfmpeg() {
  const candidates = [
    path.join(process.env.APPDATA || '', 'Python', 'Python310', 'site-packages',
      'imageio_ffmpeg', 'binaries', 'ffmpeg-win-x86_64-v7.1.exe'),
    'C:/Program Files/ffmpeg/bin/ffmpeg.exe',
    'ffmpeg',
  ];
  for (const candidate of candidates) {
    if (candidate.includes('/') && fs.existsSync(candidate)) return candidate;
  }
  const roots = [process.env.APPDATA || '', process.env.LOCALAPPDATA || ''];
  for (const root of roots) {
    if (!root) continue;
    const base = path.join(root, 'Python');
    if (!fs.existsSync(base)) continue;
    for (const dir of fs.readdirSync(base)) {
      const binaries = path.join(base, dir, 'site-packages', 'imageio_ffmpeg', 'binaries');
      if (!fs.existsSync(binaries)) continue;
      for (const name of fs.readdirSync(binaries)) {
        if (name.toLowerCase().startsWith('ffmpeg') && name.toLowerCase().endsWith('.exe')) {
          return path.join(binaries, name);
        }
      }
    }
  }
  const pwRoot = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  if (fs.existsSync(pwRoot)) {
    for (const dir of fs.readdirSync(pwRoot).filter((name) => name.startsWith('ffmpeg-'))) {
      for (const exeName of ['ffmpeg-win64.exe', 'ffmpeg.exe']) {
        const exe = path.join(pwRoot, dir, exeName);
        if (fs.existsSync(exe)) return exe;
      }
    }
  }
  throw new Error('ffmpeg not found on this machine');
}

/**
 * Find a local python interpreter.
 * @returns {string} Absolute path of the interpreter.
 */
export function findPython() {
  const candidates = [
    'C:/Program Files/Python310/python.exe',
    'C:/Python310/python.exe',
    'python',
  ];
  for (const candidate of candidates) {
    if (candidate.includes('/') && fs.existsSync(candidate)) return candidate;
  }
  throw new Error('python not found on this machine');
}

/**
 * Default project root: the folder that holds tools/.
 * @returns {string} Absolute path.
 */
export function defaultRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
}

/**
 * Current platform name, used in reports.
 * @returns {string} os.platform().
 */
export function platformName() {
  return os.platform() + ' ' + os.arch();
}
