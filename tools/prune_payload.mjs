  /**
   * @file Remove files that a Mini App package payload cannot reach.
   *
   * A Mini App package is adopted as a whole, so every unused byte ships to the
   * user. This tool removes the three kinds of dead weight a project-to-package
   * sync leaves behind:
   *
   *   1. vendor modules that no reachable module imports,
   *   2. model files that no source literal names,
   *   3. source-art folders the app never loads, such as assets/actor.
   *
   * Files outside those classes are never touched, so generated textures that a
   * JSON descriptor points at stay put.
   *
   * Usage: node tools/prune_payload.mjs [packageRoot] [--apply]
   * Without --apply the tool only prints the plan.
   */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** Client subtrees whose unreferenced files may be removed. */
const PRUNABLE_ROOTS = ['vendor', 'assets/models', 'assets/actor'];
const SOURCE_RE = /\.(js|mjs|html)$/;
const IMPORT_RE = /(?:import|export)[ \t\r\n]+(?:[^'";]*?[ \t\r\n]+from[ \t\r\n]+)?['"]([^'"]+)['"]/g;
const DYNAMIC_IMPORT_RE = /import[ \t\r\n]*[(][ \t\r\n]*['"]([^'"]+)['"]/g;
const ASSET_LITERAL_RE = /['"]([^'"]*assets[/][^'"]+)['"]/g;
const GLB_LITERAL_RE = /['"]([^'"]+[.]glb)['"]/g;
const MODULE_SCRIPT_RE = /<script[^>]*type=["']module["'][^>]*src=["']([^"']+)["']/g;
const IMPORT_MAP_RE = /<script[^>]*type=["']importmap["'][^>]*>([^<]*)<[/]script>/;

/**
 * List every file under a directory tree.
 * @param {string} root Absolute directory path.
 * @returns {{rel: string, size: number}[]} Files with package relative paths.
 */
function walk(root) {
  const files = [];
  const pending = [''];
  while (pending.length > 0) {
    const rel = pending.pop();
    const abs = path.join(root, rel);
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const childRel = rel ? rel + '/' + entry.name : entry.name;
      if (entry.isDirectory()) {
        pending.push(childRel);
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      files.push({ rel: childRel, size: fs.statSync(path.join(root, childRel)).size });
    }
  }
  return files;
}

/**
 * Remove comments so documentation examples are not mistaken for imports.
 * @param {string} text Source text.
 * @returns {string} Text without comments.
 */
function stripComments(text) {
  let out = '';
  let index = 0;
  while (index < text.length) {
    const pair = text.substr(index, 2);
    if (pair === '/*') {
      const end = text.indexOf('*/', index + 2);
      index = end < 0 ? text.length : end + 2;
      out += ' ';
      continue;
    }
    if (pair === '//') {
      const end = text.indexOf(String.fromCharCode(10), index);
      index = end < 0 ? text.length : end;
      out += ' ';
      continue;
    }
    out += text[index];
    index += 1;
  }
  return out;
}

/**
 * Resolve an import specifier to a client relative path.
 * @param {string} specifier Import specifier as written in the source.
 * @param {string} fromRel Path of the importing file, relative to the client root.
 * @param {Record<string, string>} importMap Bare specifier map from the page.
 * @returns {string|null} Relative path, or null for a browser resolved specifier.
 */
function resolveSpecifier(specifier, fromRel, importMap) {
  if (specifier.startsWith('.')) {
    return path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), specifier));
  }
  const exact = importMap[specifier];
  if (exact) {
    return exact.replace(/^[.][/]/, '');
  }
  for (const [prefix, target] of Object.entries(importMap)) {
    if (prefix.endsWith('/') && specifier.startsWith(prefix)) {
      return path.posix.join(target.replace(/^[.][/]/, ''), specifier.slice(prefix.length));
    }
  }
  return null;
}
/**
 * Work out which client files the app can reach and which assets it names.
 * @param {string} clientRoot Absolute path of the client payload root.
 * @returns {{reachable: Set<string>, referenced: Set<string>}}
 */
function analyze(clientRoot) {
  const html = fs.readFileSync(path.join(clientRoot, 'index.html'), 'utf8');
  const importMap = {};
  const mapMatch = html.match(IMPORT_MAP_RE);
  if (mapMatch) {
    Object.assign(importMap, JSON.parse(mapMatch[1]).imports || {});
  }
  const queue = [];
  MODULE_SCRIPT_RE.lastIndex = 0;
  let scriptMatch;
  while ((scriptMatch = MODULE_SCRIPT_RE.exec(html)) !== null) {
    queue.push(scriptMatch[1].replace(/^[.][/]/, ''));
  }
  const reachable = new Set();
  while (queue.length > 0) {
    const rel = queue.shift();
    if (reachable.has(rel)) {
      continue;
    }
    reachable.add(rel);
    const abs = path.join(clientRoot, rel);
    if (!fs.existsSync(abs) || (!rel.endsWith('.js') && !rel.endsWith('.mjs'))) {
      continue;
    }
    const source = stripComments(fs.readFileSync(abs, 'utf8'));
    for (const pattern of [IMPORT_RE, DYNAMIC_IMPORT_RE]) {
      pattern.lastIndex = 0;
      let found;
      while ((found = pattern.exec(source)) !== null) {
        const target = resolveSpecifier(found[1], rel, importMap);
        if (target !== null) {
          queue.push(target);
        }
      }
    }
  }
  const referenced = new Set();
  for (const file of walk(clientRoot)) {
    if (!SOURCE_RE.test(file.rel)) {
      continue;
    }
    const source = stripComments(fs.readFileSync(path.join(clientRoot, file.rel), 'utf8'));
    for (const pattern of [ASSET_LITERAL_RE, GLB_LITERAL_RE]) {
      pattern.lastIndex = 0;
      let found;
      while ((found = pattern.exec(source)) !== null) {
        const base = pattern === GLB_LITERAL_RE ? 'assets/models/' : '';
        referenced.add(path.posix.normalize(base + found[1].replace(/^[.][/]/, '')));
      }
    }
  }
  return { reachable: reachable, referenced: referenced };
}

/**
 * List the client files that no code path can use.
 * @param {string} clientRoot Absolute path of the client payload root.
 * @returns {string[]} Client relative paths.
 */
function planPrune(clientRoot) {
  const analysis = analyze(clientRoot);
  const candidates = [];
  for (const file of walk(clientRoot)) {
    const prunable = PRUNABLE_ROOTS.some((root) => file.rel.startsWith(root + '/'));
    if (!prunable) {
      continue;
    }
    if (analysis.reachable.has(file.rel) || analysis.referenced.has(file.rel)) {
      continue;
    }
    candidates.push(file.rel);
  }
  return candidates;
}

/**
 * Find the recoverable delete helper shipped with the desktop app.
 * @returns {string|null} Absolute path of the helper, or null when it is absent.
 */
function findTrashCommand() {
  const binDir = path.join(process.env.USERPROFILE || '', '.minimax', 'bin');
  if (!fs.existsSync(binDir)) {
    return null;
  }
  const name = fs.readdirSync(binDir)
    .find((entry) => entry.startsWith('mavis-trash') && entry.endsWith('.cmd'));
  return name ? path.join(binDir, name) : null;
}

/**
 * Move the planned files to the recoverable delete bin.
 * @param {string} clientRoot Absolute path of the client payload root.
 * @param {string[]} candidates Client relative paths.
 * @returns {number} Number of files handed to the delete helper.
 */
function applyPrune(clientRoot, candidates) {
  const trash = findTrashCommand();
  if (!trash) {
    throw new Error('the recoverable delete helper was not found');
  }
  let count = 0;
  for (let index = 0; index < candidates.length; index += 20) {
    const batch = candidates.slice(index, index + 20)
      .map((rel) => path.join(clientRoot, rel));
    const quoted = batch.map((entry) => "'" + entry + "'").join(' ');
    execFileSync('powershell.exe',
      ['-NoProfile', '-Command', "& '" + trash + "' " + quoted],
      { stdio: 'ignore' });
    count += batch.length;
  }
  return count;
}

/**
 * Entry point: plan the prune, then apply it when asked.
 * @returns {void}
 */
function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const fallback = path.join(here, '..', 'miniapps', 'juzhimao-ledger');
  const apply = process.argv.includes('--apply');
  const rootArg = process.argv.slice(2).find((arg) => !arg.startsWith('--'));
  const root = path.resolve(rootArg || fallback);
  const clientRoot = path.join(root, 'miniapp', 'client');
  if (!fs.existsSync(clientRoot)) {
    console.error('client payload is missing: ' + clientRoot);
    process.exit(1);
  }
  const candidates = planPrune(clientRoot);
  if (!apply) {
    candidates.forEach((rel) => console.log(rel));
    console.log(candidates.length + ' file(s) would be removed');
    return;
  }
  const removed = applyPrune(clientRoot, candidates);
  console.log('removed ' + removed + ' unreachable file(s)');
}

main();
