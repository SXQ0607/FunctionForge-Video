/**
 * @file The layout checker: composition, whitespace and Chinese text rules.
 *
 * A film can look right and still ship broken: the subject sits under the
 * platform's buttons, the frame is crowded, or a caption runs past what a
 * comfortable Chinese line holds. Those are measurable, so they are checked.
 *
 * Usage: node tools/audit_layout.mjs <manifest.json>
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  LAYOUT_RULES, TYPOGRAPHY_RULES, safeArea, typeRoles,
} from '../skills/code-frame-video/scripts/tokens.js';
import { evaluateComposition } from '../engine/modules/composition.js';

/**
 * Frame size of a format.
 * @param {string} format Format key, h or v.
 * @returns {{width: number, height: number}} Frame size.
 */
export function frameSize(format) {
  return format === 'h' ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 };
}

/**
 * Check a film's composition and typography.
 * @param {object} manifest Film manifest.
 * @returns {string[]} Problems, empty when the film passes.
 */
export function auditLayout(manifest) {
  const problems = [];
  const format = manifest.format || 'v';
  const size = frameSize(format);
  const safe = safeArea(format);
  const safeBox = {
    x: size.width * safe.left,
    y: size.height * safe.top,
    w: size.width * (1 - safe.left - safe.right),
    h: size.height * (1 - safe.top - safe.bottom),
  };

  const composition = manifest.composition;
  if (!composition) {
    problems.push('no composition declared: say where the subject is');
  } else {
    const focus = composition.focus;
    if (!focus) {
      problems.push('composition has no focus rect');
    } else {
      if (focus.x < safeBox.x || focus.y < safeBox.y
        || focus.x + focus.w > safeBox.x + safeBox.w
        || focus.y + focus.h > safeBox.y + safeBox.h) {
        problems.push('the subject leaves the safe area ('
          + Math.round(safeBox.x) + ',' + Math.round(safeBox.y) + ' '
          + Math.round(safeBox.w) + 'x' + Math.round(safeBox.h) + ')');
      }
      const ratio = (focus.w * focus.h) / (size.width * size.height);
      if (!(focus.w > 0 && focus.h > 0)) {
        problems.push('the subject focus rect must have positive width and height');
      } else if (ratio > LAYOUT_RULES.maxDominantRatio) {
        problems.push('the subject covers ' + Math.round(ratio * 100) + '% of the frame, over the '
          + Math.round(LAYOUT_RULES.maxDominantRatio * 100) + '% limit');
      } else if (ratio < 0.01) {
        problems.push('the subject covers less than 1% of the frame; declare the real subject bbox');
      }
    }
    if (composition.whitespace !== undefined) {
      if (typeof composition.whitespace !== 'number' || composition.whitespace < 0 || composition.whitespace > 1) {
        problems.push('whitespace must be a number between 0 and 1');
      } else if (composition.whitespace < LAYOUT_RULES.minWhitespaceRatio) {
        problems.push('whitespace ' + Math.round(composition.whitespace * 100) + '% is under the '
          + Math.round(LAYOUT_RULES.minWhitespaceRatio * 100) + '% floor');
      }
    }
    if (composition.focus) {
      // 进阶构图：重心落在上中部、主体贴三分点、视线通道够长、上方留白在带内。
      // 主体占比与留白下限上面查过，这里跳过，免得同一件事报两遍。
      const advanced = evaluateComposition(manifest, { skip: ['subjectShare', 'whitespace'] });
      for (const problem of advanced) {
        problems.push(problem);
      }
    }
  }

  const cues = (manifest.timeline && manifest.timeline.cues) || [];
  for (const cue of cues) {
    const chars = String(cue.text || '').replace(/\//g, '').length;
    if (chars > TYPOGRAPHY_RULES.cjkMaxCharsPerLine) {
      problems.push('cue "' + cue.text + '" is ' + chars + ' characters, over the '
        + TYPOGRAPHY_RULES.cjkMaxCharsPerLine + ' character line limit');
    }
  }

  const roles = typeRoles(manifest.palette || 'night', format);
  if (roles.body) {
    if (roles.body.size < TYPOGRAPHY_RULES.minBodyPx) {
      problems.push('body type is ' + roles.body.size + 'px, under the '
        + TYPOGRAPHY_RULES.minBodyPx + 'px floor');
    }
    if (roles.body.line < TYPOGRAPHY_RULES.cjkLineHeightMin) {
      problems.push('body line height is ' + roles.body.line + ', under the '
        + TYPOGRAPHY_RULES.cjkLineHeightMin + ' Chinese minimum');
    }
  }

  return problems;
}

/**
 * Entry point.
 * @returns {void}
 */
function main() {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: node tools/audit_layout.mjs <manifest.json>');
    process.exitCode = 1;
    return;
  }
  const manifest = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
  const problems = auditLayout(manifest);
  for (const problem of problems) console.log('FAIL  ' + problem);
  console.log(problems.length === 0 ? '构图与排版：通过' : problems.length + ' 处问题');
  if (problems.length > 0) process.exitCode = 1;
}

if (process.argv[1] && process.argv[1].endsWith('audit_layout.mjs')) {
  main();
}
