'use strict';
// Display names: venue clean-up from social/venues.json, and act titles without repeated venue/date/tour tails.
const fs = require('fs');
const path = require('path');
const { fold, venueName, clean } = require('./select');

const VENUES_FILE = path.join(__dirname, '..', 'social', 'venues.json');

/** Map of folded raw name -> display name. Keys starting with "_" are notes. */
function loadVenues(file = VENUES_FILE) {
  const raw = (fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8'))) || {};
  const map = new Map();
  for (const [from, to] of Object.entries(raw.names || {})) {
    if (from.startsWith('_')) continue;
    if (typeof to !== 'string' || !to.trim()) throw new Error(`venues.json: "${from}" needs a display name`);
    if (map.has(fold(from))) throw new Error(`venues.json: "${from}" is listed twice`);
    map.set(fold(from), to.trim());
  }
  return map;
}

/** "3Olympia Theatre, Dublin" -> "Olympia Theatre" when listed; otherwise the name without ", Dublin". */
function displayVenue(map, v) {
  const plain = venueName(v);
  return map.get(fold(plain)) || map.get(fold(v)) || plain;
}

const SPONSOR = /^(bord g[aá]is( energy)?|vodafone|heineken|guinness|sse( airtricity)?|aviva|bulmers|jameson|lidl|aib|bank of ireland|eir|three|ticketmaster|budweiser|red bull)\b/i;
/** Why a venue name looks odd (leading digits, ALL CAPS, sponsor prefix), or null. */
function oddVenue(raw) {
  const name = String(raw).trim();
  const letters = name.replace(/[^\p{L}]/gu, '');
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

// A date: a full month or weekday name, a short month/weekday next to a day number, a dd/mm date or a year.
const FULL = 'january|february|march|april|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday';
const SHORT = 'jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun';
const DATE_WORD = new RegExp(
  `\\b(${FULL})\\b|\\b(${SHORT})\\.?\\s+\\d{1,2}(st|nd|rd|th)?\\b|\\b\\d{1,2}(st|nd|rd|th)?\\s+(${SHORT}|${FULL})\\b|\\b\\d{1,2}[/.]\\d{1,2}([/.]\\d{2,4})?\\b|\\b20\\d\\d\\b`, 'i');
const LIVE_TOUR = /\b(live|tour)\b/i;
// "Doors 7:30pm", "Doors open at 8pm", "(Doors: 19.30)", "Doors @ 730pm": needs am/pm or a clock time, so "The Doors 2026" stays
const DOORS = /\s*[-–—|,(]?\s*\bdoors\b\s*(open\s*)?(at\s*|@\s*|:\s*|-\s*)?(\d{1,2}([:.]?\d{2})?\s*(am|pm)|\d{1,2}[:.]\d{2})\s*\)?\s*$/i;
const TAIL = /^(.*\S)\s+[-–—|]\s+(\S.*)$/;   // the last " - " / " | ": hyphens inside words (Mid-May) are not separators

/** Does a title's tail only repeat the venue, a date or month, or say "Live"/"Tour"? */
const words = (s) => fold(s).replace(/['’]/g, '').replace(/[^a-z0-9 ]/g, ' ').split(' ').filter((w) => w && w !== 'the');
const inside = (small, big) => big.some((_, i) => small.every((w, j) => big[i + j] === w));
function repeatsTail(seg, venues) {
  if (DATE_WORD.test(seg) || LIVE_TOUR.test(seg)) return true;
  const s = words(seg);
  if (!s.length) return false;
  // whole words only, and the tail must be most of the venue's name (so "Club" alone does not count)
  return venues.some((v) => {
    const f = words(v);
    if (!f.length) return false;
    return inside(f, s) || (inside(s, f) && s.length / f.length >= 0.6 && s.join(' ').length >= 4);
  });
}

/** The act title to show: trailing " - <text>" / " | <text>" parts dropped while they repeat venue, date or Live/Tour. */
function displayTitle(n, venues = []) {
  let t = clean(n);
  for (;;) {   // door times are on the listing, not the image
    const before = t;
    t = t.replace(DOORS, '').trim() || t;
    const m = TAIL.exec(t);
    if (m && repeatsTail(m[2], venues)) t = m[1].trim();
    if (t === before) return t;
  }
}

/** The title without "with guests X" / "with special guest X": used only when the title will not fit on 2 lines. */
function shortTitle(title) {
  const t = String(title ?? '').trim();
  const s = t.replace(/\s*[,(\-–—]?\s*\bwith\s+(very\s+)?(special\s+)?guests?\b.*$/i, '').replace(/[\s\-–—|,:(]+$/, '').trim();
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
