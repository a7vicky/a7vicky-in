#!/usr/bin/env node
/**
 * Google Docs → Site sync
 * ─────────────────────────────────────────────────────────────────
 * DROP-IN WORKFLOW — no config.json editing needed.
 *
 * To publish a new TECH article:
 *   1. Write in Google Docs.
 *   2. File → Share → Publish to web → Publish.
 *   3. Copy the Doc ID from the URL:
 *        docs.google.com/document/d/<DOC_ID>/edit
 *   4. Create  cms/tech/<slug>.json  — minimum required:
 *        { "docId": "<DOC_ID>", "topic": "sre", "date": "2025-01-15" }
 *      title, excerpt, readTime are auto-extracted from the doc.
 *   5. git add + commit → GitHub Actions syncs & deploys automatically.
 *      Or run locally: node cms/sync.mjs
 *
 * To publish a new SHYAHI poem / story:
 *   1-3. Same as above.
 *   4. Create  cms/shyahi/<slug>.json  — minimum required:
 *        { "docId": "<DOC_ID>", "type": "poem", "genre": "कविता",
 *          "date": "जनवरी २०२५", "datetime": "2025-01" }
 *   5. git add + commit → auto-deployed.
 * ─────────────────────────────────────────────────────────────────
 */

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'fs';
import { join, basename, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dir     = dirname(fileURLToPath(import.meta.url));
const root      = join(__dir, '..');
const blogDir   = join(root, '..', 'a7vicky-blog');
const shyahiDir = join(root, '..', 'a7vicky-shyahi');

// ── HTML utilities ────────────────────────────────────────────────────────

function decodeEntities(str) {
  return str
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}

function stripTags(html) {
  return decodeEntities(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}

function extractBody(html) {
  const m = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  return m ? m[1] : html;
}

function extractTitle(html) {
  const m = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  if (!m) return '';
  return m[1].replace(/\s*[-–—]\s*Google Docs\s*$/i, '').trim();
}

function extractExcerpt(html) {
  const body = extractBody(html);
  const m = body.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
  if (!m) return '';
  const text = stripTags(m[1]).replace(/\s+/g, ' ').trim();
  return text.length > 160 ? text.slice(0, 157) + '…' : text;
}

// ── HTML → Markdown ───────────────────────────────────────────────────────

function htmlToMarkdown(html) {
  let body = extractBody(html);

  body = body.replace(/<script[\s\S]*?<\/script>/gi, '');
  body = body.replace(/<style[\s\S]*?<\/style>/gi, '');
  body = body.replace(/<!--[\s\S]*?-->/g, '');

  body = body.replace(/<(b|strong)[^>]*>([\s\S]*?)<\/\1>/gi, (_, _t, c) => `**${stripTags(c)}**`);
  body = body.replace(/<(i|em)[^>]*>([\s\S]*?)<\/\1>/gi, (_, _t, c) => `*${stripTags(c)}*`);
  body = body.replace(/<(s|del)[^>]*>([\s\S]*?)<\/\1>/gi, (_, _t, c) => `~~${stripTags(c)}~~`);
  body = body.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, c) => `\`${stripTags(c)}\``);
  body = body.replace(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi,
    (_, href, text) => `[${stripTags(text)}](${href})`);
  body = body.replace(/<span[^>]*font-weight:\s*700[^>]*>([\s\S]*?)<\/span>/gi, (_, c) => `**${stripTags(c)}**`);
  body = body.replace(/<span[^>]*font-style:\s*italic[^>]*>([\s\S]*?)<\/span>/gi, (_, c) => `*${stripTags(c)}*`);

  for (const [n, hashes] of [['1','#'],['2','##'],['3','###'],['4','####']]) {
    const re = new RegExp(`<h${n}[^>]*>([\\s\\S]*?)<\\/h${n}>`, 'gi');
    body = body.replace(re, (_, c) => `\n${hashes} ${stripTags(c).trim()}\n`);
  }

  body = body.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, c) => `\n\`\`\`\n${stripTags(c)}\n\`\`\`\n`);
  body = body.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, c) => `\n- ${stripTags(c).trim()}`);
  body = body.replace(/<\/[uo]l>/gi, '\n');
  body = body.replace(/<[uo]l[^>]*>/gi, '');
  body = body.replace(/<hr[^>]*>/gi, '\n---\n');
  body = body.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (_, c) => {
    const text = stripTags(c).trim();
    return text ? `\n${text}\n` : '\n';
  });

  body = body.replace(/<[^>]+>/g, '');
  body = decodeEntities(body);
  return body.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ── HTML → Shyahi stanzas / paragraphs ───────────────────────────────────

function htmlToShyahiPiece(html, meta) {
  const body = extractBody(html);
  const paraRe = /<p[^>]*>([\s\S]*?)<\/p>/gi;
  const paras = [];
  let m;
  while ((m = paraRe.exec(body)) !== null) {
    paras.push(decodeEntities(stripTags(m[1]).trim()));
  }

  if (meta.type === 'poem') {
    const stanzas = [];
    let cur = [];
    for (const p of paras) {
      if (!p) { if (cur.length) { stanzas.push(cur); cur = []; } }
      else cur.push(p);
    }
    if (cur.length) stanzas.push(cur);
    return { ...meta, stanzas };
  }

  return { ...meta, paragraphs: paras.filter(Boolean) };
}

// ── Fetch a published Google Doc ──────────────────────────────────────────

async function fetchDoc(docId) {
  const url = `https://docs.google.com/document/d/${docId}/pub`;
  process.stdout.write(`  fetching … `);
  const res = await fetch(url, {
    headers: { 'User-Agent': 'a7vicky-cms-sync/2.0' },
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const html = await res.text();
  process.stdout.write('ok\n');
  return html;
}

// ── Read all .json files from a CMS sub-directory ─────────────────────────

function readCmsDir(subdir) {
  const dir = join(__dir, subdir);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(f => f.endsWith('.json'))
    .map(f => {
      const data = JSON.parse(readFileSync(join(dir, f), 'utf8'));
      if (!data.slug) data.slug = basename(f, '.json');
      return data;
    });
}

// ── Sync tech blog posts ──────────────────────────────────────────────────

async function syncTech() {
  const posts = readCmsDir('tech').filter(p => p.docId && !p.docId.startsWith('REPLACE'));
  if (!posts.length) {
    console.log('  no tech docs configured — add real docIds to cms/tech/*.json');
    return;
  }

  for (const post of posts) {
    try {
      const html    = await fetchDoc(post.docId);
      const title   = post.title   || extractTitle(html) || post.slug;
      const excerpt = post.excerpt || extractExcerpt(html);
      const topic   = post.topic   || 'general';
      const date    = post.date    || new Date().toISOString().slice(0, 10);
      const md      = htmlToMarkdown(html);

      const topicDir = join(blogDir, 'posts', topic);
      if (!existsSync(topicDir)) mkdirSync(topicDir, { recursive: true });

      const frontmatter = [
        '---',
        `title: "${title.replace(/"/g, '\\"')}"`,
        `topic: ${topic}`,
        `date: "${date}"`,
        `readTime: "${post.readTime || '5 min read'}"`,
        `excerpt: "${excerpt.replace(/"/g, '\\"')}"`,
        '---\n',
      ].join('\n');

      writeFileSync(join(topicDir, `${post.slug}.md`), frontmatter + md);
      console.log(`  ✓ posts/${topic}/${post.slug}.md`);
    } catch (e) {
      console.error(`  ✗ ${post.slug}: ${e.message}`);
    }
  }
}

// ── Sync shyahi pieces ────────────────────────────────────────────────────

async function syncShyahi() {
  const toSync = readCmsDir('shyahi').filter(p => p.docId && !p.docId.startsWith('REPLACE'));
  if (!toSync.length) {
    console.log('  no shyahi docs configured — add real docIds to cms/shyahi/*.json');
    return;
  }

  const piecesPath = join(shyahiDir, 'pieces.json');
  const existing   = existsSync(piecesPath)
    ? JSON.parse(readFileSync(piecesPath, 'utf8'))
    : { pieces: [] };

  for (const meta of toSync) {
    try {
      const html  = await fetchDoc(meta.docId);
      const piece = htmlToShyahiPiece(html, {
        slug:     meta.slug,
        title:    meta.title    || extractTitle(html) || meta.slug,
        genre:    meta.genre    || 'गद्य',
        date:     meta.date     || new Date().toLocaleDateString('hi-IN', { month: 'long', year: 'numeric' }),
        datetime: meta.datetime || new Date().toISOString().slice(0, 7),
        type:     meta.type     || 'prose',
        dropCap:  meta.dropCap  ?? (meta.type === 'prose'),
      });

      const idx = existing.pieces.findIndex(p => p.slug === meta.slug);
      if (idx >= 0) existing.pieces[idx] = piece;
      else existing.pieces.unshift(piece);

      console.log(`  ✓ shyahi/${meta.slug}`);
    } catch (e) {
      console.error(`  ✗ ${meta.slug}: ${e.message}`);
    }
  }

  writeFileSync(piecesPath, JSON.stringify(existing, null, 2));
  console.log(`  → pieces.json updated (${existing.pieces.length} pieces)`);
}

// ── Main ──────────────────────────────────────────────────────────────────

console.log('\n▸ Syncing tech posts from cms/tech/…');
await syncTech();

console.log('\n▸ Syncing shyahi pieces from cms/shyahi/…');
await syncShyahi();

console.log('\nDone.\n');
