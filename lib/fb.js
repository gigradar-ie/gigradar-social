'use strict';
// Facebook Page posting, alongside Instagram: the same images, after Instagram has published.
// Story -> Page Story (photo uploaded unpublished, then /photo_stories). Carousel -> one Page post with all the photos.
// Uses the same Graph call (retries, token scrubbing) as lib/ig.js. The token never appears in anything printed.
const ig = require('./ig');

/** Facebook goes out only on a live Instagram run AND when FB_POSTING_ENABLED is exactly "true". */
const isFbLive = ({ igLive, enabled }) => igLive === true && enabled === 'true';

function client({ token, pageId, fetch = globalThis.fetch, sleep, log = console.log }) {
  if (!token || !pageId) throw new Error('FB_PAGE_ID and a Page token (FB_PAGE_TOKEN or IG_PAGE_TOKEN) must be set to post to Facebook');
  const { call } = ig.client({ token, userId: pageId, fetch, sleep, log });

  /** Uploads a photo to the Page without showing it anywhere yet; returns its id. */
  async function upload(url) {
    const r = await call('POST', `${pageId}/photos`, { url, published: 'false' });
    if (!r.id) throw new Error('Facebook photo upload gave no id');
    return r.id;
  }

  /** The final step is never retried blindly, so a slow reply can't make a second post. */
  async function postStory(url) {
    const photoId = await upload(url);
    const r = await call('POST', `${pageId}/photo_stories`, { photo_id: photoId }, { retry: false });
    return r.post_id || r.id || `photo:${photoId}`;
  }

  async function postAlbum(urls, message) {
    const ids = [];
    for (const u of urls) ids.push(await upload(u));
    const params = { message, published: 'true' };
    ids.forEach((id, i) => { params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id }); });
    const r = await call('POST', `${pageId}/feed`, params, { retry: false });
    return r.id;
  }

  return { call, upload, postStory, postAlbum };
}

module.exports = { client, isFbLive };
