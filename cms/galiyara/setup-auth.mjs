#!/usr/bin/env node
/**
 * Google Drive setup for galiyara photo gallery.
 *
 * TWO MODES — pick the one that fits your folder:
 *
 * ── MODE 1: Public folder + API key (simplest, recommended) ──────────────
 *   Works when your Drive folder is shared as "Anyone with the link can view".
 *   No OAuth dance. One API key, done.
 *
 *   Steps:
 *     1. console.cloud.google.com → create/select a project
 *     2. APIs & Services → Library → search "Google Drive API" → Enable
 *     3. APIs & Services → Credentials → + Create Credentials → API key
 *        Copy the key. (Optionally restrict it to Drive API only.)
 *     4. Open Google Drive → create a folder (e.g. "galiyara")
 *     5. Right-click folder → Share → Anyone with the link → Viewer → Done
 *     6. Copy the folder ID from the URL:
 *        drive.google.com/drive/folders/  ←THIS_PART_HERE→
 *     7. Set in cms/galiyara/config.json:   "folderId": "…"
 *     8. Set env var:  GOOGLE_API_KEY=your_key
 *        For local:    export GOOGLE_API_KEY=...
 *        For GitHub Actions: Settings → Secrets → Actions → New secret
 *     9. Upload photos to that folder (any name, description = caption).
 *    10. Run:  node cms/sync.mjs --only galiyara
 *        Or:   ./publish.sh --galiyara
 *
 * ── MODE 2: Private folder + OAuth ──────────────────────────────────────
 *   Works for any folder, even private. Needs a one-time OAuth setup.
 *   Run this script with --oauth flag: node cms/galiyara/setup-auth.mjs --oauth
 *
 * ── Photo captions ───────────────────────────────────────────────────────
 *   - Add a Description to any file in Drive → it becomes the caption.
 *   - Fallback: filename without extension becomes the caption.
 *   - Override: add the file's Drive ID to cms/galiyara/config.json captions.
 *
 * ── Photo ordering ───────────────────────────────────────────────────────
 *   "orderBy" in config.json controls sort:
 *     "createdTime desc"  — newest first (default)
 *     "name"              — alphabetical by filename
 *     "modifiedTime desc" — last modified first
 */

import { createInterface } from 'readline';

const rl = createInterface({ input: process.stdin, output: process.stdout });
const ask = q => new Promise(r => rl.question(q, r));
const isOAuth = process.argv.includes('--oauth');

if (!isOAuth) {
  console.log(`
── Galiyara → Google Drive (Mode 1: Public folder + API key) ──────────────

Steps:
  1. Go to  https://console.cloud.google.com
  2. APIs & Services → Library → "Google Drive API" → Enable
  3. APIs & Services → Credentials → + Create Credentials → API key
  4. In Google Drive: create a folder, right-click → Share →
     "Anyone with the link" → Viewer → Done
  5. Copy folder ID from the URL:
       drive.google.com/drive/folders/  ←FOLDER_ID_HERE→
  6. Set in  cms/galiyara/config.json:  "folderId": "<paste here>"
  7. Set env var:
       Local:           export GOOGLE_API_KEY=<your key>
       GitHub Actions:  Settings → Secrets → Actions → GOOGLE_API_KEY
  8. Upload photos to the folder (use file Description field for captions)
  9. Run:  ./publish.sh --galiyara

For a private folder, run:  node cms/galiyara/setup-auth.mjs --oauth
`);
  rl.close();
  process.exit(0);
}

// ── OAuth mode ──────────────────────────────────────────────────────────────

console.log('\n── Galiyara → Google Drive (Mode 2: OAuth for private folders) ────────\n');
console.log('Prerequisites:');
console.log('  1. console.cloud.google.com → project → Enable "Google Drive API"');
console.log('  2. OAuth consent screen → External → add your email as test user');
console.log('  3. Credentials → OAuth 2.0 Client ID → Desktop app → copy ID + Secret\n');

const clientId     = process.env.GOOGLE_CLIENT_ID     || await ask('Google Client ID:     ');
const clientSecret = process.env.GOOGLE_CLIENT_SECRET || await ask('Google Client Secret: ');

const authUrl = 'https://accounts.google.com/o/oauth2/auth?' + new URLSearchParams({
  client_id:     clientId,
  redirect_uri:  'urn:ietf:wg:oauth:2.0:oob',
  response_type: 'code',
  scope:         'https://www.googleapis.com/auth/drive.readonly',
  access_type:   'offline',
  prompt:        'consent',
});

console.log('\nOpen this URL in your browser:\n');
console.log(authUrl);
console.log('\nGrant access → paste the authorization code below.\n');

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
console.log('\nNote: even with OAuth, photos must be "Anyone with the link can view"');
console.log('so the gallery page can load them in visitors\' browsers.\n');
console.log('Then set "folderId" in cms/galiyara/config.json and run ./publish.sh --galiyara\n');
