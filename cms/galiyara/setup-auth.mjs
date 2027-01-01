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
 *   Required for Google Docs; also lists photos in private folders.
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

// OAuth desktop flow: loopback callback, no deprecated copy/paste authorization codes.
const { createServer } = await import('node:http');
const { randomBytes } = await import('node:crypto');
const { readFileSync, writeFileSync, existsSync } = await import('node:fs');
const { fileURLToPath } = await import('node:url');
console.log('Enable Google Drive API and create an OAuth Desktop app client first.');
console.log('Use an Internal app when eligible, or an External app in Production for durable refresh tokens.');
console.log('External apps left in Testing can require reconnection after seven days.');
const clientId = process.env.GOOGLE_CLIENT_ID || await ask('Google Client ID: ');
const clientSecret = process.env.GOOGLE_CLIENT_SECRET || await ask('Google Client Secret: ');
rl.close();
const state = randomBytes(24).toString('hex');
let finish;
const codePromise = new Promise(resolve => { finish = resolve; });
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname !== '/callback' || url.searchParams.get('state') !== state) {
    res.writeHead(400); res.end('Invalid authorization callback.'); return;
  }
  const code = url.searchParams.get('code');
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end(code ? 'Connected. Return to your terminal to finish setup.' : 'Authorization declined. Return to your terminal.');
  finish(code);
});
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const redirect_uri = `http://127.0.0.1:${server.address().port}/callback`;
const timer = setTimeout(() => finish(null), 300000);
try {
  const params = new URLSearchParams({ client_id: clientId, redirect_uri, response_type: 'code',
    scope: 'https://www.googleapis.com/auth/drive.readonly', access_type: 'offline', prompt: 'consent', state });
  console.log(`Open this URL in your browser:\nhttps://accounts.google.com/o/oauth2/v2/auth?${params}`);
  const code = await codePromise;
  if (!code) throw new Error('Authorization cancelled or timed out. Run setup again.');
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, code, redirect_uri, grant_type: 'authorization_code' }),
    signal: AbortSignal.timeout(30000)
  });
  const result = await response.json();
  if (!response.ok || !result.refresh_token) throw new Error('Google authorization failed or did not return a refresh token.');
  const values = { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret, GOOGLE_REFRESH_TOKEN: result.refresh_token };
  const envPath = fileURLToPath(new URL('../../.env', import.meta.url));
  const previous = existsSync(envPath) ? readFileSync(envPath, 'utf8') : '';
  const retained = previous.split('\n').filter(line => !Object.keys(values).some(key => line.startsWith(key + '='))).join('\n').trim();
  const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
  writeFileSync(envPath, retained + '\n' + Object.entries(values).map(([key,value]) => `${key}=${quote(value)}`).join('\n') + '\n', { mode: 0o600 });
  console.log('Saved credentials to the gitignored .env file. Do not commit or share it.');
  console.log('Add GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REFRESH_TOKEN from .env to GitHub Actions secrets.');
  console.log('Then replace the folder links in cms/docs/config.json and cms/galiyara/config.json.');
} finally {
  clearTimeout(timer);
  server.close();
}
