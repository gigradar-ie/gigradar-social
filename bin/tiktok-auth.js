#!/usr/bin/env node
'use strict';
// One-time TikTok sign-in, run on your own computer: node bin/tiktok-auth.js
// 1. Asks for the client key, prints the TikTok sign-in address. Open it, sign in as the GigRadar TikTok account, approve.
// 2. TikTok sends the browser to https://gigradar.ie/tiktok-callback?code=...&state=... (that page shows "not found":
//    that is fine). Copy the whole address from the address bar and paste it here, then the client secret (hidden).
// 3. The script swaps the code for tokens and pipes the refresh token straight into the repo secret TIKTOK_REFRESH_TOKEN
//    with your own `gh` sign-in. No token is printed or written to disk. The code works once and only for a few minutes.
const crypto = require('crypto');
const readline = require('readline');
const tt = require('../lib/tiktok');

const REDIRECT_URI = 'https://gigradar.ie/tiktok-callback';
const REPO = 'gigradar-ie/gigradar-social';
const SCOPES = 'user.info.basic,video.upload';

function authUrl({ clientKey, state, redirectUri = REDIRECT_URI }) {
  const q = new URLSearchParams({ client_key: clientKey, response_type: 'code', scope: SCOPES, redirect_uri: redirectUri, state, disable_auto_auth: '1' });
  return `https://www.tiktok.com/v2/auth/authorize/?${q}`;
}

/** The code from the pasted redirect address, after checking it is ours (state) and not an error. Decoded once. */
function parseRedirect(text, state, redirectUri = REDIRECT_URI) {
  let u;
  try { u = new URL(String(text).trim()); } catch { throw new Error('paste the whole address from the address bar, starting https://'); }
  if (`${u.origin}${u.pathname}` !== redirectUri) throw new Error(`that address does not start with ${redirectUri}`);
  const err = u.searchParams.get('error');
  if (err) throw new Error(`TikTok said: ${err} ${u.searchParams.get('error_description') || ''}`.trim());
  if (u.searchParams.get('state') !== state) throw new Error('state does not match this sign-in: start again');
  const code = u.searchParams.get('code');   // URLSearchParams has already decoded it: do not decode again
  if (!code) throw new Error('no code in that address');
  return code;
}

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    let muted = false;
    if (hidden) rl._writeToOutput = (s) => { if (!muted) rl.output.write(s); };
    rl.question(question, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(a.trim()); });
    muted = hidden;
  });
}

async function main() {
  const clientKey = process.env.TIKTOK_CLIENT_KEY || await ask('TikTok client key: ');
  const state = crypto.randomBytes(16).toString('hex');
  console.log(`\nOpen this address, sign in as the GigRadar TikTok account and approve:\n\n${authUrl({ clientKey, state })}\n`);
  const code = parseRedirect(await ask('Paste the whole address you land on (https://gigradar.ie/tiktok-callback?...): '), state);
  const clientSecret = process.env.TIKTOK_CLIENT_SECRET || await ask('TikTok client secret (hidden): ', { hidden: true });
  const t = await tt.exchangeCode({ clientKey, clientSecret, code, redirectUri: REDIRECT_URI });
  await tt.saveRefreshToken({ token: t.refresh_token, repo: REPO });
  const days = Math.round(Number(t.refresh_expires_in || 0) / 86400);
  console.log(`\nSaved the refresh token to the ${tt.SECRET_NAME} secret of ${REPO}.`);
  console.log(`Scopes: ${t.scope || '?'}. Refresh token valid about ${days} days; each Saturday run replaces it with a new one.`);
  if (!String(t.scope || '').includes('video.upload')) console.log('WARNING: video.upload was not granted: the upload will be refused. Sign in again and allow it.');
}

if (require.main === module) {
  main().catch((e) => { console.error(`Sign-in failed: ${e.message}`); process.exit(1); });
}

module.exports = { authUrl, parseRedirect, REDIRECT_URI, SCOPES, REPO };
