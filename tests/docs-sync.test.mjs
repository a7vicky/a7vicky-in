import test from 'node:test';
import assert from 'node:assert/strict';
import { importDocs, folderId } from '../cms/docs/sync.mjs';
import { mkdtempSync, cpSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const env = { GOOGLE_CLIENT_ID: 'test', GOOGLE_CLIENT_SECRET: 'test', GOOGLE_REFRESH_TOKEN: 'test' };
const reply = value => new Response(typeof value === 'string' ? value : JSON.stringify(value));

test('placeholder folders do not request credentials or access the network', async () => {
  assert.deepEqual(await importDocs({ config: { folders: { poem: 'https://drive.google.com/drive/folders/REPLACE_WITH_POEMS_FOLDER_ID' } }, request: () => { throw Error('network'); } }), { entries: [], kinds: [] });
  assert.equal(folderId('https://drive.google.com/drive/folders/example?usp=sharing'), 'example');
  assert.throws(() => folderId('../outside'));
});

test('configured folders require OAuth; selected target skips unrelated folders', async () => {
  const config = { folders: { poem: 'poems' } };
  await assert.rejects(importDocs({ config, env: {} }), /OAuth/);
  assert.deepEqual(await importDocs({ config, target: 'tech', env: {} }), { entries: [], kinds: [] });
});

test('pagination imports all documents with stable IDs and plain-text poem layout', async () => {
  let exports = 0;
  const result = await importDocs({ config: { folders: { poem: 'poems' } }, env, request: async url => {
    const u = new URL(url);
    if (u.pathname.endsWith('/token')) return reply({ access_token: 'test' });
    if (u.searchParams.get('fields') === 'id,mimeType') return reply({ mimeType: 'application/vnd.google-apps.folder' });
    if (u.pathname.endsWith('/export')) { exports++; assert.equal(u.searchParams.get('mimeType'), 'text/plain'); return reply('पहली पंक्ति\nदूसरी पंक्ति\n\nअगला अंतरा'); }
    const next = u.searchParams.has('pageToken');
    return reply({ files: [{ id: next ? 'two' : 'one', name: 'कविता', createdTime: '2027-01-01T00:00:00Z' }], ...(!next ? { nextPageToken: 'next' } : {}) });
  } });
  assert.equal(exports, 2);
  assert.deepEqual(result.entries.map(e => e.meta.slug), ['gdoc-one', 'gdoc-two']);
  assert.match(result.entries[0].content, /\n\n/);
});

test('a failed export rejects the entire import', async () => {
  await assert.rejects(importDocs({ config: { folders: { tech: 'tech' } }, env, request: async url => {
    if (url.includes('/token')) return reply({ access_token: 'test' });
    if (url.includes('fields=id,mimeType')) return reply({ mimeType: 'application/vnd.google-apps.folder' });
    if (url.includes('/export')) return new Response('', { status: 403 });
    return reply({ files: [{ id: 'one', name: 'Unavailable', createdTime: '2027-01-01' }] });
  } }), /Cannot export/);
});

test('end-to-end build preserves poems, renders safe Markdown, updates and removes imported content', () => {
  const root = mkdtempSync(join(tmpdir(), 'docs-publishing-'));
  try {
    for (const path of ['cms', 'tech', 'syahi']) cpSync(new URL('../' + path, import.meta.url), join(root, path), { recursive: true });
    writeFileSync(join(root, 'cms/docs/config.json'), JSON.stringify({ folders: { poem: 'poems', prose: 'prose', tech: 'tech' } }));
    const mock = `globalThis.fetch = async (url) => {
      const u = new URL(url);
      const json = v => new Response(JSON.stringify(v));
      if (u.pathname.endsWith('/token')) return json({access_token:'test'});
      if (u.searchParams.get('fields') === 'id,mimeType') return json({mimeType:'application/vnd.google-apps.folder'});
      if (u.pathname.endsWith('/export')) {
        if (u.pathname.includes('poems-doc')) return new Response('एक\\nदो\\n\\nतीन');
        if (u.pathname.includes('prose-doc')) return new Response('पहला अनुच्छेद।\\n\\nदूसरा अनुच्छेद।');
        return new Response('# A heading\\n\\n<script>alert(1)</script>\\n\\n' + '\`\`\`js\\nconst x = "**literal**";\\n\`\`\`');
      }
      const folder = u.searchParams.get('q').match(/^'([^']+)'/)[1];
      return json({files: process.env.EMPTY_DOCS ? [] : [{id:folder+'-doc',name:process.env.DOC_TITLE || 'Original title',createdTime:'2027-01-01T00:00:00Z'}]});
    };`;
    writeFileSync(join(root, 'mock.mjs'), mock);
    const run = extra => execFileSync(process.execPath, ['--import', join(root, 'mock.mjs'), join(root, 'cms/sync.mjs'), '--only', 'docs'], { env: { ...process.env, ...env, ...extra }, stdio: 'pipe' });
    run({});
    const pieces = JSON.parse(readFileSync(join(root, 'syahi/pieces.json'))).pieces;
    assert.deepEqual(pieces.find(p => p.slug === 'gdoc-poems-doc').stanzas, [['एक', 'दो'], ['तीन']]);
    assert.equal(pieces.find(p => p.slug === 'gdoc-prose-doc').paragraphs.length, 2);
    const html = readFileSync(join(root, 'tech/posts/gdoc-tech-doc/index.html'), 'utf8');
    assert.match(html, /<h1>A heading<\/h1>/);
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(html, /\*\*literal\*\*/);
    run({ DOC_TITLE: 'Renamed title' });
    assert.equal(JSON.parse(readFileSync(join(root, 'tech/posts.json'))).posts.find(p => p.slug === 'gdoc-tech-doc').title, 'Renamed title');
    run({ EMPTY_DOCS: 'yes' });
    assert.equal(existsSync(join(root, 'tech/posts/gdoc-tech-doc')), false);
    assert.ok(JSON.parse(readFileSync(join(root, 'syahi/pieces.json'))).pieces.every(p => p.source !== 'google-docs'));
    assert.ok(existsSync(join(root, 'tech/posts/my-sre-journey/index.html')));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

 test('inaccessible folders fail instead of being treated as empty', async () => {
  await assert.rejects(importDocs({ config: { folders: { poem: 'missing' } }, env, request: async url =>
    url.includes('/token') ? reply({ access_token: 'test' }) : new Response('', { status: 404 })
  }), /Cannot access/);
});

test('blank and omitted Docs folders skip without credentials or network calls', async () => {
  for (const config of [{}, { folders: {} }, { folders: { poem: '', prose: '  ', tech: null } }]) {
    assert.deepEqual(await importDocs({ config, env: {}, request: () => { throw Error('Unexpected network access'); } }), { entries: [], kinds: [] });
  }
});

test('complete deployment sync succeeds without Drive configuration or secrets', () => {
  const root = mkdtempSync(join(tmpdir(), 'optional-drive-'));
  try {
    for (const path of ['cms', 'tech', 'syahi', 'galiyara', 'mehfil'])
      cpSync(new URL('../' + path, import.meta.url), join(root, path), { recursive: true });
    const photos = readFileSync(join(root, 'galiyara/photos.json'), 'utf8');
    writeFileSync(join(root, 'offline.mjs'), "globalThis.fetch = () => { throw new Error('Unexpected network access'); };\n");
    const offlineEnv = { ...process.env, GOOGLE_API_KEY: '', GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', GOOGLE_REFRESH_TOKEN: '', YOUTUBE_API_KEY: '' };
    const run = () => {
      const output = execFileSync(process.execPath, ['--import', join(root, 'offline.mjs'), join(root, 'cms/sync.mjs')], { env: offlineEnv, encoding: 'utf8' });
      assert.match(output, /Done/);
      assert.equal(readFileSync(join(root, 'galiyara/photos.json'), 'utf8'), photos);
      assert.ok(JSON.parse(readFileSync(join(root, 'tech/posts.json'))).posts.length > 0);
    };
    run(); // Shipped placeholder URLs.
    writeFileSync(join(root, 'cms/docs/config.json'), JSON.stringify({ folders: { poem: '', prose: ' ', tech: null } }));
    writeFileSync(join(root, 'cms/galiyara/config.json'), JSON.stringify({ folderId: ' ' }));
    run();
    writeFileSync(join(root, 'cms/docs/config.json'), '{}');
    writeFileSync(join(root, 'cms/galiyara/config.json'), '{}');
    run();
    rmSync(join(root, 'cms/docs/config.json'));
    rmSync(join(root, 'cms/galiyara/config.json'));
    run();
  } finally { rmSync(root, { recursive: true, force: true }); }
});
