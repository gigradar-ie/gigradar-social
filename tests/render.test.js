'use strict';
// Real screenshots. Needs the Playwright browser: skipped where it is not installed (the plain test workflow).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const render = require('../lib/render');
const handles = require('../lib/handles');

let browserOk = false;
try { browserOk = fs.existsSync(require('playwright').chromium.executablePath()); } catch { browserOk = false; }

const gig = (i, extra = {}) => ({ n: `A rather long act name number ${i} - with a tour title that will not fit`, v: `Venue ${i}, Dublin`, time: '20:00', iso: '2026-12-14', ...extra });

test('images: right size, JPEG, under 8 MB, fonts loaded, tag spots inside the image', { skip: !browserOk && 'no Playwright browser' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r-'));
  const gigs = Array.from({ length: 8 }, (_, i) => gig(i, { n: i === 0 ? 'Café Ünïcödé 🎸 & <Friends>' : gig(i).n }));
  const shots = await render.shoot([
    { html: render.coverHtml({ from: '2026-12-14', to: '2026-12-20', total: 70, venues: 19 }), size: 'feed', file: path.join(dir, 'c.jpg') },
    { size: 'feed', file: path.join(dir, 'n.jpg'), variants: [8, 7, 6].map((k) => ({ html: render.nightHtml({ date: '2026-12-14', total: 20, gigs: gigs.slice(0, k) }, 2, 8), gigs: gigs.slice(0, k) })) },
    { size: 'story', file: path.join(dir, 's.jpg'), variants: require('../lib/run').storyVariants({ date: '2026-12-14', total: 20, gigs, all: gigs }) },
  ]);
  for (const s of shots) {
    const buf = fs.readFileSync(s.file);
    assert.strictEqual(buf[0], 0xff); assert.strictEqual(buf[1], 0xd8);   // JPEG
    assert.ok(s.bytes < render.MAX_BYTES);
    // JPEG frame header: height and width
    let i = 2, dims = null;
    while (i < buf.length) {
      const marker = buf[i + 1], len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xc3) { dims = { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) }; break; }
      i += 2 + len;
    }
    const want = path.basename(s.file) === 's.jpg' ? render.SIZES.story : render.SIZES.feed;
    assert.deepStrictEqual(dims, { w: want.width, h: want.height });
  }
  assert.strictEqual(shots[1].spots.acts.length, shots[1].gigs.length);
  assert.ok(shots[1].extent.bottom <= render.SAFE.feed.bottom);
  for (const p of [...shots[1].spots.acts, ...shots[1].spots.venues]) assert.ok(p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1);
});

test('Story: a very long act name and a sponsor-prefixed venue stay inside the safe zone (y 250..1670)', { skip: !browserOk && 'no Playwright browser' }, async () => {
  const names = require('../lib/names');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's-'));
  const long = 'The Extraordinarily Long Named Orchestra of Wandering Saxophonists and Friends Reunited with special guests The Other Very Long Band Name - Live at Bord Gáis Energy Theatre - Saturday 12th December';
  const raw = Array.from({ length: 8 }, (_, i) => ({
    n: i % 2 ? long : `Act ${i}`, v: i % 3 ? 'Bord Gáis Energy Theatre, Dublin' : `Heineken Presents The Venue ${i}, Dublin`, time: '20:00', iso: '2026-12-14',
  }));
  const gigs = names.forDisplay(names.loadVenues(), raw);
  assert.ok(!gigs[1].title.includes('Saturday'));   // the venue/date tails went
  const variants = [8, 7, 6].map((n) => ({ html: render.storyHtml({ date: '2026-12-14', total: 12, gigs: gigs.slice(0, n) }), gigs: gigs.slice(0, n) }));
  const [shot] = await render.shoot([{ size: 'story', file: path.join(dir, 's.jpg'), variants }]);
  assert.ok(shot.extent.top >= render.SAFE.story.top, `text starts at ${shot.extent.top}`);
  assert.ok(shot.extent.bottom <= render.SAFE.story.bottom, `text ends at ${shot.extent.bottom}`);
  assert.ok(shot.extent.right <= render.SAFE.story.right);
  assert.ok(shot.gigs.length >= 6 && shot.gigs.length <= 8);
  assert.ok(names.oddVenue('Heineken Presents The Venue 1'));
});

test('a Story that cannot fit even with the fewest acts fails instead of drawing under Instagram\'s controls', { skip: !browserOk && 'no Playwright browser' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'f-'));
  const huge = render.storyHtml({ date: '2026-12-14', total: 30, gigs: [] }).replace('</div></body>', '<div style="position:absolute;top:1700px;left:100px">late text</div></div></body>');
  await assert.rejects(render.shoot([{ size: 'story', file: path.join(dir, 'x.jpg'), variants: [{ html: huge, gigs: [] }] }]), /does not fit inside y=250..1670/);
});

test('last resort: names kept to one line when wrapped names never fit', { skip: !browserOk && 'no Playwright browser' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'o-'));
  const gigs = Array.from({ length: 8 }, (_, i) => gig(i, { n: 'An act name that is far too long to fit on even two lines of the image at all, and then goes on and on and on for a long time' }));
  const html = render.nightHtml({ date: '2026-12-14', total: 8, gigs }, 2, 8);
  const [shot] = await render.shoot([{ size: 'feed', file: path.join(dir, 'o.jpg'), variants: [{ html, gigs }, { html, gigs, oneLine: true }] }]);
  assert.strictEqual(shot.gigs.length, 8);
  assert.ok(shot.extent.bottom <= render.SAFE.feed.bottom);
});

test('Story footer: "+ N more · Link in bio ↗", and only "Link in bio ↗" when every act is shown', () => {
  const gigs = Array.from({ length: 6 }, (_, i) => gig(i));
  const foot = (html) => html.match(/<div class="foot one">[\s\S]*?<\/div>/)[0];
  const text = (h) => h.replace(/<svg[\s\S]*?<\/svg>/g, ' ↗').replace(/<[^>]+>/g, '').trim();
  const some = foot(render.storyHtml({ date: '2026-12-14', total: 20, gigs }));
  assert.strictEqual(text(some), '+ 14 more · Link in bio ↗');
  assert.match(some, /<b class="site">Link in bio<svg class="ne"/);   // the pink wristband style, arrow drawn in pink
  assert.ok(!some.includes('gigradar.ie'));
  const none = foot(render.storyHtml({ date: '2026-12-14', total: 6, gigs }));
  assert.strictEqual(text(none), 'Link in bio ↗');
  assert.ok(!/more|Full listings/.test(none));
  // The feed's night slides keep the address.
  assert.match(render.nightHtml({ date: '2026-12-14', total: 20, gigs }, 2, 8), /\+ 14 more at <b class="site">gigradar\.ie<\/b>/);
});

test('Story with every act shown renders inside the safe zone', { skip: !browserOk && 'no Playwright browser' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'z-'));
  const gigs = Array.from({ length: 6 }, (_, i) => gig(i, { n: `Act ${i}` }));
  const [shot] = await render.shoot([{ size: 'story', file: path.join(dir, 'z.jpg'), variants: [{ html: render.storyHtml({ date: '2026-12-14', total: 6, gigs }), gigs }] }]);
  assert.ok(shot.extent.bottom <= render.SAFE.story.bottom);
});

test('carousel cover across a month change and a ~70-character tip slide stay inside the safe zone', { skip: !browserOk && 'no Playwright browser' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r-'));
  const long = 'Tonight, Tomorrow, This weekend – one tap away at gigradar.ie, always!';   // 70 characters
  const shots = await render.shoot([
    { html: render.coverHtml({ from: '2026-12-28', to: '2027-01-03', total: 312, venues: 48 }), size: 'feed', file: path.join(dir, 'c.jpg') },
    { size: 'feed', file: path.join(dir, 't.jpg'), variants: render.tipVariants(long) },
    { size: 'feed', file: path.join(dir, 't2.jpg'), variants: render.tipVariants('Share your planner as a Christmas wish list') },
  ]);
  const safe = render.SAFE.feed;
  for (const s of shots) {
    assert.ok(s.extent.top >= safe.top && s.extent.bottom <= safe.bottom, `${path.basename(s.file)} y ${s.extent.top}..${s.extent.bottom}`);
    assert.ok(s.extent.left >= safe.left && s.extent.right <= safe.right, `${path.basename(s.file)} x ${s.extent.left}..${s.extent.right}`);
    assert.deepStrictEqual(s.gigs, []);
  }
});

test('Story keeps the bottom 250px clear for the reply bar', () => {
  assert.strictEqual(render.SAFE.story.bottom, render.SIZES.story.height - 250);
});

test('a full Story drops an act rather than push the footer under the reply bar', { skip: !browserOk && 'no Playwright browser' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b-'));
  const gigs = Array.from({ length: 8 }, (_, i) => gig(i, { n: `Act number ${i}` }));
  const variants = [8, 7, 6].map((k) => ({ html: render.storyHtml({ date: '2026-12-14', total: 20, gigs: gigs.slice(0, k) }), gigs: gigs.slice(0, k) }));
  const [shot] = await render.shoot([{ size: 'story', file: path.join(dir, 'b.jpg'), variants }]);
  assert.ok(shot.extent.bottom <= 1670, `text ends at ${shot.extent.bottom}`);
});

test('Story tries: 8, 7, 6, 5 small lines with names wrapped, then the same on one line; the main rows stay', { skip: !browserOk && 'no Playwright browser' }, async () => {
  const { storyVariants } = require('../lib/run');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'l-'));
  const all = Array.from({ length: 20 }, (_, i) => gig(i, { v: `Bord Gáis Energy Theatre ${i}, Dublin` }));
  const vs = storyVariants({ date: '2026-12-14', total: 20, gigs: all.slice(0, 6), all });
  const order = ['8', '7', '6', '5', '8o', '7o', '6o', '5o'];
  assert.deepStrictEqual(vs.map((v) => `${v.small}${v.oneLine ? 'o' : ''}`), [...order, ...order]);
  assert.ok(vs.every((v) => v.gigs.length === 6));
  assert.deepStrictEqual([...new Set(vs.map((v) => v.title))], ['20 gigs in Dublin tonight', 'Tonight in Dublin']);   // the fallback only after every try
  // only as many small-print tries as there are leftovers
  assert.deepStrictEqual(storyVariants({ date: '2026-12-14', total: 8, gigs: all.slice(0, 6), all: all.slice(0, 8) }).map((v) => v.small), [2, 2, 2, 2]);
  const [shot] = await render.shoot([{ size: 'story', file: path.join(dir, 'l.jpg'), variants: vs }]);
  assert.ok(shot.extent.bottom <= 1670, `text ends at ${shot.extent.bottom}`);
  assert.ok(shot.small >= 5);
});

test('Story headline: the number of gigs tonight, shown plus "+ N more"', () => {
  assert.strictEqual(render.storyTitle(1), '1 gig in Dublin tonight');
  assert.strictEqual(render.storyTitle(14), '14 gigs in Dublin tonight');
  const html = render.storyHtml({ date: '2026-12-16', total: 14, gigs: [gig(1), gig(2), gig(3)] });
  assert.match(html, /14 gigs in Dublin tonight/);
  assert.match(html, /\+ 11 more · /);
});

test('Story headline fits on one line up to 999 gigs, so "Tonight in Dublin" is never needed', { skip: !browserOk && 'no Playwright browser' }, async () => {
  const { storyVariants } = require('../lib/run');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-'));
  const gigs = Array.from({ length: 8 }, (_, i) => gig(i, { n: `Act ${i}`, v: `Venue ${i}, Dublin` }));
  const shots = await render.shoot([1, 999].map((total) => ({ size: 'story', file: path.join(dir, `h${total}.jpg`), variants: storyVariants({ date: '2026-12-16', total, gigs, all: gigs }) })));
  assert.deepStrictEqual(shots.map((s) => s.title), ['1 gig in Dublin tonight', '999 gigs in Dublin tonight']);
});

// The small print: a night of n gigs, 18:00 onwards in 10-minute steps. Venue i: 0-2 large, 3-8 medium, the rest small.
const sel = require('../lib/select');
const SIZES = new Map([['venue 0', 'large'], ['venue 1', 'large'], ['venue 2', 'large'], ...[3, 4, 5, 6, 7, 8].map((i) => [`venue ${i}`, 'medium'])]);
const mk = (i, venue = i) => ({ n: `Act ${String(i).padStart(2, '0')}`, v: `Venue ${venue}, Dublin`, iso: '2026-12-16', time: `${18 + Math.floor(i / 6)}:${String((i % 6) * 10).padStart(2, '0')}`, genres: ['rock'], status: 'onsale' });
const night = (n, venueOf = (i) => i) => sel.storyPick(Array.from({ length: n }, (_, i) => mk(i, venueOf(i))), '2026-12-16', { sizes: SIZES });
const smallLines = (html) => [...html.matchAll(/<li><span class="st">([^<]*)<\/span><span class="sa">([^<]*)<\/span><span class="sv">&nbsp;·&nbsp;([^<]*)<\/span><\/li>/g)].map((m) => `${m[1]}  ${m[2]} · ${m[3]}`);
const footText = (html) => html.match(/<div class="foot one">[\s\S]*?<\/div>/)[0].replace(/<svg[\s\S]*?<\/svg>/g, ' ↗').replace(/<[^>]+>/g, '').trim();

test('Story small print: 6 gigs -> 6 rows, no small print, no label, "Link in bio ↗"', () => {
  const p = night(6);
  const html = render.storyHtml(p);
  assert.strictEqual(p.gigs.length, 6);
  assert.deepStrictEqual(smallLines(html), []);
  assert.ok(!html.includes('class="small"') && !html.includes('Also tonight'));
  assert.strictEqual(footText(html), 'Link in bio ↗');
  assert.match(html, /6 gigs in Dublin tonight/);
});

test('Story small print: 12 gigs -> 6 rows + 6 small lines under "Also tonight", no "+ more"', () => {
  const p = night(12);
  const html = render.storyHtml(p);
  const lines = smallLines(html);
  assert.strictEqual(p.gigs.length, 6);
  assert.strictEqual(lines.length, 6);
  assert.match(html, /<div class="small-label">Also tonight<\/div><ul class="small">/);
  const rest = p.all.filter((g) => !p.gigs.includes(g));
  assert.deepStrictEqual(lines, rest.map((g) => `${g.time}  ${g.n} · Venue ${g.v.match(/\d+/)[0]}`));   // "HH:MM  Act · Venue", in time order
  assert.strictEqual(footText(html), 'Link in bio ↗');
  assert.match(html, /12 gigs in Dublin tonight/);
});

test('Story small print: 30 gigs -> 6 rows + 8 small lines + "+ 16 more"; the headline counts all 30', () => {
  const p = night(30);
  const html = render.storyHtml(p);
  const lines = smallLines(html);
  assert.strictEqual(p.gigs.length, 6);
  assert.strictEqual(lines.length, 8);
  assert.deepStrictEqual(lines.map((l) => l.slice(0, 5)), [...lines.map((l) => l.slice(0, 5))].sort());   // shown in start-time order
  assert.strictEqual(footText(html), '+ 16 more · Link in bio ↗');
  assert.match(html, /30 gigs in Dublin tonight/);
  // fewer lines when asked (the fit check's later tries): the rest go to "+ N more"
  const five = render.storyHtml({ ...p, small: 5 });
  assert.strictEqual(smallLines(five).length, 5);
  assert.strictEqual(footText(five), '+ 19 more · Link in bio ↗');
});

test('Story main rows: large venues first, then medium, then small, one per venue', () => {
  // venues 0-2 large, 3-8 medium, 9-11 small; the small ones start earliest
  const p = night(12, (i) => 11 - i);
  const vs = p.gigs.map((g) => Number(g.v.match(/\d+/)[0])).sort((x, y) => x - y);
  assert.deepStrictEqual(vs.slice(0, 3), [0, 1, 2]);                   // all 3 large venues
  assert.ok(vs.slice(3).every((v) => v >= 3 && v <= 8), `${vs}`);       // then 3 of the 6 medium ones, no small
  assert.strictEqual(new Set(vs).size, 6);
});

test('Story small print: small leftovers first, then medium, then large, shown in time order', () => {
  // main rows: venues 0-2 (large) and 3-5 (medium). Leftovers: 4 large (earliest), 4 medium, 4 small (latest).
  const venues = [0, 1, 2, 3, 4, 5, 0, 1, 2, 0, 3, 4, 5, 3, 9, 10, 11, 12];
  const p = night(venues.length, (i) => venues[i]);
  const acts = (n) => sel.smallPick(p, n).map((g) => Number(g.n.slice(4)));
  assert.deepStrictEqual(p.gigs.map((g) => Number(g.n.slice(4))), [0, 1, 2, 3, 4, 5]);
  assert.deepStrictEqual(acts(3), [14, 15, 16]);                          // small only, the earliest ones
  assert.deepStrictEqual(acts(6), [10, 11, 14, 15, 16, 17]);              // every small one, then the earliest medium ones
  assert.deepStrictEqual(acts(8), [10, 11, 12, 13, 14, 15, 16, 17]);      // no large one while a medium one is left
  assert.deepStrictEqual(acts(10), [6, 7, 10, 11, 12, 13, 14, 15, 16, 17]);   // large ones last, but shown in time order
});

test('Story small print: 29px or more, one line each, long names end in "…", 5 to 8 lines, all above the bottom 250px', { skip: !browserOk && 'no Playwright browser' }, async () => {
  const { storyVariants } = require('../lib/run');
  const { chromium } = require('playwright');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-'));
  const p = night(30);
  for (const g of p.all) if (!p.gigs.includes(g)) { g.n = 'A very long act name that will never fit on one small line of the Story ' + g.n; g.v = 'The Extraordinarily Long Venue Name Theatre, Dublin'; }
  const [shot] = await render.shoot([{ size: 'story', file: path.join(dir, 'sp.jpg'), variants: storyVariants(p) }]);
  assert.strictEqual(shot.gigs.length, 6, 'all 6 main rows');
  assert.ok(shot.small >= 5 && shot.small <= 8, `${shot.small} small lines`);
  assert.ok(shot.extent.bottom <= render.SIZES.story.height - 250, `text ends at ${shot.extent.bottom}`);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: render.SIZES.story });
    await page.setContent(render.storyHtml({ ...p, small: shot.small }));
    await page.evaluate(() => document.fonts.ready);
    const info = await page.evaluate(() => [...document.querySelectorAll('.small li, .small-label')].map((li) => ({
      px: parseFloat(getComputedStyle(li).fontSize), h: li.getBoundingClientRect().height, label: li.classList.contains('small-label'),
      cut: [...li.querySelectorAll('.sa,.sv')].some((s) => s.scrollWidth > s.clientWidth), right: li.getBoundingClientRect().right,
    })));
    assert.strictEqual(info.filter((i) => !i.label).length, shot.small);
    for (const i of info) {
      assert.ok(i.px >= 28, `small print ${i.px}px`);
      assert.ok(i.h < i.px * 1.6, 'one line');
      if (!i.label) assert.ok(i.cut, 'long name cut with an ellipsis');
      assert.ok(i.right <= render.SAFE.story.right);
    }
  } finally { await browser.close(); }
});

test('no start time shows "TBC", sorted last: Story main rows, small print and carousel nights', () => {
  const noTime = (i) => { const g = mk(i); g.time = i % 2 ? null : ''; return g; };
  const bigTimes = (html) => [...html.matchAll(/<span class="time"[^>]*>([^<]*)<\/span>/g)].map((m) => m[1]);
  // main rows: 3 gigs, the first has no time
  const few = sel.storyPick([noTime(0), mk(1), mk(2)], '2026-12-16', { sizes: SIZES });
  assert.deepStrictEqual(bigTimes(render.storyHtml(few)), ['18:10', '18:20', 'TBC']);
  // small print: venues 0-5 take the main rows, so gigs 9 (no time), 10 and 11 (small venues) are left over
  const p = sel.storyPick([0, 1, 2, 3, 4, 5].map((i) => mk(i)).concat(noTime(9), mk(10, 10), mk(11, 11)), '2026-12-16', { sizes: SIZES });
  assert.deepStrictEqual(smallLines(render.storyHtml(p)), ['19:40  Act 10 · Venue 10', '19:50  Act 11 · Venue 11', 'TBC  Act 09 · Venue 9']);
  // carousel: the week after Wednesday 9 December has the 16th in it
  const { nights } = sel.weekPick([noTime(0), mk(1), mk(2)], '2026-12-09');
  assert.deepStrictEqual(bigTimes(render.nightHtml(nights[0], 2, 3)), ['18:10', '18:20', 'TBC']);
});

// Every status the site's data can carry, and whether a gig with it is posted. offsale = sold out or off sale.
const POSTED = { onsale: true, rescheduled: true, cancelled: false, postponed: false, offsale: false };
for (const [status, posted] of Object.entries(POSTED)) {
  const odd = (i) => ({ ...mk(i), n: 'Odd One', status });
  const is = posted ? 'in' : 'left out';

  test(`status ${status}: ${is} - Story main rows, small print, "+ N more" and headline`, () => {
    const story = (gigs) => { const p = sel.storyPick(gigs, '2026-12-16', { sizes: SIZES }); return { p, html: render.storyHtml(p) }; };
    const others = (n) => Array.from({ length: n }, (_, i) => mk(i + 1));
    // main rows: venue 0 is large, so this gig gets a main row if it is allowed at all
    const main = story([odd(0), ...others(5)]);
    assert.strictEqual(main.p.gigs.some((g) => g.n === 'Odd One'), posted);
    assert.strictEqual(main.html.includes('Odd One'), posted);
    assert.match(main.html, posted ? /6 gigs in Dublin tonight/ : /5 gigs in Dublin tonight/);
    // small print: venues 1-8 are large or medium and take the 6 main rows; venue 9 is small
    const small = story([...others(8), odd(9)]);
    assert.strictEqual(smallLines(small.html).some((l) => l.includes('Odd One')), posted);
    assert.strictEqual(smallLines(small.html).length, posted ? 3 : 2);
    // "+ N more": 6 rows + 8 small lines = 14, so the 16 others leave 2, and this gig makes it 3
    const more = story([...others(16), odd(17)]);
    assert.strictEqual(footText(more.html), `+ ${posted ? 3 : 2} more · Link in bio ↗`);
    assert.match(more.html, posted ? /17 gigs in Dublin tonight/ : /16 gigs in Dublin tonight/);
  });

  test(`status ${status}: ${is} - carousel slide, its "+ N more", the cover count and the caption count (TikTok uses the same)`, () => {
    const week = (gigs) => sel.weekPick(gigs, '2026-12-09');   // covers the 16th
    const short = week([odd(0), mk(1), mk(2)]);
    assert.strictEqual(render.nightHtml(short.nights[0], 2, 3).includes('Odd One'), posted);
    assert.match(render.coverHtml(short), posted ? /<h1>3 gigs<br>/ : /<h1>2 gigs<br>/);
    assert.match(handles.facebookCaption(short), posted ? /^3 gigs in Dublin/ : /^2 gigs in Dublin/);   // also the TikTok caption
    // a full slide shows 8: the 10 others leave 2, and this gig makes it 3
    const full = week([odd(0), ...Array.from({ length: 10 }, (_, i) => mk(i + 1))]);
    assert.match(render.nightHtml(full.nights[0], 2, 3), posted ? /\+ 3 more/ : /\+ 2 more/);
    // the only gig of a night: no slide for that night unless it is posted
    assert.strictEqual(week([odd(0)]).nights.length, posted ? 1 : 0);
  });
}

test('carousel cover: N is every gig Monday to Sunday after the filters, not only the ones on the slides', () => {
  const on = (iso, i, extra = {}) => ({ ...mk(i), iso, ...extra });
  const gigs = [
    ...Array.from({ length: 12 }, (_, i) => on('2026-12-21', i)),   // more than the 8 a slide shows
    on('2026-12-27', 1), on('2026-12-27', 2, { genres: ['comedy'] }), on('2026-12-27', 3, { status: 'cancelled' }),
    on('2026-12-20', 4), on('2026-12-28', 5),                        // the days either side of the week
  ];
  const html = render.coverHtml(sel.weekPick(gigs, '2026-12-19', { extraSlides: 1 }));
  assert.match(html, /<h1>13 gigs<br>in Dublin<\/h1>/);
  assert.match(html, />Mon 21 – Sun 27 Dec<\/div>/);
});

test('carousel cover: the dates stay on one line, full size and inside the safe zone, for every week of 2 years', { skip: !browserOk && 'no Playwright browser' }, async () => {
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: render.SIZES.feed });
    for (let from = '2026-12-21'; from < '2028-12-31'; from = sel.addDays(from, 7)) {
      const to = sel.addDays(from, 6);
      await page.setContent(render.coverHtml({ from, to, total: 312, venues: 48 }));
      await page.evaluate(() => document.fonts.ready);
      const m = await page.evaluate(() => {
        const el = document.querySelector('.cover-strip'), r = el.getBoundingClientRect(), cs = getComputedStyle(el);
        const range = document.createRange(); range.selectNodeContents(el);
        return { px: cs.fontSize, lines: range.getClientRects().length, left: r.left, right: r.right, textRight: range.getBoundingClientRect().right, h1: getComputedStyle(document.querySelector('h1')).fontSize };
      });
      const label = render.rangeLabel(from, to);
      assert.strictEqual(m.px, '104px'); assert.strictEqual(m.h1, '176px');
      assert.strictEqual(m.lines, 1, `${label} wraps`);
      assert.ok(m.left >= render.SAFE.feed.left && m.right <= render.SAFE.feed.right, `${label}: ${m.left}..${m.right}`);
      assert.ok(m.right - m.textRight >= 44, `${label} runs into the notch`);
    }
  } finally { await browser.close(); }
});
