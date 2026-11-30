// ＋ Add menu, add-ons, and pickers for cameras and app windows.
(function () {
  const { h, $, toast, ask, menu } = UI;
  const M = BPModel;
  const I = window.Insert = {};

  I.webDoc = url => {
    const d = M.newPresentation(url.replace(/^https?:\/\//, '').split('/')[0], { subtype: 'web' });
    d.slides.push({ id: M.uid('s'), background: { color: '#ffffff' }, notes: '', elements: [{ id: M.uid('e'), kind: 'web', x: 0, y: 0, w: 1920, h: 1080, url, zoom: 1, refresh: 0, muted: true }] });
    return d;
  };
  function oneElementDoc(name, subtype, el, bg) {
    const d = M.newPresentation(name, { subtype });
    d.slides.push({ id: M.uid('s'), background: { color: bg || '#000000' }, notes: '', elements: [el] });
    return d;
  }

  // Take a still of the chosen window for thumbnails (the output always shows it live).
  I.snapshot = async (sourceId, elId) => { try { return await bp.call('capture:snapshot', sourceId, elId || M.uid('e')); } catch (e) { return null; } };
  I.pickCapture = () => new Promise(async resolve => {
    let done = false;
    const m = UI.modal('Choose an app window or screen', async body => {
      body.appendChild(h('p.muted', null, 'Loading windows…'));
      let list = [];
      try { list = await bp.call('capture:sources'); } catch (e) { body.innerHTML = ''; body.appendChild(h('p', null, e.message)); return; }
      body.innerHTML = '';
      const grid = h('div.pick-grid');
      for (const s of list) grid.appendChild(h('button.pick', { onclick: () => { done = true; m.close(); resolve(s); } }, h('img', { src: s.thumb }), h('span', null, s.name)));
      body.appendChild(grid);
    }, { wide: true, onClose: () => { if (!done) resolve(null); } });
  });

  I.pickCamera = () => new Promise(async resolve => {
    let done = false;
    try { const s = await navigator.mediaDevices.getUserMedia({ video: true }); s.getTracks().forEach(t => t.stop()); } catch (e) {}
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
    if (!devs.length) { toast('No cameras or capture cards found.', 'error'); return resolve(null); }
    const m = UI.modal('Choose a camera or capture input', body => {
      for (const d of devs) body.appendChild(h('button.btn.wide.left', { onclick: () => { done = true; m.close(); resolve({ deviceId: d.deviceId, label: d.label || 'Camera' }); } }, '◉  ' + (d.label || 'Camera')));
    }, { onClose: () => { if (!done) resolve(null); } });
  });

  I.menu = (x, y) => menu(x, y, I.items());
  I.items = () => {
    return ([
      { label: 'Files… (PowerPoint, PDF, photos, video, music)', onClick: async () => { const p = await bp.call('dialog:open'); if (p.length) { const docs = await Importer.importCombined(p, { scope: 'playlist' }); if (docs.length) S.insertDocs(docs); } } },
      { label: 'Song from SongSelect file…', onClick: async () => { const p = await bp.call('dialog:open', { filters: [{ name: 'SongSelect lyrics', extensions: ['txt', 'usr'] }] }); if (p.length) { const docs = await Importer.importPaths(p); if (docs.length) S.insertDocs(docs); } } },
      { label: 'Background (photo or moving)…', icon: 'images', onClick: () => Backgrounds.addToPlaylist() },
      { label: 'Paste lyrics or text…', onClick: async () => {
        const v = await ask('Paste lyrics or text', '', { multiline: true, rows: 14, ok: 'Create slides', message: 'A blank line starts a new slide. SongSelect lyrics are recognised automatically (sections and CCLI details).' });
        if (!v || !v.trim()) return;
        const d = await bp.call('song:parseText', v);
        S.insertDocs([d]); Editor.open(d.id);
      } },
      { label: 'Bible reading…', onClick: () => Search.open('bible: ') },
      { label: 'Blank slides', onClick: () => { const d = M.newPresentation('New slides', { themeId: S.library.defaultThemeId }); d.slides.push(M.newSlide(S.defaultTheme(), '')); S.insertDocs([d]); Editor.open(d.id, { slideIndex: 0 }); } },
      { sep: true },
      { label: 'Section header', onClick: async () => { const v = await ask('Section name', ''); if (!v) return; let pl = S.playlist() || Playlist.create(S.defaultPlaylistName(), []); const e = S.newEntry('header', { name: v }); const i = S.selEntryId ? (() => { const sec = S.sectionOf(S.selEntryId); const j = pl.entries.findIndex(x => x.id === (sec.entries[sec.entries.length - 1] || sec.header || {}).id); return j + 1; })() : pl.entries.length; pl.entries.splice(i || pl.entries.length, 0, e); S.savePlaylist(pl); S.selEntryId = e.id; S.emit('playlist'); S.emit('grid'); } },
      { label: 'Separator (line break)', onClick: () => { let pl = S.playlist() || Playlist.create(S.defaultPlaylistName(), []); const e = S.newEntry('separator'); const i = pl.entries.findIndex(x => x.id === S.selEntryId); pl.entries.splice(i >= 0 ? i + 1 : pl.entries.length, 0, e); S.savePlaylist(pl); S.emit('playlist'); } },
      { sep: true },
      { label: 'Countdown', onClick: async () => { const v = await ask('Countdown length (m:ss) or a time to count to (e.g. 9:00am)', '5:00'); if (!v) return; const tm = v.trim().match(/^(\d{1,2})[:.](\d{2})\s*(am|pm)$/i); let d; if (tm) { let hh = +tm[1]; if (tm[3].toLowerCase() === 'pm' && hh < 12) hh += 12; if (tm[3].toLowerCase() === 'am' && hh === 12) hh = 0; const val = String(hh).padStart(2, '0') + ':' + tm[2]; d = M.newCountdown('Countdown to ' + v, 'totime', val); } else { const m = v.trim().match(/^(\d+)(?::(\d{1,2}))?$/); const sec = m ? (+m[1]) * 60 + (+m[2] || 0) : 300; d = M.newCountdown('Countdown ' + BPRender.fmtTime(sec), 'duration', sec); } S.insertDocs([d]); } },
      { label: 'Website', onClick: async () => { const v = await ask('Website address', 'https://'); if (!v) return; S.insertDocs([I.webDoc(/^https?:/i.test(v) ? v : 'https://' + v)]); } },
      { label: 'App or window (live)', onClick: async () => { const c = await I.pickCapture(); if (!c) return; S.insertDocs([oneElementDoc(c.name, 'capture', { id: M.uid('e'), kind: 'capture', x: 0, y: 0, w: 1920, h: 1080, sourceId: c.id, sourceName: c.name, fit: 'fit', snapshot: await I.snapshot(c.id) })]); } },
      { label: 'Camera / capture card (live)', onClick: async () => { const c = await I.pickCamera(); if (!c) return; S.insertDocs([oneElementDoc(c.label, 'camera', { id: M.uid('e'), kind: 'camera', x: 0, y: 0, w: 1920, h: 1080, deviceId: c.deviceId, sourceName: c.label, fit: 'fill' })]); } },
      { sep: true },
      { label: 'Plugins', icon: 'puzzle', sub: Plugins.menuItems() }
    ]);
  };

  document.addEventListener('DOMContentLoaded', () => {
    $('#addBtn').addEventListener('click', e => { const r = e.target.getBoundingClientRect(); I.menu(r.left, r.top - 8); });
  });
})();
