// App state + persistence. Everything the operator shows comes from S.
(function () {
  const M = window.BPModel;
  const listeners = {};
  const DEFER = ['playlist', 'library', 'grid', 'reload'];
  const S = window.S = {
    library: null, docs: {}, playlists: {}, settings: {}, dataDir: '', mediaBase: '', thumbsBase: '',
    campus: null, playlistId: null, selEntryId: null,
    live: null,                // { entryId, docId, slideIndex }
    layers: { slide: null, media: null, audio: null, logo: false, black: false, test: null },
    status: {},                // playback info from the output
    outputOpen: false, displays: [], remote: {},
    on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
    // While something is being dragged, list re-draws wait until the drop - redrawing the list a drag
    // started from cancels the drag in Chromium (sync, remote and media status can all trigger redraws).
    emit(ev, d) {
      if (S.dragging && DEFER.includes(ev)) { if (!S.pending.includes(ev)) S.pending.push(ev); return; }
      for (const fn of listeners[ev] || []) try { fn(d); } catch (e) { console.error(e); if (window.bp) bp.call('log:renderer', 'emit ' + ev + ': ' + (e.stack || e.message)).catch(() => {}); }
    },
    dragging: false, pending: [],
  };

  // ---- Persistence (debounced per object) ----
  const timers = {};
  const pendingFns = {};
  S.pendingSave = key => !!timers[key];
  S.cancelSave = key => { clearTimeout(timers[key]); delete timers[key]; delete pendingFns[key]; };
  function later(key, fn) { clearTimeout(timers[key]); pendingFns[key] = fn; timers[key] = setTimeout(() => { delete timers[key]; delete pendingFns[key]; fn(); }, key[0] === 'p' || key === 'lib' ? 60 : 200); }
  S.saveDoc = (doc, opt) => { if (!S.docs[doc.id]) S.stampWorkspace(doc); doc.modified = Date.now(); S.docs[doc.id] = doc; History.track('d', doc.id, doc, opt && opt.quiet); later('d' + doc.id, () => bp.call('save:doc', doc).catch(e => UI.toast('Could not save: ' + e.message, 'error'))); };
  S.savePlaylist = (pl, opt) => { pl.modified = Date.now(); S.playlists[pl.id] = pl; History.track('p', pl.id, pl, opt && opt.quiet); later('p' + pl.id, () => bp.call('save:playlist', pl).catch(e => UI.toast('Could not save: ' + e.message, 'error'))); };
  S.saveLibrary = opt => { S.library.modified = Date.now(); History.track('lib', 'lib', S.library, opt && opt.quiet); later('lib', () => bp.call('save:library', S.library)); };
  S.saveSettings = async patch => {
    Object.assign(S.settings, patch);
    const r = await bp.call('save:settings', patch);
    if (r && r.remote) { S.remote = r.remote; S.emit('remote'); }
    if (r && r.moved && r.data) { S.load(r.data); S.emit('reload'); }
    return r;
  };
  // Save anything still waiting (used before the app closes).
  S.flush = async () => { const jobs = []; for (const k in timers) { clearTimeout(timers[k]); delete timers[k]; const fn = pendingFns[k]; delete pendingFns[k]; if (fn) jobs.push(Promise.resolve().then(fn).catch(() => {})); } await Promise.all(jobs); return true; };
  S.goneDocs = new Set();     // items deleted on this PC or by sync: playlist rows pointing at them get tidied away
  S.deleteDoc = (id, noBin) => { History.track('d', id, null); delete S.docs[id]; S.goneDocs.add(id); bp.call('delete:doc', id, !!noBin); };
  // Drop playlist rows whose item was deleted (they'd otherwise show as a crossed-out "Missing item").
  S.pruneGone = () => {
    for (const pl of Object.values(S.playlists)) {
      const keep = pl.entries.filter(e => e.type !== 'doc' || S.docs[e.docId] || !S.goneDocs.has(e.docId));
      if (keep.length !== pl.entries.length) { bp.call('log', 'tidied deleted items from playlist', pl.name, pl.entries.length - keep.length); pl.entries = keep; bp.call('save:playlist', pl); }
    }
  };
  // ---- Each workspace has its own library; items and folders can be shared with others ----
  // workspaces: undefined (older content: everywhere) | '*' (every workspace, incl. new ones) | [ids]
  // For now every Library item and folder shows in every workspace (Settings › Workspaces can turn this off)
  S.inWs = (w, ws = S.campus) => (S.settings && S.settings.libraryEverywhere !== false) || w === undefined || w === null || w === '*' || (Array.isArray(w) && w.includes(ws));
  // Real folders only (not headings / dividers); a folder inside a hidden one is hidden too
  const folderShown = (f, depth) => { if (f.type || !S.inWs(f.workspaces)) return false; const p = f.parentId && depth < 20 && S.library.folders.find(x => x.id === f.parentId); return p ? folderShown(p, depth + 1) : true; };
  S.folderVisible = f => folderShown(f, 0);
  S.realFolders = () => S.library.folders.filter(f => !f.type);
  S.docVisible = d => {
    if (d.workspaces !== undefined && d.workspaces !== null) return S.inWs(d.workspaces);
    const f = d.folderId && S.library.folders.find(x => x.id === d.folderId);
    return f ? S.folderVisible(f) : true;
  };
  // New library things belong to the workspace you're in (items in a folder follow the folder).
  S.stampWorkspace = obj => {
    if (!S.campus || obj.workspaces !== undefined) return;
    if (obj.scope === 'library' && !obj.folderId) obj.workspaces = [S.campus];
  };
  S.binPut = (kind, data, label) => bp.call('bin:put', kind, data, label);
  S.deletePlaylist = id => {
    const pl = S.playlists[id]; if (!pl) return;
    S.cancelSave('p' + id);            // a save still waiting to happen must not write it back
    (S.deletedPl = S.deletedPl || new Set()).add(id);   // and a copy arriving from sync mid-delete mustn't bring it back
    // Items that only live in this playlist go into the recycle bin together with it.
    const own = pl.entries.filter(e => e.type === 'doc').map(e => S.docs[e.docId]).filter(d => d && d.scope !== 'library' && !Object.values(S.playlists).some(p => p.id !== id && p.entries.some(x => x.docId === d.id)));
    bp.call('delete:playlistWithDocs', id, own);
    for (const d of own) S.deleteDoc(d.id, true);
    History.track('p', id, null);
    delete S.playlists[id];
  };

  S.load = data => {
    S.library = data.library; S.docs = data.docs || {}; S.playlists = data.playlists || {};
    S.settings = data.settings || S.settings; S.dataDir = data.dataDir || S.dataDir;
    if (data.mediaBase) S.mediaBase = data.mediaBase;
    if (data.thumbsBase) S.thumbsBase = data.thumbsBase;
    // Defaults added in later versions
    if (!S.library.templates) S.library.templates = [];
    if (!S.library.campuses) S.library.campuses = [];
    // Games made before 0.60 drew their glow themselves; give them a Background layer instead so it can be removed
    for (const d of Object.values(S.docs)) for (const sl of (d && d.type === 'presentation' && d.slides) || []) {
      const els = sl.elements || [], g = els.find(e => e.kind === 'game' && e.backdrop !== false && !e.x && !e.y && e.w === M.W && e.h === M.H);
      if (!g || els.some(e => e.kind === 'backdrop')) continue;
      const bg = sl.background || {}, T = (window.BPGames && BPGames.TYPES[g.game]) || {};
      g.backdrop = false;
      // Same look as before: over a photo or video the layer is just the glow (see-through)
      els.unshift(M.backdropLayer(bg.media ? null : (bg.color || T.bg || '#0b1f3a'), T.accent, true));
      if (!bg.media) sl.background = Object.assign({}, bg, { color: '#000000' });
    }
    // Timers, clocks, pickers and wheels made before this also get their look as a separate, removable Background layer
    for (const d of Object.values(S.docs)) {
      if (!d || d.type !== 'presentation' || !['countdown', 'clock', 'stopwatch', 'picker', 'wheel'].includes(d.subtype)) continue;
      for (const sl of d.slides || []) {
        const els = sl.elements || [];
        if (!els.length || els.some(e => e.kind === 'backdrop')) continue;
        const bg = sl.background || {};
        els.unshift(M.backdropLayer(bg.media ? null : (bg.color || '#000000')));
        if (!bg.media) sl.background = Object.assign({}, bg, { color: '#000000' });
      }
    }
    History.reset();
  };

  // ---- Lookups ----
  S.mediaUrl = f => !f ? '' : /^(https?|file|data|blob):/.test(f) ? f : S.mediaBase + encodeURIComponent(f);
  S.thumbUrl = f => S.thumbsBase + encodeURIComponent(f);
  S.playlist = () => S.playlists[S.playlistId] || null;
  S.campusObj = () => (S.library.campuses || []).find(c => c.id === S.campus) || { id: S.campus, name: S.campus };
  S.theme = id => (S.library.themes || []).find(t => t.id === id) || null;
  S.defaultTheme = which => S.theme(S.library[which || 'defaultThemeId']) || S.library.themes[0];
  S.entry = id => { const pl = S.playlist(); return pl ? pl.entries.find(e => e.id === id) : null; };
  S.slidesOf = doc => M.orderedSlides(doc);
  S.wsOf = p => { const cs = S.library.campuses || []; return cs.some(c => c.id === p.campus) ? p.campus : (cs[0] && cs[0].id); }; // unknown workspace -> first one
  S.campusPlaylists = () => Object.values(S.playlists).filter(p => S.wsOf(p) === S.campus).sort((a, b) => (b.modified || 0) - (a.modified || 0));

  // Flattened cue list for the current playlist: every slide of every item, in order.
  S.cues = () => {
    const pl = S.playlist(); if (!pl) return [];
    const out = [];
    for (const e of pl.entries) {
      if (e.type !== 'doc') continue;
      const d = S.docs[e.docId]; if (!d) continue;
      S.slidesOf(d).forEach((s, i) => out.push({ entryId: e.id, docId: d.id, index: i }));
    }
    return out;
  };
  // Entries in the same section (between headers) as the given entry.
  // Headings and dividers both end the section above them; a divider is never inside a section.
  S.isBound = e => !!e && (e.type === 'header' || e.type === 'separator');
  S.sectionOf = entryId => {
    const pl = S.playlist(); if (!pl) return { header: null, entries: [] };
    const idx = pl.entries.findIndex(e => e.id === entryId);
    let start = 0;
    let from = 0;
    for (let i = Math.min(Math.max(0, idx), pl.entries.length - 1); i >= 0; i--) { const t = pl.entries[i] && pl.entries[i].type; if (t === 'header') { start = i; from = i + 1; break; } if (t === 'separator' && i !== idx) { start = -1; from = i + 1; break; } }
    const header = start >= 0 && pl.entries[start] && pl.entries[start].type === 'header' ? pl.entries[start] : null;
    const entries = [];
    for (let i = from; i < pl.entries.length; i++) { const e = pl.entries[i]; if (e.type === 'header' || e.type === 'separator') break; entries.push(e); }
    return { header, entries, startIndex: header ? start : -1 };
  };
  // Move playlist rows so they sit before index `to` (counted before the move). A section header is
  // treated like a folder: everything under it moves with it, and it lands between sections, never inside one.
  S.moveEntries = (pl, ids, to) => {
    const E = pl.entries, pick = new window.Set(); let header = false;
    for (const id of ids) {
      const i = E.findIndex(x => x.id === id); if (i < 0) continue;
      pick.add(E[i]);
      if (E[i].type === 'header') { header = true; for (let j = i + 1; j < E.length && !S.isBound(E[j]); j++) pick.add(E[j]); }
      if (E[i].type === 'separator') header = true;
    }
    if (!pick.size) return false;
    to = Math.max(0, Math.min(to, E.length));
    if (header) while (to < E.length && !S.isBound(E[to])) to++;   // to the end of the section it was dropped in
    const ms = E.filter(x => pick.has(x));
    let before = 0; for (let k = 0; k < to; k++) if (pick.has(E[k])) before++;
    const rest = E.filter(x => !pick.has(x));
    rest.splice(to - before, 0, ...ms);
    E.splice(0, E.length, ...rest);
    return true;
  };
  S.newEntry = (type, extra) => Object.assign({ id: M.uid('pe'), type }, extra || {});
  S.newPlaylist = (name, entries) => {
    const pl = { id: M.uid('pl'), name, campus: S.campus, entries: entries || [], created: Date.now(), modified: Date.now() };
    S.savePlaylist(pl); return pl;
  };

  // Insert docs into the current playlist. where: { afterEntryId } | { intoHeaderId } | { index }
  S.insertDocs = (docs, where) => {
    let pl = S.playlist();
    if (!pl) { pl = S.newPlaylist(defaultPlaylistName()); S.playlistId = pl.id; }
    // Library items go in as independent copies (so changing one never changes the other), unless linked on purpose.
    if (!(where && where.linked)) docs = docs.map(d => d.scope === 'library' ? S.cloneDoc(d, { scope: 'playlist', folderId: null, fromLibrary: d.id }) : d);
    for (const d of docs) if (!S.docs[d.id] || d.scope !== 'library') S.saveDoc(d);
    const entries = docs.map(d => S.newEntry('doc', { docId: d.id }));
    let at = pl.entries.length;
    where = where || (S.selEntryId ? { afterSection: S.selEntryId } : {});
    if (where.index !== undefined) at = where.index;
    else if (where.afterEntryId) { const i = pl.entries.findIndex(e => e.id === where.afterEntryId); if (i >= 0) at = i + 1; }
    else if (where.intoHeaderId || where.afterSection) {
      const id = where.intoHeaderId || where.afterSection;
      const i = pl.entries.findIndex(e => e.id === id);
      if (i >= 0) {
        let j = pl.entries[i].type === 'header' ? i + 1 : i;
        while (j < pl.entries.length && !S.isBound(pl.entries[j])) j++;
        at = j;
      }
    }
    pl.entries.splice(at, 0, ...entries);
    S.savePlaylist(pl);
    if (entries[0]) S.selEntryId = entries[0].id;
    S.emit('playlist'); S.emit('grid');
    return entries;
  };
  // New playlists are just "New playlist" (then "New playlist 2" …), no date
  function defaultPlaylistName() {
    const taken = new Set(Object.values(S.playlists).filter(p => !S.campus || S.wsOf(p) === S.campus).map(p => p.name));
    let n = 'New playlist', k = 2; while (taken.has(n)) n = 'New playlist ' + k++;
    return n;
  }
  // Tidy names ClearStage made earlier with a date in them ("Thu 3 Dec – Main hall", "Assembly – 3 Dec")
  S.tidyPlaylistNames = () => {
    if (S.settings.plNamesTidied) return;
    const D = '(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)', M = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)';
    const lead = new RegExp('^' + D + ' \\d{1,2} ' + M + ' – (.+)$'), tail = new RegExp('^(.+) – \\d{1,2} ' + M + '$');
    const ws = new Set((S.library.campuses || []).map(c => c.name));
    let n = 0;
    for (const p of Object.values(S.playlists)) {
      let m = p.name.match(lead), v = null;
      if (m) v = ws.has(m[1]) || m[1] === 'Event' ? null : m[1];
      else if ((m = p.name.match(tail))) v = m[1];
      if (!m) continue;
      if (!v) { const taken = new Set(Object.values(S.playlists).filter(x => S.wsOf(x) === S.wsOf(p)).map(x => x.name)); v = 'New playlist'; let k = 2; while (taken.has(v)) v = 'New playlist ' + k++; }
      p.name = v; S.savePlaylist(p, { quiet: true }); n++;
    }
    S.saveSettings({ plNamesTidied: true });
    return n;
  };
  S.defaultPlaylistName = defaultPlaylistName;
  // Collapsed headings (this PC only): their items are tucked away in the playlist list (the main area always shows everything)
  S.collapsed = (() => { try { return new window.Set(JSON.parse(localStorage.getItem('cs.collapsed') || '[]')); } catch (e) { return new window.Set(); } })();
  S.setCollapsed = (ids, on) => { for (const id of [].concat(ids)) on ? S.collapsed.add(id) : S.collapsed.delete(id); try { localStorage.setItem('cs.collapsed', JSON.stringify([...S.collapsed].slice(-500))); } catch (e) {} S.emit('playlist'); };
  S.toggleCollapsed = id => S.setCollapsed(id, !S.collapsed.has(id));

  // ---- Linked wheels: copies of a wheel (or name picker) on different slides that share one set of names and results ----
  const WHEEL_SHARED = ['entries', 'removed', 'pending', 'removeAfterPick', 'colors', 'spinSeconds', 'sound', 'title', 'resultText', 'perName', 'style', 'font', 'textColor', 'lastWinner'];
  S.linkedWheels = link => { const out = []; if (!link) return out; for (const d of Object.values(S.docs)) for (const sl of d.slides || []) for (const e of sl.elements || []) if ((e.kind === 'wheel' || e.kind === 'picker') && e.link === link) out.push({ doc: d, el: e }); return out; };
  S.syncWheel = el => {
    if (!el || !el.link) return 0;
    let n = 0;
    for (const { doc, el: other } of S.linkedWheels(el.link)) {
      if (other === el) continue;
      let changed = false;
      for (const k of WHEEL_SHARED) { const a = JSON.stringify(el[k]), b = JSON.stringify(other[k]); if (a !== b) { if (el[k] === undefined) delete other[k]; else other[k] = JSON.parse(a); changed = true; } }
      if (changed) { S.saveDoc(doc, { quiet: true }); n++; }
    }
    return n;
  };

  // Docs that only live in a playlist get deleted with it (library items never do).
  S.removeEntry = id => {
    try { const e0 = (S.playlist() || { entries: [] }).entries.find(e => e.id === id); bp.call('log', 'remove entry', id, e0 && e0.docId, new Error().stack.split('\n').slice(2, 5).join(' < ')); } catch (x) {}
    const pl = S.playlist(); if (!pl) return;
    const i = pl.entries.findIndex(e => e.id === id); if (i < 0) return;
    const [e] = pl.entries.splice(i, 1);
    if (e.type === 'doc') {
      const d = S.docs[e.docId];
      const stillUsed = Object.values(S.playlists).some(p => p.entries.some(x => x.docId === e.docId));
      if (d && d.scope !== 'library' && !stillUsed) S.deleteDoc(d.id);
    }
    if (S.selEntryId === id) S.selEntryId = (pl.entries[i] || pl.entries[i - 1] || {}).id || null;
    S.savePlaylist(pl);
    S.emit('playlist'); S.emit('grid');
  };
  S.cloneDoc = (doc, overrides) => {
    const c = JSON.parse(JSON.stringify(doc));
    c.id = M.uid('d');
    for (const s of c.slides || []) { s.id = M.uid('s'); for (const e of s.elements || []) e.id = M.uid('e'); }
    return Object.assign(c, overrides || {});
  };
})();

// Track drags across the whole window so redraws can wait (see S.emit).
(function () {
document.addEventListener('dragstart', () => { S.dragging = true; }, true);
const endDrag = () => { if (!S.dragging) return; S.dragging = false; const evs = S.pending.splice(0); setTimeout(() => evs.forEach(ev => S.emit(ev)), 0); };
document.addEventListener('dragend', endDrag, true);
document.addEventListener('drop', () => setTimeout(endDrag, 0), true);
})();

// ---- Undo / redo (Ctrl+Z / Ctrl+Shift+Z) for edits: anything saved or deleted. Not slide changes on screen. ----
// Every save is compared with the last saved copy; changes made close together become one step.
window.History = (function () {
  const H = { undo: [], redo: [], step: null, timer: null, quiet: 0, shadow: { d: {}, p: {}, lib: {} } };
  const MAX = 100;
  const key = (k, id) => k + ':' + id;
  H.reset = () => {
    H.undo = []; H.redo = []; H.step = null;
    H.shadow = { d: {}, p: {}, lib: {} };
    for (const id in S.docs) H.shadow.d[id] = JSON.stringify(S.docs[id]);
    for (const id in S.playlists) H.shadow.p[id] = JSON.stringify(S.playlists[id]);
    H.shadow.lib.lib = JSON.stringify(S.library);
  };
  H.track = (k, id, obj, quiet) => {
    const after = obj ? JSON.stringify(obj) : null;
    const before = H.shadow[k][id] !== undefined ? H.shadow[k][id] : null;
    if (after === null) delete H.shadow[k][id]; else H.shadow[k][id] = after;
    if (quiet || H.quiet || before === after) return;
    if (!H.step) H.step = new Map();
    const kk = key(k, id), prev = H.step.get(kk);
    H.step.set(kk, { k, id, before: prev ? prev.before : before, after });
    H.redo = [];
    clearTimeout(H.timer); H.timer = setTimeout(close, 450);
  };
  function close() {
    if (!H.step) return;
    const ops = [...H.step.values()].filter(o => o.before !== o.after);
    H.step = null;
    if (ops.length) { H.undo.push(ops); if (H.undo.length > MAX) H.undo.shift(); }
  }
  function apply(ops, useBefore) {
    H.quiet++;
    try {
      for (const o of ops.slice().reverse()) {
        const v = useBefore ? o.before : o.after;
        if (o.k === 'd') {
          if (v === null) { delete S.docs[o.id]; bp.call('delete:doc', o.id, true); delete H.shadow.d[o.id]; }
          else { const d = JSON.parse(v); S.docs[o.id] = d; bp.call('save:doc', d); H.shadow.d[o.id] = v; }
        } else if (o.k === 'p') {
          if (v === null) { delete S.playlists[o.id]; bp.call('delete:playlist', o.id); delete H.shadow.p[o.id]; if (S.playlistId === o.id) S.playlistId = (S.campusPlaylists()[0] || {}).id || null; }
          else { const pl = JSON.parse(v); S.playlists[o.id] = pl; bp.call('save:playlist', pl); H.shadow.p[o.id] = v; if (!S.playlistId) S.playlistId = pl.id; }
        } else if (o.k === 'lib' && v !== null) {
          const lib = JSON.parse(v);
          for (const k in S.library) delete S.library[k];
          Object.assign(S.library, lib);
          bp.call('save:library', S.library); H.shadow.lib.lib = v;
        }
      }
    } finally { H.quiet--; }
    if (S.selEntryId && !S.entry(S.selEntryId)) S.selEntryId = null;
    ['playlist', 'grid', 'library', 'campus'].forEach(e => S.emit(e));
    if (window.Live) Live.renderPanel();
  }
  H.doUndo = () => {
    close();
    const ops = H.undo.pop(); if (!ops) { UI.toast('Nothing to undo'); return false; }
    apply(ops, true); H.redo.push(ops);
    UI.toast('Undone' + describe(ops));
    return true;
  };
  H.doRedo = () => {
    close();
    const ops = H.redo.pop(); if (!ops) { UI.toast('Nothing to redo'); return false; }
    apply(ops, false); H.undo.push(ops);
    UI.toast('Redone' + describe(ops));
    return true;
  };
  function describe(ops) {
    const o = ops[0]; const v = o.before || o.after;
    try { const obj = JSON.parse(v); return obj && obj.name ? ' — ' + obj.name + (ops.length > 1 ? ' and ' + (ops.length - 1) + ' more' : '') : ''; } catch (e) { return ''; }
  }
  // Each click or key press starts a new undo step (so separate actions undo separately).
  document.addEventListener('mousedown', close, true);
  document.addEventListener('keydown', e => { if (!(e.ctrlKey && (e.key === 'z' || e.key === 'Z' || e.key === 'y'))) close(); }, true);
  H.close = close;
  return H;
})();

// Remember the open playlist for each workspace, and save waiting changes whenever the window loses focus or closes.
(function () {
  let lastSaved = null;
  S.on('playlist', () => {
    if (!S.campus || !S.playlistId || !S.playlists[S.playlistId]) return;
    const k = S.campus + '|' + S.playlistId; if (k === lastSaved) return; lastSaved = k;
    const m = Object.assign({}, S.settings.lastPlaylist || {}); m[S.campus] = S.playlistId;
    S.saveSettings({ lastPlaylist: m }).catch(() => {});
  });
  const flush = () => { try { S.flush(); } catch (e) {} };
  window.addEventListener('blur', flush);
  window.addEventListener('beforeunload', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
})();
