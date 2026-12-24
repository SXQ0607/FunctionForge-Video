  /**
   * @file Audit a MiniMax Mini App workspace package before publishing.
   *
   * Enforces four groups of rules:
   *   1. Plugin V1 package limits: entry count, file size, path shape.
   *   2. Plugin manifest contract: .minimax-plugin/plugin.json.
   *   3. Mini App manifest contract: package.json plus miniapp/miniapp.json.
   *   4. Payload integrity: module imports resolve, referenced assets exist.
   *
   * Usage: node tools/audit_miniapp_package.mjs [packageRoot]
   * Exit code 0 when every check passes, 1 otherwise.
   */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Hard limits imposed by the Plugin V1 runtime on a package tree. */
const LIMITS = {
  entries: 2048,
  files: 1024,
  fileBytes: 16 * 1024 * 1024,
  totalBytes: 64 * 1024 * 1024,
  pathBytes: 512,
  segmentBytes: 128,
  segments: 16,
};

/** Categories accepted by the Plugin manifest. */
const CATEGORIES = ['Office', 'Studio', 'Design & Sites', 'Code', 'Business', 'Sales',
  'Productivity', 'Tools', 'Science & Healthcare', 'Education', 'Other'];

const SEGMENT_RE = /^[A-Za-z0-9._-]+$/;
const RESERVED_RE = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
const NAME_RE = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/;
const SEMVER_RE = /^[0-9]+[.][0-9]+[.][0-9]+(?:-[0-9A-Za-z.-]+)?$/;
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

const IMPORT_RE = /(?:import|export)[ \t\r\n]+(?:[^'";]*?[ \t\r\n]+from[ \t\r\n]+)?['"]([^'"]+)['"]/g;
const DYNAMIC_IMPORT_RE = /import[ \t\r\n]*[(][ \t\r\n]*['"]([^'"]+)['"]/g;
const ASSET_LITERAL_RE = /['"]([^'"]*assets[/][^'"]+)['"]/g;
const GLB_LITERAL_RE = /['"]([^'"]+[.]glb)['"]/g;
const MODULE_SCRIPT_RE = /<script[^>]*type=["']module["'][^>]*src=["']([^"']+)["']/g;
const IMPORT_MAP_RE = /<script[^>]*type=["']importmap["'][^>]*>([^<]*)<[/]script>/;

/** Blocking problems found by the audit. */
const failures = [];
/** Non-blocking observations worth knowing about. */
const notes = [];

/**
 * Record a blocking problem.
 * @param {string} where Where the problem is.
 * @param {string} message What is wrong.
 */
function fail(where, message) {
  failures.push(where + ' - ' + message);
}

/**
 * Record a non-blocking observation.
 * @param {string} where Where the observation applies.
 * @param {string} message What was noticed.
 */
function note(where, message) {
  notes.push(where + ' - ' + message);
}

/**
 * List every entry under a directory tree.
 * @param {string} root Absolute directory path.
 * @returns {{files: {rel: string, size: number}[], dirs: string[], totalBytes: number}}
 */
function walk(root) {
  const files = [];
  const dirs = [];
  let totalBytes = 0;
  const pending = [''];
  while (pending.length > 0) {
    const rel = pending.pop();
    const abs = path.join(root, rel);
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const childRel = rel ? rel + '/' + entry.name : entry.name;
      if (entry.isSymbolicLink()) {
        fail(childRel, 'symbolic links are not allowed in a plugin package');
        continue;
      }
      if (entry.isDirectory()) {
        dirs.push(childRel);
        pending.push(childRel);
        continue;
      }
      if (!entry.isFile()) {
        fail(childRel, 'only regular files and directories are allowed');
        continue;
      }
      const size = fs.statSync(path.join(root, childRel)).size;
      totalBytes += size;
      files.push({ rel: childRel, size });
    }
  }
  return { files, dirs, totalBytes };
}

/**
 * Check the Plugin V1 package limits and path rules.
 * @param {string} root Absolute package root.
 * @param {{files: {rel: string, size: number}[], dirs: string[], totalBytes: number}} tree
 * @returns {void}
 */
function checkV1Limits(root, tree) {
  const entries = tree.files.length + tree.dirs.length;
  if (entries > LIMITS.entries) {
    fail('package', 'too many entries: ' + entries + ' > ' + LIMITS.entries);
  }
  if (tree.files.length > LIMITS.files) {
    fail('package', 'too many files: ' + tree.files.length + ' > ' + LIMITS.files);
  }
  if (tree.totalBytes > LIMITS.totalBytes) {
    fail('package', 'total size ' + tree.totalBytes + ' exceeds ' + LIMITS.totalBytes);
  }
  const seen = new Map();
  for (const file of tree.files) {
    if (file.size > LIMITS.fileBytes) {
      fail(file.rel, 'file exceeds the 16 MiB per-file limit');
    }
    const segments = file.rel.split('/');
    if (segments.length > LIMITS.segments) {
      fail(file.rel, 'path has more than ' + LIMITS.segments + ' segments');
    }
    for (const segment of segments) {
      if (!SEGMENT_RE.test(segment)) {
        fail(file.rel, 'path segment is not portable ASCII: ' + segment);
      }
      if (segment === '.' || segment === '..' || segment.endsWith('.')) {
        fail(file.rel, 'illegal path segment: ' + segment);
      }
      if (RESERVED_RE.test(segment.split('.')[0])) {
        fail(file.rel, 'reserved Windows device name: ' + segment);
      }
      if (Buffer.byteLength(segment, 'utf8') > LIMITS.segmentBytes) {
        fail(file.rel, 'path segment exceeds ' + LIMITS.segmentBytes + ' bytes');
      }
    }
    if (Buffer.byteLength(file.rel, 'utf8') > LIMITS.pathBytes) {
      fail(file.rel, 'path exceeds ' + LIMITS.pathBytes + ' bytes');
    }
    const key = file.rel.toLowerCase();
    if (seen.has(key)) {
      fail(file.rel, 'case-insensitive path collision with ' + seen.get(key));
    } else {
      seen.set(key, file.rel);
    }
  }
}

/**
 * Read a JSON file, reporting BOM and parse problems as failures.
 * @param {string} file Absolute file path.
 * @param {string} label Label used in messages.
 * @returns {object|null} Parsed value, or null when the file is unusable.
 */
function readJson(file, label) {
  if (!fs.existsSync(file)) {
    fail(label, 'file is missing');
    return null;
  }
  const text = fs.readFileSync(file, 'utf8');
  if (text.charCodeAt(0) === 0xfeff) {
    fail(label, 'file starts with a UTF-8 BOM');
    return null;
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    fail(label, 'invalid JSON: ' + error.message);
    return null;
  }
}

/**
 * Check the Plugin manifest contract.
 * @param {string} root Absolute package root.
 * @returns {void}
 */
function checkPluginManifest(root) {
  const label = '.minimax-plugin/plugin.json';
  const manifest = readJson(path.join(root, '.minimax-plugin', 'plugin.json'), label);
  if (!manifest) {
    return;
  }
  if (manifest.schemaVersion !== 1) {
    fail(label, 'schemaVersion must be 1');
  }
  if (typeof manifest.name !== 'string' || !NAME_RE.test(manifest.name)) {
    fail(label, 'name must match ' + NAME_RE.source);
  } else if (path.basename(root) !== manifest.name) {
    note(label, 'directory name differs from the manifest name');
  }
  if (typeof manifest.version !== 'string' || !SEMVER_RE.test(manifest.version)) {
    fail(label, 'version must be SemVer');
  }
  if (typeof manifest.description !== 'string' || !manifest.description.trim()) {
    fail(label, 'description must be a non-empty string');
  }
  if (typeof manifest.author !== 'string' || !manifest.author.trim()) {
    fail(label, 'author must be a non-empty string');
  }
  if (!CATEGORIES.includes(manifest.category)) {
    fail(label, 'unknown category: ' + manifest.category);
  }
  if (!Array.isArray(manifest.exampleQueries) || manifest.exampleQueries.length === 0) {
    fail(label, 'exampleQueries must be a non-empty array');
  } else {
    manifest.exampleQueries.forEach((query, index) => {
      if (typeof query !== 'string' || !query.trim()) {
        fail(label, 'exampleQueries[' + index + '] is empty');
      }
    });
  }
  for (const field of ['apps', 'mcpServers', 'skills']) {
    if (!Array.isArray(manifest[field])) {
      fail(label, field + ' must be an array');
    }
  }
  if (typeof manifest.icon !== 'string' || !manifest.icon) {
    fail(label, 'icon is required');
  } else {
    const iconPath = path.join(root, manifest.icon);
    if (!fs.existsSync(iconPath)) {
      fail(label, 'icon file is missing: ' + manifest.icon);
    } else if (!IMAGE_EXTENSIONS.has(path.extname(iconPath).toLowerCase())) {
      fail(label, 'icon must be a png, jpeg or webp file');
    }
  }
}
/**
 * Check the Mini App manifest contract.
 * @param {string} root Absolute package root.
 * @returns {void}
 */
function checkMiniAppManifest(root) {
  const pkg = readJson(path.join(root, 'package.json'), 'package.json');
  if (!pkg) {
    return;
  }
  const declaration = pkg.mcode && pkg.mcode.miniApp;
  if (!declaration) {
    fail('package.json', 'mcode.miniApp is required');
    return;
  }
  if (pkg.mcode.schemaVersion !== 2) {
    fail('package.json', 'mcode.schemaVersion must be 2');
  }
  const manifestPath = path.join(root, declaration);
  if (!fs.existsSync(manifestPath)) {
    fail('package.json', 'miniApp manifest is missing: ' + declaration);
    return;
  }
  const label = declaration;
  const manifest = readJson(manifestPath, label);
  if (!manifest) {
    return;
  }
  if (manifest.schemaVersion !== 1) {
    fail(label, 'schemaVersion must be 1');
  }
  const artifacts = manifest.artifacts || {};
  const nodeRoots = [];
  for (const role of ['client', 'node']) {
    const list = artifacts[role];
    if (!Array.isArray(list) || list.length === 0) {
      fail(label, 'artifacts.' + role + ' must be a non-empty array');
      continue;
    }
    for (const entry of list) {
      const abs = path.join(root, entry);
      if (!fs.existsSync(abs)) {
        fail(label, 'artifacts.' + role + ' root is missing: ' + entry);
        continue;
      }
      if (role === 'node') {
        nodeRoots.push(abs);
      }
    }
  }
  const entry = (manifest.runtime || {}).entry;
  if (typeof entry !== 'string' || !entry) {
    fail(label, 'runtime.entry is required');
  } else {
    const entryPath = path.join(root, entry);
    if (!fs.existsSync(entryPath)) {
      fail(label, 'runtime.entry is missing: ' + entry);
    } else if (!nodeRoots.some((nodeRoot) => entryPath.startsWith(nodeRoot + path.sep))) {
      fail(label, 'runtime.entry is not covered by an artifacts.node root');
    }
  }
  const surfacePath = (manifest.surface || {}).path;
  if (typeof surfacePath !== 'string' || !surfacePath.startsWith('/')) {
    fail(label, 'surface.path must start with a slash');
  } else if (surfacePath.indexOf('?') >= 0 || surfacePath.indexOf('#') >= 0
      || surfacePath.indexOf(String.fromCharCode(92)) >= 0) {
    fail(label, 'surface.path must not carry a query, fragment or backslash');
  }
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
 * Resolve an import specifier to a package relative path.
 * @param {string} specifier Import specifier as written in the source.
 * @param {string} fromRel Path of the importing file, relative to the client root.
 * @param {Record<string, string>} importMap Bare specifier map from the page.
 * @returns {string|null} Relative path, or null for a specifier the browser resolves.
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
 * Check that every module import resolves and every referenced asset exists.
 * @param {string} root Absolute package root.
 * @returns {void}
 */
function checkPayload(root) {
  const clientRoot = path.join(root, 'miniapp', 'client');
  const indexPath = path.join(clientRoot, 'index.html');
  if (!fs.existsSync(indexPath)) {
    fail('client', 'miniapp/client/index.html is missing');
    return;
  }
  const html = fs.readFileSync(indexPath, 'utf8');
  const importMap = {};
  const mapMatch = html.match(IMPORT_MAP_RE);
  if (mapMatch) {
    try {
      const parsed = JSON.parse(mapMatch[1]);
      Object.assign(importMap, parsed.imports || {});
    } catch (error) {
      fail('client/index.html', 'import map is not valid JSON: ' + error.message);
    }
  }
  const queue = [];
  MODULE_SCRIPT_RE.lastIndex = 0;
  let scriptMatch;
  while ((scriptMatch = MODULE_SCRIPT_RE.exec(html)) !== null) {
    queue.push(scriptMatch[1].replace(/^[.][/]/, ''));
  }
  const visited = new Set();
  const missing = [];
  while (queue.length > 0) {
    const rel = queue.shift();
    if (visited.has(rel)) {
      continue;
    }
    visited.add(rel);
    const abs = path.join(clientRoot, rel);
    if (!fs.existsSync(abs)) {
      missing.push(rel);
      continue;
    }
    if (!rel.endsWith('.js') && !rel.endsWith('.mjs')) {
      continue;
    }
    const source = stripComments(fs.readFileSync(abs, 'utf8'));
    const specifiers = new Set();
    for (const pattern of [IMPORT_RE, DYNAMIC_IMPORT_RE]) {
      pattern.lastIndex = 0;
      let found;
      while ((found = pattern.exec(source)) !== null) {
        specifiers.add(found[1]);
      }
    }
    for (const specifier of specifiers) {
      const target = resolveSpecifier(specifier, rel, importMap);
      if (target === null) {
        note(rel, 'specifier left to the browser: ' + specifier);
        continue;
      }
      if (!visited.has(target)) {
        queue.push(target);
      }
    }
  }
  missing.forEach((rel) => fail('client', 'unresolved import: ' + rel));
  const vendorRoot = path.join(clientRoot, 'vendor');
  if (fs.existsSync(vendorRoot)) {
    const vendorFiles = walk(vendorRoot).files.map((file) => 'vendor/' + file.rel);
    const unreachable = vendorFiles.filter((rel) => !visited.has(rel));
    if (unreachable.length > 0) {
      note('client/vendor', unreachable.length + ' unreachable file(s), first: '
        + unreachable.slice(0, 10).join(', '));
    }
  }
  const clientFiles = walk(clientRoot).files
    .filter((file) => file.rel.endsWith('.js') || file.rel.endsWith('.mjs') || file.rel.endsWith('.html'));
  const missingAssets = new Set();
  for (const file of clientFiles) {
    const source = stripComments(fs.readFileSync(path.join(clientRoot, file.rel), 'utf8'));
    for (const pattern of [ASSET_LITERAL_RE, GLB_LITERAL_RE]) {
      pattern.lastIndex = 0;
      let found;
      while ((found = pattern.exec(source)) !== null) {
        const reference = found[1];
        if (reference.startsWith('http')) {
          continue;
        }
        const base = pattern === GLB_LITERAL_RE ? 'assets/models/' : '';
        const target = path.posix.normalize(base + reference.replace(/^[.][/]/, ''));
        if (!fs.existsSync(path.join(clientRoot, target))) {
          missingAssets.add(file.rel + ' -> ' + reference);
        }
      }
    }
  }
  missingAssets.forEach((reference) => fail('client', 'referenced asset is missing: ' + reference));
}

/**
 * Entry point: run every audit group and report the result.
 * @returns {void}
 */
function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const fallback = path.join(here, '..', 'miniapps', 'juzhimao-ledger');
  const root = path.resolve(process.argv[2] || fallback);
  if (!fs.existsSync(root)) {
    console.error('package root does not exist: ' + root);
    process.exit(1);
  }
  const tree = walk(root);
  checkV1Limits(root, tree);
  checkPluginManifest(root);
  checkMiniAppManifest(root);
  checkPayload(root);
  console.log('package : ' + root);
  console.log('entries : ' + (tree.files.length + tree.dirs.length)
    + '   files: ' + tree.files.length
    + '   size: ' + (tree.totalBytes / 1048576).toFixed(2) + ' MiB');
  notes.forEach((entry) => console.log('note : ' + entry));
  if (failures.length > 0) {
    failures.forEach((entry) => console.error('FAIL : ' + entry));
    console.error(failures.length + ' check(s) failed');
    process.exit(1);
  }
  console.log('OK : every check passed');
}

main();
