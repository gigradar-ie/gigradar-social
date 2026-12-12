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

test('carousel window: Monday from 09:15 Dublin only', () => {
  assert.strictEqual(decide('carousel', { when: at('2026-12-14T09:15:00Z'), env: sched, posted: {} }).go, true);
  assert.strictEqual(decide('carousel', { when: at('2026-12-14T08:15:00Z'), env: sched, posted: {} }).go, false);
  assert.strictEqual(decide('carousel', { when: at('2026-07-06T08:15:00Z'), env: sched, posted: {} }).go, true);
  assert.strictEqual(decide('carousel', { when: at('2026-12-15T09:15:00Z'), env: sched, posted: {} }).go, false);   // Tuesday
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
