// Playlist panel: the running order for an event. Headers group items; separators just break a line.
(function () {
  const { h, $, menu, ask, confirmBox, toast } = UI;
  const P = window.Playlist = {};
  const ICON = { presentation: 'slides', song: 'music', image: 'image', video: 'film', audio: 'music', playlist: 'music', wheel: 'wheel', countdown: 'timer', web: 'globe', capture: 'window', camera: 'camera', pdf: 'slides', powerpoint: 'slides', bible: 'book', word: 'slides', clock: 'clock', stopwatch: 'stopwatch', ticker: 'ticker', picker: 'shuffle', slideshow: 'images' };
  P.iconName = d => {
    if (!d) return 'square';
    if (d.type === 'media') return ICON[d.kind] || 'image';
    if (d.isSong) return ICON.song;
    if (d.subtype === 'game') { const g = d.slides && d.slides[0] && d.slides[0].elements.find(e => e.kind === 'game'); return (g && window.BPGames && BPGames.TYPES[g.game] && BPGames.TYPES[g.game].icon) || 'grid'; }
    if (d.subtype) return ICON[d.subtype] || 'slides';
    return ICON[d.sourceKind] || ICON.presentation;
  };
  P.iconFor = d => UI.icon(P.iconName(d), 14);
  P.kindLabel = d => !d ? '' : d.type === 'media' ? d.kind : d.isSong ? 'song' : d.subtype || d.sourceKind || 'slides';

  // The playlist name at the top: click to switch, double-click to rename.
  function renderSelect() {
    const b = $('#playlistPick'); if (!b || b.querySelector('input')) return;
    const pl = S.playlist();
    b.querySelector('.pl-name').textContent = pl ? pl.name : 'No playlist yet';
    b.classList.toggle('none', !pl);
  }
  // ---- Switch playlist: a list you can type into to search, with right-click options on each one ----
  P.duplicate = pl => { const c = JSON.parse(JSON.stringify(pl)); c.id = BPModel.uid('pl'); c.name = pl.name + ' copy'; c.entries.forEach(e => e.id = BPModel.uid('pe')); S.savePlaylist(c); S.playlistId = c.id; S.selEntryId = null; S.emit('playlist'); S.emit('grid'); toast('Made “' + c.name + '”'); return c; };
  P.remove = async pl => {
    if (window.SharedUI && SharedUI.isShared(S.wsOf ? S.wsOf(pl) : S.campus) && SharedUI.roleOf(S.wsOf ? S.wsOf(pl) : S.campus) === 'view') { UI.toast('You can only view this shared workspace, so its playlists can’t be deleted here. Ask the owner for edit access.', 'warn'); return false; }
    if (!(await confirmBox('Delete “' + pl.name + '”?', 'The playlist and the items only it uses go to the Recycle bin (Settings → Recycle bin) for 30 days. Library items are not affected.', 'Move to Recycle bin', true))) return false;
    S.deletePlaylist(pl.id);
    toast('Playlist moved to the Recycle bin');
    if (S.playlistId === pl.id || !S.playlists[S.playlistId]) { const next = S.campusPlaylists()[0]; S.playlistId = next ? next.id : null; S.selEntryId = null; }
    S.emit('playlist'); S.emit('grid'); return true;
  };
  P.open = id => { S.playlistId = id; S.selEntryId = null; S.emit('playlist'); S.emit('grid'); };
  P.renameById = async pl => { const v = await ask('Rename playlist', pl.name, { ok: 'Rename' }); if (v && v.trim()) { pl.name = v.trim(); S.savePlaylist(pl); S.emit('playlist'); S.emit('grid'); } };
  P.itemMenu = (x, y, pl, after) => menu(x, y, [
    { label: 'Open', disabled: pl.id === S.playlistId, onClick: () => { P.closePicker(); P.open(pl.id); } },
    { label: 'Rename…', icon: 'pencil', onClick: () => { P.closePicker(); P.renameById(pl); } },
    { label: 'Duplicate', onClick: () => { P.closePicker(); P.duplicate(pl); } },
    { label: 'Save as template…', onClick: () => { P.closePicker(); P.open(pl.id); P.saveTemplate(); } },
    { sep: true },
    { label: 'Delete…', icon: 'trash', danger: true, onClick: () => { P.closePicker(); P.remove(pl); } }
  ]);
  let picker = null;
  P.closePicker = () => { if (picker) { picker.remove(); picker = null; document.removeEventListener('mousedown', outside, true); } };
  const outside = e => { if (picker && !picker.contains(e.target) && !e.target.closest('.ctx, .modal, .modal-back, #playlistPick')) P.closePicker(); };
  P.switchMenu = (x, y) => {
    P.closePicker(); UI.closeMenu();
    const input = h('input.pk-search', { placeholder: 'Search playlists…', spellcheck: false });
    const list = h('div.pk-list');
    picker = h('div.pk-pop', { style: { left: x + 'px', top: y + 'px' } }, h('div.pk-head', null, UI.icon('search', 13), input), list,
      h('div.pk-foot', null, h('button.btn.small', { onclick: () => { P.closePicker(); P.create(S.defaultPlaylistName(), []); } }, UI.icon('plus', 12), ' New blank playlist'), h('span.grow'), h('span.pk-tip', null, 'Right-click for options')));
    document.body.appendChild(picker);
    const r = picker.getBoundingClientRect(); if (r.right > innerWidth - 8) picker.style.left = Math.max(8, innerWidth - r.width - 8) + 'px';
    let rows = [], hi = 0;
    const when = t => { if (!t) return ''; const d = new Date(t), now = new Date(); return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { day: 'numeric', month: 'short' }); };
    const paint = () => {
      const q = input.value.trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean);
      const pls = S.campusPlaylists().sort((a, b) => (b.modified || 0) - (a.modified || 0))
        .filter(p => words.every(w => (p.name + ' ' + p.entries.map(e => e.name || (S.docs[e.docId] || {}).name || '').join(' ')).toLowerCase().includes(w)));
      list.innerHTML = ''; rows = [];
      if (!pls.length) list.appendChild(h('div.pk-empty', null, q ? 'No playlist matches “' + input.value.trim() + '”' : 'No playlists yet'));
      hi = Math.max(0, Math.min(hi, pls.length - 1));
      pls.forEach((pl, i) => {
        const n = pl.entries.filter(e => e.type === 'doc').length;
        const row = h('div.pk-row' + (pl.id === S.playlistId ? '.cur' : '') + (i === hi ? '.hi' : ''), { title: pl.name },
          h('span.pk-name', null, pl.name), h('span.pk-meta', null, n + ' item' + (n === 1 ? '' : 's')), pl.id === S.playlistId ? h('span.pk-check', null, '✓') : null);
        row.addEventListener('click', () => { P.closePicker(); P.open(pl.id); });
        row.addEventListener('mousemove', () => { if (hi !== i) { hi = i; rows.forEach((r2, k) => r2.classList.toggle('hi', k === i)); } });
        row.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); P.itemMenu(e.clientX, e.clientY, pl, () => picker && paint()); });
        rows.push(row); row._pl = pl; list.appendChild(row);
      });
    };
    input.addEventListener('input', () => { hi = 0; paint(); });
    input.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!rows.length) return; hi = (hi + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length; rows.forEach((r2, k) => r2.classList.toggle('hi', k === hi)); rows[hi].scrollIntoView({ block: 'nearest' }); }
      else if (e.key === 'Enter') { e.preventDefault(); const row = rows[hi]; if (row) { P.closePicker(); P.open(row._pl.id); } }
      else if (e.key === 'Escape') { e.preventDefault(); P.closePicker(); }
      else if (e.key === 'F2' && rows[hi]) { e.preventDefault(); const pl = rows[hi]._pl; P.closePicker(); P.renameById(pl); }
    });
    paint();
    setTimeout(() => { document.addEventListener('mousedown', outside, true); input.focus(); }, 0);
  };
  P.renameInline = () => {
    const pl = S.playlist(); const b = $('#playlistPick'); if (!pl || !b) return;
    const nameEl = b.querySelector('.pl-name');
    const input = h('input.inline-rename', { value: pl.name });
    nameEl.hidden = true; b.insertBefore(input, nameEl);
    input.focus(); input.select();
    let done = false;
    const finish = save => { if (done) return; done = true; if (save && input.value.trim()) { pl.name = input.value.trim(); S.savePlaylist(pl); } input.remove(); nameEl.hidden = false; renderSelect(); };
    input.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') finish(true); if (ev.key === 'Escape') finish(false); });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('click', ev => ev.stopPropagation());
  };

  P.render = () => { P.schedule.cancel(); const box = $('#playlist'); UI.keepScroll(box, P.renderInner); };
  P.renderInner = () => {
    renderSelect();
    const box = $('#playlist');
    box.innerHTML = '';
    const pl = S.playlist();
    if (!pl || !pl.entries.length) {
      box.appendChild(h('div.empty', null, h('div.empty-big', null, 'Drop files here'), h('div', null, 'PowerPoint, PDF, photos, videos, music, songs — or use ＋ Add. Start from a template with ⋯.')));
      dropTarget(box, null);
      return;
    }
    let sectionCount = 0, lastHeader = null;
    const counts = {};
    for (const e of pl.entries) { if (e.type === 'header') lastHeader = e.id; else if (e.type === 'doc' && lastHeader && S.docs[e.docId]) counts[lastHeader] = (counts[lastHeader] || 0) + 1; }
    const liveEntry = S.live && S.live.entryId;
    const selSection = S.selEntryId ? (S.sectionOf(S.selEntryId).header || {}).id : null;
    for (const e of pl.entries) {
      if (e.type === 'doc' && !S.docs[e.docId]) continue;   // its item was deleted, or hasn't synced to this PC yet
      let row;
      if (e.type === 'header') {
        sectionCount++;
        row = h('div.row.header' + (e.id === S.selEntryId ? '.sel' : '') + (e.id === selSection ? '.insec' : ''), { style: { '--hc': e.color || '#5b6b8c' } },
          h('span.hname', null, e.name || 'Section'),
          e.watch ? h('span.badge', { title: 'Linked to folder: ' + e.watch }, '⟳') : null,
          e.note ? h('span.badge', { title: e.note }, '✎') : null,
          h('span.count', null, counts[e.id] || ''));
      } else if (e.type === 'separator') {
        row = h('div.row.sep' + (e.id === S.selEntryId ? '.sel' : ''), null, h('span.sepline'));
      } else {
        const d = S.docs[e.docId];
        const n = d ? S.slidesOf(d).length : 0;
        row = h('div.row.doc' + (e.id === S.selEntryId ? '.sel' : '') + (e.id === liveEntry ? '.live' : '') + (d && d.scope === 'library' ? '.lib' : ''), null,
          h('span.ico', null, P.iconFor(d)),
          h('span.name', null, d ? d.name : 'Missing item'),
          d && d.overlay ? h('span.badge', { title: 'Overlay: goes on top of other slides' }, UI.icon('layers', 12)) : null,
          d && d.scope === 'library' ? h('span.badge', { title: 'From the Library — edits change it everywhere' }, '◆') : null,
          h('span.count', null, d && d.type !== 'media' ? n : ''));
        if (!d) row.classList.add('missing');
      }
      row.dataset.id = e.id;
      row.draggable = true;
      row.addEventListener('click', ev => { Select.clickEntry(e.id, ev); P.select(e.id); });
      row.addEventListener('dblclick', ev => { if (e.type === 'doc' || e.type === 'header' || e.type === 'separator') { ev.preventDefault(); P.inlineRename(row, e); } });
      row.addEventListener('contextmenu', ev => { ev.preventDefault(); if (Select.entries.size > 1 && Select.entries.has(e.id)) return Select.multiEntryMenu(ev.clientX, ev.clientY); Select.clickEntry(e.id); P.select(e.id); entryMenu(e, ev.clientX, ev.clientY); });
      row.addEventListener('dragstart', ev => { ev.dataTransfer.setData('application/x-bp-entry', e.id); ev.dataTransfer.effectAllowed = 'move'; row.classList.add('dragging'); Importer.drag = { kind: 'entry', entryIds: [e.id], docIds: e.docId ? [e.docId] : [] }; });
      row.addEventListener('dragend', () => row.classList.remove('dragging'));
      dropTarget(row, e);
      box.appendChild(row);
    }
    // Space below the list accepts drops (append to end).
    const tail = h('div.tail');
    dropTarget(tail, null);
    box.appendChild(tail);
  };

  function dropPos(row, ev) { const r = row.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2 ? 'before' : 'after'; }
  function clearMarks() { document.querySelectorAll('.drop-before,.drop-after,.drop-into,.drop-into-doc').forEach(x => x.classList.remove('drop-before', 'drop-after', 'drop-into', 'drop-into-doc')); }
  // Middle of a presentation row = add into it; top/bottom edge = place before/after.
  function intoDoc(row, entry, ev) {
    const d = entry && entry.type === 'doc' && S.docs[entry.docId];
    if (!d || !(Importer.dragAddsSlides(ev, d) || Importer.dragMerges(ev, d))) return null;
    const r = row.getBoundingClientRect(), y = ev.clientY - r.top;
    return y > r.height * 0.22 && y < r.height * 0.78 ? d : null;
  }

  function dropTarget(row, entry) {
    // The list box itself stays between redraws: only ever give it one set of handlers
    // (adding them on every redraw made one drop import the same file dozens of times).
    if (row.__dropBound) return; row.__dropBound = true;
    row.addEventListener('dragover', ev => {
      ev.preventDefault(); ev.stopPropagation();
      clearMarks();
      const types = [...ev.dataTransfer.types];
      const into = intoDoc(row, entry, ev);
      if (into) { row.classList.add('drop-into-doc'); row.classList.toggle('merge', Importer.canMerge(into)); }
      else if (entry && entry.type === 'header' && !types.includes('application/x-bp-entry')) row.classList.add('drop-into');
      else if (entry) row.classList.add(dropPos(row, ev) === 'before' ? 'drop-before' : 'drop-after');
      else row.classList.add('drop-into');
    });
    row.addEventListener('dragleave', () => row.classList.remove('drop-before', 'drop-after', 'drop-into', 'drop-into-doc'));
    row.addEventListener('drop', async ev => {
      ev.preventDefault(); ev.stopPropagation();
      const target = intoDoc(row, entry, ev);
      if (target) { clearMarks(); return Importer.canMerge(target) ? Importer.mergeOnto(target, entry.id, ev) : Importer.dropOnPresentation(target, ev); }
      const pos = entry ? dropPos(row, ev) : 'after';
      clearMarks();
      const pl = S.playlist();
      const moving = ev.dataTransfer.getData('application/x-bp-entry');
      const libDoc = ev.dataTransfer.getData('application/x-bp-doc');
      const slideDrag = ev.dataTransfer.getData('application/x-bp-slide');
      const where = !entry ? { index: pl ? pl.entries.length : 0 }
        : entry.type === 'header' && !moving ? { intoHeaderId: entry.id }
          : pos === 'before' ? { index: pl.entries.findIndex(x => x.id === entry.id) } : { afterEntryId: entry.id };
      const plugin = ev.dataTransfer.getData('application/x-bp-plugin');
      if (plugin) return Plugins.addById(plugin, { where, x: ev.clientX, y: ev.clientY });
      if (moving && pl) {
        const from = pl.entries.findIndex(x => x.id === moving);
        if (from < 0 || (entry && entry.id === moving)) return;
        const [m] = pl.entries.splice(from, 1);
        let to = entry ? pl.entries.findIndex(x => x.id === entry.id) + (pos === 'after' ? 1 : 0) : pl.entries.length;
        pl.entries.splice(to, 0, m);
        S.savePlaylist(pl); S.emit('playlist'); S.emit('grid');
        return;
      }
      const libDocs = (ev.dataTransfer.getData('application/x-bp-docs') || '').split(',').map(id => S.docs[id]).filter(Boolean);
      if (libDocs.length > 1) { S.insertDocs(libDocs, where); return; }
      if (libDoc && S.docs[libDoc]) { S.insertDocs([S.docs[libDoc]], where); return; }
      if (slideDrag) return;
      const paths = (await Importer.dropPaths(ev));
      if (!paths.length) return;
      const docs = await Importer.importForPlaylist(paths, { scope: 'playlist' });
      if (docs.length) S.insertDocs(docs, where);
    });
  }

  // Double-click a name to rename it right there in the list.
  // Headings and dividers are one thing: with text it's a section heading, without text it's a divider line
  P.setMark = (e, v) => {
    v = String(v || '').trim();
    if (v) { e.type = 'header'; e.name = v; } else { e.type = 'separator'; delete e.name; }
    S.savePlaylist(S.playlist()); S.emit('playlist'); S.emit('grid');
  };
  P.inlineRename = (row, e) => {
    const nameEl = row.querySelector('.name, .hname, .sepline'); if (!nameEl) return;
    const d = e.type === 'doc' ? S.docs[e.docId] : null;
    if (e.type === 'doc' && !d) return;
    const input = h('input.inline-rename', { value: d ? d.name : (e.name || '') });
    nameEl.replaceWith(input);
    row.draggable = false;
    input.focus(); input.select();
    let done = false;
    const finish = save => {
      if (done) return; done = true;
      const v = input.value.trim();
      if (save && d && v) { d.name = v; S.saveDoc(d); S.emit('library'); }
      else if (save && !d && v !== (e.name || '')) return P.setMark(e, v);
      S.emit('playlist'); S.emit('grid');
    };
    input.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') finish(true); if (ev.key === 'Escape') finish(false); });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('click', ev => ev.stopPropagation());
    input.addEventListener('dblclick', ev => ev.stopPropagation());
  };

  // ---- Templates ----
  P.saveTemplate = async () => {
    const pl = S.playlist(); if (!pl) return;
    const name = await ask('Template name', pl.name.replace(/\s+–\s+.*$/, ''), { ok: 'Next' });
    if (!name || !name.trim()) return;
    const withMedia = await new Promise(resolve => {
      UI.modal('Save “' + name.trim() + '” as a template', body => {
        body.appendChild(h('p', null, 'Do you want the template to include the slides, photos, videos and songs in this playlist?'));
        body.appendChild(h('ul.plain', null,
          h('li', null, h('b', null, 'With media: '), 'every new playlist from this template starts with copies of all the items.'),
          h('li', null, h('b', null, 'Sections only: '), 'just the section headers and separators (Library items are still linked).')));
      }, { buttons: [{ label: 'Cancel', onClick: c => c(null) }, { label: 'Sections only', onClick: c => c(false) }, { label: 'Save with media', primary: true, onClick: c => c(true) }], onClose: v => resolve(v === undefined ? null : v) });
    });
    if (withMedia === null) return;
    const entries = [];
    for (const e of pl.entries) {
      if (e.type !== 'doc') { entries.push({ type: e.type, name: e.name, color: e.color, note: e.note, watch: e.watch }); continue; }
      const d = S.docs[e.docId]; if (!d) continue;
      if (d.scope === 'library') { entries.push({ type: 'doc', docId: d.id }); continue; }
      if (!withMedia) continue;
      const copy = S.cloneDoc(d, { scope: 'template' }); S.saveDoc(copy);
      entries.push({ type: 'doc', docId: copy.id });
    }
    S.library.templates.push({ id: BPModel.uid('tpl'), name: name.trim(), withMedia, entries, created: Date.now() });
    S.saveLibrary();
    toast('Template saved' + (withMedia ? ' with media' : ''));
  };
  P.manageTemplates = () => {
    UI.modal('Templates', (body) => {
      const paint = () => {
        body.innerHTML = '';
        if (!S.library.templates.length) body.appendChild(h('p.muted', null, 'No templates yet. Use ⋯ → Save as template on any playlist.'));
        for (const t of S.library.templates) {
          const count = t.entries.filter(e => e.type === 'header').length;
          body.appendChild(h('div.tpl-row', null,
            h('div.grow', null, h('div.tpl-name', null, t.name), h('div.muted.small', null, count + ' section' + (count === 1 ? '' : 's') + (t.withMedia ? ' · with media' : ''))),
            h('button.btn.small', { onclick: async () => { const v = await ask('Rename template', t.name); if (v && v.trim()) { t.name = v.trim(); S.saveLibrary(); paint(); } } }, 'Rename'),
            h('button.btn.small.danger', { onclick: async () => {
              if (!(await confirmBox('Delete template “' + t.name + '”?', 'It goes to the Recycle bin for 30 days.', 'Move to Recycle bin', true))) return;
              const docs = t.entries.filter(e => e.type === 'doc' && S.docs[e.docId] && S.docs[e.docId].scope === 'template').map(e => S.docs[e.docId]);
              await S.binPut('template', Object.assign({}, t, { __docs: docs }), t.name);
              docs.forEach(d => S.deleteDoc(d.id, true));
              S.library.templates = S.library.templates.filter(x => x !== t); S.saveLibrary(); paint();
            } }, 'Delete')));
        }
      };
      paint();
    }, { buttons: [{ label: 'Done', primary: true, onClick: c => c() }] });
  };

  P.removeWithConfirm = async e => {
    if (!e) return;
    const d = e.type === 'doc' ? S.docs[e.docId] : null;
    if (d && d.scope !== 'library') {
      if (!(await confirmBox('Remove “' + d.name + '”?', 'It goes to the Recycle bin (Settings → Recycle bin) for 30 days.', 'Remove', true))) return;
    }
    S.removeEntry(e.id);
    toast('Removed “' + (d ? d.name : e.name || 'item') + '”', '', { label: 'Undo', fn: () => History.doUndo() });
  };

  // Selecting only updates highlights (no rebuild), so double-click and dragging keep working.
  P.select = id => {
    // Clicking anything in the playlist always leaves a Library preview
    if (Grid.peeking()) { Grid.previewDoc = null; Grid.previewFolderId = null; if (S.selEntryId === id) { S.emit('grid'); return; } }
    if (S.selEntryId === id) return;
    S.selEntryId = id;
    const sec = S.sectionOf(id).header;
    document.querySelectorAll('#playlist .row').forEach(r => {
      r.classList.toggle('sel', r.dataset.id === id);
      r.classList.toggle('insec', !!sec && r.dataset.id === sec.id);
    });
    if (!Grid.selectEntry(id)) { Grid.scrollToSel = true; S.emit('grid'); }
  };

  async function renameEntry(e) {
    const v = await ask(e.type === 'separator' ? 'Add text to make it a heading' : 'Rename heading (leave blank for a divider line)', e.name || '');
    if (v === null) return;
    P.setMark(e, v);
  }

  const COLORS = ['#5b6b8c', '#2a4fd6', '#e0457b', '#f5a623', '#1d8a4f', '#9b5de5', '#20b2aa', '#c4322b'];
  function entryMenu(e, x, y) {
    const pl = S.playlist();
    const d = e.type === 'doc' ? S.docs[e.docId] : null;
    const items = [];
    if (d) {
      items.push({ label: d.type === 'media' && (d.kind === 'image' || d.kind === 'video') ? 'Edit as a slide (add text, logos…)' : 'Edit', hint: 'Ctrl E', onClick: () => Editor.open(d.id) });
      if (d.type === 'media') items.push({ label: 'Playback options…', onClick: () => Editor.mediaOptions(d) });
      if (d.type !== 'media') items.push({ label: 'Edit text (reflow)', onClick: () => Editor.open(d.id, { reflow: true }) });
      items.push({ label: 'Rename', onClick: async () => { const v = await ask('Rename', d.name); if (v) { d.name = v; S.saveDoc(d); S.emit('playlist'); S.emit('grid'); S.emit('library'); } } });
      items.push({ label: 'Duplicate', onClick: () => { const c = S.cloneDoc(d, { scope: 'playlist', name: d.name + ' copy' }); S.insertDocs([c], { afterEntryId: e.id }); } });
      if (d.scope !== 'library') {
        // Saves a copy to the Library (the playlist keeps its own, so changing one never changes the other).
        const toLib = f => { const c = S.cloneDoc(d, { scope: 'library', folderId: f ? f.id : null }); S.saveDoc(c); S.emit('library'); toast('Saved a copy to ' + (f ? f.name : 'the Library')); };
        items.push(S.realFolders().length ? { label: 'Save to Library', sub: [...S.realFolders().map(f => ({ label: window.Library && Library.pathName ? Library.pathName(f) : f.name, onClick: () => toLib(f) })), { sep: true }, { label: 'No folder', onClick: () => toLib(null) }] } : { label: 'Save to Library', onClick: () => toLib(null) });
      }
      else items.push({ label: 'Make a separate copy for this playlist', onClick: () => { const c = S.cloneDoc(d, { scope: 'playlist' }); S.saveDoc(c); e.docId = c.id; S.savePlaylist(pl); S.emit('playlist'); S.emit('grid'); } });
      if (d.sourceKind === 'powerpoint') items.push({ label: d.importMode === 'exact' ? 'Re-import as Editable' : 'Re-import as Exact', onClick: () => reimport(d) });
      if (d.type !== 'media') items.push({ label: d.loop ? 'Stop looping' : 'Loop this item', onClick: () => { d.loop = !d.loop; S.saveDoc(d); toast(d.loop ? 'Will loop' : 'Loop off'); } });
      if (d.type !== 'media') items.push({ label: 'Auto-advance every…', onClick: async () => { const v = await ask('Seconds per slide (0 = off)', String((d.slides[0] || {}).autoAdvance || 0)); if (v === null) return; const n = Math.max(0, +v || 0); d.slides.forEach(s => s.autoAdvance = n); S.saveDoc(d); S.emit('grid'); } });
      if (d.kind !== 'audio') items.push({ label: 'Transition', sub: Grid.trSub(d.transition, t => Grid.setItemTransition(d, t)) });
      if (d.type !== 'media') items.push({ label: (d.overlay ? '✓ ' : '') + 'Show on top of other slides (overlay)', onClick: () => { d.overlay = !d.overlay; S.saveDoc(d); S.emit('playlist'); UI.toast(d.overlay ? '“' + d.name + '” now goes on top of whatever is showing' : '“' + d.name + '” is a normal item again'); } });
      items.push({ sep: true });
    }
    if (e.type === 'separator') { items.push({ label: 'Add text (make it a heading)…', onClick: () => renameEntry(e) }); items.push({ sep: true }); }
    if (e.type === 'header') {
      items.push({ label: 'Transition for this section', sub: Grid.trSub(null, t => Grid.setSectionTransition(e.id, t)) });
      items.push({ label: 'Rename', onClick: () => renameEntry(e) });
      items.push({ label: 'Make it a divider (no text)', onClick: () => P.setMark(e, '') });
      items.push({ label: 'Colour', sub: UI.colourItems(e.color, c => { e.color = c; S.savePlaylist(pl); S.emit('playlist'); }, { round: true }) });
      items.push({ label: 'Note for operator…', onClick: async () => { const v = await ask('Note', e.note || '', { multiline: true }); if (v !== null) { e.note = v; S.savePlaylist(pl); S.emit('playlist'); S.emit('notes'); } } });
      items.push({ label: e.watch ? 'Unlink folder' : 'Link to a folder (auto-updates)…', onClick: async () => {
        if (e.watch) { e.watch = null; } else { const f = await bp.call('dialog:folder'); if (!f) return; e.watch = f; }
        S.savePlaylist(pl); P.updateWatches(); S.emit('playlist');
      } });
      items.push({ sep: true });
    }
    items.push({ label: 'Add heading or divider here…', onClick: async () => { const v = await ask('Heading', '', { placeholder: 'Leave blank for a divider line', ok: 'Add' }); if (v === null) return; addAfter(e, v.trim() ? S.newEntry('header', { name: v.trim() }) : S.newEntry('separator')); } });
    items.push({ label: 'Import files here…', onClick: async () => { const p = await bp.call('dialog:open'); if (!p.length) return; const docs = await Importer.importCombined(p, { scope: 'playlist' }); if (docs.length) S.insertDocs(docs, { afterEntryId: e.id }); } });
    items.push({ sep: true });
    const sel = Select.entryMenuItems();
    items.push(...sel.filter(i => /^(Move to|Copy to)$/.test(i.label || '')));
    items.push({ label: 'Edit', sub: sel.filter(i => !i.danger && !i.sep && !/Combine|^Move to$|^Copy to$/.test(i.label || '')) });
    items.push({ label: e.type === 'header' ? 'Delete section header (items stay)' : 'Remove from playlist', danger: true, hint: 'Del', onClick: () => P.removeWithConfirm(e) });
    menu(x, y, items);
  }
  function addAfter(e, ne, rename) {
    const pl = S.playlist(); const i = pl.entries.findIndex(x => x.id === e.id);
    pl.entries.splice(i + 1, 0, ne); S.savePlaylist(pl); S.selEntryId = ne.id; S.emit('playlist'); S.emit('grid');
    if (rename) renameEntry(ne);
  }
  async function reimport(d) {
    const job = 're' + Date.now().toString(36), j = Importer.track(job, 'Re-importing', 1);
    j.file(0, 0, d.name, 'Starting');
    try { const n = await bp.call('import:reimport', d, d.importMode === 'exact' ? 'editable' : 'exact', job); if (!n || n.__error) throw new Error((n && n.__error) || 'Re-import failed'); Object.assign(d, n); S.saveDoc(d); S.emit('grid'); S.emit('playlist'); j.finish('“' + d.name + '” re-imported'); }
    catch (err) { j.finish(err.message, 'error'); }
  }

  // ---- Playlist menu ----
  P.menu = (x, y) => {
    const pl = S.playlist();
    menu(x, y, [
      { label: 'New blank playlist', onClick: () => P.create(S.defaultPlaylistName(), []) },
      { label: 'New from template', sub: [...S.library.templates.map(t => ({ label: t.name + (t.withMedia ? '  (with media)' : ''), onClick: () => P.fromTemplate(t) })), { sep: true }, { label: 'Manage templates…', onClick: () => P.manageTemplates() }] },
      { sep: true },
      { label: 'Import run sheet…', onClick: () => RunSheet.open(), disabled: false },
      { label: 'Import files…', onClick: () => ContextMenus.importToPlaylist() },
      { label: 'Add heading or divider…', onClick: () => ContextMenus.addToEnd('header') },
      { label: 'Paste' + (Select.clip ? ' (' + Select.clipLabel() + ')' : ''), disabled: !Select.clip, onClick: () => Select.pasteEntries(false) },
      { label: 'Rename playlist', disabled: !pl, onClick: () => P.renameInline() },
      { label: 'Duplicate playlist', disabled: !pl, onClick: () => P.duplicate(pl) },
      { label: 'Save as template…', disabled: !pl, onClick: () => P.saveTemplate() },
      { sep: true },
      { label: 'Delete playlist…', danger: true, disabled: !pl, onClick: () => P.remove(pl) }
    ]);
  };
  P.create = (name, entries) => { const pl = S.newPlaylist(name, entries); S.playlistId = pl.id; S.selEntryId = (entries[0] || {}).id || null; S.emit('playlist'); S.emit('grid'); return pl; };
  P.fromTemplate = t => {
    const entries = t.entries.filter(e => e.type !== 'doc' || S.docs[e.docId]).map(e => {
      let docId = e.docId;
      // Template media is copied into the new playlist so editing it never changes the template.
      if (e.type === 'doc' && S.docs[docId].scope === 'template') { const c = S.cloneDoc(S.docs[docId], { scope: 'playlist' }); S.saveDoc(c); docId = c.id; }
      return S.newEntry(e.type, { name: e.name, color: e.color, docId, note: e.note, watch: e.watch });
    });
    P.create(t.name, entries);
  };

  // ---- Watched folders ----
  P.updateWatches = () => {
    const list = [];
    for (const pl of Object.values(S.playlists)) for (const e of pl.entries) if (e.type === 'header' && e.watch) list.push({ id: pl.id + '|' + e.id, folder: e.watch });
    bp.call('watch:set', list);
  };
  P.onWatch = async ({ id, files }) => {
    const [plId, headerId] = id.split('|');
    const pl = S.playlists[plId]; if (!pl) return;
    const hi = pl.entries.findIndex(e => e.id === headerId); if (hi < 0) return;
    let end = hi + 1; while (end < pl.entries.length && pl.entries[end].type !== 'header') end++;
    const section = pl.entries.slice(hi + 1, end);
    const have = new Map(section.filter(e => e.type === 'doc' && S.docs[e.docId] && S.docs[e.docId].sourcePath).map(e => [S.docs[e.docId].sourcePath, e]));
    const supported = files.filter(f => BPModel.kindOf(f) !== 'unknown');
    const added = supported.filter(f => !have.has(f));
    const removed = [...have.keys()].filter(f => !files.includes(f));
    if (!added.length && !removed.length) return;
    for (const f of removed) { const e = have.get(f); const i = pl.entries.indexOf(e); if (i >= 0) pl.entries.splice(i, 1); S.deleteDoc(e.docId); }
    if (added.length) {
      const res = await bp.call('import:files', added, { scope: 'playlist', keepSource: true });
      for (const d of res.docs) { S.saveDoc(d); if (d.kind === 'video') Importer.videoInfo(d); }
      let at = pl.entries.findIndex(e => e.id === headerId) + 1;
      while (at < pl.entries.length && pl.entries[at].type !== 'header') at++;
      pl.entries.splice(at, 0, ...res.docs.map(d => S.newEntry('doc', { docId: d.id })));
    }
    // Keep section in file-name order
    const h0 = pl.entries.findIndex(e => e.id === headerId);
    let e1 = h0 + 1; while (e1 < pl.entries.length && pl.entries[e1].type !== 'header') e1++;
    const sec = pl.entries.slice(h0 + 1, e1).sort((a, b) => { const pa = (S.docs[a.docId] || {}).sourcePath, pb = (S.docs[b.docId] || {}).sourcePath; if (!pa || !pb) return 0; return supported.indexOf(pa) - supported.indexOf(pb); });
    pl.entries.splice(h0 + 1, sec.length, ...sec);
    S.savePlaylist(pl);
    if (pl.id === S.playlistId) { S.emit('playlist'); S.emit('grid'); toast('Folder updated: ' + (pl.entries[h0].name || '')); }
  };

  // ---- Run sheet ----
  // Does a run sheet line mean an existing heading? Same words, one inside the other ("Welcome" / "Welcome & acknowledgement"),
  // or most of the important words shared ("Principal's address" / "Address from the Principal"). Times and filler words are ignored.
  const STOP = new Set(['the', 'a', 'an', 'and', 'of', 'to', 'for', 'by', 'from', 'with', 'in', 'on', 'at', 'mr', 'mrs', 'ms', 'dr', 'am', 'pm']);
  const rsNorm = s => String(s || '').toLowerCase().replace(/\b\d{1,2}([:.]\d{2})?\s*(am|pm)?\b/g, ' ').replace(/[’']s\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const rsWords = s => rsNorm(s).split(' ').filter(w => w.length > 1 && !STOP.has(w)).map(w => w.replace(/s$/, ''));
  function rsScore(a, b) {
    const na = rsNorm(a), nb = rsNorm(b); if (!na || !nb) return 0;
    if (na === nb) return 1;
    if ((na.includes(nb) && nb.length > 3) || (nb.includes(na) && na.length > 3)) return 0.9;
    const wa = rsWords(a), wb = rsWords(b); if (!wa.length || !wb.length) return 0;
    const shared = wa.filter(w => wb.includes(w)).length;
    return shared / Math.min(wa.length, wb.length) >= 0.6 && shared >= 1 ? 0.6 + 0.2 * shared / Math.max(wa.length, wb.length) : 0;
  }
  // Pair each run sheet line with at most one existing heading (best matches first)
  function rsMatch(items, headers) {
    const pairs = [];
    items.forEach((it, i) => headers.forEach((hd, j) => { const sc = rsScore(it.name, hd.name); if (sc) pairs.push({ i, j, sc }); }));
    pairs.sort((a, b) => b.sc - a.sc);
    const byItem = new Map(), usedH = new Set();
    for (const p of pairs) if (!byItem.has(p.i) && !usedH.has(p.j)) { byItem.set(p.i, p.j); usedH.add(p.j); }
    return byItem;
  }
  window.RunSheet = {
    open(prefill) {
      UI.modal('Import run sheet', (body, close) => {
        const ta = h('textarea.input', { rows: 10, placeholder: 'Paste the organiser\'s email or run sheet here, or drop / choose a Word, PDF or text file.' });
        if (prefill) ta.value = prefill;
        const preview = h('div.rs-preview');
        let items = [];
        const parse = UI.debounce(async () => { items = await bp.call('runsheet:parse', { text: ta.value }); show(); }, 250);
        const show = () => {
          preview.innerHTML = '';
          if (!items.length) { preview.appendChild(h('div.muted', null, 'Sections will appear here.')); return; }
          // Show which lines move a heading that's already in the playlist (with everything under it)
          const pl = S.playlist(), heads = pl ? pl.entries.filter(e => e.type === 'header') : [];
          const m = rsMatch(items, heads);
          items.forEach((it, i) => {
            const cb = h('input', { type: 'checkbox', checked: true }); cb.addEventListener('change', () => it.skip = !cb.checked);
            const hd = m.has(i) ? heads[m.get(i)] : null;
            const n = hd ? (() => { const k = pl.entries.indexOf(hd); let c = 0; for (let q = k + 1; q < pl.entries.length && pl.entries[q].type !== 'header'; q++) if (pl.entries[q].type === 'doc') c++; return c; })() : 0;
            preview.appendChild(h('label.rs-item', null, cb, h('span.rs-name', null, it.name),
              hd ? h('span.rs-tag.move', { title: 'Your heading “' + hd.name + '” and what’s under it move to this spot' }, 'Moves “' + hd.name + '”' + (n ? ' + ' + n + ' item' + (n === 1 ? '' : 's') : '')) : h('span.rs-tag', null, 'New heading'),
              it.note ? h('span.rs-note', null, it.note) : null));
          });
        };
        ta.addEventListener('input', parse);
        // Read a run sheet file: Word, PDF, email or text. Choose one, or drop it anywhere on this window.
        const readFile = async p => {
          if (!/\.(docx|pdf|txt|eml|md)$/i.test(p)) return toast('That isn’t a run sheet file. Use a Word document, PDF, email or text file.', 'warn');
          ta.placeholder = 'Reading ' + p.replace(/^.*[\\/]/, '') + '…';
          try {
            if (/\.pdf$/i.test(p)) { const text = await Importer.pdfText(p); if (!text.trim()) return toast('That PDF has no text in it (it may be a scan). Type or paste the run sheet instead.', 'warn'); ta.value = text; items = await bp.call('runsheet:parse', { text }); show(); return; }
            items = await bp.call('runsheet:parse', { path: p });
            ta.value = items.map(i => (i.time ? i.time + '  ' : '') + i.name + (i.note && !i.note.startsWith(i.time) ? '\n    ' + i.note : '')).join('\n'); show();
          } catch (e) { toast('Couldn’t read that file: ' + e.message, 'warn'); }
        };
        const drop = h('div.rs-drop', null, UI.icon('upload', 18), h('span', null, 'Drop a Word or PDF run sheet here'));
        const box = body.parentNode;
        box.addEventListener('dragover', e => { if (![...e.dataTransfer.types].includes('Files')) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; box.classList.add('rs-over'); });
        box.addEventListener('dragleave', e => { if (!box.contains(e.relatedTarget)) box.classList.remove('rs-over'); });
        box.addEventListener('drop', async e => { e.preventDefault(); e.stopPropagation(); box.classList.remove('rs-over'); const [p] = Importer.pathsFromDrop(e); if (p) readFile(p); });
        const fileBtn = h('button.btn', { onclick: async () => { const [p] = await bp.call('dialog:open', { properties: ['openFile'], filters: [{ name: 'Run sheet', extensions: ['docx', 'pdf', 'txt', 'eml', 'md'] }] }); if (!p) return; return readFile(p); } }, 'Choose file…');
        body.append(drop, h('div.row-flex', null, fileBtn, h('span.muted', null, 'Each line becomes a section header. Existing sections with the same name are moved into this order.')), ta, preview);
        if (prefill) parse(); else show();
        UI.$('.modal-foot', body.parentNode) || null;
        const foot = h('div.modal-foot', null, h('button.btn', { onclick: () => close() }, 'Cancel'), h('button.btn.primary', { onclick: () => { RunSheet.apply(items.filter(i => !i.skip)); close(); } }, 'Build playlist'));
        body.parentNode.appendChild(foot);
      }, { wide: true });
    },
    apply(items) {
      if (!items.length) return;
      let pl = S.playlist();
      if (!pl) pl = P.create(S.defaultPlaylistName(), []);
      // Split the playlist into sections (pre-header items stay at the top).
      const sections = []; let cur = { header: null, items: [] };
      for (const e of pl.entries) { if (e.type === 'header') { sections.push(cur); cur = { header: e, items: [] }; } else cur.items.push(e); }
      sections.push(cur);
      const top = sections.shift();
      // Existing headings that match a run sheet line move there, with everything under them; the rest stay after, in their order
      const used = new Set(), ordered = [];
      const m = rsMatch(items, sections.map(s => s.header));
      let moved = 0;
      items.forEach((it, i) => {
        const match = m.has(i) ? sections[m.get(i)] : null;
        if (match) { used.add(match); moved++; if (it.note && !match.header.note) match.header.note = it.note; ordered.push(match); }
        else ordered.push({ header: S.newEntry('header', { name: it.name, note: it.note || '' }), items: [] });
      });
      for (const s of sections) if (!used.has(s)) ordered.push(s);
      pl.entries = [...top.items, ...ordered.flatMap(s => [s.header, ...s.items])];
      S.savePlaylist(pl); S.emit('playlist'); S.emit('grid');
      toast('Run sheet applied: ' + (moved ? moved + ' heading' + (moved === 1 ? '' : 's') + ' moved with their items, ' : '') + (items.length - moved) + ' new');
    }
  };

  // Wiring
  P.schedule = UI.coalesce(() => P.render());
  S.on('playlist', P.schedule);
  S.on('campus', P.schedule);
  S.on('reload', P.schedule);
  document.addEventListener('DOMContentLoaded', () => {
    const pick = $('#playlistPick');
    // Opens straight away; a double-click closes it again and renames the playlist instead.
    pick.addEventListener('click', e => { if (pick.querySelector('input') || e.detail > 1) return; if (picker) { P.closePicker(); return; } const r = pick.getBoundingClientRect(); P.switchMenu(r.left, r.bottom + 4); });
    pick.addEventListener('dblclick', e => { P.closePicker(); UI.closeMenu(); P.renameInline(); });
    pick.addEventListener('contextmenu', e => { e.preventDefault(); const pl = S.playlist(); if (pl) P.itemMenu(e.clientX, e.clientY, pl); });
    $('#playlistMenuBtn').addEventListener('click', e => { const r = e.target.getBoundingClientRect(); P.menu(r.left, r.bottom + 4); });
    // Drop a Word/text run sheet onto the playlist header bar = build sections from it.
    const head = $('.playlist-pane .pane-head');
    head.addEventListener('dragover', e => { e.preventDefault(); head.classList.add('drop-into'); });
    head.addEventListener('dragleave', () => head.classList.remove('drop-into'));
    head.addEventListener('drop', async e => {
      e.preventDefault(); head.classList.remove('drop-into');
      const [p] = (await Importer.dropPaths(e)); if (!p) return;
      if (!/\.(docx|pdf|txt|eml|md)$/i.test(p)) return toast('Drop a Word, PDF or text run sheet here to build sections.');
      const items = /\.pdf$/i.test(p) ? await bp.call('runsheet:parse', { text: await Importer.pdfText(p) }) : await bp.call('runsheet:parse', { path: p });
      RunSheet.open(items.map(i => (i.time ? i.time + '  ' : '') + i.name + (i.note && !i.note.startsWith(i.time) ? '\n    ' + i.note : '')).join('\n'));
    });
  });
})();
