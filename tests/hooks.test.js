'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const H = require('../lib/hooks');
const { addDays, weekdayIndex } = require('../lib/select');

const real = () => { const w = []; const list = H.loadHooks(H.FILE, (m) => w.push(m)); return { list, w }; };
const gig = (i, extra = {}) => ({ n: `Act ${i}`, v: `Venue ${i}, Dublin`, time: '20:00', iso: '2026-12-14', genres: ['rock'], price: 20, ...extra });
const plain = Array.from({ length: 8 }, (_, i) => gig(i));
const days = (from, n) => Array.from({ length: n }, (_, i) => addDays(from, i));

test('social/hooks.json loads every hook, with no warnings', () => {
  const { list, w } = real();
  assert.deepStrictEqual(w, []);
  assert.deepStrictEqual(list.map((h) => h.text), ['Tonight in Dublin', 'Out tonight, Dublin?', 'Free gigs tonight', 'Trad tonight in Dublin', 'Late one tonight?', "{day}'s sorted"]);
});

test('data hooks only when every act list the Story might show qualifies', () => {
  const { list } = real();
  const texts = (shown) => new Set(days('2026-12-14', 60).map((date) => H.pickHook({ hooks: list, date, shown }).text));
  // no free or trad gigs: never
  let seen = texts([plain]);
  assert.ok(!seen.has('Free gigs tonight') && !seen.has('Trad tonight in Dublin'));
  // one of each: still never (needs 2)
  const one = plain.map((g, i) => (i === 0 ? { ...g, price: 0 } : i === 1 ? { ...g, genres: ['trad'] } : g));
  seen = texts([one]);
  assert.ok(!seen.has('Free gigs tonight') && !seen.has('Trad tonight in Dublin'));
  // two of each in the 8 but only one in the 6-act pick: never (the headline could sit over a list without them)
  const two = plain.map((g, i) => (i < 2 ? { ...g, price: 0 } : i < 4 ? { ...g, genres: ['Trad'] } : g));
  const six = [two[0], two[2], ...plain.slice(4, 8)];
  seen = texts([two, six]);
  assert.ok(!seen.has('Free gigs tonight') && !seen.has('Trad tonight in Dublin'));
  // two of each in every list: they come up
  seen = texts([two, two.slice(0, 7), two.slice(0, 6)]);
  assert.ok(seen.has('Free gigs tonight') && seen.has('Trad tonight in Dublin'));
  // price unknown (null) is not free
  seen = texts([plain.map((g) => ({ ...g, price: null }))]);
  assert.ok(!seen.has('Free gigs tonight'));
});

test('"Late one tonight?" only on Fridays and Saturdays; "{day}\'s sorted" names the day', () => {
  const { list } = real();
  for (const date of days('2026-12-14', 120)) {
    const h = H.pickHook({ hooks: list, date, shown: [plain] });
    const wd = weekdayIndex(date);
    if (h.text === 'Late one tonight?') assert.ok(wd === 4 || wd === 5, `${date} is not Fri/Sat`);
    if (h.id === "{day}'s sorted") assert.strictEqual(h.text, `${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][wd]}'s sorted`);
  }
});

test('never the same hook two days in a row, on any data', () => {
  const { list } = real();
  const rich = plain.map((g, i) => (i < 3 ? { ...g, price: 0 } : i < 6 ? { ...g, genres: ['trad'] } : g));
  for (const shown of [[plain], [rich]]) {
    let prev = null;
    const used = new Set();
    for (const date of days('2026-01-01', 400)) {
      const h = H.pickHook({ hooks: list, date, shown, previous: prev });
      assert.notStrictEqual(h.id, prev, `${date} repeats ${prev}`);
      used.add(h.id);
      prev = h.id;
    }
    assert.ok(used.size >= 4, `only ${[...used].join(', ')}`);   // it does rotate
  }
  // even with only two hooks to choose from
  const two = [{ text: 'Tonight in Dublin' }, { text: 'Out tonight, Dublin?' }];
  let prev = null;
  for (const date of days('2026-12-01', 30)) { const h = H.pickHook({ hooks: two, date, shown: [plain], previous: prev }); assert.notStrictEqual(h.id, prev); prev = h.id; }
});

test('the same date and data give the same hook (a re-run or backup picks the same)', () => {
  const { list } = real();
  for (const date of days('2026-12-14', 30)) {
    const a = H.pickHook({ hooks: list, date, shown: [plain], previous: 'Out tonight, Dublin?' });
    const b = H.pickHook({ hooks: real().list, date, shown: [plain.slice()], previous: 'Out tonight, Dublin?' });
    assert.deepStrictEqual(a, b);
  }
});

test('yesterday\'s hook comes from posted.json: the live record, else a scheduled dry run\'s', () => {
  assert.strictEqual(H.previousHook({ 'story:2026-12-13': { id: '1', hook: 'Out tonight, Dublin?' } }, '2026-12-14'), 'Out tonight, Dublin?');
  assert.strictEqual(H.previousHook({ 'dry-story:2026-12-13': { hook: "{day}'s sorted" } }, '2026-12-14'), "{day}'s sorted");
  assert.strictEqual(H.previousHook({ 'story:2026-12-13': { id: '1' } }, '2026-12-14'), null);   // before hooks were recorded
  assert.strictEqual(H.previousHook({ 'story:2026-12-12': { hook: 'x' } }, '2026-12-14'), null);
  assert.strictEqual(H.previousHook({}, '2026-01-01'), null);
});

test('missing or broken hooks.json: "Tonight in Dublin" and a warning', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hooks-'));
  const load = (content) => {
    const f = path.join(dir, `${Math.random()}.json`);
    if (content !== undefined) fs.writeFileSync(f, content);
    const w = [];
    const list = H.loadHooks(f, (m) => w.push(m));
    return { list, w, pick: H.pickHook({ hooks: list, date: '2026-12-14', shown: [plain] }) };
  };
  for (const bad of [undefined, '{not json', '[]', '{"hooks": "nope"}', '{"hooks": []}']) {
    const r = load(bad);
    assert.deepStrictEqual(r.list, []);
    assert.ok(r.w.length >= 1 && r.w.some((m) => m.includes('Tonight in Dublin')), `${bad}: ${r.w}`);
    assert.deepStrictEqual(r.pick, { id: 'Tonight in Dublin', text: 'Tonight in Dublin' });
  }
  // bad entries are left out with a warning, good ones kept
  const r = load(JSON.stringify({ hooks: [
    { text: 'Out tonight, Dublin?' },
    { text: 'A headline that is far too long for the Story' },
    { text: '' }, { nope: 1 },
    { text: 'Free gigs tonight', needs: { cheap: 2 } },
    { text: 'Free gigs tonight', needs: { free: 0 } },
    { text: 'Late one tonight?', days: ['Friday'] },
    { text: '{venue} tonight' },
  ] }));
  assert.deepStrictEqual(r.list.map((h) => h.text), ['Out tonight, Dublin?']);
  assert.strictEqual(r.w.length, 7);
  // nothing left after yesterday's: the default
  assert.deepStrictEqual(H.pickHook({ hooks: r.list, date: '2026-12-14', shown: [plain], previous: 'Out tonight, Dublin?' }), { id: 'Tonight in Dublin', text: 'Tonight in Dublin' });
});

let browserOk = false;
try { browserOk = fs.existsSync(require('playwright').chromium.executablePath()); } catch { browserOk = false; }

test('every hook fits on one line at the same size; a headline too wide falls back to "Tonight in Dublin"', { skip: !browserOk && 'no Playwright browser' }, async () => {
  const render = require('../lib/render');
  const { storyVariants } = require('../lib/run');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-'));
  const gigs = Array.from({ length: 8 }, (_, i) => gig(i));
  const p = { date: '2026-12-16', total: 20, gigs, all: gigs };   // a Wednesday: the longest day name
  const texts = real().list.map((h) => h.text.replace('{day}', 'Wednesday'));
  const items = texts.map((t, i) => ({ size: 'story', file: path.join(dir, `${i}.jpg`), variants: storyVariants(p, t) }));
  items.push({ size: 'story', file: path.join(dir, 'wide.jpg'), variants: storyVariants(p, 'WWWWWWWWWWWWWWWWWWWWWW') });
  const shots = await render.shoot(items);
  texts.forEach((t, i) => assert.strictEqual(shots[i].title, t));
  assert.strictEqual(shots.at(-1).title, 'Tonight in Dublin');
  for (const s of shots) assert.ok(s.extent.right <= render.SAFE.story.right && s.extent.bottom <= render.SAFE.story.bottom);
});
