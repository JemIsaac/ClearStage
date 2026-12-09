// Selecting several things at once, plus copy / cut / paste / duplicate / delete.
//   Playlist items: click, Ctrl+click to add, Shift+click (or Shift+↑/↓) for a range.
//   Slides: Ctrl+click or Shift+click thumbnails (a plain click still goes live), Shift+←/→.
// Copies are independent by default: editing a copy never changes the original.
// "Copy linked" (right-click) is there for when you do want two places to share one item: pasting it links them.
(function () {
  const { h, $, toast, menu, confirmBox } = UI;
  const Sel = window.Select = { panel: null, entries: new Set(), anchor: null, slides: null, clip: null, extra: new Map(), mediaPicked: new Set() };
  // Slides picked in other presentations (Ctrl / Shift + click across items) and photo/video items picked with them

  // Which panel the keyboard talks to: whichever was clicked last.
  document.addEventListener('mousedown', e => {
    const t = e.target;
    if (t.closest('.modal, .ctx')) return;
    Sel.panel = t.closest('#playlist') ? 'playlist' : t.closest('#grid') ? 'grid' : t.closest('#library') ? 'library' : null;
  }, true);

  // ---------- Playlist items ----------
  const pl = () => S.playlist();
  const order = () => (pl() ? pl().entries.map(e => e.id) : []);
  Sel.selectedEntries = () => {
    const ids = Sel.entries.size ? Sel.entries : new Set(S.selEntryId ? [S.selEntryId] : []);
    return (pl() ? pl().entries : []).filter(e => ids.has(e.id));
  };
  Sel.paintEntries = () => {
    document.querySelectorAll('#playlist .row[data-id]').forEach(r => r.classList.toggle('msel', Sel.entries.size > 1 && Sel.entries.has(r.dataset.id)));
    const n = Sel.entries.size;
    const bar = $('#selBar');
    if (bar) { bar.hidden = n < 2; bar.querySelector('.sel-count').textContent = n + ' items selected'; }
  };
  // Called by the playlist on every row click.
  Sel.clickEntry = (id, ev) => {
    const ids = order();
    if (ev && (ev.ctrlKey || ev.metaKey)) {
      if (!Sel.entries.size && S.selEntryId) Sel.entries.add(S.selEntryId);
      Sel.entries.has(id) ? Sel.entries.delete(id) : Sel.entries.add(id);
      Sel.anchor = id;
    } else if (ev && ev.shiftKey) {
      const a = ids.indexOf(Sel.anchor || S.selEntryId || id), b = ids.indexOf(id);
      Sel.entries = new Set(ids.slice(Math.min(a, b), Math.max(a, b) + 1));
    } else { Sel.entries = new Set([id]); Sel.anchor = id; }
    Sel.panel = 'playlist';
    Sel.paintEntries();
  };
  S.on('playlist', () => setTimeout(Sel.paintEntries, 0));
  function extendEntries(dir) {
    const ids = order(); if (!ids.length) return;
    const cur = S.selEntryId || ids[0];
    const j = Math.max(0, Math.min(ids.length - 1, ids.indexOf(cur) + dir));
    if (!Sel.anchor || !ids.includes(Sel.anchor)) Sel.anchor = cur;
    const a = ids.indexOf(Sel.anchor);
    Sel.entries = new Set(ids.slice(Math.min(a, j), Math.max(a, j) + 1));
    Playlist.select(ids[j]);
    Sel.paintEntries();
    const row = document.querySelector('#playlist .row[data-id="' + ids[j] + '"]'); if (row) row.scrollIntoView({ block: 'nearest' });
  }

  async function deleteEntries() {
    const list = Sel.selectedEntries(); if (!list.length) return;
    if (list.length === 1) return Playlist.removeWithConfirm(list[0]);
    if (!(await confirmBox('Remove ' + list.length + ' items?', 'Items that only this playlist uses go to the Recycle bin for 30 days.', 'Remove ' + list.length, true))) return;
    for (const e of list) S.removeEntry(e.id);
    Sel.entries.clear(); Sel.paintEntries();
    toast('Removed ' + list.length + ' items', '', { label: 'Undo', fn: () => History.doUndo() });
  }
  const snapEntries = list => list.map(e => ({ type: e.type, name: e.name, color: e.color, note: e.note, docId: e.docId, doc: e.docId && S.docs[e.docId] ? JSON.parse(JSON.stringify(S.docs[e.docId])) : null }));
  function copyEntries(cut, linked) {
    const list = Sel.selectedEntries(); if (!list.length) return;
    bp.call('clipboard:mark').catch(() => {});
    Sel.clip = { kind: 'entries', items: snapEntries(list), linked: !!linked && !cut };
    if (cut) { for (const e of list) S.removeEntry(e.id); Sel.entries.clear(); }
    toast((cut ? 'Cut ' : 'Copied ') + list.length + ' item' + (list.length === 1 ? '' : 's') + (linked && !cut ? ' (linked: what you paste stays the same item, so edits change both)' : ''));
  }
  function pasteEntries(linked) {
    const c = Sel.clip; if (!c) return toast('Nothing to paste yet', 'warn');
    linked = linked || !!c.linked;
    if (c.kind === 'slides') return pasteSlides();
    let p = pl(); if (!p) { p = S.newPlaylist(S.defaultPlaylistName()); S.playlistId = p.id; }
    const after = Sel.selectedEntries().slice(-1)[0];
    let at = after ? p.entries.findIndex(e => e.id === after.id) + 1 : p.entries.length;
    const added = [];
    for (const it of c.items) {
      let e;
      if (it.type === 'doc') {
        if (linked && it.docId && S.docs[it.docId]) e = S.newEntry('doc', { docId: it.docId });
        else if (it.doc) { const d = S.cloneDoc(it.doc, { scope: 'playlist', folderId: null }); S.saveDoc(d); e = S.newEntry('doc', { docId: d.id }); }
      } else e = S.newEntry(it.type, { name: it.name, color: it.color, note: it.note });
      if (e) { p.entries.splice(at++, 0, e); added.push(e.id); }
    }
    S.savePlaylist(p);
    Sel.entries = new Set(added); if (added[0]) S.selEntryId = added[0];
    S.emit('playlist'); S.emit('grid');
    toast('Pasted ' + added.length + ' item' + (added.length === 1 ? '' : 's') + (linked ? ' (linked)' : ''));
  }
  // Paste into the Library (as library items; slides become a new presentation).
  function pasteToLibrary(folderId) {
    const c = Sel.clip; if (!c) return toast('Nothing to paste yet', 'warn');
    const stamp = d => { if (folderId) { d.folderId = folderId; delete d.workspaces; } else { d.folderId = null; d.workspaces = S.campus ? [S.campus] : undefined; } return d; };
    let n = 0;
    if (c.kind === 'slides') {
      const src = S.docs[c.fromDoc];
      const d = BPModel.newPresentation((src ? src.name : 'Slides') + ' (copy)', { scope: 'library', themeId: src && src.themeId });
      d.groups = JSON.parse(JSON.stringify(c.groups || []));
      d.slides = c.slides.map(x => { const s2 = JSON.parse(JSON.stringify(x)); s2.id = BPModel.uid('s'); (s2.elements || []).forEach(e => e.id = BPModel.uid('e')); return s2; });
      S.saveDoc(stamp(d)); n = 1;
    } else if (c.cut) {
      // Cut from the Library: move the same items, then the clipboard is used up
      for (const it of c.items) { const d = it.docId && S.docs[it.docId]; if (d && d.scope === 'library') { S.saveDoc(stamp(d)); n++; } }
      if (n) Sel.clip = null;
    } else for (const it of c.items) if (it.type === 'doc' && it.doc) { const d = S.cloneDoc(it.doc, { scope: 'library' }); S.saveDoc(stamp(d)); n++; }
    if (!n) return toast('Only presentations, songs and media can go in the Library', 'warn');
    if (folderId && window.Library) Library.open[folderId] = true;
    S.emit('library');
    toast((c.cut && c.kind === 'entries' ? 'Moved ' : 'Pasted ') + n + ' item' + (n === 1 ? '' : 's') + ' into ' + (folderId && S.library.folders.find(f => f.id === folderId) ? '“' + S.library.folders.find(f => f.id === folderId).name + '”' : 'the Library'));
    if (window.Grid && Grid.previewFolderId) S.emit('grid');
  }
  // Ctrl V: files or a folder copied in File Explorer come in first (songs can become one playlist tile),
  // otherwise whatever was copied inside ClearStage
  async function pasteFromAnywhere(linked) {
    let files = [];
    try { files = (await bp.call('clipboard:files')) || []; } catch (e) {}
    // A picture copied in a web browser (right-click › Copy image) or a screenshot
    if (!files.length) { try { const f = await bp.call('clipboard:imageToFile'); if (f) files = [f]; } catch (e) {} }
    if (files.length) {
      if (Sel.panel === 'library') return Library.importDropped ? Library.importDropped(files, null, { area: true }) : null;
      const docs = await Importer.importForPlaylist(files, { scope: 'playlist' });
      if (docs.length) S.insertDocs(docs);
      return;
    }
    if (Sel.panel === 'library') pasteToLibrary(null); else if (!(Sel.clip && Sel.clip.kind === 'slides' && pasteSlides())) pasteEntries(linked);
  }
  Sel.pasteFromAnywhere = pasteFromAnywhere;
  Sel.pasteEntries = linked => pasteEntries(linked);
  Sel.pasteSlides = () => pasteSlides();
  Sel.pasteToLibrary = folderId => pasteToLibrary(folderId);
  // Library items: Copy, or Cut (pasting into a Library folder then moves them; pasting into a playlist adds them)
  Sel.copyDocs = (docs, cut, linked) => {
    bp.call('clipboard:mark').catch(() => {});
    Sel.clip = { kind: 'entries', cut: !!cut, linked: !!linked && !cut, items: docs.map(d => ({ type: 'doc', docId: d.id, doc: JSON.parse(JSON.stringify(d)) })) };
    toast((cut ? 'Cut ' : 'Copied ') + docs.length + ' item' + (docs.length === 1 ? '' : 's') + (linked && !cut ? ' (linked) — paste into a playlist to add the same item' + (docs.length === 1 ? '' : 's') : cut ? ' — right-click a Library folder and choose Paste to move ' + (docs.length === 1 ? 'it' : 'them') : ' — right-click a playlist or the Library to paste'));
  };
  // The picture in what was last copied inside ClearStage: a photo item, or a slide that is one picture
  Sel.clipPicture = () => {
    const c = Sel.clip; if (!c) return null;
    const isImg = f => f && BPModel.MEDIA_EXT.image.includes(String(f).split('.').pop().toLowerCase());
    const fromSlide = sl => { const el = (sl && sl.elements || []).find(e => e.kind === 'image' && e.src); return el ? el.src : (sl && sl.background && isImg(sl.background.image) ? sl.background.image : null); };
    if (c.kind === 'slides') return fromSlide(c.slides[0]);
    for (const it of c.items) {
      const d = (it.docId && S.docs[it.docId]) || it.doc; if (!d) continue;
      if (d.type === 'media' && (d.kind === 'image' || isImg(d.file))) return d.file;
      if (d.slides && d.slides.length === 1) { const f = fromSlide(d.slides[0]); if (f) return f; }
    }
    return null;
  };
  // A picture to use as a logo: copied in ClearStage, or a picture / picture file copied in Windows
  Sel.pastePicture = async () => {
    try { const f = await bp.call('clipboard:imageToMedia'); if (f) return f; } catch (e) {}
    try {
      const files = (await bp.call('clipboard:files')) || [];
      const pic = files.find(f => BPModel.MEDIA_EXT.image.includes(String(f).split('.').pop().toLowerCase()));
      if (pic) return await bp.call('media:copyIn', pic);
    } catch (e) {}
    return Sel.clipPicture();
  };
  Sel.copyEntries = (cut, linked) => copyEntries(cut, linked);
  Sel.copySlides = cut => copySlides(cut);
  Sel.duplicateEntries = () => duplicateEntries();
  // Cut / Copy / Paste / Duplicate for one item in the main area (or the whole selection if it's part of it)
  Sel.itemClipItems = entryId => {
    const pick = () => { if (!Sel.entries.has(entryId)) { Sel.entries = new Set([entryId]); Sel.anchor = entryId; Sel.paintEntries(); } };
    const n = Sel.entries.has(entryId) ? Sel.selectedEntries().length : 1, what = n > 1 ? n + ' items' : 'item';
    const c = Sel.clip;
    return [
      { label: 'Cut ' + what, hint: 'Ctrl X', onClick: () => { pick(); copyEntries(true); } },
      { label: 'Copy ' + what, hint: 'Ctrl C', onClick: () => { pick(); copyEntries(false); } },
      { label: 'Copy ' + what + ' linked', icon: 'link', onClick: () => { pick(); copyEntries(false, true); } },
      { label: 'Paste after this' + (c ? ' (' + Sel.clipLabel() + (c.linked ? ', linked' : '') + ')' : ''), hint: 'Ctrl V', disabled: !c || c.kind !== 'entries', onClick: () => { Sel.entries = new Set([entryId]); Sel.anchor = entryId; pasteEntries(false); } },
      { label: 'Duplicate ' + what, hint: 'Ctrl D', onClick: () => { pick(); duplicateEntries(); } }
    ];
  };
  Sel.selectAllEntries = () => { Sel.entries = new Set(order()); Sel.panel = 'playlist'; Sel.paintEntries(); };
  Sel.clipLabel = () => { const c = Sel.clip; if (!c) return ''; const n = c.kind === 'slides' ? c.slides.length : c.items.length; return n + ' ' + (c.kind === 'slides' ? 'slide' : 'item') + (n === 1 ? '' : 's'); };
  function duplicateEntries() { const save = Sel.clip; copyEntries(false); pasteEntries(false); Sel.clip = save; }
  // Put the slides of several items into one new presentation (photos and videos become slides).
  function combineEntries() {
    const list = Sel.selectedEntries().filter(e => e.type === 'doc' && S.docs[e.docId]);
    const usable = list.filter(e => { const d = S.docs[e.docId]; return d.type === 'presentation' || (d.type === 'media' && d.kind !== 'audio'); });
    if (usable.length < 2) return toast('Select two or more slides, photos or videos to combine.', 'warn');
    const first = S.docs[usable[0].docId];
    const pres = BPModel.newPresentation(first.name + ' + ' + (usable.length - 1) + ' more', { scope: 'playlist' });
    for (const e of usable) {
      const d = S.docs[e.docId];
      if (d.type === 'media') pres.slides.push(Importer.slideFromMedia(d));
      else for (const s of S.slidesOf(d)) { const c = JSON.parse(JSON.stringify(s)); c.id = BPModel.uid('s'); (c.elements || []).forEach(x => x.id = BPModel.uid('e')); if (c.groupId) { const g = (d.groups || []).find(g => g.id === c.groupId); if (g && !pres.groups.some(x => x.id === g.id)) pres.groups.push(Object.assign({}, g)); } pres.slides.push(c); }
    }
    const p = pl(); const at = p.entries.findIndex(e => e.id === usable[0].id);
    S.saveDoc(pres);
    const ne = S.newEntry('doc', { docId: pres.id });
    p.entries.splice(at, 0, ne);
    S.savePlaylist(p);
    for (const e of usable) S.removeEntry(e.id);
    Sel.entries = new Set([ne.id]); S.selEntryId = ne.id;
    S.emit('playlist'); S.emit('grid');
    toast('Combined into “' + pres.name + '” (' + pres.slides.length + ' slides)');
  }
  // Copy or move the selected items into another playlist (or a brand-new one)
  async function sendEntries(move, targetId) {
    const list = Sel.selectedEntries(); if (!list.length) return;
    const src = pl();
    let target = targetId && S.playlists[targetId];
    if (!target) {
      const first = list.find(e => e.type === 'doc' && S.docs[e.docId]);
      const name = await UI.ask(move ? 'Move to a new playlist' : 'Copy to a new playlist', first ? S.docs[first.docId].name : S.defaultPlaylistName());
      if (!name) return;
      target = S.newPlaylist(name.trim() || S.defaultPlaylistName());
    }
    for (const e of list) {
      let n;
      if (e.type === 'doc') {
        const d = S.docs[e.docId]; if (!d) continue;
        if (move || d.scope === 'library') n = S.newEntry('doc', { docId: d.id });        // moving keeps the same item; library items are shared anyway
        else { const c = S.cloneDoc(d, { scope: 'playlist', folderId: null }); S.saveDoc(c); n = S.newEntry('doc', { docId: c.id }); }
      } else n = S.newEntry(e.type, { name: e.name, color: e.color, note: e.note });
      target.entries.push(n);
    }
    S.savePlaylist(target);
    if (move && src) { for (const e of list) S.removeEntry(e.id); Sel.entries.clear(); Sel.paintEntries(); }
    S.emit('playlist'); S.emit('grid');
    toast((move ? 'Moved ' : 'Copied ') + list.length + ' item' + (list.length === 1 ? '' : 's') + ' to “' + target.name + '”', '', { label: 'Open it', fn: () => { S.playlistId = target.id; S.selEntryId = null; S.emit('playlist'); S.emit('grid'); } });
  }
  const otherPlaylists = () => Object.values(S.playlists).filter(p => p.id !== S.playlistId && (!p.campus || !S.campus || p.campus === S.campus)).sort((a, b) => (b.modified || 0) - (a.modified || 0)).slice(0, 15);
  const sendMenu = move => [{ label: 'New playlist…', icon: 'plus', onClick: () => sendEntries(move, null) }, ...(otherPlaylists().length ? [{ sep: true }] : []), ...otherPlaylists().map(p => ({ label: p.name, onClick: () => sendEntries(move, p.id) }))];
  Sel.sendEntries = sendEntries;
  Sel.entryMenuItems = () => {
    const n = Sel.selectedEntries().length;
    return [
      { label: 'Move to', sub: sendMenu(true) },
      { label: 'Copy to', sub: sendMenu(false) },
      { sep: true },
      { label: 'Copy', hint: 'Ctrl C', onClick: () => copyEntries(false) },
      { label: 'Copy linked', icon: 'link', title: 'Pasting it adds the same item again: edits change both', onClick: () => copyEntries(false, true) },
      { label: 'Cut', hint: 'Ctrl X', onClick: () => copyEntries(true) },
      { label: 'Paste' + (Sel.clip && Sel.clip.linked ? ' (linked)' : ''), hint: 'Ctrl V', disabled: !Sel.clip, onClick: () => pasteEntries(false) },
      { label: 'Duplicate', hint: 'Ctrl D', onClick: duplicateEntries },
      { label: 'Combine', disabled: n < 2, onClick: combineEntries },
      { sep: true },
      { label: n > 1 ? 'Remove ' + n + ' items' : 'Remove from playlist', danger: true, hint: 'Del', onClick: deleteEntries },
    ];
  };
  Sel.multiEntryMenu = (x, y) => menu(x, y, [{ label: Sel.selectedEntries().length + ' items selected', disabled: true }, ...Sel.entryMenuItems()]);

  // ---------- Slides in the main area ----------
  Sel.slideSelected = (docId, i) => !!(Sel.slides && Sel.slides.docId === docId && Sel.slides.idx.has(i)) || !!(Sel.extra.get(docId) && Sel.extra.get(docId).has(i));
  Sel.cross = () => !!(Sel.slides && (Sel.extra.size || Sel.mediaPicked.size));
  Sel.paintSlides = () => {
    if (!Sel.slides) { Sel.extra.clear(); Sel.mediaPicked.clear(); }
    for (const [k, v] of [...Sel.extra]) if (!v.size || !S.docs[k]) Sel.extra.delete(k);
    const entryIds = Sel.entries.size > 1 ? Sel.entries : null;
    document.querySelectorAll('#grid .thumb[data-doc]').forEach(t => {
      const block = t.closest('.doc-block');
      const bySlide = (Sel.slideSelected(t.dataset.doc, +t.dataset.index) && (Sel.slides.idx.size > 0 || Sel.extra.size > 0)) || !!(block && Sel.mediaPicked.has(block.dataset.entry));
      const byEntry = !!(entryIds && block && entryIds.has(block.dataset.entry));
      t.classList.toggle('msel', bySlide || byEntry);
    });
  };
  // How many slide thumbnails fit across one row of a presentation (for Shift+↑/↓).
  function columns(docId) {
    const block = document.querySelector('#grid .thumb[data-doc="' + docId + '"]');
    const box = block && block.parentElement; if (!box) return 1;
    const cards = [...box.querySelectorAll('.thumb[data-index]')]; if (!cards.length) return 1;
    const top = cards[0].offsetTop; let n = 0; for (const c of cards) { if (c.offsetTop !== top) break; n++; }
    return Math.max(1, n);
  }
  S.on('grid', () => setTimeout(Sel.paintSlides, 0));
  // Returns true when the click was a selection click (so the thumbnail shouldn't go live).
  Sel.clickSlide = (doc, i, ev, entryId) => {
    if ((ev.ctrlKey || ev.metaKey || ev.shiftKey) && crossClick(doc, i, ev, entryId)) return true;
    if (!(ev.ctrlKey || ev.metaKey || ev.shiftKey)) { Sel.extra.clear(); Sel.mediaPicked.clear(); }
    if (doc.type === 'media') {
      // Photos / videos are items of their own: Ctrl/Shift+click selects the items.
      if (!entryId || !(ev.ctrlKey || ev.metaKey || ev.shiftKey)) { if (entryId) { Sel.anchor = entryId; Sel.entries = new Set([entryId]); Sel.slides = null; Sel.panel = 'grid'; Sel.paintEntries(); Sel.paintSlides(); } return false; }
      Sel.slides = null; Sel.clickEntry(entryId, ev); Sel.panel = 'grid'; Sel.paintSlides(); return true;
    }
    Sel.panel = 'grid';
    if (ev.ctrlKey || ev.metaKey) {
      if (!Sel.slides || Sel.slides.docId !== doc.id) Sel.slides = { docId: doc.id, idx: new Set(), anchor: i };
      Sel.slides.idx.has(i) ? Sel.slides.idx.delete(i) : Sel.slides.idx.add(i);
      Sel.slides.anchor = i; Sel.paintSlides(); return true;
    }
    if (ev.shiftKey) {
      const a = Sel.slides && Sel.slides.docId === doc.id ? Sel.slides.anchor : (S.live && S.live.docId === doc.id ? S.live.index : i);
      Sel.slides = { docId: doc.id, idx: new Set(range(Math.min(a, i), Math.max(a, i))), anchor: a };
      Sel.paintSlides(); return true;
    }
    Sel.slides = { docId: doc.id, idx: new Set(), anchor: i, focus: i };
    Sel.paintSlides();
    return false;
  };
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);
  // Ctrl / Shift + click that reaches into another presentation (or a photo/video item) once slides are picked
  function crossClick(doc, i, ev, entryId) {
    const s = Sel.slides; if (!s || (!ev.shiftKey && !s.idx.size && !Sel.extra.size)) return false;
    const other = s.docId !== doc.id || doc.type === 'media';
    if (!other && !Sel.cross()) return false;                       // plain picking inside one presentation
    Sel.panel = 'grid';
    if (ev.shiftKey) {
      // Everything between the last picked slide and this one, in the order they appear here
      const thumbs = [...document.querySelectorAll('#grid .doc-block .thumb[data-doc][data-index], #grid .lib-row .lib-tile[data-doc][data-index]')];
      const key = t => t.dataset.doc + ':' + t.dataset.index;
      const a = thumbs.findIndex(t => key(t) === s.docId + ':' + s.anchor), b = thumbs.findIndex(t => key(t) === doc.id + ':' + i);
      if (a < 0 || b < 0) return false;
      Sel.extra.clear(); Sel.mediaPicked.clear();
      const pick = new Map();
      for (const t of thumbs.slice(Math.min(a, b), Math.max(a, b) + 1)) {
        const d = S.docs[t.dataset.doc]; if (!d) continue;
        if (d.type === 'media') { const b = t.closest('.doc-block'), en = b && b.dataset.entry; if (en) Sel.mediaPicked.add(en); continue; }
        if (!pick.has(d.id)) pick.set(d.id, new Set()); pick.get(d.id).add(+t.dataset.index);
      }
      const anchorDoc = s.docId, anchor = s.anchor;
      Sel.slides = { docId: anchorDoc, idx: pick.get(anchorDoc) || new Set(), anchor };
      for (const [k, v] of pick) if (k !== anchorDoc) Sel.extra.set(k, v);
      Sel.paintSlides(); return true;
    }
    // Ctrl + click: add or remove just this one
    if (doc.type === 'media') { if (!entryId) return false; Sel.mediaPicked.has(entryId) ? Sel.mediaPicked.delete(entryId) : Sel.mediaPicked.add(entryId); Sel.paintSlides(); return true; }
    if (s.docId !== doc.id) {
      if (s.idx.size) Sel.extra.set(s.docId, new Set([...(Sel.extra.get(s.docId) || []), ...s.idx]));
      Sel.slides = { docId: doc.id, idx: Sel.extra.get(doc.id) || new Set(), anchor: i }; Sel.extra.delete(doc.id);
    }
    Sel.slides.idx.has(i) ? Sel.slides.idx.delete(i) : Sel.slides.idx.add(i);
    Sel.slides.anchor = i; Sel.paintSlides(); return true;
  }
  // Everything picked across presentations: [{ doc, idx }] in the order shown, plus picked photo/video items
  function crossList() {
    const groups = new Map();
    const add = (id, set) => { const d = S.docs[id]; if (d && set && set.size) groups.set(id, { doc: d, idx: [...new Set([...(groups.get(id) ? groups.get(id).idx : []), ...set])].filter(i => i < d.slides.length).sort((a, b) => a - b) }); };
    if (Sel.slides) add(Sel.slides.docId, Sel.slides.idx);
    for (const [k, v] of Sel.extra) add(k, v);
    const p = pl(); const pos = id => p ? p.entries.findIndex(e => e.docId === id) : 0;
    const list = [...groups.values()].filter(g => g.idx.length).sort((a, b) => pos(a.doc.id) - pos(b.doc.id));
    const media = [...Sel.mediaPicked].map(id => S.entry(id)).filter(e => e && S.docs[e.docId]);
    return { list, media, n: list.reduce((t, g) => t + g.idx.length, 0) + media.length };
  }
  const crossSlides = c => {
    const out = [];
    const p = pl(), pos = id => p ? p.entries.findIndex(e => e.docId === id) : 0;
    const items = [...c.list.map(g => ({ at: pos(g.doc.id), g })), ...c.media.map(e => ({ at: p ? p.entries.indexOf(e) : 0, e }))].sort((a, b) => a.at - b.at);
    for (const it of items) {
      if (it.g) for (const i of it.g.idx) out.push(JSON.parse(JSON.stringify(it.g.doc.slides[i])));
      else out.push(Importer.slideFromMedia(S.docs[it.e.docId]));
    }
    return out;
  };
  // Dragging a picked slide when several are picked (in one presentation or across several): they all go together
  Sel.dragBundle = (docId, i, entryId) => {
    const inSel = entryId && Sel.mediaPicked.has(entryId) || Sel.slideSelected(docId, i);
    if (!inSel) return null;
    const c = crossList(); if (c.n < 2) return null;
    return { kind: 'slides', groups: c.list.map(g => ({ docId: g.doc.id, idx: g.idx.slice() })), media: c.media.map(e => e.id), n: c.n };
  };
  // Take the bundle out of where it is and return the slides (photo/video items become slides); at = index in target, adjusted
  Sel.takeBundle = (b, target, at) => {
    const p = pl(); const out = [];
    const order = [...b.groups.map(g => ({ k: p ? p.entries.findIndex(e => e.docId === g.docId) : 0, g })), ...b.media.map(id => ({ k: p ? p.entries.findIndex(e => e.id === id) : 0, id }))].sort((x, y) => x.k - y.k);
    for (const o of order) {
      if (o.g) { const d = S.docs[o.g.docId]; if (!d) continue; for (const i of o.g.idx) if (d.slides[i]) out.push(d.slides[i]); }
      else { const en = S.entry(o.id), d = en && S.docs[en.docId]; if (d) out.push(Importer.slideFromMedia(d)); }
    }
    for (const g of b.groups) {
      const d = S.docs[g.docId]; if (!d) continue;
      for (const i of g.idx.slice().sort((x, y) => y - x)) { if (!d.slides[i]) continue; d.slides.splice(i, 1); if (target && d === target && at != null && i < at) at--; }
      S.saveDoc(d);
      if (!d.slides.length && d !== target) (p ? p.entries.filter(e => e.docId === d.id) : []).forEach(e => S.removeEntry(e.id));
    }
    for (const id of b.media) S.removeEntry(id);
    clearCross(); Sel.entries.clear();
    return { slides: out, at };
  };
  // Click on empty space in the main area: nothing picked any more (slides, items, Library picks)
  Sel.clearAll = () => {
    clearCross(); Sel.entries = new window.Set(); Sel.anchor = null;
    if (window.Library && Library.picked) { Library.picked.clear(); if (Library.pickedF) Library.pickedF.clear(); Library.paintPicked && Library.paintPicked(); }
    if (window.Grid) { Grid.openTiles = new window.Set(); Grid.selDoc = null; }
    document.querySelectorAll('#grid .lib-tile.open').forEach(t => t.classList.remove('open'));
    document.querySelectorAll('#grid .lib-row.sel').forEach(r => r.classList.remove('sel'));
    if (S.selEntryId) { S.selEntryId = null; S.emit('playlist'); }
    Sel.paintSlides(); Sel.paintEntries && Sel.paintEntries();
  };
  function clearCross() { Sel.slides = null; Sel.extra.clear(); Sel.mediaPicked.clear(); }
  async function deleteCross(skipAsk) {
    const c = crossList(); if (!c.n) return false;
    const docs = c.list.length + c.media.length;
    if (!skipAsk && !(await confirmBox('Delete ' + c.n + ' slide' + (c.n === 1 ? '' : 's') + '?', 'From ' + docs + ' item' + (docs === 1 ? '' : 's') + '. Items left with no slides are removed from the playlist. You can undo with Ctrl+Z.', 'Delete ' + c.n, true))) return true;
    for (const g of c.list) {
      if (g.idx.length >= g.doc.slides.length) { const p = pl(); const ents = p ? p.entries.filter(e => e.docId === g.doc.id) : []; if (ents.length) ents.forEach(e => S.removeEntry(e.id)); else if (g.doc.scope === 'library' && window.Library) Library.deleteDoc(g.doc); continue; }
      for (const i of g.idx.slice().reverse()) g.doc.slides.splice(i, 1);
      S.saveDoc(g.doc);
    }
    for (const e of c.media) S.removeEntry(e.id);
    clearCross(); S.emit('grid'); S.emit('playlist');
    toast('Deleted ' + c.n + ' slide' + (c.n === 1 ? '' : 's'), '', { label: 'Undo', fn: () => History.doUndo() });
    return true;
  }
  function copyCross(cut) {
    const c = crossList(); if (!c.n) return false;
    bp.call('clipboard:mark').catch(() => {});
    const groups = []; for (const g of c.list) for (const gr of (g.doc.groups || [])) if (!groups.some(x => x.id === gr.id)) groups.push(JSON.parse(JSON.stringify(gr)));
    Sel.clip = { kind: 'slides', fromDoc: c.list[0] ? c.list[0].doc.id : null, slides: crossSlides(c), groups };
    if (cut) deleteCross(true); else toast('Copied ' + c.n + ' slide' + (c.n === 1 ? '' : 's') + ' from ' + (c.list.length + c.media.length) + ' items');
    return true;
  }
  function crossToNew() {
    const c = crossList(); if (!c.n) return;
    const pres = BPModel.newPresentation('Combined slides', { scope: 'playlist' });
    pres.slides = crossSlides(c).map(x => { x.id = BPModel.uid('s'); (x.elements || []).forEach(e => e.id = BPModel.uid('e')); return x; });
    S.saveDoc(pres);
    const first = c.list[0] ? pl().entries.find(e => e.docId === c.list[0].doc.id) : c.media[0];
    S.insertDocs([pres], first ? { afterEntryId: first.id } : undefined);
    toast('Made “' + pres.name + '” with ' + pres.slides.length + ' slides (the originals are still there)');
  }
  function crossMenu(x, y) {
    const c = crossList();
    const setTr = t => { for (const g of c.list) { for (const i of g.idx) g.doc.slides[i].transition = t; S.saveDoc(g.doc); } for (const e of c.media) { const d = S.docs[e.docId]; d.transition = t; S.saveDoc(d); } S.emit('grid'); toast('Transition changed on ' + c.n + ' slide' + (c.n === 1 ? '' : 's')); };
    menu(x, y, [
      { label: c.n + ' slides selected in ' + (c.list.length + c.media.length) + ' items', disabled: true },
      { label: 'Copy', hint: 'Ctrl C', onClick: () => copyCross(false) },
      { label: 'Cut', hint: 'Ctrl X', onClick: () => copyCross(true) },
      { label: 'Copy to new', onClick: crossToNew },
      { label: 'Transition', sub: Grid.trSub(null, setTr) },
      c.list.length ? { label: 'Auto-advance…', onClick: async () => { const v = await UI.ask('Seconds before moving on (0 = off)', '0'); if (v === null) return; for (const g of c.list) { for (const i of g.idx) g.doc.slides[i].autoAdvance = Math.max(0, +v || 0); S.saveDoc(g.doc); } S.emit('grid'); } } : null,
      { label: 'Clear selection', hint: 'Esc', onClick: () => { clearCross(); Sel.paintSlides(); } },
      { sep: true },
      { label: 'Delete ' + c.n + ' slides', danger: true, hint: 'Del', onClick: () => deleteCross() }
    ].filter(Boolean));
  }
  function extendSlides(dir, vertical) {
    if (vertical) dir *= columns(Sel.slides ? Sel.slides.docId : (S.live && S.live.docId));
    let s = Sel.slides;
    if (!s) { if (!S.live) return; s = Sel.slides = { docId: S.live.docId, idx: new Set([S.live.index]), anchor: S.live.index, focus: S.live.index }; }
    const doc = S.docs[s.docId]; if (!doc || doc.type === 'media') return;
    const n = doc.slides.length;
    const f = Math.max(0, Math.min(n - 1, (s.focus !== undefined ? s.focus : s.anchor) + dir));
    s.focus = f; s.idx = new Set(range(Math.min(s.anchor, f), Math.max(s.anchor, f)));
    Sel.paintSlides();
  }
  const selSlideList = () => { const s = Sel.slides; if (!s || !s.idx.size) return null; const doc = S.docs[s.docId]; if (!doc) return null; return { doc, idx: [...s.idx].sort((a, b) => a - b) }; };
  function removeWholeDoc(doc) {
    const p = pl(); Sel.slides = null;
    const ents = p ? p.entries.filter(e => e.docId === doc.id) : [];
    if (ents.length) ents.forEach(e => S.removeEntry(e.id));
    else if (doc.scope !== 'library') S.deleteDoc(doc.id);
    S.emit('grid'); S.emit('playlist');
  }
  async function deleteSlides() {
    const sel = selSlideList(); if (!sel) return false;
    const { doc, idx } = sel;
    const inPl = (pl() ? pl().entries : []).some(e => e.docId === doc.id);
    if (idx.length >= doc.slides.length && !inPl && doc.scope === 'library' && window.Library) { Sel.slides = null; await Library.deleteDoc(doc); S.emit('grid'); return true; }
    if (idx.length >= doc.slides.length) {
      // Every slide: remove the whole presentation from the playlist (Undo brings it back).
      if (!(await confirmBox('Delete all ' + idx.length + ' slides?', 'That removes “' + doc.name + '” from the playlist. You can undo with Ctrl+Z.', 'Delete', true))) return true;
      removeWholeDoc(doc);
      toast('Removed “' + doc.name + '”', '', { label: 'Undo', fn: () => History.doUndo() });
      return true;
    }
    if (idx.length > 1 && !(await confirmBox('Delete ' + idx.length + ' slides?', 'From “' + doc.name + '”.', 'Delete ' + idx.length, true))) return true;
    for (const i of idx.slice().reverse()) doc.slides.splice(i, 1);
    S.saveDoc(doc); Sel.slides = null; S.emit('grid');
    toast('Deleted ' + idx.length + ' slide' + (idx.length === 1 ? '' : 's'), '', { label: 'Undo', fn: () => History.doUndo() });
    return true;
  }
  function copySlides(cut) {
    const sel = selSlideList(); if (!sel) return false;
    bp.call('clipboard:mark').catch(() => {});
    Sel.clip = { kind: 'slides', fromDoc: sel.doc.id, slides: sel.idx.map(i => JSON.parse(JSON.stringify(sel.doc.slides[i]))), groups: JSON.parse(JSON.stringify(sel.doc.groups || [])) };
    if (cut) {
      if (sel.idx.length >= sel.doc.slides.length) { removeWholeDoc(sel.doc); toast('Cut all ' + sel.idx.length + ' slides (removed “' + sel.doc.name + '”)', '', { label: 'Undo', fn: () => History.doUndo() }); return true; }
      for (const i of sel.idx.slice().reverse()) sel.doc.slides.splice(i, 1);
      S.saveDoc(sel.doc); Sel.slides = null; S.emit('grid');
    }
    toast((cut ? 'Cut ' : 'Copied ') + sel.idx.length + ' slide' + (sel.idx.length === 1 ? '' : 's'));
    return true;
  }
  function pasteSlides() {
    const c = Sel.clip; if (!c || c.kind !== 'slides') return false;
    // Into the selected presentation, after the selected / live slide.
    let doc = Sel.slides && S.docs[Sel.slides.docId];
    if (!doc || !Importer.canTakeSlides(doc)) { const e = S.selEntryId && S.entry(S.selEntryId); doc = e && S.docs[e.docId]; }
    if (!doc || !Importer.canTakeSlides(doc)) { // nowhere sensible: make a new presentation
      doc = BPModel.newPresentation('Pasted slides', { scope: 'playlist' }); S.saveDoc(doc); S.insertDocs([doc]);
    }
    let at = doc.slides.length;
    if (Sel.slides && Sel.slides.docId === doc.id && Sel.slides.idx.size) at = Math.max(...Sel.slides.idx) + 1;
    else if (S.live && S.live.docId === doc.id) at = S.live.index + 1;
    const fresh = c.slides.map(s => { const n = JSON.parse(JSON.stringify(s)); n.id = BPModel.uid('s'); (n.elements || []).forEach(x => x.id = BPModel.uid('e')); if (n.groupId && !(doc.groups || []).some(g => g.id === n.groupId)) { const g = c.groups.find(g => g.id === n.groupId); if (g) { doc.groups = doc.groups || []; doc.groups.push(Object.assign({}, g)); } } return n; });
    doc.slides.splice(at, 0, ...fresh);
    S.saveDoc(doc);
    Sel.slides = { docId: doc.id, idx: new Set(range(at, at + fresh.length - 1)), anchor: at };
    S.emit('grid'); S.emit('playlist');
    toast('Pasted ' + fresh.length + ' slide' + (fresh.length === 1 ? '' : 's') + ' into “' + doc.name + '”');
    return true;
  }
  function slidesToNewPresentation() {
    const sel = selSlideList(); if (!sel) return;
    const pres = BPModel.newPresentation(sel.doc.name + ' (part)', { scope: 'playlist', themeId: sel.doc.themeId });
    pres.groups = JSON.parse(JSON.stringify(sel.doc.groups || []));
    pres.slides = sel.idx.map(i => { const n = JSON.parse(JSON.stringify(sel.doc.slides[i])); n.id = BPModel.uid('s'); (n.elements || []).forEach(x => x.id = BPModel.uid('e')); return n; });
    S.saveDoc(pres);
    const e = Object.values(S.playlist().entries).find(x => x.docId === sel.doc.id);
    S.insertDocs([pres], e ? { afterEntryId: e.id } : undefined);
    toast('Made “' + pres.name + '” with ' + pres.slides.length + ' slides (the originals are still there)');
  }
  Sel.slideMenu = (x, y) => {
    if (Sel.cross()) return crossMenu(x, y);
    const sel = selSlideList(); const n = sel ? sel.idx.length : 0;
    menu(x, y, [
      { label: n + ' slides selected', disabled: true },
      { label: 'Copy', hint: 'Ctrl C', onClick: () => copySlides(false) },
      { label: 'Cut', hint: 'Ctrl X', onClick: () => copySlides(true) },
      { label: 'Paste', hint: 'Ctrl V', disabled: !Sel.clip || Sel.clip.kind !== 'slides', onClick: pasteSlides },
      { label: 'Duplicate', hint: 'Ctrl D', onClick: () => { const save = Sel.clip; copySlides(false); pasteSlides(); Sel.clip = save; } },
      { label: 'Copy to new', onClick: slidesToNewPresentation },
      { sep: true },
      { label: 'Delete ' + n + ' slides', danger: true, hint: 'Del', onClick: deleteSlides },
    ]);
  };
  Sel.multiSlides = () => !!(Sel.slides && (Sel.slides.idx.size > 1 || Sel.cross()));

  // ---------- Keyboard ----------
  Sel.deleteKey = async () => {
    if (Sel.panel === 'grid' && Sel.cross()) return deleteCross();
    if (Sel.panel === 'grid' && Sel.slides && Sel.slides.idx.size) return deleteSlides();
    return deleteEntries();
  };
  document.addEventListener('keydown', e => {
    if ($('#app').hidden || UI.modalOpen() || (window.Editor && Editor.isOpen())) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    let done = true;
    const up = e.key === 'ArrowUp', down = e.key === 'ArrowDown', lr = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
    // In the slide area: inside a presentation ↑/↓ jump a whole row; across photo/video items they select the items in between.
    const slideMode = () => { const d = Sel.slides ? S.docs[Sel.slides.docId] : (S.live && S.docs[S.live.docId]); return d && d.type !== 'media' && (!Sel.entries.size || Sel.entries.size < 2 || Sel.slides); };
    if (e.shiftKey && !ctrl && (up || down) && Sel.panel !== 'grid') extendEntries(up ? -1 : 1);
    else if (e.shiftKey && !ctrl && (up || down) && Sel.panel === 'grid') { if (slideMode()) extendSlides(up ? -1 : 1, true); else { extendEntries(up ? -1 : 1); Sel.paintSlides(); } }
    else if (e.shiftKey && !ctrl && lr && Sel.panel === 'grid') { if (slideMode()) extendSlides(e.key === 'ArrowLeft' ? -1 : 1); else { extendEntries(e.key === 'ArrowLeft' ? -1 : 1); Sel.paintSlides(); } }
    else if (e.shiftKey && !ctrl && lr) extendSlides(e.key === 'ArrowLeft' ? -1 : 1);
    else if (ctrl && k === 'z' && !e.shiftKey) History.doUndo();
    else if ((ctrl && k === 'z' && e.shiftKey) || (ctrl && k === 'y')) History.doRedo();
    else if (ctrl && (k === 'c' || k === 'x') && Sel.panel === 'library' && window.Library && Library.picked && Library.picked.size) {
      const docs = [...Library.picked].map(id => S.docs[id]).filter(Boolean);
      const locked = docs.some(d => Library.folderOf && Library.folderOf(d) && Library.folderOf(d).locked);
      if (k === 'x' && locked) toast('Items in a locked folder can’t be cut. Copied instead.', 'warn');
      Sel.copyDocs(docs, k === 'x' && !locked);
    }
    else if (ctrl && k === 'c') { if (!(Sel.panel === 'grid' && (Sel.cross() ? copyCross(false) : copySlides(false)))) copyEntries(false); }
    else if (ctrl && k === 'x') { if (!(Sel.panel === 'grid' && (Sel.cross() ? copyCross(true) : copySlides(true)))) copyEntries(true); }
    else if (ctrl && k === 'v') { e.preventDefault(); pasteFromAnywhere(e.shiftKey); }
    else if (ctrl && k === 'd') { if (Sel.panel === 'grid' && Sel.slides && Sel.slides.idx.size) { const save = Sel.clip; copySlides(false); pasteSlides(); Sel.clip = save; } else duplicateEntries(); }
    else if (ctrl && k === 'a' && Sel.panel === 'playlist') { Sel.entries = new Set(order()); Sel.paintEntries(); }
    else if (ctrl && k === 'a' && Sel.panel === 'grid') { const d = Sel.slides ? S.docs[Sel.slides.docId] : (S.live && S.docs[S.live.docId]); if (d && d.type !== 'media') { Sel.slides = { docId: d.id, idx: new Set(range(0, d.slides.length - 1)), anchor: 0 }; Sel.paintSlides(); } }
    else if (e.key === 'Escape' && (Sel.entries.size > 1 || (Sel.slides && Sel.slides.idx.size) || Sel.cross())) { Sel.entries = new Set(S.selEntryId ? [S.selEntryId] : []); clearCross(); Sel.paintEntries(); Sel.paintSlides(); }
    else done = false;
    if (done) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  document.addEventListener('DOMContentLoaded', () => {
    // Small bar above the playlist footer while several items are selected.
    const foot = document.querySelector('.playlist-pane .pane-foot');
    if (foot) {
      const bar = h('div#selBar.sel-bar', { hidden: true },
        h('span.sel-count'), h('span.flex'),
        h('button.btn.small', { title: 'Combine into one presentation', onclick: combineEntries }, 'Combine'),
        h('button.btn.small', { title: 'Copy (Ctrl C)', onclick: () => copyEntries(false) }, 'Copy'),
        h('button.btn.small.danger', { title: 'Remove (Delete)', onclick: deleteEntries }, 'Remove'));
      foot.parentElement.insertBefore(bar, foot);
    }
  });
})();
