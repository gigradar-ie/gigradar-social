'use strict';
// One run of the Story or the carousel: decide, render, host, post (or say what would be posted).
const fs = require('fs');
const path = require('path');
const select = require('./select');
const render = require('./render');
const handles = require('./handles');
const pages = require('./pages');
const ig = require('./ig');
const fb = require('./fb');
const tt = require('./tiktok');
const { decide, readPosted } = require('./gate');
const names = require('./names');
const tips = require('./tips');
const hooks = require('./hooks');

const FEWEST = 6;   // an image drops acts (8, 7, 6) until its text fits the safe zone

const GIGS_URL = process.env.GIGS_URL || 'https://gigradar-ie.github.io/gigradar-data/gigs.json';

const summary = (line) => {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + '\n');
};

async function getGigs({ file, fetch = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (file) return JSON.parse(fs.readFileSync(file, 'utf8'));
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`${GIGS_URL}?t=${Date.now()}`, { signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) { last = e; if (i < 2) await sleep(10000 * (i + 1)); }
  }
  throw new Error(`gigs.json could not be read: ${last.message}`);
}

function args(argv) {
  const value = (flag) => {
    if (!argv.includes(flag)) return null;
    const v = argv[argv.indexOf(flag) + 1];
    if (!v || v.startsWith('--')) throw new Error(`${flag} needs a value`);
    return v;
  };
  const date = value('--date');
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || select.addDays(date, 0) !== date)) throw new Error('--date must be a real date, YYYY-MM-DD');
  return { local: argv.includes('--local'), gigsFile: value('--gigs'), when: date ? new Date(date + 'T12:00:00Z') : new Date() };
}

async function main(kind, argv = process.argv.slice(2)) {
  const { local, gigsFile, when } = args(argv);   // --local: render only; no git, no waiting, no posting
  const d = decide(kind, { when });
  const live = d.live && !local;
  const { today, now, key } = d;
  const event = process.env.GITHUB_EVENT_NAME || 'local';

  summary(kind === 'story' ? `## Nightly Story for ${today}` : `## Weekly carousel for the week of Monday ${select.nextMonday(today)} (run ${today})`);
  summary(`Mode: **${live ? 'LIVE (posting to Instagram)' : 'DRY RUN (nothing is posted)'}**. Dublin time ${String(now.hour).padStart(2, '0')}:${String(now.minute).padStart(2, '0')} ${now.weekday}.`);
  if (!d.go && !local) { summary(d.reason); return; }

  // Live: everything that can stop the post is checked before anything is committed
  let api = null;
  if (live) {
    api = ig.client({ token: process.env.IG_PAGE_TOKEN, userId: process.env.IG_USER_ID });
    // carousel: anything from the Monday before the covered week counts (last week's went out the Saturday before that)
    const since = kind === 'carousel' ? select.addDays(select.nextMonday(today), -7) : today;
    if (await api.postedToday(kind, today, since)) {
      summary(`Instagram already shows a ${kind} posted since ${since}: stopping (and noting it in posted.json).`);
      pages.recordPosted(key, { date: today, id: 'seen-on-instagram', at: new Date().toISOString() });
      pages.commitAndPush(`${kind} already posted ${today}`);
      return;
    }
  }

  const data = await getGigs({ file: gigsFile });
  // The morning Story lists only today's data: if the nightly run has not published yet, skip (a later backup may find it).
  if (kind === 'story' && !local && !select.freshToday(data, today)) {
    summary(`skipped: data not fresh (gigs.json fetched ${data && data.fetched ? data.fetched : 'unknown'}, today is ${today})`);
    return;
  }
  select.checkFresh(data, today);
  summary(`gigs.json fetched ${data.fetched}, ${data.gigs.length} rows.`);
  const venueMap = names.loadVenues();
  const odd = names.oddVenues(venueMap, data.gigs.filter((g) => g.iso >= today && select.showable(g)));
  const gigs = names.forDisplay(venueMap, data.gigs);   // display venue and title; selection then sees "Whelans" and "Whelan's" as one

  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(9, 15);   // HHMMSS: a new URL per run, never a cached old image
  const dir = path.join(pages.SOCIAL, today);
  let items, picked, hook;
  if (kind === 'story') {
    picked = select.storyPick(gigs, today);
    if (!picked) { summary('Fewer than 3 gigs tonight after the filters: no Story.'); reportOdd(odd); return; }
    hook = hooks.pickHook({ hooks: hooks.loadHooks(), date: today, shown: storyPicks(picked), previous: hooks.previousHook(readPosted(), today) });
    items = [{ size: 'story', file: path.join(dir, `story-${stamp}.jpg`), variants: storyVariants(picked, hook.text) }];
    summary(`Tonight: ${picked.total} gigs at ${picked.venues} venues.`);
  } else {
    // the tip slide is last and is never dropped: a night goes first if the 10 slides run out
    const tip = tips.pickTip(tips.loadTips(), select.nextMonday(today));
    picked = select.weekPick(gigs, today, { extraSlides: tip ? 1 : 0 });
    if (!picked.nights.length) { summary('No gigs next week after the filters: no carousel.'); reportOdd(odd); return; }
    const count = picked.nights.length + 1 + (tip ? 1 : 0);
    items = [{ html: render.coverHtml(picked), size: 'feed', file: path.join(dir, `carousel-${stamp}-01.jpg`), gigs: [] }];
    picked.nights.forEach((n, i) => items.push({
      size: 'feed', file: path.join(dir, `carousel-${stamp}-${String(i + 2).padStart(2, '0')}.jpg`), variants: variants(n, (p) => render.nightHtml(p, i + 2, count)),
    }));
    if (tip) items.push({ size: 'feed', file: path.join(dir, `carousel-${stamp}-${String(count).padStart(2, '0')}.jpg`), variants: render.tipVariants(tip) });
    summary(`Next week (${picked.from} to ${picked.to}): ${picked.total} gigs at ${picked.venues} venues; ${count} slides.`);
    summary(tip ? `Tip slide: "${tip}"` : 'No tip slide (social/tips.json missing or empty).');
  }

  const shots = await render.shoot(items);
  let hookId = null;
  if (kind === 'story') {
    hookId = shots[0].title === hook.text ? hook.id : hooks.DEFAULT;
    summary(`On the Story: ${shots[0].gigs.length} acts. Headline: "${shots[0].title}"${shots[0].title === hook.text ? '' : ` ("${hook.text}" did not fit)`}.`);
  }
  reportOdd(odd);
  const table = handles.loadHandles(path.join(pages.SOCIAL, 'handles.json'));
  const slides = shots.map((s, i) => ({
    file: s.file, bytes: s.bytes, url: pages.urlFor(s.file),
    tags: kind === 'carousel' ? handles.slideTags(table, s.gigs, s.spots) : [],   // no tags on Stories
  }));
  const caption = kind === 'carousel' ? handles.carouselCaption(table, picked) : null;

  if (local) {
    slides.forEach((s) => console.log(`${s.file} (${Math.round(s.bytes / 1024)} KB)`));
    if (caption) console.log('\nCaption:\n' + caption);
    return;
  }

  const gone = pages.prune(today);
  if (gone.length) summary(`Removed old image folders: ${gone.join(', ')}`);
  if (!live && event === 'schedule') pages.recordPosted(`dry-${key}`, { date: today, at: new Date().toISOString(), images: slides.length, ...(hookId ? { hook: hookId } : {}) });
  pages.commitAndPush(`${kind} images ${today}${live ? '' : ' (dry run)'}`);
  await pages.requestBuild();
  await pages.waitForUrls(slides);

  summary('\n### Images');
  slides.forEach((s) => summary(`- [${path.basename(s.file)}](${s.url}) ${Math.round(s.bytes / 1024)} KB${s.tags.length ? `, tags: ${s.tags.map((t) => '@' + t.username).join(' ')}` : ''}`));
  for (const g of shots.flatMap((s) => s.gigs)) console.log(`  ${g.iso} ${g.time || '--:--'}  ${g.n}  @ ${select.venueName(g.v)}`);
  if (caption) summary('\n### Caption\n```\n' + caption + '\n```');

  if (!live) {
    summary('\n### Would post (dry run, no call made)');
    if (kind === 'story') {
      summary(`- GET /{IG_USER_ID}/stories (already posted today?)\n- GET /{IG_USER_ID}/content_publishing_limit\n- POST /{IG_USER_ID}/media image_url=${slides[0].url} media_type=STORIES\n- poll status_code until FINISHED\n- POST /{IG_USER_ID}/media_publish`);
    } else {
      summary(`- GET /{IG_USER_ID}/media (already posted today?)\n- GET /{IG_USER_ID}/content_publishing_limit\n${slides.map((s) => `- POST /{IG_USER_ID}/media image_url=${s.url} is_carousel_item=true${s.tags.length ? ` user_tags=${JSON.stringify(s.tags)}` : ''}`).join('\n')}\n- poll each until FINISHED\n- POST /{IG_USER_ID}/media media_type=CAROUSEL children=(${slides.length}) caption=(above)\n- poll status_code until FINISHED\n- POST /{IG_USER_ID}/media_publish`);
    }
    summary(process.env.FB_POSTING_ENABLED === 'true'
      ? (kind === 'story'
        ? '- Facebook: POST /{FB_PAGE_ID}/photos published=false, then POST /{FB_PAGE_ID}/photo_stories'
        : `- Facebook: ${slides.length} x POST /{FB_PAGE_ID}/photos published=false, then POST /{FB_PAGE_ID}/feed with the photos and this caption:\n\`\`\`\n${handles.facebookCaption(picked)}\n\`\`\``)
      : '- Facebook: off (FB_POSTING_ENABLED is not "true")');
    if (kind === 'carousel') {
      summary(process.env.TIKTOK_UPLOAD_ENABLED === 'true'
        ? `- TikTok: POST /v2/oauth/token/ (refresh; the new refresh token saved to the TIKTOK_REFRESH_TOKEN secret), then POST /v2/post/publish/content/init/ media_type=PHOTO post_mode=MEDIA_UPLOAD with the ${slides.length} photos and the Facebook caption, then poll /v2/post/publish/status/fetch/ until it is in the TikTok inbox`
        : '- TikTok: off (TIKTOK_UPLOAD_ENABLED is not "true")');
    }
    return;
  }

  const id = kind === 'story' ? await api.postStory(slides[0].url) : await api.postCarousel(slides, caption);
  summary(`\n**Published: ${id}**`);
  pages.recordPosted(key, { date: today, id, at: new Date().toISOString(), ...(hookId ? { hook: hookId } : {}) });
  // if this push fails the job fails (an email), but a re-run is still stopped by the check of the account itself
  pages.commitAndPush(`${kind} posted ${today}`);

  await facebook({ kind, slides, picked, key, today });
  await tiktok({ kind, slides, picked, key, today });
}

/**
 * After Instagram: the same images to the Facebook Page, when FB_POSTING_ENABLED is "true". A Facebook failure is a
 * warning, never a failed run: Instagram has already gone out and must not be posted again.
 */
async function facebook({ kind, slides, picked, key, today, env = process.env, makeClient = fb.client, posted = readPosted(), record = pages.recordPosted, push = pages.commitAndPush }) {
  if (!fb.isFbLive({ igLive: true, enabled: env.FB_POSTING_ENABLED })) {
    summary('Facebook: off (repo variable FB_POSTING_ENABLED is not "true").');
    return null;
  }
  const fbKey = `fb-${key}`;
  if (posted[fbKey]) { summary(`Facebook: already posted (${fbKey}).`); return null; }
  try {
    const api = makeClient({ token: env.FB_PAGE_TOKEN || env.IG_PAGE_TOKEN, pageId: env.FB_PAGE_ID });
    const id = kind === 'story'
      ? await api.postStory(slides[0].url)
      : await api.postAlbum(slides.map((s) => s.url), handles.facebookCaption(picked));
    summary(`**Facebook published: ${id}**`);
    record(fbKey, { date: today, id, at: new Date().toISOString() });
    try { push(`facebook ${kind} posted ${today}`); } catch (e) { console.log(`::warning::posted.json push failed after Facebook posted: ${e.message}`); }
    return id;
  } catch (e) {
    console.log(`::warning::Facebook ${kind} not posted (Instagram did go out): ${e.message}`);
    summary(`Facebook: NOT posted. ${e.message}`);
    return null;
  }
}

/**
 * After Instagram (and Facebook): the carousel images to TikTok as a draft in the account's inbox, when
 * TIKTOK_UPLOAD_ENABLED is "true". The owner taps Post in the app. A TikTok failure is a warning, never a failed run.
 * Everything that can stop it is checked BEFORE the token refresh, because a refresh uses up the stored refresh token.
 */
async function tiktok({ kind, slides, picked, key, today, env = process.env, makeClient = tt.client, saveToken = tt.saveRefreshToken,
  posted = readPosted(), record = pages.recordPosted, push = pages.commitAndPush }) {
  if (kind !== 'carousel') return null;
  if (!tt.isTtLive({ igLive: true, enabled: env.TIKTOK_UPLOAD_ENABLED })) {
    summary('TikTok: off (repo variable TIKTOK_UPLOAD_ENABLED is not "true").');
    return null;
  }
  const ttKey = `tt-${key}`;
  if (posted[ttKey]) { summary(`TikTok: already sent (${ttKey}).`); return null; }
  const warn = (m) => { console.log(`::warning::TikTok: ${m}`); summary(`TikTok: ${m}`); };
  const urls = slides.map((s) => s.url);
  if (!env.TIKTOK_SECRET_WRITER || !env.GITHUB_REPOSITORY) {
    warn('NOT sent (Instagram did go out): the secret TIKTOK_SECRET_WRITER is missing, so the new refresh token could not be saved. Nothing was used up.');
    return null;
  }
  if (!urls.length || urls.length > tt.MAX_PHOTOS || urls.some((u) => !/^https:\/\/.+\.jpe?g$/i.test(u))) {
    warn(`NOT sent (Instagram did go out): TikTok takes 1 to ${tt.MAX_PHOTOS} https JPEG photos; this carousel has ${urls.length}.`);
    return null;
  }

  let api;
  let tokens;
  try {
    api = makeClient({ clientKey: env.TIKTOK_CLIENT_KEY, clientSecret: env.TIKTOK_CLIENT_SECRET, refreshToken: env.TIKTOK_REFRESH_TOKEN });
    tokens = await api.refresh();
  } catch (e) {
    warn(`NOT sent (Instagram did go out): ${e.message}. If the refresh token is no longer valid, run the sign-in again (README, TikTok).`);
    return null;
  }
  try {
    await saveToken({ token: tokens.refreshToken, repo: env.GITHUB_REPOSITORY, writer: env.TIKTOK_SECRET_WRITER });
  } catch (e) {
    // the old refresh token stopped working at the refresh: this week's draft still goes, but next week's needs a new sign-in
    warn(`${e.message}. The stored refresh token no longer works: run the sign-in again before next Saturday (README, TikTok). This week's draft is still sent.`);
  }

  let id;
  try {
    id = await api.postPhotos(tokens.accessToken, urls, { description: handles.facebookCaption(picked) });
  } catch (e) {
    warn(`NOT sent (Instagram did go out): ${e.message}`);
    return null;
  }
  let st;
  try { st = await api.waitForInbox(tokens.accessToken, id); } catch (e) { st = { status: 'UNKNOWN', reason: e.message }; }
  // recorded once TikTok has taken the upload, whatever the status says, so it is never sent twice
  record(ttKey, { date: today, id, status: st.status, at: new Date().toISOString() });
  try { push(`tiktok draft sent ${today}`); } catch (e) { console.log(`::warning::posted.json push failed after the TikTok draft: ${e.message}`); }
  if (st.status === 'FAILED') warn(`the draft FAILED at TikTok (${st.reason || 'no reason given'}); publish_id ${id}.`);
  else if (st.status === 'SEND_TO_USER_INBOX' || st.status === 'PUBLISH_COMPLETE') summary(`**TikTok draft sent: ${id}** (in the TikTok inbox: open the app and tap Post).`);
  else warn(`draft sent (${id}) but not yet confirmed in the inbox (status ${st.status}${st.reason ? ', ' + st.reason : ''}); check the TikTok app.`);
  return id;
}

/** The same image with the chosen acts, then one fewer, down to FEWEST, for when the wrapped text does not fit. */
function variants(p, html) {
  const out = [];
  for (let n = p.gigs.length; n >= Math.min(FEWEST, p.gigs.length); n--) {
    const pick = n === p.gigs.length ? p.gigs : select.pickFair(p.all, n, p.date);
    out.push({ html: html({ ...p, gigs: pick }), gigs: pick });
  }
  out.push({ ...out[0], oneLine: true });   // last resort: all the acts, each name on one line ending in "…"
  return out;
}

/**
 * The Story's tries: as variants(), then fewer acts on one line each. Its footer sits 400px up, clear of the reply bar,
 * so 8 one-line names no longer fit; 7 or 6 do. With a headline other than "Tonight in Dublin", all of that again with
 * "Tonight in Dublin" last, so a hook can never stop the Story.
 */
function storyVariants(p, title = hooks.DEFAULT) {
  const tries = (t) => {
    const out = variants(p, (q) => render.storyHtml({ ...q, title: t })).map((v) => ({ ...v, title: t }));
    return out.concat(out.slice(1, -1).map((v) => ({ ...v, oneLine: true })));
  };
  return title === hooks.DEFAULT ? tries(title) : tries(title).concat(tries(hooks.DEFAULT));
}

/** Every act list the Story might show (the same picks as variants()), so a data-based hook is checked against each. */
function storyPicks(p) {
  const out = [];
  for (let n = p.gigs.length; n >= Math.min(FEWEST, p.gigs.length); n--) out.push(n === p.gigs.length ? p.gigs : select.pickFair(p.all, n, p.date));
  return out;
}

function reportOdd(odd) {
  if (!odd.length) return;
  summary(`\n### Venue names to check (add them to social/venues.json, mapped to themselves if they are right)`);
  odd.forEach((o) => summary(`- ${o.name} (${o.why})`));
}

function start(kind) {
  const ts = [process.env.IG_PAGE_TOKEN, process.env.FB_PAGE_TOKEN, process.env.TIKTOK_CLIENT_SECRET, process.env.TIKTOK_REFRESH_TOKEN, process.env.TIKTOK_SECRET_WRITER].filter(Boolean);
  for (const t of ts) console.log(`::add-mask::${t}`);
  main(kind).catch((e) => {
    let msg = e && e.stack ? e.stack : String(e);
    for (const t of ts) for (const f of [t, encodeURIComponent(t)]) msg = msg.split(f).join('***');
    console.error(`::error::${msg.split('\n')[0]}`);
    console.error(msg);
    process.exit(1);
  });
}

module.exports = { main, start, getGigs, args, storyVariants, storyPicks, facebook, tiktok };
