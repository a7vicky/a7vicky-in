import { readFileSync, existsSync } from 'node:fs';

export function folderId(value) {
  if (value == null) return null;
  if (typeof value !== 'string') throw new Error('Use a Google Drive folder link or folder ID.');
  value = value.trim();
  if (!value || value.includes('REPLACE_WITH_')) return null;
  const id = value.includes('://') ? new URL(value).pathname.match(/\/folders\/([\w-]+)/)?.[1] : value;
  if (!id || !/^[\w-]+$/.test(id)) throw new Error('Use a Google Drive folder link or folder ID.');
  return id;
}

// Read all selected folders before changing any generated content. An export failure
// must stop deployment rather than silently publish an incomplete collection.
export async function importDocs({ target, config, env = process.env, request = fetch } = {}) {
  const configPath = new URL('./config.json', import.meta.url);
  config ??= existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')) : {};
  const folders = Object.entries(config.folders ?? {}).filter(([kind]) =>
    target === 'tech' ? kind === 'tech' : target === 'syahi' ? ['poem', 'prose'].includes(kind) : true
  ).map(([kind, value]) => ({ kind, id: folderId(value) })).filter(f => f.id);
  if (!folders.length) {
    console.log('  Google Docs folders not configured — skipping import.');
    return { entries: [], kinds: [] };
  }
  if (folders.some(f => !['poem', 'prose', 'tech'].includes(f.kind))) throw new Error('Unknown document folder type.');
  const { GOOGLE_CLIENT_ID: client_id, GOOGLE_CLIENT_SECRET: client_secret, GOOGLE_REFRESH_TOKEN: refresh_token } = env;
  if (!client_id || !client_secret || !refresh_token) throw new Error('Google Docs needs OAuth credentials. Run node cms/galiyara/setup-auth.mjs --oauth, then add the three GOOGLE_* credentials to GitHub Actions secrets.');
  const tokenRes = await request('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id, client_secret, refresh_token, grant_type: 'refresh_token' }),
    signal: AbortSignal.timeout(30000)
  });
  if (!tokenRes.ok) throw new Error(`Google authorization failed (${tokenRes.status}). Reconnect Google Drive.`);
  const { access_token } = await tokenRes.json();
  if (!access_token) throw new Error('Google did not return an access token.');
  const headers = { Authorization: `Bearer ${access_token}` };
  const entries = [], seen = new Set();
  for (const { kind, id } of folders) {
    const folder = await request(`https://www.googleapis.com/drive/v3/files/${id}?fields=id,mimeType`, { headers, signal: AbortSignal.timeout(30000) });
    if (!folder.ok || (await folder.json()).mimeType !== 'application/vnd.google-apps.folder')
      throw new Error(`Cannot access the ${kind} publishing folder. Check its link and Google account access.`);
    let pageToken = '';
    do {
      const params = new URLSearchParams({
        q: `'${id}' in parents and mimeType = 'application/vnd.google-apps.document' and trashed = false`,
        fields: 'nextPageToken,incompleteSearch,files(id,name,description,createdTime)', pageSize: '100',
        orderBy: 'createdTime desc', ...(pageToken ? { pageToken } : {})
      });
      const listing = await request(`https://www.googleapis.com/drive/v3/files?${params}`, { headers, signal: AbortSignal.timeout(30000) });
      if (!listing.ok) throw new Error(`Cannot read the ${kind} folder (${listing.status}). Check its link and access.`);
      const data = await listing.json();
      if (data.incompleteSearch) throw new Error(`Google returned an incomplete ${kind} folder listing. Retry sync.`);
      for (const file of data.files || []) {
        if (!/^[\w-]+$/.test(file.id)) throw new Error('Google returned an invalid document ID.');
        if (seen.has(file.id)) throw new Error('A document appears in more than one publishing folder.');
        seen.add(file.id);
        const mime = kind === 'tech' ? 'text/markdown' : 'text/plain';
        const exported = await request(`https://www.googleapis.com/drive/v3/files/${file.id}/export?mimeType=${encodeURIComponent(mime)}`, { headers, signal: AbortSignal.timeout(30000) });
        if (!exported.ok) throw new Error(`Cannot export document "${file.name}" (${exported.status}).`);
        const content = (await exported.text()).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
        if (!content) throw new Error(`"${file.name}" is empty. Keep drafts outside publishing folders.`);
        const date = file.createdTime?.slice(0, 10);
        if (!date || Number.isNaN(Date.parse(date))) throw new Error('Document creation date is missing.');
        const meta = { slug: `gdoc-${file.id}`, title: file.name, source: 'google-docs', sourceKind: kind,
          date, datetime: date, type: kind === 'poem' ? 'poem' : 'prose',
          genre: kind === 'poem' ? 'कविता' : 'गद्य', topic: 'engineering',
          excerpt: (file.description || content.split('\n').find(line => line.trim()) || '').slice(0, 180),
          readTime: `${Math.max(1, Math.ceil(content.split(/\s+/).length / 200))} min read` };
        if (kind !== 'tech') meta.date = new Date(date).toLocaleDateString('hi-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
        entries.push({ content, format: 'md', meta });
      }
      pageToken = data.nextPageToken || '';
    } while (pageToken);
  }
  return { entries, kinds: folders.map(f => f.kind) };
}
