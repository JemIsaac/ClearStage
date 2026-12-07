// ClearStage Remote: control the show from a phone, an iPad or another computer on the same network.
// One app, three layouts:
//   phone    one thing at a time: Live + Next always at the top, big Back / Next at the bottom, tabs to switch
//   tablet   playlist / library / tools on the left, Live + Next and the slides on the right
//   computer playlist and library | slides | Live, Next, notes and tools, with keyboard shortcuts
// Every feature is in every layout; only where it sits changes.
(function () {
  const $ = id => document.getElementById(id);
  const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} } };

  // ---------- which PC ----------
  // One link, every PC: the page stays where it was opened and talks to the PC you pick (BASE). Each PC keeps its own PIN.
  let target = (() => { try { return JSON.parse(store.get('cs-target') || 'null'); } catch (e) { return null; } })();
  let BASE = target && target.url ? target.url.replace(/\/$/, '') : '';
  const pinKey = () => 'bp-pin' + (BASE ? ':' + BASE : '');
  let pin = new URLSearchParams(location.search).get('pin') || store.get(pinKey()) || store.get('bp-pin') || '';
  let state = null, status = {}, es = null, pcName = '', online = false;
  const mediaUrl = f => /^(https?|data|blob):/.test(f) ? f : BASE + '/media/' + encodeURIComponent(f) + (pin ? '?pin=' + encodeURIComponent(pin) : '');

  // ---------- helpers ----------
  function h(tag, attrs, ...kids) {
    let id = null; tag = tag.replace(/#([\w-]+)/, (m, x) => { id = x; return ''; });
    const [t, ...cls] = tag.split('.'); const el = document.createElement(t || 'div'); if (cls.length) el.className = cls.join(' '); if (id) el.id = id;
    for (const k in attrs || {}) { const v = attrs[k]; if (v == null || v === false) continue; if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'style') { for (const sk in v) { if (sk.startsWith('--')) el.style.setProperty(sk, v[sk]); else el.style[sk] = v[sk]; } } else if (k === 'html') el.innerHTML = v; else el.setAttribute(k, v === true ? '' : v); }
    for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(c));
    return el;
  }
  const P = {
    slides: '<rect x="3" y="4" width="8" height="6" rx="1.5"/><rect x="13" y="4" width="8" height="6" rx="1.5"/><rect x="3" y="14" width="8" height="6" rx="1.5"/><rect x="13" y="14" width="8" height="6" rx="1.5"/>',
    playlist: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    library: '<path d="M4 4h5v16H4zM10 4h5v16h-5z"/><path d="m16 5 4 1-3 14-4-1z"/>',
    tools: '<rect x="2" y="6" width="20" height="12" rx="4"/><path d="M7 10v4M5 12h4M15.5 11h.01M18 13h.01"/>',
    more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
    prev: '<path d="m15 18-6-6 6-6"/>', next: '<path d="m9 18 6-6-6-6"/>', down: '<path d="m6 9 6 6 6-6"/>',
    logo: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-9 8"/>',
    black: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>',
    clear: '<path d="M18 6 6 18M6 6l12 12"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', play: '<path d="M7 5v14l11-7z" fill="currentColor"/>', pause: '<path d="M8 5v14M16 5v14"/>',
    restart: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>', folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    check: '<path d="M20 6 9 17l-5-5"/>', spin: '<circle cx="12" cy="12" r="9"/><path d="M12 3v9l6 4"/>',
    back10: '<path d="M11 17 6 12l5-5"/><path d="M18 17l-5-5 5-5"/>', fwd10: '<path d="m13 17 5-5-5-5"/><path d="m6 17 5-5-5-5"/>',
    note: '<path d="M5 4h10l4 4v12H5z"/><path d="M9 12h6M9 16h4"/>', pc: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    text: '<path d="M5 6h14M12 6v13M9 19h6"/>', book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/>',
    music: '<path d="M9 18V6l11-2v12"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>', video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3z"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>', keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
    grid: '<path d="M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18"/>', layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>'
  };
  const ic = (n, s) => h('span.ic', { html: `<svg viewBox="0 0 24 24" width="${s || 18}" height="${s || 18}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ''}</svg>` });
  let tt; function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 1900); }
  const fmt = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const buzz = () => { if (navigator.vibrate) navigator.vibrate(8); };
  const api = (p, opts = {}) => fetch(BASE + p, Object.assign({}, opts, { headers: Object.assign({ 'x-pin': pin, 'Content-Type': 'application/json' }, opts.headers || {}) }));
  async function cmd(action, extra) {
    buzz();
    try { const r = await api('/api/cmd', { method: 'POST', body: JSON.stringify(Object.assign({ action }, extra || {})) }); if (r.status === 401) askPin(); }
    catch (e) { toast('Not connected'); }
  }
  function sheet(title, items, tip) {
    const box = $('sheetBox'); box.innerHTML = '';
    box.append(h('div.sheet-t', null, title));
    if (tip) box.append(h('div.sheet-tip', null, tip));
    for (const it of items) box.append(h('button.sheet-i' + (it.on ? '.on' : '') + (it.primary ? '.primary' : '') + (it.danger ? '.danger' : ''), { disabled: !!it.disabled, onclick: () => { closeSheet(); it.onClick && it.onClick(); } }, it.icon ? ic(it.icon, 17) : null, h('span', null, it.label), it.on ? ic('check', 16) : null));
    box.append(h('button.sheet-i.cancel', { onclick: closeSheet }, h('span', null, 'Cancel')));
    $('sheet').hidden = false;
  }
  const closeSheet = () => { $('sheet').hidden = true; };
  function askText(title, value, ok) {
    return new Promise(res => {
      const box = $('sheetBox'); box.innerHTML = '';
      const ta = h('textarea.in', { rows: 4 }); ta.value = value || '';
      const done = v => { closeSheet(); res(v); };
      box.append(h('div.sheet-t', null, title), ta, h('div.row2', null, h('button.btn', { onclick: () => done(null) }, 'Cancel'), h('button.btn.primary', { onclick: () => done(ta.value) }, ok || 'Save')));
      $('sheet').hidden = false; setTimeout(() => ta.focus(), 50);
    });
  }

  // ---------- snapshot helpers ----------
  const slidesOf = d => d && d.slides ? BPModel.orderedSlides(d) : [];
  const liveDoc = () => state && state.liveRef && state.docs[state.liveRef.docId];
  const liveSlide = () => { const d = liveDoc(); return d && d.type !== 'media' ? slidesOf(d)[state.liveRef.index] : null; };
  const liveGame = () => { const s = liveSlide(); return s && (s.elements || []).find(e => e.kind === 'game' && window.BPGames && BPGames.TYPES[e.game]); };
  const sectionOf = entryId => { let hd = null; for (const e of (state.playlist || { entries: [] }).entries) { if (e.type === 'header') hd = e; if (e.id === entryId) return hd; } return null; };
  function upNext() {
    const pl = state.playlist, ref = state.liveRef; if (!pl) return null;
    const docs = pl.entries.filter(e => e.type === 'doc' && state.docs[e.docId]);
    if (!ref) { const e = docs[0]; return e ? { e, d: state.docs[e.docId], i: 0 } : null; }
    const d = state.docs[ref.docId];
    if (d && d.type !== 'media' && ref.index + 1 < slidesOf(d).length) return { e: { id: ref.entryId }, d, i: ref.index + 1 };
    const k = docs.findIndex(e => e.id === ref.entryId);
    const e = docs[k + 1]; return e ? { e, d: state.docs[e.docId], i: 0 } : null;
  }
  const renderThumb = (box, d, i) => BPRender.render(box, { slide: d.type === 'media' ? null : slidesOf(d)[i], doc: d.type === 'media' ? d : null }, { mediaUrl });
  const hasTools = () => !!(state && (liveGame() || state.wheel || (state.layers && (state.layers.audio || (state.layers.media && state.layers.media.kind === 'video'))) || state.hasTimer));

  // ---------- layout ----------
  const MODES = {
    phone: { tabs: ['slides', 'playlist', 'library', 'tools', 'more'] },
    tablet: { tabs: ['playlist', 'library', 'tools', 'more'] },
    desktop: { tabs: ['playlist', 'library'], right: ['tools', 'more'] }
  };
  const LBL = { slides: 'Slides', playlist: 'Playlist', library: 'Library', tools: 'Live', more: 'More' };
  let mode = '';
  const tabOf = { phone: store.get('cs-tab-phone') || 'slides', tablet: store.get('cs-tab-tablet') || 'playlist', desktop: store.get('cs-tab-desktop') || 'playlist', right: store.get('cs-tab-right') || 'tools' };
  function pickMode() {
    const w = window.innerWidth, coarse = matchMedia('(pointer: coarse)').matches;
    return w < 700 ? 'phone' : (w >= 1180 && !coarse) || w >= 1500 ? 'desktop' : 'tablet';
  }

  // Parts that are built once and moved between places when the layout changes
  const panes = {};
  for (const k of ['slides', 'playlist', 'library', 'tools', 'more']) panes[k] = h('section.pane.pane-' + k, { 'data-pane': k });
  const stage = buildStage();
  const topBar = buildTop();
  const navBox = h('div.navbtns', null,
    h('button.nav.prev', { onclick: () => cmd('prev'), 'aria-label': 'Back' }, ic('prev', 26), h('span', null, 'Back')),
    h('button.nav.next', { onclick: () => cmd('next'), 'aria-label': 'Next' }, h('span', null, 'Next'), ic('next', 26)));

  function segBar(list, which) {
    return h('div.seg', { role: 'tablist' }, list.map(k => h('button' + (tabOf[which] === k ? '.on' : ''), { 'data-tab': k, role: 'tab', onclick: () => setTab(which, k) }, ic(k, 16), h('span', null, LBL[k]), k === 'tools' ? h('i.dotb') : null)));
  }
  function tabBar(list) {
    return h('nav.tabbar', null, list.map(k => h('button' + (tabOf.phone === k ? '.on' : ''), { 'data-tab': k, onclick: () => setTab('phone', k) }, h('span.tbi', null, ic(k, 22), k === 'tools' ? h('i.dotb') : null), h('span', null, LBL[k]))));
  }
  function setTab(which, k) {
    if (tabOf[which] === k && which === 'phone') { const p = panes[k]; (p.closest('.col') || document.scrollingElement).scrollTo({ top: 0, behavior: 'smooth' }); }
    tabOf[which] = k; store.set('cs-tab-' + which, k);
    paintTabs(); renderPanes();
  }
  function paintTabs() {
    document.querySelectorAll('[data-tab]').forEach(b => {
      const which = b.closest('.right') ? 'right' : mode;
      b.classList.toggle('on', tabOf[which] === b.dataset.tab);
    });
    const show = new Set(visiblePanes());
    for (const k in panes) panes[k].hidden = !show.has(k);
    document.querySelectorAll('.dotb').forEach(d => d.classList.toggle('on', hasTools()));
  }
  function visiblePanes() {
    if (mode === 'phone') return [tabOf.phone];
    if (mode === 'tablet') return ['slides', tabOf.tablet];
    return ['slides', tabOf.desktop, tabOf.right];
  }
  function layout() {
    const m = pickMode(); if (m === mode) return; mode = m;
    if (!MODES[m].tabs.includes(tabOf[m])) tabOf[m] = MODES[m].tabs[0];
    if (!MODES.desktop.right.includes(tabOf.right)) tabOf.right = 'tools';
    document.body.className = 'mode-' + m;
    const side = $('side'), center = $('center'), right = $('right'), dock = $('dock'), top = $('top');
    for (const el of [side, center, right, dock]) el.innerHTML = '';
    top.innerHTML = ''; top.append(topBar);
    if (m === 'phone') {
      center.append(stage, ...MODES.phone.tabs.map(k => panes[k]));
      dock.append(navBox, tabBar(MODES.phone.tabs));
    } else if (m === 'tablet') {
      side.append(segBar(MODES.tablet.tabs, 'tablet'), h('div.colbody', null, panes.playlist, panes.library, panes.tools, panes.more));
      center.append(stage, h('div.colbody', null, panes.slides));
      dock.append(navBox);
    } else {
      side.append(segBar(MODES.desktop.tabs, 'desktop'), h('div.colbody', null, panes.playlist, panes.library));
      center.append(h('div.colbody', null, panes.slides));
      right.append(stage, segBar(MODES.desktop.right, 'right'), h('div.colbody', null, panes.tools, panes.more));
      stage.querySelector('.stage-nav').append(navBox);
    }
    if (m !== 'desktop' && navBox.parentNode && navBox.parentNode.classList.contains('stage-nav')) dock.prepend(navBox);
    lastStageSig = ''; lastSlidesKey = '';
    paintTabs();
    if (state) render();
  }
  window.addEventListener('resize', () => layout());

  // ---------- top bar ----------
  function buildTop() {
    const pcBtn = h('button.pcbtn', { onclick: showPCs, title: 'Change computer' }, h('span.dot#dot'), h('span.pcname#pcname', null, 'Connecting…'), ic('down', 14));
    const sel = h('select.plsel#plSel', { 'aria-label': 'Playlist', onchange: e => cmd('playlist', { id: e.target.value }) });
    return h('div.topin', null, pcBtn, h('div.plwrap', null, ic('playlist', 15), sel));
  }
  function paintTop() {
    const nm = $('pcname'); if (!nm) return;
    const ws = state && state.campus && state.campus.name;
    nm.textContent = !state ? (online ? 'Loading…' : nm.textContent) : (pcName ? pcName : 'ClearStage') + (ws ? ' · ' + ws : '');
    const sel = $('plSel'); if (!state || !state.playlists) return;
    const sig = state.playlists.map(p => p.id + p.name).join('|') + (state.playlist ? state.playlist.id : '');
    if (sel.__sig !== sig) {
      sel.__sig = sig; sel.innerHTML = '';
      if (!state.playlists.length) sel.append(h('option', null, 'No playlists'));
      for (const p of state.playlists) sel.append(h('option', { value: p.id }, p.name));
      if (state.playlist) sel.value = state.playlist.id;
    }
  }

  // ---------- stage: Live, Next, notes, quick buttons ----------
  function buildStage() {
    const live = h('div.scr.scr-live', null, h('div.pv#pv'), h('span.tag.live', null, 'LIVE'), h('div.badges#pvBadges'), h('div.pvprog#pvProg', { hidden: true }, h('i')));
    const next = h('div.scr.scr-next', null, h('div.pv#nx'), h('span.tag', null, 'NEXT'), h('div.nxname#nxName'));
    // Swipe the live picture: left = next, right = back
    let sx = null, sy = 0;
    live.addEventListener('touchstart', e => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; }, { passive: true });
    live.addEventListener('touchend', e => { if (sx == null) return; const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy; sx = null; if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) cmd(dx < 0 ? 'next' : 'prev'); }, { passive: true });
    next.addEventListener('click', () => cmd('next'));
    const quick = h('div.quick#quick');
    const notes = h('div.notes#notes', { hidden: true });
    return h('section.stage', null, h('div.screens', null, live, next), notes, quick, h('div.stage-nav'));
  }
  let lastStageSig = '';
  function paintStage() {
    const L = state.live || {};
    let sig = ''; try { sig = JSON.stringify([L.test || '', L.slide ? [L.slide.slide, L.slide.footer] : 0, L.media ? L.media.doc.id : 0, upNextSig()]); } catch (e) { sig = String(Math.random()); }
    if (sig !== lastStageSig) {
      lastStageSig = sig;
      const pv = $('pv');
      if (L.test) pv.innerHTML = '<div class="pv-msg">Test pattern</div>';
      else if (L.slide) BPRender.render(pv, { slide: L.slide.slide, footer: L.slide.footer }, { mediaUrl });
      else if (L.media) BPRender.render(pv, { doc: L.media.doc }, { mediaUrl });
      else pv.innerHTML = '<div class="pv-msg">Logo</div>';
      const nx = upNext(), nb = $('nx');
      if (nx) { renderThumb(nb, nx.d, nx.i); $('nxName').textContent = nx.d.name + (nx.d.type !== 'media' && slidesOf(nx.d).length > 1 ? ' · ' + (nx.i + 1) : ''); } else { nb.innerHTML = '<div class="pv-msg">End of playlist</div>'; $('nxName').textContent = ''; }
    }
    $('pv').classList.toggle('black', !!L.black);
    const b = $('pvBadges'); b.innerHTML = '';
    if (L.black) b.append(h('span.bk', null, 'BLACK'));
    if (L.logo) b.append(h('span', null, 'LOGO'));
    if (L.overlay) b.append(h('span', null, 'OVERLAY'));
    if (L.audio) b.append(h('span', null, '♪ ' + L.audio.doc.name));
    paintProgress();
    // Notes for this slide (and its section), so the person at the back knows what's coming
    const n = $('notes'), s = liveSlide(), sec = state.liveRef && state.liveRef.entryId ? sectionOf(state.liveRef.entryId) : null;
    const txt = [sec && sec.note ? sec.name + ': ' + sec.note : '', s && s.notes ? s.notes : ''].filter(Boolean).join('\n');
    n.hidden = !txt; n.innerHTML = ''; if (txt) n.append(ic('note', 15), h('span', null, txt));
    // Quick buttons
    const Ly = state.layers || {}, q = $('quick'); q.innerHTML = '';
    q.append(
      h('button.qb' + (Ly.logo ? '.on' : ''), { onclick: () => cmd('logo'), title: 'Logo (L)' }, ic('logo', 17), h('span', null, 'Logo')),
      h('button.qb' + (Ly.black ? '.on' : ''), { onclick: () => cmd('black'), title: 'Black (B)' }, ic('black', 17), h('span', null, 'Black')),
      h('button.qb.red', { onclick: clearMenu, title: 'Clear' }, ic('clear', 17), h('span', null, 'Clear')));
  }
  const upNextSig = () => { const nx = upNext(); return nx ? nx.d.id + ':' + nx.i + ':' + (nx.d.modified || 0) : 'end'; };
  function clearMenu() {
    const L = state.layers || {};
    sheet('Clear', [
      { label: 'Clear everything', danger: true, icon: 'clear', onClick: () => cmd('clear', { layer: 'all' }) },
      { label: 'Clear the slide', icon: 'slides', disabled: !L.slide, onClick: () => cmd('clear', { layer: 'slide' }) },
      { label: 'Clear the video or picture', icon: 'video', disabled: !L.media, onClick: () => cmd('clear', { layer: 'media' }) },
      { label: 'Stop the music', icon: 'music', disabled: !L.audio, onClick: () => cmd('clear', { layer: 'audio' }) }
    ]);
  }
  // What's playing (video or song) and how far through
  function playing() {
    const L = state && state.layers || {};
    if (L.media && L.media.kind === 'video' && status.media) return { layer: 'media', info: status.media, name: L.media.name };
    if (L.audio && status.audio) return { layer: 'audio', info: status.audio, name: L.audio.name };
    if (status.slideVideo) return { layer: 'slide', info: status.slideVideo, name: 'Slide video' };
    return null;
  }
  function paintProgress() {
    const p = playing(), bar = $('pvProg'); if (!bar) return;
    bar.hidden = !p || !p.info.dur;
    if (p && p.info.dur) bar.firstChild.style.width = Math.min(100, p.info.t / p.info.dur * 100) + '%';
    document.querySelectorAll('[data-tp]').forEach(el => {
      const info = status[el.dataset.tp === 'slide' ? 'slideVideo' : el.dataset.tp]; if (!info) return;
      const r = el.querySelector('input[type=range]'); if (r && !r.__drag) { r.max = info.dur || 0; r.value = info.t || 0; r.style.setProperty('--p', (info.dur ? info.t / info.dur * 100 : 0) + '%'); }
      const tm = el.querySelector('.tp-time'); if (tm) tm.textContent = fmt(info.t) + ' / ' + fmt(info.dur);
      const pb = el.querySelector('.tp-play'); if (pb && pb.__paused !== info.paused) { pb.__paused = info.paused; pb.innerHTML = ''; pb.append(ic(info.paused ? 'play' : 'pause', 24)); }
    });
  }

  // ---------- slides ----------
  const thumbCache = new Map();
  let lastSlidesKey = '', jumpTo = null;
  function renderSlides() {
    const body = panes.slides, pl = state.playlist;
    const key = mode + '|' + JSON.stringify(pl && pl.entries) + '|' + Object.values(state.docs).map(d => d.id + ':' + (d.modified || 0) + ':' + JSON.stringify(d.slides || d.file).length).join(',');
    if (key === lastSlidesKey && body.firstChild) { markLive(); return; }
    lastSlidesKey = key; body.innerHTML = '';
    if (!pl) return body.append(empty('playlist', 'No playlist open', 'Pick one at the top, or open a workspace on the computer.'));
    const ref = state.liveRef; let any = false;
    for (const e of pl.entries) {
      if (e.type === 'header') { body.append(h('div.sec', { style: { '--hc': e.color || '#5b6b8c' } }, h('i'), h('span', null, e.name || 'Section'))); continue; }
      if (e.type !== 'doc') continue;
      const d = state.docs[e.docId]; if (!d) continue;
      any = true;
      const list = d.type === 'media' ? [null] : slidesOf(d);
      body.append(h('div.docname', { 'data-doc': e.id }, h('span.dn', null, d.name), h('small', null, d.type === 'media' ? d.kind : list.length + (list.length === 1 ? ' slide' : ' slides'))));
      const grid = h('div.thumbs');
      list.forEach((s, i) => {
        const g = s && s.groupId && (d.groups || []).find(x => x.id === s.groupId);
        const k = e.id + '|' + i + '|' + JSON.stringify(s || d.file);
        let img = thumbCache.get(k);
        if (!img) { img = h('div.img'); thumbCache.set(k, img); lazyDraw(img, () => renderThumb(img, d, i)); }
        const isLive = ref && ref.entryId === e.id && ref.index === i;
        const th = h('button.th' + (isLive ? '.live' : ''), { 'data-e': e.id, 'data-i': i, style: g ? { '--gc': g.color } : null, 'aria-label': d.name + ' slide ' + (i + 1) }, img,
          h('div.meta', null, h('b', null, String(i + 1)), h('span', null, g ? g.name : d.type === 'media' ? d.kind : (s && s.label) || ''), s && s.notes ? ic('note', 12) : null));
        th.addEventListener('click', () => cmd('goto', { entryId: e.id, docId: d.id, index: i }));
        let pressT;
        th.addEventListener('touchstart', () => { pressT = setTimeout(() => { pressT = 'done'; slideMenu(e, d, s, i); }, 550); }, { passive: true });
        th.addEventListener('touchend', ev => { if (pressT === 'done') ev.preventDefault(); clearTimeout(pressT); pressT = null; });
        th.addEventListener('touchmove', () => { clearTimeout(pressT); pressT = null; }, { passive: true });
        th.addEventListener('contextmenu', ev => { ev.preventDefault(); slideMenu(e, d, s, i); });
        grid.append(th);
      });
      body.append(grid);
    }
    if (!any) body.append(empty('library', 'This playlist is empty', 'Add songs and presentations from the Library.'));
    if (thumbCache.size > 800) thumbCache.clear();
    if (jumpTo) { const el = body.querySelector('[data-doc="' + jumpTo + '"]'); jumpTo = null; if (el) setTimeout(() => el.scrollIntoView({ block: 'start', behavior: 'smooth' }), 30); }
    else { const live = body.querySelector('.th.live'); if (live) setTimeout(() => live.scrollIntoView({ block: 'center' }), 60); }
  }
  // Draw thumbnails only when they come into view (long playlists stay quick)
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => { for (const en of es) if (en.isIntersecting && en.target.__draw) { const f = en.target.__draw; en.target.__draw = null; io.unobserve(en.target); f(); } }, { rootMargin: '300px' }) : null;
  function lazyDraw(el, f) { if (!io) return requestAnimationFrame(f); el.__draw = f; io.observe(el); }
  let lastLiveKey = '';
  function markLive() {
    const ref = state.liveRef, k = ref ? ref.entryId + ':' + ref.index : '';
    document.querySelectorAll('.th').forEach(th => th.classList.toggle('live', !!ref && th.dataset.e === ref.entryId && +th.dataset.i === ref.index));
    if (k && k !== lastLiveKey) { const live = panes.slides.querySelector('.th.live'); if (live && !panes.slides.hidden) live.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    lastLiveKey = k;
  }
  function slideMenu(e, d, s, i) {
    const items = [{ label: 'Show this slide', icon: 'play', primary: true, onClick: () => cmd('goto', { entryId: e.id, docId: d.id, index: i }) }];
    const t = s && (s.elements || []).find(x => x.kind === 'text');
    if (t) items.push({ label: 'Edit the words', icon: 'text', onClick: async () => { const v = await askText('Edit slide text', t.text || '', 'Save'); if (v !== null) cmd('editText', { docId: d.id, slideId: s.id, text: v }); } });
    sheet(d.name + (s ? ' · slide ' + (i + 1) : ''), items, s && s.notes ? 'Notes: ' + s.notes : null);
  }
  const empty = (icon, title, sub) => h('div.empty', null, ic(icon, 30), h('b', null, title), sub ? h('span', null, sub) : null);

  // ---------- playlist ----------
  function renderPlaylist() {
    const body = panes.playlist; body.innerHTML = '';
    const pl = state.playlist; if (!pl) return body.append(empty('playlist', 'No playlist open', 'Pick one at the top.'));
    const ref = state.liveRef;
    const list = h('div.list');
    for (const e of pl.entries) {
      if (e.type === 'separator') { list.append(h('hr.sep')); continue; }
      if (e.type === 'header') { list.append(h('div.sec', { style: { '--hc': e.color || '#5b6b8c' } }, h('i'), h('span', null, e.name || 'Section'), e.note ? h('small.secnote', null, e.note) : null)); continue; }
      const d = state.docs[e.docId]; if (!d) continue;
      const isLive = ref && ref.entryId === e.id, n = slidesOf(d).length;
      const sub = d.type === 'media' ? d.kind : n + (n === 1 ? ' slide' : ' slides');
      list.append(h('div.row' + (isLive ? '.live' : ''), null,
        h('button.rowmain', { onclick: () => { jumpTo = e.id; lastSlidesKey = ''; if (mode === 'phone') setTab('phone', 'slides'); else renderSlides(); } },
          h('span.rowic', null, ic(d.type === 'media' ? (d.kind === 'audio' ? 'music' : 'video') : d.isSong ? 'music' : 'slides', 17)),
          h('span.nm', null, d.name, h('small', null, isLive ? 'Live now · slide ' + (ref.index + 1) + ' of ' + (n || 1) : sub))),
        h('button.mini' + (isLive ? '' : '.primary'), { onclick: () => cmd('goto', { entryId: e.id, docId: d.id, index: 0 }) }, isLive ? 'Restart' : 'Show')));
    }
    body.append(list);
  }

  // ---------- library ----------
  let libQ = '', openFolder = null;
  function renderLibrary() {
    const body = panes.library;
    if (body.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;   // typing: leave it be
    body.innerHTML = '';
    const lib = state.library || { folders: [], items: [] };
    const q = h('input.in.search', { placeholder: 'Search songs and presentations', value: libQ, type: 'search', enterkeyhint: 'search' });
    const list = h('div.list');
    const row = it => h('div.row', null,
      h('span.rowic', null, ic(it.isSong ? 'music' : it.type === 'media' ? (it.kind === 'audio' ? 'music' : 'video') : 'slides', 17)),
      h('span.nm', null, it.name, h('small', null, it.isSong ? 'Song' : it.type === 'media' ? it.kind : 'Presentation')),
      h('button.mini.icon', { onclick: () => { cmd('add', { docId: it.id }); toast('Added to the playlist'); }, 'aria-label': 'Add to playlist', title: 'Add to the playlist' }, ic('plus', 17)),
      h('button.mini.primary', { onclick: () => cmd('addLive', { docId: it.id }) }, 'Show'));
    const paint = () => {
      list.innerHTML = '';
      const s = libQ.trim().toLowerCase();
      if (s) { const hits = lib.items.filter(i => i.name.toLowerCase().includes(s)).slice(0, 80); if (!hits.length) list.append(empty('search', 'Nothing found', 'Try fewer letters.')); hits.forEach(i => list.append(row(i))); return; }
      if (!lib.folders.length && !lib.items.length) return list.append(empty('library', 'The Library is empty', 'Add songs and presentations on the computer.'));
      for (const f of lib.folders) {
        const items = lib.items.filter(i => i.folderId === f.id), open = openFolder === f.id;
        list.append(h('button.row.folder' + (open ? '.open' : ''), { onclick: () => { openFolder = open ? null : f.id; paint(); } }, h('span.rowic', null, ic('folder', 17)), h('span.nm', null, f.name), h('span.count', null, String(items.length)), ic('down', 16)));
        if (open) for (const it of items) list.append(h('div.indent', null, row(it)));
      }
      lib.items.filter(i => !i.folderId || !lib.folders.some(f => f.id === i.folderId)).forEach(i => list.append(row(i)));
    };
    q.addEventListener('input', () => { libQ = q.value; paint(); });
    body.append(h('div.searchwrap', null, ic('search', 17), q), list);
    paint();
  }

  // ---------- live tools: games, wheel, video, music, timer ----------
  function renderTools() {
    const body = panes.tools;
    if (body.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
    body.innerHTML = '';
    const g = liveGame(), L = state.layers || {};
    let shown = false;
    if (g) { body.append(gameCard(g)); shown = true; }
    if (state.wheel) {
      shown = true;
      body.append(h('div.card', null, h('h4', null, ic('spin', 16), 'Wheel / name picker'),
        h('button.btn.primary.huge', { onclick: () => cmd('spin') }, ic('spin', 22), 'Spin'),
        h('div.row2', null, h('span.muted', null, state.wheel.left + ' left' + (state.wheel.last ? ' · last: ' + state.wheel.last : '')), h('button.btn.small', { onclick: () => { if (confirm('Put every name back?')) cmd('wheelReset'); } }, 'Reset'))));
    }
    if (L.media && L.media.kind === 'video') { shown = true; body.append(transport('Video', L.media.name, 'media')); }
    else if (status.slideVideo) { shown = true; body.append(transport('Slide video', '', 'slide')); }
    if (L.audio) { shown = true; body.append(transport('Music', L.audio.name, 'audio')); }
    if (state.hasTimer) { shown = true; body.append(h('div.card', null, h('h4', null, ic('timer', 16), 'Timer'), h('button.btn', { onclick: () => cmd('restartTimer') }, ic('restart', 16), 'Restart timer'))); }
    if (!shown) body.append(empty('tools', 'Nothing to control right now', 'Put a game, wheel, video, song or timer on screen and its controls appear here.'));
    const plugs = state.plugins || [];
    if (plugs.length) {
      body.append(h('div.sec.plain', null, h('i'), h('span', null, 'Add a game')));
      const grid = h('div.plugs');
      for (const p of plugs) grid.append(h('button.plug', { onclick: () => sheet(p.name, [{ label: 'Add and show it now', icon: 'play', primary: true, onClick: () => cmd('plugin', { id: p.id, live: true }) }, { label: 'Add to the playlist', icon: 'plus', onClick: () => { cmd('plugin', { id: p.id }); toast('Added'); } }]) }, p.name));
      body.append(grid);
    }
  }
  function gameCard(el) {
    const T = BPGames.TYPES[el.game];
    const card = h('div.card.game', null, h('h4', null, ic('tools', 16), T.name));
    let rows = []; try { rows = T.controls(JSON.parse(JSON.stringify(el))) || []; } catch (e) {}
    for (const row of rows) {
      if (!row.label && row.value === undefined && !(row.buttons || []).length && !row.input) continue;
      const r = h('div.grow' + (row.compact ? '.compact' : ''));
      if (row.label || row.value !== undefined) r.append(h('div.glbl', null, row.color ? h('i', { style: { background: row.color } }) : null, h('span', null, row.label || ''), row.value !== undefined ? h('b', null, String(row.value)) : null));
      const btns = (row.buttons || []).map(b => h('button.gb' + (b.primary ? '.primary' : '') + (b.big ? '.big' : ''), { disabled: !!b.disabled, onclick: () => { if (b.confirm && !confirm(b.confirm)) return; cmd('game', { elId: el.id, op: b.op, args: b.args || {} }); } }, b.label));
      if (btns.length) r.append(h('div.gbtns', null, btns));
      if (row.input) {
        const I = row.input;
        const inp = h('input.in.gin', { placeholder: I.placeholder || '', maxlength: I.len || 40, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', type: I.secret ? 'password' : 'text', disabled: !!I.disabled, enterkeyhint: 'send' });
        if (I.value) inp.value = I.value;
        let typeT;
        if (I.liveOp) inp.addEventListener('input', () => { inp.value = inp.value.replace(/[^a-z]/gi, '').toUpperCase().slice(0, I.len || 40); clearTimeout(typeT); typeT = setTimeout(() => cmd('game', { elId: el.id, op: I.liveOp, args: { text: inp.value } }), 60); });
        const go = () => { const v = inp.value.trim(); if (!v) return; if (I.len && v.replace(/[^a-z]/gi, '').length !== I.len) return toast('Needs ' + I.len + ' letters'); clearTimeout(typeT); cmd('game', { elId: el.id, op: I.op, args: { text: v } }); inp.value = ''; if (!I.liveOp) inp.blur(); };
        inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
        r.append(h('div.ginrow', null, inp, h('button.gb.primary', { disabled: !!I.disabled, onclick: go }, I.button || 'Go')));
      }
      card.append(r);
    }
    return card;
  }
  function transport(label, name, layer) {
    const info = status[layer === 'slide' ? 'slideVideo' : layer] || {};
    const send = (op, extra) => layer === 'slide' ? toast('Use the computer for slide videos') : cmd(layer, Object.assign({ op }, extra || {}));
    const range = h('input.scrub', { type: 'range', min: 0, max: info.dur || 0, step: 0.1, value: info.t || 0, 'aria-label': 'Position' });
    range.addEventListener('pointerdown', () => { range.__drag = true; });
    range.addEventListener('change', () => { range.__drag = false; send('seek', { t: +range.value }); });
    range.addEventListener('input', () => range.style.setProperty('--p', (range.max > 0 ? range.value / range.max * 100 : 0) + '%'));
    const playBtn = h('button.tp-play', { onclick: () => send('toggle'), 'aria-label': 'Play or pause' }, ic(info.paused ? 'play' : 'pause', 24)); playBtn.__paused = !!info.paused;
    return h('div.card.tp', { 'data-tp': layer }, h('h4', null, ic(layer === 'audio' ? 'music' : 'video', 16), label, h('span.tp-time.muted', null, fmt(info.t) + ' / ' + fmt(info.dur))),
      name ? h('div.tp-name', null, name) : null,
      range,
      layer === 'slide' ? null : h('div.tp-btns', null,
        h('button.btn', { onclick: () => send('restart'), 'aria-label': 'From the start' }, ic('restart', 18)),
        h('button.btn', { onclick: () => send('skip', { by: -10 }), 'aria-label': 'Back 10 seconds' }, ic('back10', 18), '10'),
        playBtn,
        h('button.btn', { onclick: () => send('skip', { by: 10 }), 'aria-label': 'Forward 10 seconds' }, '10', ic('fwd10', 18)),
        layer === 'audio' ? h('button.btn', { onclick: () => send('fadeOut', { seconds: 3 }) }, 'Fade') : h('button.btn', { onclick: () => cmd('clear', { layer: 'media' }) }, 'Stop')));
  }

  // ---------- more ----------
  function renderMore() {
    const body = panes.more;
    if (body.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
    body.innerHTML = '';
    const L = state.layers || {};
    const t = h('textarea.in', { rows: 2, placeholder: 'e.g. Please be seated' });
    body.append(h('div.card', null, h('h4', null, ic('text', 16), 'Quick message'), t, h('button.btn.primary', { onclick: () => { if (t.value.trim()) { cmd('text', { text: t.value.trim() }); t.value = ''; t.blur(); } } }, 'Show now')));
    const q = h('input.in', { placeholder: 'e.g. John 3:16-18', enterkeyhint: 'go' });
    q.addEventListener('keydown', e => { if (e.key === 'Enter' && q.value) { cmd('bible', { ref: q.value, live: true }); q.blur(); } });
    body.append(h('div.card', null, h('h4', null, ic('book', 16), 'Bible reading'), q, h('div.row2', null, h('button.btn', { onclick: () => { if (q.value) { cmd('bible', { ref: q.value }); toast('Added to the playlist'); } } }, 'Add'), h('button.btn.primary', { onclick: () => q.value && cmd('bible', { ref: q.value, live: true }) }, 'Add & show'))));
    body.append(h('div.card', null, h('h4', null, ic('layers', 16), 'Clear one thing'),
      h('div.grid3', null, h('button.btn', { disabled: !L.slide, onclick: () => cmd('clear', { layer: 'slide' }) }, 'Slide'), h('button.btn', { disabled: !L.media, onclick: () => cmd('clear', { layer: 'media' }) }, 'Video'), h('button.btn', { disabled: !L.audio, onclick: () => cmd('clear', { layer: 'audio' }) }, 'Music'))));
    body.append(h('div.card', null, h('h4', null, ic('grid', 16), 'Test pattern'), h('div.grid4', null, ...[['bars', 'Bars'], ['grid', 'Grid'], ['white', 'White']].map(([k, l]) => h('button.btn' + (L.test === k ? '.on' : ''), { onclick: () => cmd('test', { kind: k }) }, l)), h('button.btn', { onclick: () => cmd('test', { kind: null }) }, 'Off'))));
    const cs = state.campuses || [];
    if (cs.length > 1) body.append(h('div.card', null, h('h4', null, ic('pc', 16), 'Workspace'), h('p.muted', null, 'Changes the workspace on the computer too.'),
      h('div.chips', null, cs.map(c => h('button.chip' + (state.campus && state.campus.id === c.id ? '.on' : ''), { style: { '--c': c.color || '#4c7dff' }, onclick: () => switchWs(c) }, c.name)))));
    body.append(h('div.card', null, h('h4', null, ic('pc', 16), 'Computer'), h('p.muted', null, 'Controlling ' + (pcName || 'this computer') + '.'), h('button.btn', { onclick: showPCs }, 'Change computer')));
    if (mode !== 'phone') body.append(h('div.card.keys', null, h('h4', null, ic('keyboard', 16), 'Keys'), h('div.keylist', null,
      ...[['→  Space', 'Next'], ['←', 'Back'], ['B', 'Black'], ['L', 'Logo']].map(([k, v]) => h('div', null, h('kbd', null, k), h('span', null, v))))));
  }
  let switchingUntil = 0;
  function switchWs(c) {
    if (state.campus && state.campus.id === c.id) return;
    if (Date.now() < switchingUntil) return toast('Switching…');
    const onAir = state.layers && (state.layers.slide || state.layers.media);
    if (!confirm((onAir ? 'Something is on screen. ' : '') + 'Switch the computer to ' + c.name + '?')) return;
    switchingUntil = Date.now() + 5000; toast('Switching to ' + c.name + '…');
    cmd('campus', { id: c.id });
  }

  // ---------- render ----------
  function renderPanes() {
    if (!state) return;
    const vis = new Set(visiblePanes());
    if (vis.has('slides')) renderSlides();
    if (vis.has('playlist')) renderPlaylist();
    if (vis.has('library')) renderLibrary();
    if (vis.has('tools')) renderTools();
    if (vis.has('more')) renderMore();
  }
  function render() {
    paintTop();
    if (!state || !state.playlists) { panes.slides.innerHTML = ''; panes.slides.append(empty('pc', 'Open a workspace on the computer', 'The remote follows what the computer has open.')); return; }
    paintStage();
    paintTabs();
    renderPanes();
  }

  // ---------- other ClearStage PCs ----------
  const remember = list => store.set('cs-peers', JSON.stringify(list));
  const remembered = () => { try { return JSON.parse(store.get('cs-peers') || '[]'); } catch (e) { return []; } };
  async function showPCs() {
    const ask = b => fetch(b + '/api/peers').then(x => x.json()).catch(() => null);
    const [home, cur] = await Promise.all([ask(''), BASE ? ask(BASE) : null]);
    const all = new Map();
    for (const r of [home, cur]) for (const p of (r && r.peers) || []) all.set(p.url, p);
    if (BASE && home && home.self) all.set(home.self.url, home.self);
    const peers = all.size ? [...all.values()].filter(p => p.url.replace(/\/$/, '') !== BASE) : remembered();
    if (all.size) remember(peers);
    const items = [{ label: (pcName || 'This computer') + ' (now)', icon: 'pc', on: true }];
    for (const p of peers.sort((a, b) => a.name.localeCompare(b.name))) items.push({ label: p.name + (p.pin ? ' · PIN' : ''), icon: 'pc', onClick: () => switchTo(p) });
    if (!peers.length) items.push({ label: 'No other ClearStage computers found', disabled: true });
    const self = (cur && cur.self) || (home && home.self);
    items.push({ label: 'Save one link for all of them', primary: true, onClick: () => {
      const list = [Object.assign({}, self || { name: pcName || 'ClearStage PC', url: (BASE || location.origin) + '/' }, { current: true }), ...peers.map(p => ({ name: p.name, url: p.url }))];
      const enc = btoa(unescape(encodeURIComponent(JSON.stringify(list)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      location.href = 'https://jemisaac.github.io/ClearStage/remote.html#add=' + enc;
    } });
    sheet('Computers', items, 'Tap one to control it. Add the saved link to your home screen to reach every computer from one icon.');
  }
  function switchTo(p) {
    const here = location.origin.replace(/\/$/, ''), url = String(p.url).replace(/\/$/, '');
    target = url === here ? null : { name: p.name, url };
    store.set('cs-target', target ? JSON.stringify(target) : null);
    BASE = target ? url : '';
    pin = store.get(pinKey()) || '';
    pcName = p.name; state = null; lastStageSig = ''; lastSlidesKey = ''; thumbCache.clear();
    if (es) { es.close(); es = null; }
    $('pcname').textContent = 'Connecting to ' + p.name + '…'; setDot('');
    start();
  }

  // ---------- connection ----------
  const setDot = c => { const d = $('dot'); if (d) d.className = 'dot' + (c ? ' ' + c : ''); online = c === 'on'; document.body.classList.toggle('offline', c === 'off'); };
  async function start() {
    const hello = await fetch(BASE + '/api/hello' + (pin ? '?pin=' + encodeURIComponent(pin) : '')).then(r => r.json()).catch(() => null);
    if (hello && hello.name) pcName = hello.name;
    if (!hello) {
      if (target && !start.looked) { start.looked = true; const r = await fetch('/api/peers').then(x => x.json()).catch(() => null); const m = r && r.peers.find(p => p.name === target.name); if (m && m.url.replace(/\/$/, '') !== BASE) { switchTo(m); return; } }
      $('pcname').textContent = 'Can’t reach ' + (target ? target.name : 'ClearStage'); setDot('off'); setTimeout(start, 2000); return;
    }
    start.looked = false;
    if (hello.needsPin && !hello.ok) return askPin();
    $('pin').hidden = true;
    await load();
    connect();
  }
  function askPin() {
    $('pin').hidden = false; $('pinWho').textContent = 'Enter the PIN for ' + (pcName || 'this computer');
    const go = () => { pin = $('pinInput').value.trim(); store.set(pinKey(), pin); start(); };
    $('pinGo').onclick = go; $('pinInput').onkeydown = e => { if (e.key === 'Enter') go(); };
    setTimeout(() => $('pinInput').focus(), 50);
  }
  function connect() {
    if (es) es.close();
    es = new EventSource(BASE + '/api/events' + (pin ? '?pin=' + encodeURIComponent(pin) : ''));
    es.onopen = () => setDot('on');
    es.onerror = () => setDot('off');
    let t; const reload = () => { clearTimeout(t); t = setTimeout(load, 60); };
    ['snapshot', 'live', 'status', 'cmd'].forEach(ev => es.addEventListener(ev, reload));
  }
  async function load() {
    try {
      const r = await api('/api/state');
      if (r.status === 401) return askPin();
      state = await r.json(); status = state.output || {};
      setDot('on'); render();
    } catch (e) { console.error(e); setDot('off'); }
  }
  // While a video or song plays, ask for just its time every second (keeps the bars moving)
  setInterval(async () => {
    if (!state || document.hidden) return;
    const L = state.layers || {};
    if (!(L.audio || L.media || status.slideVideo)) return;
    try { const r = await api('/api/status'); if (r.ok) { status = await r.json(); paintProgress(); } } catch (e) {}
  }, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state) load(); });

  // ---------- keys (computer, iPad keyboard, Bluetooth clickers) ----------
  document.addEventListener('keydown', e => {
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!$('sheet').hidden) { if (e.key === 'Escape') closeSheet(); return; }
    const k = e.key;
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(k)) { e.preventDefault(); cmd('next'); }
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(k)) { e.preventDefault(); cmd('prev'); }
    else if (k === 'b' || k === 'B' || k === '.') cmd('black');
    else if (k === 'l' || k === 'L') cmd('logo');
  });
  $('sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });

  layout();
  start();
})();
