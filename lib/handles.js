'use strict';
// Verified Instagram handles (social/handles.json, kept by hand) and the captions built from them.
const fs = require('fs');
const { fold, venueName } = require('./select');
const { rangeLabel } = require('./render');

const HANDLE = /^@?([A-Za-z0-9._]{1,30})$/;
const HASHTAGS = '#DublinGigs #LiveMusicDublin #Dublin';
const MAX_CAPTION = 2200;
const MAX_TAGS_PER_SLIDE = 20;
const MAX_MENTIONS = 20;

/** Reads the file; "_examples" and any key starting with "_" are ignored. A bad handle stops the run. */
function loadHandles(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const table = { acts: new Map(), venues: new Map() };
  for (const kind of ['acts', 'venues']) {
    for (const [name, handle] of Object.entries(raw[kind] || {})) {
      if (name.startsWith('_')) continue;
      const m = HANDLE.exec(String(handle).trim());
      if (!m) throw new Error(`handles.json: "${handle}" for "${name}" is not a valid Instagram handle`);
      table[kind].set(fold(name), m[1]);
    }
  }
  return table;
}

/** Exact match on the whole name only (case and accents ignored). Never a guess. */
const actHandle = (table, g) => table.acts.get(fold(g.n)) || null;
const venueHandle = (table, g) => table.venues.get(fold(venueName(g.v))) || table.venues.get(fold(g.v)) || null;

/** user_tags for one slide: the act's and the venue's text positions, where a handle exists. */
function slideTags(table, gigs, spots) {
  const tags = [], seen = new Set();
  gigs.forEach((g, i) => {
    for (const [h, spot] of [[actHandle(table, g), spots.acts[i]], [venueHandle(table, g), spots.venues[i]]]) {
      if (!h || !spot || seen.has(h) || tags.length >= MAX_TAGS_PER_SLIDE) continue;
      seen.add(h);
      tags.push({ username: h, x: spot.x, y: spot.y });
    }
  });
  return tags;
}

function mentionLine(table, gigs) {
  const hs = [];
  for (const g of gigs) for (const h of [actHandle(table, g), venueHandle(table, g)]) if (h && !hs.includes(h)) hs.push(h);
  return hs.slice(0, MAX_MENTIONS).map((h) => '@' + h).join(' ');   // in the order the gigs appear
}

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** The first line of every carousel caption: "26 gigs in Dublin, Mon 21 – Sun 27 Dec, across 10 venues. ..." */
function openingLine(week) {
  return `${count(week.total, 'gig')} in Dublin, ${rangeLabel(week.from, week.to)}, across ${count(week.venues, 'venue')}. A few picks for each night.`;
}

function carouselCaption(table, week) {
  const gigs = week.nights.flatMap((n) => n.gigs);
  const lines = [
    openingLine(week),
    mentionLine(table, gigs),
    'Full listings: gigradar.ie',
    HASHTAGS,
  ].filter(Boolean);
  let text = lines.join('\n\n');
  if (text.length > MAX_CAPTION) {       // drop handles first: the rest is short
    text = [lines[0], 'Full listings: gigradar.ie', HASHTAGS].join('\n\n');
  }
  return text;
}

/** Facebook: the same caption without the @handles line (Instagram handles mean nothing on Facebook). */
function facebookCaption(week) {
  return [
    openingLine(week),
    'Full listings: gigradar.ie',
    HASHTAGS,
  ].join('\n\n');
}

module.exports = { facebookCaption, loadHandles, actHandle, venueHandle, slideTags, carouselCaption, mentionLine, HASHTAGS, MAX_CAPTION };
