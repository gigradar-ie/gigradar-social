'use strict';
// TikTok drafts: fake fetch and a fake `gh` only. No real call is ever made.
const test = require('node:test');
const assert = require('node:assert');
const tt = require('../lib/tiktok');
const auth = require('../bin/tiktok-auth');
const { tiktok } = require('../lib/run');

const SECRET = 'CS-secret-123';
const REFRESH = 'RT-old-456';
const noSleep = async () => {};

function fakeFetch(replies) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url, headers: opts.headers || {}, body: opts.body ? String(opts.body) : '' });
    const r = replies.shift();
    if (r instanceof Error) throw r;
    const [status, body] = r;
    return { ok: status < 400, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
  };
  fn.calls = calls;
  return fn;
}
const OK = { code: 'ok', message: '', log_id: 'L' };
const ROTATED = { access_token: 'AT-new', refresh_token: 'RT-new-789', expires_in: 86400, refresh_expires_in: 31536000, scope: 'user.info.basic,video.upload', token_type: 'Bearer' };
const mk = (f, extra = {}) => tt.client({ clientKey: 'CK', clientSecret: SECRET, refreshToken: REFRESH, fetch: f, sleep: noSleep, mask: () => {}, ...extra });
const week = { from: '2026-12-21', to: '2026-12-27', total: 78, venues: 19, nights: [{ gigs: [{ n: 'Act', v: 'Whelans, Dublin' }] }] };
const slides = [{ url: 'https://gigradar-ie.github.io/gigradar-social/2026-12-19/carousel-101500-01.jpg' }, { url: 'https://gigradar-ie.github.io/gigradar-social/2026-12-19/carousel-101500-02.jpg' }];
const ENV = { TIKTOK_UPLOAD_ENABLED: 'true', TIKTOK_CLIENT_KEY: 'CK', TIKTOK_CLIENT_SECRET: SECRET, TIKTOK_REFRESH_TOKEN: REFRESH, TIKTOK_SECRET_WRITER: 'WR', GITHUB_REPOSITORY: 'gigradar-ie/gigradar-social' };
const KEY = 'carousel:2026-12-21';

test('TikTok goes out only on a live Instagram run with TIKTOK_UPLOAD_ENABLED exactly "true"', () => {
  assert.strictEqual(tt.isTtLive({ igLive: true, enabled: 'true' }), true);
  assert.strictEqual(tt.isTtLive({ igLive: true, enabled: 'TRUE' }), false);
  assert.strictEqual(tt.isTtLive({ igLive: true, enabled: undefined }), false);
  assert.strictEqual(tt.isTtLive({ igLive: false, enabled: 'true' }), false);
});

test('client refuses to start without key, secret and refresh token', () => {
  assert.throws(() => tt.client({ clientKey: 'CK', clientSecret: SECRET }), /TIKTOK_REFRESH_TOKEN/);
  assert.throws(() => tt.client({ clientKey: 'CK', refreshToken: REFRESH }), /TIKTOK_CLIENT_SECRET/);
});

test('refresh: form request, returns the rotated tokens and masks both at once', async () => {
  const masked = [];
  const f = fakeFetch([[200, ROTATED]]);
  const r = await mk(f, { mask: (t) => masked.push(t) }).refresh();
  assert.strictEqual(f.calls[0].url, 'https://open.tiktokapis.com/v2/oauth/token/');
  assert.match(f.calls[0].headers['content-type'], /x-www-form-urlencoded/);
  const form = new URLSearchParams(f.calls[0].body);
  assert.strictEqual(form.get('grant_type'), 'refresh_token');
  assert.strictEqual(form.get('refresh_token'), REFRESH);
  assert.strictEqual(form.get('client_key'), 'CK');
  assert.deepStrictEqual(r, { accessToken: 'AT-new', refreshToken: 'RT-new-789', refreshExpiresIn: 31536000, scope: 'user.info.basic,video.upload' });
  assert.deepStrictEqual(masked, ['AT-new', 'RT-new-789']);
});

test('refresh: one try only, and no secret in the error (both TikTok error shapes, and not-JSON)', async () => {
  const f = fakeFetch([[400, { error: 'invalid_grant', error_description: `token ${REFRESH} expired, secret ${SECRET}`, log_id: 'X1' }]]);
  await assert.rejects(mk(f).refresh(), (e) => /invalid_grant/.test(e.message) && /X1/.test(e.message) && !e.message.includes(REFRESH) && !e.message.includes(SECRET));
  assert.strictEqual(f.calls.length, 1);
  const g = fakeFetch([[502, '<html>bad gateway</html>']]);
  await assert.rejects(mk(g).refresh(), /HTTP 502, not JSON/);
  assert.strictEqual(g.calls.length, 1);
});

test('upload: one PHOTO / MEDIA_UPLOAD / PULL_FROM_URL request with the photos, cover 0 and the caption', async () => {
  const f = fakeFetch([[200, { data: { publish_id: 'p_pub_url~v2.1' }, error: OK }]]);
  const id = await mk(f).postPhotos('AT-new', slides.map((s) => s.url), { description: 'Hello #DublinGigs' });
  assert.strictEqual(id, 'p_pub_url~v2.1');
  assert.strictEqual(f.calls[0].url, 'https://open.tiktokapis.com/v2/post/publish/content/init/');
  assert.strictEqual(f.calls[0].headers.authorization, 'Bearer AT-new');
  assert.deepStrictEqual(JSON.parse(f.calls[0].body), {
    post_info: { description: 'Hello #DublinGigs' },
    source_info: { source: 'PULL_FROM_URL', photo_cover_index: 0, photo_images: slides.map((s) => s.url) },
    post_mode: 'MEDIA_UPLOAD',
    media_type: 'PHOTO',
  });
});

test('upload: an error code (even on HTTP 200) fails once, never retried; too many photos refused before any call', async () => {
  const f = fakeFetch([[200, { data: {}, error: { code: 'url_ownership_unverified', message: 'verify the URL prefix', log_id: 'Y' } }]]);
  await assert.rejects(mk(f).postPhotos('AT', ['https://x/1.jpg']), /url_ownership_unverified/);
  assert.strictEqual(f.calls.length, 1);
  const g = fakeFetch([]);
  await assert.rejects(mk(g).postPhotos('AT', Array(36).fill('https://x/1.jpg')), /1 to 35/);
  assert.strictEqual(g.calls.length, 0);
});

test('status: polls until the draft is in the inbox; FAILED gives the reason', async () => {
  const f = fakeFetch([[200, { data: { status: 'PROCESSING_DOWNLOAD' }, error: OK }], [200, { data: { status: 'SEND_TO_USER_INBOX' }, error: OK }]]);
  assert.deepStrictEqual(await mk(f).waitForInbox('AT', 'P1'), { status: 'SEND_TO_USER_INBOX' });
  assert.strictEqual(f.calls.length, 2);
  assert.deepStrictEqual(JSON.parse(f.calls[0].body), { publish_id: 'P1' });
  const g = fakeFetch([[200, { data: { status: 'FAILED', fail_reason: 'picture_size_check_failed' }, error: OK }]]);
  assert.deepStrictEqual(await mk(g).waitForInbox('AT', 'P1'), { status: 'FAILED', reason: 'picture_size_check_failed' });
  const h = fakeFetch(Array(3).fill([200, { data: { status: 'PROCESSING_DOWNLOAD' }, error: OK }]));
  assert.deepStrictEqual(await mk(h, { pollMax: 3 }).waitForInbox('AT', 'P1'), { status: 'PROCESSING_DOWNLOAD', timedOut: true });
});

test('saving the new refresh token: gh secret set, token on stdin, writer as GH_TOKEN, retried, never printed', async () => {
  const runs = [];
  const run = (cmd, args, opts) => { runs.push({ cmd, args, opts }); return runs.length < 2 ? { status: 1, stderr: 'HTTP 502 for RT-new-789' } : { status: 0 }; };
  await tt.saveRefreshToken({ token: 'RT-new-789', repo: 'o/r', writer: 'WR', run, sleep: noSleep });
  assert.strictEqual(runs.length, 2);
  assert.deepStrictEqual([runs[0].cmd, ...runs[0].args], ['gh', 'secret', 'set', 'TIKTOK_REFRESH_TOKEN', '--repo', 'o/r']);
  assert.strictEqual(runs[0].opts.input, 'RT-new-789');
  assert.strictEqual(runs[0].opts.env.GH_TOKEN, 'WR');
  assert.ok(!runs[0].args.join(' ').includes('RT-new-789'));
  const fail = () => ({ status: 1, stderr: 'bad credentials WR RT-new-789' });
  await assert.rejects(tt.saveRefreshToken({ token: 'RT-new-789', repo: 'o/r', writer: 'WR', run: fail, sleep: noSleep }),
    (e) => /could not save/.test(e.message) && !e.message.includes('RT-new-789') && !e.message.includes('WR '));
});

test('sign-in: exchange sends the code, key, secret and the exact redirect address', async () => {
  const f = fakeFetch([[200, ROTATED]]);
  const t = await tt.exchangeCode({ clientKey: 'CK', clientSecret: SECRET, code: 'abc*def', redirectUri: auth.REDIRECT_URI, fetch: f });
  assert.strictEqual(t.refresh_token, 'RT-new-789');
  const form = new URLSearchParams(f.calls[0].body);
  assert.strictEqual(form.get('grant_type'), 'authorization_code');
  assert.strictEqual(form.get('code'), 'abc*def');
  assert.strictEqual(form.get('client_key'), 'CK');
  assert.strictEqual(form.get('client_secret'), SECRET);
  assert.strictEqual(form.get('redirect_uri'), 'https://gigradar.ie/tiktok-callback');
});

test('sign-in: the address to open, and the pasted redirect checked (state, errors, code decoded once)', () => {
  const u = new URL(auth.authUrl({ clientKey: 'CK', state: 'S1' }));
  assert.strictEqual(`${u.origin}${u.pathname}`, 'https://www.tiktok.com/v2/auth/authorize/');
  assert.strictEqual(u.searchParams.get('scope'), 'user.info.basic,video.upload');
  assert.strictEqual(u.searchParams.get('redirect_uri'), 'https://gigradar.ie/tiktok-callback');
  assert.strictEqual(u.searchParams.get('response_type'), 'code');
  assert.strictEqual(u.searchParams.get('state'), 'S1');
  assert.strictEqual(auth.parseRedirect('https://gigradar.ie/tiktok-callback?code=abc%2Adef%2525&scopes=video.upload&state=S1', 'S1'), 'abc*def%25');
  assert.throws(() => auth.parseRedirect('https://gigradar.ie/tiktok-callback?code=a&state=OTHER', 'S1'), /state/);
  assert.throws(() => auth.parseRedirect('https://gigradar.ie/tiktok-callback?error=access_denied&state=S1', 'S1'), /access_denied/);
  assert.throws(() => auth.parseRedirect('https://evil.example/tiktok-callback?code=a&state=S1', 'S1'), /does not start/);
  assert.throws(() => auth.parseRedirect('abc', 'S1'), /whole address/);
});

// the run step, with a fake client
function fakeClient(log, { refresh, post, wait } = {}) {
  return () => ({
    refresh: refresh || (async () => { log.push('refresh'); return { accessToken: 'AT', refreshToken: 'RT2' }; }),
    postPhotos: post || (async (at, urls, { description }) => { log.push(['post', at, urls.length, description]); return 'P1'; }),
    waitForInbox: wait || (async () => ({ status: 'SEND_TO_USER_INBOX' })),
  });
}
const step = (o) => tiktok({ kind: 'carousel', slides, picked: week, key: KEY, today: '2026-12-19', env: ENV, posted: {},
  record: () => {}, push: () => {}, saveToken: async () => {}, ...o });

test('run: off, Story, already sent or no writer secret -> nothing called, nothing used up', async () => {
  for (const o of [{ env: {} }, { env: { ...ENV, TIKTOK_UPLOAD_ENABLED: 'yes' } }, { kind: 'story' },
    { posted: { 'tt-carousel:2026-12-21': { id: 'x' } } }, { env: { ...ENV, TIKTOK_SECRET_WRITER: '' } },
    { slides: [{ url: 'https://x/a.png' }] }]) {
    let made = false;
    assert.strictEqual(await step({ ...o, makeClient: () => { made = true; } }), null);
    assert.strictEqual(made, false);
  }
});

test('run: refresh, save the new refresh token, send with the Facebook caption, record tt-carousel:<Monday>', async () => {
  const log = [];
  const rec = {};
  const saved = [];
  const id = await step({ makeClient: fakeClient(log), saveToken: async (o) => { saved.push(o); log.push('save'); }, record: (k, v) => { rec[k] = v; } });
  assert.strictEqual(id, 'P1');
  assert.deepStrictEqual(log.slice(0, 2), ['refresh', 'save']);
  assert.deepStrictEqual(saved[0], { token: 'RT2', repo: 'gigradar-ie/gigradar-social', writer: 'WR' });
  assert.strictEqual(log[2][1], 'AT');
  assert.strictEqual(log[2][2], 2);
  assert.match(log[2][3], /^78 gigs in Dublin, Mon 21 – Sun 27 Dec, across 19 venues\. A few picks for each night\.\n\nFull listings/);
  assert.doesNotMatch(log[2][3], /(^|\s)@\w/);
  assert.strictEqual(rec['tt-carousel:2026-12-21'].id, 'P1');
  assert.strictEqual(rec['tt-carousel:2026-12-21'].status, 'SEND_TO_USER_INBOX');
});

test('run: saving fails -> warning, draft still sent; refresh or upload fails -> warning, nothing recorded', async () => {
  const log = [];
  const rec = {};
  const id = await step({ makeClient: fakeClient(log), saveToken: async () => { throw new Error('could not save'); }, record: (k, v) => { rec[k] = v; } });
  assert.strictEqual(id, 'P1');
  assert.ok(rec['tt-carousel:2026-12-21']);

  const none = (k) => { throw new Error(`should not record ${k}`); };
  assert.strictEqual(await step({ makeClient: fakeClient([], { refresh: async () => { throw new Error('invalid_grant'); } }), record: none }), null);
  assert.strictEqual(await step({ makeClient: fakeClient([], { post: async () => { throw new Error('url_ownership_unverified'); } }), record: none }), null);
});

test('run: once TikTok has the upload it is recorded even if the status check fails or says FAILED', async () => {
  for (const wait of [async () => { throw new Error('timeout'); }, async () => ({ status: 'FAILED', reason: 'photo_pull_failed' })]) {
    const rec = {};
    assert.strictEqual(await step({ makeClient: fakeClient([], { wait }), record: (k, v) => { rec[k] = v; } }), 'P1');
    assert.ok(rec['tt-carousel:2026-12-21']);
  }
});
