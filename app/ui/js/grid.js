// Centre grid: thumbnails for every item in the selected section. Click a slide to put it live.
(function () {
  const { h, $, menu, toast } = UI;
  const G = window.Grid = { previewDoc: null };
  const stageCache = new Map(); let renderGen = 0;
  const io = new IntersectionObserver(entries => {
    for (const en of entries) if (en.isIntersecting) { const el = en.target; io.unobserve(el); el.__draw && el.__draw(); }
  }, { root: null, rootMargin: '300px' });

  // Peek at a Library item in the slide area. Any other selection (playlist item, playlist switch,
  // workspace change, Esc, adding it) goes straight back to the playlist.
  const selKey = () => (S.playlistId || '') + '|' + (S.selEntryId || '') + '|' + (S.campus || '');
  G.preview = (doc, fromFolder) => { G.backFolderId = fromFolder || null; G.previewFolderId = null; G.previewDoc = doc; G.previewKey = selKey(); G.render(); };
  // A whole Library folder in the slide area: every item, ready to drag into the playlist or edit
  // open: an item in it to open up (and scroll to)
  G.previewFolder = (fid, open) => { if (G.previewFolderId !== fid || open) G.openTiles = new Set(); G.previewDoc = null; G.previewFolderId = fid; G.previewKey = selKey(); if (open) { G.openTiles.add(open); G.scrollTo = open; } G.render(); };
  G.openTiles = new Set();
  G.peeking = () => !!(G.previewDoc || G.previewFolderId);
  // Double-click the name above the slides: renames the section heading (or the playlist when there's no section)
  G.renameTitle = (el, header) => {
    const pl = S.playlist(); if (!pl) return;
    const was = header ? header.name : pl.name;
    const input = h('input.inline-rename.title-rename', { value: was });
    el.replaceWith(input); input.focus(); input.select();
    let done = false;
    const finish = save => {
      if (done) return; done = true;
      const v = input.value.trim();
      if (save && v && v !== was) { if (header) header.name = v; else pl.name = v; S.savePlaylist(pl); S.emit('playlist'); }
      G.render();
    };
    input.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') finish(true); if (ev.key === 'Escape') finish(false); });
    input.addEventListener('blur', () => finish(true));
  };
  // "Library › SONGS › CHRISTMAS" above the slide area; each part opens that folder
  G.crumbs = (f, docName) => {
    const chain = window.Library && Library.ancestors ? [...Library.ancestors(f).reverse(), f] : [f];
    const box = h('span.crumbs', null, h('button.crumb', { title: 'Close the Library view', onclick: G.closePreview }, 'Library'));
    chain.forEach((x, i) => {
      box.append(h('span.crumb-sep', null, '›'));
      const last = i === chain.length - 1 && !docName;
      box.append(last ? h('span.crumb.here', null, UI.icon('folderOpen', 14), x.name) : h('button.crumb', { onclick: () => { if (window.Library) { Library.open[x.id] = true; Library.render(); } G.previewFolder(x.id); } }, UI.icon('folder', 14), x.name));
    });
    if (docName) box.append(h('span.crumb-sep', null, '›'), h('span.crumb.here', null, docName));
    return box;
  };
  G.closePreview = () => { if (!G.peeking()) return false; G.previewDoc = null; G.previewFolderId = null; G.render(); return true; };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && G.peeking() && !document.querySelector('.modal-bg, .modal, .menu')) { G.closePreview(); } });

  function footerFor(doc, slides, i) {
    if (!doc.ccli || !(i === 0 || i === slides.length - 1)) return '';
    return BPRender.ccliFooter(doc, S.library.ccliLicence);
  }
  G.footerFor = footerFor;

  // ---- Sound + length badges for videos and music ----
  // Length and "has sound" are worked out once per file (by loading it silently) and remembered.
  const probeCache = (() => { try { return JSON.parse(localStorage.getItem('bp.mediaInfo') || '{}'); } catch (e) { return {}; } })();
  const probeQueue = []; let probing = false;
  const saveProbe = () => { try { localStorage.setItem('bp.mediaInfo', JSON.stringify(probeCache)); } catch (e) {} };
  G.probe = (file, kind) => new Promise(resolve => {
    if (probeCache[file]) return resolve(probeCache[file]);
    probeQueue.push({ file, kind, resolve }); nextProbe();
  });
  function nextProbe() {
    if (probing || !probeQueue.length) return;
    probing = true;
    const { file, kind, resolve } = probeQueue.shift();
    const el = document.createElement(kind === 'audio' ? 'audio' : 'video');
    el.muted = true; el.volume = 0; el.preload = 'auto'; el.src = S.mediaUrl(file);
    let done = false;
    const finish = info => {
      if (done) return; done = true;
      try { el.pause(); el.removeAttribute('src'); el.load(); } catch (e) {}
      if (info) { probeCache[file] = info; saveProbe(); }
      probing = false; resolve(info || { dur: 0, audio: null }); setTimeout(nextProbe, 50);
    };
    el.addEventListener('loadedmetadata', () => {
      const dur = isFinite(el.duration) ? el.duration : 0;
      if (kind === 'audio') return finish({ dur, audio: true });
      el.play().catch(() => {});
      setTimeout(() => {
        let audio = null;
        try { if (el.webkitAudioDecodedByteCount !== undefined) audio = el.webkitAudioDecodedByteCount > 0; } catch (e) {}
        try { if (!audio && el.captureStream) { const n = el.captureStream().getAudioTracks().length; audio = audio || n > 0; } } catch (e) {}
        finish({ dur, audio });
      }, 900);
    }, { once: true });
    el.addEventListener('error', () => finish(null), { once: true });
    setTimeout(() => finish(null), 12000);
  }
  const videoOf = slide => {
    if (!slide) return null;
    const el = (slide.elements || []).find(e => e.kind === 'video' && e.src);
    if (el) return { file: el.src, muted: !!el.muted, bg: false };
    const bg = slide.background;
    if (bg && bg.media && (bg.kind === 'video' || /\.(mp4|mov|webm|m4v|mkv|avi|wmv)$/i.test(bg.media))) return { file: bg.media, muted: true, bg: true };
    return null;
  };
  function mediaBadges(doc, slide) {
    let file, kind, playsSound;
    if (doc.type === 'media' && (doc.kind === 'video' || doc.kind === 'audio')) { file = doc.file; kind = doc.kind; playsSound = (doc.volume === undefined || doc.volume > 0); }
    else { const v = videoOf(slide); if (!v) return null; file = v.file; kind = 'video'; playsSound = !v.muted; }
    const wrap = h('span.badges');
    const paint = info => {
      wrap.innerHTML = '';
      if (kind === 'video' && doc.type !== 'media') wrap.appendChild(h('span.tag.ic', { title: 'This slide has a video' }, UI.icon('film', 12)));
      if (info.audio && playsSound) wrap.appendChild(h('span.tag.ic.snd', { title: 'Has sound' }, UI.icon('volume', 12)));
      else if (info.audio && !playsSound) wrap.appendChild(h('span.tag.ic', { title: 'Has sound, but it is muted for this item' }, UI.icon('mute', 12)));
      else if (info.audio === false && kind === 'video') wrap.appendChild(h('span.tag.ic', { title: 'No sound in this video' }, UI.icon('mute', 12)));
      if (info.dur) wrap.appendChild(h('span.tag.dur', { title: 'Length' }, UI.fmtTime(info.dur)));
    };
    const known = probeCache[file] || (doc.type === 'media' && doc.duration && doc.hasAudio !== undefined ? { dur: doc.duration, audio: doc.hasAudio } : null);
    if (known) paint(known);
    else {
      if (doc.type === 'media' && doc.duration) paint({ dur: doc.duration, audio: null });
      G.probe(file, kind).then(info => {
        paint({ dur: info.dur || doc.duration, audio: info.audio });
        if (doc.type === 'media' && info.dur && (doc.hasAudio !== info.audio || !doc.duration)) { doc.duration = doc.duration || info.dur; doc.hasAudio = info.audio; S.saveDoc(doc, { quiet: true }); }
      });
    }
    return wrap;
  }

  // Only what changes how slides look (themes, logo, CCLI number) - not every Library change - redraws thumbnails,
  // so folders opening, locks, syncing etc. never make the pictures flash.
  let lookAt = -1, lookSig = '';
  function libLook() {
    if (lookAt === S.library.modified) return lookSig;
    lookAt = S.library.modified;
    const sig = JSON.stringify([S.library.themes, S.library.logo, S.library.ccliLicence]);
    let h = 0; for (let k = 0; k < sig.length; k++) h = (h * 31 + sig.charCodeAt(k)) | 0;
    return (lookSig = String(h));
  }
  function thumb(doc, entryId, slide, i, slides) {
    const isLive = S.live && S.live.docId === doc.id && S.live.index === i && (!entryId || S.live.entryId === entryId);
    const group = slide.groupId && (doc.groups || []).find(g => g.id === slide.groupId);
    const box = h('div.thumb-img');
    const card = h('div.thumb' + (isLive ? '.live' : ''), { draggable: !!entryId, style: group ? { '--gc': group.color } : null, dataset: { entry: entryId || '', doc: doc.id, index: i } },
      box,
      h('div.thumb-meta', null,
        h('span.num', null, i + 1),
        group ? h('span.grp', null, group.name) : (Music.isPlaylist(doc) ? h('span.grp.plain', null, 'playlist · ' + (doc.tracks || []).filter(t => !t.off).length + ' songs') : doc.type === 'media' ? h('span.grp.plain', null, doc.kind) : null),
        h('span.flex'),
        mediaBadges(doc, slide),
        slide.hasAnimations ? h('span.tag.ic', { title: 'This PowerPoint slide had animations' }, UI.icon('sparkle', 12)) : null,
        (slide.autoAdvance || (doc.type === 'media' && doc.seconds)) ? h('span.tag.ic', { title: 'Auto-advance' }, UI.icon('autoplay', 12), ' ' + (slide.autoAdvance || doc.seconds) + 's') : null,

        slide.notes ? h('span.tag.ic', { title: slide.notes }, UI.icon('note', 12)) : null));
    // Looping videos (and music) get a loop badge on the picture
    const loopSrc = doc.type === 'media' ? (doc.kind !== 'image' && !Music.isPlaylist(doc) && (doc.loop || doc.end === 'loop') ? doc : null) : (slide.elements || []).find(e => e.kind === 'video' && e.loop);
    if (loopSrc) card.appendChild(h('div.loop-badge', { title: loopSrc.loopMode === 'soft' ? 'Loops (soft: fades out and back in)' : 'Loops' }, UI.icon('loop', 13), loopSrc.loopMode === 'soft' ? h('span', null, 'soft') : null));
    // Re-use the drawing from the last redraw when nothing about this slide changed: no blank flash.
    const footer = footerFor(doc, slides, i);
    const key = doc.id + '|' + (doc.modified || 0) + '|' + (slide.id || '') + '|' + i + '|' + (footer || '') + '|' + libLook() + '|' + (doc.file || '');
    const hit = stageCache.get(key);
    if (hit && hit.gen !== renderGen) {
      hit.gen = renderGen; stageCache.delete(key); stageCache.set(key, hit);
      BPRender.adopt(box, hit.stage);
    } else {
      box.__draw = () => {
        BPRender.render(box, { slide: doc.type === 'media' ? null : slide, doc: doc.type === 'media' ? doc : null, footer }, { mediaUrl: S.mediaUrl, thumbUrl: S.thumbUrl });
        if (box.__stage) { stageCache.set(key, { stage: box.__stage, gen: renderGen }); if (stageCache.size > 400) stageCache.delete(stageCache.keys().next().value); }
      };
      io.observe(box);
    }
    card.addEventListener('click', ev => { if (Select.clickSlide(doc, i, ev, entryId)) return; Live.goLive(entryId, doc.id, i); });
    card.addEventListener('dblclick', () => Music.isPlaylist(doc) ? Music.open(doc.id) : Editor.open(doc.id, { slideIndex: i }));
    if (Music.isPlaylist(doc)) { card.title = 'Click to play · double-click to see the whole playlist'; card.appendChild(h('div.mp-now', { dataset: { mpNow: doc.id }, hidden: true })); }
    card.addEventListener('contextmenu', e => { e.preventDefault(); if (Select.multiSlides() && (Select.slideSelected(doc.id, i) || (entryId && Select.mediaPicked.has(entryId)))) return Select.slideMenu(e.clientX, e.clientY); slideMenu(doc, entryId, slide, i, e.clientX, e.clientY); });
    if (entryId && doc.type === 'media') {
      // A photo/video item: drag it onto a presentation to add it as a slide.
      card.addEventListener('dragstart', e => { const b = Select.dragBundle(doc.id, i, entryId); if (b) { e.dataTransfer.setData('application/x-bp-slide', doc.id + ':0'); e.dataTransfer.effectAllowed = 'move'; Importer.drag = b; G.dragCount(e, b.n); return; } e.dataTransfer.setData('application/x-bp-entry', entryId); e.dataTransfer.effectAllowed = 'move'; Importer.drag = { kind: 'entry', docIds: [doc.id], entryIds: [entryId] }; });
    }
    if (!entryId && doc.scope === 'library') {
      // Looking at a Library item: drag any of its pictures/slides into the playlist to add the item
      card.draggable = true;
      card.addEventListener('dragstart', e => { e.dataTransfer.setData('application/x-bp-doc', doc.id); e.dataTransfer.effectAllowed = 'copy'; Importer.drag = { kind: 'doc', docIds: [doc.id] }; });
      card.addEventListener('dragend', () => { Importer.drag = null; });
    }
    if (entryId && doc.type !== 'media') {
      card.addEventListener('dragstart', e => { e.dataTransfer.setData('application/x-bp-slide', doc.id + ':' + i); e.dataTransfer.effectAllowed = 'move'; Importer.drag = Select.dragBundle(doc.id, i, null) || { kind: 'slide', docId: doc.id, index: i }; if (Importer.drag.kind === 'slides') G.dragCount(e, Importer.drag.n); });
      card.addEventListener('dragend', () => clearSlideMarks());
    }
    return card;
  }

  // ---- Transitions: per slide, per item, or the default from Settings ----
  G.TRANSITIONS = [
    ['Default', null], ['None', { type: 'cut' }],
    ['Quick dissolve', { type: 'dissolve', duration: 0.25 }], ['Dissolve', { type: 'dissolve', duration: 0.5 }],
    ['Slow dissolve', { type: 'dissolve', duration: 1 }], ['Very slow dissolve', { type: 'dissolve', duration: 2 }]
  ];
  const trNorm = t => !t ? null : typeof t === 'string' ? { type: t, duration: t === 'cut' ? undefined : 0.5 } : t;
  G.trSame = (a, b) => { a = trNorm(a); b = trNorm(b); if (!a || !b) return !a && !b; return a.type === b.type && (a.type === 'cut' || (a.duration || 0.5) === (b.duration || 0.5)); };
  G.trLabel = t => { const f = G.TRANSITIONS.find(x => G.trSame(x[1], t)); return f ? f[0] : 'Custom'; };
  G.trSub = (current, apply) => G.TRANSITIONS.map(([l, v]) => ({ label: (G.trSame(current, v) ? '✓ ' : '') + l, onClick: () => apply(v ? Object.assign({}, v) : null) }));
  // Set an item's transition (clears per-slide overrides so the whole item matches).
  G.setItemTransition = (doc, t) => { doc.transition = t; if (doc.slides) doc.slides.forEach(s => { s.transition = null; }); S.saveDoc(doc); S.emit('grid'); UI.toast('Transition: ' + G.trLabel(t) + ' for “' + doc.name + '”'); };
  G.setSectionTransition = (entryId, t) => {
    const sec = S.sectionOf(entryId); if (!sec) return;
    const docs = sec.entries.filter(e => e.type === 'doc').map(e => S.docs[e.docId]).filter(Boolean);
    docs.forEach(d => { d.transition = t; if (d.slides) d.slides.forEach(s => { s.transition = null; }); S.saveDoc(d); });
    S.emit('grid'); UI.toast('Transition: ' + G.trLabel(t) + ' for ' + docs.length + ' item(s)');
  };

  // A Library item as one tile: its first slide (or the picture / video) with its name underneath.
  // Presentations look like a little stack of slides; click to open it up right there and see every slide.
  // idx: which slide this tile shows (items in a folder show every slide on their own line; each tile acts for the whole item)
  function itemTile(doc, folderId, idx) {
    const slides = S.slidesOf(doc), rowMode = idx != null; idx = idx || 0; const first = slides[idx];
    const multi = !rowMode && doc.type !== 'media' && slides.length > 1;
    const box = h('div.thumb-img');
    const n = doc.type === 'media' ? doc.kind : slides.length + ' slide' + (slides.length === 1 ? '' : 's');
    const card = h('div.thumb.lib-tile' + (multi ? '.stack' : '') + (G.openTiles.has(doc.id) ? '.open' : ''), { draggable: true, title: doc.name + ' · click to ' + (doc.type === 'media' ? 'select' : 'see its slides') + ', double-click to edit, drag into the playlist to add it', dataset: { doc: doc.id } },
      box, rowMode ? h('div.thumb-meta', null, h('span.lt-n', null, doc.type === 'media' ? doc.kind : String(idx + 1)), first && first.label ? h('span.lt-name.muted', null, first.label) : null)
        : h('div.thumb-meta', null, h('span.lt-ico', null, Playlist.iconFor(doc)), h('span.lt-name', null, doc.name), h('span.flex'), h('span.lt-n', null, multi ? h('span.lt-stack', null, UI.icon('layers', 11), ' ' + n) : n)));
    if (rowMode) card.dataset.index = idx;
    if (first || doc.type === 'media') drawCached(box, doc, doc.type === 'media' ? null : first, idx, slides, 'tile');
    else box.append(h('div.lt-empty', null, 'Empty'));
    // One thing open/selected at a time. Pictures and videos are just selected (no band); presentations open up.
    card.addEventListener('mousedown', e => { if (e.shiftKey) e.preventDefault(); });
    card.addEventListener('click', ev => {
      // Ctrl-click adds or removes one, Shift-click picks everything in between (same picks as the Library list)
      const L = window.Library;
      // A slide in a folder's list acts like any other slide: Ctrl / Shift picks slides, not the whole item
      if (rowMode && doc.type !== 'media') {
        if (L) { L.picked = new window.Set(); L.pickedF && L.pickedF.clear(); L.paintPicked(); }
        if (Select.clickSlide(doc, idx, ev, null)) return;
        Select.slides = { docId: doc.id, idx: new window.Set([idx]), anchor: idx, focus: idx }; Select.panel = 'grid'; Select.paintSlides();
        if (L) { L.anchor = doc.id; L.sel = { kind: 'item', id: doc.id }; }
        Grid.selDoc = doc; return;
      }
      if (L && (ev.ctrlKey || ev.metaKey || ev.shiftKey)) {
        const ids = [...new window.Set([...document.querySelectorAll('#grid .lib-tile[data-doc]')].map(t => t.dataset.doc))];
        if (ev.shiftKey && L.anchor && ids.includes(L.anchor)) { const a = ids.indexOf(L.anchor), b = ids.indexOf(doc.id); L.picked = new window.Set(ids.slice(Math.min(a, b), Math.max(a, b) + 1)); }
        else { if (!L.picked.size && G.selDoc) L.picked.add(G.selDoc.id); L.picked.has(doc.id) ? L.picked.delete(doc.id) : L.picked.add(doc.id); L.anchor = doc.id; }
        L.sel = { kind: 'item', id: doc.id }; Select.panel = 'library'; L.paintPicked(); return;
      }
      if (L) { L.picked = new window.Set([doc.id]); L.anchor = doc.id; L.sel = { kind: 'item', id: doc.id }; Select.panel = 'library'; L.paintPicked(); }
      const was = G.openTiles.has(doc.id);
      G.openTiles = new Set(was ? [] : [doc.id]);
      // Pictures, videos and one-slide items are just selected: opening a band would only show the same picture again
      if (rowMode || doc.type === 'media' || S.slidesOf(doc).length <= 1) { G.openTiles = new Set(); document.querySelectorAll('#grid .lib-row.sel').forEach(r => r.classList.remove('sel')); const rw = card.closest('.lib-row'); if (rw && !was) rw.classList.add('sel'); document.querySelectorAll('#grid .lib-tile.open').forEach(t => t.classList.remove('open')); if (!was) card.classList.add('open'); Grid.selDoc = was ? null : doc; return; }
      G.render();
    });
    card.addEventListener('dblclick', ev => { ev.stopPropagation(); Editor.open(doc.id, rowMode ? { slideIndex: idx } : undefined); });
    card.addEventListener('dragstart', e => { const L = window.Library; const ids = L && L.picked.has(doc.id) && L.picked.size > 1 ? [...L.picked].filter(id => S.docs[id]) : [doc.id]; e.dataTransfer.setData('application/x-bp-doc', ids[0]); if (ids.length > 1) e.dataTransfer.setData('application/x-bp-docs', ids.join(',')); e.dataTransfer.effectAllowed = 'copy'; Importer.drag = { kind: 'doc', docIds: ids }; card.classList.add('dragging'); });
    card.addEventListener('dragend', () => { Importer.drag = null; card.classList.remove('dragging'); });
    // Drop Library items on this one, like in a playlist: middle merges (photos/videos), sides make one presentation
    const zoneAt = e => { const r = card.getBoundingClientRect(), x = (e.clientX - r.left) / r.width; return x < 0.28 ? 'before' : x > 0.72 ? 'after' : 'merge'; };
    const clearZ = () => card.classList.remove('merge-x', 'drop-before-x', 'drop-after-x', 'no-drop');
    card.addEventListener('dragover', e => {
      let z = zoneAt(e);
      if (z === 'merge' && !Importer.libDropOk(e, doc, 'merge')) z = 'after';   // can't layer: middle adds it as slides instead
      if (!Importer.libDropOk(e, doc, z)) { clearZ(); if (Importer.drag && Importer.drag.kind === 'doc' && !(Importer.drag.docIds || []).includes(doc.id)) { card.classList.add('no-drop'); card.dataset.why = Importer.libDropWhy(doc); if (!card.__logged) { card.__logged = 1; bp.call('log', 'folder drop refused', doc.name, doc.type, doc.kind || '', doc.scope, card.dataset.why).catch(() => {}); } } return; }
      card.classList.remove('no-drop');
      e.preventDefault(); e.stopPropagation();   // (no dropEffect: Library drags are 'copy', and a mismatch blocks the drop)
      document.querySelectorAll('#grid .lib-tile.merge-x, #grid .lib-tile.drop-before-x, #grid .lib-tile.drop-after-x').forEach(t => t !== card && t.classList.remove('merge-x', 'drop-before-x', 'drop-after-x'));
      card.classList.toggle('merge-x', z === 'merge'); card.classList.toggle('drop-before-x', z === 'before'); card.classList.toggle('drop-after-x', z === 'after');
    });
    card.addEventListener('dragleave', e => { if (!card.contains(e.relatedTarget)) clearZ(); });
    card.addEventListener('drop', e => {
      const z = card.classList.contains('merge-x') ? 'merge' : card.classList.contains('drop-before-x') ? 'before' : card.classList.contains('drop-after-x') ? 'after' : null;
      clearZ(); if (!z) return;
      e.preventDefault(); e.stopPropagation();
      Importer.libDrop(doc, z, card.dataset.index != null ? +card.dataset.index : (z === 'before' ? 0 : S.slidesOf(doc).length - 1));
    });
    card.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); if (rowMode && Select.multiSlides() && Select.slideSelected(doc.id, idx)) return Select.slideMenu(e.clientX, e.clientY); if (Library.picked.size > 1 && Library.picked.has(doc.id)) return Library.manyMenu(e.clientX, e.clientY); if (Library.itemMenu) Library.itemMenu(doc, e.clientX, e.clientY); });
    if (window.Library && Library.picked.size > 1 && Library.picked.has(doc.id)) card.classList.add('msel');
    return card;
  }
  // An opened item: a full-width band right under its tile with every slide (double-click a slide to edit it)
  function openBand(doc) {
    const slides = S.slidesOf(doc);
    const band = h('div.lib-open', { dataset: { doc: doc.id } },
      h('div.lib-open-head', null, h('span.lt-ico', null, Playlist.iconFor(doc)), h('strong', null, doc.name), h('span.muted', null, doc.type === 'media' ? doc.kind : slides.length + ' slide' + (slides.length === 1 ? '' : 's')), h('span.flex'),
        h('button.btn.small', { onclick: () => Editor.open(doc.id) }, UI.icon('pencil', 12), ' Edit'),
        h('button.btn.small', { onclick: () => { S.insertDocs([doc]); UI.toast('Added “' + doc.name + '” to the playlist'); } }, '＋ Playlist'),
        h('button.btn.small.ghost', { title: 'Close', 'aria-label': 'Close', onclick: () => { G.openTiles.delete(doc.id); G.render(); } }, UI.icon('x', 14))));
    const grid = h('div.thumbs');
    slides.forEach((sl, i) => { addMarkers(grid, doc, sl, i); grid.appendChild(thumb(doc, null, sl, i, slides)); });
    if (doc.type !== 'media' && !slides.length) grid.appendChild(h('div.thumb.add', { onclick: () => Editor.open(doc.id, { addSlide: true }) }, '＋ Add slide'));
    band.appendChild(grid);
    return band;
  }
  // Headings and line breaks inside a presentation: they only organise the slides here (nothing shows on the screen)
  function addMarkers(grid, doc, slide, i) {
    if (!slide || doc.type === 'media') return;
    if (slide.heading) {
      const label = h('span.slide-head-name', { title: 'Double-click to rename' }, slide.heading);
      label.addEventListener('dblclick', ev => { ev.stopPropagation(); G.setMarker(doc, slide, 'heading'); });
      grid.appendChild(h('div.slide-head', null, label, h('button.icon-btn.small', { title: 'Remove this heading', onclick: ev => { ev.stopPropagation(); const r = (doc.slides || []).find(x => x.id === slide.id) || slide; delete r.heading; S.saveDoc(doc); G.render(); } }, UI.icon('x', 11))));
    } else if (slide.breakBefore && i > 0) {
      grid.appendChild(h('div.slide-break', { title: 'Line break (right-click a slide to remove)' }));
    }
  }
  G.setMarker = (doc, slide, kind) => {
    const real = (doc.slides || []).find(x => x.id === slide.id) || slide;
    if (kind === 'break') { real.breakBefore = !real.breakBefore; if (real.breakBefore) delete real.heading; S.saveDoc(doc); G.render(); return; }
    UI.ask(real.heading ? 'Rename heading' : 'Heading above this slide', real.heading || '').then(v => { if (v === null) return; if (v.trim()) { real.heading = v.trim(); delete real.breakBefore; } else delete real.heading; S.saveDoc(doc); G.render(); });
  };
  // Draw a slide picture, re-using the last drawing when nothing about it changed (no flashing on refresh)
  function drawCached(box, doc, slide, i, slides, tag) {
    const footer = slide ? footerFor(doc, slides, i) : '';
    const key = tag + '|' + doc.id + '|' + (doc.modified || 0) + '|' + (slide ? slide.id : '') + '|' + i + '|' + (footer || '') + '|' + libLook() + '|' + (doc.file || '');
    const hit = stageCache.get(key);
    if (hit && hit.gen !== renderGen) { hit.gen = renderGen; stageCache.delete(key); stageCache.set(key, hit); BPRender.adopt(box, hit.stage); return; }
    box.__draw = () => {
      BPRender.render(box, { slide: doc.type === 'media' ? null : slide, doc: doc.type === 'media' ? doc : null, footer }, { mediaUrl: S.mediaUrl, thumbUrl: S.thumbUrl });
      if (box.__stage) { stageCache.set(key, { stage: box.__stage, gen: renderGen }); if (stageCache.size > 400) stageCache.delete(stageCache.keys().next().value); }
    };
    io.observe(box);
  }

  function docBlock(doc, entry) {
    const slides = S.slidesOf(doc);
    const block = h('div.doc-block' + (entry && entry.id === S.selEntryId ? '.sel' : ''), { dataset: entry ? { entry: entry.id, kind: doc.kind || doc.type } : {} });
    const head = h('div.doc-head', null,
      h('span.ico', null, Playlist.iconFor(doc)), h('span.doc-name', { title: 'Double-click to rename', ondblclick: ev => { ev.stopPropagation(); G.renameDoc(ev.currentTarget, doc); } }, doc.name),
      doc.type !== 'media' ? h('span.muted', null, slides.length + ' slide' + (slides.length === 1 ? '' : 's')) : null,
      doc.isSong && doc.groups && doc.groups.length ? h('div.jump', null, ...uniqueGroups(doc).map(g => h('button.jump-chip', { style: { '--gc': g.color }, title: 'Go to ' + g.name, onclick: () => { const i = slides.findIndex(s => s.groupId === g.id); if (i >= 0) Live.goLive(entry && entry.id, doc.id, i); } }, g.name))) : null,
      h('span.flex'),
      doc.kind !== 'audio' ? h('button.tr-chip', { title: 'Transition for this item', onclick: ev => { ev.stopPropagation(); const r = ev.currentTarget.getBoundingClientRect(); UI.menu(r.left, r.bottom + 4, [{ label: 'Transition', disabled: true }, ...G.trSub(doc.transition, t => G.setItemTransition(doc, t)), ...(entry ? [{ sep: true }, { label: 'Whole section', sub: G.trSub(null, t => G.setSectionTransition(entry.id, t)) }] : [])]); } }, UI.icon('layers', 12), ' ' + G.trLabel(doc.transition)) : null,
      h('button.icon-btn.small', { title: Music.isPlaylist(doc) ? 'Open the playlist' : 'Edit', onclick: () => Music.isPlaylist(doc) ? Music.open(doc.id) : Editor.open(doc.id) }, UI.icon(Music.isPlaylist(doc) ? 'music' : 'pencil', 13)));
    head.addEventListener('click', e => { if (entry && e.target === head) Playlist.select(entry.id); });
    head.addEventListener('contextmenu', e => {
      e.preventDefault(); e.stopPropagation();
      if (!entry) return Library.itemMenu && Library.itemMenu(doc, e.clientX, e.clientY);
      Select.panel = 'grid';
      const multi = Select.entries.size > 1 && Select.entries.has(entry.id);
      menu(e.clientX, e.clientY, [
        multi ? { label: Select.entries.size + ' items selected', disabled: true } : { label: doc.name, disabled: true },
        ...Select.itemClipItems(entry.id),
        { sep: true },
        { label: 'Edit', icon: 'pencil', onClick: () => Music.isPlaylist(doc) ? Music.open(doc.id) : Editor.open(doc.id) },
        { label: multi ? 'Remove ' + Select.entries.size + ' items' : 'Remove from playlist', danger: true, hint: 'Del', onClick: () => { if (!multi) { Select.entries = new Set([entry.id]); Select.anchor = entry.id; } Select.deleteKey(); } }
      ]);
    });
    // Drag an item by its name: drop it on a presentation to put a copy of its slides there (or between items to move it)
    if (entry && (doc.type === 'presentation' || doc.type === 'media')) {
      head.draggable = true; head.classList.add('drag-out'); head.title = 'Drag onto a presentation to copy these slides into it · drag between items to move it';
      head.addEventListener('dragstart', e => { e.dataTransfer.setData('application/x-bp-entry', entry.id); e.dataTransfer.setData('application/x-bp-itemcopy', doc.id); e.dataTransfer.effectAllowed = 'copyMove'; Importer.drag = { kind: 'itemcopy', docId: doc.id, entryIds: [entry.id] }; });
      head.addEventListener('dragend', () => { Importer.drag = null; });
    }
    if (!entry && doc.scope === 'library') {
      head.draggable = true; head.classList.add('drag-out'); head.title = 'Drag into the playlist';
      head.addEventListener('dragstart', e => { e.dataTransfer.setData('application/x-bp-doc', doc.id); e.dataTransfer.effectAllowed = 'copy'; Importer.drag = { kind: 'doc', docIds: [doc.id] }; });
      head.addEventListener('dragend', () => { Importer.drag = null; });
      head.append(h('button.btn.small', { title: 'Add to the playlist', onclick: ev => { ev.stopPropagation(); S.insertDocs([doc]); } }, '＋ Playlist'));
    }
    const grid = h('div.thumbs');
    slides.forEach((s, i) => { addMarkers(grid, doc, s, i); grid.appendChild(thumb(doc, entry && entry.id, s, i, slides)); });
    if (doc.type !== 'media' && !slides.length) grid.appendChild(h('div.thumb.add', { onclick: () => Editor.open(doc.id, { addSlide: true }) }, '＋ Add slide'));
    block.append(head, grid);
    // Rearrange slides: drag a slide between others (in this or another presentation).
    if (doc.type !== 'media') {
      // Middle of a slide = merge (what you drag goes behind it); left / right side = put it before / after
      grid.addEventListener('dragover', e => {
        const g = Importer.drag;
        const spot = slideSpot(grid, e);
        if (g && g.kind === 'slides') {
          if (!Importer.canTakeSlides(doc) || doc.arrangement) { clearSlideMarks(); return; }
          e.preventDefault(); e.stopPropagation(); hideLine(); block.classList.remove('drop-target');
          clearSlideMarks(); if (spot) spot.card.classList.add(spot.after || spot.merge && (e.clientX - spot.card.getBoundingClientRect().left) > spot.card.getBoundingClientRect().width / 2 ? 'drop-after-x' : 'drop-before-x'); return;
        }
        if (spot && spot.merge && Importer.dragMergesSlide(e, doc, +spot.card.dataset.index)) {
          e.preventDefault(); e.stopPropagation();
          hideLine(); block.classList.remove('drop-target');
          clearSlideMarks(); spot.card.classList.add('merge-x'); return;
        }
        // A photo / video (or files) beside a slide: goes in at that spot
        if (spot && !spot.merge && (!g || g.kind !== 'slide') && Importer.dragAddsSlides(e, doc)) {
          e.preventDefault(); e.stopPropagation(); hideLine(); block.classList.remove('drop-target');
          clearSlideMarks(); spot.card.classList.add(spot.after ? 'drop-after-x' : 'drop-before-x'); return;
        }
        if (!g || g.kind !== 'slide' || (g.docId !== doc.id && !Importer.canTakeSlides(doc)) || (g.docId === doc.id && doc.arrangement)) { clearSlideMarks(); return; }
        e.preventDefault(); e.stopPropagation();
        hideLine(); block.classList.remove('drop-target');
        clearSlideMarks();
        if (spot) spot.card.classList.add(spot.after ? 'drop-after-x' : 'drop-before-x');
      });
      grid.addEventListener('dragleave', e => { if (!grid.contains(e.relatedTarget)) clearSlideMarks(); });
      grid.addEventListener('drop', e => {
        const g = Importer.drag;
        if (g && g.kind === 'slides') {
          e.preventDefault(); e.stopPropagation();
          const side = grid.querySelector('.thumb.drop-before-x, .thumb.drop-after-x');
          let at = side ? +side.dataset.index + (side.classList.contains('drop-after-x') ? 1 : 0) : doc.slides.length;
          clearSlideMarks();
          const r = Select.takeBundle(g, doc, at);
          doc.slides.splice(Math.min(r.at, doc.slides.length), 0, ...r.slides); S.saveDoc(doc);
          UI.toast('Moved ' + r.slides.length + ' slides into “' + doc.name + '”', '', { label: 'Undo', fn: () => History.doUndo() });
          S.emit('playlist'); G.render(); return;
        }
        const mc = grid.querySelector('.thumb.merge-x');
        if (mc) { e.preventDefault(); e.stopPropagation(); clearSlideMarks(); Importer.mergeIntoSlide(doc, +mc.dataset.index, e); return; }
        const side = grid.querySelector('.thumb.drop-before-x, .thumb.drop-after-x');
        if (side && (!g || g.kind !== 'slide')) { e.preventDefault(); e.stopPropagation(); const at = +side.dataset.index + (side.classList.contains('drop-after-x') ? 1 : 0); clearSlideMarks(); Importer.dropOnPresentation(doc, e, at); return; }
        if (!g || g.kind !== 'slide') return;
        e.preventDefault(); e.stopPropagation();
        const spot = slideSpot(grid, e); clearSlideMarks();
        let to = spot ? +spot.card.dataset.index + (spot.after ? 1 : 0) : doc.slides.length;
        const src = S.docs[g.docId]; if (!src || !src.slides[g.index]) return;
        if (src.id === doc.id) {
          if (doc.arrangement) return;
          const [sl] = doc.slides.splice(g.index, 1); if (g.index < to) to--;
          doc.slides.splice(to, 0, sl); S.saveDoc(doc);
        } else {
          if (!Importer.canTakeSlides(doc)) return;
          const [sl] = src.slides.splice(g.index, 1); doc.slides.splice(to, 0, sl); S.saveDoc(src); S.saveDoc(doc);
          if (!src.slides.length) { const en = S.playlist() && S.playlist().entries.find(x => x.docId === src.id); if (en) S.removeEntry(en.id); }
          UI.toast('Moved slide to “' + doc.name + '”');
        }
        S.emit('playlist'); G.render();
      });
    }
    // Drag onto a photo/video item: the middle merges (what you drag goes behind it as a layer),
    // the left / right side puts it beside this one: both become slides of one presentation.
    if (entry && Importer.canMerge(doc)) {
      const tag = h('div.drop-tag');
      block.appendChild(tag); block.classList.add('media-drop');
      const zoneOf = e => {
        const card = block.querySelector('.thumb') || block, r = card.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width;
        return x < 0.28 ? 'before' : x > 0.72 ? 'after' : 'merge';
      };
      const canMove = e => { const t = [...e.dataTransfer.types]; return Importer.isFileDrag(t) || t.includes('application/x-bp-entry') || t.includes('application/x-bp-doc') || t.includes('application/x-bp-docs') || (t.includes('application/x-bp-slide') && Importer.drag && Importer.drag.kind === 'slide'); };
      const clear = () => block.classList.remove('drop-target', 'zone-before', 'zone-after');
      block.addEventListener('dragover', e => {
        const moving = Importer.drag && Importer.drag.entryIds && Importer.drag.entryIds.includes(entry.id);
        if (moving || G.peeking()) return;
        let z = zoneOf(e);
        if (z === 'merge' && !Importer.dragMerges(e, doc)) z = null;
        if (!z || (z !== 'merge' && !canMove(e))) { clear(); return; }
        e.preventDefault(); e.stopPropagation();
        document.querySelectorAll('.doc-block.drop-target, .doc-block.zone-before, .doc-block.zone-after').forEach(b => b !== block && b.classList.remove('drop-target', 'zone-before', 'zone-after'));
        hideLine();
        block.classList.toggle('drop-target', z === 'merge'); block.classList.toggle('zone-before', z === 'before'); block.classList.toggle('zone-after', z === 'after');
        { const c = (block.querySelector('.thumb') || block).getBoundingClientRect(), b = block.getBoundingClientRect(); tag.style.left = (c.left - b.left + (z === 'before' ? 0 : z === 'after' ? c.width : c.width / 2)) + 'px'; tag.style.top = (c.top - b.top + 10) + 'px'; tag.style.transform = z === 'before' ? 'translateX(8px)' : z === 'after' ? 'translateX(calc(-100% - 8px))' : 'translateX(-50%)'; }
        tag.innerHTML = ''; tag.append(UI.icon(z === 'merge' ? 'layers' : 'plus', 14), z === 'merge' ? ' Merge: goes behind “' + doc.name + '”' : z === 'before' ? ' Before, as one presentation' : ' After, as one presentation');
      });
      block.addEventListener('dragleave', e => { if (!block.contains(e.relatedTarget)) clear(); });
      block.addEventListener('drop', async e => {
        const z = block.classList.contains('drop-target') ? 'merge' : block.classList.contains('zone-before') ? 'before' : block.classList.contains('zone-after') ? 'after' : null;
        clear(); if (!z) return;
        e.preventDefault(); e.stopPropagation();
        if (z === 'merge') return Importer.mergeOnto(doc, entry.id, e);
        if (Importer.dragMerges(e, doc)) return Importer.combineBeside(doc, entry.id, e, z);   // photos / videos: one presentation, side by side
        const pl = S.playlist(); let to = pl.entries.findIndex(x => x.id === entry.id) + (z === 'after' ? 1 : 0);
        const moving = (e.dataTransfer.getData('application/x-bp-entries') || e.dataTransfer.getData('application/x-bp-entry') || '').split(',').filter(Boolean);
        const libIds = (e.dataTransfer.getData('application/x-bp-docs') || e.dataTransfer.getData('application/x-bp-doc') || '').split(',').filter(id => S.docs[id]);
        if (moving.length) {
          S.moveEntries(pl, moving, to); S.savePlaylist(pl); S.emit('playlist'); S.emit('grid'); return;
        }
        if (libIds.length) return S.insertDocs(libIds.map(id => S.docs[id]), { index: to });
        const paths = await Importer.dropPaths(e); if (!paths.length) return;
        const docs = await Importer.importForPlaylist(paths, { scope: 'playlist' });
        if (docs.length) S.insertDocs(docs, { index: to });
      });
    }
    // Drop photos, videos or slides on a presentation to add them to it (it lights up to show where they'll go).
    if (Importer.canTakeSlides(doc)) {
      const tag = h('div.drop-tag', null, UI.icon('plus', 14), ' Add to “' + doc.name + '”');
      block.appendChild(tag);
      block.addEventListener('dragover', e => {
        if (!Importer.dragAddsSlides(e, doc)) return;
        e.preventDefault(); e.stopPropagation();
        document.querySelectorAll('.doc-block.drop-target').forEach(b => b !== block && b.classList.remove('drop-target'));
        block.classList.add('drop-target'); hideLine();
      });
      block.addEventListener('dragleave', e => { if (!block.contains(e.relatedTarget)) block.classList.remove('drop-target'); });
      block.addEventListener('drop', async e => {
        if (!block.classList.contains('drop-target')) return;
        e.preventDefault(); e.stopPropagation(); block.classList.remove('drop-target');
        await Importer.dropOnPresentation(doc, e);
      });
    }
    return block;
  }
  // Double-click a presentation's name to rename it right there.
  G.renameDoc = (el, doc) => {
    const input = h('input.inline-rename.doc-rename', { value: doc.name });
    el.replaceWith(input); input.focus(); input.select();
    let done = false;
    const finish = save => { if (done) return; done = true; if (save && input.value.trim() && input.value.trim() !== doc.name) { doc.name = input.value.trim(); S.saveDoc(doc); S.emit('playlist'); S.emit('library'); } G.render(); };
    input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); });
    input.addEventListener('blur', () => finish(true));
  };
  function uniqueGroups(doc) { const seen = new Set(); return (doc.arrangement || doc.slides.map(s => s.groupId)).map(id => doc.groups.find(g => g.id === id)).filter(g => g && !seen.has(g.id) && seen.add(g.id)); }

  // Pick an item or section in the playlist: highlight it here and scroll to it (no redraw - everything is already showing)
  G.selectEntry = id => {
    const grid = $('#grid'); if (!grid || G.peeking() || G.renderedSection !== 'all' || G.lastKeepKey !== (S.playlistId || '')) return false;
    let target = null;
    grid.querySelectorAll('.doc-block, .grid-sec').forEach(b => { const on = (b.dataset.entry || b.dataset.header) === id; b.classList.toggle('sel', on); if (on) target = b; });
    if (!target) return false;
    target.scrollIntoView({ block: target.classList.contains('grid-sec') ? 'start' : 'nearest', behavior: 'smooth' });
    return true;
  };
  G.render = () => {
    const grid = $('#grid'); if (!grid) return;
    G.schedule.cancel(); renderGen++;
    // Same section as last time: keep the scroll position (no jumping back to the top)
    let keepKey = '';
    try { keepKey = (G.previewFolderId ? 'f:' + G.previewFolderId : G.previewDoc ? 'p:' + G.previewDoc.id : (S.playlistId || '')); } catch (e) {}
    const keep = keepKey === G.lastKeepKey ? grid.scrollTop : 0; G.lastKeepKey = keepKey;
    G.renderInner(grid);
    if (keep && !G.scrollToSelPending) grid.scrollTop = keep;
    if (window.Music) Music.paintNow();
  };
  G.renderInner = grid => {
    grid.innerHTML = '';
    G.applyZoom();
    const title = $('#sectionTitle');
    if (G.previewDoc && (G.previewKey !== selKey() || !S.docs[G.previewDoc.id])) G.previewDoc = null;
    const pf = G.previewFolderId && S.library.folders.find(f => f.id === G.previewFolderId);
    if (G.previewFolderId && (!pf || G.previewKey !== selKey())) G.previewFolderId = null;
    if (G.previewFolderId) {
      const items = Object.values(S.docs).filter(d => d.scope === 'library' && d.folderId === pf.id && S.docVisible(d)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      const subs = S.library.folders.filter(f => !f.type && f.parentId === pf.id && S.folderVisible(f));
      title.innerHTML = '';
      // Breadcrumbs: Library › SONGS › CHRISTMAS — click any part to go there
      title.append(G.crumbs(pf), h('span.muted', { style: { marginLeft: '8px' } }, [subs.length ? subs.length + ' folder' + (subs.length === 1 ? '' : 's') : '', items.length ? items.length + ' item' + (items.length === 1 ? '' : 's') : ''].filter(Boolean).join(' · ') || 'Empty'),
        items.length ? h('button.btn.small', { style: { marginLeft: '12px' }, onclick: () => { G.previewFolderId = null; S.insertDocs(items); G.render(); } }, 'Add all to playlist') : null,
        h('button.btn.small.ghost', { title: 'Or press Esc, or click anything in the playlist', onclick: G.closePreview }, '✕ Close'));
      // Folders inside it, like File Explorer: click to open, drop things on them
      // Folders and items share one grid and are the same size, like File Explorer
      const tiles = h('div.thumbs.lib-tiles');
      if (subs.length) {
        const ftiles = tiles;
        for (const f of subs) {
          const n = (function count(id, seen = new Set()) { if (seen.has(id)) return 0; seen.add(id); return Object.values(S.docs).filter(d => d.scope === 'library' && d.folderId === id).length + S.library.folders.filter(x => !x.type && x.parentId === id).reduce((a, x) => a + count(x.id, seen), 0); })(f.id);
          const kids = S.library.folders.filter(x => !x.type && x.parentId === f.id).length;
          const t = h('div.thumb.lib-tile.folder-tile', { role: 'button', tabindex: '0', title: 'Open ' + f.name, 'data-fid': f.id, onclick: () => { if (window.Library) { Library.open[pf.id] = true; Library.open[f.id] = true; Library.render(); } G.previewFolder(f.id); }, onkeydown: e => { if (e.key === 'Enter') e.currentTarget.click(); } },
            h('div.thumb-img.ft-box', null, h('span.ft-ico', { style: { color: f.color || '' } }, UI.icon('folder', 56))),
            h('div.thumb-meta', null, h('span.lt-ico', { style: { color: f.color || '#e0b04a' } }, UI.icon('folder', 14)), h('span.lt-name', null, f.name), h('span.flex'),
              h('span.lt-n', null, [kids ? kids + ' folder' + (kids === 1 ? '' : 's') : '', n + ' item' + (n === 1 ? '' : 's')].filter(Boolean).join(' · '))));
          t.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); if (window.Library && Library.folderMenu) Library.folderMenu(f, e.clientX, e.clientY); });
          t.addEventListener('dragover', e => { e.preventDefault(); t.classList.add('drop'); });
          t.addEventListener('dragleave', () => t.classList.remove('drop'));
          t.addEventListener('drop', async e => {
            e.preventDefault(); e.stopPropagation(); t.classList.remove('drop');
            const many = (e.dataTransfer.getData('application/x-bp-docs') || e.dataTransfer.getData('application/x-bp-doc') || '').split(',').filter(id => S.docs[id]);
            if (many.length && window.Library) { Library.moveDocs(many.map(id => S.docs[id]), f.id); G.render(); return; }
            const p = (await Importer.dropPaths(e)); if (p.length) { await Importer.importPaths(p, { scope: 'library', folderId: f.id }); G.render(); }
          });
          ftiles.appendChild(t);
        }
      }
      if (!items.length && !subs.length) {
        const empty = h('div.grid-empty', null, h('div.empty-big', null, 'This folder is empty'), h('div.muted', null, 'Drop files here to add them to “' + pf.name + '”. They’re copied in, so the originals are never touched.'));
        empty.addEventListener('dragover', e => e.preventDefault());
        empty.addEventListener('drop', async e => { e.preventDefault(); e.stopPropagation(); const p = (await Importer.dropPaths(e)); if (p.length) { await Importer.importPaths(p, { scope: 'library', folderId: pf.id }); G.render(); } });
        grid.appendChild(empty);
      }
      // Folders sit side by side; then each item gets its own line with all of its slides (no opening and closing)
      if (subs.length) grid.appendChild(tiles);
      for (const d of items) {
        const sl = d.type === 'media' ? [null] : S.slidesOf(d);
        const add = h('button.btn.small.ghost', { title: 'Add to the playlist', onclick: ev => { ev.stopPropagation(); S.insertDocs([d], S.selEntryId ? { afterEntryId: S.selEntryId } : undefined); UI.toast('Added “' + d.name + '” to the playlist'); } }, UI.icon('plus', 13), ' Add to playlist');
        const head = h('div.lib-row-head', null, h('span.lt-ico', null, Playlist.iconFor(d)), h('span.lib-row-name', null, d.name), h('span.muted', null, d.type === 'media' ? d.kind : sl.length + ' slide' + (sl.length === 1 ? '' : 's')), h('span.flex'), add);
        head.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); if (Library.picked.size > 1 && Library.picked.has(d.id)) return Library.manyMenu(e.clientX, e.clientY); Library.itemMenu(d, e.clientX, e.clientY); });
        head.addEventListener('dblclick', () => Editor.open(d.id));
        head.draggable = true; head.title = 'Drag into the playlist to add it, or onto a presentation to copy its slides there';
        head.addEventListener('dragstart', e => { e.dataTransfer.setData('application/x-bp-doc', d.id); e.dataTransfer.setData('application/x-bp-itemcopy', d.id); e.dataTransfer.effectAllowed = 'copy'; Importer.drag = { kind: 'itemcopy', docId: d.id, docIds: [d.id] }; });
        head.addEventListener('dragend', () => { Importer.drag = null; });
        const row = h('div.thumbs.lib-tiles');
        if (!sl.length) row.appendChild(itemTile(d, pf.id, 0));
        else sl.forEach((s, i) => row.appendChild(itemTile(d, pf.id, i)));
        grid.appendChild(h('div.lib-row' + (Library.picked.has(d.id) ? '.sel' : ''), { dataset: { doc: d.id } }, head, row));
      }
      if (G.scrollTo) { const id = G.scrollTo; G.scrollTo = null; requestAnimationFrame(() => { const t = grid.querySelector('.lib-tile[data-doc="' + id + '"]'); if (t) t.scrollIntoView({ block: 'nearest' }); }); }
      return;
    }
    if (G.previewDoc) {
      const d = S.docs[G.previewDoc.id] || G.previewDoc;
      title.innerHTML = '';
      const back = (G.backFolderId && S.library.folders.find(f => f.id === G.backFolderId)) || (d.folderId && S.library.folders.find(f => f.id === d.folderId));
      title.append(back ? G.crumbs(back, d.name) : h('span', null, h('span.muted', null, 'Library · '), d.name), h('button.btn.small', { style: { marginLeft: '12px' }, onclick: () => { G.previewDoc = null; S.insertDocs([d]); G.render(); } }, 'Add to playlist'), h('button.btn.small.ghost', { title: 'Or press Esc, or click anything in the playlist', onclick: G.closePreview }, '✕ Close'));
      grid.appendChild(docBlock(d, null));
      return;
    }
    const pl = S.playlist();
    if (!pl || !pl.entries.length) {
      title.innerHTML = '';
      if (pl) { const t = h('span.title-name', { title: 'Double-click to rename this playlist' }, pl.name); t.addEventListener('dblclick', () => G.renameTitle(t, null)); title.append(t); }
      grid.appendChild(h('div.grid-empty', null, h('div.empty-big', null, 'Drop PowerPoints, PDFs, photos, videos or songs here'), h('div.muted', null, 'They\'re copied into ClearStage — no missing media. Ctrl F searches everything, including Bible references.')));
      return;
    }
    // The whole playlist, every section, all the time. Section headers are labels in the list;
    // clicking one in the playlist scrolls here instead of hiding everything else.
    G.renderedSection = 'all';
    title.innerHTML = '';
    const nameEl = h('span.title-name', { title: 'Double-click to rename this playlist' }, pl.name);
    nameEl.addEventListener('dblclick', ev => { ev.stopPropagation(); G.renameTitle(nameEl, null); });
    title.append(nameEl);
    let sec = null, inSec = 0;
    const closeSec = () => { if (sec && !inSec) grid.appendChild(h('div.grid-sec-empty', { dataset: { header: sec.id } }, 'Empty — drop items here')); };
    for (const e of pl.entries) {
      if (e.type === 'header') {
        closeSec(); sec = e; inSec = 0;
        const chip = h('span.sec-chip', { style: { '--hc': e.color || '#5b6b8c' }, title: 'Double-click to rename this section' }, e.name || 'Section');
        chip.addEventListener('dblclick', ev => { ev.stopPropagation(); G.renameTitle(chip, e); });
        const row = h('div.grid-sec' + (e.id === S.selEntryId ? '.sel' : ''), { dataset: { header: e.id }, style: { '--hc': e.color || '#5b6b8c' } }, chip, e.note ? h('span.sec-note', { title: e.note }, e.note.split('\n')[0]) : null);
        row.addEventListener('click', () => Playlist.select(e.id));
        grid.appendChild(row);
        continue;
      }
      if (e.type === 'separator') { closeSec(); sec = null; grid.appendChild(h('div.grid-sep')); continue; }
      const d = S.docs[e.docId]; if (!d) continue;
      grid.appendChild(docBlock(d, e)); inSec++;
    }
    closeSec();
    const sel = grid.querySelector('.doc-block.sel, .grid-sec.sel');
    G.scrollToSelPending = !!(sel && G.scrollToSel);
    if (sel && G.scrollToSel) { requestAnimationFrame(() => { sel.scrollIntoView({ block: sel.classList.contains('grid-sec') ? 'start' : 'nearest' }); G.scrollToSelPending = false; }); G.scrollToSel = false; }
  };

  function slideMenu(doc, entryId, slide, i, x, y) {
    const items = [
      { label: 'Go live', onClick: () => Live.goLive(entryId, doc.id, i) },
      { label: 'Edit slide', onClick: () => Editor.open(doc.id, { slideIndex: i }) }
    ];
    if (doc.type !== 'media') {
      const real = doc.slides.indexOf(slide);
      const pickSlide = () => { Select.slides = { docId: doc.id, idx: new Set([i]), anchor: i }; Select.panel = 'grid'; Select.paintSlides(); };
      items.push({ sep: true });
      items.push({ label: 'Cut slide', hint: 'Ctrl X', onClick: () => { pickSlide(); Select.copySlides(true); } });
      items.push({ label: 'Copy slide', hint: 'Ctrl C', onClick: () => { pickSlide(); Select.copySlides(false); } });
      if (Select.clip && Select.clip.kind === 'slides' && Importer.canTakeSlides(doc)) items.push({ label: 'Paste ' + Select.clipLabel() + ' after this', hint: 'Ctrl V', onClick: () => { pickSlide(); Select.pasteSlides(); } });
      if (entryId) items.push({ label: 'Whole item', sub: Select.itemClipItems(entryId) });
      const wEl = slide.elements.find(x => x.kind === 'wheel' || x.kind === 'picker');
      if (wEl) {
        const wn = wEl.kind === 'picker' ? 'name picker' : 'wheel';
        items.push({ label: 'Copy ' + wn, onClick: () => { const c = JSON.parse(JSON.stringify(wEl)); delete c.link; c.removed = []; delete c.pending; delete c.lastWinner; Editor.clip = JSON.stringify(c); UI.toast('Copied the ' + wn + '. Right-click another slide › Paste.'); } });
        items.push({ label: 'Copy ' + wn + ' linked', icon: 'link', onClick: () => { if (!wEl.link) { wEl.link = BPModel.uid('w'); S.saveDoc(doc); } Editor.clip = JSON.stringify(wEl); UI.toast('Copied the ' + wn + ' linked. Right-click another slide › Paste: copies share names and results.'); } });
      }
      { let wc = null; try { wc = Editor.clip && JSON.parse(Editor.clip); } catch (x) {}
        if (wc && (wc.kind === 'wheel' || wc.kind === 'picker')) items.push({ label: 'Paste ' + (wc.kind === 'picker' ? 'name picker' : 'wheel') + (wc.link ? ' (linked)' : '') + ' on this slide', icon: 'wheel', onClick: () => {
          const c = JSON.parse(JSON.stringify(wc)); c.id = BPModel.uid('e');
          if (c.link) { const src = S.linkedWheels(c.link)[0]; if (src) for (const k of ['entries', 'removed', 'pending', 'lastWinner']) { if (src.el[k] === undefined) delete c[k]; else c[k] = JSON.parse(JSON.stringify(src.el[k])); } }
          if (slide.elements.length && c.w >= 1920) Object.assign(c, { x: 1920 - 860 - 80, y: 110, w: 860, h: 860 });
          slide.elements.push(c); S.saveDoc(doc); S.emit('grid'); UI.toast((c.link ? 'Linked wheel' : 'Wheel') + ' added to slide ' + (i + 1));
        } }); }
      if (window.Plugins && Plugins.isEnabled('wheel') && !slide.elements.some(x => x.kind === 'wheel')) items.push({ label: 'Add wheel', icon: 'wheel', onClick: () => Editor.open(doc.id, { slideIndex: i, add: 'wheel' }) });
      items.push({ label: 'Duplicate slide', onClick: () => { const c = JSON.parse(JSON.stringify(slide)); c.id = BPModel.uid('s'); c.elements.forEach(e => e.id = BPModel.uid('e')); doc.slides.splice(real + 1, 0, c); S.saveDoc(doc); G.render(); } });
      items.push({ label: 'Group', sub: [...(doc.groups || []).map(g => ({ label: g.name, onClick: () => { slide.groupId = g.id; S.saveDoc(doc); G.render(); } })), { sep: true }, { label: 'New group…', onClick: async () => { const n = await UI.ask('Group name', 'Verse 1'); if (!n) return; const g = { id: BPModel.uid('g'), name: n, color: BPModel.groupColor(n) }; doc.groups = doc.groups || []; doc.groups.push(g); slide.groupId = g.id; S.saveDoc(doc); G.render(); } }, { label: 'No group', onClick: () => { slide.groupId = null; S.saveDoc(doc); G.render(); } }] });
      items.push({ label: slide.heading ? 'Rename heading…' : 'Add heading above…', onClick: () => G.setMarker(doc, slide, 'heading') });
      if (slide.heading) items.push({ label: 'Remove heading', onClick: () => { const r = doc.slides.find(x => x.id === slide.id) || slide; delete r.heading; S.saveDoc(doc); G.render(); } });
      else if (i > 0) items.push({ label: slide.breakBefore ? 'Remove line break' : 'Line break before this slide', onClick: () => G.setMarker(doc, slide, 'break') });
      items.push({ label: 'Notes…', onClick: async () => { const v = await UI.ask('Notes for this slide', slide.notes || '', { multiline: true }); if (v !== null) { slide.notes = v; S.saveDoc(doc); G.render(); S.emit('notes'); } } });
      items.push({ label: 'Auto-advance…', onClick: async () => { const v = await UI.ask('Seconds before moving on (0 = off)', String(slide.autoAdvance || 0)); if (v !== null) { slide.autoAdvance = Math.max(0, +v || 0); S.saveDoc(doc); G.render(); } } });
      items.push({ label: 'Slide transition', sub: G.trSub(slide.transition, t => { slide.transition = t; S.saveDoc(doc); S.emit('grid'); }) });
      items.push({ label: 'Item transition', sub: G.trSub(doc.transition, t => G.setItemTransition(doc, t)) });
      items.push({ sep: true });
      items.push({ label: doc.slides.length <= 1 ? 'Delete slide (removes the item)' : 'Delete slide', danger: true, hint: 'Del', onClick: () => G.deleteSlide(doc, entryId, slide) });
    } else {
      items.push(Music.isPlaylist(doc) ? { label: 'Open playlist…', onClick: () => Music.open(doc.id) } : { label: 'Media options…', onClick: () => Editor.mediaOptions(doc) });
      if (doc.kind !== 'audio') items.push({ label: 'Transition', sub: G.trSub(doc.transition, t => G.setItemTransition(doc, t)) });
      if (Music.isPlaylist(doc)) items.push({ label: 'When a song ends', sub: Object.entries(Music.REPEATS).map(([k, l]) => ({ label: l, checked: (doc.repeat || 'all') === k, onClick: () => Music.setRepeat(doc, k) })) });
      else items.push({ label: doc.loop || doc.end === 'loop' ? 'Stop looping' : 'Loop', onClick: () => { const on = !(doc.loop || doc.end === 'loop'); doc.loop = on; doc.end = on ? 'loop' : 'stop'; S.saveDoc(doc); G.render(); } });
      items.push({ sep: true });
      if (entryId) items.push(...Select.itemClipItems(entryId));
      else items.push({ label: 'Copy', hint: 'Ctrl C', onClick: () => Select.copyDocs([doc]) });
      if (doc.kind === 'image' && S.library.campuses.length) items.push({ label: 'Set as logo', sub: S.library.campuses.map(c => ({ label: c.name, checked: c.logo === doc.file, onClick: () => G.useAsLogo(c, doc.file) })) });
      items.push({ sep: true });
      const en = entryId && S.entry(entryId);
      items.push({ label: en ? 'Delete' : 'Delete from the Library', danger: true, hint: 'Del', onClick: () => en ? Playlist.removeWithConfirm(en) : Library.deleteDoc && Library.deleteDoc(doc) });
    }
    menu(x, y, items);
  }

  // Drag image showing how many things are going
  G.dragCount = (e, n) => {
    const ghost = h('div.drag-count', null, n + ' slides'); document.body.appendChild(ghost);
    try { e.dataTransfer.setDragImage(ghost, 20, 14); } catch (x) {}
    setTimeout(() => ghost.remove(), 0);
  };
  G.useAsLogo = (c, file) => { c.logo = file; S.saveLibrary(); if (window.Live && Live.push) Live.push(); UI.toast('Logo updated for “' + c.name + '”'); };

  G.deleteSlide = async (doc, entryId, slide) => {
    if (doc.slides.length <= 1) {
      // Last slide: removing it removes the whole item.
      const e = entryId && S.entry(entryId);
      if (e) return Playlist.removeWithConfirm(e);
      return UI.toast('This is the only slide. Delete the item from the Library instead.');
    }
    const i = doc.slides.indexOf(slide); if (i < 0) return;
    doc.slides.splice(i, 1); S.saveDoc(doc); G.render();
    if (S.live && S.live.docId === doc.id) S.live.index = Math.min(S.live.index, doc.slides.length - 1);
    UI.toast('Slide deleted', '', { label: 'Undo', fn: () => History.doUndo() });
  };

  // Slide size: − / + buttons and Ctrl − / Ctrl +.
  const SIZES = [130, 160, 190, 220, 260, 300, 350, 420];
  G.zoom = dir => {
    const cur = S.settings.gridSize || 220;
    let i = SIZES.findIndex(v => v >= cur); if (i < 0) i = SIZES.length - 1;
    if (dir === 0) i = SIZES.indexOf(220); else i = Math.max(0, Math.min(SIZES.length - 1, i + dir));
    S.settings.gridSize = SIZES[i];
    G.applyZoom();
    S.saveSettings({ gridSize: SIZES[i] });
  };
  G.applyZoom = () => {
    const v = S.settings.gridSize || 220;
    const grid = $('#grid'); if (grid) grid.style.setProperty('--tw', v + 'px');
    const lab = $('#zoomLabel'); if (lab) lab.textContent = Math.round(v / 220 * 100) + '%';
  };

  G.schedule = UI.coalesce(() => G.render());
  S.on('grid', G.schedule); S.on('campus', G.schedule); S.on('reload', () => { stageCache.clear(); G.schedule(); });
  // Only move the red outline — never rebuild the grid during a show.
  G.markLive = () => {
    document.querySelectorAll('#grid .thumb.live').forEach(t => t.classList.remove('live'));
    const L = S.live; if (!L) return;
    for (const t of document.querySelectorAll('#grid .thumb')) {
      if (t.dataset.doc === L.docId && +t.dataset.index === L.index && (!L.entryId || !t.dataset.entry || t.dataset.entry === L.entryId)) { t.classList.add('live'); if (!G.peeking()) t.scrollIntoView({ block: 'nearest' }); }
    }
  };
  S.on('live', () => {
    G.markLive();
  });
  // ---- Drop position helpers ----
  function clearSlideMarks() { document.querySelectorAll('.drop-before-x,.drop-after-x,.merge-x').forEach(c => c.classList.remove('drop-before-x', 'drop-after-x', 'merge-x')); }
  // Nearest slide card to the pointer, and whether to drop after it.
  function slideSpot(thumbsEl, e) {
    let best = null, bestD = Infinity;
    for (const c of thumbsEl.querySelectorAll('.thumb[data-index]')) {
      const r = c.getBoundingClientRect();
      const dx = e.clientX < r.left ? r.left - e.clientX : e.clientX > r.right ? e.clientX - r.right : 0;
      const dy = e.clientY < r.top ? r.top - e.clientY : e.clientY > r.bottom ? e.clientY - r.bottom : 0;
      const d = dx * dx + dy * dy * 4;
      if (d < bestD) { const fx = (e.clientX - r.left) / r.width; bestD = d; best = { card: c, after: fx > 0.5, merge: !d && fx >= 0.28 && fx <= 0.72 }; }
    }
    return best;
  }
  // A line between presentations shows where something new will go.
  function lineEl() { let l = document.querySelector('#grid .drop-line'); if (!l) { l = h('div.drop-line'); $('#grid').appendChild(l); } return l; }
  function hideLine() { const l = document.querySelector('#grid .drop-line'); if (l) l.classList.remove('on'); }
  G.hideDropLine = hideLine;
  // Where between the presentations is the pointer? Returns { index (playlist position), y (px in grid) }.
  G.gapAt = (x, y) => {
    const grid = $('#grid'); const pl = S.playlist(); if (!pl) return null;
    // Items, section headings and empty-section notes all mark places in the playlist
    const blocks = [...grid.querySelectorAll('.doc-block[data-entry], .grid-sec[data-header], .grid-sec-empty[data-header]')];
    const gr = grid.getBoundingClientRect();
    const toY = v => v - gr.top + grid.scrollTop;
    if (!blocks.length) return { index: pl.entries.length, y: toY(gr.top + 20) };
    const idxOf = b => { const i = pl.entries.findIndex(e => e.id === (b.dataset.entry || b.dataset.header)); return b.classList.contains('grid-sec-empty') ? i + 1 : i; };
    for (let k = 0; k < blocks.length; k++) {
      const r = blocks[k].getBoundingClientRect();
      if (y < r.top + r.height / 2) {
        const prev = k ? blocks[k - 1].getBoundingClientRect() : null;
        const lineY = prev ? (prev.bottom + r.top) / 2 : r.top - 6;
        return { index: idxOf(blocks[k]), y: toY(lineY) };
      }
    }
    const last = blocks[blocks.length - 1], r = last.getBoundingClientRect();
    return { index: last.classList.contains('grid-sec-empty') ? idxOf(last) : idxOf(last) + 1, y: toY(r.bottom + 6) };
  };


  document.addEventListener('DOMContentLoaded', () => {
    $('#zoomIn').addEventListener('click', () => G.zoom(1));
    $('#zoomOut').addEventListener('click', () => G.zoom(-1));
    $('#zoomLabel').addEventListener('dblclick', () => G.zoom(0));
    setTimeout(G.applyZoom, 0);
    const grid = $('#grid');
    // Library items are added by dropping them on the playlist (left) or onto a presentation here - never by
    // letting go on empty space in this area.
    // Clicking empty space (not a slide, heading or button) clears what's picked
    const area = grid.closest('.center') || grid.parentElement || grid;
    const BLANK_SKIP = '.thumb, .doc-head, .grid-sec, .lib-row-head, button, input, select, textarea, a, .ctx, .title-name, .crumbs, .crumb, [contenteditable], .center-head';
    // Drag a box on empty space to pick everything it touches, like the Windows desktop (Ctrl / Shift adds to what's picked)
    let bandJustDone = false;
    area.addEventListener('mousedown', e => {
      if (e.button !== 0 || e.target.closest(BLANK_SKIP)) return;
      const scroller = grid.closest('.grid-scroll') || (getComputedStyle(grid).overflowY !== 'visible' ? grid : grid.parentElement);
      const x0 = e.clientX, y0 = e.clientY, st0 = scroller.scrollTop, add = e.ctrlKey || e.shiftKey || e.metaKey;
      let band = null, lastY = y0, lastX = x0, raf = null;
      const before = { slides: Select.slides ? { docId: Select.slides.docId, idx: new window.Set(Select.slides.idx), anchor: Select.slides.anchor } : null, extra: new Map([...Select.extra].map(([k, v]) => [k, new window.Set(v)])), media: new window.Set(Select.mediaPicked), lib: new window.Set(window.Library ? Library.picked : []) };
      const paint = () => {
        const dy = scroller.scrollTop - st0;
        const L = Math.min(x0, lastX), R = Math.max(x0, lastX), T = Math.min(y0 - dy, lastY), B = Math.max(y0 - dy, lastY);
        Object.assign(band.style, { left: L + 'px', top: T + 'px', width: (R - L) + 'px', height: (B - T) + 'px' });
        const hits = [...grid.querySelectorAll('.thumb[data-doc]')].filter(t => { const r = t.getBoundingClientRect(); return r.left < R && r.right > L && r.top < B && r.bottom > T; });
        const isSlide = t => { const d = S.docs[t.dataset.doc]; return d && t.dataset.index != null && t.dataset.index !== '' && (t.dataset.entry || d.type !== 'media'); };
        const lib = hits.filter(t => t.classList.contains('lib-tile') && !isSlide(t));
        if (lib.length && window.Library) {
          Library.picked = new window.Set([...(add ? before.lib : []), ...lib.map(t => t.dataset.doc)]); Library.paintPicked();
        } else {
          const groups = new Map(), media = new window.Set(add ? before.media : []);
          if (window.Library && Library.picked.size) { Library.picked = new window.Set(); Library.paintPicked(); }
          if (add) { if (before.slides) groups.set(before.slides.docId, new window.Set(before.slides.idx)); for (const [k, v] of before.extra) groups.set(k, new window.Set([...(groups.get(k) || []), ...v])); }
          for (const t of hits) {
            if (!isSlide(t)) continue;
            const d = S.docs[t.dataset.doc]; if (!d) continue;
            if (d.type === 'media') { media.add(t.dataset.entry); continue; }
            if (!groups.has(d.id)) groups.set(d.id, new window.Set()); groups.get(d.id).add(+t.dataset.index);
          }
          const first = [...groups.keys()][0];
          Select.extra = new Map([...groups].filter(([k]) => k !== first));
          Select.mediaPicked = media;
          Select.slides = first ? { docId: first, idx: groups.get(first), anchor: [...groups.get(first)][0] } : (media.size ? { docId: '', idx: new window.Set(), anchor: null } : null);
          Select.panel = 'grid';
          Select.paintSlides();
        }
      };
      const tick = () => {
        // Scroll when the box reaches the top or bottom edge
        const r = scroller.getBoundingClientRect();
        const sp = lastY < r.top + 40 ? -(r.top + 40 - lastY) / 3 : lastY > r.bottom - 40 ? (lastY - (r.bottom - 40)) / 3 : 0;
        if (sp) { scroller.scrollTop += sp; paint(); }
        raf = requestAnimationFrame(tick);
      };
      const mv = ev => {
        lastX = ev.clientX; lastY = ev.clientY;
        if (!band) { if (Math.abs(lastX - x0) + Math.abs(lastY - y0) < 6) return; band = h('div.grid-band'); document.body.appendChild(band); raf = requestAnimationFrame(tick); getSelection && getSelection().removeAllRanges(); }
        ev.preventDefault(); paint();
      };
      const up = () => {
        window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up);
        if (raf) cancelAnimationFrame(raf);
        if (band) { band.remove(); bandJustDone = true; setTimeout(() => { bandJustDone = false; }, 0); }
      };
      window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
    });
    area.addEventListener('click', e => {
      if (bandJustDone) return;
      if (e.target.closest(BLANK_SKIP)) return;
      if (e.ctrlKey || e.shiftKey || e.metaKey) return;
      Select.clearAll();
    });
    const okTypes = ['Files', 'text/uri-list', 'application/x-bp-slide', 'application/x-bp-entry', 'application/x-bp-plugin'];
    grid.addEventListener('dragover', e => {
      if (G.peeking() || ![...e.dataTransfer.types].some(t => okTypes.includes(t)) || [...e.dataTransfer.types].includes('application/x-bp-doc')) return;
      e.preventDefault();
      document.querySelectorAll('.doc-block.drop-target').forEach(b => b.classList.remove('drop-target'));
      clearSlideMarks();
      const gap = G.gapAt(e.clientX, e.clientY); if (!gap) return;
      const l = lineEl(); l.style.top = gap.y + 'px'; l.classList.add('on');
    });
    grid.addEventListener('dragleave', e => { if (!grid.contains(e.relatedTarget)) { hideLine(); clearSlideMarks(); document.querySelectorAll('.doc-block.drop-target').forEach(b => b.classList.remove('drop-target')); } });
    document.addEventListener('dragend', () => { hideLine(); clearSlideMarks(); document.querySelectorAll('.no-drop').forEach(t => t.classList.remove('no-drop')); }, true);
    grid.addEventListener('drop', async e => {
      hideLine();
      e.preventDefault();
      const gap = G.gapAt(e.clientX, e.clientY);
      const where = gap ? { index: gap.index } : (S.selEntryId ? { afterSection: S.selEntryId } : {});
      const g = Importer.drag;
      const plugin = e.dataTransfer.getData('application/x-bp-plugin');
      if (plugin) return Plugins.addById(plugin, { where, x: e.clientX, y: e.clientY });
      if (g && g.kind === 'slides') { // several picked slides dragged into a gap: one new presentation here
        const r = Select.takeBundle(g, null, null); if (!r.slides.length) return;
        const pres = BPModel.newPresentation('Combined slides', { scope: 'playlist' }); pres.slides = r.slides;
        S.saveDoc(pres); S.insertDocs([pres], where);
        UI.toast('Made a new presentation from ' + r.slides.length + ' slides', '', { label: 'Undo', fn: () => History.doUndo() }); return;
      }
      if (g && g.kind === 'slide') { // a slide dragged out of its presentation becomes a new presentation here
        const src = S.docs[g.docId]; if (!src || !src.slides[g.index]) return;
        const [sl] = src.slides.splice(g.index, 1);
        const pres = BPModel.newPresentation(sl.label || (src.name + ' (slide)'), { scope: 'playlist', themeId: src.themeId });
        if (sl.groupId) { const gr = (src.groups || []).find(x => x.id === sl.groupId); if (gr) pres.groups.push(Object.assign({}, gr)); }
        pres.slides.push(sl);
        S.saveDoc(src); S.saveDoc(pres);
        S.insertDocs([pres], where);
        if (!src.slides.length) { const en = S.playlist().entries.find(x => x.docId === src.id); if (en) S.removeEntry(en.id); }
        UI.toast('Made a new presentation from that slide');
        return;
      }
      const moving = e.dataTransfer.getData('application/x-bp-entry');
      if (moving) { // move a playlist item to this spot
        const pl = S.playlist(); const from = pl.entries.findIndex(x => x.id === moving); if (from < 0) return;
        const to = where.index !== undefined ? where.index : pl.entries.length;
        S.moveEntries(pl, [moving], to); S.savePlaylist(pl); S.emit('playlist'); S.emit('grid');
        return;
      }
      if (e.dataTransfer.getData('application/x-bp-doc') || G.peeking()) return;
      const paths = (await Importer.dropPaths(e));
      if (!paths.length) return;
      G.previewDoc = null; G.previewFolderId = null;
      const docs = await Importer.importForPlaylist(paths, { scope: 'playlist' });
      if (docs.length) S.insertDocs(docs, where);
    });
  });
})();
