'use strict';
// Should this run go ahead? Cheap (no browser, no network), so the workflow asks it before installing anything.
const fs = require('fs');
const path = require('path');
const { dublinNow } = require('./select');
const { isLive } = require('./ig');

const after = (n, h, m) => n.hour > h || (n.hour === h && n.minute >= m);
const WINDOWS = {
  story: (n) => after(n, 17, 15) && n.hour <= 20,                         // from 17:15 Dublin; a late cron still counts until 20:59
  carousel: (n) => n.weekday === 'Mon' && after(n, 9, 15) && n.hour <= 13, // Monday from 09:15 Dublin until 13:59
};

const POSTED = path.join(__dirname, '..', 'social', 'posted.json');
const readPosted = () => (fs.existsSync(POSTED) ? JSON.parse(fs.readFileSync(POSTED, 'utf8')) : {});

/** { go, live, today, now, reason } for a run of kind 'story' or 'carousel'. */
function decide(kind, { when = new Date(), env = process.env, posted = readPosted() } = {}) {
  const now = dublinNow(when);
  const today = now.date;
  const event = env.GITHUB_EVENT_NAME || 'local';
  const live = isLive({ enabled: env.IG_POSTING_ENABLED, event, dryRunInput: env.DRY_RUN_INPUT });
  const key = `${kind}:${today}`;
  const base = { live, today, now, key };
  if (event === 'schedule' && !WINDOWS[kind](now)) {
    return { ...base, go: false, reason: 'Outside the posting window for a scheduled run (the other cron covers the clock change): nothing to do.' };
  }
  if (live && posted[key]) return { ...base, go: false, reason: `Already posted today (${posted[key].id}): stopping.` };
  if (!live && event === 'schedule' && posted[`dry-${key}`]) return { ...base, go: false, reason: 'Scheduled dry run already made today: stopping.' };
  return { ...base, go: true, reason: '' };
}

module.exports = { decide, WINDOWS, readPosted, POSTED };
