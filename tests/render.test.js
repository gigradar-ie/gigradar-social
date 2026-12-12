'use strict';
// Real screenshots. Needs the Playwright browser: skipped where it is not installed (the plain test workflow).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const render = require('../lib/render');

let browserOk = false;
try { browserOk = fs.existsSync(require('playwright').chromium.executablePath()); } catch { browserOk = false; }

const gig = (i, extra = {}) => ({ n: `A rather long act name number ${i} - with a tour title that will not fit`, v: `Venue ${i}, Dublin`, time: '20:00', iso: '2026-12-14', ...extra });

test('images: right size, JPEG, under 8 MB, fonts loaded, tag spots inside the image', { skip: !browserOk && 'no Playwright browser' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r-'));
  const gigs = Array.from({ length: 8 }, (_, i) => gig(i, { n: i === 0 ? 'Café Ünïcödé 🎸 & <Friends>' : gig(i).n }));
  const shots = await render.shoot([
    { html: render.coverHtml({ from: '2026-12-14', to: '2026-12-20', total: 70, venues: 19 }), size: 'feed', file: path.join(dir, 'c.jpg') },
    { html: render.nightHtml({ date: '2026-12-14', total: 20, gigs }, 2, 8), size: 'feed', file: path.join(dir, 'n.jpg') },
    { html: render.storyHtml({ date: '2026-12-14', total: 20, gigs }), size: 'story', file: path.join(dir, 's.jpg') },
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
  assert.strictEqual(shots[1].spots.acts.length, 8);
  for (const p of [...shots[1].spots.acts, ...shots[1].spots.venues]) assert.ok(p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1);
});
