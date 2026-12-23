'use strict';
// The guard against posting twice when a run posted but could not save posted.json, and only then: a Story or carousel
// shared by hand must not block ours. The real Instagram client on a pretend Instagram.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ig = require('../lib/ig');
const { alreadyOut, firstImageAt } = require('../lib/gate');

const social = (...files) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'social-'));
  for (const f of files) { fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), 'x'); }
  return dir;
};
/** Would the next try stop? posts: what the account shows, as [time, media type]. asked: how often Instagram was asked. */
async function stops({ kind, today, since = today, files = [], posts = [] }) {
  let asked = 0;
  const fetch = async () => { asked++; return { ok: true, status: 200, text: async () => JSON.stringify({ data: posts.map(([timestamp, media_type]) => ({ id: '1', timestamp, media_type })) }) }; };
  const api = ig.client({ token: 'T', userId: 'U', fetch, sleep: async () => {}, log: () => {} });
  return { stop: await alreadyOut({ api, kind, today, since, social: social(...files) }), asked };
}
const iso = (d) => d && d.toISOString();
const DAY = '2026-12-23', IMG = `${DAY}/story-080712.jpg`;

test('Story: one shared by hand at 00:30 and no images today: ours posts, and Instagram is not asked', async () => {
  assert.deepStrictEqual(await stops({ kind: 'story', today: DAY, posts: [[`${DAY}T00:30:00+0000`]] }), { stop: false, asked: 0 });
  // yesterday's images and a carousel's are not today's Story
  assert.deepStrictEqual(await stops({ kind: 'story', today: DAY, files: ['2026-12-22/story-080713.jpg', `${DAY}/carousel-080000-01.jpg`], posts: [[`${DAY}T00:30:00+0000`]] }), { stop: false, asked: 0 });
});

test('Story: images saved and our Story on Instagram, but posted.json not saved: the next try stops', async () => {
  assert.strictEqual((await stops({ kind: 'story', today: DAY, files: [IMG], posts: [[`${DAY}T08:08:51+0000`]] })).stop, true);
  // a later try's images do not hide it: the earliest image counts
  assert.strictEqual((await stops({ kind: 'story', today: DAY, files: [IMG, `${DAY}/story-082310.jpg`], posts: [[`${DAY}T00:30:00+0000`], [`${DAY}T08:08:51+0000`]] })).stop, true);
});

test('Story: images saved but posting failed, and only an older hand-shared Story: the next try posts', async () => {
  assert.deepStrictEqual(await stops({ kind: 'story', today: DAY, files: [IMG], posts: [[`${DAY}T00:30:00+0000`]] }), { stop: false, asked: 1 });
});

// Saturday 26 December, for the week of Monday 28th: anything since Monday 21st is looked at
const SAT = '2026-12-26', SUN = '2026-12-27', MON = '2026-12-21', SLIDES = [`${SAT}/carousel-101512-01.jpg`, `${SAT}/carousel-101512-02.jpg`];
const OURS = [`${SAT}T10:18:00+0000`, 'CAROUSEL_ALBUM'], HAND = ['2026-12-23T12:00:00+0000', 'CAROUSEL_ALBUM'];

test('carousel: one posted by hand since Monday and no images: ours posts, and Instagram is not asked', async () => {
  assert.deepStrictEqual(await stops({ kind: 'carousel', today: SAT, since: MON, files: [`${SAT}/story-080712.jpg`, '2026-12-19/carousel-102222-01.jpg'], posts: [HAND] }), { stop: false, asked: 0 });
});

test('carousel: images saved and ours on Instagram, but posted.json not saved: the next try stops, on the Sunday too', async () => {
  for (const today of [SAT, SUN]) assert.strictEqual((await stops({ kind: 'carousel', today, since: MON, files: SLIDES, posts: [OURS, HAND] })).stop, true, today);
});

test('carousel: images saved but posting failed, and only an older hand-posted one: the next try posts, on the Sunday too', async () => {
  for (const today of [SAT, SUN]) assert.strictEqual((await stops({ kind: 'carousel', today, since: MON, files: SLIDES, posts: [HAND] })).stop, false, today);
  assert.strictEqual((await stops({ kind: 'carousel', today: SAT, since: MON, files: SLIDES, posts: [[`${SAT}T11:00:00+0000`, 'IMAGE']] })).stop, false, 'a single photo is not a carousel');
});

test('summer time: file names are UTC, folders are Dublin dates', async () => {
  const day = '2027-07-06';
  assert.strictEqual(iso(firstImageAt('story', day, day, social(`${day}/story-070712.jpg`))), '2027-07-06T07:07:12.000Z');   // 08:07 Dublin
  // 00:30 Dublin on the 6th is 23:30 UTC on the 5th
  assert.strictEqual(iso(firstImageAt('story', day, day, social(`${day}/story-070712.jpg`, `${day}/story-233000.jpg`))), '2027-07-05T23:30:00.000Z');
  assert.strictEqual(iso(firstImageAt('story', DAY, DAY, social(`${DAY}/story-233000.jpg`))), '2026-12-23T23:30:00.000Z', 'no shift in winter');
  const files = [`${day}/story-070712.jpg`];
  assert.strictEqual((await stops({ kind: 'story', today: day, files, posts: [['2027-07-06T07:08:40+0000']] })).stop, true, 'ours, 08:08 Dublin');
  assert.strictEqual((await stops({ kind: 'story', today: day, files, posts: [['2027-07-06T07:00:00+0000']] })).stop, false, 'by hand, 08:00 Dublin');
  assert.strictEqual((await stops({ kind: 'story', today: day, files: [`${day}/story-233000.jpg`], posts: [['2027-07-05T23:32:00+0000']] })).stop, true, 'ours, 00:32 Dublin');
});

test('no folder, or other files: no image time', () => {
  assert.strictEqual(firstImageAt('story', DAY, DAY, social()), null);
  assert.strictEqual(firstImageAt('story', DAY, DAY, social(`${DAY}/notes.txt`, `${DAY}/story-080712.png`)), null);
});
