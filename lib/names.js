'use strict';
// Display names: venue clean-up from social/venues.json, and act titles without repeated venue/date/tour tails.
const fs = require('fs');
const path = require('path');
const { fold, venueName } = require('./select');

const VENUES_FILE = path.join(__dirname, '..', 'social', 'venues.json');

/** Map of folded raw name -> display name. Keys starting with "_" are notes. */
function loadVenues(file = VENUES_FILE) {
  const raw = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const map = new Map();
  for (const [from, to] of Object.entries(raw.names || {})) {
    if (from.startsWith('_')) continue;
    if (typeof to !== 'string' || !to.trim()) throw new Error(`venues.json: "${from}" needs a display name`);
    map.set(fold(from), to.trim());
  }
  return map;
}

/** "3Olympia Theatre, Dublin" -> "Olympia Theatre" when listed; otherwise the name without ", Dublin". */
function displayVenue(map, v) {
  const plain = venueName(v);
  return map.get(fold(plain)) || map.get(fold(v)) || plain;
}

const SPONSOR = /^(3|bord g[aá]is( energy)?|vodafone|heineken|guinness|sse( airtricity)?|aviva|bulmers|jameson|lidl|aib|bank of ireland|eir|three|ticketmaster|budweiser|red bull)\b/i;
/** Why a venue name looks odd (leading digits, ALL CAPS, sponsor prefix), or null. */
function oddVenue(name) {
  const letters = name.replace(/[^A-Za-zÀ-ÿ]/g, '');
  if (/^\d/.test(name)) return 'leading digits';
  if (letters.length >= 4 && letters === letters.toUpperCase()) return 'ALL CAPS';
  if (SPONSOR.test(name)) return 'sponsor prefix';
  return null;
}

/** Odd-looking venue names in the list that venues.json does not cover yet, with the reason. */
function oddVenues(map, gigs) {
  const out = new Map();
  for (const g of gigs) {
    const plain = venueName(g.v);
    if (map.has(fold(plain)) || map.has(fold(g.v))) continue;
    const why = oddVenue(plain);
    if (why && !out.has(plain)) out.set(plain, why);
  }
  return [...out].map(([name, why]) => ({ name, why })).sort((a, b) => a.name.localeCompare(b.name));
}

const MONTHS = 'jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?';
const DAYS = 'mon(day)?|tue(s(day)?)?|wed(nesday)?|thu(r(s(day)?)?)?|fri(day)?|sat(urday)?|sun(day)?';
const DATE_WORD = new RegExp(`\\b(${MONTHS}|${DAYS})\\b|\\b\\d{1,2}(st|nd|rd|th)\\b|\\b\\d{1,2}[/.]\\d{1,2}\\b|\\b20\\d\\d\\b`, 'i');
const LIVE_TOUR = /\b(live|tour)\b/i;
const DOORS = /\s*[-–—|,]?\s*\bdoors?\s*(open\s*)?(at\s*)?\d{1,2}([:.]?\d{2})?\s*(am|pm)?\s*$/i;
const TAIL = /^(.*\S)\s+[-–—|]\s+([^-–—|]+)$/;

/** Does a title's tail only repeat the venue, a date or month, or say "Live"/"Tour"? */
function repeatsTail(seg, venues) {
  if (DATE_WORD.test(seg) || LIVE_TOUR.test(seg)) return true;
  const s = fold(seg).replace(/[^a-z0-9 ]/g, '').trim();
  if (s.length < 4) return false;
  return venues.some((v) => { const f = fold(v).replace(/[^a-z0-9 ]/g, '').trim(); return f.length >= 4 && (f.includes(s) || s.includes(f)); });
}

/** The act title to show: trailing " - <text>" / " | <text>" parts dropped while they repeat venue, date or Live/Tour. */
function displayTitle(n, venues = []) {
  let t = String(n).replace(/\s+/g, ' ').trim();
  t = t.replace(DOORS, '').trim() || t;   // "... Doors 730pm": door times are on the listing, not the image
  for (let m = TAIL.exec(t); m && repeatsTail(m[2], venues); m = TAIL.exec(t)) t = m[1].trim();
  return t;
}

/** The title without "with guests X" / "with special guest X": used only when the title will not fit on 2 lines. */
function shortTitle(t) {
  const s = t.replace(/\s+with\s+(special\s+)?guests?\b.*$/i, '').trim();
  return s && s !== t ? s : null;
}

/** Copies of the gigs with display venue and title (the originals are left alone). */
function forDisplay(map, gigs) {
  return gigs.map((g) => {
    const v = displayVenue(map, g.v);
    const title = displayTitle(g.n, [v, venueName(g.v)]);
    return { ...g, v, title, short: shortTitle(title) };
  });
}

module.exports = { loadVenues, displayVenue, oddVenue, oddVenues, displayTitle, shortTitle, forDisplay, VENUES_FILE };
