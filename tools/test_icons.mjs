/**
 * @file Tests for the programmatic vector icon set.
 *
 * The icons are Canvas2D only, so they can be checked without a browser: a
 * recording stub stands in for the context and remembers what each icon
 * asked the canvas to do. The registry is checked for shape, for names and
 * for the promise that a mark is always the same mark.
 *
 * Usage: node tools/test_icons.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ICONS, drawIcon, iconNames, listIcons } from '../engine/modules/icons.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SIZE = 48;
const COLOR = '#FFB35C';

const REQUIRED = [
  'arrow', 'clock', 'odometer', 'pin', 'wave', 'square', 'circle',
  'triangle', 'check', 'cross', 'lock', 'eye', 'frame', 'rule',
];

const PATH_METHODS = [
  'moveTo', 'lineTo', 'arc', 'arcTo', 'rect',
  'quadraticCurveTo', 'bezierCurveTo', 'ellipse',
];

/**
 * A recording stand-in for a 2D canvas context.
 * @returns {{ctx: object, calls: string[], widths: number[]}} The stub and its log.
 */
function createStub() {
  const calls = [];
  const widths = [];
  const values = Object.create(null);
  const ctx = new Proxy({}, {
    get(_target, prop) {
      if (prop === 'measureText') return (text) => ({ width: String(text).length * 6 });
      if (prop in values) return values[prop];
      return () => { calls.push(String(prop)); };
    },
    set(_target, prop, value) {
      values[prop] = value;
      if (prop === 'lineWidth') widths.push(value);
      return true;
    },
  });
  return { ctx, calls, widths };
}

/**
 * Run one icon against a fresh stub.
 * @param {string} name Icon name.
 * @returns {{calls: string[], widths: number[]}} What the icon asked the canvas to do.
 */
function runIcon(name) {
  const stub = createStub();
  drawIcon(stub.ctx, name, 240, 320, SIZE, COLOR);
  return { calls: stub.calls, widths: stub.widths };
}

const source = fs.readFileSync(path.join(here, '..', 'engine', 'modules', 'icons.js'), 'utf8');

assert.ok(!source.includes("from 'three'"), 'the icon module must not import three');
assert.ok(!source.includes('from "three"'), 'the icon module must not import three');
assert.ok(!source.includes('document.'), 'the icon module must not touch the DOM');

assert.ok(Object.keys(ICONS).length >= 13, 'the registry must hold at least 13 icons');
for (const name of REQUIRED) {
  assert.ok(ICONS[name], 'the registry is missing the icon: ' + name);
}
for (const [name, icon] of Object.entries(ICONS)) {
  assert.equal(typeof icon.draw, 'function', name + ' must have a draw function');
  assert.equal(typeof icon.label, 'string', name + ' must have a label');
  assert.ok(icon.label.length > 0, name + ' must have a non-empty label');
}

assert.deepEqual(iconNames(), Object.keys(ICONS), 'iconNames must follow the registry');

const listed = listIcons();
assert.equal(listed.length, iconNames().length, 'listIcons must list every icon');
for (const entry of listed) {
  assert.equal(typeof entry.name, 'string', 'every listed icon needs a name');
  assert.equal(typeof entry.label, 'string', entry.name + ' must be listed with a label');
  assert.ok(entry.label.length > 0, entry.name + ' must be listed with a label');
}

assert.throws(
  () => drawIcon(createStub().ctx, 'not-an-icon', 0, 0, SIZE, COLOR),
  /unknown icon/,
  'drawIcon must throw on an unknown name'
);
assert.throws(
  () => drawIcon(createStub().ctx, undefined, 0, 0, SIZE, COLOR),
  /unknown icon/,
  'drawIcon must throw when no name is given'
);
assert.throws(
  () => drawIcon(createStub().ctx, 'not-an-icon', 0, 0, SIZE, COLOR),
  /not-an-icon/,
  'the error must name the icon that was asked for'
);

for (const name of iconNames()) {
  const { calls, widths } = runIcon(name);
  assert.ok(calls.length > 0, name + ' must call the canvas');
  assert.ok(calls.includes('beginPath'), name + ' must start a path');
  assert.ok(calls.includes('stroke'), name + ' must stroke its lines');
  const used = PATH_METHODS.filter((method) => calls.includes(method));
  assert.ok(used.length > 0, name + ' must draw with a path method, got: ' + calls.join(','));
  assert.ok(widths.length > 0, name + ' must set a line weight');
  for (const width of widths) {
    assert.ok(
      width >= SIZE * 0.08 && width <= SIZE * 0.12,
      name + ' must keep the line weight between 0.08 and 0.12 of its size, got ' + width
    );
  }
  const again = runIcon(name);
  assert.deepEqual(again.calls, calls, name + ' must draw the same mark every time');
}

const returned = drawIcon(createStub().ctx, 'pin', 0, 0, SIZE, COLOR);
assert.equal(returned.label, ICONS.pin.label, 'drawIcon must return the icon it drew');

console.log('icons: ' + iconNames().length + ' registered, all drawn, all deterministic');
console.log(listIcons().map((entry) => entry.name + '/' + entry.label).join(', '));
