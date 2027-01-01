#!/usr/bin/env node
/**
 * YouTube Music → mehfil/songs.json sync
 * ─────────────────────────────────────────────────────
 * MANUAL MODE (no API key needed):
 *   Edit cms/mehfil/playlist.json with video IDs + metadata.
 *   Run: node cms/mehfil/sync.mjs
 *   → Builds mehfil/songs.json with YouTube thumbnail URLs auto-filled.
 *
 * AUTO MODE (fetches title/artist/duration from YouTube API):
 *   Set env var: YOUTUBE_API_KEY=your_key
 *   Get a free key: console.cloud.google.com → YouTube Data API v3 → API Key
 *   Run: node cms/mehfil/sync.mjs
 *
 * How to get a YouTube Music video ID:
 *   Open the song in YouTube Music → copy the URL
 *   https://music.youtube.com/watch?v=VIDEO_ID_HERE
 *   ─────────────────────────────────────────────────
 */

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dir    = dirname(fileURLToPath(import.meta.url));
const root     = join(__dir, '..', '..');
const mehfilDir = join(root, 'mehfil');

const playlist = JSON.parse(readFileSync(join(__dir, 'playlist.json'), 'utf8'));
const apiKey   = process.env.YOUTUBE_API_KEY;

async function fetchYtMetadata(ids) {
  if (!apiKey || !ids.length) return {};
  const url = `https://www.googleapis.com/youtube/v3/videos?id=${ids.join(',')}&part=snippet,contentDetails&key=${apiKey}`;
  process.stdout.write(`  fetching YouTube metadata for ${ids.length} videos… `);
  const res  = await fetch(url);
  const data = await res.json();
  if (data.error) { console.error('\n  ✗', data.error.message); return {}; }
  process.stdout.write('ok\n');

  const map = {};
  for (const item of data.items || []) {
    const dur = item.contentDetails?.duration || '';
    // Convert ISO 8601 duration PT4M43S → 4:43
    const m = dur.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    const h = +(m?.[1] || 0), min = +(m?.[2] || 0), sec = +(m?.[3] || 0);
    const fmtDur = h
      ? `${h}:${String(min).padStart(2,'0')}:${String(sec).padStart(2,'0')}`
      : `${min}:${String(sec).padStart(2,'0')}`;

    map[item.id] = {
      title:  item.snippet?.title || '',
      artist: item.snippet?.channelTitle || '',
      album:  '',
      duration: fmtDur,
    };
  }
  return map;
}

// IDs that have no title yet → fetch
const toFetch = apiKey
  ? playlist.songs.filter(s => !s.title || s.title === s.id).map(s => s.id)
  : [];

const ytMeta = await fetchYtMetadata(toFetch);

// Validate: YouTube video ID is always exactly 11 alphanumeric/-/_ chars
const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;
// Strip any HTML/markup characters from text fields before writing to JSON
function sanitizeText(s) {
  return String(s || '').replace(/[<>"'&]/g, '').trim().slice(0, 300);
}

const songs = playlist.songs
  .filter(s => {
    if (!YT_ID_RE.test(s.id)) {
      console.warn(`  ⚠ skipping invalid video ID: ${s.id}`);
      return false;
    }
    return true;
  })
  .map(s => {
    const meta = ytMeta[s.id] || {};
    return {
      id:       s.id,   // already validated above
      title:    sanitizeText(s.title    || meta.title    || s.id),
      artist:   sanitizeText(s.artist   || meta.artist   || ''),
      album:    sanitizeText(s.album    || meta.album    || ''),
      duration: sanitizeText(s.duration || meta.duration || ''),
      thumb:    `https://img.youtube.com/vi/${s.id}/hqdefault.jpg`,
      url:      `https://music.youtube.com/watch?v=${s.id}`,
    };
  });

writeFileSync(join(mehfilDir, 'songs.json'), JSON.stringify({ songs }, null, 2));
console.log(`  ✓ mehfil/songs.json (${songs.length} songs)`);
