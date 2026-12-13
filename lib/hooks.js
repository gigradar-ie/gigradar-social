'use strict';
// The Story's headline: one a day from social/hooks.json (kept by hand), picked from the date so a re-run picks the same.
const fs = require('fs');
const path = require('path');
const { weekdayIndex, addDays } = require('./select');

const DEFAULT = 'Tonight in Dublin';
const FILE = path.join(__dirname, '..', 'social', 'hooks.json');
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MAX_LEN = 22;   // as long as "Trad tonight in Dublin"; anything that still does not fit falls back to DEFAULT
const NEEDS = {
  free: (g) => g.price === 0,
  trad: (g) => Array.isArray(g.genres) && g.genres.some((x) => String(x).toLowerCase() === 'trad'),
};

const fill = (text, date) => text.replace('{day}', DAY_NAMES[weekdayIndex(date)]);

/** The valid hooks in the file, or [] (with a warning) when it is missing or broken. Bad entries are left out. */
function loadHooks(file = FILE, warn = (m) => console.warn(`::warning::${m}`)) {
  let raw;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    warn(`social/hooks.json could not be read (${e.code || e.message}): the Story uses "${DEFAULT}".`);
    return [];
  }
  const list = raw && Array.isArray(raw.hooks) ? raw.hooks : null;
  if (!list) { warn(`social/hooks.json has no "hooks" list: the Story uses "${DEFAULT}".`); return []; }
  const ok = [];
  for (const h of list) {
    const why = problem(h);
    if (why) warn(`social/hooks.json: left out ${JSON.stringify(h)} (${why}).`);
    else ok.push({ text: h.text.trim(), days: h.days || null, needs: h.needs || null });
  }
  if (!ok.length) warn(`social/hooks.json has no usable hooks: the Story uses "${DEFAULT}".`);
  return ok;
}

function problem(h) {
  if (!h || typeof h.text !== 'string' || !h.text.trim()) return 'no text';
  if (Math.max(...DAY_NAMES.map((d) => h.text.trim().replace('{day}', d).length)) > MAX_LEN) return `longer than ${MAX_LEN} characters`;
  if (/[{}]/.test(h.text.replace('{day}', ''))) return 'only {day} may be filled in';
  if (h.days != null && (!Array.isArray(h.days) || !h.days.length || !h.days.every((d) => DAYS.includes(d)))) return 'days must be a list of Mon..Sun';
  if (h.needs != null) {
    if (typeof h.needs !== 'object' || Array.isArray(h.needs) || !Object.keys(h.needs).length) return 'needs must be like {"free": 2}';
    for (const [k, n] of Object.entries(h.needs)) {
      if (!NEEDS[k]) return `unknown need "${k}" (free or trad)`;
      if (!Number.isInteger(n) || n < 1) return `needs.${k} must be a whole number from 1`;
    }
  }
  return null;
}

/** FNV-1a: a fixed number from the date, the same on every run. */
function hash(s) {
  let h = 0x811c9dc5;
  for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h;
}

/**
 * Today's hook: { id, text }. id is the hook as written ("{day}'s sorted"), so "Monday's sorted" and "Tuesday's sorted"
 * count as the same hook. A hook qualifies when its days include today, its needs are met by EVERY act list the Story
 * might show (shown: e.g. the 8, 7 and 6 picks; a free-gigs headline never sits over a list without them), and it is
 * not yesterday's (previous: yesterday's id). With nothing left, DEFAULT.
 */
function pickHook({ hooks, date, shown, previous = null }) {
  const day = DAYS[weekdayIndex(date)];
  const meets = (h) => !h.needs || shown.every((gigs) => Object.entries(h.needs).every(([k, n]) => gigs.filter(NEEDS[k]).length >= n));
  const ok = hooks.filter((h) => (!h.days || h.days.includes(day)) && meets(h) && h.text !== previous);
  if (!ok.length) return { id: DEFAULT, text: DEFAULT };
  const h = ok[hash(date) % ok.length];
  return { id: h.text, text: fill(h.text, date) };
}

/** Yesterday's hook id from social/posted.json (the live record first, then a scheduled dry run's). */
function previousHook(posted, date) {
  const y = addDays(date, -1);
  const rec = posted[`story:${y}`] || posted[`dry-story:${y}`];
  return rec && typeof rec.hook === 'string' ? rec.hook : null;
}

module.exports = { DEFAULT, FILE, MAX_LEN, loadHooks, pickHook, previousHook, hash };
