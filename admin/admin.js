/* Site editor: edits data/content.json and commits it (plus uploaded images) to GitHub */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const LS_GH = 'jh-editor-github', LS_DRAFT = 'jh-editor-draft';
  const FONTS = ['Jost', 'Inter', 'DM Sans', 'Work Sans', 'Karla', 'Outfit', 'Space Grotesk', 'Cormorant Garamond', 'Libre Baskerville', 'EB Garamond', 'Playfair Display'];
  const TYPES = { gallery: 'Gallery', text: 'Text & images', blog: 'Blog', contact: 'Contact' };

  let C = null;                 // working content
  let saved = '';               // JSON of last published / loaded content
  let remoteSha = null;         // blob sha of content.json when loaded from GitHub
  const pending = {};           // path -> dataURL for uploads not yet committed
  let view = { kind: 'settings' };
  let gh = load(LS_GH) || {};
  const hist = [], fut = [];
  let lastSnap = '';

  /* ---------- small utils ---------- */
  function load(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn(e); } }
  const uid = () => 'i' + Math.random().toString(36).slice(2, 10);
  const slugify = s => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'untitled';
  const clone = o => JSON.parse(JSON.stringify(o));
  const resolve = src => !src ? '' : pending[src] || (/^(https?:|data:|blob:)/.test(src) ? src : '../' + src);
  function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (err ? ' err' : ''); clearTimeout(t._t); t._t = setTimeout(() => t.className = 'toast', err ? 6000 : 2800); }
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k in el && k !== 'list') el[k] = v; else el.setAttribute(k, v);
    }
    for (const k of kids.flat(9)) if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(k));
    return el;
  }

  /* ---------- change tracking, undo, draft, preview ---------- */
  let pushT, prevT;
  function changed(rerenderSide) {
    clearTimeout(pushT);
    pushT = setTimeout(() => { const s = JSON.stringify(C); if (s !== lastSnap) { hist.push(lastSnap); if (hist.length > 80) hist.shift(); fut.length = 0; lastSnap = s; } }, 400);
    store(LS_DRAFT, { content: C, base: saved, at: Date.now() });
    updateStatus();
    if (rerenderSide) renderSide();
    clearTimeout(prevT); prevT = setTimeout(sendPreview, 250);
  }
  function undo() { flushHist(); if (!hist.length) return; fut.push(JSON.stringify(C)); C = JSON.parse(hist.pop()); lastSnap = JSON.stringify(C); afterHistory(); }
  function redo() { if (!fut.length) return; hist.push(JSON.stringify(C)); C = JSON.parse(fut.pop()); lastSnap = JSON.stringify(C); afterHistory(); }
  function flushHist() { clearTimeout(pushT); const s = JSON.stringify(C); if (s !== lastSnap) { hist.push(lastSnap); lastSnap = s; } }
  function afterHistory() { if (view.kind === 'page' && !C.pages[view.id]) view = { kind: 'settings' }; store(LS_DRAFT, { content: C, base: saved, at: Date.now() }); renderAll(); sendPreview(); }
  const dirty = () => JSON.stringify(C) !== saved || Object.keys(pending).length > 0;
  function updateStatus() {
    const d = dirty(), conn = !!(gh.token && gh.owner && gh.repo);
    $('#dot').className = 'dot ' + (d ? 'dirty' : 'ok');
    $('#statusText').textContent = (d ? 'Unpublished changes' : 'All changes published') + (conn ? ` · ${gh.owner}/${gh.repo}` : ' · GitHub not connected');
    $('#saveBtn').disabled = !d;
    $('#undo').disabled = !hist.length; $('#redo').disabled = !fut.length;
  }
  function previewContent() {
    const c = clone(C);
    const walk = o => { if (Array.isArray(o)) return o.forEach((v, i) => typeof v === 'string' && pending[v] ? (o[i] = pending[v]) : walk(v)); if (o && typeof o === 'object') for (const k in o) { const v = o[k]; if (typeof v === 'string' && pending[v]) o[k] = pending[v]; else walk(v); } };
    walk(c);
    // relative image paths are relative to the site root, which is where the preview runs
    return c;
  }
  function sendPreview() { const f = $('#frame'); if (f.contentWindow && C) f.contentWindow.postMessage({ type: 'content', content: previewContent() }, location.origin); }
  addEventListener('message', e => { if (e.origin === location.origin && e.data?.type === 'preview-ready') sendPreview(); });
  function previewGo(hash) { try { $('#frame').contentWindow.location.hash = hash; } catch { } }

  /* ---------- GitHub ---------- */
  function guessRepo() {
    const m = location.hostname.match(/^([^.]+)\.github\.io$/);
    if (m && !gh.owner) { gh.owner = m[1]; const seg = location.pathname.split('/').filter(Boolean); gh.repo = seg.length > 1 ? seg[0] : `${m[1]}.github.io`; }
    gh.branch = gh.branch || 'main';
  }
  async function api(path, opts = {}) {
    const r = await fetch(`https://api.github.com/repos/${gh.owner}/${gh.repo}${path}`, {
      ...opts, headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${gh.token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) }
    });
    if (!r.ok) { let m = ''; try { m = (await r.json()).message; } catch { } throw new Error(`GitHub ${r.status}: ${m || r.statusText}`); }
    return r.status === 204 ? null : r.json();
  }
  const b64ToText = b => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\n/g, '')), c => c.charCodeAt(0)));
  const textToB64 = t => { const bytes = new TextEncoder().encode(t); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
  async function loadFromGitHub() {
    const f = await api(`/contents/data/content.json?ref=${encodeURIComponent(gh.branch)}`);
    remoteSha = f.sha;
    return JSON.parse(b64ToText(f.content));
  }
  async function publish() {
    if (!(gh.token && gh.owner && gh.repo)) { openConnect(true); return; }
    flushHist();
    const btn = $('#saveBtn'); btn.disabled = true; btn.textContent = 'Publishing…';
    try {
      const cur = await api(`/contents/data/content.json?ref=${encodeURIComponent(gh.branch)}`).catch(() => null);
      if (cur && remoteSha && cur.sha !== remoteSha && !confirm('The site content was changed on GitHub since you opened the editor (maybe from another device). Publish anyway and replace those changes?')) throw new Error('Publish cancelled');
      const ref = await api(`/git/ref/heads/${encodeURIComponent(gh.branch)}`);
      const base = await api(`/git/commits/${ref.object.sha}`);
      const tree = [];
      const used = JSON.stringify(C);
      for (const [path, dataUrl] of Object.entries(pending)) {
        if (!used.includes(JSON.stringify(path))) continue; // uploaded then removed
        const blob = await api('/git/blobs', { method: 'POST', body: JSON.stringify({ content: dataUrl.split(',')[1], encoding: 'base64' }) });
        tree.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
      }
      const json = JSON.stringify(C, null, 2) + '\n';
      const cb = await api('/git/blobs', { method: 'POST', body: JSON.stringify({ content: textToB64(json), encoding: 'base64' }) });
      tree.push({ path: 'data/content.json', mode: '100644', type: 'blob', sha: cb.sha });
      const t = await api('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: base.tree.sha, tree }) });
      const n = tree.length - 1;
      const commit = await api('/git/commits', { method: 'POST', body: JSON.stringify({ message: `Update site content${n ? ` (+${n} image${n > 1 ? 's' : ''})` : ''} via editor`, tree: t.sha, parents: [ref.object.sha] }) });
      await api(`/git/refs/heads/${encodeURIComponent(gh.branch)}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha }) });
      remoteSha = cb.sha; saved = JSON.stringify(C);
      for (const k in pending) delete pending[k];
      store(LS_DRAFT, null);
      toast('Published. The live site updates in about a minute.');
    } catch (e) { toast(e.message, true); }
    btn.textContent = 'Publish'; updateStatus(); renderAll();
  }

  /* ---------- images ---------- */
  function readFile(file) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); }); }
  async function processImage(file, maxDim = 2400) {
    const dataUrl = await readFile(file);
    if (/svg|gif/.test(file.type)) return { dataUrl, ext: file.type.includes('svg') ? 'svg' : 'gif' };
    const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataUrl; });
    const scale = Math.min(1, maxDim / Math.max(im.width, im.height));
    if (scale === 1 && file.size < 1.5e6) return { dataUrl, ext: (file.name.split('.').pop() || 'jpg').toLowerCase() };
    const c = document.createElement('canvas'); c.width = Math.round(im.width * scale); c.height = Math.round(im.height * scale);
    const png = file.type === 'image/png';
    const ctx = c.getContext('2d'); if (!png) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
    ctx.drawImage(im, 0, 0, c.width, c.height);
    return png && file.size < 4e6 ? { dataUrl: c.toDataURL('image/png'), ext: 'png' } : { dataUrl: c.toDataURL('image/jpeg', 0.86), ext: 'jpg' };
  }
  async function upload(files) {
    const out = [];
    for (const file of files) {
      if (!file.type.startsWith('image/')) { toast(`${file.name} is not an image`, true); continue; }
      try {
        const { dataUrl, ext } = await processImage(file);
        const base = slugify(file.name.replace(/\.[^.]+$/, ''));
        const path = `images/uploads/${new Date().toISOString().slice(0, 10)}-${base}-${Math.random().toString(36).slice(2, 6)}.${ext}`;
        pending[path] = dataUrl;
        out.push({ path, name: file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ') });
      } catch { toast(`Could not read ${file.name}`, true); }
    }
    return out;
  }
  function filePicker(multiple, cb) { const i = h('input', { type: 'file', accept: 'image/*', multiple }); i.onchange = async () => cb(await upload([...i.files])); i.click(); }
  function dropZone(label, onFiles) {
    const z = h('div', { className: 'drop' }, h('b', {}, label), ' — drag images here or ', h('button', { className: 'b sm', onclick: () => filePicker(true, onFiles) }, 'choose files'),
      h('div', {}, h('small', {}, 'Large photos are resized to 2400px automatically. Uploads are saved to GitHub when you publish.')));
    z.ondragover = e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); z.classList.add('over'); } };
    z.ondragleave = () => z.classList.remove('over');
    z.ondrop = async e => { e.preventDefault(); z.classList.remove('over'); onFiles(await upload([...e.dataTransfer.files])); };
    return z;
  }
  function allImages() {
    const s = new Set(Object.keys(pending));
    const walk = o => { if (typeof o === 'string') { if (/\.(jpe?g|png|gif|webp|svg)$|squarespace-cdn|^images\//i.test(o) && !o.startsWith('#')) s.add(o); } else if (o && typeof o === 'object') Object.values(o).forEach(walk); };
    walk(C); return [...s];
  }
  function pickImage(cb) {
    const box = $('#modalBox'); box.innerHTML = '';
    const close = () => $('#modal').classList.remove('open');
    const urlIn = h('input', { placeholder: 'https://… or images/…', style: { flex: 1, padding: '7px 9px', border: '1px solid var(--line)', borderRadius: '7px' } });
    box.append(h('h2', {}, 'Choose an image'),
      h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
        h('button', { className: 'b primary', onclick: () => filePicker(false, r => { if (r[0]) { cb(r[0].path); close(); } }) }, 'Upload new…'),
        urlIn, h('button', { className: 'b', onclick: () => { if (urlIn.value.trim()) { cb(urlIn.value.trim()); close(); } } }, 'Use address'),
        h('button', { className: 'b', onclick: close }, 'Cancel')),
      h('p', { className: 'hint', style: { margin: '14px 0 0' } }, 'Or pick one already on the site:'),
      h('div', { className: 'lib' }, allImages().map(src => h('div', { title: src.split('/').pop(), style: { backgroundImage: `url("${resolve(src)}")` }, onclick: () => { cb(src); close(); } }))));
    $('#modal').classList.add('open');
  }
  function imageField(label, obj, key, after) {
    const th = h('div', { className: 'th', style: { backgroundImage: obj[key] ? `url("${resolve(obj[key])}")` : '' } });
    return h('div', { className: 'f' }, h('span', {}, label), h('div', { className: 'imgfield' }, th,
      h('div', {}, h('button', { className: 'b sm', onclick: () => pickImage(src => { obj[key] = src; th.style.backgroundImage = `url("${resolve(src)}")`; changed(); after && after(); }) }, obj[key] ? 'Change image' : 'Add image'), ' ',
        obj[key] ? h('button', { className: 'b sm danger', onclick: () => { obj[key] = ''; changed(); renderEditor(); } }, 'Remove') : null)));
  }

  /* ---------- form helpers ---------- */
  function field(label, obj, key, { type = 'text', hint, rows, placeholder, onchange, options } = {}) {
    let input;
    if (type === 'textarea') input = h('textarea', { value: obj[key] ?? '', rows: rows || 4, placeholder });
    else if (type === 'select') input = h('select', {}, options.map(([v, l]) => h('option', { value: v, selected: (obj[key] ?? '') === v }, l)));
    else input = h('input', { type, value: obj[key] ?? '', placeholder });
    input.addEventListener('input', () => { obj[key] = input.value; onchange && onchange(input.value); changed(); });
    return h('label', { className: 'f' }, h('span', {}, label), input, hint ? h('small', {}, hint) : null);
  }
  function checkbox(label, obj, key, dflt = true) {
    const i = h('input', { type: 'checkbox', checked: obj[key] ?? dflt }); i.onchange = () => { obj[key] = i.checked; changed(); };
    return h('label', { className: 'check' }, i, label);
  }
  function moveIn(arr, i, d) { const j = i + d; if (j < 0 || j >= arr.length) return false; [arr[i], arr[j]] = [arr[j], arr[i]]; return true; }

  /* ---------- sidebar ---------- */
  function navPages() { return C.nav.flatMap(n => n.children || (n.page ? [n.page] : [])); }
  function renderSide() {
    const s = $('#side'); s.innerHTML = '';
    const link = (label, v, extra) => h('a', { href: '#', className: JSON.stringify(v) === JSON.stringify(view) ? 'on' : '', onclick: e => { e.preventDefault(); go(v); } }, h('span', {}, label), extra ? h('small', {}, extra) : null);
    s.append(h('h4', {}, 'Site'), link('Settings & style', { kind: 'settings' }), link('Home page', { kind: 'home' }), link('Menu & pages', { kind: 'nav' }), h('h4', {}, 'Pages'));
    const shown = new Set();
    for (const n of C.nav) {
      if (n.children) {
        s.append(h('h4', { style: { margin: '10px 8px 4px', textTransform: 'none', letterSpacing: 0, fontSize: '12px' } }, n.label));
        const sub = h('div', { className: 'sub' });
        n.children.forEach(id => { const p = C.pages[id]; if (p) { shown.add(id); sub.append(link(p.title, { kind: 'page', id }, p.items ? p.items.length : '')); } });
        s.append(sub);
      } else if (C.pages[n.page]) { shown.add(n.page); const p = C.pages[n.page]; s.append(link(p.title, { kind: 'page', id: n.page }, p.items ? p.items.length : '')); }
    }
    const hidden = Object.keys(C.pages).filter(id => !shown.has(id));
    if (hidden.length) { s.append(h('h4', {}, 'Not in menu')); hidden.forEach(id => s.append(link(C.pages[id].title, { kind: 'page', id }))); }
    s.append(h('h4', {}, 'Blog'), link('Posts', { kind: 'posts' }, (C.posts || []).length), h('h4', {}, 'Help'), link('Setup & tips', { kind: 'help' }));
  }
  function go(v) {
    view = v; renderSide(); renderEditor(); $('#editor').scrollTop = 0;
    if (v.kind === 'page') previewGo('#/' + v.id);
    else if (v.kind === 'post') { const p = C.posts.find(x => x.id === v.id); previewGo(p ? '#/blog/' + p.slug : '#/blog'); }
    else if (v.kind === 'posts') previewGo('#/blog');
    else if (v.kind === 'home') previewGo('#/');
  }

  /* ---------- editors ---------- */
  function renderEditor() {
    const e = $('#editor'); e.innerHTML = '';
    const fn = { settings: edSettings, home: edHome, nav: edNav, page: edPage, posts: edPosts, post: edPost, help: edHelp }[view.kind] || edSettings;
    e.append(...[].concat(fn()));
  }

  function edSettings() {
    const s = C.site;
    return [h('h2', {}, 'Settings & style'), h('p', { className: 'hint' }, 'Site-wide details shown in the header, footer and contact page.'),
      h('div', { className: 'card' }, h('h3', {}, 'Details'),
        field('Site title', s, 'title'),
        field('Description (for search engines)', s, 'description', { type: 'textarea', rows: 2 }),
        h('div', { className: 'row2' }, field('Location', s, 'location'), field('Phone', s, 'phone')),
        h('div', { className: 'row2' }, field('Email', s, 'email', { type: 'email', hint: 'Shown on the contact page; used if no form service is set.' }), field('Instagram link', s, 'instagram')),
        field('Footer text', s, 'footer', { hint: '{year} is replaced with the current year.' })),
      h('div', { className: 'card' }, h('h3', {}, 'Contact form'),
        field('Form service address (optional)', s, 'formEndpoint', { placeholder: 'https://formspree.io/f/xxxxxxx', hint: 'GitHub Pages cannot send email itself. Create a free form at formspree.io and paste its address here, and messages will arrive in your inbox. Left empty, the form opens the visitor’s email app instead.' })),
      h('div', { className: 'card' }, h('h3', {}, 'Style'),
        h('div', { className: 'colors', style: { marginBottom: '14px' } }, ...[['background', 'Background', '#ffffff'], ['text', 'Text', '#4a4a4a'], ['accent', 'Headings & buttons', '#1f1f1f']].map(([k, l, d]) => {
          const i = h('input', { type: 'color', value: s[k] || d }); i.oninput = () => { s[k] = i.value; changed(); }; return h('label', {}, i, l);
        })),
        field('Font', s, 'font', { type: 'select', options: FONTS.map(f => [f, f]) }),
        checkbox('Gentle fade-in animations as visitors scroll', s, 'animations'))];
  }

  function edHome() {
    const hm = C.home = C.home || {};
    return [h('h2', {}, 'Home page'), h('p', { className: 'hint' }, 'A large feature image, an optional introduction, and links into each portfolio section.'),
      h('div', { className: 'card' }, imageField('Feature image', hm, 'heroImage'), field('Caption', hm, 'heroCaption'),
        field('Introduction (optional)', hm, 'intro', { type: 'textarea', hint: 'Blank line = new paragraph. **bold**, *italic*, [link text](https://…)' }),
        checkbox('Show a grid of portfolio sections under the image', hm, 'showSections'))];
  }

  function edNav() {
    const wrap = h('div', { className: 'list' });
    const draw = () => {
      wrap.innerHTML = '';
      C.nav.forEach((n, i) => {
        const lab = h('input', { value: n.label }); lab.oninput = () => { n.label = lab.value; if (n.page && C.pages[n.page]) C.pages[n.page].title = lab.value; changed(true); };
        const row = h('div', { className: 'li' }, h('span', { className: 'tag' }, n.children ? 'Dropdown' : TYPES[C.pages[n.page]?.type] || 'Page'), h('div', { className: 'grow' }, lab),
          h('button', { className: 'b sm icon', title: 'Move up', onclick: () => { moveIn(C.nav, i, -1) && (changed(true), draw()); } }, '↑'),
          h('button', { className: 'b sm icon', title: 'Move down', onclick: () => { moveIn(C.nav, i, 1) && (changed(true), draw()); } }, '↓'),
          n.children ? null : h('button', { className: 'b sm', onclick: () => go({ kind: 'page', id: n.page }) }, 'Edit'),
          h('button', { className: 'b sm danger', title: 'Remove from menu', onclick: () => {
            if (n.children ? !confirm(`Remove the "${n.label}" dropdown? Its pages stay, under “Not in menu”.`) : !confirm(`Remove "${n.label}" from the menu? The page itself is kept under “Not in menu”, where you can delete it.`)) return;
            C.nav.splice(i, 1); changed(true); draw();
          } }, '✕'));
        wrap.append(row);
        if (n.children) {
          const kids = h('div', { className: 'kids' });
          n.children.forEach((id, j) => {
            const p = C.pages[id]; if (!p) return;
            const t = h('input', { value: p.title }); t.oninput = () => { p.title = t.value; changed(true); };
            kids.append(h('div', { className: 'li' }, h('span', { className: 'tag' }, TYPES[p.type]), h('div', { className: 'grow' }, t),
              h('button', { className: 'b sm icon', onclick: () => { moveIn(n.children, j, -1) && (changed(true), draw()); } }, '↑'),
              h('button', { className: 'b sm icon', onclick: () => { moveIn(n.children, j, 1) && (changed(true), draw()); } }, '↓'),
              h('button', { className: 'b sm', onclick: () => go({ kind: 'page', id }) }, 'Edit'),
              h('button', { className: 'b sm danger', title: 'Take out of this dropdown', onclick: () => { n.children.splice(j, 1); changed(true); draw(); } }, '✕')));
          });
          wrap.append(kids);
        }
      });
      const orphans = Object.keys(C.pages).filter(id => !navPages().includes(id));
      if (orphans.length) {
        wrap.append(h('h3', { style: { fontSize: '13px', fontWeight: 500, margin: '18px 0 8px' } }, 'Pages not in the menu'));
        orphans.forEach(id => {
          const p = C.pages[id];
          wrap.append(h('div', { className: 'li' }, h('span', { className: 'tag' }, TYPES[p.type]), h('div', { className: 'grow' }, p.title),
            h('button', { className: 'b sm', onclick: () => { placePage(id); } }, 'Add to menu'),
            h('button', { className: 'b sm danger', onclick: () => { if (confirm(`Delete the page "${p.title}" and its content? You can undo straight afterwards.`)) { delete C.pages[id]; changed(true); draw(); } } }, 'Delete')));
        });
      }
    };
    function placePage(id, label) {
      const groups = C.nav.map((n, i) => [n, i]).filter(([n]) => n.children);
      const choice = groups.length ? prompt(`Where should "${C.pages[id].title}" go?\n0 = top of menu\n` + groups.map(([n], k) => `${k + 1} = inside "${n.label}"`).join('\n'), '0') : '0';
      if (choice === null) return;
      const k = parseInt(choice, 10);
      if (k > 0 && groups[k - 1]) groups[k - 1][0].children.push(id); else C.nav.push({ label: label || C.pages[id].title, page: id });
      changed(true); draw();
    }
    const newPage = () => {
      const box = $('#modalBox'); box.innerHTML = '';
      const data = { title: '', type: 'gallery' };
      const close = () => $('#modal').classList.remove('open');
      box.append(h('h2', {}, 'New page'), field('Page title', data, 'title'), field('Kind of page', data, 'type', { type: 'select', options: Object.entries(TYPES) }),
        h('div', { style: { display: 'flex', gap: '8px' } }, h('button', { className: 'b primary', onclick: () => {
          if (!data.title.trim()) return toast('Give the page a title', true);
          let id = slugify(data.title); while (C.pages[id]) id += '-2';
          C.pages[id] = { id, type: data.type, title: data.title.trim(), intro: '', ...(data.type === 'gallery' ? { layout: 'grid', items: [] } : {}), ...(data.type === 'text' ? { sections: [{ heading: '', body: '', image: '' }] } : {}) };
          close(); placePage(id); go({ kind: 'page', id });
        } }, 'Create'), h('button', { className: 'b', onclick: close }, 'Cancel')));
      $('#modal').classList.add('open');
    };
    draw();
    return [h('h2', {}, 'Menu & pages'), h('p', { className: 'hint' }, 'Rename, reorder, group and add pages. Changes to names here also rename the page.'),
      h('div', { style: { display: 'flex', gap: '8px', marginBottom: '16px' } },
        h('button', { className: 'b primary', onclick: newPage }, '+ New page'),
        h('button', { className: 'b', onclick: () => { const l = prompt('Name of the dropdown (e.g. portfolio)'); if (l) { C.nav.push({ label: l, children: [] }); changed(true); draw(); } } }, '+ New dropdown')),
      wrap];
  }

  function edPage() {
    const p = C.pages[view.id];
    if (!p) return [h('p', {}, 'Page not found.')];
    const head = [h('h2', {}, p.title), h('p', { className: 'hint' }, `${TYPES[p.type]} page · address: `, h('code', {}, '#/' + p.id)),
      h('div', { className: 'card' }, field('Title', p, 'title', { onchange: () => { const n = C.nav.find(x => x.page === p.id); if (n) n.label = p.title; renderSide(); } }),
        p.type !== 'text' ? field('Introduction (optional)', p, 'intro', { type: 'textarea', rows: 3, hint: 'Shown under the title. Blank line = new paragraph; **bold**, *italic*, [link](https://…)' }) : null,
        p.type === 'gallery' ? h('div', { className: 'row2' },
          field('Default layout', p, 'layout', { type: 'select', options: [['grid', 'Grid (square crops)'], ['masonry', 'Masonry (natural shapes)'], ['stack', 'Large, one per row'], ['slideshow', 'Slideshow']] }),
          h('div', { className: 'f' }, h('span', {}, 'Cover image on home page'), h('select', { onchange: e => { p.cover = e.target.value; changed(); } }, h('option', { value: '' }, 'First image'), (p.items || []).map(it => h('option', { value: it.src, selected: p.cover === it.src }, it.title || it.src.split('/').pop()))))) : null)];
    if (p.type === 'gallery') return [...head, ...galleryEditor(p)];
    if (p.type === 'text') return [...head, ...textEditor(p)];
    if (p.type === 'blog') return [...head, h('div', { className: 'note info' }, 'Blog posts are edited under ', h('a', { href: '#', onclick: e => { e.preventDefault(); go({ kind: 'posts' }); } }, 'Blog → Posts'), '.')];
    return [...head, h('div', { className: 'note info' }, 'Phone, email and form settings are under ', h('a', { href: '#', onclick: e => { e.preventDefault(); go({ kind: 'settings' }); } }, 'Settings & style'), '.')];
  }

  function galleryEditor(p) {
    p.items = p.items || [];
    const grid = h('div', { className: 'items' });
    let dragFrom = null;
    const draw = () => {
      grid.innerHTML = '';
      p.items.forEach((it, i) => {
        it.id = it.id || uid(); it.tags = it.tags || [];
        const th = h('div', { className: 'th', draggable: true, title: 'Drag to reorder', style: { backgroundImage: `url("${resolve(it.src)}")` } }, h('span', { className: 'handle' }, `⠿ ${i + 1}`), pending[it.src] ? h('span', { className: 'pend' }, 'not published') : null);
        const card = h('div', { className: 'item' }, th,
          h('div', { className: 'body' },
            field('Title', it, 'title'),
            field('Caption / details', it, 'caption', { type: 'textarea', rows: 2 }),
            h('div', { className: 'row2' }, field('Year', it, 'year'), (() => { const t = h('input', { value: it.tags.join(', ') }); t.oninput = () => { it.tags = t.value.split(',').map(x => x.trim()).filter(Boolean); changed(); }; return h('label', { className: 'f' }, h('span', {}, 'Series / tags'), t); })()),
            h('div', { className: 'row2' }, field('Status', it, 'status', { type: 'select', options: [['', '—'], ['available', 'Available'], ['sold', 'Sold']], onchange: () => draw() }),
              it.status === 'available' ? field('Price label', it, 'price', { placeholder: 'e.g. £450 or POA' }) : h('span'))),
          h('div', { className: 'acts' },
            h('span', {}, h('button', { className: 'b sm icon', title: 'Move earlier', onclick: () => { moveIn(p.items, i, -1) && (changed(), draw()); } }, '←'), ' ',
              h('button', { className: 'b sm icon', title: 'Move later', onclick: () => { moveIn(p.items, i, 1) && (changed(), draw()); } }, '→')),
            h('span', {}, h('button', { className: 'b sm', onclick: () => pickImage(src => { it.src = src; changed(); draw(); }) }, 'Replace'), ' ',
              h('button', { className: 'b sm danger', onclick: () => { p.items.splice(i, 1); changed(true); draw(); toast('Image removed – Ctrl+Z to undo'); } }, 'Delete'))));
        th.ondragstart = e => { dragFrom = i; card.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', i); };
        th.ondragend = () => card.classList.remove('dragging');
        card.ondragover = e => { if (dragFrom !== null) { e.preventDefault(); card.classList.add('over'); } };
        card.ondragleave = () => card.classList.remove('over');
        card.ondrop = e => { e.preventDefault(); card.classList.remove('over'); if (dragFrom === null || dragFrom === i) return; const [m] = p.items.splice(dragFrom, 1); p.items.splice(i, 0, m); dragFrom = null; changed(); draw(); };
        grid.append(card);
      });
      if (!p.items.length) grid.append(h('p', { className: 'hint' }, 'No images yet.'));
    };
    draw();
    return [dropZone('Add images', r => { r.forEach(({ path, name }) => p.items.push({ id: uid(), src: path, title: name, caption: '', year: String(new Date().getFullYear()), tags: [], status: '' })); changed(true); draw(); if (r.length) toast(`${r.length} image${r.length > 1 ? 's' : ''} added`); }),
      h('p', { className: 'hint' }, 'Drag the pictures to reorder. Tags and years become filter buttons on the page; “Available” adds an enquiry button.'), grid];
  }

  function textEditor(p) {
    p.sections = p.sections || [];
    const wrap = h('div');
    const draw = () => {
      wrap.innerHTML = '';
      p.sections.forEach((s, i) => wrap.append(h('div', { className: 'card' },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' } }, h('h3', { style: { margin: 0 } }, `Section ${i + 1}`),
          h('span', {}, h('button', { className: 'b sm icon', onclick: () => { moveIn(p.sections, i, -1) && (changed(), draw()); } }, '↑'), ' ',
            h('button', { className: 'b sm icon', onclick: () => { moveIn(p.sections, i, 1) && (changed(), draw()); } }, '↓'), ' ',
            h('button', { className: 'b sm danger', onclick: () => { p.sections.splice(i, 1); changed(); draw(); } }, 'Delete'))),
        field('Heading (optional)', s, 'heading'), field('Text', s, 'body', { type: 'textarea', rows: 8, hint: 'Blank line = new paragraph. **bold**, *italic*, [link text](https://…)' }),
        imageField('Image (optional)', s, 'image', draw))));
    };
    draw();
    return [wrap, h('button', { className: 'b', onclick: () => { p.sections.push({ heading: '', body: '', image: '' }); changed(); draw(); } }, '+ Add section')];
  }

  function edPosts() {
    C.posts = C.posts || [];
    const q = { s: '' };
    const list = h('div', { className: 'list posts' });
    const draw = () => {
      list.innerHTML = '';
      [...C.posts].sort((a, b) => b.date.localeCompare(a.date)).filter(p => !q.s || (p.title + p.body).toLowerCase().includes(q.s.toLowerCase())).forEach(p => list.append(
        h('div', { className: 'li', onclick: () => go({ kind: 'post', id: p.id }) }, p.images?.[0] ? h('img', { src: resolve(p.images[0]), alt: '', loading: 'lazy' }) : h('img', { alt: '' }),
          h('div', { className: 'grow' }, h('div', { style: { fontWeight: 500 } }, p.title || '(untitled)'), h('small', { style: { color: 'var(--muted)' } }, p.date, p.tags?.length ? ' · ' + p.tags.join(', ') : '')), h('span', { className: 'b sm' }, 'Edit'))));
    };
    draw();
    const search = h('input', { type: 'search', placeholder: 'Search posts…', style: { flex: 1, padding: '7px 10px', border: '1px solid var(--line)', borderRadius: '7px' } });
    search.oninput = () => { q.s = search.value; draw(); };
    return [h('h2', {}, 'Blog posts'), h('p', { className: 'hint' }, 'Newest first. Click a post to edit it.'),
      h('div', { style: { display: 'flex', gap: '8px', marginBottom: '14px' } }, h('button', { className: 'b primary', onclick: () => {
        const id = 'post-' + Date.now().toString(36);
        C.posts.unshift({ id, slug: id, title: 'New post', date: new Date().toISOString().slice(0, 10), body: '', images: [], tags: [] });
        changed(true); go({ kind: 'post', id });
      } }, '+ New post'), search), list];
  }

  function edPost() {
    const p = C.posts.find(x => x.id === view.id);
    if (!p) return [h('p', {}, 'Post not found.')];
    p.images = p.images || []; p.tags = p.tags || [];
    const imgs = h('div', { className: 'items' });
    const drawImgs = () => {
      imgs.innerHTML = '';
      p.images.forEach((src, i) => imgs.append(h('div', { className: 'item' }, h('div', { className: 'th', style: { backgroundImage: `url("${resolve(src)}")`, cursor: 'default' } }, pending[src] ? h('span', { className: 'pend' }, 'not published') : null),
        h('div', { className: 'acts', style: { paddingTop: '10px' } }, h('span', {}, h('button', { className: 'b sm icon', onclick: () => { moveIn(p.images, i, -1) && (changed(), drawImgs()); } }, '←'), ' ', h('button', { className: 'b sm icon', onclick: () => { moveIn(p.images, i, 1) && (changed(), drawImgs()); } }, '→')),
          h('button', { className: 'b sm danger', onclick: () => { p.images.splice(i, 1); changed(); drawImgs(); } }, 'Remove')))));
    };
    drawImgs();
    const tagIn = h('input', { value: p.tags.join(', ') }); tagIn.oninput = () => { p.tags = tagIn.value.split(',').map(x => x.trim()).filter(Boolean); changed(); };
    const slugIn = field('Web address', p, 'slug', { hint: 'Letters, numbers and dashes only.', onchange: v => { p.slug = slugify(v); } });
    return [h('p', {}, h('a', { href: '#', onclick: e => { e.preventDefault(); go({ kind: 'posts' }); } }, '← All posts')), h('h2', {}, p.title || 'Post'),
      h('div', { className: 'card' }, field('Title', p, 'title', { onchange: v => { if (p.slug.startsWith('post-')) { p.slug = slugify(v); slugIn.querySelector('input').value = p.slug; } } }),
        h('div', { className: 'row2' }, field('Date', p, 'date', { type: 'date' }), slugIn),
        field('Text', p, 'body', { type: 'textarea', rows: 9, hint: 'Blank line = new paragraph. **bold**, *italic*, [link text](https://…)' }),
        h('label', { className: 'f' }, h('span', {}, 'Topics (comma separated)'), tagIn)),
      h('div', { className: 'card' }, h('h3', {}, 'Pictures'), dropZone('Add pictures', r => { r.forEach(x => p.images.push(x.path)); changed(); drawImgs(); }),
        h('button', { className: 'b sm', style: { marginBottom: '12px' }, onclick: () => pickImage(src => { p.images.push(src); changed(); drawImgs(); }) }, 'Reuse an image from the site'), imgs),
      h('button', { className: 'b danger', onclick: () => { if (confirm('Delete this post? You can undo straight afterwards.')) { C.posts = C.posts.filter(x => x !== p); changed(true); go({ kind: 'posts' }); } } }, 'Delete post')];
  }

  function edHelp() {
    const remote = allImages().filter(s => /^https?:/.test(s)).length;
    return [h('h2', {}, 'Setup & tips'),
      h('div', { className: 'card' }, h('h3', {}, 'How publishing works'),
        h('ol', { className: 'steps' },
          h('li', {}, 'Your edits are kept in this browser as a draft until you press ', h('b', {}, 'Publish'), '.'),
          h('li', {}, 'Publish saves the content and any new pictures to your GitHub repository in one step.'),
          h('li', {}, 'GitHub Pages rebuilds the live site, usually within a minute.'))),
      h('div', { className: 'card' }, h('h3', {}, 'Images from the old site'),
        h('p', {}, remote ? `${remote} images are still loaded from the old Squarespace image server. To copy them into your repository (recommended before closing the Squarespace account), open your repository on GitHub → Actions → “Import images into the repo” → Run workflow. Then reload this editor.` : 'All images are stored in your repository.')),
      h('div', { className: 'card' }, h('h3', {}, 'Backup'),
        h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
          h('button', { className: 'b', onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(C, null, 2)], { type: 'application/json' })), download: 'content.json' }); a.click(); } }, 'Download content.json'),
          h('button', { className: 'b', onclick: () => { const i = h('input', { type: 'file', accept: '.json,application/json' }); i.onchange = async () => { try { const c = JSON.parse(await i.files[0].text()); if (!c.site || !c.pages) throw 0; flushHist(); C = c; changed(); renderAll(); toast('Content imported – press Publish to make it live'); } catch { toast('That file is not a site content file', true); } }; i.click(); } }, 'Import content.json…'),
          h('button', { className: 'b danger', onclick: () => { if (confirm('Discard all unpublished changes?')) { C = JSON.parse(saved); for (const k in pending) delete pending[k]; store(LS_DRAFT, null); changed(); renderAll(); } } }, 'Discard unpublished changes'))),
      h('div', { className: 'card' }, h('h3', {}, 'Shortcuts'), h('p', {}, h('code', {}, 'Ctrl/⌘ + S'), ' publish · ', h('code', {}, 'Ctrl/⌘ + Z'), ' undo · ', h('code', {}, 'Ctrl/⌘ + Shift + Z'), ' redo'))];
  }

  /* ---------- GitHub connect dialog ---------- */
  function openConnect(thenPublish) {
    const box = $('#modalBox'); box.innerHTML = '';
    const d = { ...gh };
    const close = () => $('#modal').classList.remove('open');
    box.append(h('h2', {}, 'Connect to GitHub'),
      h('p', { className: 'hint' }, 'The editor saves straight into your GitHub repository. You need a personal access token that can write to this one repository.'),
      h('ol', { className: 'steps', style: { fontSize: '13px' } },
        h('li', {}, 'On GitHub open ', h('a', { href: 'https://github.com/settings/personal-access-tokens/new', target: '_blank', rel: 'noopener' }, 'Settings → Developer settings → Fine-grained tokens → Generate new token'), '.'),
        h('li', {}, 'Repository access: ', h('b', {}, 'Only select repositories'), ' → choose this site’s repository.'),
        h('li', {}, 'Permissions → Repository permissions → ', h('b', {}, 'Contents: Read and write'), '. Generate, then paste the token below.')),
      h('div', { className: 'row3' }, field('GitHub user or organisation', d, 'owner'), field('Repository', d, 'repo'), field('Branch', d, 'branch')),
      field('Access token', d, 'token', { type: 'password', hint: 'Stored only in this browser on this device. Never share it or put it in the site files.' }),
      h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
        h('button', { className: 'b primary', onclick: async () => {
          gh = { owner: d.owner.trim(), repo: d.repo.trim(), branch: (d.branch || 'main').trim(), token: d.token.trim() };
          try {
            const remote = await loadFromGitHub();
            store(LS_GH, gh); close(); toast('Connected to GitHub');
            if (!dirty() || JSON.stringify(remote) === JSON.stringify(C)) { C = remote; saved = JSON.stringify(remote); lastSnap = saved; }
            else saved = JSON.stringify(remote);
            renderAll(); sendPreview();
            if (thenPublish) publish();
          } catch (e) { toast('Could not connect: ' + e.message, true); }
        } }, 'Connect'),
        gh.token ? h('button', { className: 'b danger', onclick: () => { gh = { owner: gh.owner, repo: gh.repo, branch: gh.branch }; store(LS_GH, gh); close(); updateStatus(); toast('Token removed from this browser'); } }, 'Forget token') : null,
        h('button', { className: 'b', onclick: close }, 'Cancel')));
    $('#modal').classList.add('open');
  }

  /* ---------- boot ---------- */
  function renderAll() { renderSide(); renderEditor(); updateStatus(); }
  async function boot() {
    guessRepo();
    let base = null;
    if (gh.token && gh.owner && gh.repo) { try { base = await loadFromGitHub(); } catch (e) { toast('GitHub: ' + e.message, true); } }
    if (!base) { try { base = await (await fetch('../data/content.json', { cache: 'no-cache' })).json(); } catch { $('#editor').innerHTML = '<p>Could not load <code>data/content.json</code>. Open the editor from the published site (or a local web server).</p>'; return; } }
    saved = JSON.stringify(base); C = clone(base);
    const draft = load(LS_DRAFT);
    if (draft?.content && JSON.stringify(draft.content) !== saved) {
      const when = new Date(draft.at).toLocaleString('en-GB');
      if (confirm(`You have unpublished changes from ${when} saved in this browser. Restore them?\n\n(Pictures uploaded but not published will need adding again.)`)) C = draft.content;
      else store(LS_DRAFT, null);
    }
    lastSnap = JSON.stringify(C);
    $('#frame').src = '../index.html?preview=1';
    renderAll();
    if (!gh.token) setTimeout(() => toast('Tip: connect GitHub (top right) so Publish can save your changes.'), 800);
  }

  $('#saveBtn').onclick = publish;
  $('#connectBtn').onclick = () => openConnect(false);
  $('#undo').onclick = undo; $('#redo').onclick = redo;
  $('#viewSite').onclick = () => open('../', '_blank');
  $('#togglePreview').onclick = () => $('#shell').classList.toggle('nopreview');
  $('#device').onclick = () => { const p = $('#preview'); p.classList.toggle('mobile'); $('#device').textContent = p.classList.contains('mobile') ? 'Desktop' : 'Mobile'; };
  $('#modal').onclick = e => { if (e.target.id === 'modal') e.target.classList.remove('open'); };
  addEventListener('keydown', e => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); if (dirty()) publish(); }
    else if (mod && e.key.toLowerCase() === 'z' && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (e.key === 'Escape') $('#modal').classList.remove('open');
  });
  addEventListener('beforeunload', e => { if (Object.keys(pending).length) { e.preventDefault(); e.returnValue = ''; } });
  boot();
})();
