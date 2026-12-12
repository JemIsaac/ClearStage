(function () {
  const M = BPModel;
  const Importer = window.Importer = {};

  Importer.pathsFromDrop = e => [...(e.dataTransfer.files || [])].map(f => bp.pathForFile(f)).filter(Boolean);
  const IMG_URL = /\.(jpe?g|png|gif|webp|bmp|avif)(\?|#|$)/i;
  Importer.webFromDrop = dt => {
    if (!dt) return null;
    const blobs = [...(dt.files || [])].filter(f => !bp.pathForFile(f) && /^(image|video)\//.test(f.type || ''));
    const html = dt.getData('text/html') || '', uri = (dt.getData('text/uri-list') || '').split(/\r?\n/).find(l => l && !l.startsWith('#')) || '';
    const m = html.match(/<img[^>]+src\s*=\s*["']([^"']+)["']/i);
    const src = m ? m[1].replace(/&amp;/g, '&') : (IMG_URL.test(uri) || /^data:image\//.test(uri) ? uri : '');
    let full = ''; try { const u = new URL(uri); full = u.searchParams.get('imgurl') || ''; } catch (e) {}
    const web = { full: full ? [full] : [], blobs, urls: src ? [src] : [] };
    return web.full.length || blobs.length || web.urls.length ? web : null;
  };
  const tryUrls = async list => { for (const url of list) { try { const r = await bp.call('web:download', url); if (r && r.path) return r.path; } catch (e) {} } return null; };
  Importer.saveWeb = async web => {
    const out = [];
    const full = await tryUrls(web.full || []);
    if (full) out.push(full);
    else {
      for (const f of web.blobs || []) { try { const r = await bp.call('web:saveFile', { name: f.name, type: f.type, data: new Uint8Array(await f.arrayBuffer()) }); if (r) out.push(r); } catch (e) {} }
      if (!out.length) { const u = await tryUrls(web.urls || []); if (u) out.push(u); }
    }
    if (!out.length) UI.toast('Couldn’t get that picture from the web page. Try right-click › Copy image, then Ctrl V here.', 'warn');
    return out;
  };
  Importer.dropPaths = e => {
    const paths = Importer.pathsFromDrop(e);
    if (paths.length) return Promise.resolve(paths);
    const web = Importer.webFromDrop(e.dataTransfer);
    if (!web) return Promise.resolve([]);
    UI.toast('Getting the picture from the web…');
    return Importer.saveWeb(web);
  };
  Importer.isFileDrag = types => [...types].some(t => t === 'Files' || t === 'text/uri-list');

  const isVisual = d => d && d.type === 'media' && (d.kind === 'image' || d.kind === 'video');
  Importer.slideFromMedia = d => ({
    id: M.uid('s'), background: { color: '#000000' }, notes: '', label: d.name,
    elements: [d.kind === 'video'
      ? { id: M.uid('e'), kind: 'video', x: 0, y: 0, w: 1920, h: 1080, src: d.file, fit: d.scale || 'fit', loop: !!d.loop, muted: false }
      : { id: M.uid('e'), kind: 'image', x: 0, y: 0, w: 1920, h: 1080, src: d.file, fit: d.scale || 'fit' }],
    autoAdvance: d.kind === 'image' && d.seconds ? d.seconds : 0,
    advanceOnVideoEnd: d.kind === 'video' && d.end === 'next' ? true : undefined
  });
  Importer.combine = (docs, opts = {}) => {
    const vis = docs.filter(isVisual);
    if (!vis.length) return docs;
    const name = vis.length === 1 ? vis[0].name : vis[0].name + ' + ' + (vis.length - 1) + ' more';
    const pres = M.newPresentation(name, { subtype: 'media', scope: opts.scope || 'playlist', folderId: opts.folderId || null });
    pres.slides = vis.map(Importer.slideFromMedia);
    const out = []; let placed = false;
    for (const d of docs) { if (isVisual(d)) { if (!placed) { out.push(pres); placed = true; } } else out.push(d); }
    return out;
  };
  const NO_DROP = ['ticker', 'clock', 'stopwatch', 'countdown', 'web', 'capture', 'camera'];
  Importer.canTakeSlides = d => !!d && d.type === 'presentation' && !d.isSong && !NO_DROP.includes(d.subtype);
  Importer.drag = null;
  document.addEventListener('dragend', () => { Importer.drag = null; }, true);
  document.addEventListener('drop', () => setTimeout(() => { Importer.drag = null; }, 0), true);
  Importer.dragAddsSlides = (ev, target) => {
    if (!Importer.canTakeSlides(target)) return false;
    const types = [...ev.dataTransfer.types];
    if (Importer.isFileDrag(types)) return true;
    const g = Importer.drag; if (!g) return false;
    if (g.kind === 'slide') return g.docId !== target.id;
    if (g.kind === 'slides') return !target.arrangement;
    if (g.kind === 'itemcopy') { const d = S.docs[g.docId]; return !!d && d.id !== target.id && (isVisual(d) || (d.type === 'presentation' && S.slidesOf(d).length > 0)); }
    if (g.kind === 'doc' || g.kind === 'entry') return (g.docIds || []).some(id => isVisual(S.docs[id]) && id !== target.id);
    return false;
  };
  Importer.dropOnPresentation = async (target, ev, at) => {
    let pos = at == null ? null : Math.max(0, Math.min(at, target.slides.length));
    if (Importer.drag && Importer.drag.kind === 'slides') {
      const r = Select.takeBundle(Importer.drag, target, pos == null ? target.slides.length : pos);
      target.slides.splice(Math.min(r.at, target.slides.length), 0, ...r.slides); S.saveDoc(target);
      UI.toast('Moved ' + r.slides.length + ' slides into “' + target.name + '”', '', { label: 'Undo', fn: () => History.doUndo() }); S.emit('playlist'); S.emit('grid');
      return r.slides.length;
    }
    if (Importer.drag && Importer.drag.kind === 'itemcopy') {
      const d = S.docs[Importer.drag.docId]; if (!d || d.id === target.id) return 0;
      const copies = isVisual(d) ? [Importer.slideFromMedia(d)] : JSON.parse(JSON.stringify(S.slidesOf(d))).map(s => { s.id = M.uid('s'); (s.elements || []).forEach(e => e.id = M.uid('e')); if (s.groupId && !(target.groups || []).some(g => g.id === s.groupId)) delete s.groupId; return s; });
      if (pos == null) target.slides.push(...copies); else target.slides.splice(pos, 0, ...copies);
      S.saveDoc(target);
      UI.toast('Copied ' + copies.length + ' slide' + (copies.length === 1 ? '' : 's') + ' of “' + d.name + '” into “' + target.name + '”', '', { label: 'Undo', fn: () => History.doUndo() });
      S.emit('playlist'); S.emit('grid'); return copies.length;
    }
    const add = slides => { if (!slides.length) return 0; if (pos == null) target.slides.push(...slides); else { target.slides.splice(pos, 0, ...slides); pos += slides.length; } S.saveDoc(target); return slides.length; };
    let n = 0;
    const slide = ev.dataTransfer.getData('application/x-bp-slide');
    const entryIds = (ev.dataTransfer.getData('application/x-bp-entries') || ev.dataTransfer.getData('application/x-bp-entry') || '').split(',').filter(Boolean);
    const docIds = (ev.dataTransfer.getData('application/x-bp-docs') || ev.dataTransfer.getData('application/x-bp-doc') || '').split(',').filter(Boolean);
    if (slide) {
      const [did, si] = slide.split(':'); const src = S.docs[did];
      if (src && src.id !== target.id && src.slides[+si]) {
        const [sl] = src.slides.splice(+si, 1); if (src === target && pos != null && +si < pos) pos--;
        n = add([sl]); S.saveDoc(src);
        if (!src.slides.length) { const en = Object.values(S.playlists).flatMap(p => p.entries).find(e => e.docId === src.id); if (en) S.removeEntry && S.removeEntry(en.id); }
      }
    } else if (entryIds.length) {
      const pl = S.playlist();
      for (const id of entryIds) {
        const en = S.entry(id); const d = en && S.docs[en.docId];
        if (!isVisual(d) || d.id === target.id) continue;
        n += add([Importer.slideFromMedia(d)]);
        pl.entries = pl.entries.filter(x => x.id !== id);
      }
      S.savePlaylist(pl);
    } else if (docIds.length) {
      for (const id of docIds) { const d = S.docs[id]; if (isVisual(d)) n += add([Importer.slideFromMedia(d)]); }
    } else {
      const paths = (await Importer.dropPaths(ev));
      if (!paths.length) return;
      const docs = await Importer.importPaths(paths, { scope: 'playlist', noSave: true });
      n = add(docs.filter(isVisual).map(Importer.slideFromMedia));
      const rest = docs.filter(d => !isVisual(d));
      if (rest.length) { rest.forEach(d => S.saveDoc(d)); S.insertDocs(rest); }
    }
    if (n) { UI.toast('Added ' + n + ' slide' + (n === 1 ? '' : 's') + ' to “' + target.name + '”'); S.emit('playlist'); S.emit('grid'); }
    return n;
  };
  Importer.libDropOk = (ev, target, zone) => {
    const g = Importer.drag; if (!g || target.scope === 'playlist') return false;
    const ids = (g.docIds || []).filter(id => id !== target.id && S.docs[id]);
    if (g.kind !== 'doc' || !ids.length) return false;
    const usable = d => isVisual(d) || (d.type === 'presentation' && S.slidesOf(d).length > 0);
    if (!ids.every(id => usable(S.docs[id]))) return false;
    if (isVisual(target)) return zone === 'merge' ? ids.some(id => isVisual(S.docs[id])) : true;
    if (zone === 'merge') return Importer.canTakeSlides(target) && !target.arrangement && S.slidesOf(target).length >= 1 && ids.some(id => isVisual(S.docs[id]));
    return Importer.canTakeSlides(target);
  };
  Importer.libDropWhy = target => {
    const g = Importer.drag;
    if (!g || g.kind !== 'doc') return 'Drag Library items here';
    if (target.isSong) return 'Songs keep their own verses: drop beside it instead';
    if (target.type === 'media' && target.kind === 'audio') return 'Audio has nothing to show on screen';
    if (target.type === 'presentation' && !Importer.canTakeSlides(target)) return 'This kind of item can’t take slides';
    const bad = (g.docIds || []).map(id => S.docs[id]).find(d => d && !(d.type === 'media' && (d.kind === 'image' || d.kind === 'video')) && !(d.type === 'presentation' && S.slidesOf(d).length));
    if (bad) return '“' + bad.name + '” can’t be added (' + (bad.kind === 'audio' ? 'audio' : bad.type) + ')';
    return 'Can’t drop here';
  };
  Importer.libDrop = (target, zone, idx) => {
    idx = Math.max(0, Math.min(+idx || 0, ((target.slides || []).length || 1) - 1));
    const g = Importer.drag; const srcs = (g && g.docIds || []).filter(id => id !== target.id).map(id => S.docs[id]).filter(Boolean);
    if (!srcs.length) return false;
    const slidesOf = d => isVisual(d) ? [Importer.slideFromMedia(d)] : JSON.parse(JSON.stringify(S.slidesOf(d))).map(s => { s.id = M.uid('s'); (s.elements || []).forEach(e => e.id = M.uid('e')); return s; });
    const toPres = d => { if (d.type === 'presentation') return; const sl = Importer.slideFromMedia(d); delete d.file; delete d.kind; delete d.scale; delete d.loop; delete d.seconds; delete d.end; d.type = 'presentation'; d.slides = [sl]; d.groups = d.groups || []; };
    let what;
    if (zone === 'merge') {
      srcs.splice(0, srcs.length, ...srcs.filter(isVisual));
      const layers = srcs.filter(isVisual).map(d => { const el = Importer.slideFromMedia(d).elements[0]; el.name = d.name; return el; });
      toPres(target); const base = target.slides[idx] || target.slides[0]; base.elements = base.elements || []; if (base.elements[0] && target.type === 'media') base.elements[0].name = base.elements[0].name || target.name;
      base.elements.unshift(...layers); what = 'Put ' + srcs.length + ' behind “' + target.name + '”';
    } else {
      toPres(target);
      const add = srcs.flatMap(slidesOf);
      const at = target.type === 'presentation' && idx != null && !target.arrangement ? idx + (zone === 'before' ? 0 : 1) : (zone === 'before' ? 0 : target.slides.length);
      target.slides.splice(Math.min(at, target.slides.length), 0, ...add);
      what = '“' + target.name + '” now has ' + target.slides.length + ' slides';
    }
    S.saveDoc(target);
    const used = id => Object.values(S.playlists).some(p => p.entries.some(e => e.docId === id));
    let kept = 0;
    for (const d of srcs) { if (used(d.id)) kept++; else S.deleteDoc(d.id); }
    if (window.Library) { Library.picked.clear(); Library.render(); }
    UI.toast(what + (kept ? ' (' + kept + ' kept, as a playlist uses ' + (kept === 1 ? 'it' : 'them') + ')' : ''), '', { label: 'Undo', fn: () => History.doUndo() });
    S.emit('library'); S.emit('grid');
    return true;
  };

  Importer.combineBeside = async (target, entryId, ev, side) => {
    const pres = M.newPresentation(target.name, { scope: 'playlist' });
    pres.slides = [Importer.slideFromMedia(target)]; pres.transition = target.transition;
    S.saveDoc(pres);
    const pl = S.playlist(), en = entryId && S.entry(entryId);
    if (en) en.docId = pres.id; else S.insertDocs([pres]);
    if (pl) S.savePlaylist(pl);
    const n = await Importer.dropOnPresentation(pres, ev, side === 'before' ? 0 : 1);
    if (!n) { if (en) { en.docId = target.id; S.savePlaylist(pl); } S.deleteDoc && S.deleteDoc(pres.id, true); return false; }
    UI.toast('Made “' + pres.name + '” with ' + pres.slides.length + ' slides', '', { label: 'Undo', fn: () => History.doUndo() });
    S.emit('playlist'); S.emit('grid');
    return true;
  };

  Importer.canMerge = d => isVisual(d) && !(window.Music && Music.isPlaylist && Music.isPlaylist(d));
  Importer.dragMerges = (ev, target) => {
    if (!Importer.canMerge(target)) return false;
    const types = [...ev.dataTransfer.types];
    if (Importer.isFileDrag(types)) return true;
    const g = Importer.drag; if (!g) return false;
    if (g.kind === 'doc' || g.kind === 'entry') return (g.docIds || []).some(id => isVisual(S.docs[id]) && id !== target.id);
    if (g.kind === 'slide') { const sl = S.docs[g.docId] && S.docs[g.docId].slides[g.index]; return !!sl && ((sl.elements || []).length > 0 || !!(sl.background && (sl.background.image || sl.background.media))); }
    return false;
  };
  const layerOf = d => { const el = JSON.parse(JSON.stringify(Importer.slideFromMedia(d).elements[0])); el.id = M.uid('e'); el.name = d.name; delete el.locked; return el; };
  Importer.mergeOnto = async (target, entryId, ev) => {
    const entryIds = (ev.dataTransfer.getData('application/x-bp-entries') || ev.dataTransfer.getData('application/x-bp-entry') || '').split(',').filter(Boolean);
    const docIds = (ev.dataTransfer.getData('application/x-bp-docs') || ev.dataTransfer.getData('application/x-bp-doc') || '').split(',').filter(Boolean);
    let tops = [], moved = [];
    const slideRef = ev.dataTransfer.getData('application/x-bp-slide');
    if (slideRef) {
      const taken = takeSlide(slideRef); if (!taken) return false;
      const base = Importer.slideFromMedia(target); base.elements[0].name = target.name; delete base.elements[0].locked;
      base.elements.unshift(...taken.elements);
      if (taken.background && taken.background.image) base.background = taken.background;
      return finishMerge(target, entryId, base, '“' + (taken.label || 'the slide') + '”', []);
    }
    if (entryIds.length) for (const id of entryIds) { const en = S.entry(id), d = en && S.docs[en.docId]; if (isVisual(d) && d.id !== target.id && id !== entryId) { tops.push(d); moved.push(id); } }
    else if (docIds.length) tops = docIds.map(id => S.docs[id]).filter(d => isVisual(d) && d.id !== target.id);
    else {
      const paths = await Importer.dropPaths(ev); if (!paths.length) return false;
      const docs = await Importer.importPaths(paths, { scope: 'playlist', noSave: true });
      docs.forEach(d => S.saveDoc(d));
      tops = docs.filter(isVisual);
      const rest = docs.filter(d => !isVisual(d)); if (rest.length) S.insertDocs(rest);
    }
    if (!tops.length) return false;
    const base = Importer.slideFromMedia(target); base.elements[0].name = target.name; delete base.elements[0].locked;
    base.elements.unshift(...tops.map(layerOf));
    return finishMerge(target, entryId, base, tops.map(d => '“' + d.name + '”').join(', '), moved);
  };
  function finishMerge(target, entryId, base, what, moved) {
    const pres = M.newPresentation(target.name, { scope: 'playlist' });
    pres.slides = [base]; pres.transition = target.transition;
    S.saveDoc(pres);
    const pl = S.playlist(), en = entryId && S.entry(entryId);
    if (en) { en.docId = pres.id; }
    else S.insertDocs([pres]);
    if (pl) { pl.entries = pl.entries.filter(x => !moved.includes(x.id)); S.savePlaylist(pl); }
    UI.toast('Put ' + what + ' behind “' + target.name + '”', '', { label: 'Edit layers', fn: () => Editor.open(pres.id, { slideIndex: 0 }) });
    S.emit('playlist'); S.emit('grid');
    return true;
  }
  function takeSlide(ref, keepDoc) {
    const [did, si] = String(ref).split(':'); const src = S.docs[did]; const sl = src && src.slides[+si]; if (!sl) return null;
    const out = { label: sl.label, background: sl.background, elements: (sl.elements || []).map(e => { const c = JSON.parse(JSON.stringify(e)); c.id = M.uid('e'); delete c.locked; return c; }) };
    src.slides.splice(+si, 1); S.saveDoc(src);
    if (!src.slides.length && src.id !== keepDoc) { const en = S.playlist() && S.playlist().entries.find(x => x.docId === src.id); if (en) S.removeEntry(en.id); }
    return out;
  }
  Importer.dragMergesSlide = (ev, doc, idx) => {
    const g = Importer.drag; if (!g || !Importer.canTakeSlides(doc) || !doc.slides[idx]) return false;
    if (g.kind === 'slide') { const sl = S.docs[g.docId] && S.docs[g.docId].slides[g.index]; return !(g.docId === doc.id && g.index === idx) && !!sl && ((sl.elements || []).length > 0 || !!(sl.background && (sl.background.image || sl.background.media))); }
    if (g.kind === 'doc' || g.kind === 'entry') return (g.docIds || []).some(id => isVisual(S.docs[id]));
    return Importer.isFileDrag(ev.dataTransfer.types);
  };
  Importer.mergeIntoSlide = async (doc, idx, ev) => {
    const target = doc.slides[idx]; if (!target) return false;
    let layers = [], what = '', bg = null;
    const slideRef = ev.dataTransfer.getData('application/x-bp-slide');
    const entryIds = (ev.dataTransfer.getData('application/x-bp-entries') || ev.dataTransfer.getData('application/x-bp-entry') || '').split(',').filter(Boolean);
    const docIds = (ev.dataTransfer.getData('application/x-bp-docs') || ev.dataTransfer.getData('application/x-bp-doc') || '').split(',').filter(Boolean);
    if (slideRef) {
      const [did, si] = slideRef.split(':'); if (did === doc.id && +si === idx) return false;
      const taken = takeSlide(slideRef, doc.id); if (!taken) return false;
      layers = taken.elements; what = 'that slide'; if (taken.background && taken.background.image && !(target.background && target.background.image)) bg = taken.background;
    } else {
      let docs = [];
      if (entryIds.length) { const pl = S.playlist(); for (const id of entryIds) { const en = S.entry(id), d = en && S.docs[en.docId]; if (isVisual(d)) { docs.push(d); pl.entries = pl.entries.filter(x => x.id !== id); } } S.savePlaylist(pl); }
      else if (docIds.length) docs = docIds.map(id => S.docs[id]).filter(isVisual);
      else { const paths = await Importer.dropPaths(ev); if (!paths.length) return false; const imp = await Importer.importPaths(paths, { scope: 'playlist', noSave: true }); imp.forEach(d => S.saveDoc(d)); docs = imp.filter(isVisual); }
      layers = docs.map(layerOf); what = docs.map(d => '“' + d.name + '”').join(', ');
    }
    if (!layers.length && !bg) return false;
    const slide = doc.slides.find(s => s === target) || target;
    slide.elements = [...layers, ...(slide.elements || [])];
    if (bg) slide.background = bg;
    S.saveDoc(doc);
    const at = doc.slides.indexOf(slide);
    UI.toast('Put ' + what + ' behind slide ' + (at + 1) + ' of “' + doc.name + '”', '', { label: 'Edit layers', fn: () => Editor.open(doc.id, { slideIndex: at }) });
    S.emit('playlist'); S.emit('grid');
    return true;
  };

  Importer.importCombined = async (paths, opts = {}) => {
    const docs = Importer.combine(await Importer.importPaths(paths, Object.assign({}, opts, { noSave: true })), opts);
    for (const d of docs) { S.saveDoc(d); if (d.type === 'media' && d.kind === 'video') Importer.videoInfo(d); }
    const pres = docs.find(d => d.subtype === 'media');
    UI.toast(pres ? 'Made “' + pres.name + '” with ' + pres.slides.length + ' slide' + (pres.slides.length === 1 ? '' : 's') : 'Added ' + docs.length + ' item' + (docs.length === 1 ? '' : 's'));
    return docs;
  };

  const jobs = {};
  bp.on('import:progress', ev => { const j = jobs[ev.job] || (ev.label ? Importer.track(ev.job, ev.label, ev.total) : null); if (!j) return; if (ev.done) { j.finish(ev.message); return; } j.file(ev.i, ev.frac, ev.name, ev.stage, ev.total); });
  Importer.track = (job, title, total) => {
    const bar = UI.progress(title || 'Importing');
    const fr = [];
    const j = jobs[job] = {
      total: total || 1, skip: new Set(),
      file(i, frac, name, stage, tot) {
        if (tot) j.total = tot;
        if (j.skip.has(i)) return;
        fr[i] = frac; const sum = fr.reduce((a, b) => a + (b || 0), 0);
        const n = Math.min(j.total, i + 1);
        bar.set(sum / j.total, j.total > 1 ? n + ' of ' + j.total : '', (name || '') + (stage ? ' · ' + stage : ''));
      },
      finish(msg, kind) { delete jobs[job]; bar.done(msg, kind); }
    };
    return j;
  };
  const shortName = p => String(p).split(/[\\/]/).pop();
  const inFlight = new Map();
  Importer.importPaths = (paths, opts = {}) => {
    if (!paths || !paths.length) return Promise.resolve([]);
    const key = JSON.stringify([[...paths].sort(), opts.scope || '', opts.folderId || '', !!opts.noSave]);
    if (inFlight.has(key)) { const p = inFlight.get(key); return opts.noSave ? p : p.then(() => []); }
    const p = importPathsNow(paths, opts).finally(() => setTimeout(() => inFlight.delete(key), 1500));
    inFlight.set(key, p);
    return p;
  };
  Importer.askPptx = names => new Promise(resolve => {
    const { h } = UI;
    const d = S.settings.importDefaults || {};
    if (window.IS_MAC) return resolve('editable');
    if (d.pptxAsk === false || UI.isQuiet()) return resolve(d.pptxMode || 'exact');
    const remember = h('input', { type: 'checkbox' });
    let done = false;
    const go = (m, mode) => { if (done) return; done = true; m.close();
      if (mode && remember.checked) S.saveSettings({ importDefaults: Object.assign({}, S.settings.importDefaults, { pptxMode: mode, pptxAsk: false }) });
      resolve(mode); };
    const opt = (mode, title, text, rec) => h('button.sh-choice' + (rec ? '.rec' : ''), { onclick: () => go(m, mode) }, h('span.sh-ico', null, UI.icon(mode === 'exact' ? 'image' : 'text', 18)), h('span.sh-ct', null, h('strong', null, title), h('small', null, text)));
    const m = UI.modal(names.length === 1 ? 'Add “' + names[0] + '”' : 'Add ' + names.length + ' PowerPoints', body => body.append(
      h('p.muted', null, 'How should ClearStage bring in the slides?'),
      h('div.sh-choices', null,
        opt('exact', 'Exact', 'Looks exactly like PowerPoint. The text can’t be changed. Needs PowerPoint on this PC.', (d.pptxMode || 'exact') === 'exact'),
        opt('editable', 'Editable', 'Slides you can change in ClearStage. Complex layouts and animations may not survive.', d.pptxMode === 'editable')),
      h('label.check', { style: { marginTop: '16px' } }, remember, h('span', null, 'Remember my choice and stop asking (change it in Settings → General)'))
    ), { width: 560, buttons: [{ label: 'Cancel', onClick: () => { if (!done) { done = true; m.close(); resolve(null); } } }], onClose: () => { if (!done) { done = true; resolve(null); } } });
  });
  const importPathsNow = async (paths, opts = {}) => {
    const ppts = paths.filter(p => /\.(pptx?|ppsx?)$/i.test(p));
    if (ppts.length && !opts.pptxMode) {
      const mode = await Importer.askPptx(ppts.map(shortName));
      if (!mode) { paths = paths.filter(p => !ppts.includes(p)); if (!paths.length) return []; }
      else opts = Object.assign({}, opts, { pptxMode: mode });
    }
    const job = 'imp' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const j = Importer.track(job, opts.progressTitle || 'Importing', paths.length);
    paths.forEach((p, i) => { if (/\.pdf$/i.test(p)) j.skip.add(i); });
    j.file(0, 0, shortName(paths[0]), 'Starting');
    let res;
    try { res = await bp.call('import:files', paths, Object.assign({}, opts, { job })); if (!res || res.__error) throw new Error((res && res.__error) || 'Import failed'); }
    catch (e) { j.finish('Import failed: ' + e.message, 'error'); throw e; }
    const docs = res.docs.slice();
    for (const p of res.pdfs) {
      const i = paths.indexOf(p.path); j.skip.delete(i);
      try { docs.push(await Importer.pdf(p.path, p.name, opts, (k, n) => j.file(i, k / n, p.name + '.pdf', 'Page ' + Math.min(k + 1, n) + ' of ' + n))); }
      catch (e) { res.errors.push({ file: p.name + '.pdf', message: e.message }); }
      j.file(i, 1, p.name + '.pdf', '');
    }
    if (!opts.noSave) for (const d of docs) { S.saveDoc(d); if (d.type === 'media' && d.kind === 'video') Importer.videoInfo(d); }
    const added = docs.length + ' item' + (docs.length === 1 ? '' : 's');
    if (res.errors.length) { j.finish(docs.length ? 'Added ' + added + ', ' + res.errors.length + ' couldn\'t be imported' : 'Couldn\'t import ' + (res.errors.length === 1 ? 'that file' : 'those files'), 'error'); UI.toast(res.errors.map(e => e.file + ': ' + e.message).join('\n'), 'error'); }
    else j.finish('Added ' + added);
    const order = paths.map(p => p.split(/[\\/]/).pop().replace(/\.[^.]+$/, ''));
    docs.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
    return docs;
  };

  Importer.videoInfo = doc => new Promise(resolve => {
    const v = document.createElement('video');
    v.muted = true; v.preload = 'auto'; v.src = S.mediaUrl(doc.file);
    v.addEventListener('loadedmetadata', () => { doc.duration = v.duration || 0; v.currentTime = Math.min(1, (v.duration || 2) / 3); }, { once: true });
    v.addEventListener('seeked', async () => {
      try {
        const c = document.createElement('canvas'); c.width = 480; c.height = Math.round(480 * (v.videoHeight / v.videoWidth || 9 / 16));
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        doc.thumb = await bp.call('save:thumb', doc.id, c.toDataURL('image/png'));
      } catch (e) {}
      S.saveDoc(doc, { quiet: true }); S.emit('grid'); resolve();
    }, { once: true });
    v.addEventListener('error', () => resolve(), { once: true });
    setTimeout(resolve, 15000);
  });

  let pdfjs = null;
  async function loadPdfJs() {
    if (pdfjs) return pdfjs;
    await new Promise((res, rej) => { const s = document.createElement('script'); s.src = '../node_modules/pdfjs-dist/build/pdf.min.js'; s.onload = res; s.onerror = () => rej(new Error('PDF support is missing — run Install ClearStage again to add it.')); document.head.appendChild(s); });
    pdfjs = window.pdfjsLib;
    pdfjs.GlobalWorkerOptions.workerSrc = '../node_modules/pdfjs-dist/build/pdf.worker.min.js';
    return pdfjs;
  }
  Importer.pdf = async (path, name, opts, onPage) => {
    const lib = await loadPdfJs();
    const b64 = await bp.call('read:file', path);
    const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const pdf = await lib.getDocument({ data: bin }).promise;
    const doc = M.newPresentation(name, { scope: opts.scope || 'playlist', folderId: opts.folderId || null, sourceKind: 'pdf' });
    for (let i = 1; i <= pdf.numPages; i++) {
      if (onPage) onPage(i - 1, pdf.numPages);
      const page = await pdf.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });
      const scale = Math.min(1920 / vp1.width, 1080 / vp1.height) * 1.5;
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const file = await bp.call('save:png', c.toDataURL('image/png'));
      doc.slides.push({ id: M.uid('s'), background: { color: '#000000' }, notes: '', elements: [{ id: M.uid('e'), kind: 'image', x: 0, y: 0, w: 1920, h: 1080, src: file, fit: 'fit', locked: true }] });
    }
    return doc;
  };

  let depth = 0;
  window.addEventListener('dragenter', e => { if (e.dataTransfer && Importer.isFileDrag(e.dataTransfer.types)) { depth++; document.body.classList.add('dragging-files'); } });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  const dragDone = () => { depth = 0; document.body.classList.remove('dragging-files'); };
  window.addEventListener('drop', dragDone, true);
  window.addEventListener('dragend', dragDone, true);
  window.addEventListener('blur', () => setTimeout(() => { if (!document.hasFocus()) dragDone(); }, 300));
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => e.preventDefault());
})();
