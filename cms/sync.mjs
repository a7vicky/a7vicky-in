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
await syncTechStatic();

console.log('\n▸ Syncing shyahi pieces from cms/shyahi/…');
await syncShyahi();

console.log('\n▸ Syncing Google Photos → galiyara…');
await syncGaliyara();

console.log('\nDone.\n');

// ── Markdown → HTML ───────────────────────────────────────────────────────

function escHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function markdownToHtml(md) {
  // fenced code blocks first
  let h = md.replace(/```(\w*)\n([\s\S]*?)```/g, (_,lang,code) =>
    `<pre><code class="language-${lang}">${escHtml(code.trim())}</code></pre>`);
  // inline code
  h = h.replace(/`([^`\n]+)`/g, (_,c) => `<code>${escHtml(c)}</code>`);
  // headings
  h = h.replace(/^#### (.+)$/gm,'<h4>$1</h4>');
  h = h.replace(/^### (.+)$/gm,'<h3>$1</h3>');
  h = h.replace(/^## (.+)$/gm,'<h2>$1</h2>');
  h = h.replace(/^# (.+)$/gm,'<h1>$1</h1>');
  // bold/italic
  h = h.replace(/\*\*\*(.+?)\*\*\*/g,'<strong><em>$1</em></strong>');
  h = h.replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>');
  h = h.replace(/\*([^*\n]+?)\*/g,'<em>$1</em>');
  // hr
  h = h.replace(/^---+$/gm,'<hr>');
  // blockquotes
  h = h.replace(/^> (.+)$/gm,'<blockquote><p>$1</p></blockquote>');
  // unordered lists
  h = h.replace(/(^- .+\n?)+/gm, block =>
    '<ul>' + block.split('\n').filter(Boolean).map(l => `<li>${l.replace(/^- /,'')}</li>`).join('') + '</ul>');
  // ordered lists
  h = h.replace(/(^\d+\. .+\n?)+/gm, block =>
    '<ol>' + block.split('\n').filter(Boolean).map(l => `<li>${l.replace(/^\d+\. /,'')}</li>`).join('') + '</ol>');
  // links + images — validate URL scheme to prevent javascript: XSS baked into generated HTML
  function safeUrl(u) {
    return /^(https?:\/\/|mailto:|\/#?|\/[^/])/.test(u.trim()) ? u : '#';
  }
  h = h.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_,alt,url) => `<img src="${safeUrl(url)}" alt="${escHtml(alt)}">`);
  h = h.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_,text,url) => `<a href="${safeUrl(url)}">${text}</a>`);
  // paragraphs
  const blocks = h.split(/\n{2,}/);
  h = blocks.map(b => {
    b = b.trim();
    if (!b) return '';
    if (/^<(h[1-6]|ul|ol|pre|blockquote|hr)/.test(b)) return b;
    return `<p>${b.replace(/\n/g,' ')}</p>`;
  }).join('\n');
  return h;
}

function postPageHtml(post, contentHtml) {
  const d = new Date(post.date).toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'});
  return `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>${escHtml(post.title)} · @a7vicky/tech</title>
  <meta name="description" content="${escHtml(post.excerpt||'')}"/>
  <link rel="preconnect" href="https://fonts.googleapis.com"/>
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin/>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet"/>
  <style>
    :root{--bg:#faf7f0;--bg-2:#f4efe3;--bg-3:#ede7d7;--surface:rgba(250,247,240,0.88);--text:#1a1510;--text-2:#5a4f42;--text-3:#9a8d7e;--border:rgba(26,21,16,0.08);--border-s:rgba(26,21,16,0.14);--accent:#6366f1;--accent-h:#4f46e5;--accent-surf:rgba(99,102,241,0.07);--shadow-sm:0 1px 3px rgba(26,21,16,0.07);--shadow-md:0 4px 16px rgba(26,21,16,0.08);--grain-o:0.045;--t:0.4s ease;}
    [data-theme="dark"]{--bg:#12100c;--bg-2:#1c1915;--bg-3:#252018;--surface:rgba(28,25,20,0.90);--text:#f0ebe0;--text-2:#a89880;--text-3:#5c5245;--border:rgba(240,235,224,0.08);--border-s:rgba(240,235,224,0.14);--accent:#818cf8;--accent-h:#6366f1;--accent-surf:rgba(129,140,248,0.08);--shadow-sm:0 1px 3px rgba(0,0,0,0.3);--shadow-md:0 4px 16px rgba(0,0,0,0.3);--grain-o:0.06;}
    *,*::before,*::after{box-sizing:border-box;margin:0;padding:0;}
    html{scroll-behavior:smooth;}
    body{font-family:'Inter',system-ui,sans-serif;background:var(--bg);color:var(--text);min-height:100vh;transition:background var(--t),color var(--t);}
    body::before{content:'';position:fixed;inset:0;pointer-events:none;z-index:999;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.72' numOctaves='4' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='200' height='200' filter='url(%23n)' opacity='1'/%3E%3C/svg%3E");opacity:var(--grain-o);transition:opacity var(--t);}
    .container{max-width:900px;margin:0 auto;padding:0 24px;}
    .header{position:sticky;top:0;z-index:100;backdrop-filter:blur(16px) saturate(1.4);-webkit-backdrop-filter:blur(16px) saturate(1.4);background:var(--surface);border-bottom:1px solid var(--border);transition:background var(--t),border-color var(--t);}
    .header-inner{display:flex;align-items:center;justify-content:space-between;height:60px;}
    .brand-home{display:inline-flex;align-items:center;gap:5px;font-family:'JetBrains Mono',monospace;font-size:.72rem;font-weight:500;color:var(--text-3);text-decoration:none;padding:5px 10px;border-radius:999px;border:1px solid var(--border-s);background:var(--bg-2);transition:color .2s,border-color .2s;}
    .brand-home:hover{color:var(--accent);border-color:var(--accent);}
    .toggle-wrap{display:flex;align-items:center;gap:7px;}
    .toggle-lbl{font-family:'JetBrains Mono',monospace;font-size:.65rem;color:var(--text-3);user-select:none;letter-spacing:.06em;transition:color var(--t);}
    .toggle-btn{width:36px;height:36px;border:none;background:none;cursor:pointer;perspective:140px;padding:0;display:flex;align-items:center;justify-content:center;}
    .toggle-card{width:28px;height:28px;position:relative;transform-style:preserve-3d;transition:transform .5s cubic-bezier(.4,0,.2,1);border-radius:6px;}
    .toggle-btn.flipped .toggle-card{transform:rotateY(180deg);}
    .toggle-face{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;border-radius:6px;background:var(--bg-2);border:1px solid var(--border-s);backface-visibility:hidden;-webkit-backface-visibility:hidden;transition:background var(--t),border-color var(--t);}
    .toggle-face svg{width:13px;height:13px;color:var(--text-2);}
    .toggle-back{transform:rotateY(180deg);}
    .post-page{max-width:720px;margin:0 auto;padding:clamp(40px,7vw,64px) 0 clamp(80px,12vw,120px);}
    .post-nav{display:flex;align-items:center;justify-content:space-between;margin-bottom:clamp(28px,5vw,44px);}
    .back-link{display:inline-flex;align-items:center;gap:7px;font-family:'JetBrains Mono',monospace;font-size:.72rem;font-weight:500;color:var(--text-3);text-decoration:none;padding:5px 12px;border-radius:999px;border:1px solid var(--border-s);background:var(--bg-2);transition:color .2s,border-color .2s;}
    .back-link:hover{color:var(--accent);border-color:var(--accent);}
    .post-topic-badge{font-family:'JetBrains Mono',monospace;font-size:.65rem;letter-spacing:.1em;text-transform:uppercase;color:var(--accent);background:var(--accent-surf);padding:4px 10px;border-radius:999px;}
    .post-title{font-size:clamp(1.5rem,4vw,2.2rem);font-weight:700;letter-spacing:-.02em;line-height:1.2;color:var(--text);margin-bottom:14px;transition:color var(--t);}
    .post-meta{display:flex;align-items:center;gap:10px;font-family:'JetBrains Mono',monospace;font-size:.72rem;color:var(--text-3);margin-bottom:clamp(32px,5vw,48px);letter-spacing:.02em;transition:color var(--t);}
    .meta-sep{width:3px;height:3px;border-radius:50%;background:currentColor;opacity:.4;flex-shrink:0;}
    .post-content{font-size:clamp(1rem,1.8vw,1.05rem);line-height:1.8;color:var(--text-2);transition:color var(--t);}
    .post-content>*+*{margin-top:1.4em;}
    .post-content h1,.post-content h2,.post-content h3,.post-content h4{color:var(--text);font-weight:600;letter-spacing:-.015em;line-height:1.25;margin-top:2em;margin-bottom:.5em;}
    .post-content h1{font-size:clamp(1.3rem,2.8vw,1.6rem);}
    .post-content h2{font-size:clamp(1.1rem,2.4vw,1.35rem);border-bottom:1px solid var(--border);padding-bottom:8px;}
    .post-content h3{font-size:clamp(1rem,2vw,1.15rem);}
    .post-content p{margin-bottom:1.1em;}
    .post-content a{color:var(--accent);text-decoration:underline;text-underline-offset:3px;}
    .post-content a:hover{color:var(--accent-h);}
    .post-content strong{color:var(--text);font-weight:600;}
    .post-content code{font-family:'JetBrains Mono',monospace;font-size:.875em;background:var(--bg-2);border:1px solid var(--border);border-radius:4px;padding:2px 6px;color:var(--accent);}
    .post-content pre{background:var(--bg-2);border:1px solid var(--border);border-radius:8px;padding:18px 22px;overflow-x:auto;margin:1.6em 0;}
    .post-content pre code{background:none;border:none;padding:0;color:var(--text-2);font-size:.875rem;}
    .post-content blockquote{border-left:3px solid var(--accent);padding:2px 0 2px 18px;margin:1.4em 0;color:var(--text-3);font-style:italic;}
    .post-content ul,.post-content ol{padding-left:22px;margin-bottom:1.1em;}
    .post-content li{margin-bottom:5px;}
    .post-content img{max-width:100%;border-radius:8px;margin:1.4em 0;}
    .post-content hr{border:none;border-top:1px solid var(--border);margin:2em 0;}
    .footer{border-top:1px solid var(--border);padding:28px 0;transition:border-color var(--t);}
    .footer-inner{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;}
    .footer-txt{font-family:'JetBrains Mono',monospace;font-size:.7rem;color:var(--text-3);}
    .footer-links{display:flex;gap:18px;}
    .footer-link{font-family:'JetBrains Mono',monospace;font-size:.7rem;color:var(--text-3);text-decoration:none;transition:color .2s;}
    .footer-link:hover{color:var(--accent);}
  </style>
</head>
<body>
  <header class="header">
    <div class="container"><div class="header-inner">
      <a href="https://a7vicky.in" class="brand-home"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>a7vicky.in</a>
      <div class="toggle-wrap">
        <span class="toggle-lbl" id="tlbl">day</span>
        <button class="toggle-btn" id="toggle-btn" aria-label="Toggle theme">
          <div class="toggle-card">
            <div class="toggle-face"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg></div>
            <div class="toggle-face toggle-back"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg></div>
          </div>
        </button>
      </div>
    </div></div>
  </header>
  <main>
    <div class="container">
      <div class="post-page">
        <div class="post-nav">
          <a href="/tech/" class="back-link"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>All Posts</a>
          <span class="post-topic-badge">${escHtml(post.topic||'')}</span>
        </div>
        <h1 class="post-title">${escHtml(post.title)}</h1>
        <div class="post-meta">
          <span>${escHtml(d)}</span>
          <span class="meta-sep"></span>
          <span>${escHtml(post.readTime||'5 min read')}</span>
        </div>
        <div class="post-content">
${contentHtml}
        </div>
      </div>
    </div>
  </main>
  <footer class="footer">
    <div class="container"><div class="footer-inner">
      <p class="footer-txt">&copy; 2027 Abhishek · @a7vicky</p>
      <div class="footer-links">
        <a href="/tech/" class="footer-link">/tech</a>
        <a href="https://a7vicky.in" class="footer-link">a7vicky.in</a>
      </div>
    </div></div>
  </footer>
  <script>
    const html=document.documentElement,tbtn=document.getElementById('toggle-btn'),tlbl=document.getElementById('tlbl');
    function applyTheme(dark){html.setAttribute('data-theme',dark?'dark':'light');tlbl.textContent=dark?'night':'day';tbtn.classList.toggle('flipped',dark);localStorage.setItem('tech-theme',dark?'dark':'light');}
    const saved=localStorage.getItem('tech-theme');
    applyTheme(saved?saved==='dark':window.matchMedia('(prefers-color-scheme:dark)').matches);
    tbtn.addEventListener('click',()=>{const dark=html.getAttribute('data-theme')==='dark';applyTheme(!dark);});
  </script>
</body>
</html>`;
}

// ── Sync tech posts → static HTML ─────────────────────────────────────────

async function syncTechStatic() {
  const techDir  = join(root, 'tech');
  const postsDir = join(techDir, 'posts');
  const bases    = listBases('tech');

  if (!bases.length) {
    console.log('  no files in cms/tech/ — add .html or .md files');
    return;
  }

  if (!existsSync(postsDir)) mkdirSync(postsDir, { recursive: true });

  const postsMeta = [];

  for (const base of bases) {
    const entry = readCmsEntry(join(__dir, 'tech'), base);
    if (!entry) continue;

    const { content, format, meta } = entry;
    const title   = meta.title   || (format === 'html' ? extractTitle(content) : '') || base;
    const excerpt = meta.excerpt  || (format === 'html' ? extractExcerpt(content) : content.split('\n')[0] || '');
    const topic   = meta.topic   || 'general';
    const date    = meta.date    || new Date().toISOString().slice(0, 10);
    const slug    = meta.slug    || base;

    // Convert content to HTML
    const rawHtml = format === 'html' ? htmlToMarkdown(content) : content;
    const postHtml = format === 'html' ? rawHtml : markdownToHtml(rawHtml);

    const post = { slug, title, topic, date, readTime: meta.readTime || '5 min read', excerpt };

    // Generate post page
    const postPageDir = join(postsDir, slug);
    if (!existsSync(postPageDir)) mkdirSync(postPageDir, { recursive: true });
    writeFileSync(join(postPageDir, 'index.html'), postPageHtml(post, postHtml));
    console.log(`  ✓ tech/posts/${slug}/index.html`);

    postsMeta.push(post);
  }

  // Sort newest first
  postsMeta.sort((a, b) => (a.date > b.date ? -1 : 1));
  writeFileSync(join(techDir, 'posts.json'), JSON.stringify({ posts: postsMeta }, null, 2));
  console.log(`  → tech/posts.json (${postsMeta.length} posts)`);
}
