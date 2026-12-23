'use strict';
// Instagram Graph API publishing. The token never appears in anything this file prints or throws.
const { dublinNow } = require('./select');
const GRAPH = 'https://graph.facebook.com/v27.0';
const BACKOFF_MS = [5000, 15000];   // 3 tries: wait 5 s, then 15 s
const TIMEOUT_MS = 30000;
// Graph errors worth another try even when sent as HTTP 400: transient, rate limits, "media not ready yet"
const RETRY_CODES = new Set([1, 2, 4, 17, 32, 613, 9007]);
const RETRY_SUBCODES = new Set([2207027, 2207001]);

/** Posting only when the repo switch is exactly "true" and a manual run has not asked for a dry run. */
function isLive({ enabled, event, dryRunInput }) {
  if (enabled !== 'true') return false;
  if (String(dryRunInput) === 'true') return false;
  if (event === 'schedule') return true;
  return String(dryRunInput) === 'false';   // by hand (or anywhere else): only when dry run is switched off explicitly
}

function client({ token, userId, fetch = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = console.log, pollMs = 10000, pollMax = 30 }) {
  if (!token || !userId) throw new Error('IG_PAGE_TOKEN and IG_USER_ID must both be set to post');
  const forms = [token, encodeURIComponent(token), new URLSearchParams({ t: token }).toString().slice(2)];
  const scrub = (s) => forms.reduce((acc, f) => acc.split(f).join('***'), String(s));

  /** One Graph call, 3 tries with backoff on network errors, 429 and 5xx. Other errors fail at once. */
  async function call(method, path, params = {}, { retry = true } = {}) {
    const tries = retry ? BACKOFF_MS.length + 1 : 1;
    let last;
    for (let i = 0; i < tries; i++) {
      try {
        let res;
        if (method === 'GET') {
          const q = new URLSearchParams({ ...params, access_token: token });
          res = await fetch(`${GRAPH}/${path}?${q}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
        } else {
          res = await fetch(`${GRAPH}/${path}`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ ...params, access_token: token }),
            signal: AbortSignal.timeout(TIMEOUT_MS),
          });
        }
        const text = await res.text();
        let body;
        try { body = JSON.parse(text); } catch { body = null; }
        if (res.ok && body && typeof body === 'object' && !body.error) return body;
        const e = (body && body.error) || {};
        const msg = body && body.error
          ? `${e.type || ''} ${e.code || ''}/${e.error_subcode || ''}: ${e.message || ''}${e.error_user_msg ? ' (' + e.error_user_msg + ')' : ''}`
          : `HTTP ${res.status}, ${body ? 'unexpected reply' : 'not JSON'}`;
        last = new Error(scrub(`${method} ${path} failed: ${msg}`));
        const retryable = res.status === 429 || res.status >= 500 || !body || e.is_transient === true || RETRY_CODES.has(e.code) || RETRY_SUBCODES.has(e.error_subcode);
        if (!retryable) throw Object.assign(last, { final: true });
      } catch (e) {
        if (e.final) throw e;
        last = new Error(scrub(`${method} ${path} failed: ${e.message}${e.cause ? ' (' + (e.cause.code || e.cause.message) + ')' : ''}`));
      }
      if (i < tries - 1) {
        log(`  retrying in ${BACKOFF_MS[i] / 1000}s (${last.message})`);
        await sleep(BACKOFF_MS[i]);
      }
    }
    throw last;
  }

  async function checkLimit(needed) {
    const r = await call('GET', `${userId}/content_publishing_limit`, { fields: 'config,quota_usage' });
    const d = (r.data && r.data[0]) || {};
    const used = Number(d.quota_usage || 0), total = Number((d.config && d.config.quota_total) ?? 50);
    log(`Publishing limit: ${used} of ${total} used in the last 24 hours`);
    if (used + needed > total) throw new Error(`Instagram's publishing limit is reached (${used} of ${total})`);
  }

  async function waitFinished(id) {
    for (let i = 0; i < pollMax; i++) {
      const r = await call('GET', id, { fields: 'status_code,status' });
      if (r.status_code === 'FINISHED') return;
      if (r.status_code === 'ERROR' || r.status_code === 'EXPIRED') throw new Error(`container ${id} is ${r.status_code}: ${scrub(r.status || '')}`);
      if (i < pollMax - 1) await sleep(pollMs);
    }
    throw new Error(`container ${id} not ready after ${(pollMax * pollMs) / 1000}s`);
  }

  /** media_publish is never blindly repeated: before another try, see whether the first one went through. */
  async function publish(creationId) {
    for (let i = 0; i <= BACKOFF_MS.length; i++) {
      try {
        const r = await call('POST', `${userId}/media_publish`, { creation_id: creationId }, { retry: false });
        return r.id;
      } catch (e) {
        const s = await call('GET', creationId, { fields: 'status_code' }).catch(() => ({}));
        if (s.status_code === 'PUBLISHED') {
          log('  the container shows as published already (the id recorded is the container id)');
          return `container:${creationId}`;
        }
        if (e.final || i === BACKOFF_MS.length) throw e;
        log(`  publish retry in ${BACKOFF_MS[i] / 1000}s (${e.message})`);
        await sleep(BACKOFF_MS[i]);
      }
    }
  }

  async function postStory(imageUrl) {
    await checkLimit(1);
    const c = await call('POST', `${userId}/media`, { image_url: imageUrl, media_type: 'STORIES' });
    log(`Story container ${c.id}`);
    await waitFinished(c.id);
    return publish(c.id);
  }

  async function postCarousel(slides, caption) {
    await checkLimit(1);
    const children = [];
    for (const s of slides) {
      const p = { image_url: s.url, is_carousel_item: 'true' };
      let c;
      if (s.tags && s.tags.length) {
        try {
          c = await call('POST', `${userId}/media`, { ...p, user_tags: JSON.stringify(s.tags) });
        } catch (e) {
          // a renamed or untaggable account must not sink the week's post: that slide goes without tags
          if (!e.final) throw e;
          log(`::warning::Tags refused on ${s.url} (${e.message}). Check these handles: ${s.tags.map((t) => '@' + t.username).join(' ')}. Posting that slide without tags.`);
        }
      }
      if (!c) c = await call('POST', `${userId}/media`, p);
      log(`Slide container ${c.id}`);
      children.push(c.id);
    }
    for (const id of children) await waitFinished(id);
    const c = await call('POST', `${userId}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption });
    log(`Carousel container ${c.id}`);
    await waitFinished(c.id);
    return publish(c.id);
  }

  /**
   * A second guard besides posted.json (whose push could fail after a post): has a post of this kind already gone out?
   * Story: one dated today (Dublin). Carousel: one dated from `since` to today, so a re-run on the Sunday still sees
   * Saturday's post for the same week. Only posts published after `after` (a Date: when the first of our own images
   * was made, see firstImageAt in gate.js) count: anything earlier was shared by hand.
   */
  async function postedToday(kind, today, since = today, after = new Date(0)) {
    const r = kind === 'story'
      ? await call('GET', `${userId}/stories`, { fields: 'id,timestamp' })
      : await call('GET', `${userId}/media`, { fields: 'id,media_type,timestamp', limit: '10' });
    return (r.data || []).some((m) => {
      if (!m.timestamp) return false;
      const at = new Date(m.timestamp);
      if (!(at > after)) return false;
      const d = dublinNow(at).date;
      return kind === 'story' ? d === today : m.media_type === 'CAROUSEL_ALBUM' && d >= since && d <= today;
    });
  }

  return { postedToday, call, checkLimit, waitFinished, publish, postStory, postCarousel };
}

module.exports = { client, isLive, GRAPH, BACKOFF_MS, TIMEOUT_MS };
