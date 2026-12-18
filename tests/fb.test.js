'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fb = require('../lib/fb');
const handles = require('../lib/handles');
const { facebook } = require('../lib/run');

const TOKEN = 'FB-SECRET-xyz789';
const quiet = () => {};
const noSleep = async () => {};

function fakeFetch(replies) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url, body: opts.body ? String(opts.body) : '' });
    const r = replies.shift();
    if (r instanceof Error) throw r;
    const [status, body] = r;
    return { ok: status < 400, status, text: async () => JSON.stringify(body) };
  };
  fn.calls = calls;
  return fn;
}

const week = { from: '2026-12-21', to: '2026-12-27', total: 78, venues: 19, nights: [{ gigs: [{ n: 'Act', v: 'Whelans, Dublin' }] }] };

test('Facebook is live only on a live Instagram run with FB_POSTING_ENABLED exactly "true"', () => {
  assert.strictEqual(fb.isFbLive({ igLive: true, enabled: 'true' }), true);
  assert.strictEqual(fb.isFbLive({ igLive: true, enabled: 'TRUE' }), false);
  assert.strictEqual(fb.isFbLive({ igLive: true, enabled: undefined }), false);
  assert.strictEqual(fb.isFbLive({ igLive: false, enabled: 'true' }), false);
});

test('Story: photo uploaded unpublished, then one photo_stories call', async () => {
  const f = fakeFetch([[200, { id: 'P1' }], [200, { success: true, post_id: 'S1' }]]);
  const api = fb.client({ token: TOKEN, pageId: 'PG', fetch: f, sleep: noSleep, log: quiet });
  assert.strictEqual(await api.postStory('https://x/s.jpg'), 'S1');
  assert.match(f.calls[0].url, /graph\.facebook\.com\/v27\.0\/PG\/photos$/);
  assert.match(f.calls[0].body, /published=false/);
  assert.match(f.calls[0].body, /url=https%3A%2F%2Fx%2Fs\.jpg/);
  assert.match(f.calls[1].url, /PG\/photo_stories$/);
  assert.match(f.calls[1].body, /photo_id=P1/);
});

test('album: each photo unpublished, then one feed post with all of them and the caption', async () => {
  const f = fakeFetch([[200, { id: 'A' }], [200, { id: 'B' }], [200, { id: 'PG_99' }]]);
  const api = fb.client({ token: TOKEN, pageId: 'PG', fetch: f, sleep: noSleep, log: quiet });
  assert.strictEqual(await api.postAlbum(['https://x/1.jpg', 'https://x/2.jpg'], 'Hello'), 'PG_99');
  const feed = new URLSearchParams(f.calls[2].body);
  assert.match(f.calls[2].url, /PG\/feed$/);
  assert.strictEqual(feed.get('message'), 'Hello');
  assert.strictEqual(feed.get('attached_media[0]'), '{"media_fbid":"A"}');
  assert.strictEqual(feed.get('attached_media[1]'), '{"media_fbid":"B"}');
});

test('the final Facebook post is not retried (no double post), and the token never shows in the error', async () => {
  const f = fakeFetch([[200, { id: 'P1' }], [502, {}]]);
  const api = fb.client({ token: TOKEN, pageId: 'PG', fetch: f, sleep: noSleep, log: quiet });
  await assert.rejects(api.postStory('https://x/s.jpg'), (e) => !e.message.includes(TOKEN));
  assert.strictEqual(f.calls.filter((c) => /photo_stories/.test(c.url)).length, 1);
});

test('no Page id or token: the client refuses to start', () => {
  assert.throws(() => fb.client({ token: TOKEN }), /FB_PAGE_ID/);
  assert.throws(() => fb.client({ pageId: 'PG' }), /FB_PAGE_ID/);
});

test('Facebook caption: no @handles, same first line, link and hashtags', () => {
  const c = handles.facebookCaption(week);
  assert.match(c, /^78 gigs in Dublin, Mon 21 – Sun 27 Dec, across 19 venues\. A few picks for each night\.\n\nFull listings/);
  assert.match(c, /gigradar\.ie/);
  assert.doesNotMatch(c, /(^|\s)@\w/);
});

test('run: switch off -> no Facebook call', async () => {
  let made = false;
  const id = await facebook({ kind: 'story', slides: [{ url: 'u' }], key: 'story:2026-12-15', today: '2026-12-15',
    env: {}, makeClient: () => { made = true; }, posted: {}, record: () => {}, push: () => {} });
  assert.strictEqual(id, null);
  assert.strictEqual(made, false);
});

test('run: already posted to Facebook -> no second post', async () => {
  let made = false;
  await facebook({ kind: 'story', slides: [{ url: 'u' }], key: 'story:2026-12-15', today: '2026-12-15',
    env: { FB_POSTING_ENABLED: 'true' }, makeClient: () => { made = true; }, posted: { 'fb-story:2026-12-15': { id: 'x' } }, record: () => {}, push: () => {} });
  assert.strictEqual(made, false);
});

test('run: posts and records fb-<key>; a Facebook error is a warning, not a failed run', async () => {
  const rec = {};
  const ok = await facebook({ kind: 'carousel', slides: [{ url: 'a' }, { url: 'b' }], picked: week, key: 'carousel:2026-12-21', today: '2026-12-19',
    env: { FB_POSTING_ENABLED: 'true', FB_PAGE_ID: 'PG', IG_PAGE_TOKEN: TOKEN },
    makeClient: () => ({ postAlbum: async (urls, msg) => { assert.deepStrictEqual(urls, ['a', 'b']); assert.doesNotMatch(msg, /@/); return 'PG_1'; } }),
    posted: {}, record: (k, v) => { rec[k] = v; }, push: () => {} });
  assert.strictEqual(ok, 'PG_1');
  assert.strictEqual(rec['fb-carousel:2026-12-21'].id, 'PG_1');

  const bad = await facebook({ kind: 'story', slides: [{ url: 'u' }], key: 'story:2026-12-15', today: '2026-12-15',
    env: { FB_POSTING_ENABLED: 'true' }, makeClient: () => { throw new Error('no page id'); }, posted: {}, record: () => { throw new Error('should not record'); }, push: () => {} });
  assert.strictEqual(bad, null);
});

test('run: the Page token falls back to IG_PAGE_TOKEN when FB_PAGE_TOKEN is not set', async () => {
  let got;
  await facebook({ kind: 'story', slides: [{ url: 'u' }], key: 'story:2026-12-15', today: '2026-12-15',
    env: { FB_POSTING_ENABLED: 'true', FB_PAGE_ID: 'PG', IG_PAGE_TOKEN: 'IGT' },
    makeClient: (o) => { got = o; return { postStory: async () => 'S' }; }, posted: {}, record: () => {}, push: () => {} });
  assert.strictEqual(got.token, 'IGT');
  assert.strictEqual(got.pageId, 'PG');
});
