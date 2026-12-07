// Slide editor: full editor (text, images, shapes, video, web, camera, app capture, countdown, wheel),
// plus the Reflow editor (edit a whole presentation as text) and item settings (theme, song order, CCLI).
(function () {
  const { h, $, $$, toast, field, select, seg, ask } = UI;
  const M = BPModel;
  const E = window.Editor = {};
  let st = null; // { doc, idx, sel, undo:[], redo:[], root, mode, editingText }
  const FONTS = ['Segoe UI', 'Segoe UI Semibold', 'Arial', 'Arial Black', 'Calibri', 'Cambria', 'Candara', 'Century Gothic', 'Comic Sans MS', 'Consolas', 'Constantia', 'Corbel', 'Franklin Gothic Medium', 'Gabriola', 'Georgia', 'Gill Sans MT', 'Impact', 'Lucida Sans', 'Palatino Linotype', 'Segoe Print', 'Segoe Script', 'Sitka Heading', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'];
  let localFonts = null;
  async function fonts() {
    if (localFonts) return localFonts;
    try { if (window.queryLocalFonts) { const f = await window.queryLocalFonts(); localFonts = [...new Set(f.map(x => x.family))].sort(); if (localFonts.length) return localFonts; } } catch (e) {}
    return (localFonts = FONTS);
  }

  E.isOpen = () => !!st;

  E.open = (docId, opts = {}) => {
    if (window.Music && Music.isPlaylist(S.docs[docId])) return Music.open(docId);
    const doc = S.docs[docId] || (Grid.previewDoc && Grid.previewDoc.id === docId ? Grid.previewDoc : null);
    if (!doc) return;
    if (doc.type === 'media') {
      if (doc.kind !== 'image' && doc.kind !== 'video') return E.mediaOptions(doc);     // music: its playback options
      E.toSlide(doc);                                                                   // a photo / video becomes an editable slide
    }
    if (st) E.close();
    st = { doc, idx: Math.max(0, Math.min(opts.slideIndex || 0, doc.slides.length - 1)), sel: null, undo: [], redo: [], mode: opts.reflow ? 'reflow' : 'slides', tab: 'element' };
    if (opts.addSlide || !doc.slides.length) { doc.slides.push(M.newSlide(S.theme(doc.themeId) || S.defaultTheme(), '')); st.idx = doc.slides.length - 1; save(); }
    // A wheel, name picker or game: open with it selected so its settings show straight away
    { const sl = doc.slides[st.idx], one = sl && (sl.elements.find(e => e.kind === 'wheel' || e.kind === 'picker' || e.kind === 'game') || (sl.elements.length === 1 && ['image', 'video'].includes(sl.elements[0].kind) ? sl.elements[0] : null)); if (one) st.sel = one.id; }
    build();
    sideOpen(sideWanted());
    paintAll();
    if (opts.add) setTimeout(() => addEl(opts.add), 0);   // e.g. "Add a wheel to this slide"
  };
  // Borrow the real playlist / Library column while the editor is open, and put it back afterwards
  const sideWanted = () => { try { return localStorage.getItem('cs.edSide') === '1'; } catch (e) { return false; } };
  function sideOpen(on) {
    if (!st) return;
    st.sideOn = on;
    try { localStorage.setItem('cs.edSide', on ? '1' : '0'); } catch (e) {}
    const left = document.querySelector('aside.left');
    if (on && left && left.parentNode !== st.side) {
      if (!st.ph) { st.ph = document.createElement('div'); st.ph.className = 'left-ph'; left.replaceWith(st.ph); }
      st.side.appendChild(left);
    }
    if (!on) sideReturn();
    st.root.classList.toggle('side-on', on);
    st.sideBtn.title = on ? 'Tuck the playlist and Library away' : 'Show the playlist and Library';
    requestAnimationFrame(() => paintCanvas());
  }
  function sideReturn() {
    if (!st || !st.ph) return;
    const left = st.side.querySelector('aside.left');
    if (left) st.ph.replaceWith(left); else st.ph.remove();
    st.ph = null;
  }
  E.sideOpen = on => sideOpen(on);

  E.close = () => {
    if (!st) return;
    finishTextEdit();
    save(true);
    try { sideReturn(); } catch (e) {}
    st.root.remove();
    document.removeEventListener('keydown', onKey, true);
    st = null;
    S.emit('grid'); S.emit('playlist'); S.emit('library');
    // Refresh the output if the edited slide is live.
    if (S.live && S.layers.slide && S.docs[S.live.docId]) Live.goLive(S.live.entryId, S.live.docId, Math.min(S.live.index, S.slidesOf(S.docs[S.live.docId]).length - 1));
  };

  function save(now) { const sl = slide(); if (sl) for (const e of sl.elements) if (e.link) S.syncWheel(e); S.saveDoc(st.doc); }
  function snapshot() { st.undo.push(JSON.stringify(st.doc.slides.concat([{ __meta: { groups: st.doc.groups, arrangement: st.doc.arrangement } }]))); if (st.undo.length > 80) st.undo.shift(); st.redo = []; }
  function restore(json) {
    const arr = JSON.parse(json); const meta = arr.pop().__meta;
    st.doc.slides = arr; st.doc.groups = meta.groups; st.doc.arrangement = meta.arrangement;
    st.idx = Math.min(st.idx, st.doc.slides.length - 1); st.sel = null; save(); paintAll();
  }
  function undo() { if (!st.undo.length) return; st.redo.push(JSON.stringify(st.doc.slides.concat([{ __meta: { groups: st.doc.groups, arrangement: st.doc.arrangement } }]))); restore(st.undo.pop()); }
  function redo() { if (!st.redo.length) return; st.undo.push(JSON.stringify(st.doc.slides.concat([{ __meta: { groups: st.doc.groups, arrangement: st.doc.arrangement } }]))); restore(st.redo.pop()); }
  const slide = () => st.doc.slides[st.idx];
  const selEl = () => st.sel && slide() ? slide().elements.find(e => e.id === st.sel) : null;
  // Several things picked at once (Shift / Ctrl + click, or drag a box round them): they move, align and delete together
  const picks = () => { const sl = slide(); if (!sl) return []; const ids = new globalThis.Set([...(st.multi || [])]); if (st.sel) ids.add(st.sel); return sl.elements.filter(e => ids.has(e.id)); };
  const multiOn = () => picks().length > 1;
  const clearMulti = () => { if (st.multi) st.multi.clear(); };
  const togglePick = el => { st.multi = st.multi || new globalThis.Set(); if (st.sel && st.sel !== el.id) st.multi.add(st.sel); if (st.multi.has(el.id) || st.sel === el.id) { st.multi.delete(el.id); if (st.sel === el.id) st.sel = [...st.multi].pop() || null; } else { st.multi.add(el.id); st.sel = el.id; } };
  const commit = () => { save(); paintCanvas(); paintSlides(); };

  // ---------- Layout ----------
  function build() {
    const doc = st.doc;
    const nameIn = h('input.ed-name', { value: doc.name, onchange: () => { doc.name = nameIn.value || doc.name; save(); } });
    // Tool buttons: icon + label; on narrow windows only the icon shows (the label becomes the tooltip)
    const addBtn = (label, fn, title) => {
      const parts = Array.isArray(label) ? label : [label];
      const text = parts.filter(x => typeof x === 'string').join('').trim();
      return h('button.tool', { onclick: fn, title: title || text }, ...parts.map(x => typeof x === 'string' ? h('span.tool-lbl', null, x) : x));
    };
    const top = h('div.ed-top', null,
      nameIn,
      h('div.tools', null,
        addBtn([UI.icon('text', 14), ' Text'], () => addEl('text')), addBtn([UI.icon('image', 14), ' Image'], () => addEl('image')), addBtn([UI.icon('square', 14), ' Shape'], () => addEl('shape')), addBtn([UI.icon('film', 14), ' Video'], () => addEl('video')),
        h('span.tool-sep'),
        addBtn([UI.icon('globe', 14), ' Website'], () => addEl('web')), addBtn([UI.icon('camera', 14), ' Camera'], () => addEl('camera')), addBtn([UI.icon('window', 14), ' App / window'], () => addEl('capture')),
        h('span.tool-sep'),
        addBtn([UI.icon('timer', 14), ' Countdown'], () => addEl('timer')), ...Plugins.editorButtons(addBtn, addEl)),
      h('div.flex'),
      h('button.icon-btn', { title: 'Undo (Ctrl Z)', onclick: undo }, '↶'), h('button.icon-btn', { title: 'Redo (Ctrl Y)', onclick: redo }, '↷'),
      st.modeSeg = seg([['slides', 'Slides'], ['reflow', 'Reflow text']], st.mode, v => { finishTextEdit(); st.mode = v; paintAll(); }),
      h('button.btn.primary', { onclick: E.close }, 'Done'));
    st.slidesBox = h('div.ed-slides');
    st.canvasWrap = h('div.ed-canvas-wrap');
    st.canvas = h('div.ed-canvas');
    st.canvasWrap.appendChild(st.canvas);
    st.reflowBox = h('div.ed-reflow');
    st.inspector = h('div.ed-inspector');
    // Squeeze the toolbar to icons only when the labels don't fit
    const toolsEl = top.querySelector('.tools');
    const fitTools = () => { if (!toolsEl.isConnected) return; toolsEl.classList.remove('compact'); if (toolsEl.scrollWidth > toolsEl.clientWidth + 1) toolsEl.classList.add('compact'); };
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => requestAnimationFrame(fitTools)).observe(top);
    requestAnimationFrame(fitTools);
    // The playlist and Library from the main window, tucked away on the left; click the strip to open them
    st.side = h('div.ed-side');
    st.sideBtn = h('button.ed-side-tab', { title: 'Show the playlist and Library', onclick: () => sideOpen(!st.sideOn) }, UI.icon('layers', 15), h('span', null, 'Playlist & Library'));
    // Click an item in the borrowed playlist or Library to edit it here (Ctrl / Shift still select as usual)
    st.side.addEventListener('click', ev => {
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.target.closest('input, button, .count, .badge')) return;
      const pr = ev.target.closest('#playlist .row[data-id]'), lr = ev.target.closest('#library .row.lib-item[data-did]');
      let id = null;
      if (pr) { const en = S.entry(pr.dataset.id); id = en && en.type === 'doc' && en.docId; }
      else if (lr) id = lr.dataset.did;
      const d = id && S.docs[id];
      if (!d || d === st.doc || (d.type === 'media' && d.kind !== 'image' && d.kind !== 'video')) return;
      ev.stopPropagation(); ev.preventDefault();
      if (pr) Playlist.select && Playlist.select(pr.dataset.id);
      E.open(d.id);
    }, true);
    st.root = h('div.editor', null, top, h('div.ed-body', null, h('div.ed-sidewrap', null, st.sideBtn, st.side), st.slidesBox, h('div.ed-center', null, st.canvasWrap, st.reflowBox), st.inspector));
    document.body.appendChild(st.root);
    document.addEventListener('keydown', onKey, true);
    st.canvasWrap.addEventListener('mousedown', e => {
      if (!(e.target === st.canvasWrap || e.target === st.canvas || e.target.classList.contains('bp-stage') || e.target.closest('.bp-bg'))) return;
      finishTextEdit();
      if (!e.shiftKey && !e.ctrlKey) { st.sel = null; clearMulti(); }
      paintCanvas(); paintInspector();
      // Drag a box to pick everything it touches
      if (e.button !== 0 || !st.canvas) return;
      const r0 = st.canvas.getBoundingClientRect(), s = st.scale, x0 = (e.clientX - r0.left) / s, y0 = (e.clientY - r0.top) / s;
      let band = null;
      const mv = ev => {
        const x1 = (ev.clientX - r0.left) / s, y1 = (ev.clientY - r0.top) / s;
        if (!band && Math.abs(x1 - x0) + Math.abs(y1 - y0) < 6) return;
        const stage = st.canvas.querySelector('.bp-stage') || st.canvas;
        if (!band) { band = h('div.marquee'); stage.appendChild(band); }
        const L = Math.min(x0, x1), T = Math.min(y0, y1), W = Math.abs(x1 - x0), H = Math.abs(y1 - y0);
        Object.assign(band.style, { left: L + 'px', top: T + 'px', width: W + 'px', height: H + 'px', borderWidth: (1.5 / s) + 'px' });
        band._r = { L, T, R: L + W, B: T + H };
      };
      const up = () => {
        window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up);
        if (!band) return;
        const { L, T, R, B } = band._r; band.remove();
        const hit = slide().elements.filter(el => !el.hidden && !el.locked && el.x < R && el.x + el.w > L && el.y < B && el.y + el.h > T);
        st.multi = new globalThis.Set(hit.map(x => x.id)); st.sel = hit.length ? hit[hit.length - 1].id : null;
        paintCanvas(); paintInspector();
      };
      window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
    });
    // Drop images/videos straight onto the canvas.
    st.canvasWrap.addEventListener('dragover', e => e.preventDefault());
    st.canvasWrap.addEventListener('drop', async e => {
      e.preventDefault(); e.stopPropagation();
      const ids = (e.dataTransfer.getData('application/x-bp-docs') || e.dataTransfer.getData('application/x-bp-doc') || '').split(',').filter(Boolean);
      const ents = (e.dataTransfer.getData('application/x-bp-entries') || e.dataTransfer.getData('application/x-bp-entry') || '').split(',').filter(Boolean).map(id => S.entry(id)).filter(Boolean).map(en => en.docId);
      const media = [...ids, ...ents].map(id => S.docs[id]).filter(d => d && d.type === 'media' && (d.kind === 'image' || d.kind === 'video'));
      if (ids.length || ents.length) {
        if (!media.length) return toast('Only photos and videos can be dropped onto a slide.');
        snapshot();
        for (const d of media) slide().elements.push({ id: M.uid('e'), kind: d.kind, name: d.name, x: 0, y: 0, w: 1920, h: 1080, src: d.file, fit: d.scale || 'fit', loop: d.kind === 'video' && !!d.loop, muted: d.kind !== 'video' });
        st.sel = slide().elements[slide().elements.length - 1].id; commit(); paintInspector(); return;
      }
      const paths = (await Importer.dropPaths(e));
      for (const p of paths) {
        const k = M.kindOf(p);
        if (k !== 'image' && k !== 'video') { toast('Only images and videos can be dropped onto a slide.'); continue; }
        const f = await bp.call('media:copyIn', p);
        snapshot();
        slide().elements.push({ id: M.uid('e'), kind: k, x: 0, y: 0, w: 1920, h: 1080, src: f, fit: 'fit', loop: false, muted: k !== 'video' });
      }
      commit(); paintInspector();
    });
    new ResizeObserver(() => st && paintCanvas()).observe(st.canvasWrap);
  }

  function paintAll() { paintSlides(); paintCanvas(); paintInspector(); st.canvasWrap.hidden = st.mode !== 'slides'; st.reflowBox.hidden = st.mode !== 'reflow'; if (st.mode === 'reflow') paintReflow(); }

  // ---------- Slide list ----------
  function paintSlides() {
    const box = st.slidesBox; box.innerHTML = '';
    const doc = st.doc;
    doc.slides.forEach((s, i) => {
      const g = s.groupId && (doc.groups || []).find(g => g.id === s.groupId);
      const tb = h('div.ed-thumb-img');
      const card = h('div.ed-thumb' + (i === st.idx ? '.on' : ''), { draggable: true, style: g ? { '--gc': g.color } : null }, tb, h('div.ed-thumb-meta', null, h('span', null, i + 1), g ? h('span.grp', null, g.name) : null));
      card.addEventListener('click', () => { finishTextEdit(); st.idx = i; st.sel = null; paintAll(); });
      card.addEventListener('contextmenu', ev => { ev.preventDefault(); UI.menu(ev.clientX, ev.clientY, [
        { label: 'Duplicate', onClick: () => dupSlide(i) },
        { label: 'Insert blank slide after', onClick: () => { snapshot(); doc.slides.splice(i + 1, 0, M.newSlide(S.theme(doc.themeId) || S.defaultTheme(), '')); st.idx = i + 1; commit(); paintInspector(); } },
        { sep: true }, { label: 'Delete', danger: true, disabled: doc.slides.length <= 1, onClick: () => delSlide(i) }]); });
      card.addEventListener('dragstart', ev => ev.dataTransfer.setData('text/x-bp-edslide', String(i)));
      card.addEventListener('dragover', ev => { ev.preventDefault(); card.classList.add('drop-before'); });
      card.addEventListener('dragleave', () => card.classList.remove('drop-before'));
      card.addEventListener('drop', ev => { ev.preventDefault(); card.classList.remove('drop-before'); const from = +ev.dataTransfer.getData('text/x-bp-edslide'); if (isNaN(from) || from === i) return; snapshot(); const [m] = doc.slides.splice(from, 1); doc.slides.splice(from < i ? i - 1 : i, 0, m); st.idx = doc.slides.indexOf(m); commit(); });
      box.appendChild(card);
      requestAnimationFrame(() => BPRender.render(tb, { slide: s }, { mediaUrl: S.mediaUrl }));
    });
    box.appendChild(h('button.btn.wide', { onclick: () => { snapshot(); const base = slide(); const ns = base ? JSON.parse(JSON.stringify(base)) : M.newSlide(S.defaultTheme(), ''); ns.id = M.uid('s'); ns.elements.forEach(e => { e.id = M.uid('e'); if (e.kind === 'text') { e.text = ''; delete e.rich; } }); ns.elements = ns.elements.filter(e => e.kind === 'text' || e.locked); if (!ns.elements.length) ns.elements.push(M.textElement(S.theme(doc.themeId) || S.defaultTheme(), '')); ns.notes = ''; doc.slides.splice(st.idx + 1, 0, ns); st.idx++; st.sel = ns.elements[0].id; commit(); paintInspector(); } }, '＋ New slide'));
  }
  function dupSlide(i) { snapshot(); const c = JSON.parse(JSON.stringify(st.doc.slides[i])); c.id = M.uid('s'); c.elements.forEach(e => e.id = M.uid('e')); st.doc.slides.splice(i + 1, 0, c); st.idx = i + 1; commit(); }
  function delSlide(i) { if (st.doc.slides.length <= 1) return; snapshot(); st.doc.slides.splice(i, 1); st.idx = Math.min(st.idx, st.doc.slides.length - 1); st.sel = null; commit(); paintInspector(); }

  // ---------- Canvas ----------
  function paintCanvas() {
    if (!st || st.mode !== 'slides') return;
    const wrap = st.canvasWrap, c = st.canvas;
    const pad = 40;
    const s = Math.min((wrap.clientWidth - pad) / 1920, (wrap.clientHeight - pad) / 1080);
    if (!(s > 0)) return;
    c.style.width = 1920 * s + 'px'; c.style.height = 1080 * s + 'px';
    if (st.editingText) return;
    const sl = slide(); if (!sl) return;
    const stage = BPRender.render(c, { slide: sl }, { mediaUrl: S.mediaUrl });
    st.scale = s;
    // Make every element interactive.
    for (const node of stage.querySelectorAll('.bp-el')) {
      const el = sl.elements.find(e => e.id === node.dataset.id); if (!el) continue;
      node.style.cursor = el.locked ? 'default' : 'move';
      node.addEventListener('mousedown', ev => startDrag(ev, el, node, 'move'));
      node.addEventListener('dblclick', ev => { if (el.kind === 'text') startTextEdit(el, node); });
      node.addEventListener('contextmenu', ev => { ev.preventDefault(); st.sel = el.id; paintCanvas(); paintInspector(); elMenu(el, ev.clientX, ev.clientY); });
    }
    // Selection boxes: one per picked thing; handles only when a single thing is picked
    if (multiOn()) for (const p of picks()) stage.appendChild(h('div.sel-box.multi', { style: { left: p.x + 'px', top: p.y + 'px', width: p.w + 'px', height: p.h + 'px', transform: p.rotation ? `rotate(${p.rotation}deg)` : '', borderWidth: (2 / s) + 'px' } }));
    const el = multiOn() ? null : selEl();
    if (el) {
      const box = h('div.sel-box', { style: { left: el.x + 'px', top: el.y + 'px', width: el.w + 'px', height: el.h + 'px', transform: el.rotation ? `rotate(${el.rotation}deg)` : '', borderWidth: (2 / s) + 'px' } });
      if (!el.locked) for (const hd of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
        const k = h('div.handle.h-' + hd, { style: { width: (12 / s) + 'px', height: (12 / s) + 'px', margin: (-6 / s) + 'px' } });
        k.addEventListener('mousedown', ev => startDrag(ev, el, null, hd));
        box.appendChild(k);
      }
      stage.appendChild(box);
    }
    st.guides = [h('div.guide.v'), h('div.guide.hz')];
    st.guides.forEach(g => { g.hidden = true; stage.appendChild(g); });
  }

  function startDrag(ev, el, node, mode) {
    if (ev.button !== 0 || st.editingText) return;
    ev.stopPropagation(); ev.preventDefault();
    if (mode === 'move' && (ev.shiftKey || ev.ctrlKey || ev.metaKey)) { togglePick(el); paintCanvas(); paintInspector(); return; }
    const group = mode === 'move' && multiOn() && picks().includes(el) ? picks().filter(p => !p.locked) : null;
    if (!group && st.sel !== el.id) { st.sel = el.id; clearMulti(); paintCanvas(); paintInspector(); }
    if (group) return startGroupDrag(ev, group);
    if (el.locked) return;
    const s = st.scale, x0 = ev.clientX, y0 = ev.clientY, o = { x: el.x, y: el.y, w: el.w, h: el.h };
    let moved = false, snap = null;
    const nodeEl = () => st.canvas.querySelector(`.bp-el[data-id="${el.id}"]`);
    const box = () => st.canvas.querySelector('.sel-box');
    const onMove = e => {
      const dx = (e.clientX - x0) / s, dy = (e.clientY - y0) / s;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 2) return;
      if (!moved) { snapshot(); moved = true; }
      let { x, y, w, h: hh } = o;
      if (mode === 'move') { x += dx; y += dy; }
      else {
        if (mode.includes('e')) w = Math.max(20, o.w + dx);
        if (mode.includes('s')) hh = Math.max(20, o.h + dy);
        if (mode.includes('w')) { w = Math.max(20, o.w - dx); x = o.x + o.w - w; }
        if (mode.includes('n')) { hh = Math.max(20, o.h - dy); y = o.y + o.h - hh; }
        if (e.shiftKey && (mode.length === 2)) { const r = o.w / o.h; if (w / hh > r) w = hh * r; else hh = w / r; if (mode.includes('w')) x = o.x + o.w - w; if (mode.includes('n')) y = o.y + o.h - hh; }
      }
      // Snap to centre and edges of the slide
      snap = { v: false, h: false };
      if (!e.altKey) {
        const T = 10;
        if (mode === 'move') {
          if (Math.abs(x + w / 2 - 960) < T) { x = 960 - w / 2; snap.v = true; }
          if (Math.abs(y + hh / 2 - 540) < T) { y = 540 - hh / 2; snap.h = true; }
          if (Math.abs(x) < T) x = 0; if (Math.abs(y) < T) y = 0;
          if (Math.abs(x + w - 1920) < T) x = 1920 - w; if (Math.abs(y + hh - 1080) < T) y = 1080 - hh;
        }
      }
      Object.assign(el, { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(hh) });
      for (const n of [nodeEl(), box()]) if (n) Object.assign(n.style, { left: el.x + 'px', top: el.y + 'px', width: el.w + 'px', height: el.h + 'px' });
      if (st.guides) { st.guides[0].hidden = !snap.v; st.guides[1].hidden = !snap.h; }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp);
      if (moved) { commit(); paintInspector(); }
    };
    window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp);
  }

  // Move several picked things together
  function startGroupDrag(ev, group) {
    const s = st.scale, x0 = ev.clientX, y0 = ev.clientY, o = group.map(g => ({ g, x: g.x, y: g.y }));
    let moved = false;
    const onMove = e => {
      const dx = (e.clientX - x0) / s, dy = (e.clientY - y0) / s;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 2) return;
      if (!moved) { snapshot(); moved = true; }
      for (const { g, x, y } of o) {
        g.x = Math.round(x + dx); g.y = Math.round(y + dy);
        const n = st.canvas.querySelector(`.bp-el[data-id="${g.id}"]`); if (n) Object.assign(n.style, { left: g.x + 'px', top: g.y + 'px' });
      }
      const boxes = st.canvas.querySelectorAll('.sel-box.multi'); const ps = picks();
      boxes.forEach((b, i) => { const p = ps[i]; if (p) Object.assign(b.style, { left: p.x + 'px', top: p.y + 'px' }); });
    };
    const onUp = () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); if (moved) { commit(); paintInspector(); } };
    window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp);
  }

  function startTextEdit(el, node) {
    const inner = node.querySelector('.bp-text'); if (!inner) return;
    snapshot();
    st.editingText = { el, inner };
    if (el.rich) { inner.textContent = el.text; delete el.rich; }
    inner.contentEditable = 'plaintext-only';
    node.style.cursor = 'text';
    inner.focus();
    const r = document.createRange(); r.selectNodeContents(inner); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    inner.addEventListener('blur', finishTextEdit, { once: true });
    inner.addEventListener('input', () => { el.text = inner.innerText.replace(/\n$/, ''); const ta = st.inspector.querySelector('textarea.el-text'); if (ta) ta.value = el.text; });
  }
  function finishTextEdit() {
    if (!st || !st.editingText) return;
    const { el, inner } = st.editingText;
    el.text = inner.innerText.replace(/\n$/, '');
    st.editingText = null;
    commit(); paintInspector();
  }

  // ---------- Add elements ----------
  async function addEl(kind) {
    finishTextEdit();
    const sl = slide(); const theme = S.theme(st.doc.themeId) || S.defaultTheme();
    let el;
    if (kind === 'text') { el = M.textElement(theme, 'Double-click to edit'); Object.assign(el, { x: 360, y: 390, w: 1200, h: 300 }); }
    if (kind === 'shape') el = { id: M.uid('e'), kind: 'shape', shape: 'roundRect', x: 560, y: 340, w: 800, h: 400, fill: '#2a4fd6', stroke: null, radius: 30 };
    if (kind === 'image' || kind === 'video') {
      const [p] = await bp.call('dialog:open', { properties: ['openFile'], filters: [{ name: kind === 'image' ? 'Images' : 'Videos', extensions: M.MEDIA_EXT[kind] }] });
      if (!p) return;
      el = { id: M.uid('e'), kind, x: 0, y: 0, w: 1920, h: 1080, src: await bp.call('media:copyIn', p), fit: 'fit', loop: false, muted: kind === 'video' ? false : undefined };
    }
    if (kind === 'web') { const url = await ask('Website address', 'https://'); if (!url) return; el = { id: M.uid('e'), kind: 'web', x: 0, y: 0, w: 1920, h: 1080, url: /^https?:/i.test(url) ? url : 'https://' + url, zoom: 1, refresh: 0, muted: true }; }
    if (kind === 'camera') { const c = await Insert.pickCamera(); if (!c) return; el = { id: M.uid('e'), kind: 'camera', x: 0, y: 0, w: 1920, h: 1080, deviceId: c.deviceId, sourceName: c.label, fit: 'fill' }; }
    if (kind === 'capture') { const c = await Insert.pickCapture(); if (!c) return; el = { id: M.uid('e'), kind: 'capture', x: 0, y: 0, w: 1920, h: 1080, sourceId: c.id, sourceName: c.name, fit: 'fit', snapshot: await Insert.snapshot(c.id) }; }
    if (kind === 'timer') el = M.newCountdown().slides[0].elements[0];
    if (kind === 'wheel') { el = M.newWheel('', Plugins.DEFAULT_NAMES.slice()).slides[0].elements.find(e => e.kind === 'wheel'); if (sl.elements.length) Object.assign(el, { x: 1920 - 860 - 80, y: 110, w: 860, h: 860 }); }  // on a slide with things already on it: a smaller wheel to the right
    if (!el && Plugins.makeElement) el = Plugins.makeElement(kind);
    if (!el) return;
    snapshot();
    sl.elements.push(el);
    st.sel = el.id;
    commit(); paintInspector();
  }

  function elMenu(el, x, y) {
    const sl = slide();
    const isWheel = el.kind === 'wheel' || el.kind === 'picker';
    UI.menu(x, y, [
      { label: 'Copy', hint: 'Ctrl C', onClick: () => E.copyEl(el, false) },
      isWheel ? { label: 'Copy linked', icon: 'link', onClick: () => E.copyEl(el, true) } : null,
      E.clip ? { label: 'Paste', hint: 'Ctrl V', onClick: () => pasteEl() } : null,
      isWheel && el.link ? { label: 'Unlink from the other copies', onClick: () => { snapshot(); delete el.link; commit(); paintInspector(); toast('Unlinked. This one now has its own names and results.'); } } : null,
      { sep: true },
      { label: 'Duplicate', hint: 'Ctrl D', onClick: () => dupEl(el) },
      { label: 'Bring to front', onClick: () => order(el, 'front') }, { label: 'Send to back', onClick: () => order(el, 'back') },
      { label: el.locked ? 'Unlock' : 'Lock position', onClick: () => { el.locked = !el.locked; commit(); } },
      { label: 'Fill the slide', onClick: () => { snapshot(); Object.assign(el, { x: 0, y: 0, w: 1920, h: 1080, rotation: 0 }); commit(); paintInspector(); } },
      { sep: true }, { label: 'Delete', danger: true, hint: 'Del', onClick: () => delEl(el) }
    ].filter(Boolean));
  }
  // Copy an element; a wheel / name picker can be copied linked (copies share names and results)
  E.copyEl = (el, linked) => {
    const isWheel = el.kind === 'wheel' || el.kind === 'picker';
    if (linked && isWheel) { if (!el.link) { snapshot(); el.link = M.uid('w'); commit(); paintInspector(); } E.clip = JSON.stringify(el); }
    else { const c = JSON.parse(JSON.stringify(el)); if (isWheel) { delete c.link; c.removed = []; delete c.pending; delete c.lastWinner; } E.clip = JSON.stringify(c); }
    toast((isWheel ? (linked ? 'Linked wheel' : 'Wheel') : 'Copied') + (isWheel ? ' copied' : '') + '. Paste it on any slide (Ctrl V here, or right-click a slide).');
  };
  function pasteEl() {
    if (!E.clip) return; snapshot(); const parsed = JSON.parse(E.clip);
    if (Array.isArray(parsed)) { const ids = []; for (const c of parsed) { c.id = M.uid('e'); slide().elements.push(c); ids.push(c.id); } st.multi = new globalThis.Set(ids); st.sel = ids[ids.length - 1]; commit(); paintInspector(); return; }
    const c = parsed; c.id = M.uid('e');
    if (c.link) { const src = S.linkedWheels(c.link)[0]; if (src) for (const k of ['entries', 'removed', 'pending', 'lastWinner']) { if (src.el[k] === undefined) delete c[k]; else c[k] = JSON.parse(JSON.stringify(src.el[k])); } }
    slide().elements.push(c); st.sel = c.id; commit(); paintInspector();
  }
  function dupEl(el) { snapshot(); const c = JSON.parse(JSON.stringify(el)); c.id = M.uid('e'); c.x += 30; c.y += 30; slide().elements.push(c); st.sel = c.id; commit(); paintInspector(); }
  function delEl(el) { snapshot(); slide().elements = slide().elements.filter(e => e !== el); st.sel = null; commit(); paintInspector(); }
  function order(el, where) { snapshot(); const a = slide().elements; a.splice(a.indexOf(el), 1); if (where === 'front') a.push(el); else a.unshift(el); commit(); }

  // ---------- Inspector ----------
  function num(label, obj, key, opts = {}) {
    const i = h('input.input.num', { type: 'number', value: Math.round((obj[key] || 0) * (opts.mul || 1) * 100) / 100, step: opts.step || 1, min: opts.min, max: opts.max });
    i.addEventListener('change', () => { snapshot(); obj[key] = (+i.value || 0) / (opts.mul || 1); commit(); });
    return field(label, i);
  }
  function color(label, obj, key, allowNone) {
    const v = obj[key];
    const i = h('input.color', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(v || '') ? v : (String(v || '').slice(0, 7).match(/^#[0-9a-f]{6}$/i) ? v.slice(0, 7) : '#ffffff') });
    i.addEventListener('input', () => { obj[key] = i.value; commit(); });
    i.addEventListener('change', () => snapshot());
    const wrap = h('div.row-flex', null, i);
    if (allowNone) wrap.appendChild(h('button.btn.small' + (!v ? '.on' : ''), { onclick: () => { snapshot(); obj[key] = null; commit(); paintInspector(); } }, 'None'));
    return field(label, wrap);
  }
  function check(label, obj, key, after) {
    const c = h('input', { type: 'checkbox', checked: !!obj[key] });
    c.addEventListener('change', () => { snapshot(); obj[key] = c.checked; commit(); if (after) after(); });
    return h('label.check', null, c, label);
  }
  function textInput(label, obj, key, opts = {}) {
    const i = opts.multiline ? h('textarea.input', { rows: opts.rows || 4 }) : h('input.input', { type: 'text', placeholder: opts.placeholder || '' });
    i.value = obj[key] || '';
    i.addEventListener('change', () => { snapshot(); obj[key] = i.value; if (opts.after) opts.after(); commit(); });
    return field(label, i, opts.hint);
  }

  function paintInspector() {
    const box = st.inspector; box.innerHTML = '';
    const el = selEl();
    const tabs = h('div.ins-tabs', null,
      ...[['element', el ? kindName(el) : 'Element'], ['slide', 'Slide'], ['item', st.doc.isSong ? 'Song' : 'Item']].map(([k, l]) => h('button' + (st.tab === k ? '.on' : ''), { onclick: () => { st.tab = k; paintInspector(); } }, l)));
    box.appendChild(tabs);
    const body = h('div.ins-body'); box.appendChild(body);
    if (st.tab === 'element' && multiOn()) { layersPanel(body); multiInspector(body); }
    else if (st.tab === 'element') { layersPanel(body); if (el) elementInspector(body, el); else body.appendChild(h('p.muted', null, 'Click something on the slide to change it, or add text, images and more from the toolbar.')); }
    if (st.tab === 'slide') slideInspector(body);
    if (st.tab === 'item') itemInspector(body);
  }
  // Several things picked: line them up, keep them together, or remove them
  function multiInspector(body) {
    const ps = picks();
    const L = Math.min(...ps.map(p => p.x)), T = Math.min(...ps.map(p => p.y)), R = Math.max(...ps.map(p => p.x + p.w)), B = Math.max(...ps.map(p => p.y + p.h));
    const align = fn => { snapshot(); ps.forEach(p => { if (!p.locked) fn(p); }); commit(); paintInspector(); };
    const b = (label, fn, title) => h('button.btn.small', { title, onclick: fn }, label);
    body.appendChild(h('p', null, h('b', null, ps.length + ' things picked'), h('span.muted', null, ' · drag any of them to move them together, Shift+click to add or remove one')));
    body.appendChild(field('Line up', h('div.row-flex.wrap', null,
      b('Left', () => align(p => p.x = L)), b('Centre', () => align(p => p.x = Math.round((L + R) / 2 - p.w / 2))), b('Right', () => align(p => p.x = R - p.w)),
      b('Top', () => align(p => p.y = T)), b('Middle', () => align(p => p.y = Math.round((T + B) / 2 - p.h / 2))), b('Bottom', () => align(p => p.y = B - p.h)))));
    body.appendChild(field('On the slide', h('div.row-flex.wrap', null,
      b('Centre all on the slide', () => { const dx = Math.round(960 - (L + R) / 2), dy = Math.round(540 - (T + B) / 2); align(p => { p.x += dx; p.y += dy; }); }),
      b('Bring to front', () => { snapshot(); const a = slide().elements; ps.forEach(p => { a.splice(a.indexOf(p), 1); a.push(p); }); commit(); paintInspector(); }),
      b('Send to back', () => { snapshot(); const a = slide().elements; ps.slice().reverse().forEach(p => { a.splice(a.indexOf(p), 1); a.unshift(p); }); commit(); paintInspector(); }))));
    body.appendChild(h('div.row-flex', null,
      h('button.btn.small', { onclick: () => { snapshot(); const ids = []; for (const p of ps) { const c = JSON.parse(JSON.stringify(p)); c.id = M.uid('e'); c.x += 30; c.y += 30; slide().elements.push(c); ids.push(c.id); } st.multi = new globalThis.Set(ids); st.sel = ids[ids.length - 1]; commit(); paintInspector(); } }, 'Duplicate'),
      h('button.btn.small.danger', { onclick: () => { snapshot(); slide().elements = slide().elements.filter(x => !ps.includes(x)); st.sel = null; clearMulti(); commit(); paintInspector(); } }, 'Delete ' + ps.length)));
  }
  // Layers: everything on the slide, top layer first. Click to select, drag or use the arrows to restack,
  // hide something without deleting it, or lock it so it can't be moved by accident.
  const ICON = { text: 'text', image: 'image', video: 'film', shape: 'square', web: 'globe', camera: 'camera', capture: 'window', timer: 'timer', wheel: 'wheel', picker: 'users', ticker: 'ticker', game: 'trophy', backdrop: 'image' };
  const layerName = el => el.name || (el.kind === 'text' ? String(el.text || '').split('\n')[0].slice(0, 40) || 'Text' : (el.kind === 'image' || el.kind === 'video') && el.src ? String(el.src).replace(/^.*[\\/]/, '').replace(/^[0-9a-f]{8,}[-_]/i, '').replace(/\.[^.]+$/, '') || kindName(el) : kindName(el));
  function layersPanel(body) {
    const sl = slide(); if (!sl || !sl.elements.length) return;
    const a = sl.elements, list = h('div.layers');
    const move = (el, to) => { snapshot(); a.splice(a.indexOf(el), 1); a.splice(Math.max(0, Math.min(a.length, to)), 0, el); commit(); paintInspector(); };
    a.slice().reverse().forEach(el => {
      const i = a.indexOf(el);
      const row = h('div.layer' + (st.sel === el.id || (st.multi && st.multi.has(el.id)) ? '.on' : '') + (el.hidden ? '.off' : ''), { draggable: true, title: 'Click to select · drag to restack · double-click to rename' },
        h('span.layer-ico', null, UI.icon(ICON[el.kind] || 'layers', 14)),
        h('span.layer-name', null, layerName(el)),
        h('button.icon-btn.tiny', { title: 'Move up (in front)', disabled: i === a.length - 1, onclick: ev => { ev.stopPropagation(); move(el, i + 1); } }, h('span.flip-y', null, UI.icon('chev', 13))),
        h('button.icon-btn.tiny', { title: 'Move down (behind)', disabled: i === 0, onclick: ev => { ev.stopPropagation(); move(el, i - 1); } }, UI.icon('chev', 13)),
        h('button.icon-btn.tiny' + (el.hidden ? '.dim' : ''), { title: el.hidden ? 'Show' : 'Hide', onclick: ev => { ev.stopPropagation(); snapshot(); el.hidden = !el.hidden; if (el.hidden && st.sel === el.id) st.sel = null; commit(); paintInspector(); } }, UI.icon('eye', 13)),
        h('button.icon-btn.tiny' + (el.locked ? '' : '.dim'), { title: el.locked ? 'Unlock' : 'Lock position', onclick: ev => { ev.stopPropagation(); snapshot(); el.locked = !el.locked; commit(); paintInspector(); } }, UI.icon('lock', 13)));
      row.addEventListener('click', ev => { if (el.hidden) return; if (ev.shiftKey || ev.ctrlKey || ev.metaKey) togglePick(el); else { st.sel = el.id; clearMulti(); } paintCanvas(); paintInspector(); });
      row.addEventListener('dblclick', async () => { const v = await UI.ask('Layer name', layerName(el)); if (v === null) return; snapshot(); if (v.trim()) el.name = v.trim(); else delete el.name; commit(); paintInspector(); });
      row.addEventListener('dragstart', e => { e.dataTransfer.setData('application/x-bp-layer', el.id); e.dataTransfer.effectAllowed = 'move'; });
      row.addEventListener('dragover', e => { if (![...e.dataTransfer.types].includes('application/x-bp-layer')) return; e.preventDefault(); e.stopPropagation(); const r = row.getBoundingClientRect(); row.classList.toggle('drop-above', e.clientY < r.top + r.height / 2); row.classList.toggle('drop-below', e.clientY >= r.top + r.height / 2); });
      row.addEventListener('dragleave', () => row.classList.remove('drop-above', 'drop-below'));
      row.addEventListener('drop', e => {
        const id = e.dataTransfer.getData('application/x-bp-layer'); if (!id) return; e.preventDefault(); e.stopPropagation();
        const above = row.classList.contains('drop-above'); row.classList.remove('drop-above', 'drop-below');
        const src = a.find(x => x.id === id); if (!src || src === el) return;
        snapshot(); a.splice(a.indexOf(src), 1); const j = a.indexOf(el); a.splice(above ? j + 1 : j, 0, src); commit(); paintInspector();
      });
      list.appendChild(row);
    });
    body.appendChild(h('div.layers-box', null, h('div.layers-head', null, UI.icon('layers', 13), ' Layers', h('span.muted', null, 'top first')), list));
  }
  const kindName = el => ({ text: 'Text', image: 'Image', video: 'Video', shape: 'Shape', web: 'Website', camera: 'Camera', capture: 'App / window', timer: 'Countdown', wheel: 'Wheel', picker: 'Name picker', ticker: 'Ticker', backdrop: 'Background', game: (window.BPGames && BPGames.TYPES[el.game] || {}).name || 'Game' })[el.kind] || 'Element';

  async function elementInspector(body, el) {
    if (el.kind === 'text' || el.kind === 'timer') {
      const sty = el.style;
      if (el.kind === 'text') {
        const ta = h('textarea.input.el-text', { rows: 5 }); ta.value = el.text || '';
        ta.addEventListener('input', () => { el.text = ta.value; delete el.rich; commit(); });
        ta.addEventListener('focus', () => snapshot());
        body.appendChild(field('Text', ta));
        if (el.rich) body.appendChild(h('p.hint', null, 'Imported formatting is kept until you edit this text.'));
      } else timerFields(body, el);
      const fontSel = h('select.input');
      for (const f of await fonts()) fontSel.appendChild(h('option', { value: f, selected: f === sty.font }, f));
      if (![...fontSel.options].some(o => o.value === sty.font)) fontSel.appendChild(h('option', { value: sty.font, selected: true }, sty.font));
      fontSel.addEventListener('change', () => { snapshot(); sty.font = fontSel.value; commit(); });
      body.appendChild(field('Font', fontSel));
      body.appendChild(h('div.grid2', null, num('Size', sty, 'size', { min: 8 }), color('Colour', sty, 'color')));
      body.appendChild(h('div.row-flex.wrap', null,
        h('button.btn.small' + (sty.bold ? '.on' : ''), { onclick: () => { snapshot(); sty.bold = !sty.bold; commit(); paintInspector(); } }, h('b', null, 'B')),
        h('button.btn.small' + (sty.italic ? '.on' : ''), { onclick: () => { snapshot(); sty.italic = !sty.italic; commit(); paintInspector(); } }, h('i', null, 'I')),
        h('button.btn.small' + (sty.uppercase ? '.on' : ''), { onclick: () => { snapshot(); sty.uppercase = !sty.uppercase; commit(); paintInspector(); } }, 'AA'),
        h('button.btn.small' + (sty.shadow ? '.on' : ''), { onclick: () => { snapshot(); sty.shadow = !sty.shadow; commit(); paintInspector(); } }, 'Shadow')));
      body.appendChild(field('Align', seg([['left', 'Left'], ['center', 'Centre'], ['right', 'Right']], sty.align || 'center', v => { snapshot(); sty.align = v; commit(); })));
      body.appendChild(field('Vertical', seg([['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']], sty.valign || 'middle', v => { snapshot(); sty.valign = v; commit(); })));
      if (el.kind === 'text') {
        body.appendChild(check('Shrink text to fit the box', sty, 'autoFit'));
        body.appendChild(h('div.grid2', null, num('Line spacing', sty, 'lineHeight', { step: 0.05, min: 0.6 }), num('Padding', sty, 'padding', { min: 0 })));
        body.appendChild(color('Box fill', sty, 'fill', true));
        body.appendChild(num('Corner radius', sty, 'radius', { min: 0 }));
        const ol = sty.outline || {};
        body.appendChild(h('div.grid2', null, field('Outline', h('div.row-flex', null, (() => { const c = h('input', { type: 'checkbox', checked: !!sty.outline }); c.addEventListener('change', () => { snapshot(); sty.outline = c.checked ? { width: 3, color: '#000000' } : null; commit(); paintInspector(); }); return c; })())), sty.outline ? color('Outline colour', ol, 'color') : h('span')));
      }
    }
    if (el.kind === 'image' || el.kind === 'video') {
      body.appendChild(h('button.btn.wide', { onclick: async () => { const [p] = await bp.call('dialog:open', { properties: ['openFile'], filters: [{ name: 'Media', extensions: M.MEDIA_EXT[el.kind] }] }); if (!p) return; snapshot(); el.src = await bp.call('media:copyIn', p); commit(); } }, 'Replace ' + el.kind + '…'));
      body.appendChild(field('Fit', seg([['fit', 'Fit'], ['fill', 'Fill'], ['stretch', 'Stretch']], el.fit || 'fit', v => { snapshot(); el.fit = v; commit(); })));
      if (el.kind === 'image') body.appendChild(num('Corner radius', el, 'radius', { min: 0 }));
      if (el.kind === 'video') {
        // Start / end: play only part of the video
        const fmt = t => UI.fmtTime(t || 0);
        body.appendChild(field('Plays', h('div.row-flex', null,
          h('span.muted', null, (el.inPoint || el.outPoint) ? fmt(el.inPoint) + ' – ' + (el.outPoint ? fmt(el.outPoint) : 'end') : 'The whole video'),
          h('button.btn.small', { onclick: () => trimVideo(el) }, UI.icon('cut', 12), ' Start & end…'),
          (el.inPoint || el.outPoint) ? h('button.btn.small.ghost', { title: 'Play the whole video again', onclick: () => { snapshot(); delete el.inPoint; delete el.outPoint; commit(); paintInspector(); } }, 'Reset') : null)));
        body.appendChild(check('Loop', el, 'loop'));
        body.appendChild(check('Mute', el, 'muted'));
        body.appendChild(check('Go to next slide when the video ends', slide(), 'advanceOnVideoEnd'));
      }
    }
    if (el.kind === 'shape') {
      body.appendChild(field('Shape', seg([['rect', 'Square'], ['roundRect', 'Rounded'], ['ellipse', 'Circle']], el.shape, v => { snapshot(); el.shape = v; if (v === 'roundRect' && !el.radius) el.radius = 30; commit(); paintInspector(); })));
      body.appendChild(color('Fill', el, 'fill', true));
      if (el.shape === 'roundRect') body.appendChild(num('Corner radius', el, 'radius', { min: 0 }));
      const so = el.stroke || {};
      body.appendChild(h('div.grid2', null, field('Border', (() => { const c = h('input', { type: 'checkbox', checked: !!el.stroke }); c.addEventListener('change', () => { snapshot(); el.stroke = c.checked ? { width: 6, color: '#ffffff' } : null; commit(); paintInspector(); }); return c; })()), el.stroke ? color('Border colour', so, 'color') : h('span')));
      if (el.stroke) body.appendChild(num('Border width', so, 'width', { min: 1 }));
    }
    if (el.kind === 'web') {
      body.appendChild(textInput('Address', el, 'url', { placeholder: 'https://' , after: () => { if (el.url && !/^https?:/i.test(el.url)) el.url = 'https://' + el.url; } }));
      body.appendChild(h('div.grid2', null, num('Zoom %', el, 'zoom', { mul: 100, step: 5, min: 25 }), num('Refresh (sec)', el, 'refresh', { min: 0 })));
      body.appendChild(num('Scroll down (px)', el, 'scrollY', { min: 0 }));
      body.appendChild(check('Mute website sound', el, 'muted'));
      body.appendChild(h('button.btn.wide', { onclick: () => bp.call('web:login', el.url) }, 'Open site to sign in'));
      body.appendChild(h('p.hint', null, 'Sign-ins are remembered and used on the output. The site only loads on the output screen; here you see a placeholder.'));
    }
    if (el.kind === 'camera') {
      body.appendChild(h('button.btn.wide', { onclick: async () => { const c = await Insert.pickCamera(); if (c) { snapshot(); el.deviceId = c.deviceId; el.sourceName = c.label; commit(); paintInspector(); } } }, 'Camera: ' + (el.sourceName || 'choose…')));
      body.appendChild(field('Fit', seg([['fit', 'Fit'], ['fill', 'Fill']], el.fit || 'fill', v => { snapshot(); el.fit = v; commit(); })));
    }
    if (el.kind === 'capture') {
      body.appendChild(h('button.btn.wide', { onclick: async () => { const c = await Insert.pickCapture(); if (c) { snapshot(); el.sourceId = c.id; el.sourceName = c.name; el.snapshot = await Insert.snapshot(c.id, el.id); commit(); paintInspector(); } } }, 'Showing: ' + (el.sourceName || 'choose…')));
      body.appendChild(field('Fit', seg([['fit', 'Fit'], ['fill', 'Fill / crop']], el.fit || 'fit', v => { snapshot(); el.fit = v; commit(); })));
      body.appendChild(check('Hide mouse pointer', el, 'hideCursor'));
      body.appendChild(h('p.hint', null, 'The window is shown live on the output. If the app is closed, the slide shows a message instead.'));
    }
    if (el.kind === 'wheel' || el.kind === 'picker') wheelFields(body, el);
    if (el.kind === 'ticker') tickerFields(body, el);
    if (el.kind === 'game') gameFields(body, el);
    if (el.kind === 'backdrop') { backdropFields(body, el); return; }
    // Position (all)
    body.appendChild(h('div.ins-sep'));
    body.appendChild(h('div.grid4', null, num('X', el, 'x'), num('Y', el, 'y'), num('W', el, 'w', { min: 1 }), num('H', el, 'h', { min: 1 })));
    body.appendChild(h('div.grid2', null, num('Rotate °', el, 'rotation'), num('Opacity %', el, 'opacity', { mul: 100, min: 0, max: 100 })));
    if (el.opacity === undefined) el.opacity = 1;
    body.appendChild(h('div.row-flex.wrap', null,
      h('button.btn.small', { onclick: () => order(el, 'front') }, 'To front'), h('button.btn.small', { onclick: () => order(el, 'back') }, 'To back'),
      h('button.btn.small', { onclick: () => dupEl(el) }, 'Duplicate'), h('button.btn.small.danger', { onclick: () => delEl(el) }, 'Delete')));
  }

  function timerFields(body, el) {
    body.appendChild(field('Type', seg([['duration', 'Countdown'], ['totime', 'Count to a time'], ['stopwatch', 'Stopwatch'], ['clock', 'Clock']], el.mode, v => { snapshot(); el.mode = v; if (v === 'totime' && typeof el.value !== 'string') el.value = '09:00'; if (v === 'duration' && typeof el.value !== 'number') el.value = 300; commit(); paintInspector(); })));
    if (el.mode === 'duration') {
      const i = h('input.input', { type: 'text', value: BPRender.fmtTime(el.value || 0) });
      i.addEventListener('change', () => { const m = i.value.trim().match(/^(?:(\d+):)?(\d+)(?::(\d+))?$/); if (!m) return; let sec = m[3] !== undefined ? (+m[1] || 0) * 3600 + (+m[2]) * 60 + (+m[3]) : (+m[1] || 0) * 60 + (+m[2]); snapshot(); el.value = sec; commit(); });
      body.appendChild(field('Length (m:ss)', i));
    }
    if (el.mode === 'totime') { const i = h('input.input', { type: 'time', value: el.value || '09:00' }); i.addEventListener('change', () => { snapshot(); el.value = i.value; commit(); }); body.appendChild(field('Count down to', i)); }
    if (el.mode === 'clock') { body.appendChild(check('24-hour time', el, 'clock24')); body.appendChild(check('Show seconds', el, 'showSeconds')); body.appendChild(check('Hide am / pm', el, 'hideAmPm')); return; }
    if (el.mode === 'stopwatch') { body.appendChild(h('p.hint', null, 'Starts from 0:00 when the slide goes live. Use Restart timer in the live panel to start again.')); return; }
    body.appendChild(textInput('Text when finished', el, 'endText', { placeholder: 'e.g. Starting now' }));
    body.appendChild(check('Keep counting past zero (shows −0:12)', el, 'allowNegative'));
  }

  function wheelFields(body, el) {
    // Size and the slide behind it: the wheel is just a layer, so it can sit small on any slide
    const sizeTo = (w, pos) => { snapshot(); const hh = Math.round(w * (w >= 1920 ? 1080 / 1920 : 1)); Object.assign(el, { w, h: Math.min(1080, hh) }); el.x = pos === 'left' ? 80 : pos === 'right' ? 1920 - el.w - 80 : Math.round((1920 - el.w) / 2); el.y = Math.round((1080 - el.h) / 2); commit(); paintInspector(); };
    body.appendChild(field('Size', h('div.row-flex.wrap', null,
      h('button.btn.small', { onclick: () => { snapshot(); Object.assign(el, { x: 0, y: 0, w: 1920, h: 1080 }); commit(); paintInspector(); } }, 'Full screen'),
      h('button.btn.small', { onclick: () => sizeTo(860, 'centre') }, 'Medium'),
      h('button.btn.small', { onclick: () => sizeTo(560, 'right') }, 'Small, right'),
      h('button.btn.small', { onclick: () => sizeTo(560, 'left') }, 'Small, left'))));
    const bg = slide().background || {};
    body.appendChild(field('Background', h('div.row-flex.wrap', null,
      h('button.btn.small', { onclick: async () => { const r = await Backgrounds.pick({ title: 'Background behind the wheel' }); if (!r) return; snapshot(); dropBackdrop(slide()); const b = slide().background = slide().background || { color: '#000000' }; b.media = r.file; b.kind = r.kind; b.scale = 'fill'; if (r.kind === 'video') b.loop = true; commit(); paintInspector(); } }, bg.media ? 'Change background…' : 'Add a background…'),
      h('button.btn.small', { onclick: async () => { const [p] = await bp.call('dialog:open', { properties: ['openFile'], filters: [{ name: 'Images & video', extensions: [...M.MEDIA_EXT.image, ...M.MEDIA_EXT.video] }] }); if (!p) return; snapshot(); dropBackdrop(slide()); const b = slide().background = slide().background || { color: '#000000' }; b.media = await bp.call('media:copyIn', p); b.kind = M.kindOf(p); b.scale = 'fill'; if (b.kind === 'video') b.loop = true; commit(); paintInspector(); } }, 'From a file…'),
      bg.media || (bg.color && bg.color !== '#000000') ? h('button.btn.small', { onclick: () => { snapshot(); slide().background = { color: '#000000' }; commit(); paintInspector(); } }, 'None') : null)));
    // Copy it to other slides: linked copies share names and results, separate copies have their own
    const links = el.link ? S.linkedWheels(el.link).length : 0;
    body.appendChild(field('Copies', h('div', null,
      h('div.row-flex.wrap', null,
        h('button.btn.small', { title: 'Copy, then paste on another slide (Ctrl V in the editor, or right-click a slide). Every linked copy shows the same names and results.', onclick: () => E.copyEl(el, true) }, UI.icon('link', 13), ' Copy linked'),
        h('button.btn.small', { title: 'Copy, then paste on another slide. The copy gets its own names and results.', onclick: () => E.copyEl(el, false) }, UI.icon('copy', 13), ' Copy separate'),
        el.link ? h('button.btn.small', { title: 'Stop sharing with the other copies; this one keeps its names and results', onclick: () => { snapshot(); delete el.link; commit(); paintInspector(); toast('Unlinked. This wheel now has its own names and results.'); } }, 'Unlink') : null),
      el.link ? h('p.muted.small', null, UI.icon('link', 12), ' Linked with ' + (links - 1) + ' other cop' + (links - 1 === 1 ? 'y' : 'ies') + ': names and results are shared.') : null)));
    body.appendChild(textInput(el.kind === 'picker' ? 'Title' : 'Title above the wheel', el, 'title', { placeholder: 'Optional' }));
    body.appendChild(textInput('Result wording', el, 'resultText', { placeholder: 'e.g. {name} can go!  ({name} is replaced by the pick)' }));
    body.appendChild(perName(el));
    body.appendChild(h('div.row-flex.wrap', null,
      h('button.btn.small', { title: 'Load a saved set of names and settings', onclick: ev => { const r = ev.currentTarget.getBoundingClientRect(); UI.menu(r.left, r.bottom + 4, Plugins.templateMenu(el.kind, t => { snapshot(); Plugins.applyTemplate(el, t); commit(); paintInspector(); })); } }, 'Templates ▾'),
      h('button.btn.small', { title: 'Save these names and settings for next time', onclick: async () => { await Plugins.saveTemplate(el); } }, 'Save as template…'),
      h('button.btn.small', { onclick: async () => { const [p] = await bp.call('dialog:open', { properties: ['openFile'], filters: [{ name: 'CSV / text', extensions: ['csv', 'txt'] }] }); if (!p) return; snapshot(); el.entries = await bp.call('csv:parse', p); el.removed = []; commit(); paintInspector(); } }, 'Import CSV…')));
    body.appendChild(check('Remove each name after it\'s picked', el, 'removeAfterPick'));
    body.appendChild(check(el.kind === 'picker' ? 'Sounds while picking' : 'Tick sound while spinning', el, 'sound'));
    body.appendChild(check('Confetti with the result', Object.assign(el, { confetti: el.confetti !== false }), 'confetti'));
    body.appendChild(check('Reduced motion (fade to the result)', el, 'reducedMotion'));
    body.appendChild(num(el.kind === 'picker' ? 'Pick time (sec)' : 'Spin time (sec)', el, 'spinSeconds', { min: 1, max: 30 }));
    if ((el.removed || []).length) body.appendChild(h('div.row-flex', null, h('span.muted', null, 'Already picked: ' + el.removed.join(', ')), h('button.btn.small', { onclick: () => { snapshot(); el.removed = []; delete el.pending; commit(); paintInspector(); } }, 'Reset')));
    const colors = h('input.input', { type: 'text', value: (el.colors || []).join(', '), placeholder: 'e.g. #0b1f3a, #c8a24a' });
    colors.addEventListener('change', () => { snapshot(); el.colors = colors.value.split(/[ ,]+/).filter(c => /^#[0-9a-f]{3,8}$/i.test(c)); commit(); paintInspector(); });
    body.appendChild(field('Colour pattern (optional)', colors));
  }

  // ---- One row per name: its segment colour and a winner sound ----
  const PALETTE = ['#e0457b', '#3d7bfd', '#f5a623', '#1d8a4f', '#9b5de5', '#20b2aa', '#c4322b', '#ff7a45', '#2f4f9d', '#8bc34a'];
  const fmtT = t => { t = Math.max(0, +t || 0); const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); };
  const parseT = v => { const m = String(v).trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/); return m ? (+m[1] || 0) * 60 + (+m[2]) : null; };
  function perName(el) {
    const wrap = h('div.wn-list');
    const isWheel = el.kind !== 'picker';
    const base = el.colors && el.colors.length ? el.colors : PALETTE;
    const entries = el.entries || [];
    wrap.append(h('div.wn-head', null, h('span', null, isWheel ? 'Options' : 'Names'), h('span.hint', null, 'Drop a song on one to play when it wins')));
    // Renaming keeps its colour, sound and "already picked" state
    const moveKey = (obj, from, to) => { if (!obj || !(from in obj)) return obj; const o = Object.assign({}, obj); if (to) o[to] = o[from]; delete o[from]; return o; };
    const rename = (i, v) => {
      const entries = el.entries || [], old = entries[i], nv = v.trim();
      if (nv === old) return;
      snapshot();
      if (!nv) { removeAt(i, true); return; }
      el.entries = entries.map((e, k) => k === i ? nv : e);
      el.segColors = moveKey(el.segColors, old, nv); el.winSounds = moveKey(el.winSounds, old, nv);
      el.removed = (el.removed || []).map(r => r === old ? nv : r); if (el.pending === old) el.pending = nv;
      commit(); paintInspector();
    };
    const removeAt = (i, noSnap) => {
      const entries = el.entries || [], old = entries[i]; if (!noSnap) snapshot();
      el.entries = entries.filter((e, k) => k !== i);
      if (!el.entries.includes(old)) { el.segColors = moveKey(el.segColors, old); el.winSounds = moveKey(el.winSounds, old); el.removed = (el.removed || []).filter(r => r !== old); if (el.pending === old) delete el.pending; }
      commit(); paintInspector();
    };
    const addAnother = () => {
      const entries = el.entries || [];
      snapshot(); let n = entries.length + 1, nm; do { nm = (isWheel ? 'Option ' : 'Name ') + n++; } while (entries.includes(nm));
      el.entries = [...entries, nm]; commit(); paintInspector();
      requestAnimationFrame(() => { const ins = st.inspector.querySelectorAll('.wn-input'); const last = ins[ins.length - 1]; if (last) { last.focus(); last.select(); } });
    };
    const soundBtn = name => {
      const snd = (el.winSounds || {})[name], any = name === '*';
      if (snd) return [
        h('button.wn-snd.on', { title: 'Change the part that plays', onclick: () => trimSound(el, name) }, UI.icon('music', 13), h('span', null, fmtT(snd.start) + '–' + (snd.end ? fmtT(snd.end) : 'end'))),
        h('button.wn-x', { title: 'Remove the sound', onclick: () => { snapshot(); el.winSounds = moveKey(el.winSounds, name); commit(); paintInspector(); } }, UI.icon('x', 12))];
      return [h('button.wn-snd', { title: 'Choose a song or sound for when ' + (any ? 'anyone else' : name) + ' wins', onclick: async () => {
        const [p] = await bp.call('dialog:open', { properties: ['openFile'], filters: [{ name: 'Audio', extensions: M.MEDIA_EXT.audio.concat(M.MEDIA_EXT.video) }] });
        if (p) addSound(el, name, p);
      } }, UI.icon('music', 13), ' Sound')];
    };
    const dropOn = (row, name) => {
      row.addEventListener('dragover', e => { if (e.dataTransfer.Importer.isFileDrag(types)) { e.preventDefault(); e.stopPropagation(); row.classList.add('drop'); } });
      row.addEventListener('dragleave', () => row.classList.remove('drop'));
      row.addEventListener('drop', async e => { e.preventDefault(); e.stopPropagation(); row.classList.remove('drop'); const [p] = (await Importer.dropPaths(e)); if (p) addSound(el, name, p); });
    };
    entries.forEach((name, i) => {
      const row = h('div.wn-row');
      if (isWheel) {
        const cur = (el.segColors || {})[name] || base[i % base.length];
        const c = h('input.wn-color', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(cur) ? cur : '#3d7bfd', title: 'Colour' + ((el.segColors || {})[name] ? '' : ' (automatic)') });
        c.addEventListener('change', () => { snapshot(); el.segColors = Object.assign({}, el.segColors, { [name]: c.value }); commit(); paintInspector(); });
        row.append(c);
      }
      const inp = h('input.input.wn-input', { value: name, placeholder: isWheel ? 'Option' : 'Name', maxlength: 80 });
      inp.addEventListener('change', () => rename(i, inp.value));
      // Enter goes to the next box (or adds another at the end)
      inp.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return; e.preventDefault();
        const last = i === (el.entries || []).length - 1;
        if (inp.value.trim() !== name) rename(i, inp.value);     // repaints the list
        if (last) return addAnother();
        requestAnimationFrame(() => { const nx = st.inspector.querySelectorAll('.wn-input')[i + 1]; if (nx) { nx.focus(); nx.select(); } });
      });
      row.append(inp, ...soundBtn(name));
      if ((el.removed || []).includes(name)) row.classList.add('picked'), row.title = 'Already picked — press Reset to put it back';
      row.append(h('button.wn-x.wn-del', { title: 'Remove this ' + (isWheel ? 'option' : 'name'), onclick: () => removeAt(i) }, UI.icon('trash', 13)));
      dropOn(row, name);
      wrap.append(row);
    });
    wrap.append(h('button.btn.wn-add', { onclick: addAnother }, '＋ Add another'));
    if (entries.length) {
      const any = h('div.wn-row.wn-any', null, h('span.wn-dot', null, '★'), h('span.wn-name', null, 'Everyone without a sound'), ...soundBtn('*'));
      dropOn(any, '*'); wrap.append(any);
    }
    return wrap;
  }
  async function addSound(el, name, p) {
    const ext = (p.split('.').pop() || '').toLowerCase();
    if (!M.MEDIA_EXT.audio.includes(ext) && !M.MEDIA_EXT.video.includes(ext)) return toast('That isn’t a sound or song file', 'warn');
    const file = await bp.call('media:copyIn', p);
    snapshot(); el.winSounds = Object.assign({}, el.winSounds, { [name]: { file, title: p.split(/[\\/]/).pop(), start: 0, end: 0, fade: true } }); commit(); paintInspector();
    trimSound(el, name);
  }

  // Pick the part of the song that plays: a waveform with a draggable start and end
  function trimSound(el, name) {
    const s0 = (el.winSounds || {})[name]; if (!s0) return;
    const st = { start: +s0.start || 0, end: +s0.end || 0, fade: s0.fade !== false, volume: s0.volume !== undefined ? s0.volume : 1 };
    const audio = new Audio(S.mediaUrl(s0.file)); audio.preload = 'auto';
    let dur = 0, peaks = null, raf = 0, drag = null, previewStop = 0;
    const cv = h('canvas.trim-wave', { width: 1200, height: 180 });
    const startI = h('input.input.num', { value: fmtT(st.start) }), endI = h('input.input.num', { value: '' });
    const playBtn = h('button.btn.primary', null, UI.icon('play', 14), ' Play this part');
    const timeL = h('span.muted.trim-time', null, '');
    const draw = () => {
      const ctx = cv.getContext('2d'), W = cv.width, H = cv.height; ctx.clearRect(0, 0, W, H);
      const e = st.end || dur;
      ctx.fillStyle = '#1b1f28'; ctx.fillRect(0, 0, W, H);
      if (dur) { ctx.fillStyle = 'rgba(59,130,246,.18)'; ctx.fillRect(st.start / dur * W, 0, (e - st.start) / dur * W, H); }
      if (peaks) { const mid = H / 2; for (let x = 0; x < W; x++) { const v = peaks[x] * (H * 0.45), t = x / W * dur; ctx.fillStyle = t >= st.start && t <= e ? '#7fb0ff' : '#4a5263'; ctx.fillRect(x, mid - v, 1, v * 2 || 1); } }
      else { ctx.fillStyle = '#6b7384'; ctx.font = '22px Segoe UI'; ctx.textAlign = 'center'; ctx.fillText(dur ? 'Drawing the waveform…' : 'Loading…', W / 2, H / 2 + 8); }
      if (dur) {
        for (const [t, col] of [[st.start, '#22c55e'], [e, '#ef4444']]) { const x = t / dur * W; ctx.fillStyle = col; ctx.fillRect(x - 2, 0, 4, H); ctx.beginPath(); ctx.arc(x, 12, 9, 0, 7); ctx.fill(); }
        if (!audio.paused) { const x = audio.currentTime / dur * W; ctx.fillStyle = '#fff'; ctx.fillRect(x - 1, 0, 2, H); }
      }
    };
    const sync = () => { startI.value = fmtT(st.start); endI.value = st.end ? fmtT(st.end) : fmtT(dur); timeL.textContent = 'Plays ' + fmtT((st.end || dur) - st.start) + ' of ' + fmtT(dur); draw(); };
    const tick = () => { draw(); if (!audio.paused && audio.currentTime >= (st.end || dur)) stop(); if (!audio.paused) raf = requestAnimationFrame(tick); };
    const stop = () => { audio.pause(); cancelAnimationFrame(raf); playBtn.innerHTML = ''; playBtn.append(UI.icon('play', 14), ' Play this part'); draw(); };
    const play = from => { audio.currentTime = from !== undefined ? from : st.start; audio.volume = st.volume; audio.play().catch(() => {}); playBtn.innerHTML = ''; playBtn.append(UI.icon('stop', 14), ' Stop'); cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); };
    playBtn.onclick = () => audio.paused ? play() : stop();
    audio.addEventListener('loadedmetadata', () => { dur = audio.duration || 0; if (st.end > dur || st.end <= st.start) st.end = 0; sync(); });
    bp.call('media:read', s0.file).then(u8 => { if (!u8) throw new Error('no file'); const b = u8.buffer ? u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) : u8; return new (window.AudioContext || window.webkitAudioContext)().decodeAudioData(b); }).then(ab => {
      const ch = ab.getChannelData(0), W = cv.width, step = Math.max(1, Math.floor(ch.length / W)); peaks = new Float32Array(W); let mx = 0;
      for (let x = 0; x < W; x++) { let m = 0; const o = x * step; for (let j = 0; j < step; j += 16) { const v = Math.abs(ch[o + j] || 0); if (v > m) m = v; } peaks[x] = m; if (m > mx) mx = m; }
      if (mx) for (let x = 0; x < W; x++) peaks[x] /= mx;
      if (!dur) { dur = ab.duration; } draw();
    }).catch(() => { peaks = new Float32Array(cv.width).fill(0.05); draw(); });
    // Drag the green (start) or red (end) line; click anywhere else to hear from there
    const tAt = ev => { const r = cv.getBoundingClientRect(); return Math.max(0, Math.min(dur, (ev.clientX - r.left) / r.width * dur)); };
    cv.addEventListener('pointerdown', ev => {
      if (!dur) return; const t = tAt(ev), e = st.end || dur, tol = dur * 0.015;
      drag = Math.abs(t - st.start) < tol ? 'start' : Math.abs(t - e) < tol ? 'end' : null;
      if (drag) { cv.setPointerCapture(ev.pointerId); return; }
      play(t);
    });
    cv.addEventListener('pointermove', ev => {
      if (!dur) return; const t = tAt(ev), e = st.end || dur, tol = dur * 0.015;
      cv.style.cursor = drag || Math.abs(t - st.start) < tol || Math.abs(t - e) < tol ? 'ew-resize' : 'pointer';
      if (!drag) return;
      if (drag === 'start') st.start = Math.min(t, e - 0.5); else st.end = Math.max(t, st.start + 0.5);
      if (st.end >= dur - 0.05) st.end = 0;
      sync();
    });
    cv.addEventListener('pointerup', () => { if (drag === 'start') play(st.start); else if (drag === 'end') play(Math.max(st.start, (st.end || dur) - 3)); drag = null; });
    startI.addEventListener('change', () => { const t = parseT(startI.value); if (t !== null) st.start = Math.max(0, Math.min(t, (st.end || dur) - 0.5)); sync(); });
    endI.addEventListener('change', () => { const t = parseT(endI.value); if (t !== null) st.end = t >= dur - 0.05 ? 0 : Math.max(t, st.start + 0.5); sync(); });
    const setNow = which => () => { const t = audio.currentTime; if (which === 'start') st.start = Math.min(t, (st.end || dur) - 0.5); else st.end = Math.max(t, st.start + 0.5); sync(); };
    const vol = h('input', { type: 'range', min: 0, max: 100, value: Math.round(st.volume * 100) }); vol.oninput = () => { st.volume = vol.value / 100; audio.volume = st.volume; };
    const fade = h('input.switch', { type: 'checkbox', checked: st.fade }); fade.onchange = () => { st.fade = fade.checked; };
    UI.modal('Winner sound — ' + (name === '*' ? 'anyone else' : name), body => {
      body.append(h('div.trim-title', null, UI.icon('music', 14), ' ', s0.title || 'Sound'));
      body.append(cv);
      body.append(h('p.hint', null, 'Drag the green line to where it starts and the red line to where it stops. Click the waveform to listen from there.'));
      body.append(h('div.trim-row', null,
        h('label.field', null, h('span.field-label', null, 'Start'), h('div.row-flex', null, startI, h('button.btn.small', { onclick: setNow('start'), title: 'Use where it’s playing now' }, 'Now'))),
        h('label.field', null, h('span.field-label', null, 'End'), h('div.row-flex', null, endI, h('button.btn.small', { onclick: setNow('end'), title: 'Use where it’s playing now' }, 'Now'))),
        h('div.trim-play', null, playBtn, timeL)));
      body.append(h('div.trim-row', null,
        h('label.field', null, h('span.field-label', null, 'Volume'), vol),
        h('label.set-toggle.trim-fade', null, h('span.t-text', null, h('span.t-label', null, 'Fade in and out')), fade)));
    }, { width: 720, sticky: true, onClose: () => { stop(); audio.src = ''; }, buttons: [
      { label: 'Cancel', onClick: close => close() },
      { label: 'Save', primary: true, onClick: close => { close(); snapshot(); el.winSounds = Object.assign({}, el.winSounds, { [name]: Object.assign({}, s0, { start: +st.start.toFixed(2), end: st.end ? +st.end.toFixed(2) : 0, fade: st.fade, volume: st.volume }) }); commit(); paintInspector(); } }
    ] });
  }

  // Settings for game plugins come from each game's field list (shared/games.js).
  function gameFields(body, el) {
    const T = window.BPGames && BPGames.TYPES[el.game]; if (!T) return;
    body.appendChild(h('p.hint', null, T.desc));
    // A game can bring its own, friendlier setup panel
    if (T.setup) { T.setup(body, el, { h, snapshot, commit: () => { if (T.onEdit) T.onEdit(el); commit(); }, repaint: paintInspector, check: (label, key, def) => { if (def && el[key] === undefined) el[key] = true; return check(label, el, key, () => { if (T.onEdit) T.onEdit(el); }); }, field }); return; }
    for (const f of T.fields) {
      if (f.type === 'text' && f.reset) { const i = h('input.input', { value: el[f.key] || '' }); i.addEventListener('change', () => { snapshot(); el[f.key] = i.value; if (T.onEdit) T.onEdit(el); i.value = el[f.key]; commit(); }); body.appendChild(field(f.label, i)); }
      else if (f.type === 'text') body.appendChild(textInput(f.label, el, f.key));
      else if (f.type === 'number') { const i = h('input.input.num', { type: 'number', value: el[f.key] === undefined ? '' : el[f.key] }); i.addEventListener('change', () => { snapshot(); el[f.key] = +i.value || 0; if (T.onEdit) T.onEdit(el); commit(); }); body.appendChild(field(f.label, i)); }
      else if (f.type === 'check') { if (f.def && el[f.key] === undefined) el[f.key] = true; body.appendChild(check(f.label, el, f.key)); }
      else if (f.type === 'date' || f.type === 'time') { const i = h('input.input', { type: f.type, value: el[f.key] || '' }); i.addEventListener('change', () => { snapshot(); el[f.key] = i.value; commit(); }); body.appendChild(field(f.label, i)); }
      else if (f.type === 'image') body.appendChild(field(f.label, h('div.row-flex.wrap', null,
        h('button.btn.small', { onclick: async () => { const [p] = await bp.call('dialog:open', { properties: ['openFile'], filters: [{ name: 'Images', extensions: M.MEDIA_EXT.image }] }); if (!p) return; snapshot(); el[f.key] = await bp.call('media:copyIn', p); if (T.onEdit) T.onEdit(el); commit(); paintInspector(); } }, el[f.key] ? 'Change picture…' : 'Choose picture…'),
        el[f.key] ? h('button.btn.small', { onclick: () => { snapshot(); el[f.key] = ''; commit(); paintInspector(); } }, 'Remove') : null)));
      else if (f.type === 'select') body.appendChild(field(f.label, seg(f.options.map(o => [o[0], o[1]]), el[f.key], v => { snapshot(); el[f.key] = isNaN(+v) ? v : +v; if (T.onEdit) T.onEdit(el); commit(); paintInspector(); })));
      else if (f.type === 'textarea') { const ta = h('textarea.input', { rows: 3 }); ta.value = el[f.key] || ''; ta.addEventListener('change', () => { snapshot(); el[f.key] = ta.value; commit(); }); body.appendChild(field(f.label, ta)); }
      else if (f.type === 'list') { const ta = h('textarea.input', { rows: 6 }); ta.value = (el[f.key] || []).join('\n'); ta.addEventListener('change', () => { snapshot(); let v = ta.value.split(/\n+/).map(x => x.trim()).filter(Boolean); if (f.max) v = v.slice(0, f.max); el[f.key] = v; if (T.onEdit) T.onEdit(el); commit(); paintInspector(); }); body.appendChild(field(f.label, ta)); }
      else if (f.type === 'teams') {
        const ta = h('textarea.input', { rows: 5 }); ta.value = (el.teams || []).map(t => t.name).join('\n');
        ta.addEventListener('change', () => { snapshot(); const names = ta.value.split(/\n+/).map(x => x.trim()).filter(Boolean).slice(0, 8); const COLS = ['#e0457b', '#3d7bfd', '#1d8a4f', '#f5a623', '#9b5de5', '#20b2aa', '#c4322b', '#6c7a89']; el.teams = names.map((n, i) => Object.assign({ color: COLS[i % COLS.length], score: 0 }, (el.teams || []).find(t => t.name === n) || {}, { name: n })); commit(); paintInspector(); });
        body.appendChild(field(f.label, ta));
        const row = h('div.row-flex.wrap');
        (el.teams || []).forEach(t => { const c = h('input.color', { type: 'color', value: t.color }); c.addEventListener('change', () => { snapshot(); t.color = c.value; commit(); }); row.appendChild(h('label.color-lab', null, c, t.name)); });
        body.appendChild(row);
      }
      else if (f.type === 'answer') body.appendChild(field(f.label, seg((el.answers || []).slice(0, 4).map((a, i) => [i, 'ABCD'[i]]), +el.correct || 0, v => { snapshot(); el.correct = +v; commit(); })));
    }
    body.appendChild(check('Reduced motion (no animations)', el, 'reducedMotion'));
  }

  // The plugin's default background layer: colour and glow, or delete it to use the slide background.
  function backdropFields(body, el) {
    body.appendChild(h('p.hint', null, 'The plugin\'s starting look. Change it here, or delete it to use the slide background (a colour, photo or video) instead.'));
    body.appendChild(color('Colour', el, 'fill', true));
    body.appendChild(check('Moving glow', el, 'glow', () => paintInspector()));
    if (el.glow) {
      el.colors = el.colors && el.colors.length ? el.colors : ['#3d7bfd', '#e0457b', '#20b2aa'];
      const row = h('div.row-flex.wrap');
      el.colors.forEach((c, i) => { const inp = h('input.color', { type: 'color', value: c }); inp.addEventListener('change', () => { snapshot(); el.colors[i] = inp.value; commit(); }); row.appendChild(inp); });
      body.appendChild(field('Glow colours', row));
      body.appendChild(check('Reduced motion (glow stays still)', el, 'reducedMotion'));
    }
    body.appendChild(h('div.row-flex.wrap', null, h('button.btn.small.danger', { onclick: () => delEl(el) }, 'Delete background')));
  }
  // Picking a photo or video for the slide takes away a plugin Background layer, which would cover it.
  const dropBackdrop = sl => { const n = sl.elements.length; sl.elements = sl.elements.filter(e => e.kind !== 'backdrop'); if (sl.elements.length !== n) { if (st.sel && !sl.elements.some(e => e.id === st.sel)) st.sel = null; toast('Removed the plugin background so the new one shows'); } };

  function tickerFields(body, el) {
    const ta = h('textarea.input', { rows: 6 }); ta.value = el.text || '';
    ta.addEventListener('change', () => { snapshot(); el.text = ta.value; commit(); });
    body.appendChild(field('Messages (one per line)', ta));
    body.appendChild(textInput('Label on the left (optional)', el, 'label', { placeholder: 'e.g. Notices' }));
    body.appendChild(field('Speed', seg([[80, 'Slow'], [140, 'Normal'], [220, 'Fast']], el.speed || 140, v => { snapshot(); el.speed = +v; commit(); })));
    body.appendChild(color('Bar colour', el, 'fill'));
    body.appendChild(color('Label colour', el, 'labelFill'));
    el.style = el.style || {};
    body.appendChild(color('Text colour', el.style, 'color'));
    body.appendChild(h('p.hint', null, 'Tip: make this item an overlay (right-click it in the playlist) so it scrolls on top of other slides.'));
  }

  function slideInspector(body) {
    const sl = slide(); const bg = sl.background = sl.background || { color: '#000000' };
    const cover = sl.elements.find(e => e.kind === 'backdrop' && !e.hidden);
    if (cover) body.appendChild(h('div.row-flex.wrap', null, h('span.muted.small.grow', null, 'A plugin Background layer covers the slide background.'),
      h('button.btn.small', { onclick: () => { st.sel = cover.id; st.tab = 'element'; paintCanvas(); paintInspector(); } }, 'Edit it'),
      h('button.btn.small', { onclick: () => { snapshot(); sl.elements = sl.elements.filter(e => e !== cover); commit(); paintInspector(); } }, 'Remove it')));
    body.appendChild(color('Background colour', bg, 'color'));
    body.appendChild(h('div.row-flex.wrap', null,
      h('button.btn.small', { onclick: async () => { const [p] = await bp.call('dialog:open', { properties: ['openFile'], filters: [{ name: 'Images & video', extensions: [...M.MEDIA_EXT.image, ...M.MEDIA_EXT.video] }] }); if (!p) return; snapshot(); dropBackdrop(sl); bg.media = await bp.call('media:copyIn', p); bg.kind = M.kindOf(p); bg.scale = 'fill'; commit(); paintInspector(); } }, bg.media ? 'Change background…' : 'Background image / video…'),
      h('button.btn.small', { onclick: async () => { const r = await Backgrounds.pick({ title: 'Slide background' }); if (!r) return; snapshot(); dropBackdrop(sl); bg.media = r.file; bg.kind = r.kind; bg.scale = 'fill'; if (r.kind === 'video') bg.loop = true; commit(); paintInspector(); } }, 'From collection…'),
      bg.media ? h('button.btn.small', { onclick: () => { snapshot(); delete bg.media; delete bg.kind; commit(); paintInspector(); } }, 'Remove') : null,
      h('button.btn.small', { onclick: () => { snapshot(); st.doc.slides.forEach(s => s.background = JSON.parse(JSON.stringify(bg))); commit(); toast('Background applied to all slides'); } }, 'Apply to all slides')));
    if (bg.media) {
      body.appendChild(num('Darken %', bg, 'dim', { mul: 100, min: 0, max: 90 }));
      body.appendChild(num('Blur', bg, 'blur', { min: 0, max: 40 }));
      if (bg.kind === 'video' || /\.(mp4|mov|webm|m4v|mkv|avi|wmv)$/i.test(bg.media)) body.appendChild(check('Loop the background video', bg, 'loop'));
    }
    body.appendChild(check('Transparent — keep the media playing behind this slide', bg, 'transparent'));
    const doc = st.doc;
    const gsel = select([['', 'No group'], ...(doc.groups || []).map(g => [g.id, g.name]), ['__new', 'New group…']], sl.groupId || '', async v => {
      if (v === '__new') { const n = await ask('Group name', 'Verse 1'); if (!n) return paintInspector(); const g = { id: M.uid('g'), name: n, color: M.groupColor(n) }; doc.groups = doc.groups || []; doc.groups.push(g); v = g.id; }
      snapshot(); sl.groupId = v || null; commit(); paintInspector();
    });
    body.appendChild(field('Group', gsel));
    body.appendChild(textInput('Notes (only you see these)', sl, 'notes', { multiline: true, rows: 4 }));
    body.appendChild(h('div.grid2', null, num('Auto-advance (sec)', sl, 'autoAdvance', { min: 0 }), field('Transition', select([['', 'Default'], ['cut', 'Cut'], ['dissolve', 'Dissolve']], sl.transition || '', v => { snapshot(); sl.transition = v || null; commit(); }))));
  }

  function itemInspector(body) {
    const doc = st.doc;
    const themeSel = select(S.library.themes.map(t => [t.id, t.name]), doc.themeId || S.library.defaultThemeId);
    body.appendChild(field('Theme', h('div.row-flex', null, themeSel, h('button.btn.small', { onclick: () => { snapshot(); M.applyTheme(doc, S.theme(themeSel.value)); commit(); toast('Theme applied'); } }, 'Apply'))));
    body.appendChild(check('Loop this item (goes back to the first slide)', doc, 'loop'));
    if (doc.isSong || (doc.groups && doc.groups.length)) {
      const abbr = g => g.name.replace(/^(\w)\w*\s*(\d*)$/, (m, a, n) => a.toUpperCase() + n) || g.name;
      const order = h('input.input', { type: 'text', placeholder: 'e.g. V1 C V2 C B C', value: (doc.arrangement || []).map(id => { const g = doc.groups.find(x => x.id === id); return g ? abbr(g) : ''; }).filter(Boolean).join(' ') });
      order.addEventListener('change', () => {
        const toks = order.value.trim().split(/[\s,]+/).filter(Boolean);
        snapshot();
        if (!toks.length) doc.arrangement = null;
        else doc.arrangement = toks.map(t => (doc.groups.find(g => abbr(g).toLowerCase() === t.toLowerCase()) || doc.groups.find(g => g.name.toLowerCase() === t.toLowerCase()) || {}).id).filter(Boolean);
        commit(); toast(doc.arrangement ? 'Song order set' : 'Song order cleared');
      });
      body.appendChild(field('Song order', order, 'Groups: ' + doc.groups.map(g => abbr(g) + ' = ' + g.name).join(', ') + '. Leave empty to use slide order.'));
    }
    if (doc.isSong) {
      doc.ccli = doc.ccli || {};
      body.appendChild(h('div.ins-sep'));
      body.appendChild(h('div.ins-title', null, 'CCLI (shown on the first and last slide)'));
      body.appendChild(textInput('Song title', doc.ccli, 'title'));
      body.appendChild(textInput('Authors', doc.ccli, 'authors'));
      body.appendChild(textInput('Copyright', doc.ccli, 'copyright'));
      body.appendChild(textInput('CCLI Song #', doc.ccli, 'songNumber'));
    } else {
      body.appendChild(check('This is a song (adds the CCLI footer)', doc, 'isSong', paintInspector));
    }
    if (doc.sourceKind === 'powerpoint') body.appendChild(h('p.hint', null, 'Imported from PowerPoint (' + (doc.importMode === 'exact' ? 'Exact — slides are pictures' : 'Editable') + '). Right-click the item in the playlist to re-import the other way.'));
  }

  // ---------- Reflow ----------
  function paintReflow() {
    const box = st.reflowBox; box.innerHTML = '';
    const ta = h('textarea.reflow-text', { spellcheck: true });
    ta.value = M.slidesToReflow(st.doc);
    const help = h('div.reflow-help', null, h('b', null, 'Reflow: '), 'a blank line starts a new slide. Put a group name in square brackets — ', h('code', null, '[Chorus]'), ' — to label the slides that follow. Changes apply as you type.');
    const apply = UI.debounce(() => {
      const theme = S.theme(st.doc.themeId) || S.defaultTheme(st.doc.isSong ? 'songThemeId' : 'defaultThemeId');
      M.reflowToSlides(st.doc, ta.value, theme);
      if (!st.doc.slides.length) st.doc.slides.push(M.newSlide(theme, ''));
      st.idx = Math.min(st.idx, st.doc.slides.length - 1);
      save(); paintSlides();
    }, 400);
    ta.addEventListener('focus', () => snapshot(), { once: true });
    ta.addEventListener('input', apply);
    box.append(help, ta);
    setTimeout(() => ta.focus(), 30);
  }

  // ---------- Keys ----------
  function onKey(e) {
    if (!st || UI.modalOpen()) return;
    const t = e.target;
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (st.editingText) { st.editingText.inner.blur(); } else if (st.sel || multiOn()) { st.sel = null; clearMulti(); paintCanvas(); paintInspector(); } else E.close(); return; }
    if (e.ctrlKey && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); undo(); return; }
    if (e.ctrlKey && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z')) && !typing) { e.preventDefault(); redo(); return; }
    if (typing || st.mode !== 'slides') return;
    const el = selEl();
    if (multiOn()) {
      const ps = picks();
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); snapshot(); slide().elements = slide().elements.filter(x => !ps.includes(x)); st.sel = null; clearMulti(); commit(); paintInspector(); return; }
      if (e.key.startsWith('Arrow') && !e.ctrlKey) { e.preventDefault(); const d = e.shiftKey ? 10 : 1; snapshot(); for (const p of ps) { if (p.locked) continue; if (e.key === 'ArrowLeft') p.x -= d; if (e.key === 'ArrowRight') p.x += d; if (e.key === 'ArrowUp') p.y -= d; if (e.key === 'ArrowDown') p.y += d; } commit(); return; }
      if (e.ctrlKey && e.key.toLowerCase() === 'c') { E.clip = JSON.stringify(ps.map(p => { const c = JSON.parse(JSON.stringify(p)); if (c.kind === 'wheel' || c.kind === 'picker') { delete c.link; c.removed = []; delete c.pending; } return c; })); toast('Copied ' + ps.length + ' things. Paste them on any slide with Ctrl V.'); return; }
      if (e.ctrlKey && e.key.toLowerCase() === 'd') { e.preventDefault(); snapshot(); const ids = []; for (const p of ps) { const c = JSON.parse(JSON.stringify(p)); c.id = M.uid('e'); c.x += 30; c.y += 30; slide().elements.push(c); ids.push(c.id); } st.multi = new globalThis.Set(ids); st.sel = ids[ids.length - 1]; commit(); paintInspector(); return; }
      if (e.ctrlKey && e.key.toLowerCase() === 'a') { e.preventDefault(); return; }
    }
    if (e.ctrlKey && e.key.toLowerCase() === 'a' && slide()) { e.preventDefault(); st.multi = new globalThis.Set(slide().elements.filter(x => !x.hidden && !x.locked).map(x => x.id)); st.sel = [...st.multi].pop() || null; paintCanvas(); paintInspector(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && el) { e.preventDefault(); delEl(el); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'd' && el) { e.preventDefault(); dupEl(el); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'c' && el) { E.copyEl(el, false); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'v' && E.clip) { e.preventDefault(); pasteEl(); paintInspector(); }
    else if (e.key.startsWith('Arrow') && el) {
      e.preventDefault(); const d = e.shiftKey ? 10 : 1; snapshot();
      if (e.key === 'ArrowLeft') el.x -= d; if (e.key === 'ArrowRight') el.x += d; if (e.key === 'ArrowUp') el.y -= d; if (e.key === 'ArrowDown') el.y += d;
      commit();
    } else if ((e.key === 'PageDown' || (e.key === 'ArrowDown' && !el)) && st.idx < st.doc.slides.length - 1) { e.preventDefault(); st.idx++; st.sel = null; paintAll(); }
    else if ((e.key === 'PageUp' || (e.key === 'ArrowUp' && !el)) && st.idx > 0) { e.preventDefault(); st.idx--; st.sel = null; paintAll(); }
    else if (e.key === 'Enter' && el && el.kind === 'text') { e.preventDefault(); const node = st.canvas.querySelector(`.bp-el[data-id="${el.id}"]`); if (node) startTextEdit(el, node); }
  }

  // ---------- Media options (image / video / audio items) ----------
  // Pick the part of a video that plays: the video, a timeline with a green start and red end line, exact times
  function trimVideo(el) {
    const st = { a: +el.inPoint || 0, b: +el.outPoint || 0 };
    const v = h('video.trim-video', { src: S.mediaUrl(el.src), preload: 'auto', playsInline: true });
    v.muted = !!el.muted;
    const bar = h('div.vt-bar'), sel = h('div.vt-sel'), head = h('div.vt-head'), ha = h('div.vt-h.vt-a', { title: 'Start' }), hb = h('div.vt-h.vt-b', { title: 'End' });
    bar.append(sel, head, ha, hb);
    const aI = h('input.input.num'), bI = h('input.input.num'), info = h('span.muted.trim-time');
    const play = h('button.btn.primary', null, UI.icon('play', 14), ' Play this part');
    let dur = 0, drag = null, raf = 0;
    const fmtT = t => { t = Math.max(0, +t || 0); const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); };
    const parseT = v2 => { const m = String(v2).trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/); return m ? (+m[1] || 0) * 60 + (+m[2]) : null; };
    const end = () => st.b || dur;
    const paint = () => {
      if (!dur) return;
      const pa = st.a / dur * 100, pb = end() / dur * 100;
      sel.style.left = pa + '%'; sel.style.width = (pb - pa) + '%'; ha.style.left = pa + '%'; hb.style.left = pb + '%';
      head.style.left = (v.currentTime / dur * 100) + '%';
      if (document.activeElement !== aI) aI.value = fmtT(st.a); if (document.activeElement !== bI) bI.value = fmtT(end()); info.textContent = 'Plays ' + fmtT(end() - st.a) + ' of ' + fmtT(dur);
    };
    const stopPlay = () => { v.pause(); cancelAnimationFrame(raf); play.innerHTML = ''; play.append(UI.icon('play', 14), ' Play this part'); };
    const tick = () => { paint(); if (!v.paused && v.currentTime >= end() - 0.03) { stopPlay(); v.currentTime = end(); } if (!v.paused) raf = requestAnimationFrame(tick); };
    const playFrom = t => { v.currentTime = t; v.play().catch(() => {}); play.innerHTML = ''; play.append(UI.icon('stop', 14), ' Stop'); cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); };
    play.onclick = () => v.paused ? playFrom(st.a) : stopPlay();
    v.addEventListener('loadedmetadata', () => { dur = isFinite(v.duration) ? v.duration : 0; if (dur > 0 && st.b >= dur - 0.05) st.b = 0; v.currentTime = st.a; paint(); });
    v.addEventListener('seeked', paint);
    const tAt = e => { const r = bar.getBoundingClientRect(); return Math.max(0, Math.min(dur, (e.clientX - r.left) / r.width * dur)); };
    bar.addEventListener('pointerdown', e => {
      if (!dur) return; const t = tAt(e), tol = dur * 0.02;
      drag = e.target === ha || Math.abs(t - st.a) < tol ? 'a' : e.target === hb || Math.abs(t - end()) < tol ? 'b' : null;
      bar.setPointerCapture(e.pointerId);
      if (!drag) { stopPlay(); v.currentTime = t; paint(); }
    });
    bar.addEventListener('pointermove', e => {
      if (!dur || !drag) return; const t = tAt(e);
      if (drag === 'a') { st.a = Math.min(t, end() - 0.3); v.currentTime = st.a; } else { st.b = Math.max(t, st.a + 0.3); if (dur > 0 && st.b >= dur - 0.05) st.b = 0; v.currentTime = end(); }
      paint();
    });
    bar.addEventListener('pointerup', () => { drag = null; });
    aI.addEventListener('change', () => { const t = parseT(aI.value); if (t !== null) st.a = Math.max(0, Math.min(t, end() - 0.3)); v.currentTime = st.a; paint(); });
    bI.addEventListener('change', () => { const t = parseT(bI.value); if (t !== null) { st.b = Math.max(t, st.a + 0.3); if (dur > 0 && st.b >= dur - 0.05) st.b = 0; } v.currentTime = end(); paint(); });
    const now = which => () => { const t = v.currentTime; if (which === 'a') st.a = Math.min(t, end() - 0.3); else { st.b = Math.max(t, st.a + 0.3); if (dur > 0 && st.b >= dur - 0.05) st.b = 0; } paint(); };
    UI.modal('Start & end of the video', body => {
      body.append(v, bar,
        h('p.hint', null, 'Drag the green line to where it starts and the red line to where it stops. Click the timeline to look at a moment.'),
        h('div.trim-row', null,
          h('label.field', null, h('span.field-label', null, 'Start'), h('div.row-flex', null, aI, h('button.btn.small', { onclick: now('a'), title: 'Use the frame showing now' }, 'Now'))),
          h('label.field', null, h('span.field-label', null, 'End'), h('div.row-flex', null, bI, h('button.btn.small', { onclick: now('b'), title: 'Use the frame showing now' }, 'Now'))),
          h('div.trim-play', null, play, info)));
    }, { width: 760, sticky: true, onClose: () => { stopPlay(); v.removeAttribute('src'); v.load(); }, buttons: [
      { label: 'Cancel', onClick: close => close() },
      { label: 'Save', primary: true, onClick: close => { close(); snapshot(); if (st.a > 0.05) el.inPoint = +st.a.toFixed(2); else delete el.inPoint; if (st.b) el.outPoint = +st.b.toFixed(2); else delete el.outPoint; commit(); paintInspector(); } }] });
  }
  E.trimVideo = trimVideo;

  // A photo or video item opened in the editor becomes a one-slide presentation with the picture/video as a
  // full-screen element, so text, shapes, logos and more can be added (and the picture itself moved or removed).
  E.toSlide = doc => {
    const kind = doc.kind;
    const el = { id: M.uid('e'), kind, x: 0, y: 0, w: 1920, h: 1080, src: doc.file, fit: ['fit', 'fill', 'stretch'].includes(doc.scale) ? doc.scale : 'fit', loop: !!(doc.loop || doc.end === 'loop') };
    if (kind === 'video') { el.muted = doc.volume === 0 || !!doc.muted; if (doc.inPoint) el.inPoint = doc.inPoint; if (doc.outPoint) el.outPoint = doc.outPoint; if (doc.loopMode) el.loopMode = doc.loopMode; }
    const slide = M.newSlide(null, null, { background: { color: '#000000' } });
    slide.elements.push(el);
    if (kind === 'image' && doc.seconds) slide.autoAdvance = doc.seconds;
    if (kind === 'video' && doc.end === 'next') slide.advanceOnVideoEnd = true;
    for (const k of ['kind', 'file', 'scale', 'thumb', 'duration', 'seconds', 'volume', 'muted', 'inPoint', 'outPoint', 'end']) delete doc[k];
    Object.assign(doc, { type: 'presentation', slides: [slide], groups: doc.groups || [], arrangement: null, themeId: doc.themeId || null, loop: false });
    S.saveDoc(doc); S.emit('playlist'); S.emit('library'); S.emit('grid');
    return doc;
  };
  E.mediaOptions = doc => {
    UI.modal(doc.name, (body, close) => {
      const set = (k, v) => { doc[k] = v; S.saveDoc(doc); S.emit('grid'); S.emit('playlist'); };
      const name = h('input.input', { value: doc.name }); name.addEventListener('change', () => set('name', name.value || doc.name));
      body.appendChild(field('Name', name));
      if (doc.kind !== 'audio') body.appendChild(field('Scaling', seg([['fit', 'Fit'], ['fill', 'Fill'], ['stretch', 'Stretch']], doc.scale || 'fit', v => set('scale', v))));
      if (doc.kind === 'image') {
        const sec = h('input.input.num', { type: 'number', min: 0, value: doc.seconds || 0 }); sec.addEventListener('change', () => set('seconds', Math.max(0, +sec.value || 0)));
        body.appendChild(field('Move to next after (seconds, 0 = stay)', sec));
      } else {
        body.appendChild(field('When it finishes', seg([['stop', 'Stop'], ['loop', 'Loop'], ['next', 'Play next'], ['clear', 'Clear']].filter(o => doc.kind === 'video' || o[0] !== 'clear'), doc.loop ? 'loop' : doc.end || 'stop', v => { doc.loop = v === 'loop'; set('end', v); })));
        const vol = h('input', { type: 'range', min: 0, max: 100, value: Math.round((doc.volume !== undefined ? doc.volume : 1) * 100) });
        vol.addEventListener('change', () => set('volume', vol.value / 100));
        body.appendChild(field('Volume', vol));
        const tin = h('input.input', { type: 'text', value: UI.fmtTime(doc.inPoint || 0) }), tout = h('input.input', { type: 'text', value: doc.outPoint ? UI.fmtTime(doc.outPoint) : '' , placeholder: 'end' });
        const parse = s => { const m = String(s).trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/); return m ? (+m[1] || 0) * 60 + (+m[2]) : 0; };
        tin.addEventListener('change', () => set('inPoint', parse(tin.value))); tout.addEventListener('change', () => set('outPoint', parse(tout.value)));
        body.appendChild(h('div.grid2', null, field('Start at (m:ss)', tin), field('Stop at (m:ss)', tout)));
        if (doc.duration) body.appendChild(h('p.hint', null, 'Length: ' + UI.fmtTime(doc.duration)));
      }
    }, { buttons: [{ label: 'Done', primary: true, onClick: c => c() }] });
  };
})();
