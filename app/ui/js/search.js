// Ctrl+F: one box for everything — library, playlist, slide text, songs, Bible references and commands.
// Filters:  song:  bible:  img:  video:  audio:  slides:   Commands start with >  (or just type them)
(function () {
  const { h, $, toast } = UI;
  const Search = window.Search = {};
  const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
  const sup = n => String(n).split('').map(c => SUP[c]).join('');

  // ---------- Bible → slides ----------
  Search.bibleDoc = passage => {
    const theme = S.defaultTheme('scriptureThemeId');
    const per = Math.max(1, (S.settings.bible || {}).versesPerSlide || 1);
    const doc = BPModel.newPresentation(passage.reference + ' (' + passage.translation + ')', { subtype: 'bible', scope: 'playlist', themeId: theme.id });
    const multiChapter = new Set(passage.verses.map(v => v.ch)).size > 1;
    for (let i = 0; i < passage.verses.length; i += per) {
      const vs = passage.verses.slice(i, i + per);
      const text = vs.map(v => (multiChapter && (v.v === 1) ? sup(v.ch) + ':' : '') + sup(v.v) + ' ' + v.text).join(' ');
      const s = BPModel.newSlide(theme, text);
      s.elements[0].style.autoFit = true;
      s.elements[0].h = Math.min(s.elements[0].h, 860);
      const ref = BPModel.textElement(theme, passage.reference + '  ·  ' + passage.translation);
      Object.assign(ref, { x: theme.box.x, y: 960, w: theme.box.w, h: 80 });
      Object.assign(ref.style, { size: 34, bold: false, italic: false, align: 'right', valign: 'middle', color: 'rgba(255,255,255,.75)', autoFit: false });
      s.elements.push(ref);
      doc.slides.push(s);
    }
    return doc;
  };

  // ---------- Commands ----------
  function parseDuration(s) {
    const m = String(s).trim().match(/^(\d+)(?::(\d{1,2}))?$/);
    if (!m) return null;
    return m[2] !== undefined ? (+m[1]) * 60 + (+m[2]) : (+m[1]) * 60;
  }
  function commands(q) {
    const raw = q.replace(/^>\s*/, '');
    const low = raw.toLowerCase();
    const list = [
      { label: 'Clear all (back to logo)', keys: 'clear all reset', run: () => Live.act('clearAll') },
      { label: 'Clear slide', keys: 'clear slide text', run: () => Live.act('clearSlide') },
      { label: 'Clear media', keys: 'clear media video', run: () => Live.act('clearMedia') },
      { label: 'Clear audio', keys: 'clear audio music stop', run: () => Live.act('clearAudio') },
      { label: 'Logo on/off', keys: 'logo crest', run: () => Live.act('logo') },
      { label: 'Fade to black', keys: 'black blackout fade', run: () => Live.act('black') },
      { label: 'Test pattern: colour bars', keys: 'test bars pattern', run: () => Live.test('bars') },
      { label: 'Test pattern: grid', keys: 'test grid focus pattern', run: () => Live.test('grid') },
      { label: 'Test pattern: white', keys: 'test white', run: () => Live.test('white') },
      { label: 'Test pattern off', keys: 'test off pattern', run: () => Live.test(null) },
      { label: 'Spin the wheel', keys: 'spin wheel', run: () => Live.spin() },
      { label: 'Show / hide output window', keys: 'output window screen', run: () => App.toggleOutput() },
      { label: 'Import run sheet…', keys: 'run sheet import email order', run: () => RunSheet.open() },
      { label: 'New playlist', keys: 'new playlist', run: () => Playlist.create(S.defaultPlaylistName(), []) },
      { label: 'Settings', keys: 'settings preferences options', run: () => Settings.open() },
      { label: 'Switch workspace', keys: 'workspace campus home switch site room', run: () => Home.leave() },
      { label: 'Open phone remote info', keys: 'remote phone ipad', run: () => Settings.open('remote') }
    ];
    const out = list.filter(c => !low || c.keys.includes(low) || c.label.toLowerCase().includes(low));
    // Commands with arguments
    let m;
    if ((m = raw.match(/^(?:timer|countdown)\s+(\d+(?::\d{1,2})?)$/i))) {
      const sec = parseDuration(m[1]);
      out.unshift({ label: `Countdown ${BPRender.fmtTime(sec)} — put live now`, run: () => { const d = BPModel.newCountdown('Countdown ' + BPRender.fmtTime(sec), 'duration', sec); const [e] = S.insertDocs([d]); Live.goLive(e.id, d.id, 0); } });
    }
    if ((m = raw.match(/^(?:countdown|timer)\s+(?:to\s+)?(\d{1,2}[:.]\d{2})\s*(am|pm)?$/i))) {
      let [hh, mm] = m[1].split(/[:.]/).map(Number); if (m[2] && m[2].toLowerCase() === 'pm' && hh < 12) hh += 12;
      const v = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
      out.unshift({ label: `Countdown to ${v} — put live now`, run: () => { const d = BPModel.newCountdown('Countdown to ' + v, 'totime', v); const [e] = S.insertDocs([d]); Live.goLive(e.id, d.id, 0); } });
    }
    if ((m = raw.match(/^wheel\s+(.+)$/i))) {
      const entries = m[1].split(/\s*[,;]\s*/).filter(Boolean);
      out.unshift({ label: `Wheel with ${entries.length} names — put live now`, run: () => { const d = BPModel.newWheel('Wheel', entries); const [e] = S.insertDocs([d]); Live.goLive(e.id, d.id, 0); } });
    }
    if ((m = raw.match(/^(?:web|site|url)\s+(\S+)$/i)) || (m = raw.match(/^(https?:\/\/\S+)$/i))) {
      const url = /^https?:/i.test(m[1]) ? m[1] : 'https://' + m[1];
      out.unshift({ label: `Website: ${url} — put live now`, run: () => { const d = Insert.webDoc(url); const [e] = S.insertDocs([d]); Live.goLive(e.id, d.id, 0); } });
    }
    if ((m = raw.match(/^(?:header|section)\s+(.+)$/i))) {
      out.unshift({ label: `Add section “${m[1]}”`, run: () => { let pl = S.playlist() || Playlist.create(S.defaultPlaylistName(), []); const e = S.newEntry('header', { name: m[1] }); pl.entries.push(e); S.savePlaylist(pl); S.selEntryId = e.id; S.emit('playlist'); S.emit('grid'); } });
    }
    if ((m = raw.match(/^(?:text|slide)\s+(.+)$/i))) {
      out.unshift({ label: `Quick text slide: “${m[1]}” — put live now`, run: () => { const d = BPModel.newPresentation(m[1].slice(0, 40)); d.slides.push(BPModel.newSlide(S.defaultTheme(), m[1])); const [e] = S.insertDocs([d]); Live.goLive(e.id, d.id, 0); } });
    }
    return out.map(c => ({ type: 'cmd', label: c.label, run: c.run }));
  }

  // ---------- Search index ----------
  function textOf(slide) { return (slide.elements || []).filter(e => e.text).map(e => e.text).join(' '); }
  function searchDocs(q, filter) {
    const t = q.toLowerCase();
    const out = [];
    const inPlaylist = new Set((S.playlist() || { entries: [] }).entries.map(e => e.docId));
    for (const d of Object.values(S.docs)) {
      if (d.scope !== 'library' && !inPlaylist.has(d.id)) continue;
      if (d.scope === 'library' && !inPlaylist.has(d.id) && !S.docVisible(d)) continue; // other workspaces' library
      if (filter === 'song' && !d.isSong) continue;
      if (filter === 'slides' && (d.type !== 'presentation' || d.isSong)) continue;
      if (['image', 'video', 'audio'].includes(filter) && !(d.type === 'media' && d.kind === filter)) continue;
      const nameHit = !t || d.name.toLowerCase().includes(t);
      let slideHit = -1, snippet = '';
      if (!nameHit && t.length > 2 && d.slides) {
        const slides = S.slidesOf(d);
        slideHit = slides.findIndex(s => textOf(s).toLowerCase().includes(t));
        if (slideHit >= 0) { const tx = textOf(slides[slideHit]); const i = tx.toLowerCase().indexOf(t); snippet = '…' + tx.slice(Math.max(0, i - 30), i + 60).replace(/\s+/g, ' ') + '…'; }
      }
      if (nameHit || slideHit >= 0) out.push({ type: 'doc', doc: d, slide: Math.max(0, slideHit), snippet, inPlaylist: inPlaylist.has(d.id), score: (nameHit ? 2 : 1) + (d.name.toLowerCase().startsWith(t) ? 2 : 0) + (inPlaylist.has(d.id) ? 1 : 0) });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, 40);
  }

  // ---------- UI ----------
  let state = null;
  Search.open = (prefill) => {
    if (state) return;
    const back = h('div.search-back');
    const box = h('div.search-box');
    const input = h('input.search-input', { placeholder: 'Search…', spellcheck: false });
    const results = h('div.search-results');
    box.append(h('div.search-top', null, UI.icon('search', 18), input, h('kbd.search-esc', null, 'Esc')), results);
    back.appendChild(box);
    back.addEventListener('mousedown', e => { if (e.target === back) Search.close(); });
    document.body.appendChild(back);
    state = { back, input, results, items: [], sel: 0, bible: null, bibleFor: '' };
    input.value = prefill || '';
    input.focus();
    input.addEventListener('input', update);
    input.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); Search.close(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); state.sel = Math.min(state.items.length - 1, state.sel + 1); paint(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); state.sel = Math.max(0, state.sel - 1); paint(); }
      else if (e.key === 'Enter') { e.preventDefault(); choose(state.items[state.sel], e.shiftKey || e.altKey); }
      else if (e.key === 'c' && e.ctrlKey && state.items[state.sel] && state.items[state.sel].type === 'bible' && input.selectionStart === input.selectionEnd) {
        const p = state.items[state.sel].passage; if (p) { e.preventDefault(); navigator.clipboard.writeText(p.verses.map(v => v.v + ' ' + v.text).join(' ') + ' — ' + p.reference + ' (' + p.translation + ')'); toast('Passage copied'); }
      }
    });
    update();
  };
  Search.close = () => { if (state) { state.back.remove(); state = null; } };

  const fetchBible = UI.debounce(async (ref, tr, key) => {
    if (!state) return;
    try {
      const p = await bp.call('bible:passage', ref, tr);
      if (!state || state.bibleFor !== key) return;
      state.bible = { passage: p };
    } catch (e) { if (state && state.bibleFor === key) state.bible = { error: e.message }; }
    if (state) update(true);
  }, 300);

  function update(keepBible) {
    if (!state) return;
    let q = state.input.value;
    let filter = null;
    const fm = q.match(/^(song|songs|bible|img|image|video|audio|slides):\s*/i);
    if (fm) { filter = { songs: 'song', img: 'image' }[fm[1].toLowerCase()] || fm[1].toLowerCase(); q = q.slice(fm[0].length); }
    const items = [];
    const trs = ['kjv', 'esv', 'niv', 'nkjv', 'bsb', ...Object.keys((S.settings.bible || {}).apiBibleIds || {}), ...Object.keys((S.settings.bible || {}).freeIds || {})].map(x => String(x).toLowerCase()).filter((v, i, a) => /^[a-z0-9]{2,8}$/.test(v) && a.indexOf(v) === i);
    const trMatch = q.match(new RegExp('\\s+\\(?(' + trs.join('|') + ')\\)?$', 'i'));
    const tr = trMatch ? trMatch[1].toUpperCase() : null;
    const refText = trMatch ? q.slice(0, trMatch.index) : q;
    const ref = (!filter || filter === 'bible') && refText.trim() ? BPBibleRef.parse(refText) : null;
    if (ref) {
      const key = BPBibleRef.label(ref) + '|' + (tr || '');
      if (state.bibleFor !== key) { state.bibleFor = key; state.bible = null; fetchBible(BPBibleRef.label(ref).replace('–', '-'), tr, key); }
      items.push({ type: 'bible', ref, passage: state.bible && state.bible.passage, error: state.bible && state.bible.error });
    }
    if (!q.startsWith('>') && filter !== 'bible') items.push(...searchDocs(q.trim(), filter).slice(0, 8));
    if (q.startsWith('>') || (!filter && q.trim())) items.push(...commands(q).slice(0, q.startsWith('>') ? 30 : 2));
    state.items = items;
    if (!keepBible) state.sel = 0;
    paint();
  }

  function paint() {
    const r = state.results; r.innerHTML = '';
    if (!state.input.value.trim()) { r.appendChild(h('div.search-tips', null, h('span', null, 'Songs & slides'), h('span', null, 'Bible: ', h('em', null, 'ps 23')), h('span', null, 'Commands: ', h('em', null, '>')))); return; }
    if (!state.items.length) { r.appendChild(h('div.search-empty', null, 'No matches')); return; }
    state.items.forEach((it, i) => {
      let row;
      if (it.type === 'bible') {
        const p = it.passage;
        row = h('div.res.bible', null,
          h('div.res-main', null, h('span.res-ico', null, UI.icon('book', 14)), h('span.res-title', null, BPBibleRef.label(it.ref)), h('span.res-kind', null, p ? p.translation + ' · ' + p.verses.length + ' verse' + (p.verses.length === 1 ? '' : 's') : it.error ? '' : 'Loading…')),
          it.error ? h('div.res-err', null, it.error) : p ? h('div.res-bible', null, ...p.verses.slice(0, 3).map(v => h('p', null, h('sup', null, v.v), ' ' + v.text))) : null);
      } else if (it.type === 'cmd') {
        row = h('div.res', null, h('div.res-main', null, h('span.res-ico', null, '›'), h('span.res-title', null, it.label)));
      } else {
        const d = it.doc;
        row = h('div.res', null, h('div.res-main', null, h('span.res-ico', null, Playlist.iconFor(d)), h('span.res-title', null, d.name), h('span.res-kind', null, it.inPlaylist ? 'In playlist' : Playlist.kindLabel(d))), it.snippet ? h('div.res-snip', null, it.snippet) : null);
      }
      if (i === state.sel) row.classList.add('sel');
      row.addEventListener('mouseenter', () => { state.sel = i; r.querySelectorAll('.res').forEach((x, j) => x.classList.toggle('sel', j === i)); });
      row.addEventListener('click', e => choose(it, e.shiftKey));
      row.draggable = it.type !== 'cmd';
      row.addEventListener('dragstart', ev => {
        if (it.type === 'doc') ev.dataTransfer.setData('application/x-bp-doc', it.doc.id);
        if (it.type === 'bible' && it.passage) { const d = Search.bibleDoc(it.passage); S.saveDoc(d); ev.dataTransfer.setData('application/x-bp-doc', d.id); }
        setTimeout(Search.close, 50);
      });
      r.appendChild(row);
    });
    const sel = r.querySelector('.res.sel'); if (sel) sel.scrollIntoView({ block: 'nearest' });
  }

  function choose(it, goLive) {
    if (!it) return;
    if (it.type === 'cmd') { Search.close(); it.run(); return; }
    if (it.type === 'bible') {
      if (!it.passage) return toast(it.error || 'Still loading…');
      const d = Search.bibleDoc(it.passage);
      const [e] = S.insertDocs([d]);
      Search.close();
      if (goLive) Live.goLive(e.id, d.id, 0);
      return;
    }
    const d = it.doc;
    Search.close();
    const pl = S.playlist();
    const existing = pl && pl.entries.find(e => e.docId === d.id);
    if (existing && !goLive) { S.selEntryId = existing.id; Grid.scrollToSel = true; S.emit('playlist'); S.emit('grid'); return; }
    if (existing && goLive) { Live.goLive(existing.id, d.id, it.slide || 0); return; }
    const [e] = S.insertDocs([d]);
    if (goLive) Live.goLive(e.id, d.id, it.slide || 0);
  }

  document.addEventListener('DOMContentLoaded', () => { $('#searchOpen').addEventListener('click', () => Search.open()); });
})();
