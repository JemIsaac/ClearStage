// Library: reusable content only, sorted into folders. Drag items into a playlist.
(function () {
  const { h, $, $$, menu, ask, confirmBox, toast } = UI;
  const M = window.BPModel;
  const L = window.Library = { filter: 'all', text: '', open: {} };

  function matches(d) {
    if (L.filter === 'slides' && (d.type !== 'presentation' || d.isSong)) return false;
    if (L.filter === 'song' && !d.isSong) return false;
    if (['image', 'video', 'audio'].includes(L.filter) && !(d.type === 'media' && d.kind === L.filter)) return false;
    if (L.text) {
      const t = L.text.toLowerCase();
      if (!d.name.toLowerCase().includes(t) && !(d.slides || []).some(s => (s.elements || []).some(e => e.text && e.text.toLowerCase().includes(t)))) return false;
    }
    return true;
  }

  // While a name is being typed, redrawing would throw the text box away: wait until it's done.
  const clearDropMarks = () => { $$('#library .drop-into, #library .drop-in, #library .drop-before, #library .drop-after').forEach(x => x.classList.remove('drop-into', 'drop-in', 'drop-before', 'drop-after')); const b = $('#library'); if (b) b.classList.remove('drop-zone'); };
  document.addEventListener('dragend', clearDropMarks, true);
  document.addEventListener('drop', () => setTimeout(clearDropMarks, 0), true);
  document.addEventListener('dragleave', e => { if (!e.relatedTarget) clearDropMarks(); }, true);   // left the window
  // Redraw only when something shown has actually changed. Redrawing the same list under the mouse made the
  // hovered row flash every few seconds (each sync or Library-folder check asked for a redraw).
  const sigOf = () => { try { return JSON.stringify([S.campus, L.text, L.filter, L.open, [...L.picked], [...L.pickedF], L.sel, S.library.folders, Object.values(S.docs).filter(d => d.scope === 'library').map(d => [d.id, d.name, d.folderId, d.workspaces, d.type, d.kind, d.isSong, d.thumb, d.locked])]); } catch (e) { return Math.random(); } };
  L.render = (force) => {
    L.schedule.cancel();
    if (L.editing && L.editInput && L.editInput.isConnected) { L.renderLater = true; return; }
    L.editing = false;
    const sig = sigOf(), box = $('#library');
    if (force !== true && sig === L.lastSig && box && box.childElementCount) return;
    L.lastSig = sig;
    UI.keepScroll(box, L.renderInner);
  };
  L.renderInner = () => {
    const box = $('#library'); box.innerHTML = '';
    const libDocs = Object.values(S.docs).filter(d => d.scope === 'library' && S.docVisible(d));
    const folders = S.library.folders.filter(S.folderVisible);
    // Folders can hold folders: draw each top-level folder, then (when open) its folders and items, indented.
    const real = S.library.folders.filter(f => !f.type);
    const childrenOf = id => real.filter(f => f.parentId === id);
    const isTop = f => !f.parentId || !real.some(x => x.id === f.parentId) || L.loops(f);
    const itemsIn = f => libDocs.filter(d => d.folderId === f.id && matches(d)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const deepCount = (f, seen = new Set()) => { if (seen.has(f.id)) return 0; seen.add(f.id); return itemsIn(f).length + childrenOf(f.id).filter(S.folderVisible).reduce((n, c) => n + deepCount(c, seen), 0); };
    const drawFolder = (f, depth, seen, slot) => {
      if (!S.folderVisible(f) || seen.has(f.id)) return false; seen.add(f.id);
      const items = itemsIn(f), kids = childrenOf(f.id).filter(S.folderVisible), total = deepCount(f);
      const open = L.open[f.id] || (L.text && total);
      const isSel = (L.sel && L.sel.kind === 'folder' && L.sel.id === f.id && !L.picked.size) || L.pickedF.has(f.id);
      const fixed = f.locked;
      const row = h('div.row.folder' + (open ? '.open' : '') + (isSel ? '.sel' : '') + (f.builtin ? '.builtin' : '') + (f.locked ? '.locked' : ''), { 'data-fid': f.id, draggable: f.builtin || f.locked ? 'false' : 'true', style: { '--depth': depth }, title: f.locked ? 'Locked: you can add to it, but it and its items can’t be renamed or removed · right-click to unlock' : f.builtin ? 'Always here · drag another folder in to tidy up' : 'Click to open · drag onto another folder to put it inside' },
        h('span.caret' + (open ? '' : '.shut'), null, UI.icon('chev', 12)), h('span.fico', { style: { color: f.color || '' } }, UI.icon(open ? 'folderOpen' : 'folder', 15)), h('span.name', null, f.name),
        fixed ? h('span.lib-lock', { title: 'Locked — click to unlock', onclick: ev => { ev.stopPropagation(); L.setLock(f, false); } }, UI.icon('lock', 12)) : shareBadge(f.workspaces),
        h('span.count', null, total || ''));
      // One click opens/closes it; a quick second click (double-click) renames it right there
      row.addEventListener('mousedown', e => { if (e.shiftKey) e.preventDefault(); });
      row.addEventListener('click', e => {
        // Ctrl- or Shift-click picks the folder along with other folders and items (it doesn't open)
        if (e.ctrlKey || e.metaKey || e.shiftKey) {
          if (L.sel && L.sel.kind === 'folder' && !L.pickedF.size && !L.picked.size) L.pickedF.add(L.sel.id);
          if (L.pickedF.has(f.id)) L.pickedF.delete(f.id); else L.pickedF.add(f.id);
          L.sel = { kind: 'folder', id: f.id }; L.paintPicked(); return;
        }
        const now = Date.now(), lc = L._lastClick;
        L.sel = { kind: 'folder', id: f.id }; L.picked.clear(); L.pickedF.clear();
        if (lc && lc.id === f.id && now - lc.t < 420) { L._lastClick = null; L.open[f.id] = !L.open[f.id]; L.render(); L.renameFolder(freshF(f)); return; }
        L._lastClick = { id: f.id, t: now };
        L.open[f.id] = !L.open[f.id]; L.render();
        Grid.previewFolder(f.id);      // all its items in the slide area
      });
      row.addEventListener('dragstart', e => {
        e.stopPropagation(); e.dataTransfer.setData('application/x-bp-folder', f.id); e.dataTransfer.effectAllowed = 'move';
        if (L.pickedF.has(f.id) && pickCount() > 1) e.dataTransfer.setData('application/x-bp-sel', JSON.stringify(pickSel()));
      });
      row.addEventListener('contextmenu', e => {
        e.preventDefault();
        if (L.pickedF.has(f.id) && pickCount() > 1) return manyMenu(e.clientX, e.clientY);
        L.pickedF.clear(); L.picked.clear(); L.paintPicked(); folderMenu(freshF(f), e.clientX, e.clientY);
      });
      folderDrop(row, f, null, depth === 0 ? Object.assign({ open: !!open }, slot) : null);
      box.appendChild(row);
      if (!open) return true;
      for (const c of kids) drawFolder(c, depth + 1, seen);
      if (!items.length && !kids.length) { const ph = h('div.row.lib-item.muted.lib-drop', { style: { '--depth': depth } }, L.text ? 'Nothing matches' : 'Drop files or folders here'); ph.dataset.inf = f.id; folderDrop(ph, f, row); box.appendChild(ph); }
      for (const d of items) { const ir = itemRow(d); ir.style.setProperty('--depth', depth); ir.dataset.inf = f.id; folderDrop(ir, f, row); box.appendChild(ir); }
      return true;
    };
    const seen = new Set();
    // Items outside any folder can sit between folders: d.libAfter names the top-level row they follow ('^' = the top)
    const looseAll = libDocs.filter(d => !folders.some(f => f.id === d.folderId) && matches(d)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const placed = new Set();
    // A heading with text works like a folder: everything under it (until the next heading or divider) folds away. Dividers just divide.
    let shutUnder = null, headRow = null, headCount = 0;
    const closeHead = () => { if (headRow) { const c = headRow.querySelector('.count'); if (c) c.textContent = headCount ? String(headCount) : ''; } headRow = null; headCount = 0; shutUnder = null; };
    const putLoose = after => { if (L.text) return; for (const d of looseAll) if (!placed.has(d.id) && d.libAfter === after) { placed.add(d.id); if (headRow) headCount++; if (shutUnder) continue; const r = itemRow(d); if (headRow) r.classList.add('in-head'); placeDrop(r, { group: after }); box.appendChild(r); } };
    let prev = '^'; putLoose('^');
    for (const f of S.library.folders) {
      // Headings and dividers organise the list (hidden while searching)
      if (f.type) { if (!L.text && S.inWs(f.workspaces)) {
        closeHead();
        const isHead = !(f.type === 'divider' || !String(f.name || '').trim());
        const r = isHead ? headingRow(f) : dividerRow(f);
        if (isHead) { headRow = r; if (!L.headOpen.has(f.id)) shutUnder = f.id; }
        placeDrop(r, { before: prev, after: f.id }); box.appendChild(r); prev = f.id; putLoose(f.id); } continue; }
      if (!isTop(f)) continue;
      if (shutUnder && !L.text && S.folderVisible(f)) { headCount++; prev = f.id; putLoose(f.id); continue; }
      const before = box.children.length;
      if (drawFolder(f, 0, seen, { before: prev, after: f.id })) { if (headRow) { headCount++; for (let k = before; k < box.children.length; k++) box.children[k].classList.add('in-head'); } prev = f.id; putLoose(f.id); }
    }
    closeHead();
    // Folders kept for other workspaces are still in the Library folder in File Explorer: list them here too
    // (folded away), so what you see matches what's on disk.
    const elsewhere = real.filter(f => !S.folderVisible(f) && isTop(f) && !L.text);
    if (elsewhere.length) {
      const openO = !!L.open.__others;
      box.appendChild(h('div.row.lib-others' + (openO ? '.open' : ''), { title: 'Folders that are only shown in other workspaces', onclick: () => { L.open.__others = !openO; L.render(); } },
        h('span.caret' + (openO ? '' : '.shut'), null, UI.icon('chev', 12)), h('span.name', null, 'In other workspaces'), h('span.count', null, String(elsewhere.length))));
      if (openO) for (const f of elsewhere) {
        const names = (Array.isArray(f.workspaces) ? f.workspaces : []).map(id => (S.library.campuses.find(c => c.id === id) || {}).name).filter(Boolean);
        const r = h('div.row.folder.elsewhere', { title: 'Right-click to show it in this workspace too' },
          h('span.caret'), h('span.fico', { style: { color: f.color || '' } }, UI.icon('folder', 15)), h('span.name', null, f.name),
          h('span.lib-where', null, names.length ? 'Only in ' + names.join(', ') : 'Hidden here'));
        const showHere = () => { f.workspaces = Array.isArray(f.workspaces) ? [...new Set([...f.workspaces, S.campus])] : '*'; S.saveLibrary(); L.render(); toast('“' + f.name + '” now shows in this workspace too'); };
        r.addEventListener('click', showHere);
        r.addEventListener('contextmenu', e => { e.preventDefault(); menu(e.clientX, e.clientY, [{ label: 'This workspace too', onClick: showHere }, { label: 'All workspaces', onClick: () => { f.workspaces = '*'; S.saveLibrary(); L.render(); } }]); });
        box.appendChild(r);
      }
    }
    const loose = looseAll.filter(d => !placed.has(d.id));
    for (const d of loose) { const r = itemRow(d); placeDrop(r, { group: null }); box.appendChild(r); }
    if (!folders.length && !loose.length) box.appendChild(h('div.empty.lib-empty', null, UI.icon('folder', 22), h('div', null, 'Your library is empty'), h('div.muted.small', null, 'Drop files here, or use ⋯ to make a folder')));
  };

  // ---- Headings and dividers in the Library list ----
  const COLOURS = [['', 'Automatic'], ['#e0b04a', 'Gold'], ['#e0457b', 'Pink'], ['#f05a3c', 'Red'], ['#f5a623', 'Orange'], ['#22c55e', 'Green'], ['#20b2aa', 'Teal'], ['#3d7bfd', 'Blue'], ['#9b5de5', 'Purple'], ['#8a93a6', 'Grey']];
  const colourSub = (o, after) => COLOURS.map(([c, n]) => ({ label: n, swatch: c || null, checked: (o.color || '') === c, onClick: () => { if (c) o.color = c; else delete o.color; S.saveLibrary(); L.render(); after && after(); } }));
  // One kind of marker: with text it's a heading, without text it's a divider line
  const setMark = (f, v, raw) => { v = String(v || '').trim(); if (v && !raw) return UI.corrected(v, t => setMark(f, t, true)); f.type = v ? 'heading' : 'divider'; f.name = v; S.saveLibrary(); L.render(); };
  const editMark = row => { const f = S.library.folders.find(x => x.id === row.dataset.fid); if (f) inlineEdit(row, f.name || '', v => setMark(f, v), { blank: true }); };
  // Which headings are open (kept on this PC)
  L.headOpen = new Set((() => { try { return JSON.parse(localStorage.getItem('cs-lib-heads') || '[]'); } catch (e) { return []; } })());
  L.toggleHead = id => { if (L.headOpen.has(id)) L.headOpen.delete(id); else L.headOpen.add(id); try { localStorage.setItem('cs-lib-heads', JSON.stringify([...L.headOpen])); } catch (e) {} L.render(true); };
  function headingRow(f) {
    const open = L.headOpen.has(f.id);
    const row = h('div.row.lib-heading' + (open ? '.open' : ''), { 'data-fid': f.id, style: { '--hc': f.color || '#5b6b8c' }, title: 'Click to open or close · double-click to rename · right-click for more' },
      h('span.caret' + (open ? '' : '.shut'), null, UI.icon('chev', 12)), h('span.name', null, f.name), h('span.count'));
    row.addEventListener('click', e => {
      if (e.detail === 2) { L.toggleHead(f.id); editMark(row); return; }   // double-click renames (and undoes the first click's toggle)
      L.toggleHead(f.id);
    });
    row.addEventListener('contextmenu', e => { e.preventDefault(); menu(e.clientX, e.clientY, [
      { label: 'Rename', icon: 'pencil', onClick: () => editMark(row) },
      { label: 'Make divider', icon: 'minus', onClick: () => setMark(f, '') },
      { label: 'Colour', sub: colourSub(f) },
      { label: 'Move up', onClick: () => move(f, -1) }, { label: 'Move down', onClick: () => move(f, 1) },
      { sep: true }, { label: 'Remove heading', icon: 'trash', danger: true, onClick: () => removeMark(f) }]); });
    return row;
  }
  function dividerRow(f) {
    const row = h('div.row.lib-divider', { 'data-fid': f.id, title: 'Divider · double-click to add text and make it a heading' }, h('span.sepline'));
    row.addEventListener('dblclick', () => editMark(row));
    row.addEventListener('contextmenu', e => { e.preventDefault(); menu(e.clientX, e.clientY, [
      { label: 'Make heading…', icon: 'type', onClick: () => editMark(row) },
      { label: 'Move up', onClick: () => move(f, -1) }, { label: 'Move down', onClick: () => move(f, 1) },
      { sep: true }, { label: 'Remove divider', icon: 'trash', danger: true, onClick: () => removeMark(f) }]); });
    return row;
  }
  function removeMark(f) { S.library.folders = S.library.folders.filter(x => x !== f); S.saveLibrary(); L.render(); }
  L.addMark = type => {
    const f = { id: M.uid('f'), type: 'divider', name: '' };
    // goes just below the folder you last clicked, or at the end
    const at = L.sel && L.sel.kind === 'folder' ? S.library.folders.findIndex(x => x.id === L.sel.id) : -1;
    if (at >= 0) S.library.folders.splice(at + 1, 0, f); else S.library.folders.push(f);
    S.saveLibrary(); L.render();
    // Type a name for a heading, or just press Enter for a divider line
    requestAnimationFrame(() => { const row = document.querySelector('#library .row[data-fid="' + f.id + '"]'); if (row) editMark(row); });
  };

  // ---- Selecting Library items: click one, Shift-click for everything in between, Ctrl-click to add or remove one ----
  L.picked = new window.Set();
  L.pickedF = new window.Set();   // folders picked along with items (Ctrl- or Shift-click)
  const pickedDocs = () => [...L.picked].map(id => S.docs[id]).filter(Boolean);
  const pickedFolders = () => [...L.pickedF].map(id => S.library.folders.find(f => f.id === id)).filter(Boolean);
  const pickCount = () => pickedDocs().length + pickedFolders().length;
  const pickSel = () => ({ docs: pickedDocs().map(d => d.id), folders: pickedFolders().map(f => f.id) });
  const readSel = e => { try { const v = JSON.parse(e.dataTransfer.getData('application/x-bp-sel') || 'null'); return v && { docs: (v.docs || []).map(id => S.docs[id]).filter(Boolean), folders: (v.folders || []).map(id => S.library.folders.find(f => f.id === id)).filter(Boolean) }; } catch (er) { return null; } };
  L.paintPicked = () => { for (const r of $$('#grid .lib-row[data-doc]')) r.classList.toggle('sel', L.picked.has(r.dataset.doc)); for (const t of $$('#grid .lib-tile[data-doc]:not([data-index])')) t.classList.toggle('msel', L.picked.size > 1 && L.picked.has(t.dataset.doc)); for (const r of $$('#library .row.lib-item[data-did]')) r.classList.toggle('sel', L.picked.has(r.dataset.did)); for (const r of $$('#library .row.folder[data-fid]')) r.classList.toggle('sel', L.pickedF.has(r.dataset.fid)); };
  function pickItem(d, ev) {
    const rows = $$('#library .row.lib-item[data-did]').map(r => r.dataset.did);
    if (ev.ctrlKey || ev.metaKey) { if (L.picked.has(d.id)) L.picked.delete(d.id); else L.picked.add(d.id); L.anchor = d.id; }
    else if (ev.shiftKey && L.anchor && rows.includes(L.anchor)) { const a = rows.indexOf(L.anchor), b = rows.indexOf(d.id); L.picked = new window.Set(rows.slice(Math.min(a, b), Math.max(a, b) + 1)); }
    else { L.picked = new window.Set([d.id]); L.anchor = d.id; L.pickedF.clear(); }
    L.sel = L.picked.size ? { kind: 'item', id: d.id } : null;
    L.paintPicked();
  }
  function itemRow(d) {
    const row = h('div.row.lib-item' + (d.folderId && S.library.folders.some(f => f.id === d.folderId && S.folderVisible(f)) ? '.in-folder' : '.loose') + (L.picked.has(d.id) ? '.sel' : ''), { 'data-did': d.id, draggable: true, title: 'Drag into the playlist · double-click to add · Shift-click or Ctrl-click to pick several · F2 rename · Delete key removes' }, h('span.ico', null, Playlist.iconFor(d)), h('span.name', null, d.name), d.workspaces !== undefined ? shareBadge(d.workspaces) : null);
    row.addEventListener('dragstart', e => {
      const ids = L.picked.has(d.id) && L.picked.size > 1 ? pickedDocs().map(x => x.id) : [d.id];
      e.dataTransfer.setData('application/x-bp-doc', ids[0]); if (ids.length > 1) e.dataTransfer.setData('application/x-bp-docs', ids.join(','));
      e.dataTransfer.effectAllowed = 'copyMove'; Importer.drag = { kind: 'doc', docIds: ids };
      if (L.picked.has(d.id) && L.pickedF.size) e.dataTransfer.setData('application/x-bp-sel', JSON.stringify(pickSel()));
    });
    row.addEventListener('dblclick', e => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; S.insertDocs([S.docs[d.id] || d]); });
    row.addEventListener('mousedown', e => { if (e.shiftKey) e.preventDefault(); });   // no text highlighting on Shift-click
    row.addEventListener('click', e => {
      pickItem(d, e);
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (d.folderId && S.library.folders.some(f => f.id === d.folderId)) Grid.previewFolder(d.folderId, d.id); else Grid.preview(d);
    });
    row.addEventListener('contextmenu', e => { e.preventDefault(); d = S.docs[d.id] || d; if (!L.picked.has(d.id)) { L.picked = new window.Set([d.id]); L.anchor = d.id; L.pickedF.clear(); L.paintPicked(); } pickCount() > 1 ? manyMenu(e.clientX, e.clientY) : itemMenu(d, e.clientX, e.clientY); });
    return row;
  }

  // Anything dropped on a folder, or on a row inside it, goes into that folder (the folder row lights up).
  const freshF = f => S.library.folders.find(x => x.id === f.id) || f;
  function folderDrop(row, f0, headRow, slot) {
    const mark = headRow || row;
    row.addEventListener('dragover', e => {
      if (slot && edgeOver(row, e, slot)) return;   // top or bottom edge: goes between, not in
      e.preventDefault(); e.stopPropagation();
      if (mark.classList.contains('drop-into')) return;
      unmark(); mark.classList.add('drop-into');   // the whole folder lights up: its row and everything shown inside it
      $$('#library [data-inf="' + f0.id + '"]').forEach(x => x.classList.add('drop-in'));
    });
    // (no dragleave: moving between rows of the same folder used to switch the highlight off and on, so it flashed)
    row.addEventListener('drop', async e => {
      if (slot && edgeDrop(row, e, slot)) return;
      const f = freshF(f0);
      e.preventDefault(); e.stopPropagation(); unmark(); L.lastFolder = f.id;
      const sel = readSel(e);
      if (sel) { L.moveSel(sel, f.id); return; }
      const fid = e.dataTransfer.getData('application/x-bp-folder');
      if (fid) { L.moveFolderInto(fid, f.id); return; }
      const entryId = e.dataTransfer.getData('application/x-bp-entry');
      const docId = e.dataTransfer.getData('application/x-bp-doc');
      if (entryId) { const en = S.entry(entryId); const d = en && S.docs[en.docId]; if (d) { d.scope = 'library'; d.folderId = f.id; S.saveDoc(d); toast('Saved to ' + f.name); L.open[f.id] = true; L.render(); S.emit('playlist'); } return; }
      const many = (e.dataTransfer.getData('application/x-bp-docs') || '').split(',').filter(id => S.docs[id]);
      if (many.length > 1) { L.moveDocs(many.map(id => S.docs[id]), f.id); return; }
      if (docId && S.docs[docId]) { if (S.docs[docId].folderId !== f.id && L.lockedMsg(S.docs[docId])) return; S.docs[docId].folderId = f.id; S.saveDoc(S.docs[docId]); L.render(); return; }
      const paths = (await Importer.dropPaths(e));
      if (!paths.length) return;
      await L.importDropped(paths, f);
      L.open[f.id] = true; L.render();
    });
  }

  // ---- Putting an item between folders (outside any folder) ----
  // Drag a presentation onto the top or bottom edge of a closed folder (or onto a heading, divider or loose item):
  // a line shows where it goes. The middle of a folder still puts it inside.
  const isDocDrag = e => { const t = [...e.dataTransfer.types]; return t.includes('application/x-bp-doc') || t.includes('application/x-bp-docs') || t.includes('application/x-bp-entry'); };
  function zoneOf(row, e, slot) {
    if (slot.group !== undefined) return 'after';
    const r = row.getBoundingClientRect(), y = (e.clientY - r.top) / r.height;
    const z = y < 0.4 ? 'before' : y > 0.6 ? 'after' : 'into';
    return z === 'after' && slot.open ? 'into' : z;   // below an open folder is still inside it
  }
  const unmark = () => $$('#library .drop-before, #library .drop-after, #library .drop-into, #library .drop-in').forEach(x => x.classList.remove('drop-before', 'drop-after', 'drop-into', 'drop-in'));
  function edgeOver(row, e, slot) {
    if (!isDocDrag(e)) return false;
    const z = zoneOf(row, e, slot);
    if (z === 'into' && !slot.fixed) { if (row.classList.contains('drop-before') || row.classList.contains('drop-after')) unmark(); return false; }
    e.preventDefault(); e.stopPropagation(); unmark();
    row.classList.add(z === 'before' ? 'drop-before' : 'drop-after');
    return true;
  }
  function edgeDrop(row, e, slot) {
    if (!isDocDrag(e)) return false;
    const z = zoneOf(row, e, slot);
    if (z === 'into' && !slot.fixed) return false;
    e.preventDefault(); e.stopPropagation(); unmark();
    const after = slot.group !== undefined ? slot.group : z === 'before' ? slot.before : slot.after;
    const entryId = e.dataTransfer.getData('application/x-bp-entry');
    const many = (e.dataTransfer.getData('application/x-bp-docs') || '').split(',').filter(id => S.docs[id]);
    const one = e.dataTransfer.getData('application/x-bp-doc');
    let docs = [];
    if (entryId) { const en = S.entry(entryId); if (en && S.docs[en.docId]) docs = [S.docs[en.docId]]; }
    else if (many.length > 1) docs = many.map(id => S.docs[id]);
    else if (one && S.docs[one]) docs = [S.docs[one]];
    const sel = readSel(e);
    if (sel) for (const f of sel.folders) L.moveFolderInto(f.id, null);
    for (const d of docs) {
      if (d.folderId && L.lockedMsg(d)) return true;
      if (entryId && d.scope !== 'library' && d.workspaces === undefined) d.workspaces = [S.campus];
      d.scope = 'library'; d.folderId = null;
      if (after == null) delete d.libAfter; else d.libAfter = after;
      S.saveDoc(d);
    }
    if (docs.length) { L.render(); if (entryId) { toast('Saved to the Library'); S.emit('playlist'); } }
    return true;
  }
  // Headings, dividers and items outside folders: anything dropped on them goes beside them
  function placeDrop(row, slot) {
    slot = Object.assign({ fixed: true }, slot);
    row.addEventListener('dragover', e => { edgeOver(row, e, slot); });
    row.addEventListener('drop', e => { edgeDrop(row, e, slot); });
  }

  L.deleteDoc = async d => {
    if (L.lockedMsg(d)) return;
    const used = Object.values(S.playlists).filter(p => p.entries.some(e => e.docId === d.id));
    if (used.length) { if (!(await confirmBox('Used in playlists', `“${d.name}” is used in ${used.length} playlist(s). Keep it there but remove it from the Library?`, 'Remove from Library'))) return; d.scope = 'playlist'; S.saveDoc(d); }
    else { if (!(await confirmBox('Delete “' + d.name + '”?', 'It goes to the Recycle bin (Settings → Recycle bin) for 30 days, and leaves the Library folder in File Explorer.', 'Move to Recycle bin', true))) return; S.deleteDoc(d.id); }
    if (L.sel && L.sel.id === d.id) L.sel = null;
    if (Grid.previewDoc && Grid.previewDoc.id === d.id) Grid.closePreview();
    L.render();
  };

  // Dropping on empty space in the Library: into the last folder used (or the first one).
  document.addEventListener('DOMContentLoaded', () => {
    const box = $('#library');
    const target = () => { const fs = S.realFolders(); return fs.find(f => f.id === L.lastFolder) || fs.find(f => L.open[f.id]) || fs[0]; };
    // The whole-Library outline is only for things coming in (files, playlist items), not for moving Library items around
    const inner = t => t.includes('application/x-bp-sel') || t.includes('application/x-bp-folder') || (t.includes('application/x-bp-doc') && !t.includes('application/x-bp-entry'));
    box.addEventListener('dragover', e => {
      e.preventDefault(); $$('#library .drop-into, #library .drop-in, #library .drop-before, #library .drop-after').forEach(x => x.classList.remove('drop-into', 'drop-in', 'drop-before', 'drop-after'));
      const t = [...e.dataTransfer.types];
      box.classList.toggle('drop-out', inner(t) && !e.target.closest('.row'));   // Library items let go on empty space come out of their folder
      if (Importer.isFileDrag(t) || t.includes('application/x-bp-entry')) box.classList.add('drop-zone');
    });
    box.addEventListener('dragleave', e => { if (!box.contains(e.relatedTarget)) box.classList.remove('drop-zone', 'drop-out'); });
    box.addEventListener('drop', async e => {
      box.classList.remove('drop-zone', 'drop-out');
      const t = [...e.dataTransfer.types];
      if (inner(t)) {   // moving Library things: out of their folder, to the top level
        e.preventDefault();
        const sel = readSel(e);
        if (sel) return L.moveSel(sel, null);
        const fid0 = e.dataTransfer.getData('application/x-bp-folder');
        if (fid0) return L.moveFolderInto(fid0, null);
        const many = (e.dataTransfer.getData('application/x-bp-docs') || '').split(',').filter(id => S.docs[id]);
        const one = e.dataTransfer.getData('application/x-bp-doc');
        const docs = many.length > 1 ? many.map(id => S.docs[id]) : S.docs[one] ? [S.docs[one]] : [];
        return L.moveSel({ docs, folders: [] }, null);
      }
      const f = target() || null; // no folders yet: items sit loose in the library
      e.preventDefault();
      const entryId = e.dataTransfer.getData('application/x-bp-entry');
      const docId = e.dataTransfer.getData('application/x-bp-doc');
      const fid = f ? f.id : null;
      if (entryId) { const en = S.entry(entryId); const d = en && S.docs[en.docId]; if (d) { d.scope = 'library'; d.folderId = fid; if (!fid && d.workspaces === undefined) d.workspaces = [S.campus]; S.saveDoc(d); toast('Saved to ' + (f ? f.name : 'the Library')); } }
      else if (docId && S.docs[docId]) { S.docs[docId].folderId = fid; S.saveDoc(S.docs[docId]); }
      else { const paths = (await Importer.dropPaths(e)); if (!paths.length) return; await L.importDropped(paths, f, { area: true }); }
      if (f) L.open[f.id] = true; L.render(); S.emit('playlist');
    });
  });

  // ---- Files and whole folders dropped in from File Explorer (always copied in; the originals are never touched) ----
  // A dropped folder becomes a new Library folder with everything in it. Dropped onto an existing folder,
  // you choose: keep it as its own folder, or put what's inside into the folder you dropped it on.
  const askFolderDrop = (dir, into) => new Promise(resolve => {
    let picked = null;
    UI.modal('Add “' + dir.name + '”', body => {
      body.append(h('p', null, dir.files.length + ' file' + (dir.files.length === 1 ? '' : 's') + ' inside. Copies are made — nothing in File Explorer is moved or changed.'));
    }, { width: 460, onClose: () => resolve(picked), buttons: [
      { label: 'Cancel', onClick: close => close() },
      { label: 'Put them in “' + into.name + '”', onClick: close => { picked = 'spill'; close(); } },
      { label: 'Keep separate', primary: true, onClick: close => { picked = 'own'; close(); } }] });
  });
  L.newFolderNamed = (name, parentId) => {
    const base = String(name || 'NEW FOLDER').trim().toUpperCase() || 'NEW FOLDER';
    let n = 1, nm; do { nm = base + (n > 1 ? ' ' + n : ''); n++; } while (S.library.folders.some(x => x.name === nm && (x.parentId || null) === (parentId || null)));
    const f = Object.assign({ id: M.uid('f'), name: nm }, parentId ? { parentId } : {}); S.library.folders.push(f); S.saveLibrary(); return f;
  };
  // ---- Folders inside folders ----
  L.ancestors = f => { const out = [], seen = new Set([f.id]); let p = f; while (p && p.parentId && !seen.has(p.parentId)) { seen.add(p.parentId); p = S.library.folders.find(x => x.id === p.parentId); if (p) out.push(p); } return out; };
  L.loops = f => { const seen = new Set([f.id]); let p = f; while (p && p.parentId) { if (seen.has(p.parentId)) return true; seen.add(p.parentId); p = S.library.folders.find(x => x.id === p.parentId); } return false; };
  L.descendants = f => { const out = [], q = [f.id], seen = new Set(q); while (q.length) { const id = q.shift(); for (const c of S.library.folders) if (!c.type && c.parentId === id && !seen.has(c.id)) { seen.add(c.id); out.push(c); q.push(c.id); } } return out; };
  L.pathName = f => [...L.ancestors(f).reverse(), f].map(x => x.name).join(' › ');
  L.moveFolderInto = (id, parentId) => {
    const f = S.library.folders.find(x => x.id === id); if (!f || id === parentId) return;
    if (f.builtin) return toast('“' + f.name + '” always stays at the top level', 'warn');
    if (f.locked) return toast('“' + f.name + '” is locked — unlock it to move it', 'warn');
    if (parentId && L.descendants(f).some(x => x.id === parentId)) return toast('A folder can’t go inside one of its own folders', 'warn');
    if ((f.parentId || null) === (parentId || null)) return;
    if (parentId) f.parentId = parentId; else delete f.parentId;
    // Move it next to its new siblings so it lands in a sensible place in the list
    const a = S.library.folders; a.splice(a.indexOf(f), 1);
    const sib = [...a].reverse().find(x => !x.type && (x.parentId || null) === (parentId || null) && x.id !== f.id);
    a.splice(sib ? a.indexOf(sib) + 1 : a.length, 0, f);
    if (parentId) L.open[parentId] = true;
    S.saveLibrary(); L.render();
    const p = parentId && S.library.folders.find(x => x.id === parentId);
    toast(p ? 'Moved “' + f.name + '” into “' + p.name + '”' : 'Moved “' + f.name + '” to the top level');
  };
  // Files let go on empty Library space: into a new folder, or one you already have (picked from a list)
  const askFileDrop = files => new Promise(resolve => {
    const folders = S.realFolders().filter(S.folderVisible);
    const first = files[0].split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
    const last = folders.find(f => f.id === L.lastFolder) || folders[0];
    let mode = folders.length ? 'existing' : 'new', picked = null;
    const sel = h('select.input', null, ...folders.map(f => h('option', { value: f.id, selected: last && f.id === last.id }, f.name)), h('option', { value: '' }, '— Not in a folder —'));
    const name = h('input.input', { value: files.length === 1 ? first.toUpperCase() : 'NEW FOLDER', maxlength: 60 });
    const r1 = h('input', { type: 'radio', name: 'fdrop', checked: mode === 'existing', disabled: !folders.length });
    const r2 = h('input', { type: 'radio', name: 'fdrop', checked: mode === 'new' });
    const sync = () => { mode = r2.checked ? 'new' : 'existing'; sel.disabled = mode !== 'existing'; name.disabled = mode !== 'new'; };
    r1.onchange = sync; r2.onchange = sync; sel.onfocus = () => { r1.checked = true; sync(); }; name.onfocus = () => { r2.checked = true; sync(); };
    const go = close => { picked = mode === 'new' ? { name: name.value.trim() || 'NEW FOLDER' } : { folderId: sel.value || null }; close(); };
    UI.modal('Add ' + (files.length === 1 ? '“' + first + '”' : files.length + ' files') + ' to the Library', (body, close) => {
      body.append(
        h('label.drop-opt', null, r1, h('span', null, 'Add to a folder'), sel),
        h('label.drop-opt', null, r2, h('span', null, 'Make a new folder'), name),
        h('p.hint', null, 'Copies are made — the original files aren’t moved or changed.'));
      name.addEventListener('keydown', e => { if (e.key === 'Enter') go(close); });
      sync();
    }, { width: 480, noFocus: true, onClose: () => resolve(picked), buttons: [{ label: 'Cancel', onClick: c => c() }, { label: 'Add', primary: true, onClick: c => go(c) }] });
  });
  L.importDropped = async (paths, target, opts = {}) => {
    let list = []; try { list = await bp.call('paths:expand', paths); } catch (e) {}
    if (!list.length) list = paths.map(p => ({ dir: false, path: p }));
    const files = list.filter(x => !x.dir).map(x => x.path), dirs = list.filter(x => x.dir);
    if (files.length && opts.area) {
      const c = await askFileDrop(files);
      if (c) {
        let fid = c.folderId || null;
        if (c.name) { const nf = L.newFolderNamed(c.name); fid = nf.id; }
        if (fid) { L.open[fid] = true; L.lastFolder = fid; }
        L.render();
        await Importer.importPaths(files, { scope: 'library', folderId: fid });
        if (fid) Grid.previewFolder(fid);
      }
    } else if (files.length) await Importer.importPaths(files, { scope: 'library', folderId: target ? target.id : null });
    for (const d of dirs) {
      let into;
      if (target && !opts.area) { const c = await askFolderDrop(d, target); if (!c) continue; into = c === 'spill' ? target : null; }
      if (!into) { into = L.newFolderNamed(d.name); L.open[into.id] = true; L.render(); }
      if (d.files.length) await Importer.importPaths(d.files, { scope: 'library', folderId: into.id, progressTitle: 'Adding “' + d.name + '”' });
      toast(d.files.length ? 'Added “' + d.name + '” (' + d.files.length + ' file' + (d.files.length === 1 ? '' : 's') + ')' : '“' + into.name + '” made (the folder was empty)');
    }
    L.render();
  };

  // Small icon showing something is shared with other workspaces.
  function shareBadge(w) {
    if (S.library.campuses.length < 2 || w === undefined || w === null) return null; // older content (shared everywhere) gets no badge
    const names = w === '*' || w === undefined || w === null ? 'every workspace' : S.library.campuses.filter(c => w.includes(c.id)).map(c => c.name).join(', ');
    if (Array.isArray(w) && w.length < 2) return null;
    return h('span.share-badge', { title: 'Shared with ' + names }, UI.icon('layers', 12));
  }
  // Choose which workspaces can see a library item or folder.
  L.share = (obj, kind) => {
    const cs = S.library.campuses;
    const all = obj.workspaces === '*' || obj.workspaces === undefined || obj.workspaces === null;
    const sel = new Set(Array.isArray(obj.workspaces) ? obj.workspaces : cs.map(c => c.id));
    let every = all;
    UI.modal('Share “' + obj.name + '”', body => {
      body.appendChild(h('p.muted', null, kind === 'folder' ? 'Choose which workspaces can see this folder and everything in it.' : 'Choose which workspaces can see this in their Library.'));
      const boxes = [];
      for (const c of cs) {
        const cb = h('input', { type: 'checkbox', checked: every || sel.has(c.id) });
        cb.addEventListener('change', () => { cb.checked ? sel.add(c.id) : sel.delete(c.id); });
        boxes.push(cb);
        body.appendChild(h('label.check.share-ws', null, cb, h('span.ctx-swatch', { style: { background: c.color || '#4c7dff' } }, (c.name || '?')[0].toUpperCase()), h('span', null, c.name + (c.id === S.campus ? ' (this one)' : ''))));
      }
      const ev = h('input', { type: 'checkbox', checked: every });
      ev.addEventListener('change', () => { every = ev.checked; boxes.forEach(b => { b.disabled = every; if (every) b.checked = true; }); });
      boxes.forEach(b => b.disabled = every);
      body.appendChild(h('label.check', null, ev, h('span', null, 'Every workspace', h('span.field-hint', null, 'Including any you make later'))));
      body.appendChild(h('div.row-flex', null, h('span.grow'), h('button.btn', { onclick: () => UI.closeTopModal() }, 'Cancel'), h('button.btn.primary', { onclick: () => {
        if (!every && !sel.size) return toast('Pick at least one workspace', 'warn');
        obj.workspaces = every ? '*' : cs.filter(c => sel.has(c.id)).map(c => c.id);
        if (kind === 'folder') {
          // items inside now follow the folder
          for (const d of Object.values(S.docs)) if (d.scope === 'library' && d.folderId === obj.id && d.workspaces !== undefined) { delete d.workspaces; S.saveDoc(d); }
          S.saveLibrary();
        } else S.saveDoc(obj);
        UI.closeTopModal(); L.render();
        const n = every ? 'every workspace' : obj.workspaces.length + ' workspace' + (obj.workspaces.length === 1 ? '' : 's');
        toast('Shared with ' + n);
      } }, 'Save')));
    });
  };

  // ---- Full control of folders and items (also mirrored in the Library folder in File Explorer) ----
  // ---- Locks: a locked folder (and everything in it) can't be renamed or removed; adding still works ----
  L.folderOf = d => d && d.scope === 'library' && d.folderId ? S.library.folders.find(f => f.id === d.folderId) : null;
  L.lockedMsg = d => { const f = L.folderOf(d); if (f && f.locked) { toast('“' + f.name + '” is locked — unlock it to change what’s inside', 'warn'); return true; } return false; };
  L.setLock = (f, on) => { f.locked = !!on; S.saveLibrary(); L.render(); toast(on ? '“' + f.name + '” is locked' : '“' + f.name + '” is unlocked'); };

  // Rename right there in the list (no pop-up): type, Enter to keep, Esc to cancel
  function inlineEdit(row, value, save, opts = {}) {
    const nameEl = row && row.querySelector('.name, .sepline'); if (!nameEl) return;
    const input = h('input.inline-rename', { value });
    nameEl.replaceWith(input); row.draggable = false;
    L.editing = true; L.editInput = input;
    // Focus after this click has finished, so the click (or the redraw it causes) doesn't take focus away
    setTimeout(() => { input.focus(); input.select(); }, 0);
    let done = false;
    const finish = keep => { if (done) return; done = true; L.editing = false; L.renderLater = false; const v = input.value.trim(); if (keep && (v || opts.blank) && v !== value) save(v); else L.render(); };
    input.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') finish(true); if (ev.key === 'Escape') finish(false); });
    input.addEventListener('blur', () => { setTimeout(() => { if (document.activeElement !== input && input.isConnected) finish(true); else if (!input.isConnected) { L.editing = false; } }, 0); });
    for (const t of ['click', 'dblclick', 'mousedown']) input.addEventListener(t, ev => ev.stopPropagation());
  }
  L.renameFolder = f => {
    if (f.locked) return toast('“' + f.name + '” is locked — unlock it to rename it', 'warn');
    inlineEdit(document.querySelector('#library .row.folder[data-fid="' + f.id + '"]'), f.name, v => { f.name = v.toUpperCase(); S.saveLibrary(); L.render(); });
  };
  L.renameDoc = d => {
    if (L.lockedMsg(d)) return;
    const row = document.querySelector('#library .row.lib-item[data-did="' + d.id + '"]');
    const save = v => { d.name = v; S.saveDoc(d); L.render(); S.emit('playlist'); S.emit('grid'); };
    if (row) inlineEdit(row, d.name, save); else ask('Rename', d.name, { ok: 'Rename' }).then(v => { if (v && v.trim()) save(v.trim()); });
  };
  L.deleteFolder = async f => {
    if (f.locked) return toast('“' + f.name + '” is locked — unlock it to delete it', 'warn');
    const subs = L.descendants(f);
    if (subs.some(x => x.locked || x.builtin)) return toast('Something inside “' + f.name + '” is locked — unlock it first', 'warn');
    const ids = new Set([f.id, ...subs.map(x => x.id)]);
    const items = Object.values(S.docs).filter(d => d.scope === 'library' && ids.has(d.folderId));
    const used = items.filter(d => Object.values(S.playlists).some(p => p.entries.some(e => e.docId === d.id)));
    const msg = (items.length ? `Its ${items.length} item${items.length === 1 ? '' : 's'} go to the Recycle bin with it` + (used.length ? ` (${used.length} used in a playlist stay in that playlist)` : '') + '. ' : '') + 'The folder also leaves the Library folder in File Explorer. You can restore it from Settings → Recycle bin for 30 days.';
    if (!(await confirmBox('Delete “' + f.name + '”?', (subs.length ? 'The ' + subs.length + ' folder' + (subs.length === 1 ? '' : 's') + ' inside it go too. ' : '') + msg, 'Move to Recycle bin', true))) return;
    const binned = [];
    for (const d of items) { if (used.includes(d)) { d.scope = 'playlist'; delete d.folderId; S.saveDoc(d); } else { binned.push(d); S.deleteDoc(d.id, true); } }
    await S.binPut('folder', Object.assign({}, f, { __docs: binned, __subfolders: subs }), f.name);
    S.library.folders = S.library.folders.filter(x => !ids.has(x.id)); delete L.open[f.id]; if (L.sel && L.sel.id === f.id) L.sel = null;
    S.saveLibrary(); L.render(); toast('“' + f.name + '” moved to the Recycle bin');
  };
  L.reveal = async (kind, id) => { const r = await bp.call('libfolder:reveal', kind, id); if (r) toast(r, 'warn'); };
  // Delete / F2 act on the Library row you last clicked
  document.addEventListener('keydown', e => {
    if (Select.panel !== 'library' || !L.sel || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest && e.target.closest('input, textarea, [contenteditable], .modal-back')) return;
    if (e.key !== 'Delete' && e.key !== 'F2') return;
    const f = L.sel.kind === 'folder' && S.library.folders.find(x => x.id === L.sel.id), d = L.sel.kind === 'item' && S.docs[L.sel.id];
    if (!f && !d) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.key === 'F2') f ? L.renameFolder(f) : L.renameDoc(d);
    else if (pickCount() > 1) { const fs = pickedFolders(); (async () => { if (L.picked.size) await L.deleteDocs(pickedDocs()); for (const x of fs) await L.deleteFolder(x); L.pickedF.clear(); L.render(true); })(); }
    else f ? L.deleteFolder(f) : L.deleteDoc(d);
  }, true);

  function folderMenu(f, x, y) {
    menu(x, y, [
      ...ContextMenus.libraryItems(f.id),
      { sep: true },
      S.library.campuses.length > 1 ? { label: 'Share…', icon: 'layers', onClick: () => L.share(f, 'folder') } : null,
      f.builtin ? { label: 'Add background…', icon: 'image', onClick: () => Backgrounds.addToPlaylist() } : null,
      { label: 'New folder inside', icon: 'folder', onClick: () => { const n = L.newFolderNamed('NEW FOLDER', f.id); L.open[f.id] = true; L.render(); const r = $('#library .row.folder[data-fid="' + n.id + '"]'); if (r) L.renameFolder(n); } },
      f.builtin || f.locked ? null : { label: 'Move into', icon: 'folderOpen', sub: [
        ...(f.parentId ? [{ label: 'Top level', onClick: () => L.moveFolderInto(f.id, null) }, { sep: true }] : []),
        ...S.library.folders.filter(x => !x.type && x.id !== f.id && x.id !== f.parentId && !L.descendants(f).some(dd => dd.id === x.id) && S.folderVisible(x)).map(x => ({ label: L.pathName(x), onClick: () => L.moveFolderInto(f.id, x.id) })) ] },
      f.locked ? null : { label: 'Rename', icon: 'pencil', hint: 'F2', onClick: () => L.renameFolder(f) },
      { label: 'Colour', sub: colourSub(f) },
      { label: f.locked ? 'Unlock folder' : 'Lock folder', icon: 'lock', hint: f.locked ? '' : 'stops changes', onClick: () => L.setLock(f, !f.locked) },
      { label: 'Move up', onClick: () => move(f, -1) }, { label: 'Move down', onClick: () => move(f, 1) },
      { label: 'Show in folder', icon: 'folder', onClick: () => L.reveal('folder', f.id) },
      f.locked ? null : { sep: true },
      f.locked ? null : { label: 'Delete folder…', icon: 'trash', danger: true, hint: 'Del', onClick: () => L.deleteFolder(f) }
    ]);
  }
  function move(f, dir) {
    // Swap with the next folder at the same level (headings and dividers count at the top level)
    const a = S.library.folders, same = x => f.parentId ? (!x.type && x.parentId === f.parentId) : (x.type || !x.parentId);
    let j = a.indexOf(f) + dir; while (j >= 0 && j < a.length && !same(a[j])) j += dir;
    if (j < 0 || j >= a.length) return;
    const i = a.indexOf(f); [a[i], a[j]] = [a[j], a[i]]; S.saveLibrary(); L.render();
  }

  L.itemMenu = (d, x, y) => itemMenu(d, x, y);
  L.manyMenu = (x, y) => manyMenu(x, y);
  L.folderMenu = (f, x, y) => folderMenu(f, x, y);
  function itemMenu(d, x, y) {
    const lk = !!(L.folderOf(d) && L.folderOf(d).locked);
    menu(x, y, [
      { label: 'Add to playlist', onClick: () => S.insertDocs([d]) },
      { label: 'Edit', onClick: () => Editor.open(d.id) },
      S.library.campuses.length > 1 ? { label: 'Share…', icon: 'layers', onClick: () => L.share(d, 'item') } : null,
      lk ? { label: 'In a locked folder', icon: 'lock', disabled: true } : null,
      lk ? null : { label: 'Rename', icon: 'pencil', hint: 'F2', onClick: () => L.renameDoc(d) },
      lk ? null : { label: 'Move to folder', sub: [...S.library.folders.filter(S.folderVisible).map(f => ({ label: L.pathName(f), checked: d.folderId === f.id, onClick: () => { d.folderId = f.id; delete d.workspaces; S.saveDoc(d); L.open[f.id] = true; L.render(); } })), { sep: true }, { label: 'Not in a folder', checked: !d.folderId, onClick: () => { d.folderId = null; if (S.campus && d.workspaces === undefined) d.workspaces = [S.campus]; S.saveDoc(d); L.render(); } }] },
      lk ? null : { label: 'New folder with this', icon: 'folder', onClick: () => L.folderFromSel({ docs: [d], folders: [] }) },
      { label: 'Show in folder', icon: 'folder', onClick: () => L.reveal('item', d.id) },
      lk ? null : { label: 'Cut', hint: 'Ctrl X', onClick: () => Select.copyDocs([d], true) },
      { label: 'Copy', hint: 'Ctrl C', onClick: () => Select.copyDocs([d]) },
      { label: 'Copy linked', icon: 'link', title: 'Pasting into a playlist adds this Library item itself: edits change both', onClick: () => Select.copyDocs([d], false, true) },
      d.folderId && Select.clip ? { label: 'Paste into this folder (' + Select.clipLabel() + ')', hint: 'Ctrl V', onClick: () => Select.pasteToLibrary(d.folderId) } : null,
      d.type === 'media' && d.kind === 'image' && S.library.campuses.length ? { label: 'Set as logo', sub: S.library.campuses.map(c => ({ label: c.name, checked: c.logo === d.file, onClick: () => Grid.useAsLogo(c, d.file) })) } : null,
      { label: 'Duplicate', onClick: () => { S.saveDoc(S.cloneDoc(d, { name: d.name + ' copy' })); L.render(); } },
      lk ? null : { sep: true },
      lk ? null : { label: 'Delete…', icon: 'trash', danger: true, hint: 'Del', onClick: () => L.deleteDoc(d) }
    ].filter(Boolean));
  }

  // Right-click with several Library items picked
  function manyMenu(x, y) {
    const docs = pickedDocs(), n = docs.length, fs = pickedFolders(), all = n + fs.length;
    const locked = docs.filter(d => L.folderOf(d) && L.folderOf(d).locked);
    const sel = { docs, folders: fs };
    const outOf = docs.some(d => d.folderId) || fs.some(f => f.parentId);
    const head = [
      { label: 'New folder with ' + all + ' item' + (all === 1 ? '' : 's'), icon: 'folder', onClick: () => L.folderFromSel(sel) },
      outOf ? { label: 'Take out of folder', icon: 'folderOpen', onClick: () => L.moveSel(sel, null) } : null,
      { sep: true }];
    if (fs.length) return menu(x, y, [...head,
      { label: 'Move ' + all + ' into', sub: S.library.folders.filter(f => !f.type && S.folderVisible(f) && !fs.some(p => p.id === f.id || L.descendants(p).some(dd => dd.id === f.id))).map(f => ({ label: L.pathName(f), onClick: () => L.moveSel(sel, f.id) })) },
      { sep: true }, { label: 'Clear selection', onClick: () => { L.picked.clear(); L.pickedF.clear(); L.paintPicked(); } }].filter(Boolean));
    menu(x, y, [...head,
      { label: 'Add ' + n + ' to the playlist', onClick: () => S.insertDocs(docs) },
      { label: 'Move ' + n + ' to folder', sub: [...S.library.folders.filter(S.folderVisible).map(f => ({ label: L.pathName(f), onClick: () => L.moveDocs(docs, f.id) })), { sep: true }, { label: 'No folder', onClick: () => L.moveDocs(docs, null) }] },
      locked.length ? null : { label: 'Cut ' + n, hint: 'Ctrl X', onClick: () => Select.copyDocs(docs, true) },
      { label: 'Copy ' + n, hint: 'Ctrl C', onClick: () => Select.copyDocs(docs) },
      { label: 'Copy ' + n + ' linked', icon: 'link', onClick: () => Select.copyDocs(docs, false, true) },
      { sep: true },
      { label: 'Delete ' + n + ' from Library…', icon: 'trash', danger: true, hint: 'Del', disabled: locked.length === n, onClick: () => L.deleteDocs(docs) },
      { label: 'Clear selection', onClick: () => { L.picked.clear(); L.pickedF.clear(); L.paintPicked(); } }
    ].filter(Boolean));
  }
  L.moveDocs = (docs, folderId) => {
    let moved = 0;
    for (const d of docs) { if (L.folderOf(d) && L.folderOf(d).locked) continue; d.folderId = folderId; delete d.workspaces; S.saveDoc(d); moved++; }
    if (folderId) L.open[folderId] = true;
    L.render(); toast(moved + ' moved');
  };
  // Move picked items and folders into a folder (null = out of any folder, to the top level)
  L.moveSel = (sel, folderId) => {
    let n = 0;
    for (const f of sel.folders) { if (f.id === folderId || f.builtin || f.locked) continue; if (folderId && L.descendants(f).some(x => x.id === folderId)) continue; if ((f.parentId || null) !== (folderId || null)) { if (folderId) f.parentId = folderId; else delete f.parentId; n++; } }
    for (const d of sel.docs) {
      if ((d.folderId || null) === (folderId || null)) continue;
      if (L.folderOf(d) && L.folderOf(d).locked) continue;
      d.folderId = folderId || null; delete d.libAfter;
      if (folderId) delete d.workspaces; else if (S.campus && d.workspaces === undefined) d.workspaces = [S.campus];
      S.saveDoc(d); n++;
    }
    if (sel.folders.length) S.saveLibrary();
    if (folderId) L.open[folderId] = true;
    L.render(true);
    if (n) { const p = folderId && S.library.folders.find(x => x.id === folderId); toast(n + ' moved ' + (p ? 'into “' + p.name + '”' : 'out of the folder')); }
  };
  // New folder holding everything picked. It goes where they were, if they all shared a folder.
  L.folderFromSel = sel => {
    const parents = new window.Set([...sel.docs.map(d => d.folderId || null), ...sel.folders.map(f => f.parentId || null)]);
    const parent = parents.size === 1 ? [...parents][0] : null;
    const nf = L.newFolderNamed('NEW FOLDER', parent && S.library.folders.some(x => x.id === parent) ? parent : null);
    L.moveSel(sel, nf.id);
    L.picked.clear(); L.pickedF.clear(); L.open[nf.id] = true; L.render(true);
    L.renameFolder(nf);
  };
  L.deleteDocs = async docs => {
    const ok = docs.filter(d => !(L.folderOf(d) && L.folderOf(d).locked));
    if (!ok.length) return;
    const used = ok.filter(d => Object.values(S.playlists).some(p => p.entries.some(e => e.docId === d.id)));
    if (!(await confirmBox('Delete ' + ok.length + ' items from the Library?', 'They go to the Recycle bin for 30 days.' + (used.length ? ' ' + used.length + ' used in a playlist stay in that playlist.' : '') + (ok.length < docs.length ? ' Items in locked folders are left alone.' : ''), 'Move to Recycle bin', true))) return;
    for (const d of ok) { if (used.includes(d)) { d.scope = 'playlist'; delete d.folderId; S.saveDoc(d); } else S.deleteDoc(d.id); }
    L.picked.clear(); L.sel = null; L.render(); S.emit('playlist');
    toast(ok.length + ' moved to the Recycle bin', '', { label: 'Undo', fn: () => History.doUndo() });
  };
  L.menu = (x, y) => ContextMenus.libraryArea(x, y);

  L.schedule = UI.coalesce(() => L.render());
  S.on('library', L.schedule); S.on('campus', L.schedule); S.on('reload', L.schedule);
  document.addEventListener('DOMContentLoaded', () => {
    $('#libMenuBtn').addEventListener('click', e => { const r = e.target.getBoundingClientRect(); L.menu(r.left, r.bottom + 4); });
  });
})();
