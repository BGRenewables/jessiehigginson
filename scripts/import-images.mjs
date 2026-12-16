// Downloads every remote (Squarespace) image referenced in data/content.json into images/imported/
// and rewrites content.json to point at the local copies. Run by the "Import images" GitHub Action,
// or locally with:  node scripts/import-images.mjs
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';

const FILE = 'data/content.json';
const DIR = 'images/imported';
const HOSTS = /^https:\/\/images\.squarespace-cdn\.com\//;
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' };

const text = await readFile(FILE, 'utf8');
const content = JSON.parse(text);
const urls = new Set();
const walk = o => { if (typeof o === 'string') { if (HOSTS.test(o)) urls.add(o); } else if (o && typeof o === 'object') Object.values(o).forEach(walk); };
walk(content);
console.log(`Found ${urls.size} remote images`);
await mkdir(DIR, { recursive: true });

const map = {};
const used = new Set();
let ok = 0, failed = 0;
for (const url of urls) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (site image import)' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const type = (res.headers.get('content-type') || '').split(';')[0];
    let name = decodeURIComponent(url.split('/').pop().replace(/\+/g, ' '));
    const folder = url.split('/').slice(-2, -1)[0].slice(0, 6);
    let base = name.replace(/\.[a-z0-9]{2,4}$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'image';
    const ext = (name.match(/\.([a-z0-9]{2,4})$/i)?.[1] || EXT[type] || 'jpg').toLowerCase().replace('jpeg', 'jpg');
    let file = `${base}.${ext}`;
    if (used.has(file)) file = `${base}-${folder.toLowerCase()}.${ext}`;
    used.add(file);
    const path = `${DIR}/${file}`;
    const exists = await access(path).then(() => true, () => false);
    if (!exists) await writeFile(path, Buffer.from(await res.arrayBuffer()));
    map[url] = path; ok++;
    console.log(`✓ ${path}`);
  } catch (e) { failed++; console.warn(`✗ ${url} – ${e.message}`); }
}
const replace = o => { if (Array.isArray(o)) return o.map(replace); if (typeof o === 'string') return map[o] || o; if (o && typeof o === 'object') return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, replace(v)])); return o; };
await writeFile(FILE, JSON.stringify(replace(content), null, 2) + '\n');
console.log(`Done: ${ok} imported, ${failed} failed`);
if (failed && !ok) process.exit(1);
