#!/usr/bin/env node
/**
 * Google Docs → Site sync
 *
 * Setup:
 *   1. Write your post in Google Docs.
 *   2. File → Share → Publish to web → Publish (make it public).
 *   3. Copy the Doc ID from the URL:
 *      https://docs.google.com/document/d/DOC_ID_HERE/edit
 *   4. Add it to cms/config.json under "tech" or "shyahi".
 *   5. Run: node cms/sync.mjs
 *
 * No API keys needed — uses the public "Publish to web" URL.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dir     = dirname(fileURLToPath(import.meta.url));
const root      = join(__dir, '..');
const blogDir   = join(root, '..', 'a7vicky-blog');
const shyahiDir = join(root, '..', 'a7vicky-shyahi');

const config = JSON.parse(readFileSync(join(__dir, 'config.json'), 'utf8'));

// ── Utilities ──────────────────────────────────────────────────────────────

function decodeEntities(str) {
  return str
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n)));
}

function stripTags(html) {
  return decodeEntities(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}

function extractBody(html) {
  const m = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  return m ? m[1] : html;
}

// ── HTML → Markdown ────────────────────────────────────────────────────────

function htmlToMarkdown(html) {
  let body = extractBody(html);

  body = body.replace(/<script[\s\S]*?<\/script>/gi, '');
  body = body.replace(/<style[\s\S]*?<\/style>/gi, '');
  body = body.replace(/<!--[\s\S]*?-->/g, '');

  body = body.replace(/<(b|strong)[^>]*>([\s\S]*?)<\/\1>/gi, (_, _t, c) => `**${stripTags(c)}**`);
  body = body.replace(/<(i|em)[^>]*>([\s\S]*?)<\/\1>/gi, (_, _t, c) => `*${stripTags(c)}*`);
  body = body.replace(/<(s|strike|del)[^>]*>([\s\S]*?)<\/\1>/gi, (_, _t, c) => `~~${stripTags(c)}~~`);
  body = body.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, c) => `\`${stripTags(c)}\``);
  body = body.replace(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, text) => `[${stripTags(text)}](${href})`);

  // Google Docs uses inline styles for bold/italic
  body = body.replace(/<span[^>]*style="[^"]*font-weight:\s*700[^"]*"[^>]*>([\s\S]*?)<\/span>/gi, (_, c) => `**${stripTags(c)}**`);
  body = body.replace(/<span[^>]*style="[^"]*font-style:\s*italic[^"]*"[^>]*>([\s\S]*?)<\/span>/gi, (_, c) => `*${stripTags(c)}*`);

  body = body.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, (_, c) => `\n# ${stripTags(c)}\n`);
  body = body.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (_, c) => `\n## ${stripTags(c)}\n`);
  body = body.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, (_, c) => `\n### ${stripTags(c)}\n`);
  body = body.replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, (_, c) => `\n#### ${stripTags(c)}\n`);

  body = body.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, c) => `\n\`\`\`\n${stripTags(c)}\n\`\`\`\n`);

  body = body.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, c) => `\n- ${stripTags(c).trim()}`);
  body = body.replace(/<\/ul>|<\/ol>/gi, '\n');
  body = body.replace(/<ul[^>]*>|<ol[^>]*>/gi, '');

  body = body.replace(/<hr[^>]*>/gi, '\n---\n');

  body = body.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (_, c) => {
    const text = stripTags(c).trim();
    return text ? `\n${text}\n` : '\n';
  });

  body = body.replace(/<[^>]+>/g, '');
  body = decodeEntities(body);
  body = body.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

  return body;
}

// ── HTML → Shyahi piece ────────────────────────────────────────────────────

function htmlToShyahiPiece(html, meta) {
  const body   = extractBody(html);
  const paraRe = /<p[^>]*>([\s\S]*?)<\/p>/gi;
  const paragraphs = [];
  let m;
  while ((m = paraRe.exec(body)) !== null) {
    paragraphs.push(decodeEntities(stripTags(m[1]).trim()));
  }

  if (meta.type === 'poem') {
    const stanzas = [];
    let current = [];
    for (const p of paragraphs) {
      if (!p) {
        if (current.length) { stanzas.push(current); current = []; }
      } else {
        current.push(p);
      }
    }
    if (current.length) stanzas.push(current);
    return { ...meta, stanzas };
  } else {
    return { ...meta, paragraphs: paragraphs.filter(Boolean) };
  }
}

// ── Fetch a published Google Doc ───────────────────────────────────────────

async function fetchDoc(docId) {
  const url = `https://docs.google.com/document/d/${docId}/pub`;
  console.log(`  Fetching ${url}`);
  const res = await fetch(url, {
    headers: { 'User-Agent': 'a7vicky-site-sync/1.0' },
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

// ── Sync tech posts ────────────────────────────────────────────────────────

async function syncTech() {
  const posts = config.tech.filter(p => p.docId && !p.docId.startsWith('REPLACE'));
  if (!posts.length) {
    console.log('  Tech: no real docIds configured yet — skipping.');
    return;
  }

  for (const post of posts) {
    try {
      const html     = await fetchDoc(post.docId);
      const md       = htmlToMarkdown(html);
      const topicDir = join(blogDir, 'posts', post.topic);
      if (!existsSync(topicDir)) mkdirSync(topicDir, { recursive: true });

      const frontmatter = [
        '---',
        `title: "${post.title}"`,
        `topic: ${post.topic}`,
        `date: "${post.date}"`,
        `readTime: "${post.readTime || '5 min read'}"`,
        `excerpt: "${post.excerpt || ''}"`,
        '---',
        '',
      ].join('\n');

      writeFileSync(join(topicDir, `${post.slug}.md`), frontmatter + md);
      console.log(`  ✓ tech/${post.topic}/${post.slug}.md`);
    } catch (e) {
      console.error(`  ✗ ${post.slug}: ${e.message}`);
    }
  }
}

// ── Sync shyahi pieces ─────────────────────────────────────────────────────

async function syncShyahi() {
  const toSync = config.shyahi.filter(p => p.docId && !p.docId.startsWith('REPLACE'));
  if (!toSync.length) {
    console.log('  Shyahi: no real docIds configured yet — skipping.');
    return;
  }

  const piecesPath = join(shyahiDir, 'pieces.json');
  let existing = { pieces: [] };
  if (existsSync(piecesPath)) {
    existing = JSON.parse(readFileSync(piecesPath, 'utf8'));
  }

  for (const meta of toSync) {
    try {
      const html  = await fetchDoc(meta.docId);
      const piece = htmlToShyahiPiece(html, meta);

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

// ── Main ───────────────────────────────────────────────────────────────────

console.log('\n▸ Syncing tech posts…');
await syncTech();

console.log('\n▸ Syncing shyahi pieces…');
await syncShyahi();

console.log('\nDone.\n');
