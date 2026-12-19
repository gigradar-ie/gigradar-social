'use strict';
const test = require('node:test');
const assert = require('node:assert');
const s = require('../lib/select');

const g = (n, v, iso, time, extra = {}) => ({ n, v, iso, time, genres: ['rock'], status: 'onsale', ...extra });

test('Dublin date and hour across the clock changes', () => {
  assert.deepStrictEqual(s.dublinNow(new Date('2026-12-14T17:15:00Z')), { date: '2026-12-14', hour: 17, minute: 15, weekday: 'Mon' });
  assert.deepStrictEqual(s.dublinNow(new Date('2026-07-06T16:15:00Z')), { date: '2026-07-06', hour: 17, minute: 15, weekday: 'Mon' });
  // 23:30 UTC in summer is already the next day in Dublin
  assert.strictEqual(s.dublinNow(new Date('2026-07-06T23:30:00Z')).date, '2026-07-07');
  // the morning of the March change (clocks go forward 01:00 UTC on 29 Mar 2026)
  assert.strictEqual(s.dublinNow(new Date('2026-03-29T08:15:00Z')).hour, 9);
  assert.strictEqual(s.dublinNow(new Date('2026-03-28T08:15:00Z')).hour, 8);
  assert.strictEqual(s.dublinNow(new Date('2026-10-25T08:15:00Z')).hour, 8);
});

test('the carousel week is the next Monday to Sunday, from any day (a Monday picks the one after)', () => {
  assert.strictEqual(s.nextMonday('2026-12-19'), '2026-12-21');   // Saturday
  assert.strictEqual(s.nextMonday('2026-12-20'), '2026-12-21');   // Sunday
  assert.strictEqual(s.nextMonday('2026-12-14'), '2026-12-21');   // Monday
  assert.strictEqual(s.nextMonday('2026-12-31'), '2027-01-04');   // across the year
  assert.deepStrictEqual(s.weekDates('2026-12-14'), ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
  assert.throws(() => s.weekDates('2026-12-19'), /not a Monday/);
  assert.strictEqual(s.addDays('2026-12-31', 1), '2027-01-01');
});

test('ISO week numbers', () => {
  assert.strictEqual(s.isoWeek('2026-12-21'), 52);
  assert.strictEqual(s.isoWeek('2026-12-28'), 53);   // 2026 starts on a Thursday: 53 weeks
  assert.strictEqual(s.isoWeek('2027-01-04'), 1);
  assert.strictEqual(s.isoWeek('2027-01-03'), 53);   // a Sunday still in 2026's last week
  assert.strictEqual(s.isoWeek('2025-12-29'), 1);    // a Monday already in 2026's week 1
});

test('filters: genres theatre/comedy/panto and statuses cancelled/postponed/offsale are skipped, rescheduled and no status kept', () => {
  assert.strictEqual(s.showable(g('A', 'V', 'x', '20:00')), true);
  for (const genre of ['theatre', 'Comedy', 'panto']) assert.strictEqual(s.showable(g('A', 'V', 'x', '', { genres: ['rock', genre] })), false, genre);
  for (const status of ['cancelled', 'postponed', 'offsale', 'Cancelled', 'Postponed']) assert.strictEqual(s.showable(g('A', 'V', 'x', '', { status })), false, status);
  for (const status of ['onsale', 'rescheduled', 'Rescheduled', undefined]) assert.strictEqual(s.showable(g('A', 'V', 'x', '', { status })), true, String(status));
  assert.strictEqual(s.showable(g('A', 'V', 'x', '', { genres: undefined })), true);
  assert.strictEqual(s.showable(g('', 'V', 'x', '')), false);
});

test('venue names drop ", Dublin"', () => {
  assert.strictEqual(s.venueName("Arthur's, Dublin"), "Arthur's");
  assert.strictEqual(s.venueName('Vicar Street, Dublin 8'), 'Vicar Street');
  assert.strictEqual(s.venueName('3Olympia Theatre'), '3Olympia Theatre');
});

test('times: unpadded and after-midnight sort right, no time last', () => {
  const list = s.gigsOn([g('Late', 'A', 'd', '00:30'), g('Early', 'B', 'd', '8:00'), g('None', 'C', 'd', ''), g('Mid', 'D', 'd', '20:00')], 'd');
  assert.deepStrictEqual(list.map((x) => x.n), ['Early', 'Mid', 'Late', 'None']);
});

test('one row per act and venue, keeping the timed one', () => {
  const list = s.gigsOn([g('A', 'V', 'd', ''), g('a', 'V, Dublin', 'd', '20:00'), g('A', 'W', 'd', '21:00')], 'd');
  assert.strictEqual(list.length, 2);
  assert.strictEqual(list.find((x) => x.v.startsWith('V')).time, '20:00');
});

test('fair venue mix: no venue twice while other venues wait', () => {
  const rows = [];
  for (let i = 0; i < 6; i++) rows.push(g(`Big${i}`, 'Big Venue', 'd', `19:0${i}`));
  for (const v of ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I']) rows.push(g(`Act ${v}`, v, 'd', '21:00'));
  const pick = s.pickFair(s.gigsOn(rows, 'd'), 8, 'd');
  assert.strictEqual(pick.length, 8);
  assert.strictEqual(new Set(pick.map((x) => x.v)).size, 8);
  // with only two venues, places are still filled
  const two = s.pickFair(s.gigsOn(rows.slice(0, 7), 'd'), 5, 'd');
  assert.strictEqual(two.length, 5);
});

test('fair venue mix: the order changes with the date, the same date gives the same pick', () => {
  const rows = [];
  for (let i = 0; i < 12; i++) rows.push(g(`Act${i}`, `Venue${i}`, 'd', '20:00'));
  const list = s.gigsOn(rows, 'd');
  const a = s.pickFair(list, 8, '2026-12-14').map((x) => x.n).join();
  assert.strictEqual(s.pickFair(list, 8, '2026-12-14').map((x) => x.n).join(), a);
  const days = new Set(['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'].map((d) => s.pickFair(list, 8, d).map((x) => x.n).join()));
  assert.ok(days.size > 1);
});

test('Story: fewer than 3 gigs gives none, otherwise up to 6 main rows', () => {
  assert.strictEqual(s.storyPick([g('A', 'V', 'd', ''), g('B', 'W', 'd', '')], 'd'), null);
  const many = Array.from({ length: 12 }, (_, i) => g(`A${i}`, `V${i}`, 'd', '20:00'));
  const st = s.storyPick(many, 'd');
  assert.strictEqual(st.gigs.length, 6);
  assert.strictEqual(st.all.length, 12);
  assert.strictEqual(st.total, 12);
  // skipped rows do not count towards the 3
  assert.strictEqual(s.storyPick([g('A', 'V', 'd', ''), g('B', 'W', 'd', ''), g('C', 'X', 'd', '', { status: 'cancelled' })], 'd'), null);
});

test('carousel: next Monday to Sunday, empty nights left out, totals over the week', () => {
  const rows = [g('A', 'V', '2026-12-14', '20:00'), g('B', 'W', '2026-12-16', '20:00'), g('C', 'V', '2026-12-16', '21:00'), g('Sat', 'V', '2026-12-12', '20:00'), g('Next', 'V', '2026-12-21', '20:00')];
  const wk = s.weekPick(rows, '2026-12-12');   // run on Saturday 12 Dec: covers 14-20 Dec
  assert.deepStrictEqual(wk.nights.map((n) => n.date), ['2026-12-14', '2026-12-16']);
  assert.strictEqual(wk.total, 3);
  assert.strictEqual(wk.venues, 2);
  assert.strictEqual(wk.from, '2026-12-14');
  assert.strictEqual(wk.to, '2026-12-20');
  assert.deepStrictEqual(s.weekPick(rows, '2026-12-14').nights.map((n) => n.date), ['2026-12-21']);   // a Monday run: the week after
});

test('carousel: at most 10 slides; the tip slide takes the place of the last night', () => {
  const rows = ['14', '15', '16', '17', '18', '19', '20'].map((d) => g('A' + d, 'V', `2026-12-${d}`, '20:00'));
  assert.strictEqual(s.weekPick(rows, '2026-12-12').nights.length, 7);                        // 1 + 7 = 8
  assert.strictEqual(s.weekPick(rows, '2026-12-12', { extraSlides: 1 }).nights.length, 7);    // 1 + 7 + 1 = 9
  const tight = s.weekPick(rows, '2026-12-12', { maxSlides: 5, extraSlides: 1 });
  assert.deepStrictEqual(tight.nights.map((n) => n.date), ['2026-12-14', '2026-12-15', '2026-12-16']);   // 1 + 3 + tip
  assert.strictEqual(tight.total, 7);   // the cover still counts the whole week
});

test('gigs.json must be recent', () => {
  assert.doesNotThrow(() => s.checkFresh({ fetched: '2026-12-12', gigs: [] }, '2026-12-14'));
  assert.throws(() => s.checkFresh({ fetched: '2026-12-11', gigs: [] }, '2026-12-14'), /more than 2 days/);
  assert.throws(() => s.checkFresh({ gigs: [] }, '2026-12-14'), /no fetched date/);
  assert.throws(() => s.checkFresh({ fetched: '2026-12-14' }, '2026-12-14'), /no gig list/);
});

test('freshToday: gigs.json counts only if made today (Dublin date)', () => {
  assert.strictEqual(s.freshToday({ fetched: '2026-12-14', gigs: [] }, '2026-12-14'), true);
  assert.strictEqual(s.freshToday({ fetched: '2026-12-13', gigs: [] }, '2026-12-14'), false);   // yesterday's run
  assert.strictEqual(s.freshToday({ fetched: '2026-12-15', gigs: [] }, '2026-12-14'), false);
  assert.strictEqual(s.freshToday({ gigs: [] }, '2026-12-14'), false);
  assert.strictEqual(s.freshToday(null, '2026-12-14'), false);
});

test('venue sizes: the repo file loads, names match the shown venue (case and accents ignored), unknown is small', () => {
  const sizes = s.loadSizes();
  assert.strictEqual(s.sizeOf(sizes, { v: '3Arena, Dublin' }), 'large');
  assert.strictEqual(s.sizeOf(sizes, { v: 'whelan\'s' }), 'medium');
  assert.strictEqual(s.sizeOf(sizes, { v: 'Bord Gais Energy Theatre' }), 'large');
  assert.strictEqual(s.sizeOf(sizes, { v: 'Gaiety Theatre, Dublin' }), 'large');
  assert.strictEqual(s.sizeOf(sizes, { v: 'The Helix, Dublin' }), 'large');
  assert.strictEqual(s.sizeOf(sizes, { v: 'The Academy, Dublin' }), 'medium');
  assert.strictEqual(s.sizeOf(sizes, { v: 'Some Pub, Dublin' }), 'small');
  assert.strictEqual(s.loadSizes(require('path').join(__dirname, 'no-such-file.json')).size, 0);   // missing file: all small
});
