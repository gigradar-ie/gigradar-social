'use strict';
// Should this run go ahead? Cheap (no browser, no network), so the workflow asks it before installing anything.
const fs = require('fs');
const path = require('path');
const { dublinNow, nextMonday } = require('./select');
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

module.exports = { decide, keyFor, WINDOWS, readPosted, POSTED };
