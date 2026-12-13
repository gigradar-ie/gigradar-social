'use strict';
// The weekly carousel's tip slide: social/tips.json, one tip a week, in order and looping, with no stored state.
const fs = require('fs');
const path = require('path');
const { isoWeek, clean } = require('./select');

const TIPS = path.join(__dirname, '..', 'social', 'tips.json');
const MAX_LEN = 120;   // a tip longer than this would not fit the slide even at the smallest size: left out, with a warning

/**
 * The tips, as non-empty strings. A missing, empty or unreadable file gives [] (no tip slide) instead of failing
 * the post; warn() is told why when the file is there but cannot be used.
 */
function loadTips(file = TIPS, warn = (m) => console.log(`::warning::${m}`)) {
  if (!fs.existsSync(file)) return [];
  const name = path.basename(file);
  let text, data;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { warn(`${name} could not be read (${e.code || e.message}): no tip slide`); return []; }
  try { data = JSON.parse(text); } catch (e) { warn(`${name} is not valid JSON (${e.message}): no tip slide`); return []; }
  if (!data || !Array.isArray(data.tips)) { warn(`${name} has no "tips" list: no tip slide`); return []; }
  const out = [];
  for (const t of data.tips) {
    const tip = typeof t === 'string' ? clean(t) : '';   // what the slide will show (emoji and dangling dashes go)
    if (!tip) continue;
    if (tip.length > MAX_LEN) { warn(`${name}: a tip over ${MAX_LEN} characters was left out: "${tip.slice(0, 40)}…"`); continue; }
    out.push(tip);
  }
  return out;
}

/** The tip for the week starting on this Monday: ISO week number modulo the number of tips. null when there are none. */
function pickTip(tips, monday) {
  if (!tips || !tips.length) return null;
  return tips[isoWeek(monday) % tips.length];
}

module.exports = { loadTips, pickTip, TIPS };
