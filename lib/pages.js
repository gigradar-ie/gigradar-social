'use strict';
// Images to GitHub Pages: commit, push, ask for a Pages build, wait until every URL serves the new file.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { addDays } = require('./select');

const ROOT = path.join(__dirname, '..');
const SOCIAL = path.join(ROOT, 'social');
const PAGES_BASE = (process.env.PAGES_BASE || 'https://gigradar-ie.github.io/gigradar-social').replace(/\/+$/, '');
const KEEP_DAYS = 14;

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** social/YYYY-MM-DD folders dated more than KEEP_DAYS days before today. */
function oldFolders(today, names) {
  const cutoff = addDays(today, -KEEP_DAYS);
  return names.filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n) && n < cutoff);
}

function prune(today) {
  const names = fs.existsSync(SOCIAL) ? fs.readdirSync(SOCIAL) : [];
  const gone = oldFolders(today, names);
  for (const n of gone) fs.rmSync(path.join(SOCIAL, n), { recursive: true, force: true });
  return gone;
}

const urlFor = (file) => `${PAGES_BASE}/${path.relative(ROOT, file).split(path.sep).join('/')}`;

const sleepSync = (s) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, s * 1000);

/** Commit everything under social/ and push; on a rejected push, rebase on the remote and try again (3 tries). */
function commitAndPush(message) {
  git('add', '-A', '--', 'social');
  if (!git('status', '--porcelain', '--', 'social')) return false;
  git('-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com', 'commit', '-q', '-m', message);
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      if (i > 0) {
        sleepSync(5 * i);
        git('pull', '-q', '--rebase', '--autostash', 'origin', 'main');
      }
      git('push', '-q', 'origin', 'HEAD:main');
      return true;
    } catch (e) {
      last = e;
      try { git('rebase', '--abort'); } catch { /* no rebase in progress */ }
    }
  }
  throw new Error(`git push failed: ${(last && (last.stderr || last.message)) || 'unknown'}`);
}

/** A push by the Actions token may not start a Pages build; this asks for one. A failure is only a warning. */
async function requestBuild({ repo = process.env.GITHUB_REPOSITORY, token = process.env.GITHUB_TOKEN, fetch = globalThis.fetch, log = console.log } = {}) {
  if (!repo || !token) { log('No GITHUB_TOKEN: not asking for a Pages build'); return; }
  try {
    const r = await fetch(`https://api.github.com/repos/${repo}/pages/builds`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(30000),
    });
    const text = await r.text().catch(() => '');
    if (r.ok) log(`Pages build requested: HTTP ${r.status}`);
    else log(`::warning::Asking for a Pages build gave HTTP ${r.status} ${text.slice(0, 200)} (the push may have started one anyway)`);
  } catch (e) { log(`::warning::Could not ask for a Pages build: ${e.message}`); }
}

/**
 * Poll every 15 s, up to 10 min, until each URL serves a file of the right size. Checks use a cache-busting query
 * first, so the plain URL (the one Instagram fetches) is never cached as "not found"; then the plain URL is checked.
 */
async function waitForUrls(items, { fetch = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = console.log, everyMs = 15000, maxMs = 600000 } = {}) {
  const start = Date.now();
  const pending = new Map(items.map((it) => [it.url, it.bytes]));
  let n = 0;
  while (pending.size) {
    for (const [url, bytes] of [...pending]) {
      n++;
      const busted = await probe(fetch, `${url}?check=${Date.now()}-${n}`);
      if (busted.ok && busted.bytes === bytes) {
        const plain = await probe(fetch, url);
        if (plain.ok && plain.bytes === bytes) { pending.delete(url); log(`  ready: ${url}`); }
      }
    }
    if (!pending.size) break;
    if (Date.now() - start + everyMs > maxMs) throw new Error(`These images were not online after ${maxMs / 60000} min:\n${[...pending.keys()].join('\n')}`);
    await sleep(everyMs);
  }
}

async function probe(fetch, url) {
  try {
    const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
    const buf = Buffer.from(await r.arrayBuffer());   // read even on 404, so the connection is freed
    return { ok: r.ok, bytes: r.ok ? buf.length : 0 };
  } catch { return { ok: false, bytes: 0 }; }
}

/** social/posted.json: what has been published, so a second run of the same day stops before posting. */
const POSTED = path.join(SOCIAL, 'posted.json');
const { readPosted } = require('./gate');
function recordPosted(key, value) {
  const p = readPosted();
  p[key] = value;
  // keep 60 days of entries
  const keys = Object.keys(p).sort();
  for (const k of keys) { const d = k.split(':')[1]; if (d && d < addDays(value.date, -60)) delete p[k]; }
  fs.writeFileSync(POSTED, JSON.stringify(p, null, 2) + '\n');
}

module.exports = { ROOT, SOCIAL, PAGES_BASE, KEEP_DAYS, oldFolders, prune, urlFor, commitAndPush, requestBuild, waitForUrls, readPosted, recordPosted };
