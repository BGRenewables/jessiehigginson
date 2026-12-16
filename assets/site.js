/* Site renderer: builds every page from data/content.json */
(() => {
  const PREVIEW = new URLSearchParams(location.search).has('preview');
  const app = document.getElementById('app');
  let C = null;              // content
  let lbList = [], lbIdx = 0; // lightbox state
  const state = { filters: {}, layouts: {}, blogTag: '', blogQ: '' };

  /* ---------- helpers ---------- */
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const md = s => esc(s).split(/\n{2,}/).map(p => '<p>' + p
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+|#[^)\s]*|mailto:[^)\s]+)\)/g, '<a href="$2">$1</a>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/\n/g, '<br>') + '</p>').join('');
  const fmtDate = d => { try { return new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); } catch { return d; } };
  const img = (src, alt = '', extra = '') => `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" ${extra}>`;
  const ICON = {
    insta: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".8" fill="currentColor"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
    grid: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="3" width="8" height="8"/><rect x="13" y="3" width="8" height="8"/><rect x="3" y="13" width="8" height="8"/><rect x="13" y="13" width="8" height="8"/></svg>',
    masonry: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="3" width="8" height="11"/><rect x="13" y="3" width="8" height="6"/><rect x="3" y="16" width="8" height="5"/><rect x="13" y="11" width="8" height="10"/></svg>',
    stack: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="3" width="16" height="8"/><rect x="4" y="13" width="16" height="8"/></svg>',
    slideshow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="5" width="14" height="12" fill="currentColor" stroke="none"/><path d="M2 11h1M21 11h1"/><circle cx="9" cy="20.5" r="1" fill="currentColor"/><circle cx="12" cy="20.5" r="1" fill="currentColor"/><circle cx="15" cy="20.5" r="1" fill="currentColor"/></svg>'
  };

  /* ---------- theme & chrome ---------- */
  function applyTheme() {
    const s = C.site, r = document.documentElement.style;
    r.setProperty('--bg', s.background || '#fff');
    r.setProperty('--text', s.text || '#4a4a4a');
    r.setProperty('--accent', s.accent || '#1f1f1f');
    if (s.font) {
      r.setProperty('--font', `'${s.font}',system-ui,sans-serif`);
      document.getElementById('font-link').href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(s.font)}:wght@300;400;500&display=swap`;
    }
    document.body.classList.toggle('anim', s.animations !== false);
    document.querySelector('.site-title').textContent = s.title;
    document.querySelector('meta[name=description]').content = s.description || '';
    document.getElementById('footer-text').textContent = (s.footer || '').replace('{year}', new Date().getFullYear());
    const soc = [];
    if (s.instagram) soc.push(`<a href="${esc(s.instagram)}" target="_blank" rel="noopener" aria-label="Instagram">${ICON.insta}</a>`);
    if (s.email) soc.push(`<a href="mailto:${esc(s.email)}" aria-label="Email">${ICON.mail}</a>`);
    document.getElementById('social').innerHTML = soc.join('');
  }

  function buildNav() {
    const nav = document.getElementById('nav');
    nav.innerHTML = C.nav.map(n => {
      if (n.children) {
        const kids = n.children.filter(id => C.pages[id]).map(id => `<li><a href="#/${id}" data-page="${id}">${esc(C.pages[id].title)}</a></li>`).join('');
        return `<li class="has-sub"><button class="nav-parent" aria-haspopup="true" data-kids="${n.children.join(' ')}">${esc(n.label)}</button><ul class="sub">${kids}</ul></li>`;
      }
      return `<li><a href="#/${n.page}" data-page="${n.page}">${esc(n.label)}</a></li>`;
    }).join('');
    nav.querySelectorAll('.nav-parent').forEach(b => b.onclick = e => {
      e.stopPropagation(); const li = b.parentElement; const was = li.classList.contains('open');
      nav.querySelectorAll('li.open').forEach(x => x.classList.remove('open')); if (!was) li.classList.add('open');
    });
  }
  function markNav(id) {
    document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('active', a.dataset.page === id));
    document.querySelectorAll('#nav .nav-parent').forEach(b => b.classList.toggle('active', b.dataset.kids.split(' ').includes(id)));
  }

  /* ---------- pages ---------- */
  function renderHome() {
    const h = C.home || {};
    const portfolio = C.nav.flatMap(n => n.children || (n.page ? [n.page] : [])).map(id => C.pages[id]).filter(p => p && p.type === 'gallery' && p.items?.length);
    let html = '';
    if (h.heroImage) html += `<figure class="hero" style="margin:0" data-lb="0">${img(h.heroImage, h.heroCaption, 'fetchpriority="high" loading="eager"')}</figure><div class="hero-cap">${esc(h.heroCaption || '')}</div>`;
    if (h.intro) html += `<div class="home-intro reveal">${md(h.intro)}</div>`;
    if (h.showSections !== false && portfolio.length) {
      html += `<div class="section-grid">` + portfolio.map(p => `<a class="section-card reveal" href="#/${p.id}"><div class="thumb">${img(p.cover || p.items[0].src, p.title)}</div><div class="label"><span>${esc(p.title)}</span><span class="count">${p.items.length}</span></div></a>`).join('') + `</div>`;
    }
    app.innerHTML = html;
    const hero = app.querySelector('.hero');
    if (hero) {
      const im = hero.querySelector('img');
      const done = () => hero.classList.add('loaded');
      im.complete ? requestAnimationFrame(done) : (im.onload = done);
      hero.onclick = () => openLB([{ src: h.heroImage, title: h.heroCaption || '' }], 0);
    }
  }

  function renderGallery(p) {
    const items = p.items || [];
    const layout = state.layouts[p.id] || p.layout || 'grid';
    const tags = [...new Set(items.flatMap(i => i.tags || []))];
    const years = [...new Set(items.map(i => i.year).filter(Boolean))].sort().reverse();
    const f = state.filters[p.id] || '';
    const shown = items.filter(i => !f || (i.tags || []).includes(f) || i.year === f);
    const filterVals = [...tags, ...(years.length > 1 ? years : [])];
    let html = `<div class="page-head"><h2 class="page-title">${esc(p.title)}</h2>${p.intro ? `<div class="intro">${md(p.intro)}</div>` : ''}</div>`;
    html += `<div class="toolbar"><div class="chips">${filterVals.length > 1 ? [`<button class="chip ${!f ? 'on' : ''}" data-f="">all</button>`, ...filterVals.map(v => `<button class="chip ${f === v ? 'on' : ''}" data-f="${esc(v)}">${esc(v)}</button>`)].join('') : ''}</div>
      <div class="layouts" role="group" aria-label="Layout">${['grid', 'masonry', 'stack', 'slideshow'].map(l => `<button title="${l}" aria-label="${l} view" data-l="${l}" class="${l === layout ? 'on' : ''}">${ICON[l]}</button>`).join('')}</div></div>`;
    if (!shown.length) html += `<p class="empty">Nothing here yet.</p>`;
    else if (layout === 'slideshow') html += slideshowHTML(shown);
    else html += `<div class="gallery ${layout}">` + shown.map((it, i) => workHTML(it, i)).join('') + `</div>`;
    app.innerHTML = html;
    app.querySelectorAll('.chip[data-f]').forEach(b => b.onclick = () => { state.filters[p.id] = b.dataset.f; renderGallery(p); reveal(); });
    app.querySelectorAll('.layouts button').forEach(b => b.onclick = () => { state.layouts[p.id] = b.dataset.l; renderGallery(p); reveal(); });
    app.querySelectorAll('.work .img').forEach(el => el.onclick = () => openLB(shown, +el.dataset.i));
    app.querySelectorAll('.enquire').forEach(b => b.onclick = () => enquire(b.dataset.t));
    if (layout === 'slideshow') initSlideshow(shown);
  }
  function capHTML(it) {
    const t = it.title ? `<strong>${esc(it.title)}</strong>` : '';
    const c = it.caption && it.caption !== it.title ? esc(it.caption) : '';
    return t + c;
  }
  function workHTML(it, i) {
    const badge = it.status ? `<span class="badge ${esc(it.status)}">${esc(it.status === 'available' ? (it.price || 'available') : it.status)}</span>` : '';
    const enq = it.status === 'available' ? `<button class="enquire" data-t="${esc(it.title)}">Enquire about this piece</button>` : '';
    return `<figure class="work reveal" style="margin:0"><div class="img" data-i="${i}">${badge}${img(it.src, it.title || it.caption)}</div><figcaption class="cap">${capHTML(it)}${enq ? '<br>' + enq : ''}</figcaption></figure>`;
  }
  function slideshowHTML(list) {
    return `<div class="slideshow"><div class="stage">${list.map((it, i) => img(it.src, it.title, `data-i="${i}" class="${i ? '' : 'on'}"`)).join('')}
      <button class="ss-btn ss-prev" aria-label="Previous">&#8249;</button><button class="ss-btn ss-next" aria-label="Next">&#8250;</button></div>
      <div class="ss-cap"></div><div class="thumbs">${list.map((it, i) => img(it.src, '', `data-i="${i}"`)).join('')}</div></div>`;
  }
  function initSlideshow(list) {
    const root = app.querySelector('.slideshow'); let i = 0, timer;
    const show = n => {
      i = (n + list.length) % list.length;
      root.querySelectorAll('.stage img').forEach(im => im.classList.toggle('on', +im.dataset.i === i));
      root.querySelectorAll('.thumbs img').forEach(im => im.classList.toggle('on', +im.dataset.i === i));
      root.querySelector('.ss-cap').innerHTML = capHTML(list[i]);
      root.querySelector(`.thumbs img[data-i="${i}"]`).scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    };
    const auto = () => { clearInterval(timer); timer = setInterval(() => { if (!document.body.contains(root)) return clearInterval(timer); show(i + 1); }, 5000); };
    root.querySelector('.ss-prev').onclick = () => { show(i - 1); auto(); };
    root.querySelector('.ss-next').onclick = () => { show(i + 1); auto(); };
    root.querySelectorAll('.thumbs img').forEach(t => t.onclick = () => { show(+t.dataset.i); auto(); });
    root.querySelectorAll('.stage img').forEach(t => t.onclick = () => openLB(list, i));
    swipe(root.querySelector('.stage'), d => { show(i + d); auto(); });
    show(0); auto();
  }

  function renderText(p) {
    const secs = p.sections || [];
    const pics = secs.filter(s => s.image).map(s => ({ src: s.image, title: s.heading || p.title }));
    app.innerHTML = `<div class="page-head"><h2 class="page-title">${esc(p.title)}</h2></div>` + secs.map(s => `<section class="text-section reveal ${s.image ? '' : 'noimg'}">
      ${s.image ? `<div class="ts-img">${img(s.image, s.heading || p.title)}</div>` : ''}
      <div>${s.heading ? `<h2>${esc(s.heading)}</h2>` : ''}${md(s.body)}</div></section>`).join('');
    app.querySelectorAll('.ts-img img').forEach((im, i) => im.onclick = () => openLB(pics, i));
  }

  function postHTML(post, full) {
    const ims = post.images || [];
    return `<article class="post reveal"><time>${fmtDate(post.date)}</time><h2>${full ? esc(post.title) : `<a href="#/blog/${esc(post.slug)}">${esc(post.title)}</a>`}</h2>
      ${md(post.body)}
      ${ims.length ? `<div class="post-images ${ims.length === 1 ? 'one' : ''}">${ims.map((s, i) => img(s, post.title, `data-post="${esc(post.slug)}" data-i="${i}"`)).join('')}</div>` : ''}
      ${post.tags?.length ? `<div class="tags">${post.tags.map(t => `<button class="chip" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}</article>`;
  }
  function sortedPosts() { return [...(C.posts || [])].sort((a, b) => b.date.localeCompare(a.date)); }
  function renderBlog(p, slug) {
    const all = sortedPosts();
    const side = (list) => `<aside class="blog-side"><input class="search" type="search" placeholder="Search posts" value="${esc(state.blogQ)}" aria-label="Search posts">
      <h3>Topics</h3><div class="chips" style="margin-bottom:30px">${[...new Set(all.flatMap(x => x.tags || []))].sort().map(t => `<button class="chip ${state.blogTag === t ? 'on' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      <h3>Latest posts</h3>${all.slice(0, 8).map(x => `<div style="margin-bottom:12px;font-size:13px;line-height:1.4"><a href="#/blog/${esc(x.slug)}" style="text-decoration:none;color:var(--accent)">${esc(x.title)}</a><br><small style="color:var(--muted)">${fmtDate(x.date)}</small></div>`).join('')}</aside>`;
    let main;
    if (slug) {
      const i = all.findIndex(x => x.slug === slug);
      if (i < 0) return renderMissing();
      const newer = all[i - 1], older = all[i + 1];
      main = postHTML(all[i], true) + `<nav class="post-nav"><span>${newer ? `<a href="#/blog/${esc(newer.slug)}">&larr; ${esc(newer.title)}</a>` : ''}</span><span>${older ? `<a href="#/blog/${esc(older.slug)}">${esc(older.title)} &rarr;</a>` : ''}</span></nav>`;
    } else {
      const q = state.blogQ.toLowerCase();
      const list = all.filter(x => (!state.blogTag || (x.tags || []).includes(state.blogTag)) && (!q || (x.title + ' ' + x.body).toLowerCase().includes(q)));
      main = (state.blogTag ? `<p style="font-size:13px">Showing posts in <strong>${esc(state.blogTag)}</strong> · <a href="#" class="clear-tag">show all</a></p>` : '') + (list.length ? list.map(x => postHTML(x)).join('') : '<p class="empty">No posts match.</p>');
    }
    app.innerHTML = `<div class="page-head"><h2 class="page-title">${esc(p.title)}</h2>${p.intro ? `<div class="intro">${md(p.intro)}</div>` : ''}</div><div class="blog-layout"><div class="blog-main">${main}</div>${side()}</div>`;
    app.querySelectorAll('[data-tag]').forEach(b => b.onclick = () => { state.blogTag = state.blogTag === b.dataset.tag ? '' : b.dataset.tag; slug ? (location.hash = '#/blog') : renderBlog(p); reveal(); scrollTo({ top: 0 }); });
    const ct = app.querySelector('.clear-tag'); if (ct) ct.onclick = e => { e.preventDefault(); state.blogTag = ''; renderBlog(p); reveal(); };
    const s = app.querySelector('.search');
    s.oninput = () => { state.blogQ = s.value; if (slug) { location.hash = '#/blog'; return; } const pos = s.selectionStart; renderBlog(p); reveal(); const n = app.querySelector('.search'); n.focus(); n.setSelectionRange(pos, pos); };
    app.querySelectorAll('img[data-post]').forEach(im => im.onclick = () => {
      const post = all.find(x => x.slug === im.dataset.post);
      openLB(post.images.map(src => ({ src, title: post.title, caption: fmtDate(post.date) })), +im.dataset.i);
    });
  }

  function renderContact(p) {
    const s = C.site;
    app.innerHTML = `<div class="page-head"><h2 class="page-title">${esc(p.title)}</h2>${p.intro ? `<div class="intro">${md(p.intro)}</div>` : ''}</div>
    <div class="contact-layout"><form class="form reveal" novalidate>
      <div class="row"><label>First Name <small>(required)</small><input name="firstName" required autocomplete="given-name"></label><label>Last Name <small>(required)</small><input name="lastName" required autocomplete="family-name"></label></div>
      <label>Email Address <small>(required)</small><input name="email" type="email" required autocomplete="email"></label>
      <label>Subject <small>(required)</small><input name="subject" required value="${esc(state.enquiry || '')}"></label>
      <label>Message <small>(required)</small><textarea name="message" required></textarea></label>
      <input type="text" name="_gotcha" style="display:none" tabindex="-1" autocomplete="off">
      <button class="btn" type="submit">Submit</button><div class="form-msg" role="status"></div></form>
      <div class="details reveal"><p><strong>${esc(s.title)}</strong><br>${s.location ? esc(s.location) + '<br>' : ''}${s.phone ? `<a href="tel:${esc(s.phone.replace(/[^+\d]/g, '').replace('+440', '+44'))}">${esc(s.phone)}</a><br>` : ''}${s.email ? `<a href="mailto:${esc(s.email)}">${esc(s.email)}</a><br>` : ''}${s.instagram ? `<a href="${esc(s.instagram)}" target="_blank" rel="noopener">Instagram</a>` : ''}</p></div></div>`;
    state.enquiry = '';
    const form = app.querySelector('form'), msg = form.querySelector('.form-msg');
    form.onsubmit = async e => {
      e.preventDefault();
      const bad = [...form.querySelectorAll('[required]')].find(x => !x.value.trim() || (x.type === 'email' && !/^\S+@\S+\.\S+$/.test(x.value)));
      if (bad) { msg.textContent = 'Please fill in every field with a valid email address.'; bad.focus(); return; }
      const data = Object.fromEntries(new FormData(form));
      if (PREVIEW) { msg.textContent = 'Preview mode – message not sent.'; return; }
      if (s.formEndpoint) {
        msg.textContent = 'Sending…';
        try {
          const r = await fetch(s.formEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(data) });
          if (!r.ok) throw 0; form.reset(); msg.textContent = 'Thank you, your message has been sent.';
        } catch { msg.textContent = 'Sorry, something went wrong. Please try again or get in touch by phone.'; }
      } else if (s.email) {
        location.href = `mailto:${s.email}?subject=${encodeURIComponent(data.subject)}&body=${encodeURIComponent(data.message + '\n\n' + data.firstName + ' ' + data.lastName + '\n' + data.email)}`;
        msg.textContent = 'Opening your email app…';
      } else msg.textContent = 'The contact form isn’t connected yet – please phone instead.';
    };
  }
  function enquire(title) { state.enquiry = 'Enquiry: ' + title; location.hash = '#/contact'; }
  function renderMissing() { app.innerHTML = `<div class="page-head"><h2 class="page-title">Page not found</h2></div><p><a href="#/">Back to the home page</a></p>`; }

  /* ---------- router ---------- */
  function route() {
    if (!C) return;
    document.body.classList.remove('menu-open');
    document.querySelectorAll('#nav li.open').forEach(x => x.classList.remove('open'));
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    const id = parts[0] || '';
    markNav(id);
    const p = C.pages[id];
    if (!id) renderHome();
    else if (!p) renderMissing();
    else if (p.type === 'gallery') renderGallery(p);
    else if (p.type === 'text') renderText(p);
    else if (p.type === 'blog') renderBlog(p, parts[1]);
    else if (p.type === 'contact') renderContact(p);
    document.title = (p ? (parts[1] && p.type === 'blog' ? (C.posts.find(x => x.slug === parts[1])?.title || p.title) : p.title) + ' — ' : '') + C.site.title;
    app.classList.remove('fade-page'); void app.offsetWidth; app.classList.add('fade-page');
    reveal();
  }

  /* ---------- reveal on scroll ---------- */
  let io;
  function reveal() {
    io?.disconnect();
    io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -40px' });
    app.querySelectorAll('.reveal:not(.in)').forEach(el => io.observe(el));
  }

  /* ---------- lightbox ---------- */
  const lb = document.getElementById('lb'), lbImg = lb.querySelector('.lb-stage img');
  function openLB(list, i) { lbList = list; lb.classList.add('open'); document.body.style.overflow = 'hidden'; showLB(i); lb.querySelector('.x').focus(); }
  function closeLB() { lb.classList.remove('open'); document.body.style.overflow = ''; lbImg.classList.remove('zoom'); }
  function showLB(i) {
    lbIdx = (i + lbList.length) % lbList.length; const it = lbList[lbIdx];
    lbImg.classList.remove('zoom'); lbImg.style.opacity = 0;
    lbImg.onload = () => lbImg.style.opacity = 1; lbImg.src = it.src; lbImg.alt = it.title || '';
    const enq = it.status === 'available' ? ` <button class="enquire" data-t="${esc(it.title)}">Enquire</button>` : '';
    lb.querySelector('.lb-cap').innerHTML = capHTML(it) + enq;
    lb.querySelector('.lb-count').textContent = lbList.length > 1 ? `${lbIdx + 1} / ${lbList.length}` : '';
    lb.querySelectorAll('.arr').forEach(a => a.style.display = lbList.length > 1 ? '' : 'none');
    const e = lb.querySelector('.lb-cap .enquire'); if (e) e.onclick = () => { closeLB(); enquire(e.dataset.t); };
    if (lbList[lbIdx + 1]) new Image().src = lbList[lbIdx + 1].src;
  }
  lb.querySelector('.x').onclick = closeLB;
  lb.querySelector('.prev').onclick = () => showLB(lbIdx - 1);
  lb.querySelector('.next').onclick = () => showLB(lbIdx + 1);
  lb.querySelector('.lb-stage').onclick = e => { if (e.target === e.currentTarget) closeLB(); };
  lbImg.onclick = e => {
    const r = lbImg.getBoundingClientRect();
    lbImg.style.transformOrigin = `${(e.clientX - r.left) / r.width * 100}% ${(e.clientY - r.top) / r.height * 100}%`;
    lbImg.classList.toggle('zoom');
  };
  addEventListener('keydown', e => {
    if (!lb.classList.contains('open')) return;
    if (e.key === 'Escape') closeLB(); if (e.key === 'ArrowLeft') showLB(lbIdx - 1); if (e.key === 'ArrowRight') showLB(lbIdx + 1);
  });
  function swipe(el, cb) {
    let x0 = null;
    el.addEventListener('touchstart', e => x0 = e.touches[0].clientX, { passive: true });
    el.addEventListener('touchend', e => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 45) cb(dx < 0 ? 1 : -1); x0 = null; });
  }
  swipe(lb.querySelector('.lb-stage'), d => { if (!lbImg.classList.contains('zoom')) showLB(lbIdx + d); });

  /* ---------- chrome events ---------- */
  document.querySelector('.menu-btn').onclick = () => { const o = document.body.classList.toggle('menu-open'); document.querySelector('.menu-btn').setAttribute('aria-expanded', o); };
  document.addEventListener('click', e => { if (!e.target.closest('.has-sub')) document.querySelectorAll('#nav li.open').forEach(x => x.classList.remove('open')); });
  const header = document.querySelector('.site-header'), top = document.querySelector('.to-top');
  addEventListener('scroll', () => { header.classList.toggle('scrolled', header.classList.contains('scrolled') ? scrollY > 5 : scrollY > 60 && document.documentElement.scrollHeight - innerHeight > 150); top.classList.toggle('show', scrollY > 700); }, { passive: true });
  top.onclick = () => scrollTo({ top: 0, behavior: 'smooth' });
  addEventListener('hashchange', () => { route(); scrollTo({ top: 0 }); });

  /* ---------- boot ---------- */
  function load(content) { C = content; applyTheme(); buildNav(); route(); }
  if (PREVIEW) {
    const f = document.createElement('div'); f.className = 'preview-flag'; f.textContent = 'Preview – unsaved changes'; document.body.appendChild(f);
    addEventListener('message', e => { if (e.origin === location.origin && e.data?.type === 'content') { const y = scrollY; load(e.data.content); scrollTo(0, y); } });
    parent !== window && parent.postMessage({ type: 'preview-ready' }, location.origin);
  }
  fetch('data/content.json', { cache: 'no-cache' }).then(r => r.json()).then(c => { if (!C) load(c); })
    .catch(() => { app.innerHTML = '<p class="empty">Could not load site content. If you opened this file directly, run it from GitHub Pages or a local web server.</p>'; });
  window.SiteRenderer = { load };
})();
