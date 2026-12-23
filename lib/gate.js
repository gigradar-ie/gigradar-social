'use strict';
// Should this run go ahead? Cheap (no browser, no network), so the workflow asks it before installing anything.
const fs = require('fs');
const path = require('path');
const { dublinNow, nextMonday, addDays } = require('./select');
const { isLive } = require('./ig');

const after = (n, h, m) => n.hour > h || (n.hour === h && n.minute >= m);
const WINDOWS = {
  story: (n) => n.hour === 8,                                             // 08:00-08:59 Dublin: the 08:07, 08:23, 08:41 and 08:53 tries
  carousel: (n) => n.weekday === 'Sat' && after(n, 10, 15) && n.hour <= 15, // Saturday from 10:15 Dublin until 15:59
};

/** posted.json key: the Story is one a day; the carousel is one per covered week, named by its Monday. */
const keyFor = (kind, today) => (kind === 'carousel' ? `carousel:${nextMonday(today)}` : `story:${today}`);

const POSTED = path.join(__dirname, '..', 'social', 'posted.json');
const readPosted = () => (fs.existsSync(POSTED) ? JSON.parse(fs.readFileSync(POSTED, 'utf8')) : {});

/** { go, live, today, now, key, reason } for a run of kind 'story' or 'carousel'. Manual runs skip the window check. */
function decide(kind, { when = new Date(), env = process.env, posted = readPosted() } = {}) {
  const now = dublinNow(when);
  const today = now.date;
  const event = env.GITHUB_EVENT_NAME || 'local';
  const live = isLive({ enabled: env.IG_POSTING_ENABLED, event, dryRunInput: env.DRY_RUN_INPUT });
  const key = keyFor(kind, today);
  const base = { live, today, now, key };
  if (event === 'schedule' && !WINDOWS[kind](now)) {
    return { ...base, go: false, reason: 'Outside the posting window for a scheduled run (the other cron covers the clock change): nothing to do.' };
  }
  if (live && posted[key]) return { ...base, go: false, reason: `Already posted (${key}, ${posted[key].id}): stopping.` };
  if (!live && event === 'schedule' && (posted[`dry-${key}`] || posted[key])) return { ...base, go: false, reason: `Scheduled dry run already made (${key}): stopping.` };
  return { ...base, go: true, reason: '' };
}

/**
 * When the first image of this kind in the folders dated `since` to `today` was made, or null if there is none.
 * Every live run commits its images before it posts, so with none, no earlier run got as far as posting.
 * The folder is a Dublin date but the HHMMSS in the file name is UTC: in summer 00:00-00:59 Dublin is 23:xx UTC the day before.
 */
function firstImageAt(kind, since, today, social = path.dirname(POSTED)) {
  let first = null;
  for (let day = since; day <= today; day = addDays(day, 1)) {
    const dir = path.join(social, day);
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      const m = /^(story|carousel)-(\d{2})(\d{2})(\d{2})(?:-\d+)?\.jpg$/.exec(f);
      if (!m || m[1] !== kind) continue;
      const at = (d) => new Date(`${d}T${m[2]}:${m[3]}:${m[4]}Z`);
      const same = at(day), made = dublinNow(same).date === day ? same : at(addDays(day, -1));
      if (!first || made < first) first = made;
    }
  }
  return first;
}

/**
 * Did an earlier run post this but fail to save posted.json? Instagram is asked only when an earlier run left images,
 * and only posts made after them count, so a Story or carousel shared by hand before that never blocks ours.
 */
async function alreadyOut({ api, kind, today, since, social }) {
  const first = firstImageAt(kind, since, today, social);
  return first ? api.postedToday(kind, today, since, first) : false;
}

module.exports = { firstImageAt, alreadyOut, decide, keyFor, WINDOWS, readPosted, POSTED };
