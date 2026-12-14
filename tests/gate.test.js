'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { decide } = require('../lib/gate');

const sched = { GITHUB_EVENT_NAME: 'schedule' };
const at = (iso) => new Date(iso);

test('Story guard, winter (GMT): only the 08:xx UTC crons go ahead (08:07, 08:23, 08:41, 08:53)', () => {
  const go = (iso) => decide('story', { when: at(iso), env: sched, posted: {} }).go;
  assert.strictEqual(go('2026-12-14T08:07:00Z'), true);    // '7 8': 08:07 Dublin
  assert.strictEqual(go('2026-12-14T08:23:00Z'), true);    // '23 8'
  assert.strictEqual(go('2026-12-14T08:41:00Z'), true);    // '41 8'
  assert.strictEqual(go('2026-12-14T08:53:00Z'), true);    // '53 8'
  assert.strictEqual(go('2026-12-14T07:07:00Z'), false);   // '7 7', the summer line: 07:07 Dublin
  assert.strictEqual(go('2026-12-14T07:53:00Z'), false);   // '53 7': 07:53 Dublin
  assert.strictEqual(go('2026-12-14T08:59:00Z'), true);    // a late run still counts until 08:59
  assert.strictEqual(go('2026-12-14T09:00:00Z'), false);
  assert.strictEqual(go('2026-12-14T17:15:00Z'), false);   // the old evening time no longer posts
});

test('Story guard, summer (IST): only the 07:xx UTC crons go ahead', () => {
  const go = (iso) => decide('story', { when: at(iso), env: sched, posted: {} }).go;
  assert.strictEqual(go('2026-07-06T07:07:00Z'), true);    // '7 7': 08:07 Dublin
  assert.strictEqual(go('2026-07-06T07:23:00Z'), true);    // '23 7'
  assert.strictEqual(go('2026-07-06T07:41:00Z'), true);    // '41 7'
  assert.strictEqual(go('2026-07-06T07:53:00Z'), true);    // '53 7': 08:53 Dublin
  assert.strictEqual(go('2026-07-06T08:07:00Z'), false);   // '7 8', the winter line: 09:07 Dublin
  assert.strictEqual(go('2026-07-06T08:53:00Z'), false);   // '53 8': 09:53 Dublin
  assert.strictEqual(go('2026-07-06T06:59:00Z'), false);
  // the clock-change days: last Sunday of March and of October 2026
  assert.strictEqual(go('2026-03-29T07:07:00Z'), true);    // first IST morning
  assert.strictEqual(go('2026-03-29T08:07:00Z'), false);
  assert.strictEqual(go('2026-10-25T08:07:00Z'), true);    // first GMT morning
  assert.strictEqual(go('2026-10-25T07:53:00Z'), false);
});

test('Story: one a day, whatever runs (08:07, a later try, a manual live run)', () => {
  const live = { ...sched, IG_POSTING_ENABLED: 'true' };
  const manual = { GITHUB_EVENT_NAME: 'workflow_dispatch', IG_POSTING_ENABLED: 'true', DRY_RUN_INPUT: 'false' };
  const posted = { 'story:2026-12-14': { id: '1' } };
  assert.strictEqual(decide('story', { when: at('2026-12-14T08:07:00Z'), env: live, posted: {} }).go, true);
  assert.strictEqual(decide('story', { when: at('2026-12-14T08:23:00Z'), env: live, posted }).go, false);     // later try after the post
  assert.strictEqual(decide('story', { when: at('2026-12-14T12:00:00Z'), env: manual, posted }).go, false);   // manual, same day
  assert.strictEqual(decide('story', { when: at('2026-12-14T23:30:00Z'), env: manual, posted }).go, false);   // still the 14th in Dublin
  assert.strictEqual(decide('story', { when: at('2026-12-15T08:00:00Z'), env: live, posted }).go, true);      // next day
  // last night's evening Story (the old time) does not stop this morning's
  assert.strictEqual(decide('story', { when: at('2026-12-14T08:00:00Z'), env: live, posted: { 'story:2026-12-13': { id: '0' } } }).go, true);
});

test('carousel window: Saturday from 10:15 until 15:59 Dublin, summer and winter', () => {
  const go = (iso) => decide('carousel', { when: at(iso), env: sched, posted: {} }).go;
  assert.strictEqual(go('2026-12-19T10:15:00Z'), true);    // Sat 10:15 GMT
  assert.strictEqual(go('2026-12-19T09:15:00Z'), false);   // the summer cron in winter: 09:15, too early
  assert.strictEqual(go('2026-12-19T13:15:00Z'), true);    // last backup
  assert.strictEqual(go('2026-12-19T15:59:00Z'), true);
  assert.strictEqual(go('2026-12-19T16:00:00Z'), false);
  assert.strictEqual(go('2026-07-04T09:15:00Z'), true);    // Sat 10:15 IST
  assert.strictEqual(go('2026-07-04T09:10:00Z'), false);
  assert.strictEqual(go('2026-12-21T10:15:00Z'), false);   // Monday: no longer a carousel day
  assert.strictEqual(go('2026-12-20T10:15:00Z'), false);   // Sunday
});

test('carousel key is the Monday being covered, so one post per week whatever day it runs', () => {
  const env = { ...sched, IG_POSTING_ENABLED: 'true' };
  const sat = decide('carousel', { when: at('2026-12-19T10:15:00Z'), env, posted: {} });
  assert.strictEqual(sat.key, 'carousel:2026-12-21');
  // a backup cron after the first post stops
  assert.strictEqual(decide('carousel', { when: at('2026-12-19T12:15:00Z'), env, posted: { 'carousel:2026-12-21': { id: '9' } } }).go, false);
  // a manual live run on the Sunday covers the same week, so it stops too
  const manual = { GITHUB_EVENT_NAME: 'workflow_dispatch', IG_POSTING_ENABLED: 'true', DRY_RUN_INPUT: 'false' };
  assert.strictEqual(decide('carousel', { when: at('2026-12-20T15:00:00Z'), env: manual, posted: { 'carousel:2026-12-21': { id: '9' } } }).go, false);
  // last week's post does not stop this week's
  assert.strictEqual(decide('carousel', { when: at('2026-12-19T10:15:00Z'), env, posted: { 'carousel:2026-12-14': { id: '8' } } }).go, true);
  // a run on a Monday covers the following Monday
  assert.strictEqual(decide('carousel', { when: at('2026-12-21T12:00:00Z'), env: manual, posted: {} }).key, 'carousel:2026-12-28');
  // a scheduled dry run is made once per week too
  assert.strictEqual(decide('carousel', { when: at('2026-12-19T11:15:00Z'), env: sched, posted: { 'dry-carousel:2026-12-21': {} } }).go, false);
  // posting switched off after a live post that week: no dry run either
  assert.strictEqual(decide('carousel', { when: at('2026-12-19T11:15:00Z'), env: sched, posted: { 'carousel:2026-12-21': { id: '9' } } }).go, false);
});

test('manual runs ignore the window', () => {
  const d = decide('carousel', { when: at('2026-12-12T03:00:00Z'), env: { GITHUB_EVENT_NAME: 'workflow_dispatch', DRY_RUN_INPUT: 'true' }, posted: {} });
  assert.strictEqual(d.go, true);
  assert.strictEqual(d.live, false);
});

test('posted.json stops a second live post, and a second scheduled dry run; a manual dry run always goes', () => {
  const when = at('2026-12-14T08:10:00Z');
  const liveEnv = { ...sched, IG_POSTING_ENABLED: 'true' };
  assert.strictEqual(decide('story', { when, env: liveEnv, posted: { 'story:2026-12-14': { id: '1' } } }).go, false);
  assert.strictEqual(decide('story', { when, env: liveEnv, posted: { 'dry-story:2026-12-14': {} } }).go, true);
  assert.strictEqual(decide('story', { when, env: sched, posted: { 'dry-story:2026-12-14': {} } }).go, false);
  assert.strictEqual(decide('story', { when, env: { GITHUB_EVENT_NAME: 'workflow_dispatch', DRY_RUN_INPUT: 'true' }, posted: { 'dry-story:2026-12-14': {} } }).go, true);
});

test('--date must be a real calendar date', () => {
  const { args } = require('../lib/run');
  assert.strictEqual(args(['--date', '2026-12-19']).when.toISOString(), '2026-12-19T12:00:00.000Z');
  assert.throws(() => args(['--date', '2026-02-30']), /real date/);
  assert.throws(() => args(['--date', '19-12-2026']), /real date/);
});

test('Story run: stale gigs.json is skipped and logged "skipped: data not fresh"; today\'s goes on to render', async () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const run = require('../lib/run');
  const pages = require('../lib/pages');
  const render = require('../lib/render');
  const keep = { env: { ...process.env }, log: console.log, pages: { ...pages }, shoot: render.shoot };
  for (const k of ['GITHUB_EVENT_NAME', 'IG_POSTING_ENABLED', 'DRY_RUN_INPUT', 'GITHUB_STEP_SUMMARY', 'GITHUB_OUTPUT']) delete process.env[k];
  // nothing past the guard may touch git, Pages or the browser in this test
  for (const k of Object.keys(pages)) if (typeof pages[k] === 'function') pages[k] = () => { throw new Error(`pages.${k} called`); };
  render.shoot = async () => { throw new Error('REACHED_RENDER'); };
  const lines = [];
  console.log = (l) => lines.push(String(l));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fresh-'));
  const file = (fetched) => {
    const f = path.join(dir, `${fetched}.json`);
    const gigs = Array.from({ length: 5 }, (_, i) => ({ n: `Act ${i}`, v: `Venue ${i}, Dublin`, time: '20:00', iso: '2026-12-14', g: 'Rock' }));
    fs.writeFileSync(f, JSON.stringify({ fetched, gigs }));
    return f;
  };
  try {
    await run.main('story', ['--gigs', file('2026-12-13'), '--date', '2026-12-14']);   // yesterday's list
    assert.ok(lines.some((l) => l.startsWith('skipped: data not fresh')), lines.join('\n'));
    lines.length = 0;
    await assert.rejects(run.main('story', ['--gigs', file('2026-12-14'), '--date', '2026-12-14']), /REACHED_RENDER/);
    assert.ok(!lines.some((l) => l.includes('skipped')));
  } finally {
    console.log = keep.log;
    Object.assign(pages, keep.pages);
    render.shoot = keep.shoot;
    for (const k of Object.keys(process.env)) if (!(k in keep.env)) delete process.env[k];
    Object.assign(process.env, keep.env);
  }
});
