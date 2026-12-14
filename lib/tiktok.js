'use strict';
// TikTok: the weekly carousel images as a DRAFT photo post (post_mode MEDIA_UPLOAD), after Instagram. TikTok sends it to
// the account's inbox and the owner taps Post in the app. Nothing here ever publishes directly.
// TikTok refresh tokens rotate: every refresh returns a new one and the old one stops working at once, so the new one
// is saved straight back into the repo secret TIKTOK_REFRESH_TOKEN (gh secret set, with the TIKTOK_SECRET_WRITER token).
// No token ever appears in anything printed: each is masked the moment it arrives and scrubbed from error text.
const { spawnSync } = require('child_process');

const API = 'https://open.tiktokapis.com/v2';
const TIMEOUT_MS = 30000;
const MAX_PHOTOS = 35;          // TikTok's limit for one photo post
const MAX_DESCRIPTION = 4000;   // UTF-16 units
const SECRET_NAME = 'TIKTOK_REFRESH_TOKEN';

/** TikTok goes out only on a live Instagram run AND when TIKTOK_UPLOAD_ENABLED is exactly "true". */
const isTtLive = ({ igLive, enabled }) => igLive === true && enabled === 'true';

const scrubber = (secrets) => (s) => secrets.filter(Boolean)
  .reduce((acc, f) => acc.split(f).join('***').split(encodeURIComponent(f)).join('***'), String(s));

/**
 * One POST to TikTok, never retried (a refresh or an upload whose reply was lost may already have happened).
 * The token endpoint fails as { error, error_description, log_id }; the posting endpoints as
 * { data, error: { code, message, log_id } } with error.code "ok" on success, sometimes on HTTP 200.
 */
async function request({ fetch, path, form, json, token, scrub }) {
  let res;
  try {
    res = await fetch(`${API}/${path}`, {
      method: 'POST',
      headers: form
        ? { 'content-type': 'application/x-www-form-urlencoded' }
        : { 'content-type': 'application/json; charset=UTF-8', authorization: `Bearer ${token}` },
      body: form ? new URLSearchParams(form).toString() : JSON.stringify(json),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new Error(scrub(`POST ${path} failed: ${e.message}`));
  }
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = null; }
  let problem = null;
  if (!body || typeof body !== 'object') problem = `HTTP ${res.status}, not JSON`;
  else if (typeof body.error === 'string' && body.error) problem = `${body.error}: ${body.error_description || ''} (log_id ${body.log_id || '-'})`;
  else if (body.error && typeof body.error === 'object' && body.error.code && body.error.code !== 'ok') {
    problem = `${body.error.code}: ${body.error.message || ''} (log_id ${body.error.log_id || '-'})`;
  } else if (!res.ok) problem = `HTTP ${res.status}`;
  if (problem) throw new Error(scrub(`POST ${path} failed: ${problem}`));
  return body;
}

function client({ clientKey, clientSecret, refreshToken, fetch = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  mask = (t) => console.log(`::add-mask::${t}`), pollMs = 10000, pollMax = 6 }) {
  if (!clientKey || !clientSecret || !refreshToken) throw new Error('TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET and TIKTOK_REFRESH_TOKEN must all be set');
  const secrets = [clientSecret, refreshToken];
  const scrub = scrubber(secrets);
  const send = (path, opts) => request({ fetch, path, scrub, ...opts });

  /** Uses up the stored refresh token: returns a new access token and the NEW refresh token, which must be saved. */
  async function refresh() {
    const b = await send('oauth/token/', { form: { client_key: clientKey, client_secret: clientSecret, grant_type: 'refresh_token', refresh_token: refreshToken } });
    if (!b.access_token || !b.refresh_token) throw new Error('TikTok token refresh gave no tokens');
    mask(b.access_token);
    mask(b.refresh_token);
    secrets.push(b.access_token, b.refresh_token);
    return { accessToken: b.access_token, refreshToken: b.refresh_token, refreshExpiresIn: b.refresh_expires_in, scope: b.scope };
  }

  /** Sends the photos to the account's TikTok inbox as one draft. Returns TikTok's publish_id. */
  async function postPhotos(accessToken, urls, { description = '' } = {}) {
    if (!urls.length || urls.length > MAX_PHOTOS) throw new Error(`TikTok takes 1 to ${MAX_PHOTOS} photos, not ${urls.length}`);
    const b = await send('post/publish/content/init/', {
      token: accessToken,
      json: {
        post_info: { description: description.slice(0, MAX_DESCRIPTION) },
        source_info: { source: 'PULL_FROM_URL', photo_cover_index: 0, photo_images: urls },
        post_mode: 'MEDIA_UPLOAD',
        media_type: 'PHOTO',
      },
    });
    const id = b.data && b.data.publish_id;
    if (!id) throw new Error('TikTok upload gave no publish_id');
    return id;
  }

  /** Polls until the draft is in the inbox (SEND_TO_USER_INBOX), posted, or FAILED; about a minute at most. */
  async function waitForInbox(accessToken, publishId) {
    let last = '';
    for (let i = 0; i < pollMax; i++) {
      await sleep(pollMs);
      const b = await send('post/publish/status/fetch/', { token: accessToken, json: { publish_id: publishId } });
      const d = b.data || {};
      if (d.status === 'FAILED') return { status: 'FAILED', reason: d.fail_reason || '' };
      if (d.status === 'SEND_TO_USER_INBOX' || d.status === 'PUBLISH_COMPLETE') return { status: d.status };
      last = d.status || last;
    }
    return { status: last || 'UNKNOWN', timedOut: true };
  }

  return { refresh, postPhotos, waitForInbox };
}

/** The one-time sign-in: swaps the code from the redirect for tokens. */
async function exchangeCode({ clientKey, clientSecret, code, redirectUri, fetch = globalThis.fetch }) {
  const b = await request({
    fetch, path: 'oauth/token/', scrub: scrubber([clientSecret, code]),
    form: { client_key: clientKey, client_secret: clientSecret, code, grant_type: 'authorization_code', redirect_uri: redirectUri },
  });
  if (!b.refresh_token) throw new Error('TikTok sign-in gave no refresh token');
  return b;
}

/**
 * Saves a refresh token into the repo secret with gh (on the runner, and on your computer for the sign-in). The token
 * goes in on stdin, never on the command line. Writing a secret is safe to repeat, so it is tried 3 times.
 * writer: a GitHub token allowed to write this repo's secrets (none: gh's own sign-in, for the local script).
 */
async function saveRefreshToken({ token, repo, writer, run = spawnSync, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), tries = 3, waitMs = 5000 }) {
  if (!repo) throw new Error('no repository given for the TikTok refresh token');
  const env = writer ? { ...process.env, GH_TOKEN: writer } : process.env;
  const scrub = scrubber([token, writer]);
  let last = '';
  for (let i = 0; i < tries; i++) {
    const r = run('gh', ['secret', 'set', SECRET_NAME, '--repo', repo], { input: token, encoding: 'utf8', env });
    if (r && r.status === 0) return;
    last = scrub(String((r && (r.stderr || (r.error && r.error.message))) || `exit ${r && r.status}`).trim());
    if (i < tries - 1) await sleep(waitMs * (i + 1));
  }
  throw new Error(`could not save the new TikTok refresh token (${last})`);
}

module.exports = { client, isTtLive, exchangeCode, saveRefreshToken, request, API, MAX_PHOTOS, MAX_DESCRIPTION, SECRET_NAME };
