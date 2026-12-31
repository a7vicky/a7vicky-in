#!/usr/bin/env node
/**
 * One-time Google Photos OAuth setup.
 * Run:  node cms/galiyara/setup-auth.mjs
 *
 * Prerequisites:
 *   1. Go to console.cloud.google.com → New project
 *   2. Enable "Photos Library API"
 *   3. OAuth consent screen → External → add your email as test user
 *   4. Credentials → OAuth 2.0 Client ID → Desktop app
 *   5. Copy Client ID and Client Secret below (or set as env vars)
 */

import { createInterface } from 'readline';

const rl = createInterface({ input: process.stdin, output: process.stdout });
const ask = q => new Promise(r => rl.question(q, r));

console.log('\n── Google Photos OAuth Setup ──────────────────────────\n');

const clientId     = process.env.GOOGLE_CLIENT_ID     || await ask('Google Client ID:     ');
const clientSecret = process.env.GOOGLE_CLIENT_SECRET || await ask('Google Client Secret: ');

const authUrl = 'https://accounts.google.com/o/oauth2/auth?' + new URLSearchParams({
  client_id:    clientId,
  redirect_uri: 'urn:ietf:wg:oauth:2.0:oob',
  response_type:'code',
  scope:        'https://www.googleapis.com/auth/photoslibrary.readonly',
  access_type:  'offline',
  prompt:       'consent',
});

console.log('\nOpen this URL in your browser:\n');
console.log(authUrl);
console.log('\nGrant access, then paste the authorization code.\n');

const code = await ask('Authorization code: ');
rl.close();

const res = await fetch('https://oauth2.googleapis.com/token', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    client_id:     clientId,
    client_secret: clientSecret,
    code,
    redirect_uri:  'urn:ietf:wg:oauth:2.0:oob',
    grant_type:    'authorization_code',
  }),
});

const { refresh_token, error } = await res.json();
if (error) { console.error('\n✗ Error:', error); process.exit(1); }

console.log('\n✓ Done! Add these to GitHub Actions secrets (Settings → Secrets → Actions):\n');
console.log(`GOOGLE_CLIENT_ID=${clientId}`);
console.log(`GOOGLE_CLIENT_SECRET=${clientSecret}`);
console.log(`GOOGLE_REFRESH_TOKEN=${refresh_token}`);
console.log('\nAlso open Google Photos, create an album named "galiyara",');
console.log('copy the album ID from its URL and set it in cms/galiyara/config.json\n');
