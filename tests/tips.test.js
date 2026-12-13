'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const tips = require('../lib/tips');

const tmp = (body) => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 't-')), 'tips.json');
  if (body !== undefined) fs.writeFileSync(f, body);
  return f;
};

test('the tip rotates by the ISO week of the covered Monday, looping', () => {
  const list = ['zero', 'one', 'two'];
  assert.strictEqual(tips.pickTip(list, '2026-12-21'), 'one');    // week 52: 52 % 3 = 1
  assert.strictEqual(tips.pickTip(list, '2026-12-28'), 'two');    // week 53
  assert.strictEqual(tips.pickTip(list, '2027-01-04'), 'one');    // week 1
  assert.strictEqual(tips.pickTip(list, '2027-01-11'), 'two');    // week 2
  assert.strictEqual(tips.pickTip(list, '2027-01-18'), 'zero');   // week 3
});

test('the repo tips.json loads, and every tip is short', () => {
  const list = tips.loadTips();
  assert.ok(list.length >= 1);
  for (const t of list) assert.ok(t.length <= 80, `too long for one slide line: ${t}`);
});

test('missing, empty or broken tips.json: no tip slide, no failure', () => {
  const warned = [];
  const warn = (m) => warned.push(m);
  assert.deepStrictEqual(tips.loadTips(tmp(), warn), []);                                   // missing
  assert.deepStrictEqual(tips.loadTips(tmp('{"tips": []}'), warn), []);                    // empty list
  assert.deepStrictEqual(tips.loadTips(tmp('{"_readme": "x"}'), warn), []);                // no list
  assert.deepStrictEqual(tips.loadTips(tmp('{"tips": ["", "  ", 3]}'), warn), []);         // nothing usable
  assert.deepStrictEqual(tips.loadTips(tmp('{"tips": ['), warn), []);                      // not JSON
  assert.deepStrictEqual(tips.loadTips(tmp('["a bare list"]'), warn), []);                 // wrong shape
  assert.strictEqual(warned.length, 3);   // no list, not JSON, wrong shape
  assert.deepStrictEqual(tips.loadTips(tmp('{"tips": ["🎸🎸", " - "]}'), warn), []);       // nothing left to show
  assert.deepStrictEqual(tips.loadTips(tmp(JSON.stringify({ tips: ['x'.repeat(121), 'ok'] })), warn), ['ok']);   // too long
  assert.strictEqual(warned.length, 4);
  assert.strictEqual(tips.pickTip([], '2026-12-21'), null);
  assert.deepStrictEqual(tips.loadTips(tmp('{"tips": [" A tip "]}'), warn), ['A tip']);
});
