// Start-up and top-bar wiring.
(function () {
  const { $, toast, h } = UI;
  const App = window.App = {};

  App.toggleOutput = async () => {
    if (S.outputOpen) { await bp.call('output:close'); S.outputOpen = false; }
    else { await bp.call('output:open'); S.outputOpen = true; }
    App.paintOutputBtn();
  };
  App.paintOutputBtn = () => { const b = $('#outputBtn'); b.classList.toggle('on', !!S.outputOpen); b.textContent = S.outputOpen ? 'Output on' : 'Output off'; if (window.Live && Live.paintOff) Live.paintOff(); };
  App.paintSync = () => {
    const d = $('#syncDot'); const st = (window.SharedUI && SharedUI.status) || {};
    d.className = 'status-dot ' + (st.state || 'off');
    d.title = st.state === 'error' ? 'Shared workspaces: ' + st.message : 'Shared workspaces up to date' + (st.last ? ' (' + new Date(st.last).toLocaleTimeString() + ')' : '') + (st.message ? ' — ' + st.message : '');
    d.hidden = !st.state || st.state === 'off';
    d.onclick = () => Settings.open('sync');
  };
  // Media copying to or from the shared folder: say so, with how far along it is.
  const mb = n => n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(n / 1e6)) + ' MB';
  App.transferText = t => (t.dir === 'up' ? 'Sending ' : 'Downloading ') + (t.total === 1 ? '1 file' : (t.done + 1 > t.total ? t.total : t.done + 1) + ' of ' + t.total + ' files') + (t.totalBytes ? ' · ' + mb(t.bytes) + ' of ' + mb(t.totalBytes) : '');
  // Sync activity: a thin bar along the top of the window and a small card in the corner with a progress bar.
  // Quick checks that finish within a moment show nothing, so it never flickers; real work always shows.
  let syncShowT = null, syncDoneT = null;
  App.syncVisible = false;
  const pctOf = t => Math.min(100, Math.round(t.totalBytes ? t.bytes / t.totalBytes * 100 : t.done / Math.max(1, t.total) * 100));
  const ensureSyncUi = () => {
    let bar = document.getElementById('syncBar');
    if (!bar) { bar = h('div#syncBar', { hidden: true }, h('span')); document.body.appendChild(bar); }
    let card = document.getElementById('syncCard');
    if (!card) {
      card = h('div#syncCard', { hidden: true, role: 'status', 'aria-live': 'polite', onclick: () => Settings.open('sync') },
        h('div.sc-head', null, h('span.sc-ico'), h('span.sc-title'), h('span.sc-pct')),
        h('div.sc-sub'), h('div.sc-bar', null, h('span')));
      document.body.appendChild(card);
    }
    return { bar, card };
  };
  App.paintSyncBar = () => {
    const st = (window.SharedUI && SharedUI.status) || {}, t = st.transfer, pr = st.progress;
    const { bar, card } = ensureSyncUi();
    const busy = st.state === 'syncing' || !!t;
    const show = () => {
      App.syncVisible = true; clearTimeout(syncDoneT); syncDoneT = null;
      bar.hidden = false; card.hidden = false; card.classList.remove('done', 'fade');
      const s2 = SharedUI.status || {}, t2 = s2.transfer, p2 = s2.progress;
      let pct = null, title, sub, icon = 'sync';
      if (t2) { pct = pctOf(t2); icon = t2.dir === 'up' ? 'upload' : 'download'; title = (t2.dir === 'up' ? 'Sending ' : 'Downloading ') + t2.name; sub = App.transferText(t2).replace(/^(Downloading|Sending) /, ''); }
      else if (p2 && p2.total) { pct = Math.round((p2.done + 0.5) / p2.total * 100); title = 'Syncing shared workspaces'; sub = p2.name + ' · ' + (p2.done + 1) + ' of ' + p2.total; }
      else { title = 'Syncing shared workspaces'; sub = 'Checking for changes…'; }
      card.querySelector('.sc-ico').replaceChildren(UI.icon(icon, 15));
      card.querySelector('.sc-title').textContent = title;
      card.querySelector('.sc-sub').textContent = sub;
      card.querySelector('.sc-pct').textContent = pct == null ? '' : pct + '%';
      bar.classList.toggle('indet', pct == null); card.classList.toggle('indet', pct == null);
      bar.firstChild.style.width = card.querySelector('.sc-bar span').style.width = pct == null ? '' : pct + '%';
    };
    if (busy) {
      if (App.syncVisible || t) show();
      else if (!syncShowT) syncShowT = setTimeout(() => { syncShowT = null; const s2 = SharedUI.status || {}; if (s2.state === 'syncing' || s2.transfer) { show(); if (window.Home && !$('#home').hidden) Home.paintStatus(); } }, 700);
    } else {
      clearTimeout(syncShowT); syncShowT = null;
      if (App.syncVisible) {
        App.syncVisible = false; bar.hidden = true;
        const r = st.lastResult || {}, n = (r.got || 0) + (r.sent || 0);
        card.classList.add('done'); card.classList.remove('indet');
        card.querySelector('.sc-ico').replaceChildren(UI.icon(st.state === 'error' ? 'alert' : 'check', 15));
        card.querySelector('.sc-title').textContent = st.state === 'error' ? 'Sync needs attention' : 'Up to date';
        card.querySelector('.sc-sub').textContent = st.state === 'error' ? (st.message || '') : n ? (r.got ? r.got + ' change' + (r.got === 1 ? '' : 's') + ' received' : '') + (r.got && r.sent ? ' · ' : '') + (r.sent ? r.sent + ' sent' : '') : 'Everything matches';
        card.querySelector('.sc-pct').textContent = '';
        card.querySelector('.sc-bar span').style.width = '100%';
        syncDoneT = setTimeout(() => { card.classList.add('fade'); syncDoneT = setTimeout(() => { card.hidden = true; card.classList.remove('fade', 'done'); }, 400); }, st.state === 'error' ? 6000 : 2200);
        if (window.Home && !$('#home').hidden) Home.paintStatus();
      }
    }
    const pill = $('#syncXfer'); if (pill) pill.hidden = true;   // the corner card replaces the old pill
  };
  App.paintTransfer = () => {
    const t = ((window.SharedUI && SharedUI.status) || {}).transfer;
    const pct = t ? Math.min(100, Math.round(t.totalBytes ? t.bytes / t.totalBytes * 100 : t.done / t.total * 100)) : 0;
    const pill = null;
    if (pill) {
      pill.hidden = !t;
      if (t) { pill.innerHTML = ''; pill.style.setProperty('--p', pct + '%'); pill.append(UI.icon(t.dir === 'up' ? 'upload' : 'download', 13), h('span', null, (t.dir === 'up' ? 'Sending ' : 'Downloading ') + t.name + ' · ' + pct + '%')); pill.title = App.transferText(t) + (t.file ? '\nNow: ' + t.file : ''); pill.onclick = () => Settings.open('sync'); }
    }
    // On the home screen, the workspace card shows it too
    for (const el of document.querySelectorAll('.campus-dl')) if (!t || el.closest('[data-ws]').dataset.ws !== t.id) el.remove();
    if (t) {
      const card = document.querySelector('.campus-btn[data-ws="' + t.id + '"] .campus-screen');
      if (card) {
        let el = card.querySelector('.campus-dl');
        if (!el) { el = h('div.campus-dl', null, h('div.campus-dl-text'), h('div.campus-dl-bar', null, h('span'))); card.appendChild(el); }
        el.querySelector('.campus-dl-text').textContent = App.transferText(t);
        el.querySelector('.campus-dl-bar span').style.width = pct + '%';
      }
    }
  };
  App.paintCampus = () => {
    const c = S.campusObj();
    const b = $('#campusBtn'); b.innerHTML = ''; b.style.setProperty('--c', c.color || '#2a4fd6');
    b.append(h('span.cdot'), c.name || 'Workspace', h('span.caret-ic', null, UI.icon('chev', 13)));
  };

  // "Are you sure?" when closing, in the app's own style. Resolves true to close.
  let closeAsk = null;
  App.confirmClose = showing => {
    if (S.settings.confirmClose === false && !showing) return Promise.resolve(true);   // turned off in setup/Settings (still asks while the output is on)
    if (closeAsk) return closeAsk;
    closeAsk = new Promise(resolve => {
      let done = false;
      const finish = v => { if (done) return; done = true; closeAsk = null; m.close(); resolve(v); };
      const m = UI.modal('Close ClearStage?', body => {
        body.classList.add('close-ask');
        body.appendChild(h('div.close-ask-row', null,
          h('div.close-ask-ic' + (showing ? '.live' : ''), null, UI.icon(showing ? 'monitor' : 'info', 26)),
          h('div', null,
            h('p.close-ask-title', null, 'Are you sure you want to close ClearStage?'),
            h('p.muted', null, showing ? 'The output is on — closing will take everything off the screens.' : 'Everything you\u2019ve done is saved.'))));
        const cancel = h('button.btn', { onclick: () => finish(false) }, 'Cancel');
        body.appendChild(h('div.row-flex.close-ask-btns', null, h('span.grow'), cancel, h('button.btn.danger.solid', { onclick: () => finish(true) }, 'Close ClearStage')));
        setTimeout(() => cancel.focus(), 30);
      }, { onClose: () => { if (!done) { done = true; closeAsk = null; resolve(false); } } });
    });
    return closeAsk;
  };

  // Highlight colour (Settings → Appearance). Text on it turns dark when the colour is light, so it stays readable.
  App.applyAccent = c => {
    const ok = /^#[0-9a-f]{6}$/i.test(c || ''); const col = ok ? c : '#4c7dff';
    const root = document.documentElement.style;
    if (!ok || col.toLowerCase() === '#4c7dff') { root.removeProperty('--accent'); root.removeProperty('--on-accent'); return; }
    const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const L = 0.2126 * lin(parseInt(col.slice(1, 3), 16)) + 0.7152 * lin(parseInt(col.slice(3, 5), 16)) + 0.0722 * lin(parseInt(col.slice(5, 7), 16));
    root.setProperty('--accent', col);
    root.setProperty('--on-accent', (1.05 / (L + 0.05)) >= 3 ? '#fff' : '#10141c');
  };

  // Keyboard shortcut overlay (press ? or F12).
  App.shortcuts = () => {
    const km = Live.keymap();
    const nice = k => k === ' ' ? 'Space' : k;
    UI.modal('Keyboard shortcuts', body => {
      const grid = h('div.sc-grid');
      for (const action in Live.KEY_LABELS) {
        const ks = km[action] || []; if (!ks.length) continue;
        grid.appendChild(h('div.sc-row', null, h('span.sc-label', null, Live.KEY_LABELS[action]), h('span.sc-keys', null, ...ks.map(k => h('kbd', null, nice(k))))));
      }
      body.append(grid,
        h('p.hint', null, 'Also: double-click a playlist item to rename it · drag items to reorder · right-click anything for more options · Ctrl+F to search everything.'),
        h('div.row-flex', null, h('span.grow'), h('button.btn.small', { onclick: () => { UI.closeTopModal(); Settings.open('keys'); } }, 'Change shortcuts…')));
    }, { wide: false });
  };

  // Problems get written to the log file (Settings → Backups & data → Open folder → logs).
  const logLine = msg => { try { bp.call('log:renderer', msg).catch(() => {}); } catch (e) {} };
  window.addEventListener('error', e => logLine('error: ' + (e.error && e.error.stack || e.message) + ' @' + e.filename + ':' + e.lineno));
  window.addEventListener('unhandledrejection', e => logLine('promise: ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason)));
  // Light drag-and-drop trace, so a drag problem on a particular PC can be diagnosed from the log.
  let dragLog = 0;
  const desc = el => el && el.closest ? ((el.closest('[data-id],[data-entry],.lib-item,.row,.thumb,.grid,.tail') || el).className || el.tagName) : '?';
  document.addEventListener('dragstart', e => { if (dragLog++ < 200) logLine('dnd start ' + desc(e.target) + ' types=' + [...(e.dataTransfer && e.dataTransfer.types || [])].join(',')); }, true);
  document.addEventListener('drop', e => { if (dragLog < 200) logLine('dnd drop on ' + desc(e.target) + ' types=' + [...(e.dataTransfer && e.dataTransfer.types || [])].join(',') + ' files=' + ((e.dataTransfer && e.dataTransfer.files || []).length)); }, true);
  // While anything is being dragged, floating messages fade and let the drop through
  document.addEventListener('dragstart', () => document.body.classList.add('is-dragging'), true);
  for (const ev of ['dragend', 'drop']) document.addEventListener(ev, () => setTimeout(() => document.body.classList.remove('is-dragging'), 0), true);
  window.addEventListener('dragenter', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) document.body.classList.add('is-dragging'); }, true);
  window.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('is-dragging'); }, true);
  document.addEventListener('dragend', e => { if (dragLog < 200) logLine('dnd end effect=' + (e.dataTransfer && e.dataTransfer.dropEffect)); }, true);

  async function init() {
    const data = await bp.call('init');
    S.load(data);
    try { S.tidyPlaylistNames(); } catch (e) {}
    S.version = data.version; S.displays = data.displays || []; S.remote = data.remote || {};
    App.applyAccent(S.settings.accent);
    // A separate test copy: say so everywhere, so it's never mistaken for the real one
    if (data.instance) {
      S.instance = data.instance; document.title = data.instance.name;
      const h1 = document.querySelector('.home-brand h1'); if (h1) h1.textContent = data.instance.name;
      document.body.appendChild(UI.h('div.instance-badge', { title: 'A separate copy with its own data, for testing Shared workspaces' }, (data.instance.name.replace(/^ClearStage\s*/, '') || 'Test').toUpperCase() + ' COPY'));
    }
    // Splitter between playlist and library
    Panels.init();

    $('#campusBtn').addEventListener('click', () => Home.leave(true));
    const hb = $('#helpBtn'); if (hb) hb.addEventListener('click', App.shortcuts);

    // One-time switch to instant slide changes (the old default dissolve made clicks feel slow).
    const tr = S.settings.transition;
    // Undo the short-lived NKJV default from 0.9.0 (back to KJV).
    if (S.settings.nkjvDefault) S.saveSettings({ bible: Object.assign({}, S.settings.bible, (S.settings.bible || {}).translation === 'NKJV' ? { translation: 'KJV' } : {}), nkjvDefault: false });
    if (!S.settings.fastSlides && (!tr || (tr.type === 'dissolve' && (tr.duration || 0.5) === 0.5))) S.saveSettings({ transition: { type: 'cut' }, fastSlides: true });
    if (S.settings.uiScale && S.settings.uiScale !== 1) bp.call('ui:zoom', S.settings.uiScale).catch(() => {});
    $('#outputBtn').addEventListener('click', App.toggleOutput);
    const rb = $('#remoteBtn'); if (rb) rb.addEventListener('click', () => Settings.open('remote'));

    bp.on('output:state', st => { S.outputOpen = st.open; App.paintOutputBtn(); if (st.open) Live.startMirror(); else Live.stopMirror(); Live.renderPanel(); });
    bp.on('output:status', st => Live.onStatus(st));
    bp.on('output:preview', on => { S.previewOut = !!on; Live.renderPanel(); });
    bp.call('output:preview').then(on => { S.previewOut = !!on; Live.renderPanel(); }).catch(() => {});
    bp.on('output:gameInput', d => UI.quietly(() => Live.gameOp(d.elId, d.op, d.args)));
    bp.on('shared:status', st => { SharedUI.status = st; App.paintSync(); App.paintTransfer(); App.paintSyncBar(); if (!$('#home').hidden && window.Home) { Home.paintStatus(); Home.paintStates(); } });
    bp.on('shared:apply', patch => SharedUI.apply(patch));
    // Settings changed by ClearStage itself (shared folder, PC name, backups…): keep this window's copy the same
    bp.on('settings:changed', s => { if (s && typeof s === 'object') Object.assign(S.settings, s); });
    // The Library folder in File Explorer changed something
    bp.on('libfolder:patch', patch => {
      SharedUI.apply(patch);
      for (const d of patch.docs || []) if (d.type === 'media' && d.kind === 'video' && !d.thumb) Importer.videoInfo(S.docs[d.id] || d);
      const n = (patch.docs || []).length, r = (patch.removeDocs || []).length, f = (patch.folders || []).length;
      const bits = []; if (n) bits.push(n + ' item' + (n === 1 ? '' : 's') + ' updated'); if (r) bits.push(r + ' moved to the Recycle bin'); if (f && !n && !r) bits.push('folders updated');
      if (bits.length) UI.toast('Library folder: ' + bits.join(', '));
    });
    bp.on('libfolder:pdfs', async list => {
      for (const it of list) {
        const docs = await Importer.importPaths([it.path], { scope: 'library', folderId: it.folderId || null, noSave: true });
        for (const d of docs) { d.scope = 'library'; d.folderId = it.folderId || null; if (it.workspaces) d.workspaces = it.workspaces; else delete d.workspaces; S.saveDoc(d); }
      }
      S.emit('library');
    });
    bp.on('libfolder:warn', n => UI.toast(n + ' files vanished from the Library folder at once, so nothing was deleted — they have been put back. To remove items, delete them in ClearStage or a few at a time.', 'warn'));
    bp.on('update:available', info => SharedUI.onUpdate(info));
    bp.call('shared:status').then(st => { if (st && !st.__error) { SharedUI.status = st; App.paintSync(); } }).catch(() => {});
    bp.on('data:reload', d => {
      const keepPl = S.playlistId;
      S.load(d);
      if (!S.playlists[keepPl]) S.playlistId = (S.campusPlaylists()[0] || {}).id || null; else S.playlistId = keepPl;
      S.emit('reload'); S.emit('playlist'); S.emit('grid'); S.emit('library');
    });
    bp.on('displays', d => { S.displays = d; });
    bp.on('watch:changed', d => Playlist.onWatch(d));
    bp.on('remote:cmd', cmd => RemoteBridge.handle(cmd));

    S.on('campus', () => { App.paintCampus(); });
    S.outputOpen = false; App.paintOutputBtn(); App.paintSync();
    Playlist.updateWatches();

    // Crash recovery: go straight back to the same campus, playlist and slide.
    const rec = data.recovered;
    if (rec && rec.live && rec.campus) {
      await Home.enter(rec.campus, { noAsk: true }); // restoring a show: straight back to the same screen
      if (rec.playlistId && S.playlists[rec.playlistId]) { S.playlistId = rec.playlistId; S.emit('playlist'); S.emit('grid'); }
      const L = rec.live;
      Object.assign(S.layers, { slide: L.slide, media: L.media, audio: L.audio, overlay: L.overlay || null, logo: L.logo, black: L.black, test: null, resume: true });
      const stt = rec.status || {};
      if (L.media && stt.media) L.media.resumeAt = stt.media.t;
      if (L.audio && stt.audio) L.audio.resumeAt = stt.audio.t;
      if (L.slide) S.live = { entryId: null, docId: L.slide.docId, index: Math.max(0, S.slidesOf(S.docs[L.slide.docId] || { slides: [] }).findIndex(s => s.id === L.slide.slideId)) };
      Live.push();
      toast('ClearStage closed unexpectedly — your show has been restored.', 'warn');
      bp.call('session:clean');
    } else if (S.settings.inWorkspace && S.library.campuses.some(c => c.id === S.settings.campus)) {
const cs = (S.settings.campusSettings || {})[S.settings.campus] || {};
      const on = S.settings.resumeOutput ? (S.settings.outputWindowed ? 'window' : (S.settings.outputDisplayId != null ? S.settings.outputDisplayId : (cs.rememberChoice && cs.rememberChoice !== 'none' ? cs.rememberChoice : 'window'))) : 'none';
      Home.enter(S.settings.campus, { resume: on });   // closed in a workspace: same workspace, playlist and output as before
    } else {
      Home.show();
    }
    (data.goneDocs || []).forEach(id => S.goneDocs.add(id)); S.pruneGone();
    if (window.Universal) Universal.init();
    // An invite link was clicked ("Share with…" on another PC)
    bp.on('invite', inv => SharedUI.acceptInvite(inv));
    bp.on('shared:removed', async w => {
      const ws = Object.assign({}, (S.settings.shared || {}).workspaces); delete ws[w.id];
      S.settings.shared = Object.assign({}, S.settings.shared, { workspaces: ws });
      const c = S.library.campuses.find(x => x.id === w.id), name = w.name || (c && c.name) || 'a shared workspace';
      if (w.deleted && c) {
        // The PC that shared it deleted it, so it goes from here too (into the Recycle bin, in case).
        if (S.campus === c.id) Home.show();
        for (const p of Object.values(S.playlists).filter(p => S.wsOf(p) === c.id)) S.deletePlaylist(p.id);
        await S.binPut('workspace', c, c.name);
        S.library.campuses = S.library.campuses.filter(x => x.id !== c.id);
        S.saveLibrary();
        UI.toast('“' + name + '” was deleted by the PC that shared it. It’s in the Recycle bin for 30 days if you need it.', 'warn');
      } else UI.toast(w.stopped ? '“' + name + '” is no longer shared. Your copy stays here as a workspace on this PC only.' : 'This PC was removed from “' + name + '”. Its copy stays here as a workspace on this PC only.', 'warn');
      if (!$('#home').hidden) Home.show();
    });
    if (data.invite) setTimeout(() => SharedUI.acceptInvite(data.invite), 600);
    else setTimeout(() => { if (!UI.modalOpen()) SharedUI.offerTeam().catch(() => {}); }, 5000);   // a team folder on this PC? offer to join
    // First time on this PC: the setup tour (can be closed and finished later)
    if (window.Setup && Setup.needed() && !rec) setTimeout(() => Setup.open(), 350);
  }

  document.addEventListener('DOMContentLoaded', () => init().catch(e => { console.error(e); document.body.innerHTML = '<pre style="color:#fff;padding:20px">ClearStage could not start:\n' + UI.esc(e.stack || e.message) + '</pre>'; }));
})();
