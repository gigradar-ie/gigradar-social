'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ig = require('../lib/ig');
const handles = require('../lib/handles');
const pages = require('../lib/pages');
const render = require('../lib/render');

const TOKEN = 'SECRET-TOKEN-abc123';

/** A fake fetch that answers from a list of [status, body] in order, and records each request. */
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
const quiet = () => {};
const noSleep = async () => {};

test('posting is on only with IG_POSTING_ENABLED=true, and never for a manual dry run', () => {
  assert.strictEqual(ig.isLive({ enabled: undefined, event: 'schedule' }), false);
  assert.strictEqual(ig.isLive({ enabled: 'TRUE', event: 'schedule' }), false);
  assert.strictEqual(ig.isLive({ enabled: 'true', event: 'schedule' }), true);
  assert.strictEqual(ig.isLive({ enabled: 'true', event: 'workflow_dispatch', dryRunInput: 'true' }), false);
  assert.strictEqual(ig.isLive({ enabled: 'true', event: 'workflow_dispatch', dryRunInput: undefined }), false);
  assert.strictEqual(ig.isLive({ enabled: 'true', event: 'workflow_dispatch', dryRunInput: 'false' }), true);
  assert.strictEqual(ig.isLive({ enabled: 'false', event: 'workflow_dispatch', dryRunInput: 'false' }), false);
  assert.strictEqual(ig.isLive({ enabled: 'true', event: 'local', dryRunInput: undefined }), false);
  assert.strictEqual(ig.isLive({ enabled: 'true', event: 'schedule', dryRunInput: 'true' }), false);
});

test('Story: limit check, container, poll, publish', async () => {
  const f = fakeFetch([
    [200, { data: [{ quota_usage: 2, config: { quota_total: 50 } }] }],
    [200, { id: 'C1' }],
    [200, { status_code: 'IN_PROGRESS' }],
    [200, { status_code: 'FINISHED' }],
    [200, { id: 'M1' }],
  ]);
  const api = ig.client({ token: TOKEN, userId: 'U', fetch: f, sleep: noSleep, log: quiet });
  assert.strictEqual(await api.postStory('https://x/s.jpg'), 'M1');
  assert.match(f.calls[0].url, /content_publishing_limit\?fields=config%2Cquota_usage/);
  assert.match(f.calls[1].body, /media_type=STORIES/);
  assert.match(f.calls[1].url, /graph\.facebook\.com\/v27\.0\/U\/media$/);
  assert.match(f.calls[4].url, /media_publish$/);
});

test('carousel: children, then CAROUSEL with caption; tags only where given', async () => {
  const f = fakeFetch([
    [200, { data: [{ quota_usage: 0 }] }],
    [200, { id: 'K1' }], [200, { id: 'K2' }],
    [200, { status_code: 'FINISHED' }], [200, { status_code: 'FINISHED' }],
    [200, { id: 'P' }], [200, { status_code: 'FINISHED' }],
    [200, { id: 'M' }],
  ]);
  const api = ig.client({ token: TOKEN, userId: 'U', fetch: f, sleep: noSleep, log: quiet });
  await api.postCarousel([{ url: 'https://x/1.jpg', tags: [] }, { url: 'https://x/2.jpg', tags: [{ username: 'band', x: 0.5, y: 0.3 }] }], 'Hello');
  assert.doesNotMatch(f.calls[1].body, /user_tags/);
  assert.match(f.calls[2].body, /user_tags=/);
  assert.match(f.calls[2].body, /is_carousel_item=true/);
  assert.match(f.calls[5].body, /media_type=CAROUSEL/);
  assert.match(f.calls[5].body, /children=K1%2CK2/);
  assert.match(f.calls[5].body, /caption=Hello/);
});

test('a refused tag posts that slide without tags instead of failing', async () => {
  const f = fakeFetch([
    [200, { data: [{ quota_usage: 0 }] }],
    [400, { error: { type: 'OAuthException', code: 100, message: 'bad user tag' } }],
    [200, { id: 'K1' }],
    [200, { status_code: 'FINISHED' }],
    [200, { id: 'P' }], [200, { status_code: 'FINISHED' }], [200, { id: 'M' }],
  ]);
  const logs = [];
  const api = ig.client({ token: TOKEN, userId: 'U', fetch: f, sleep: noSleep, log: (l) => logs.push(l) });
  assert.strictEqual(await api.postCarousel([{ url: 'https://x/1.jpg', tags: [{ username: 'gone', x: 0.5, y: 0.5 }] }], 'c'), 'M');
  assert.doesNotMatch(f.calls[2].body, /user_tags/);
  assert.ok(logs.some((l) => /@gone/.test(l)));
});

test('retries 3 times on 5xx and network errors, then fails; the token is never in the error', async () => {
  const f = fakeFetch([[500, { error: { message: `boom ${TOKEN}` } }], new Error(`socket ${TOKEN}`), [503, {}]]);
  const api = ig.client({ token: TOKEN, userId: 'U', fetch: f, sleep: noSleep, log: quiet });
  await assert.rejects(api.checkLimit(1), (e) => !e.message.includes(TOKEN) && /HTTP 503|failed/.test(e.message));
  assert.strictEqual(f.calls.length, 3);
});

test('a 4xx is not retried', async () => {
  const f = fakeFetch([[400, { error: { message: 'Invalid parameter' } }]]);
  const api = ig.client({ token: TOKEN, userId: 'U', fetch: f, sleep: noSleep, log: quiet });
  await assert.rejects(api.call('POST', 'U/media', {}), /Invalid parameter/);
  assert.strictEqual(f.calls.length, 1);
});

test('publishing limit reached stops before any container', async () => {
  const f = fakeFetch([[200, { data: [{ quota_usage: 50, config: { quota_total: 50 } }] }]]);
  const api = ig.client({ token: TOKEN, userId: 'U', fetch: f, sleep: noSleep, log: quiet });
  await assert.rejects(api.postStory('https://x/s.jpg'), /limit is reached/);
  assert.strictEqual(f.calls.length, 1);
});

test('a container in ERROR fails the post', async () => {
  const f = fakeFetch([[200, { data: [{}] }], [200, { id: 'C' }], [200, { status_code: 'ERROR', status: 'bad image' }]]);
  const api = ig.client({ token: TOKEN, userId: 'U', fetch: f, sleep: noSleep, log: quiet });
  await assert.rejects(api.postStory('https://x/s.jpg'), /ERROR/);
});

test('media_publish is not repeated when the first try actually went through', async () => {
  const f = fakeFetch([[502, {}], [200, { status_code: 'PUBLISHED' }]]);
  const api = ig.client({ token: TOKEN, userId: 'U', fetch: f, sleep: noSleep, log: quiet });
  assert.strictEqual(await api.publish('C9'), 'container:C9');
  assert.strictEqual(f.calls.filter((c) => /media_publish/.test(c.url)).length, 1);
});

test('postedToday sees a carousel or a Story already published today (Dublin date)', async () => {
  const f = fakeFetch([[200, { data: [{ media_type: 'IMAGE', timestamp: '2026-12-14T10:00:00+0000' }, { media_type: 'CAROUSEL_ALBUM', timestamp: '2026-12-14T09:20:00+0000' }] }]]);
  const api = ig.client({ token: TOKEN, userId: 'U', fetch: f, sleep: noSleep, log: quiet });
  assert.strictEqual(await api.postedToday('carousel', '2026-12-14'), true);
  // 23:30 UTC on 6 July is already 7 July in Dublin (summer time)
  const f2 = fakeFetch([[200, { data: [{ timestamp: '2026-07-06T23:30:00+0000' }] }]]);
  const api2 = ig.client({ token: TOKEN, userId: 'U', fetch: f2, sleep: noSleep, log: quiet });
  assert.strictEqual(await api2.postedToday('story', '2026-07-06'), false);
  assert.match(f2.calls[0].url, /\/U\/stories\?/);
});

test('carousel account check: a Sunday re-run sees Saturday\'s post for the same week, not last week\'s', async () => {
  const sat = (d) => fakeFetch([[200, { data: [{ media_type: 'CAROUSEL_ALBUM', timestamp: `${d}T10:20:00+0000` }] }]]);
  const api = (f) => ig.client({ token: TOKEN, userId: 'U', fetch: f, sleep: noSleep, log: quiet });
  // run on Sunday 20 Dec, covering 21-27 Dec: anything since Monday 14 Dec counts
  assert.strictEqual(await api(sat('2026-12-19')).postedToday('carousel', '2026-12-20', '2026-12-14'), true);
  assert.strictEqual(await api(sat('2026-12-12')).postedToday('carousel', '2026-12-20', '2026-12-14'), false);
});

test('no token: the client refuses to start', () => {
  assert.throws(() => ig.client({ token: '', userId: 'U' }), /must both be set/);
});

test('handles: exact name only, "@" stripped, examples ignored, bad handles stop the run', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-'));
  const file = path.join(dir, 'h.json');
  fs.writeFileSync(file, JSON.stringify({ _examples: { acts: { X: '@x' } }, acts: { 'Beoga': '@beogamusic' }, venues: { "Whelan's": 'whelanslive' } }));
  const t = handles.loadHandles(file);
  assert.strictEqual(handles.actHandle(t, { n: 'beoga', v: '' }), 'beogamusic');
  assert.strictEqual(handles.actHandle(t, { n: 'Beoga with guests', v: '' }), null);
  assert.strictEqual(handles.actHandle(t, { n: 'X', v: '' }), null);
  assert.strictEqual(handles.venueHandle(t, { n: '', v: "Whelan's, Dublin" }), 'whelanslive');
  fs.writeFileSync(file, JSON.stringify({ acts: { A: '@not a handle' } }));
  assert.throws(() => handles.loadHandles(file), /not a valid Instagram handle/);
  // the file in the repo loads
  assert.doesNotThrow(() => handles.loadHandles(path.join(__dirname, '..', 'social', 'handles.json')));
});

test('slide tags: one per handle, positions passed through, none without a handle', () => {
  const t = { acts: new Map([['beoga', 'beogamusic']]), venues: new Map([["whelan's", 'whelanslive']]) };
  const gigs = [{ n: 'Beoga', v: "Whelan's, Dublin" }, { n: 'Other', v: "Whelan's, Dublin" }];
  const spots = { acts: [{ x: 0.3, y: 0.2 }, { x: 0.3, y: 0.4 }], venues: [{ x: 0.3, y: 0.25 }, { x: 0.3, y: 0.45 }] };
  assert.deepStrictEqual(handles.slideTags(t, gigs, spots), [{ username: 'beogamusic', x: 0.3, y: 0.2 }, { username: 'whelanslive', x: 0.3, y: 0.25 }]);
});

test('caption: line, mentions, link, hashtags; under 2,200 characters', () => {
  const t = { acts: new Map([['beoga', 'beogamusic']]), venues: new Map() };
  const week = { from: '2026-12-21', to: '2026-12-27', total: 70, venues: 19, nights: [{ gigs: [{ n: 'Beoga', v: 'V' }] }] };
  const c = handles.carouselCaption(t, week);
  assert.match(c, /^70 gigs in Dublin, Mon 21 – Sun 27 Dec, across 19 venues\. A few picks for each night\.\n\n/);
  // one gig, one venue, a week that crosses a month
  const one = { ...week, from: '2026-12-28', to: '2027-01-03', total: 1, venues: 1 };
  for (const text of [handles.carouselCaption(t, one), handles.facebookCaption(one)]) {
    assert.match(text, /^1 gig in Dublin, Mon 28 Dec – Sun 3 Jan, across 1 venue\. A few picks for each night\.\n\n/);
  }
  assert.match(c, /@beogamusic/);
  assert.match(c, /Full listings: gigradar\.ie/);
  assert.match(c, /#DublinGigs #LiveMusicDublin #Dublin$/);
  const many = { acts: new Map(), venues: new Map() };
  const gigs = Array.from({ length: 60 }, (_, i) => ({ n: `act${i}`, v: 'V' }));
  gigs.forEach((x, i) => many.acts.set(`act${i}`, `handle_${i}`));
  const c2 = handles.carouselCaption(many, { from: '2026-12-21', to: '2026-12-27', total: 60, venues: 1, nights: [{ gigs }] });
  assert.ok((c2.match(/@/g) || []).length <= 20);
  assert.ok(c2.length <= handles.MAX_CAPTION);
});

test('old image folders: only dated folders past 14 days', () => {
  assert.deepStrictEqual(pages.oldFolders('2026-12-30', ['2026-12-15', '2026-12-16', '2026-12-01', 'handles.json', 'posted.json']), ['2026-12-15', '2026-12-01']);
});

test('URLs wait for every image to be served at the right size, plain URL last', async () => {
  const seen = [];
  let n = 0;
  const fetch = async (url) => { seen.push(url); n++; const ok = n > 2; return { ok, status: ok ? 200 : 404, arrayBuffer: async () => new ArrayBuffer(10) }; };
  await pages.waitForUrls([{ url: 'https://p/a.jpg', bytes: 10 }], { fetch, sleep: noSleep, log: quiet, everyMs: 1, maxMs: 1000 });
  assert.match(seen[0], /\?check=/);
  assert.strictEqual(seen[seen.length - 1], 'https://p/a.jpg');
  await assert.rejects(pages.waitForUrls([{ url: 'https://p/b.jpg', bytes: 99 }], { fetch, sleep: noSleep, log: quiet, everyMs: 1, maxMs: 5 }), /not online/);
});

test('HTML: names are escaped and emoji left out', () => {
  assert.strictEqual(render.esc('<b>A & B</b> 🎸'), '&lt;b&gt;A &amp; B&lt;/b&gt;');
  const html = render.nightHtml({ date: '2026-12-14', total: 1, gigs: [{ n: '<script>x</script>', v: 'V', time: '20:00' }] }, 2, 3);
  assert.ok(!html.includes('<script>x'));
  assert.strictEqual(render.dateLabel('2026-12-14'), 'MON 14 DEC');
  assert.strictEqual(render.rangeLabel('2026-12-14', '2026-12-20'), 'Mon 14 – Sun 20 Dec');
  assert.strictEqual(render.rangeLabel('2026-12-28', '2027-01-03'), 'Mon 28 Dec – Sun 3 Jan');   // across a month (and year)
  assert.strictEqual(render.rangeLabel('2027-03-29', '2027-04-04'), 'Mon 29 Mar – Sun 4 Apr');
  const cover = render.coverHtml({ from: '2026-12-28', to: '2027-01-03', total: 70, venues: 19 });
  assert.match(cover, /<h1>70 gigs<br>in Dublin<\/h1>/);
  assert.ok(!cover.includes('Week ahead'));
  assert.match(cover, /<p class="sum">Across 19 venues\. A few picks, night by night\.<\/p>/);
  assert.match(render.coverHtml({ from: '2026-12-21', to: '2026-12-27', total: 2, venues: 1 }), />Across 1 venue\. A few picks, night by night\.</);
  assert.match(render.coverHtml({ from: '2026-12-21', to: '2026-12-27', total: 1, venues: 1 }), /<h1>1 gig<br>in Dublin<\/h1>/);
  assert.match(cover, /Mon 28 Dec – Sun 3 Jan/);
  const tip = render.tipHtml('Save gigs & <plan>');
  assert.match(tip, /GIGRADAR TIP/);
  assert.match(tip, /Save gigs &amp; &lt;plan&gt;/);
  assert.match(tip, /gigradar\.ie<\/b>/);
});

test('Graph errors marked transient, rate limits and "not ready" are retried even as HTTP 400', async () => {
  for (const err of [{ code: 2, is_transient: true }, { code: 4 }, { code: 9007, error_subcode: 2207027 }]) {
    const f = fakeFetch([[400, { error: { message: 'x', ...err } }], [200, { id: 'OK' }]]);
    const api = ig.client({ token: TOKEN, userId: 'U', fetch: f, sleep: noSleep, log: quiet });
    assert.deepStrictEqual(await api.call('POST', 'U/media', {}), { id: 'OK' });
  }
});

test('a 200 that is not JSON is not taken as success', async () => {
  const calls = [];
  const fetch = async (url) => { calls.push(url); return { ok: true, status: 200, text: async () => '<html>' }; };
  const api = ig.client({ token: TOKEN, userId: 'U', fetch, sleep: noSleep, log: quiet });
  await assert.rejects(api.call('GET', 'U/media'), /not JSON/);
  assert.strictEqual(calls.length, 3);
});

test('the URL-encoded token is scrubbed too', async () => {
  const odd = 'tok|en+/=x';
  const f = fakeFetch([[400, { error: { message: `bad ${encodeURIComponent(odd)} and ${odd}` } }]]);
  const api = ig.client({ token: odd, userId: 'U', fetch: f, sleep: noSleep, log: quiet });
  await assert.rejects(api.call('GET', 'U/media'), (e) => !e.message.includes(odd) && !e.message.includes(encodeURIComponent(odd)));
});
