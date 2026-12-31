#!/usr/bin/env node
/**
 * File-based CMS sync
 * ───────────────────────────────────────────────────────────────────────
 * DROP A FILE, RUN SYNC, COMMIT.
 *
 * TECH POSTS — drop in  cms/tech/
 *   • slug.html   Export from Google Docs: File → Download → Web Page (.html)
 *   • slug.md     Paste from "Docs to Markdown" add-on, or write directly
 *   • slug.json   (optional) metadata override: { topic, date, readTime, excerpt }
 *   slug = filename without extension = URL slug of the post
 *
 * SHYAHI PIECES — drop in  cms/shyahi/
 *   • slug.html   Google Docs HTML export
 *   • slug.md     Markdown — blank lines separate stanzas (for poems)
 *   • slug.json   (required for new pieces) metadata:
 *                 { type:"poem"|"prose", genre:"कविता", date:"जनवरी २०२५", datetime:"2025-01" }
 *
 * Run:  node cms/sync.mjs
 * ───────────────────────────────────────────────────────────────────────
 */

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'fs';
import { join, basename, extname, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dir     = dirname(fileURLToPath(import.meta.url));
const root      = join(__dir, '..');
const blogDir   = join(root, '..', 'a7vicky-blog');
const shyahiDir = join(root, '..', 'a7vicky-shyahi');

// ── Utilities ──────────────────────────────────────────────────────────────

function decodeEntities(s) {
  return s.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>')
           .replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&nbsp;/g,' ')
           .replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(+n));
}

function stripTags(html) {
  return decodeEntities(html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim());
}

function extractBody(html) {
  const m = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  return m ? m[1] : html;
}

function extractTitle(html) {
  const m = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  return m ? m[1].replace(/\s*[-–—]\s*Google Docs\s*$/i,'').trim() : '';
}

function extractExcerpt(html) {
  const body = extractBody(html);
  const m = body.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
  if (!m) return '';
  const t = stripTags(m[1]).replace(/\s+/g,' ').trim();
  return t.length > 160 ? t.slice(0,157)+'…' : t;
}

// ── HTML → Markdown ────────────────────────────────────────────────────────

function htmlToMarkdown(html) {
  let b = extractBody(html);
  b = b.replace(/<script[\s\S]*?<\/script>/gi,'');
  b = b.replace(/<style[\s\S]*?<\/style>/gi,'');
  b = b.replace(/<!--[\s\S]*?-->/g,'');

  b = b.replace(/<(b|strong)[^>]*>([\s\S]*?)<\/\1>/gi,(_,_t,c)=>`**${stripTags(c)}**`);
  b = b.replace(/<(i|em)[^>]*>([\s\S]*?)<\/\1>/gi,(_,_t,c)=>`*${stripTags(c)}*`);
  b = b.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi,(_,c)=>`\`${stripTags(c)}\``);
  b = b.replace(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi,(_,href,t)=>`[${stripTags(t)}](${href})`);
  b = b.replace(/<span[^>]*font-weight:\s*700[^>]*>([\s\S]*?)<\/span>/gi,(_,c)=>`**${stripTags(c)}**`);
  b = b.replace(/<span[^>]*font-style:\s*italic[^>]*>([\s\S]*?)<\/span>/gi,(_,c)=>`*${stripTags(c)}*`);

  for (const [n,h] of [['1','#'],['2','##'],['3','###'],['4','####']]) {
    b = b.replace(new RegExp(`<h${n}[^>]*>([\\s\\S]*?)<\\/h${n}>`, 'gi'),
      (_,c) => `\n${h} ${stripTags(c).trim()}\n`);
  }

  b = b.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi,(_,c)=>`\n\`\`\`\n${stripTags(c)}\n\`\`\`\n`);
  b = b.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi,(_,c)=>`\n- ${stripTags(c).trim()}`);
  b = b.replace(/<\/[uo]l>/gi,'\n');
  b = b.replace(/<[uo]l[^>]*>/gi,'');
  b = b.replace(/<hr[^>]*>/gi,'\n---\n');
  b = b.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi,(_,c)=>{
    const t = stripTags(c).trim(); return t ? `\n${t}\n` : '\n';
  });
  b = b.replace(/<[^>]+>/g,'');
  b = decodeEntities(b);
  return b.replace(/\r\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}

// ── HTML → Shyahi stanzas ──────────────────────────────────────────────────

function htmlToShyahiPiece(html, meta) {
  const body = extractBody(html);
  const paraRe = /<p[^>]*>([\s\S]*?)<\/p>/gi;
  const paras = [];
  let m;
  while ((m = paraRe.exec(body)) !== null)
    paras.push(decodeEntities(stripTags(m[1]).trim()));

  return buildShyahiPiece(paras, meta);
}

function mdToShyahiPiece(md, meta) {
  const paras = md.split(/\n{2,}/).map(b => b.replace(/\n/g,' ').trim()).filter(Boolean);
  return buildShyahiPiece(paras, meta);
}

function buildShyahiPiece(paras, meta) {
  if (meta.type === 'poem') {
    const stanzas = [];
    let cur = [];
    for (const p of paras) {
      if (!p) { if (cur.length) { stanzas.push(cur); cur = []; } }
      else {
        // Each line in a stanza may be separated by \n inside paragraph
        const lines = p.split('\n').map(l=>l.trim()).filter(Boolean);
        if (lines.length > 1) { cur.push(...lines); }
        else { cur.push(p); }
      }
    }
    if (cur.length) stanzas.push(cur);
    return { ...meta, stanzas };
  }
  return { ...meta, paragraphs: paras.filter(Boolean) };
}

// ── Read a CMS dir entry (content + optional meta) ─────────────────────────

function readCmsEntry(dir, baseName) {
  const htmlPath = join(dir, baseName + '.html');
  const mdPath   = join(dir, baseName + '.md');
  const jsonPath = join(dir, baseName + '.json');

  const meta = existsSync(jsonPath)
    ? JSON.parse(readFileSync(jsonPath, 'utf8'))
    : {};
  meta.slug = meta.slug || baseName;

  if (existsSync(htmlPath)) {
    return { content: readFileSync(htmlPath, 'utf8'), format: 'html', meta };
  }
  if (existsSync(mdPath)) {
    return { content: readFileSync(mdPath, 'utf8'), format: 'md', meta };
  }
  return null;
}

// ── Discover content files in a CMS sub-dir ───────────────────────────────

function listBases(subdir) {
  const dir = join(__dir, subdir);
  if (!existsSync(dir)) return [];
  const seen = new Set();
  readdirSync(dir).forEach(f => {
    const ext = extname(f);
    if (['.html','.md','.json'].includes(ext))
      seen.add(basename(f, ext));
  });
  return [...seen];
}

// ── Sync tech posts ────────────────────────────────────────────────────────

async function syncTech() {
  const bases = listBases('tech');
  if (!bases.length) {
    console.log('  no files in cms/tech/ — drop a .html or .md file to add a post');
    return;
  }

  for (const base of bases) {
    const entry = readCmsEntry(join(__dir, 'tech'), base);
    if (!entry) continue;

    const { content, format, meta } = entry;
    const md = format === 'html' ? htmlToMarkdown(content) : content;

    const title   = meta.title   || (format === 'html' ? extractTitle(content) : '') || base;
    const excerpt = meta.excerpt || (format === 'html' ? extractExcerpt(content) : md.split('\n')[0] || '');
    const topic   = meta.topic   || 'general';
    const date    = meta.date    || new Date().toISOString().slice(0,10);

    const topicDir = join(blogDir, 'posts', topic);
    if (!existsSync(topicDir)) mkdirSync(topicDir, { recursive: true });

    const fm = [
      '---',
      `title: "${title.replace(/"/g,'\\"')}"`,
      `topic: ${topic}`,
      `date: "${date}"`,
      `readTime: "${meta.readTime || '5 min read'}"`,
      `excerpt: "${excerpt.replace(/"/g,'\\"')}"`,
      '---\n',
    ].join('\n');

    const dest = join(topicDir, `${meta.slug}.md`);
    writeFileSync(dest, fm + md);
    console.log(`  ✓ posts/${topic}/${meta.slug}.md`);
  }
}

// ── Sync shyahi pieces ─────────────────────────────────────────────────────

async function syncShyahi() {
  const bases = listBases('shyahi');
  if (!bases.length) {
    console.log('  no files in cms/shyahi/ — drop a .html or .md + .json to add a piece');
    return;
  }

  const piecesPath = join(shyahiDir, 'pieces.json');
  const existing   = existsSync(piecesPath)
    ? JSON.parse(readFileSync(piecesPath, 'utf8'))
    : { pieces: [] };

  for (const base of bases) {
    const entry = readCmsEntry(join(__dir, 'shyahi'), base);
    if (!entry) continue;

    const { content, format, meta } = entry;
    const title    = meta.title    || (format === 'html' ? extractTitle(content) : '') || base;
    const piece    = format === 'html'
      ? htmlToShyahiPiece(content, { ...meta, title, type: meta.type || 'prose', genre: meta.genre || 'गद्य', slug: meta.slug })
      : mdToShyahiPiece(content,   { ...meta, title, type: meta.type || 'prose', genre: meta.genre || 'गद्य', slug: meta.slug });

    const idx = existing.pieces.findIndex(p => p.slug === meta.slug);
    if (idx >= 0) existing.pieces[idx] = piece;
    else existing.pieces.unshift(piece);

    console.log(`  ✓ shyahi/${meta.slug}`);
  }

  writeFileSync(piecesPath, JSON.stringify(existing, null, 2));
  console.log(`  → pieces.json (${existing.pieces.length} pieces)`);
}


// ── Sync Google Photos → galiyara/photos.json ─────────────────────────────

async function syncGaliyara() {
  const configPath = join(__dir, 'galiyara', 'config.json');
  if (!existsSync(configPath)) {
    console.log('  no cms/galiyara/config.json — skipping');
    return;
  }

  const config = JSON.parse(readFileSync(configPath, 'utf8'));
  if (!config.albumId || config.albumId.startsWith('REPLACE')) {
    console.log('  no album ID in cms/galiyara/config.json — skipping');
    return;
  }

  const clientId     = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;

  if (!clientId || !clientSecret || !refreshToken) {
    console.log('  missing GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN — run cms/galiyara/setup-auth.mjs first');
    return;
  }

  // Exchange refresh token for access token
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId, client_secret: clientSecret,
      refresh_token: refreshToken, grant_type: 'refresh_token',
    }),
  });
  const { access_token, error } = await tokenRes.json();
  if (error) { console.error('  ✗ token error:', error); return; }

  // Fetch photos from album
  const photos = [];
  let pageToken = '';
  do {
    const body = { albumId: config.albumId, pageSize: 100 };
    if (pageToken) body.pageToken = pageToken;
    const res = await fetch('https://photoslibrary.googleapis.com/v1/mediaItems:search', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    for (const item of (data.mediaItems || [])) {
      if (!item.mimeType?.startsWith('image/')) continue;
      const override = config.captions?.[item.id] || {};
      photos.push({
        id:      item.id,
        url:     item.baseUrl + '=w2048',
        thumb:   item.baseUrl + '=w700',
        caption: override.text || '',
        date:    override.date || item.mediaMetadata?.creationTime?.slice(0, 7) || '',
        w:       +(item.mediaMetadata?.width  || 0),
        h:       +(item.mediaMetadata?.height || 0),
      });
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken && photos.length < (config.maxPhotos || 100));

  const dest = join(root, 'galiyara', 'photos.json');
  writeFileSync(dest, JSON.stringify({ photos }, null, 2));
  console.log(`  ✓ galiyara/photos.json (${photos.length} photos)`);
}
// ── Main ───────────────────────────────────────────────────────────────────

console.log('\n▸ Syncing tech posts from cms/tech/…');
await syncTech();

console.log('\n▸ Syncing shyahi pieces from cms/shyahi/…');
await syncShyahi();

console.log('\n▸ Syncing Google Photos → galiyara…');
await syncGaliyara();

console.log('\nDone.\n');
