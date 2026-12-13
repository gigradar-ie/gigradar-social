'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { decide } = require('../lib/gate');

const sched = { GITHUB_EVENT_NAME: 'schedule' };
const at = (iso) => new Date(iso);

test('Story window: from 17:15 Dublin, in summer and winter', () => {
  assert.strictEqual(decide('story', { when: at('2026-12-14T17:15:00Z'), env: sched, posted: {} }).go, true);   // GMT
  assert.strictEqual(decide('story', { when: at('2026-12-14T16:20:00Z'), env: sched, posted: {} }).go, false);  // 16:20 GMT
  assert.strictEqual(decide('story', { when: at('2026-12-14T17:05:00Z'), env: sched, posted: {} }).go, false);  // late 16:15 cron, too early
  assert.strictEqual(decide('story', { when: at('2026-07-06T16:15:00Z'), env: sched, posted: {} }).go, true);   // 17:15 IST
  assert.strictEqual(decide('story', { when: at('2026-07-06T15:15:00Z'), env: sched, posted: {} }).go, false);
  assert.strictEqual(decide('story', { when: at('2026-12-14T20:59:00Z'), env: sched, posted: {} }).go, true);
  assert.strictEqual(decide('story', { when: at('2026-12-14T21:00:00Z'), env: sched, posted: {} }).go, false);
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
  const when = at('2026-12-14T17:30:00Z');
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
