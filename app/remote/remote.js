// ClearStage phone / iPad remote. Full control of the session over the school network.
(function () {
  const $ = id => document.getElementById(id);
  // One link, every PC: the page stays where it was opened (e.g. clearstage.local) and talks to the PC you pick.
  // BASE is that PC's address ('' = the PC this page came from). Each PC keeps its own PIN.
  const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} } };
  let target = (() => { try { return JSON.parse(store.get('cs-target') || 'null'); } catch (e) { return null; } })();   // { name, url }
  let BASE = target && target.url ? target.url.replace(/\/$/, '') : '';
  const pinKey = () => 'bp-pin' + (BASE ? ':' + BASE : '');
  let pin = new URLSearchParams(location.search).get('pin') || store.get(pinKey()) || store.get('bp-pin') || '';
  let state = null, tab = localStorage.getItem('bp-tab') || 'slides', es = null, openFolder = null, libQ = '';
  if (!['slides', 'playlist', 'library', 'live', 'controls'].includes(tab)) tab = 'slides';
  const mediaUrl = f => /^(https?|data|blob):/.test(f) ? f : BASE + '/media/' + encodeURIComponent(f) + (pin ? '?pin=' + encodeURIComponent(pin) : '');

  // ---------- tiny helpers ----------
  function h(tag, attrs, ...kids) {
    const [t, ...cls] = tag.split('.'); const el = document.createElement(t || 'div'); if (cls.length) el.className = cls.join(' ');
    for (const k in attrs || {}) { const v = attrs[k]; if (v == null || v === false) continue; if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'style') { for (const sk in v) { if (sk.startsWith('--')) el.style.setProperty(sk, v[sk]); else el.style[sk] = v[sk]; } } else if (k === 'html') el.innerHTML = v; else el.setAttribute(k, v === true ? '' : v); }
    for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(c));
    return el;
  }
  const P = {
    slides: '<rect x="3" y="4" width="8" height="6" rx="1.5"/><rect x="13" y="4" width="8" height="6" rx="1.5"/><rect x="3" y="14" width="8" height="6" rx="1.5"/><rect x="13" y="14" width="8" height="6" rx="1.5"/>',
    playlist: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    library: '<path d="M4 4h5v16H4zM10 4h5v16h-5z"/><path d="m16 5 4 1-3 14-4-1z"/>',
    live: '<rect x="2" y="6" width="20" height="12" rx="4"/><path d="M7 10v4M5 12h4M15.5 11h.01M18 13h.01"/>',
    controls: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
    prev: '<path d="m15 18-6-6 6-6"/>', next: '<path d="m9 18 6-6-6-6"/>', down: '<path d="m6 9 6 6 6-6"/>',
    logo: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-9 8"/>',
    black: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>',
    clear: '<path d="M18 6 6 18M6 6l12 12"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', play: '<path d="M7 5v14l11-7z" fill="currentColor"/>', pause: '<path d="M8 5v14M16 5v14"/>',
    restart: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>', folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    check: '<path d="M20 6 9 17l-5-5"/>', spin: '<circle cx="12" cy="12" r="9"/><path d="M12 3v9l6 4"/>'
  };
  const ic = (n, s) => h('span.ic', { html: `<svg viewBox="0 0 24 24" width="${s || 18}" height="${s || 18}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[n] || ''}</svg>` });
  let tt; function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 1800); }
  const api = (p, opts = {}) => fetch(BASE + p, Object.assign({}, opts, { headers: Object.assign({ 'x-pin': pin, 'Content-Type': 'application/json' }, opts.headers || {}) }));
  async function cmd(action, extra) {
    if (navigator.vibrate) navigator.vibrate(10);
    try { const r = await api('/api/cmd', { method: 'POST', body: JSON.stringify(Object.assign({ action }, extra || {})) }); if (r.status === 401) askPin(); }
    catch (e) { toast('Not connected'); }
  }
  function sheet(title, items) {
    const box = $('sheetBox'); box.innerHTML = '';
    box.append(h('div.sheet-t', null, title));
    for (const it of items) box.append(h('button.sheet-i' + (it.on ? '.on' : '') + (it.primary ? '.primary' : ''), { onclick: () => { closeSheet(); it.onClick(); } }, it.label, it.on ? ic('check', 16) : null));
    box.append(h('button.sheet-i.cancel', { onclick: closeSheet }, 'Cancel'));
    $('sheet').hidden = false;
  }
  const closeSheet = () => { $('sheet').hidden = true; };

  // ---------- other ClearStage PCs on this network ----------
  // Tap the name at the top: this PC, plus every other ClearStage PC this one can hear, to switch to.
  let pcName = '';
  const remember = list => { try { localStorage.setItem('cs-peers', JSON.stringify(list)); } catch (e) {} };
  const remembered = () => { try { return JSON.parse(localStorage.getItem('cs-peers') || '[]'); } catch (e) { return []; } };
  async function showPCs() {
    // Ask the PC this page came from and the one we're controlling; together they know every PC
    const ask = b => fetch(b + '/api/peers').then(x => x.json()).catch(() => null);
    const [home, cur] = await Promise.all([ask(''), BASE ? ask(BASE) : null]);
    const all = new Map();
    for (const r of [home, cur]) for (const p of (r && r.peers) || []) all.set(p.url, p);
    if (BASE && home && home.self) all.set(home.self.url, home.self);   // the PC the page came from is a choice too
    const peers = all.size ? [...all.values()].filter(p => p.url.replace(/\/$/, '') !== BASE) : remembered();
    if (all.size) remember(peers);
    const r = home || cur;
    const items = [{ label: (pcName || 'This PC') + ' (controlling now)', on: true, onClick: () => {} }];
    for (const p of peers.sort((a, b) => a.name.localeCompare(b.name))) items.push({ label: p.name + (p.pin ? ' · PIN' : ''), onClick: () => switchTo(p) });
    if (!peers.length) items.push({ label: 'No other ClearStage PCs found on this network', onClick: () => {} });
    // One link for the home screen that works even where .local names don't: a page on the web that keeps
    // this list of PCs on the phone and opens the one you tap
    const self = (cur && cur.self) || (home && home.self);
    items.push({ label: '★ Save my one link (every PC above)', primary: true, onClick: () => {
      const list = [Object.assign({}, self || { name: pcName || 'ClearStage PC', url: (BASE || location.origin) + '/' }, { current: true }), ...peers.map(p => ({ name: p.name, url: p.url }))];
      const enc = btoa(unescape(encodeURIComponent(JSON.stringify(list)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      location.href = 'https://jemisaac.github.io/ClearStage/remote.html#add=' + enc;
    } });
    sheet('ClearStage PCs', items);
    const box = $('sheetBox');
    const tip = h('div.sheet-tip', null, 'Tap a PC to control it from this page. “Save my one link” keeps every PC on a page you can add to your home screen.');
    box.insertBefore(tip, box.lastChild);
  }
  $('wsBtn').addEventListener('click', showPCs);
  // Control another PC without leaving this page (so one home-screen link works for all of them)
  function switchTo(p) {
    const here = location.origin.replace(/\/$/, ''), url = String(p.url).replace(/\/$/, '');
    target = url === here ? null : { name: p.name, url };
    store.set('cs-target', target ? JSON.stringify(target) : null);
    BASE = target ? url : '';
    pin = store.get(pinKey()) || '';
    pcName = p.name; state = null;
    if (es) { es.close(); es = null; }
    $('campus').textContent = 'Connecting to ' + p.name + '…'; $('dot').className = 'dot';
    start();
  }

  // ---------- connection ----------
  async function start() {
    const hello = await fetch(BASE + '/api/hello' + (pin ? '?pin=' + encodeURIComponent(pin) : '')).then(r => r.json()).catch(() => null);
    if (hello && hello.name) pcName = hello.name;
    if (!hello) {
      // The chosen PC is off or moved address: look it up again by name, otherwise say so and keep trying
      if (target && !start.looked) { start.looked = true; const r = await fetch('/api/peers').then(x => x.json()).catch(() => null); const m = r && r.peers.find(p => p.name === target.name); if (m && m.url.replace(/\/$/, '') !== BASE) { switchTo(m); return; } }
      $('campus').textContent = 'Can’t reach ' + (target ? target.name : 'ClearStage') + ' · tap for other PCs'; $('dot').className = 'dot off'; setTimeout(start, 2000); return;
    }
    start.looked = false;
    if (hello.needsPin && !hello.ok) return askPin();
    $('pin').hidden = true;
    await load();
    connect();
  }
  function askPin() {
    $('pin').hidden = false; $('pinInput').focus();
    $('pinGo').onclick = () => { pin = $('pinInput').value.trim(); store.set(pinKey(), pin); start(); };
  }
  function connect() {
    if (es) es.close();
    es = new EventSource(BASE + '/api/events' + (pin ? '?pin=' + encodeURIComponent(pin) : ''));
    es.onopen = () => { $('dot').className = 'dot on'; };
    es.onerror = () => { $('dot').className = 'dot off'; };
    let t;
    const reload = () => { clearTimeout(t); t = setTimeout(load, 70); };
    ['snapshot', 'live', 'status', 'cmd'].forEach(ev => es.addEventListener(ev, reload));
  }
  async function load() {
    try {
      const r = await api('/api/state');
      if (r.status === 401) return askPin();
      state = await r.json();
      render();
    } catch (e) { $('dot').className = 'dot off'; }
  }

  // ---------- helpers on the snapshot ----------
  const slidesOf = d => d && d.slides ? BPModel.orderedSlides(d) : [];
  const liveDoc = () => state && state.liveRef && state.docs[state.liveRef.docId];
  const liveSlide = () => { const d = liveDoc(); return d && d.type !== 'media' ? slidesOf(d)[state.liveRef.index] : null; };
  const liveGame = () => { const s = liveSlide(); return s && (s.elements || []).find(e => e.kind === 'game' && window.BPGames && BPGames.TYPES[e.game]); };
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

  // ---------- rendering ----------
  let lastBodyKey = '';
  function render() {
    if (!state || !state.playlists) { $('campus').textContent = 'Open a workspace on the computer'; return; }
    $('campus').textContent = (pcName ? pcName + ' · ' : '') + ((state.campus && state.campus.name) || 'ClearStage');   // which PC you're driving is always clear
    const sel = $('plSel'); sel.innerHTML = '';
    for (const p of state.playlists) sel.append(h('option', { value: p.id }, p.name));
    if (state.playlist) sel.value = state.playlist.id;
    renderLive();
    renderQuick();
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    const ae = document.activeElement;
    if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') && $('body').contains(ae)) return;
    const body = $('body');
    // Slides: only rebuild when the playlist content changes; otherwise just move the live highlight.
    if (tab === 'slides') {
      const key = 'slides|' + JSON.stringify(state.playlist && state.playlist.entries) + '|' + Object.values(state.docs).map(d => d.id + ':' + JSON.stringify(d.slides || d.file).length).join(',');
      if (key === lastBodyKey && body.firstChild) { markLive(); return; }
      lastBodyKey = key;
    } else lastBodyKey = '';
    const y = window.scrollY;
    body.innerHTML = '';
    ({ slides, playlist, library, live, controls })[tab](body);
    if (tab !== 'slides') window.scrollTo(0, y);
  }
  function renderLive() {
    const L = state.live, pv = $('pv');
    if (L && L.test) pv.innerHTML = '<div class="pv-msg">Test pattern</div>';
    else if (L && L.slide) BPRender.render(pv, { slide: L.slide.slide, footer: L.slide.footer }, { mediaUrl });
    else if (L && L.media) BPRender.render(pv, { doc: L.media.doc }, { mediaUrl });
    else pv.innerHTML = '<div class="pv-msg">Logo</div>';
    const b = $('pvBadges'); b.innerHTML = '';
    if (L && L.black) b.append(h('span', null, 'BLACK'));
    if (L && L.logo) b.append(h('span', null, 'LOGO'));
    if (L && L.audio) b.append(h('span', null, '♪ ' + L.audio.doc.name));
    const nx = upNext(), nb = $('nx');
    if (nx) { renderThumb(nb, nx.d, nx.i); $('nxName').textContent = nx.d.name; } else { nb.innerHTML = '<div class="pv-msg">End</div>'; $('nxName').textContent = ''; }
  }
  function renderQuick() {
    const L = state.layers || {}, q = $('quick'); q.innerHTML = '';
    q.append(
      h('button.qb' + (L.logo ? '.on' : ''), { onclick: () => cmd('logo') }, ic('logo', 16), 'Logo'),
      h('button.qb' + (L.black ? '.on' : ''), { onclick: () => cmd('black') }, ic('black', 16), 'Black'),
      h('button.qb.red', { onclick: () => cmd('clear', { layer: 'all' }) }, ic('clear', 16), 'Clear all'));
  }
  function markLive() {
    const ref = state.liveRef;
    document.querySelectorAll('.th').forEach(th => th.classList.toggle('live', !!ref && th.dataset.e === ref.entryId && +th.dataset.i === ref.index));
  }

  // Slides
  const thumbCache = new Map();
  function slides(body) {
    const pl = state.playlist; if (!pl) return body.append(h('p.empty', null, 'No playlist open.'));
    const ref = state.liveRef; let any = false;
    for (const e of pl.entries) {
      if (e.type === 'header') { body.append(h('div.sec', { style: { '--hc': e.color || '#5b6b8c' } }, h('i'), e.name)); continue; }
      if (e.type !== 'doc') continue;
      const d = state.docs[e.docId]; if (!d) continue;
      any = true;
      body.append(h('div.docname', null, d.name));
      const grid = h('div.thumbs');
      const list = d.type === 'media' ? [null] : slidesOf(d);
      list.forEach((s, i) => {
        const g = s && s.groupId && (d.groups || []).find(x => x.id === s.groupId);
        const key = e.id + '|' + i + '|' + JSON.stringify(s || d.file);
        let img = thumbCache.get(key);
        if (!img) { img = h('div.img'); thumbCache.set(key, img); requestAnimationFrame(() => renderThumb(img, d, i)); }
        const isLive = ref && ref.entryId === e.id && ref.index === i;
        const th = h('div.th' + (isLive ? '.live' : ''), { 'data-e': e.id, 'data-i': i, style: g ? { '--gc': g.color } : null }, img, h('div.meta', null, h('b', null, String(i + 1)), h('span', null, g ? g.name : d.type === 'media' ? d.kind : '')));
        let pressT;
        th.addEventListener('click', () => cmd('goto', { entryId: e.id, docId: d.id, index: i }));
        if (s) {
          th.addEventListener('touchstart', () => { pressT = setTimeout(() => editText(d, s), 650); }, { passive: true });
          th.addEventListener('touchend', () => clearTimeout(pressT));
          th.addEventListener('touchmove', () => clearTimeout(pressT), { passive: true });
          th.addEventListener('contextmenu', ev => { ev.preventDefault(); editText(d, s); });
        }
        grid.append(th);
      });
      body.append(grid);
    }
    if (!any) body.append(h('p.empty', null, 'This playlist is empty. Add items from the Library tab.'));
    if (thumbCache.size > 600) thumbCache.clear();
    const live = body.querySelector('.th.live'); if (live) setTimeout(() => live.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
  }
  function editText(d, s) {
    const t = (s.elements || []).find(e => e.kind === 'text');
    if (!t) return toast('No text on this slide');
    const v = prompt('Edit slide text', t.text || '');
    if (v !== null) cmd('editText', { docId: d.id, slideId: s.id, text: v });
  }

  // Playlist
  function playlist(body) {
    const pl = state.playlist; if (!pl) return;
    const ref = state.liveRef;
    for (const e of pl.entries) {
      if (e.type === 'separator') { body.append(h('hr.sep')); continue; }
      if (e.type === 'header') { body.append(h('div.sec', { style: { '--hc': e.color || '#5b6b8c' } }, h('i'), e.name)); continue; }
      const d = state.docs[e.docId]; if (!d) continue;
      const isLive = ref && ref.entryId === e.id;
      body.append(h('div.row' + (isLive ? '.live' : ''), null,
        h('span.nm', null, d.name, h('small', null, d.type === 'media' ? d.kind : slidesOf(d).length + ' slide' + (slidesOf(d).length === 1 ? '' : 's'))),
        h('button.mini' + (isLive ? '' : '.primary'), { onclick: () => cmd('goto', { entryId: e.id, docId: d.id, index: 0 }) }, isLive ? 'Restart' : 'Show')));
    }
  }

  // Library (with search)
  function library(body) {
    const lib = state.library || { folders: [], items: [] };
    const q = h('input.in.search', { placeholder: 'Search songs and presentations', value: libQ, type: 'search' });
    const list = h('div');
    const row = it => h('div.row', null, h('span.nm', null, it.name, h('small', null, it.isSong ? 'Song' : it.type === 'media' ? it.kind : 'Presentation')),
      h('button.mini', { onclick: () => { cmd('add', { docId: it.id }); toast('Added to playlist'); } }, ic('plus', 15)),
      h('button.mini.primary', { onclick: () => cmd('addLive', { docId: it.id }) }, 'Show'));
    const paint = () => {
      list.innerHTML = '';
      const s = libQ.trim().toLowerCase();
      if (s) { const hits = lib.items.filter(i => i.name.toLowerCase().includes(s)).slice(0, 60); if (!hits.length) list.append(h('p.empty', null, 'No matches')); hits.forEach(i => list.append(row(i))); return; }
      if (!lib.folders.length && !lib.items.length) return list.append(h('p.empty', null, 'The library is empty.'));
      for (const f of lib.folders) {
        const items = lib.items.filter(i => i.folderId === f.id);
        list.append(h('div.row.folder', { onclick: () => { openFolder = openFolder === f.id ? null : f.id; paint(); } }, ic('folder', 16), h('span.nm', null, f.name), h('span.count', null, String(items.length))));
        if (openFolder === f.id) for (const it of items) list.append(h('div.indent', null, row(it)));
      }
      const loose = lib.items.filter(i => !i.folderId || !lib.folders.some(f => f.id === i.folderId));
      loose.forEach(i => list.append(row(i)));
    };
    q.addEventListener('input', () => { libQ = q.value; paint(); });
    body.append(h('div.searchwrap', null, ic('search', 16), q), list);
    paint();
  }

  // Live: whatever game / wheel / media / timer is on screen, plus adding games
  function live(body) {
    const g = liveGame(), out = state.output || {}, L = state.layers || {};
    let shown = false;
    if (g) { body.append(gameCard(g)); shown = true; }
    if (state.wheel) { shown = true; body.append(h('div.card', null, h('h4', null, 'Wheel / name picker'), h('div.grid2', null, h('button.btn.primary.big', { onclick: () => cmd('spin') }, ic('spin', 18), 'Spin'), h('button.btn', { onclick: () => { if (confirm('Put every name back?')) cmd('wheelReset'); } }, 'Reset')), h('p.muted', null, state.wheel.left + ' left' + (state.wheel.last ? ' · last: ' + state.wheel.last : '')))); }
    if (L.media && L.media.kind === 'video') { shown = true; body.append(transport('Video', L.media.name, 'media', out.media)); }
    if (L.audio) { shown = true; body.append(transport('Audio', L.audio.name, 'audio', out.audio, true)); }
    if (state.hasTimer) { shown = true; body.append(h('div.card', null, h('h4', null, 'Timer'), h('button.btn', { onclick: () => cmd('restartTimer') }, ic('restart', 16), 'Restart timer'))); }
    if (!shown) body.append(h('p.empty', null, 'Put a game, wheel, video or timer on screen and its controls appear here.'));
    const plugs = state.plugins || [];
    if (plugs.length) {
      body.append(h('div.sec', null, h('i'), 'Add a game'));
      const grid = h('div.plugs');
      for (const p of plugs) grid.append(h('button.plug', { onclick: () => sheet(p.name, [{ label: 'Add and show it now', primary: true, onClick: () => cmd('plugin', { id: p.id, live: true }) }, { label: 'Add to the playlist', onClick: () => { cmd('plugin', { id: p.id }); toast('Added'); } }]) }, p.name));
      body.append(grid);
    } else body.append(h('p.empty', null, 'Install game plugins on the computer (Plugins → Browse) to add them from here.'));
  }
  function gameCard(el) {
    const T = BPGames.TYPES[el.game];
    const card = h('div.card.game', null, h('h4', null, T.name));
    let rows = [];
    try { rows = T.controls(JSON.parse(JSON.stringify(el))) || []; } catch (e) {}
    for (const row of rows) {
      if (!row.label && row.value === undefined && !(row.buttons || []).length && !row.input) continue;
      const r = h('div.grow' + (row.compact ? '.compact' : '') + (row.grid3 ? '.g3' : ''));
      if (row.label || row.value !== undefined) r.append(h('div.glbl', null, row.color ? h('i', { style: { background: row.color } }) : null, h('span', null, row.label || ''), row.value !== undefined ? h('b', null, String(row.value)) : null));
      const btns = (row.buttons || []).map(b => h('button.gb' + (b.primary ? '.primary' : '') + (b.big ? '.big' : ''), { disabled: !!b.disabled, onclick: () => { if (b.confirm && !confirm(b.confirm)) return; cmd('game', { elId: el.id, op: b.op, args: b.args || {} }); } }, b.label));
      if (btns.length) r.append(h('div.gbtns', null, btns));
      if (row.input) {
        const I = row.input;
        const inp = h('input.in.gin', { placeholder: I.placeholder || '', maxlength: I.len || 40, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', type: I.secret ? 'password' : 'text', disabled: !!I.disabled });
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
  function transport(label, name, layer, info, isAudio) {
    const fmt = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
    const pct = info && info.dur ? Math.min(100, (info.t / info.dur) * 100) : 0;
    return h('div.card', null, h('h4', null, label), h('div.tp', null, h('span.nm', null, name), h('span.muted', null, info ? fmt(info.t) + ' / ' + fmt(info.dur) : '')),
      h('div.prog', null, h('i', { style: { width: pct + '%' } })),
      h('div.grid3', null, h('button.btn', { onclick: () => cmd(layer, { op: 'restart' }) }, ic('restart', 16)), h('button.btn.primary', { onclick: () => cmd(layer, { op: 'toggle' }) }, ic(info && info.paused ? 'play' : 'pause', 18)), isAudio ? h('button.btn', { onclick: () => cmd('audio', { op: 'fadeOut', seconds: 3 }) }, 'Fade') : h('button.btn', { onclick: () => cmd('clear', { layer: 'media' }) }, 'Stop')));
  }

  // More
  function controls(body) {
    const L = state.layers || {};
    body.append(h('div.card', null, h('h4', null, 'Clear a layer'),
      h('div.grid3', null, h('button.btn', { onclick: () => cmd('clear', { layer: 'slide' }) }, 'Slide'), h('button.btn', { onclick: () => cmd('clear', { layer: 'media' }) }, 'Media'), h('button.btn', { onclick: () => cmd('clear', { layer: 'audio' }) }, 'Audio'))));
    const t = h('textarea.in', { rows: 2, placeholder: 'Quick message, e.g. Please be seated' });
    body.append(h('div.card', null, h('h4', null, 'Quick text slide'), t, h('button.btn.primary', { onclick: () => { if (t.value.trim()) { cmd('text', { text: t.value.trim() }); t.value = ''; t.blur(); } } }, 'Show now')));
    const q = h('input.in', { placeholder: 'Bible reference, e.g. Jn 3:16-18' });
    body.append(h('div.card', null, h('h4', null, 'Bible'), q, h('div.grid2', null, h('button.btn', { onclick: () => { if (q.value) { cmd('bible', { ref: q.value }); toast('Added'); } } }, 'Add'), h('button.btn.primary', { onclick: () => q.value && cmd('bible', { ref: q.value, live: true }) }, 'Add & show'))));
    body.append(h('div.card', null, h('h4', null, 'Test patterns'), h('div.grid4', null, ...[['bars', 'Bars'], ['grid', 'Grid'], ['white', 'White']].map(([k, l]) => h('button.btn' + (L.test === k ? '.on' : ''), { onclick: () => cmd('test', { kind: k }) }, l)), h('button.btn', { onclick: () => cmd('test', { kind: null }) }, 'Off'))));
    // Switching workspace changes the whole computer, so it's tucked away at the bottom.
    if ((state.campuses || []).length > 1) {
      const d = h('details.ws-more', null, h('summary', null, 'Switch workspace'),
        h('p.muted', null, 'This changes the workspace on the computer too.'),
        h('div.chips', null, state.campuses.map(c => h('button.chip' + (state.campus && state.campus.id === c.id ? '.on' : ''), { style: { '--c': c.color || '#4c7dff' }, onclick: e => switchWs(c, e.currentTarget) }, c.name))));
      body.append(d);
    }
  }
  let switchingUntil = 0;
  function switchWs(c, btn) {
    if (state.campus && state.campus.id === c.id) return;
    if (Date.now() < switchingUntil) return toast('Switching…');
    const onAir = state.layers && (state.layers.slide || state.layers.media);
    if (!confirm((onAir ? 'Something is on screen. ' : '') + 'Switch the computer to ' + c.name + '?')) return;
    switchingUntil = Date.now() + 5000;
    document.querySelectorAll('.ws-more .chip').forEach(b => b.disabled = true);
    toast('Switching to ' + c.name + '…');
    cmd('campus', { id: c.id });
  }

  // ---------- wiring ----------
  $('prev').append(ic('prev', 22));
  $('next').append(ic('next', 22));
  const LBL = { slides: 'Slides', playlist: 'Playlist', library: 'Library', live: 'Live', controls: 'More' };
  document.querySelectorAll('#tabs button').forEach(b => { b.append(ic(b.dataset.tab, 20), h('span', null, LBL[b.dataset.tab])); b.addEventListener('click', () => { tab = b.dataset.tab; localStorage.setItem('bp-tab', tab); lastBodyKey = ''; render(); window.scrollTo(0, 0); }); });
  $('next').addEventListener('click', () => cmd('next'));
  $('prev').addEventListener('click', () => cmd('prev'));
  $('plSel').addEventListener('change', e => cmd('playlist', { id: e.target.value }));
  $('sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });
  // Bluetooth clickers / keyboards send arrow keys
  document.addEventListener('keydown', e => { if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return; if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); cmd('next'); } if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); cmd('prev'); } });
  setInterval(() => { if (state && state.live && (state.live.audio || state.live.media) && tab === 'live') load(); }, 1000);
  start();
})();
