'use strict';
// Which gigs go on an image. Pure functions: no network, no clock unless one is passed in.

const SKIP_GENRES = new Set(['theatre', 'comedy', 'panto']);
const SKIP_STATUS = new Set(['cancelled', 'postponed', 'offsale']);   // offsale = sold out or off sale; a rescheduled gig is on, on its new date
const TZ = 'Europe/Dublin';

/** Dublin calendar date (YYYY-MM-DD), hour (0-23) and weekday (Mon..Sun) for an instant. */
function dublinNow(when = new Date()) {
  const parts = {};
  for (const p of new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23',
  }).formatToParts(when)) parts[p.type] = p.value;
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), minute: Number(parts.minute), weekday: parts.weekday };
}

/** YYYY-MM-DD plus n days (calendar arithmetic, no time zone involved). */
function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

/** 0 = Monday .. 6 = Sunday for a YYYY-MM-DD. */
function weekdayIndex(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** The Monday after a date (on a Monday: the following Monday, a week on). The carousel covers that week. */
function nextMonday(iso) {
  return addDays(iso, 7 - weekdayIndex(iso));
}

/** Monday to Sunday of the week starting on a Monday. */
function weekDates(monday) {
  if (weekdayIndex(monday) !== 0) throw new Error(`${monday} is not a Monday`);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** ISO 8601 week number (1..53) of a date. */
function isoWeek(iso) {
  const thursday = addDays(iso, 3 - weekdayIndex(iso));   // the ISO year is the year of the week's Thursday
  const jan1 = thursday.slice(0, 4) + '-01-01';
  const days = (Date.parse(thursday + 'T00:00:00Z') - Date.parse(jan1 + 'T00:00:00Z')) / 86400000;
  return Math.floor(days / 7) + 1;
}

function showable(g) {
  if (!g || typeof g.n !== 'string' || !g.n.trim() || typeof g.v !== 'string' || !g.v.trim()) return false;
  if (g.status && SKIP_STATUS.has(String(g.status).toLowerCase())) return false;
  const genres = Array.isArray(g.genres) ? g.genres.map((x) => String(x).toLowerCase()) : [];
  return !genres.some((x) => SKIP_GENRES.has(x));
}

/** "Whelan's, Dublin" -> "Whelan's". The list is all Dublin, so the town adds nothing. */
function venueName(v) {
  return String(v).replace(/,\s*(co\.?\s*)?dublin(\s*\d+)?$/i, '').trim();
}

/**
 * Emoji, flags, skin tones, keycaps and tag characters would draw as boxes on the runner (no colour emoji font):
 * they are left out, with any separator they leave dangling at the end.
 */
function clean(s) {
  return String(s ?? '')
    .replace(/\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|[\uFE0F\u200D\u20E3]|[\u{E0020}-\u{E007F}]/gu, '')
    .replace(/\s+/g, ' ').replace(/[\s\-–—|,:]+$/, '').trim();
}

const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
/** Sort key for a time: before 05:00 counts as after midnight (late shows), no time sorts last. */
function timeKey(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t || '');
  if (!m) return '99:99';
  const h = Number(m[1]) < 5 ? Number(m[1]) + 24 : Number(m[1]);
  return String(h).padStart(2, '0') + ':' + m[2];
}
const byTime = (a, b) => timeKey(a.time).localeCompare(timeKey(b.time)) || a.n.localeCompare(b.n);

/** A small stable hash, so the venue order changes from night to night but is the same on every run. */
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** All showable gigs on a date, one per act+venue (the earliest timed one), sorted by time then act. */
function gigsOn(gigs, date) {
  const seen = new Set(), out = [];
  for (const g of gigs.filter((x) => x.iso === date && showable(x)).sort(byTime)) {
    const key = fold(g.n) + '|' + fold(venueName(g.v));
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(g);
  }
  return out;
}

/**
 * Up to max gigs with a fair mix of venues: round-robin, one per venue per round. The venue order is a stable
 * shuffle seeded by the date, so no venue is always first (or always left out). A venue appears twice only when
 * there are fewer venues than places. rank (venue key -> number, lower first) orders the venues before the shuffle,
 * e.g. large venues first. Result sorted by time.
 */
function pickFair(list, max, seed = '', rank = () => 0) {
  const byVenue = new Map();
  for (const g of list) {
    const k = fold(venueName(g.v));
    if (!byVenue.has(k)) byVenue.set(k, []);
    byVenue.get(k).push(g);
  }
  const queues = [...byVenue.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || hash(seed + a[0]) - hash(seed + b[0])).map((e) => e[1]);
  const picked = [];
  for (let round = 0; picked.length < max; round++) {
    let took = false;
    for (const q of queues) {
      if (picked.length >= max) break;
      if (q[round]) { picked.push(q[round]); took = true; }
    }
    if (!took) break;
  }
  return picked.sort(byTime);
}

function countVenues(list) {
  return new Set(list.map((g) => fold(venueName(g.v)))).size;
}

const SIZE_RANK = { large: 0, medium: 1, small: 2 };
const VENUE_SIZES = require('path').join(__dirname, '..', 'social', 'venue-sizes.json');

/** venue-sizes.json -> Map of folded venue name -> 'large' | 'medium'. Missing or broken file: every venue is small. */
function loadSizes(file = VENUE_SIZES) {
  const out = new Map();
  let j;
  try { j = JSON.parse(require('fs').readFileSync(file, 'utf8')); } catch { return out; }
  for (const size of ['large', 'medium']) for (const v of Array.isArray(j[size]) ? j[size] : []) out.set(fold(v), size);
  return out;
}
const sizeOf = (sizes, g) => sizes.get(fold(venueName(g.v))) || 'small';

/**
 * Tonight's Story: up to 6 main rows, one per venue, large venues first, then medium, then small (round-robin within
 * each size, the order seeded by the date). `sizes` is passed on for the small print.
 * null when fewer than minGigs gigs are on.
 */
function storyPick(gigs, date, { max = 6, minGigs = 3, sizes = new Map() } = {}) {
  const all = gigsOn(gigs, date);
  if (all.length < minGigs) return null;
  const rank = (key) => SIZE_RANK[sizes.get(key) || 'small'];
  return { date, total: all.length, venues: countVenues(all), all, sizes, gigs: pickFair(all, max, date, rank) };
}

/**
 * The Story's small print: up to n of the gigs not in the main rows. Small venues first, then medium, then large,
 * each in start-time order; the chosen ones are then shown in start-time order. (story.all is in time order.)
 */
function smallPick(story, n) {
  const shown = new Set(story.gigs);
  const sizes = story.sizes || new Map();
  const rest = (story.all || story.gigs).filter((g) => !shown.has(g));
  const chosen = new Set(['small', 'medium', 'large'].flatMap((size) => rest.filter((g) => sizeOf(sizes, g) === size)).slice(0, n));
  return rest.filter((g) => chosen.has(g));
}

/**
 * The carousel for the Monday-to-Sunday week after today: one night per date that has gigs. The cover and any
 * extra slides (the tip) count towards maxSlides; when there is no room, the last nights are left out.
 */
function weekPick(gigs, today, { perNight = 8, maxSlides = 10, extraSlides = 0 } = {}) {
  const monday = nextMonday(today);
  const dates = weekDates(monday);
  const nights = [];
  let total = 0;
  const venues = new Set();
  for (const date of dates) {
    const all = gigsOn(gigs, date);
    if (!all.length) continue;
    total += all.length;
    all.forEach((g) => venues.add(fold(venueName(g.v))));
    if (nights.length < maxSlides - 1 - extraSlides) nights.push({ date, total: all.length, all, gigs: pickFair(all, perNight, date) });
  }
  return { from: monday, to: dates[6], total, venues: venues.size, nights };
}

/** The published file must be recent: an old one means the nightly has stopped, and the post would be wrong. */
function checkFresh(data, today, maxDays = 2) {
  if (!data || !Array.isArray(data.gigs)) throw new Error('gigs.json has no gig list');
  const fetched = String(data.fetched || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fetched)) throw new Error('gigs.json has no fetched date');
  if (fetched < addDays(today, -maxDays)) throw new Error(`gigs.json was last fetched on ${fetched}, more than ${maxDays} days ago`);
}

/** Was gigs.json made today? Its `fetched` is the Dublin date of the nightly run that wrote it. */
function freshToday(data, today) {
  return !!data && String(data.fetched || '').slice(0, 10) === today;
}

module.exports = { clean, checkFresh, freshToday, timeKey, dublinNow, addDays, weekdayIndex, weekDates, nextMonday, isoWeek, showable, venueName, gigsOn, pickFair, storyPick, smallPick, loadSizes, sizeOf, weekPick, fold, TZ };
