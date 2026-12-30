#!/usr/bin/env node
/**
 * @file case_library.mjs — 案例库的索引器 / 校验器。
 *
 * cases/ 里放的是"别人做好的、可商用的成品案例"（模板描述 + 风格配方 + 风格目录）。
 * 本脚本把它们扫成一份机读索引 cases/catalog.json：每个案例来自哪个仓库、什么协议、
 * 入库 commit、自带哪些文件、从源码里抽出来的主色 / 字体指纹。
 *
 * 用法：
 *   node tools/case_library.mjs --build     # 重建 cases/catalog.json
 *   node tools/case_library.mjs --check     # 质量门：协议/归属/文件完整性，缺了就退出码 1
 *   node tools/case_library.mjs --list      # 打印索引表
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CASES = path.join(ROOT, 'cases');
const CATALOG = path.join(CASES, 'catalog.json');
const ALLOWED_LICENSES = new Set(['Apache-2.0', 'MIT', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'CC0-1.0']);

const args = new Set(process.argv.slice(2));
const sources = JSON.parse(fs.readFileSync(path.join(CASES, 'sources.json'), 'utf8')).sources;
const sourceByKey = Object.fromEntries(sources.map((s) => [s.key, s]));

/** Top hex colours by frequency in a text of CSS/HTML. */
function coloursOf(text) {
  const counts = new Map();
  const re = /#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    let hex = m[0].toUpperCase();
    if (hex.length === 4) hex = '#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3];
    counts.set(hex, (counts.get(hex) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([hex, n]) => ({ hex, n }));
}

/** Font families declared in a text of CSS/HTML. */
function fontsOf(text) {
  const out = new Set();
  const re = /font-family\s*:\s*([^;}]+)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const first = m[1].split(',')[0].replace(/['"]/g, '').trim();
    if (first && first.length < 40) out.add(first);
  }
  return [...out].slice(0, 5);
}

/** Read the html body of a case folder (first existing candidate). */
function htmlOf(dir, names) {
  for (const name of names) {
    const file = path.join(dir, name);
    if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  }
  return '';
}

function esc(s) { return String(s || '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim(); }

function buildCatalog() {
  const cases = [];

  // --- html-video: one folder per template ---------------------------------
  const hvDir = path.join(CASES, 'html-video');
  for (const id of fs.readdirSync(hvDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
    const dir = path.join(hvDir, id);
    const yaml = fs.readFileSync(path.join(dir, 'template.html-video.yaml'), 'utf8');
    const field = (name) => {
      const m = new RegExp('^' + name + ':\\s*(.+)$', 'm').exec(yaml);
      return m ? m[1].replace(/^['"]|['"]$/g, '').trim() : '';
    };
    const descMatch = /description:\s*>\s*\n((?:\s+.+\n)+)/.exec(yaml) || /description:\s*(.+)/.exec(yaml);
    const description = descMatch ? descMatch[1].replace(/\s+/g, ' ').trim() : '';
    const tagsMatch = /tags:\s*\[([^\]]*)\]/.exec(yaml);
    const tags = tagsMatch ? tagsMatch[1].split(',').map((t) => t.trim()).filter(Boolean) : [];
    const html = htmlOf(dir, ['index.html', 'source/index.html', 'compositions/graphics.html']);
    cases.push({
      id: 'html-video/' + id, kind: 'template', group: 'html-video',
      title: field('name') || id, summary: description || field('description'),
      tags, category: [field('category'), field('subcategory')].filter(Boolean).join('/'),
      source: 'html-video', sourceUrl: sourceByKey['html-video'].url + '/tree/main/templates/' + id,
      license: sourceByKey['html-video'].license,
      files: fs.readdirSync(dir).sort(),
      hasPreview: fs.existsSync(path.join(dir, 'preview.png')) || fs.existsSync(path.join(dir, 'poster.svg')),
      colours: coloursOf(html), fonts: fontsOf(html),
    });
  }

  // --- claude-styles: one folder per named style ---------------------------
  const csDir = path.join(CASES, 'claude-styles');
  for (const id of fs.readdirSync(csDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
    const dir = path.join(csDir, id);
    const skill = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8');
    const fm = /^---\s*\n([\s\S]*?)\n---/.exec(skill);
    const front = fm ? fm[1] : '';
    const name = (/^name:\s*(.+)$/m.exec(front) || [])[1] || id;
    const description = ((/^description:\s*([\s\S]*?)(?=\n\w+:|$)/m.exec(front) || [])[1] || '').replace(/\s+/g, ' ').trim();
    const html = htmlOf(dir, ['template.html']);
    cases.push({
      id: 'claude-styles/' + id, kind: 'style', group: 'claude-styles',
      title: name, summary: description.slice(0, 240), tags: ['style'], category: 'style',
      source: 'claude-styles', sourceUrl: sourceByKey['claude-styles'].url + '/tree/main/skills/' + id,
      license: sourceByKey['claude-styles'].license,
      files: fs.readdirSync(dir).sort(),
      hasPreview: false,
      colours: coloursOf(html), fonts: fontsOf(html),
    });
  }

  // --- lumreels: one catalog of 163 style cards ----------------------------
  const lrFile = path.join(CASES, 'lumreels', 'catalog.json');
  let lumreels = { count: 0, categories: {} };
  if (fs.existsSync(lrFile)) {
    const list = JSON.parse(fs.readFileSync(lrFile, 'utf8'));
    lumreels.count = list.length;
    for (const item of list) lumreels.categories[item.category || 'other'] = (lumreels.categories[item.category || 'other'] || 0) + 1;
  }

  return {
    schema: 'functionforge/cases@1',
    note: '由 tools/case_library.mjs --build 生成；只放可商用（Apache-2.0/MIT）的成品案例。',
    sources: sources.map((s) => ({ key: s.key, repo: s.repo, url: s.url, license: s.license, commit: s.commit, commitDate: s.commitDate, stars: s.stars })),
    counts: {
      cases: cases.length,
      templates: cases.filter((c) => c.kind === 'template').length,
      styles: cases.filter((c) => c.kind === 'style').length,
      lumreelsCards: lumreels.count,
    },
    lumreels,
    cases,
  };
}

function check(catalog) {
  const problems = [];
  for (const s of sources) {
    if (!ALLOWED_LICENSES.has(s.license)) problems.push('source ' + s.key + ' license not commercial-friendly: ' + s.license);
    if (!s.commit || s.commit.length < 8) problems.push('source ' + s.key + ' missing commit pin');
    const licenceFile = path.resolve(ROOT, s.dir, 'LICENSE');
    if (!fs.existsSync(licenceFile)) problems.push('source ' + s.key + ' missing LICENSE copy at ' + path.relative(ROOT, licenceFile));
  }
  if (!catalog.cases.length) problems.push('catalog has no cases');
  for (const c of catalog.cases) {
    if (!c.sourceUrl) problems.push(c.id + ' missing sourceUrl');
    if (!ALLOWED_LICENSES.has(c.license)) problems.push(c.id + ' license not allowed: ' + c.license);
    if (!c.files || !c.files.length) problems.push(c.id + ' has no files');
    if (!c.summary) problems.push(c.id + ' has no summary');
  }
  if (!fs.existsSync(path.join(CASES, 'ATTRIBUTION.md'))) problems.push('cases/ATTRIBUTION.md missing');
  return problems;
}

if (args.has('--build')) {
  const catalog = buildCatalog();
  fs.writeFileSync(CATALOG, JSON.stringify(catalog, null, 1) + '\n', 'utf8');
  const problems = check(catalog);
  console.log('catalog -> cases/catalog.json  cases=' + catalog.counts.cases
    + ' templates=' + catalog.counts.templates + ' styles=' + catalog.counts.styles
    + ' lumreelsCards=' + catalog.counts.lumreelsCards);
  if (problems.length) { console.log('CHECK FAIL:'); for (const p of problems) console.log('  - ' + p); process.exitCode = 1; }
  else console.log('CHECK OK');
} else if (args.has('--check')) {
  const catalog = JSON.parse(fs.readFileSync(CATALOG, 'utf8'));
  const problems = check(catalog);
  if (problems.length) { console.log('CHECK FAIL:'); for (const p of problems) console.log('  - ' + p); process.exitCode = 1; }
  else console.log('CHECK OK  cases=' + catalog.counts.cases + ' templates=' + catalog.counts.templates + ' styles=' + catalog.counts.styles + ' lumreelsCards=' + catalog.counts.lumreelsCards);
} else if (args.has('--list')) {
  const catalog = JSON.parse(fs.readFileSync(CATALOG, 'utf8'));
  for (const c of catalog.cases) {
    const col = (c.colours || []).slice(0, 3).map((x) => x.hex).join(' ');
    console.log(c.id.padEnd(44) + (c.title || '').padEnd(22) + (col || '-').padEnd(22) + (c.tags || []).slice(0, 4).join(','));
  }
} else {
  console.error('usage: node tools/case_library.mjs --build | --check | --list');
  process.exitCode = 2;
}
