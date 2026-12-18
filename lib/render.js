'use strict';
// HTML for each image, and the Playwright screenshot that turns it into a JPEG.
const fs = require('fs');
const path = require('path');
const { venueName, clean, smallPick } = require('./select');

const FONT_DIR = path.join(__dirname, '..', 'fonts');
const MAX_BYTES = 8 * 1024 * 1024;
const SIZES = { feed: { width: 1080, height: 1350 }, story: { width: 1080, height: 1920 } };
// Where text may go. Story: Instagram's top bar covers everything above 250, and the bottom 250px are kept clear for
// the reply bar (a full page drops an act rather than push the footer down).
const SAFE = { feed: { top: 60, bottom: 1290, left: 40, right: 1040 }, story: { top: 250, bottom: 1670, left: 40, right: 1040 } };
const SMALL_PRINT = 8;   // the most one-line extras under the Story's main rows (fewer if they do not fit, at least 5)
const SMALL_MIN = 5;
const NO_TIME = 'TBC';   // shown in the time column when a gig has no start time (it still sorts last)

const LATIN = 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';
const LATIN_EXT = 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF';

let fontCss = null;
/** The fonts go inline as data: URLs, so the page needs no file or network access. */
function fonts() {
  if (fontCss) return fontCss;
  const face = (family, weight, file, range) => {
    const b64 = fs.readFileSync(path.join(FONT_DIR, file)).toString('base64');
    return `@font-face{font-family:'${family}';font-weight:${weight};font-style:normal;src:url(data:font/woff2;base64,${b64}) format('woff2');unicode-range:${range};}`;
  };
  const css = [];
  for (const w of [400, 500, 600]) {
    css.push(face('Barlow', w, `barlow-v530-latin-ext-${w}.woff2`, LATIN_EXT));
    css.push(face('Barlow', w, `barlow-v530-latin-${w}.woff2`, LATIN));
  }
  css.push(face('Barlow Condensed', 700, 'barlow-condensed-v530-latin-ext-700.woff2', LATIN_EXT));
  css.push(face('Barlow Condensed', 700, 'barlow-condensed-v530-latin-700.woff2', LATIN));
  fontCss = css.join('\n');
  return fontCss;
}

const esc = (s) => clean(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
function dateLabel(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const wd = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return `${DAYS[wd]} ${d} ${MONTHS[m - 1]}`;
}
/** "Mon 21 – Sun 27 Dec"; both months when the week crosses one: "Mon 28 Dec – Sun 3 Jan". */
function rangeLabel(from, to) {
  const label = (iso) => dateLabel(iso).replace(/[A-Z]+/g, (w) => w[0] + w.slice(1).toLowerCase());
  return `${crossesMonth(from, to) ? label(from) : label(from).replace(/ \w+$/, '')} – ${label(to)}`;
}
const crossesMonth = (from, to) => from.slice(0, 7) !== to.slice(0, 7);

const RADAR = `<svg class="radar" viewBox="0 0 34 34" fill="none" aria-hidden="true"><circle cx="17" cy="17" r="15" stroke="#F1F3F8" stroke-width="2"/><circle cx="17" cy="17" r="7" stroke="#F1F3F8" stroke-width="2"/><line x1="17" y1="17" x2="28" y2="7" stroke="#ff4fa3" stroke-width="3" stroke-linecap="round"/></svg>`;

function baseCss(size) {
  return `${fonts()}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${size.width}px;height:${size.height}px;background:#14182A;color:#F1F3F8;font-family:'Barlow',sans-serif;-webkit-font-smoothing:antialiased;overflow:hidden}
.page{position:relative;width:100%;height:100%;display:flex;flex-direction:column}
.logo{display:flex;align-items:center;gap:18px;font-family:'Barlow Condensed',sans-serif;font-weight:700;font-size:56px;line-height:1;letter-spacing:.5px}
.logo .radar{width:52px;height:52px}
.ie{color:#ff4fa3}
.strip{font-family:'Barlow Condensed',sans-serif;font-weight:700;background:#ff4fa3;color:#fff;width:fit-content;max-width:100%;line-height:1.15;padding:10px 64px 10px 28px;clip-path:polygon(0 0,100% 0,calc(100% - 30px) 50%,100% 100%,0 100%);letter-spacing:1px}
.rows{list-style:none;display:flex;flex-direction:column}
.row{display:grid;grid-template-columns:var(--tcol) 1fr;column-gap:28px;align-items:baseline;border-top:2px solid #2E3552}
.row:last-child{border-bottom:2px solid #2E3552}
.time{white-space:nowrap;overflow:hidden;font-family:'Barlow',sans-serif;font-variant-numeric:tabular-nums;font-weight:500;color:#AEB5CC}
.act{font-weight:600;font-size:var(--act);line-height:1.12;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.act.two{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;font-size:calc(var(--act) * .84);line-height:1.08}
.venue{grid-column:2;font-weight:400;color:#AEB5CC;line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.foot{display:flex;justify-content:space-between;align-items:baseline;color:#AEB5CC;font-weight:500}
.foot b{color:#F1F3F8;font-weight:600}
.foot.one{justify-content:flex-start}
.small-label{margin-top:14px;font-size:29px;line-height:1.25;color:#8C93AA;font-weight:600;letter-spacing:2px;text-transform:uppercase}
.small{list-style:none;margin-top:2px;font-size:29px;line-height:1.25;color:#8C93AA;font-weight:400}   /* 60% of the act size; never under 28px */
.small li{display:flex;white-space:nowrap;min-width:0}
.small .st{flex:none;width:96px;font-variant-numeric:tabular-nums}
.small .sa{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
.small .sv{flex:0 10 auto;min-width:120px;overflow:hidden;text-overflow:ellipsis}
.foot .site{color:#ff4fa3}
`;
}

/** Rows sized so up to 8 always fit the space given. */
function rowsHtml(gigs, { actPx, venuePx, timePx, padPx, tcol }) {
  return `<ul class="rows" style="--tcol:${tcol}px">${gigs.map((g, i) => `
    <li class="row" style="padding:${padPx}px 0">
      <span class="time" style="font-size:${timePx}px">${esc(g.time || NO_TIME)}</span>
      <span class="act" data-tag="${i}" style="--act:${actPx}px"${g.short ? ` data-short="${esc(g.short)}"` : ''}>${esc(g.title || g.n)}</span>
      <span class="venue" data-vtag="${i}" style="font-size:${venuePx}px">${esc(g.title ? g.v : venueName(g.v))}</span>
    </li>`).join('')}</ul>`;
}

/** One footer line: "+ 3 more at gigradar.ie", with the address in pink. */
function footLine(lead) {
  return `<div class="foot one"><span>${esc(lead)} <b class="site">gigradar.ie</b></span></div>`;
}

// Drawn, not typed: Barlow has no "↗", and a fallback font would change from machine to machine.
const NE_ARROW = '<svg class="ne" viewBox="0 0 24 24" fill="none" aria-label="↗"><path d="M7 17 17 7M9 7h8v8" stroke="#ff4fa3" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** The Story's headline: the number of gigs tonight (shown plus the "+ N more"), e.g. "14 gigs in Dublin tonight". */
function storyTitle(total) {
  return `${total} ${total === 1 ? 'gig' : 'gigs'} in Dublin tonight`;
}
const STORY_FALLBACK = 'Tonight in Dublin';   // only if the headline above does not fit on one line

/** The Story's footer: "+ 3 more · Link in bio ↗", or just "Link in bio ↗" when every gig is shown. */
function storyFoot(more) {
  const lead = more > 0 ? `+ ${more} more · ` : '';
  return `<div class="foot one"><span>${lead}<b class="site">Link in bio${NE_ARROW}</b></span></div>`;
}

/**
 * The cover: "N gigs in Dublin" (N = every gig of the week after the filters), with the dates in the pink strip on
 * their own line. The two never fit on one line at this size, and the text is not shrunk: the strip of a week that
 * crosses a month starts a little further left, so its longer dates still fit.
 */
function coverHtml(week) {
  const size = SIZES.feed;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${baseCss(size)}
.page{padding:96px 88px 80px}
h1{font-family:'Barlow Condensed',sans-serif;font-weight:700;font-size:176px;line-height:.92;margin-top:auto;letter-spacing:-1px}
.cover-strip{font-size:104px;margin-top:44px;padding-right:84px;clip-path:polygon(0 0,100% 0,calc(100% - 44px) 50%,100% 100%,0 100%)}   /* the dates, big */
.cover-strip.wide{margin-left:-28px;max-width:none;padding-right:52px;white-space:nowrap;letter-spacing:0}
.sum{font-size:44px;color:#AEB5CC;margin-top:40px;font-weight:500}
.foot{margin-top:auto;font-size:38px}
.arrow{width:38px;height:38px;vertical-align:-8px;margin-left:6px}
</style></head><body><div class="page">
  <div class="logo">${RADAR}<span>GigRadar<span class="ie">.ie</span></span></div>
  <h1>${week.total} ${week.total === 1 ? 'gig' : 'gigs'}<br>in Dublin</h1>
  <div class="strip cover-strip${crossesMonth(week.from, week.to) ? ' wide' : ''}">${esc(rangeLabel(week.from, week.to))}</div>
  <p class="sum">${week.total} ${week.total === 1 ? 'gig' : 'gigs'} across ${week.venues} ${week.venues === 1 ? 'venue' : 'venues'}. Here are some picks, night by night.</p>
  <div class="foot"><span>Swipe for each night <svg class="arrow" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 12h15m-6-6 6 6-6 6" stroke="#AEB5CC" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></span><b>gigradar.ie</b></div>
</div></body></html>`;
}

/** The tip slide: pink strip "GIGRADAR TIP", the tip big, the address at the bottom. tipPx shrinks for a long tip. */
function tipHtml(tip, tipPx = 96) {
  const size = SIZES.feed;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${baseCss(size)}
.page{padding:80px 88px 72px}
.mid{margin:auto 0;padding:40px 0}   /* never closer than 40px to the logo or the address */
.tip-strip{font-size:68px}
.tip{font-family:'Barlow Condensed',sans-serif;font-weight:700;font-size:${tipPx}px;line-height:1.02;margin-top:48px;letter-spacing:-.5px;overflow-wrap:break-word}
.foot{font-size:44px;padding-top:18px}
</style></head><body><div class="page">
  <div class="logo">${RADAR}<span>GigRadar<span class="ie">.ie</span></span></div>
  <div class="mid">
    <div class="strip tip-strip">GIGRADAR TIP</div>
    <p class="tip">${esc(tip)}</p>
  </div>
  <div class="foot one"><b class="site">gigradar.ie</b></div>
</div></body></html>`;
}

/** The tip in falling sizes, for shoot() to try until it fits the safe zone. */
const tipVariants = (tip) => [96, 84, 72, 60, 52, 44].map((px) => ({ html: tipHtml(tip, px), gigs: [] }));

function nightHtml(night, index, count) {
  const size = SIZES.feed;
  const more = night.total - night.gigs.length;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${baseCss(size)}
.page{padding:80px 88px 72px}
.night-strip{font-size:68px;margin:44px 0 30px}
.foot{margin-top:auto;padding-top:18px;font-size:34px}
</style></head><body><div class="page">
  <div class="logo">${RADAR}<span>GigRadar<span class="ie">.ie</span></span></div>
  <div class="strip night-strip">${esc(dateLabel(night.date))}</div>
  ${rowsHtml(night.gigs, { actPx: 46, venuePx: 32, timePx: 34, padPx: 11, tcol: 120 })}
  ${footLine(more > 0 ? `+ ${more} more at` : 'Full listings at')}
</div></body></html>`;
}

/** The Story's small print: story.small lines (default SMALL_PRINT), chosen by select.smallPick. */
function smallPrint(story) {
  return smallPick(story, story.small ?? SMALL_PRINT);
}

function smallHtml(gigs) {
  if (!gigs.length) return '';
  return `<div class="small-label">Also tonight</div><ul class="small">${gigs.map((g) => `
    <li><span class="st">${esc(g.time || NO_TIME)}</span><span class="sa">${esc(g.title || g.n)}</span><span class="sv">&nbsp;·&nbsp;${esc(g.title ? g.v : venueName(g.v))}</span></li>`).join('')}</ul>`;
}

function storyHtml(story) {
  const size = SIZES.story;
  const small = smallPrint(story);
  const more = story.total - story.gigs.length - small.length;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${baseCss(size)}
.page{padding:262px 80px 254px}   /* text starts below y=250 and ends above y=1670 */
.logo{font-size:48px}.logo .radar{width:44px;height:44px}
h1{font-family:'Barlow Condensed',sans-serif;font-weight:700;font-size:108px;line-height:.95;margin-top:30px;letter-spacing:-1px;white-space:nowrap}   /* a headline too wide for one line fails the fit check: the run then uses "Tonight in Dublin" */
.story-strip{font-size:54px;margin:26px 0 28px}
.foot{margin-top:auto;padding-top:14px;font-size:38px}   /* ends above y=1670, clear of the reply bar */
.foot .ne{width:34px;height:34px;vertical-align:-5px;margin-left:6px}
</style></head><body><div class="page">
  <div class="logo">${RADAR}<span>GigRadar<span class="ie">.ie</span></span></div>
  <h1><span class="hook">${esc(story.title || storyTitle(story.total))}</span></h1>
  <div class="strip story-strip">${esc(dateLabel(story.date))}</div>
  ${rowsHtml(story.gigs, { actPx: 48, venuePx: 33, timePx: 34, padPx: 9, tcol: 124 })}
  ${smallHtml(small)}
  ${storyFoot(more)}
</div></body></html>`;
}

/**
 * Screenshot each item. An item is {size, file, variants: [{html, gigs}]} (or {size, file, html, gigs}); variants are
 * tried in order (e.g. 8, 7, then 6 acts) until every piece of text sits inside the image's safe zone. Long act names
 * first wrap to 2 smaller lines, then lose "with guests ..." if that still does not fit, then end in "…". A variant
 * with oneLine: true keeps every name on one line (ending in "…"), the last resort when wrapped names never fit.
 * Returns, per image, the variant used, the act and venue positions (0..1) for tags, and the text extent.
 */
async function shoot(items) {
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const out = [];
  try {
    for (const it of items) {
      if (!SIZES[it.size]) throw new Error(`unknown image size "${it.size}"`);
      const size = SIZES[it.size], safe = SAFE[it.size];
      const variants = it.variants || [{ html: it.html, gigs: it.gigs || [] }];
      if (!variants.length) throw new Error(`${path.basename(it.file)}: nothing to render`);
      let done = null, lastExtent = null;
      for (const v of variants) {
        const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1, colorScheme: 'dark' });
        try {
          await page.setContent(v.html, { waitUntil: 'load' });
          await page.evaluate(() => document.fonts.ready);
          // fonts.ready also resolves when a font failed: check each family is really there
          const missing = await page.evaluate(() => {
            const faces = [...document.fonts];
            const loaded = new Set(faces.filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, '')));
            const failed = faces.filter((f) => f.status === 'error').map((f) => `${f.family} ${f.weight} (failed)`);
            return [...new Set(failed)].concat(['Barlow', 'Barlow Condensed'].filter((k) => !loaded.has(k)));
          });
          if (missing.length) throw new Error(`fonts not loaded: ${missing.join(', ')}`);
          const extent = await page.evaluate((oneLine) => {
            for (const el of oneLine ? [] : document.querySelectorAll('.act')) {
              if (el.scrollWidth <= el.clientWidth + 1) continue;
              el.classList.add('two');
              if ((el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) && el.dataset.short) {
                el.textContent = el.dataset.short;
                el.classList.remove('two');
                if (el.scrollWidth > el.clientWidth + 1) el.classList.add('two');
              }
            }
            // every element that draws text or the logo
            const boxes = [...document.querySelectorAll('.page *')]
              .filter((el) => el.tagName === 'svg' || [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
              .map((el) => el.getBoundingClientRect())
              .filter((r) => r.width && r.height);
            if (!boxes.length) return null;
            return {
              top: Math.min(...boxes.map((r) => r.top)), bottom: Math.max(...boxes.map((r) => r.bottom)),
              left: Math.min(...boxes.map((r) => r.left)), right: Math.max(...boxes.map((r) => r.right)),
            };
          }, Boolean(v.oneLine));
          if (!extent) throw new Error(`${path.basename(it.file)}: no text drawn`);
          lastExtent = extent;
          if (extent.top < safe.top || extent.bottom > safe.bottom || extent.left < safe.left || extent.right > safe.right) continue;
          const spots = await page.evaluate(({ w, h }) => {
            const at = (el) => { const r = el.getBoundingClientRect(); const c = (x) => +Math.min(0.98, Math.max(0.02, x)).toFixed(3);   // Instagram refuses 0 and 1
              return { x: c((r.left + Math.min(r.width, 400) / 2) / w), y: c((r.top + r.height / 2) / h) }; };
            return {
              acts: [...document.querySelectorAll('[data-tag]')].map(at),
              venues: [...document.querySelectorAll('[data-vtag]')].map(at),
            };
          }, { w: size.width, h: size.height });
          fs.mkdirSync(path.dirname(it.file), { recursive: true });
          await page.screenshot({ path: it.file, type: 'jpeg', quality: 90, fullPage: false });
          done = { file: it.file, gigs: v.gigs, spots, extent, title: v.title, small: v.small };
          break;
        } finally {
          await page.close();
        }
      }
      if (!done) throw new Error(`${path.basename(it.file)}: the text does not fit inside y=${safe.top}..${safe.bottom}, x=${safe.left}..${safe.right} even with the fewest acts (text reaches y=${Math.round(lastExtent.top)}..${Math.round(lastExtent.bottom)}, x=${Math.round(lastExtent.left)}..${Math.round(lastExtent.right)})`);
      const bytes = fs.statSync(it.file).size;
      if (bytes >= MAX_BYTES) {
        fs.rmSync(it.file, { force: true });
        throw new Error(`${path.basename(it.file)} is ${bytes} bytes: Instagram needs under 8 MB`);
      }
      out.push({ ...done, bytes });
    }
  } finally {
    await browser.close();
  }
  return out;
}

module.exports = { SAFE, SMALL_PRINT, SMALL_MIN, smallPrint, clean, coverHtml, nightHtml, storyHtml, storyTitle, STORY_FALLBACK, tipHtml, tipVariants, shoot, dateLabel, rangeLabel, esc, SIZES, MAX_BYTES };
