// Plugins: optional extras you can install, turn on or off, and add from the Plugins menu.
// Which plugins are installed / turned off is saved with your content (library.plugins), so it
// survives updates and syncs between PCs.
(function () {
  const { h, $, toast, menu, ask } = UI;
  const M = BPModel;
  const Plugins = window.Plugins = {};

  const DEFAULT_NAMES = ['Option 1', 'Option 2', 'Option 3', 'Option 4', 'Option 5', 'Option 6'];
  Plugins.DEFAULT_NAMES = DEFAULT_NAMES;

  // ---- Spinner templates: saved sets of names + look, for wheels and name pickers ----
  const TPL_KEYS = ['entries', 'title', 'resultText', 'colors', 'spinSeconds', 'removeAfterPick', 'sound', 'confetti', 'reducedMotion', 'segColors', 'winSounds'];
  const tpls = () => (S.library.wheelTemplates = S.library.wheelTemplates || []);
  Plugins.applyTemplate = (el, t) => { for (const k of TPL_KEYS) if (t[k] !== undefined) el[k] = JSON.parse(JSON.stringify(t[k])); el.removed = []; delete el.pending; };
  Plugins.saveTemplate = async el => {
    const name = await ask('Save as a spinner template', el.title || '', { placeholder: 'e.g. House groups', ok: 'Save' });
    if (!name || !name.trim()) return;
    const t = { id: M.uid('wt'), name: name.trim(), kind: el.kind };
    for (const k of TPL_KEYS) if (el[k] !== undefined) t[k] = JSON.parse(JSON.stringify(el[k]));
    const i = tpls().findIndex(x => x.name.toLowerCase() === t.name.toLowerCase());
    if (i >= 0) { if (!(await UI.confirmBox('Replace “' + t.name + '”?', 'A template with that name already exists.', 'Replace'))) return; tpls()[i] = Object.assign(t, { id: tpls()[i].id }); } else tpls().push(t);
    S.saveLibrary(); toast('Saved template “' + t.name + '”');
  };
  Plugins.templateMenu = (kind, pick) => {
    const list = tpls();
    return [
      ...(list.length ? list.map(t => ({ label: t.name, hint: (t.entries || []).length + ' names', onClick: () => pick(t) })) : [{ label: 'No templates yet — set one up, then Save as template', disabled: true }]),
      { sep: true },
      { label: 'Manage templates…', onClick: manageTemplates },
    ];
  };
  function manageTemplates() {
    UI.modal('Spinner templates', body => {
      const paint = () => {
        body.innerHTML = '';
        if (!tpls().length) body.appendChild(h('div.empty', null, 'No templates yet. Set up a wheel or name picker in the editor, then press “Save as template…”.'));
        for (const t of tpls()) body.appendChild(h('div.tpl-row', null, UI.icon(t.kind === 'picker' ? 'shuffle' : 'wheel', 16), h('span.tpl-name', null, t.name, h('span.muted', null, ' · ' + (t.entries || []).length + ' names')),
          h('button.btn.small', { onclick: async () => { const v = await ask('Rename template', t.name); if (v && v.trim()) { t.name = v.trim(); S.saveLibrary(); paint(); } } }, 'Rename'),
          h('button.btn.small.danger', { onclick: async () => { if (!(await UI.confirmBox('Delete “' + t.name + '”?', 'Wheels you already made keep their names.', 'Delete', true))) return; S.library.wheelTemplates = tpls().filter(x => x !== t); S.saveLibrary(); paint(); } }, 'Delete')));
      };
      paint();
    });
  }
  // ---- Linked spinners: copies of one wheel / name picker on several slides that share names and picks ----
  // Each copy keeps its own size and position; everything else (names, colours, sounds, who's been picked) is shared.
  const PLACE_KEYS = new Set(['id', 'x', 'y', 'w', 'h', 'rotation', 'opacity', 'locked', 'hidden', 'name', 'linkId']);
  const isSpinner = e => !!e && (e.kind === 'wheel' || e.kind === 'picker');
  Plugins.isSpinner = isSpinner;
  const sharedJson = el => { const o = {}; for (const k of Object.keys(el).sort()) if (!PLACE_KEYS.has(k) && el[k] !== undefined) o[k] = el[k]; return JSON.stringify(o); };
  const allDocs = extra => { const list = Object.values(S.docs); if (extra && !list.includes(extra)) list.push(extra); return list; };
  // Every other copy linked to this one: [{ doc, slide, index, el }]
  Plugins.linkedCopies = (el, extraDoc) => {
    const out = []; if (!el || !el.linkId) return out;
    for (const d of allDocs(extraDoc)) (d.slides || []).forEach((s, i) => { for (const e of s.elements || []) if (e !== el && e.linkId === el.linkId) out.push({ doc: d, slide: s, index: i, el: e }); });
    return out;
  };
  // Copy this spinner's names and picks to every linked copy. Saves the other presentations; returns true if fromDoc changed too.
  Plugins.syncLinked = (el, fromDoc) => {
    if (!isSpinner(el) || !el.linkId) return false;
    const json = sharedJson(el), touched = new Set();
    for (const c of Plugins.linkedCopies(el, fromDoc)) {
      if (sharedJson(c.el) === json) continue;
      for (const k of Object.keys(c.el)) if (!PLACE_KEYS.has(k)) delete c.el[k];
      Object.assign(c.el, JSON.parse(json));
      touched.add(c.doc);
    }
    for (const d of touched) if (d !== fromDoc) S.saveDoc(d, { quiet: true });
    if (touched.size && !Editor.isOpen()) S.emit('grid');
    return touched.has(fromDoc);
  };
  Plugins.unlink = (el, doc) => {
    const others = Plugins.linkedCopies(el, doc);
    delete el.linkId;
    if (others.length === 1) { delete others[0].el.linkId; if (others[0].doc !== doc) S.saveDoc(others[0].doc, { quiet: true }); }   // the last one left isn't linked to anything
  };
  // Where a linked spinner also appears, in words (for the inspector)
  Plugins.linkSummary = (el, doc) => {
    const c = Plugins.linkedCopies(el, doc); if (!c.length) return '';
    const here = c.filter(x => x.doc === doc).length, elsewhere = new Set(c.filter(x => x.doc !== doc).map(x => x.doc.id)).size;
    const parts = [];
    if (here) parts.push(here + ' other slide' + (here > 1 ? 's' : ''));
    if (elsewhere) parts.push(elsewhere + ' other presentation' + (elsewhere > 1 ? 's' : ''));
    return 'Linked with ' + parts.join(' and ') + '. Names and picks are shared.';
  };

  // Copy a spinner onto other slides, either linked or as a separate copy.
  // opts: { before() — called before anything changes (editor undo), after() — called once it's done }
  Plugins.copySpinner = (el, doc, curIdx, opts = {}) => {
    const what = el.kind === 'picker' ? 'name picker' : 'wheel';
    const slideLabel = (s, i) => { const t = (s.elements || []).find(e => e.kind === 'text' && (e.text || '').trim()); const has = (s.elements || []).some(isSpinner); return 'Slide ' + (i + 1) + (t ? ' · ' + t.text.trim().split('\n')[0].slice(0, 40) : '') + (has ? ' (has a wheel or picker)' : ''); };
    const pl = S.playlist();
    const others = pl ? pl.entries.filter(e => e.type === 'doc').map(e => S.docs[e.docId]).filter((d, i, a) => d && d !== doc && d.type === 'presentation' && (d.slides || []).length && a.indexOf(d) === i) : [];
    let mode = 'linked';
    const picks = [];   // { doc, index } or { doc, index: 'new' }
    UI.modal('Copy this ' + what + ' to other slides', body => {
      const modeRow = h('div.cp-modes');
      const modeBtn = (v, title, sub) => { const b = h('button.cp-mode' + (mode === v ? '.on' : ''), { onclick: () => { mode = v; modeRow.querySelectorAll('.cp-mode').forEach(x => x.classList.toggle('on', x === b)); } }, h('b', null, title), h('span.muted', null, sub)); return b; };
      modeRow.append(
        modeBtn('linked', 'Linked', 'Every copy shows the same names and picks. Spin on any slide and the others keep up.'),
        modeBtn('separate', 'Separate', 'An independent copy with all names back on. Changes to one don’t affect the other.'));
      body.append(modeRow);
      const list = h('div.cp-list');
      const box = (label, pick) => { const c = h('input', { type: 'checkbox' }); c.addEventListener('change', () => { const i = picks.indexOf(pick); if (c.checked && i < 0) picks.push(pick); if (!c.checked && i >= 0) picks.splice(i, 1); }); return h('label.check', null, c, h('span', null, label)); };
      list.append(h('div.cp-head', null, doc.name || 'This presentation'));
      doc.slides.forEach((s, i) => { if (i !== curIdx) list.append(box(slideLabel(s, i), { doc, index: i })); });
      list.append(box('A new slide at the end', { doc, index: 'new' }));
      for (const d of others) {
        list.append(h('div.cp-head', null, d.name || 'Untitled'));
        d.slides.forEach((s, i) => list.append(box(slideLabel(s, i), { doc: d, index: i })));
        list.append(box('A new slide at the end', { doc: d, index: 'new' }));
      }
      body.append(list);
    }, { width: 560, buttons: [
      { label: 'Cancel', onClick: c => c() },
      { label: 'Copy', primary: true, onClick: close => {
        if (!picks.length) return toast('Tick at least one slide.', 'warn');
        if (opts.before) opts.before();
        if (mode === 'linked' && !el.linkId) el.linkId = M.uid('wl');
        if (mode === 'linked') Plugins.syncLinked(el, doc);   // bring existing copies up to date first
        const src = doc.slides[curIdx], changed = new Set();
        // Add new slides last so the slide numbers ticked above still point at the right slides
        for (const p of picks.slice().sort((a, b) => (a.index === 'new') - (b.index === 'new'))) {
          const c = JSON.parse(JSON.stringify(el)); c.id = M.uid('e');
          if (mode === 'separate') { delete c.linkId; c.removed = []; delete c.pending; }
          if (p.index === 'new') p.doc.slides.push({ id: M.uid('s'), background: JSON.parse(JSON.stringify((src && src.background) || { color: '#000000' })), notes: '', groupId: null, autoAdvance: 0, transition: null, elements: [c] });
          else p.doc.slides[p.index].elements.push(c);
          changed.add(p.doc);
        }
        for (const d of changed) if (d !== doc) S.saveDoc(d);
        close();
        const n = picks.length;
        toast((mode === 'linked' ? 'Linked copy' : 'Copy') + ' added to ' + n + ' slide' + (n > 1 ? 's' : ''));
        if (opts.after) opts.after(); else { S.saveDoc(doc); S.emit('grid'); }
      } }] });
  };

  const newWheelDoc = t => { const d = M.newWheel(t ? t.name : 'Wheel', DEFAULT_NAMES.slice()); const el = d.slides[0].elements[0]; el.title = ''; if (t) Plugins.applyTemplate(el, t); return d; };
  const newPickerDoc = t => { const el = els.picker(); if (t) Plugins.applyTemplate(el, t); return oneSlide(t ? t.name : 'Name picker', 'picker', el); };
  // Choose blank or one of your templates (skips the question when there are none).
  const chooseThen = (o, make) => {
    const done = t => { const d = make(t); S.insertDocs([d], o.where); if (!t) Editor.open(d.id); };
    if (!tpls().length) return done(null);
    menu(o.x || 400, o.y || 200, [{ label: 'Blank (set it up in the editor)', onClick: () => done(null) }, { sep: true }, ...tpls().map(t => ({ label: t.name, hint: (t.entries || []).length + ' names', onClick: () => done(t) }))]);
  };
  const oneSlide = (name, subtype, el, bg, extra) => {
    const d = M.newPresentation(name, Object.assign({ subtype }, extra || {}));
    d.slides.push({ id: M.uid('s'), background: { color: bg || '#0b1f3a' }, notes: '', elements: [el] });
    return d;
  };
  const els = {
    picker: () => ({ id: M.uid('e'), kind: 'picker', x: 0, y: 0, w: 1920, h: 1080, entries: DEFAULT_NAMES.slice(), removed: [], removeAfterPick: true, title: '', spinSeconds: 4, sound: true }),
    ticker: () => ({ id: M.uid('e'), kind: 'ticker', x: 0, y: 960, w: 1920, h: 90, text: 'Type your first message here\nAdd another line for the next message', label: 'Notices', speed: 140, fill: '#0a1020', labelFill: '#c4322b', style: { color: '#ffffff' } }),
    clock: () => ({ id: M.uid('e'), kind: 'timer', mode: 'clock', x: 260, y: 290, w: 1400, h: 500, value: 0, style: { font: 'Segoe UI', size: 260, color: '#ffffff', bold: true, align: 'center', valign: 'middle', shadow: true } }),
    stopwatch: () => ({ id: M.uid('e'), kind: 'timer', mode: 'stopwatch', x: 260, y: 290, w: 1400, h: 500, value: 0, style: { font: 'Segoe UI', size: 300, color: '#ffffff', bold: true, align: 'center', valign: 'middle', shadow: true } }),
  };
  Plugins.makeElement = kind => els[kind] ? els[kind]() : (window.BPGames && BPGames.TYPES[kind] ? BPGames.newElement(kind, M.uid('e')) : null);

  // Photo slideshow: every picture in a folder becomes a slide that moves on by itself (looping is optional).
  async function photoSlideshow(o = {}) {
    const folder = await bp.call('dialog:folder'); if (!folder) return;
    let files = [];
    try { files = await bp.call('fs:listImages', folder); } catch (e) { return toast(e.message, 'error'); }
    if (!files.length) return toast('No photos found in that folder.', 'warn');
    const opt = await slideshowOptions(files.length);
    if (!opt) return;
    const n = opt.secs;
    toast('Adding ' + files.length + ' photos…');
    const d = M.newPresentation(folder.split(/[\\/]/).pop() || 'Slideshow', { subtype: 'slideshow' });
    d.loop = opt.loop;
    for (const f of files) {
      const media = await bp.call('media:copyIn', f);
      d.slides.push({ id: M.uid('s'), background: { color: '#000000', media, kind: 'image', scale: 'fit' }, notes: '', elements: [], autoAdvance: n, transition: { type: 'dissolve', duration: 1 } });
    }
    S.insertDocs([d], o.where);
    toast('Slideshow ready: ' + files.length + ' photos, ' + n + ' s each');
  }

  function slideshowOptions(count) {
    return new Promise(resolve => {
      let done = false;
      const m = UI.modal('Photo slideshow', body => {
        body.appendChild(h('p.muted', null, count + ' photos found.'));
        const secs = h('input.input.num', { type: 'number', min: 1, value: 6 });
        const loop = h('input', { type: 'checkbox' });
        body.append(UI.field('Seconds per photo', secs), h('label.check', null, loop, h('span', null, 'Loop (start again after the last photo)')));
        body.appendChild(h('div.row-flex', null, h('span.grow'), h('button.btn', { onclick: () => m.close() }, 'Cancel'), h('button.btn.primary', { onclick: () => { done = true; m.close(); resolve({ secs: Math.max(1, +secs.value || 6), loop: loop.checked }); } }, 'Make slideshow')));
      }, { onClose: () => { if (!done) resolve(null); } });
    });
  }

  // ---- The catalogue ----
  const CATALOG = [
    { id: 'wheel', cat: 'Games', name: 'Wheel spinner', icon: 'wheel', by: 'ClearStage', version: '2.0',
      desc: 'Spin a wheel of names, groups or prizes and reveal the result. Each pick can be removed so nothing comes up twice. Save your favourite sets as templates.',
      add: o => chooseThen(o, newWheelDoc),
      editor: { label: 'Wheel', kind: 'wheel' } },
    { id: 'picker', cat: 'Games', name: 'Random name picker', icon: 'shuffle', by: 'ClearStage', version: '1.0',
      desc: 'Shuffles through a list of names on a big card and lands on one. A quick alternative to the wheel for long lists.',
      add: o => chooseThen(o, newPickerDoc),
      editor: { label: 'Name picker', kind: 'picker' } },
    { id: 'clock', cat: 'Classroom', name: 'Stopwatch & clock', icon: 'stopwatch', by: 'ClearStage', version: '1.0',
      desc: 'Put the current time or a count-up stopwatch on screen. Useful for speeches, exams and timed activities.',
      add: o => menu(o.x || 400, o.y || 200, [
        { label: 'Clock (current time)', onClick: () => S.insertDocs([oneSlide('Clock', 'clock', els.clock(), '#000000')], o.where) },
        { label: 'Stopwatch (counts up)', onClick: () => S.insertDocs([oneSlide('Stopwatch', 'stopwatch', els.stopwatch(), '#000000')], o.where) }
      ]),
      editor: { label: 'Clock', kind: 'clock' } },
    { id: 'ticker', cat: 'Presentation', name: 'Scrolling ticker', icon: 'ticker', by: 'ClearStage', version: '1.0',
      desc: 'Announcements scrolling along the bottom of the screen. It goes on top of whatever is showing, so slides and videos keep playing underneath.',
      add: o => { const d = oneSlide('Ticker', 'ticker', els.ticker(), '#000000', { overlay: true }); S.insertDocs([d], o.where); Editor.open(d.id); },
      editor: { label: 'Ticker', kind: 'ticker' } },
    { id: 'music', cat: 'Presentation', name: 'Music playlist', icon: 'music', by: 'ClearStage', version: '1.0',
      desc: 'A folder of songs as one tile. Play, skip, shuffle and repeat from the controls on the right; double-click the tile to tick songs, drag them into order or sort them.',
      add: o => Music.create(o) },
    { id: 'slideshow', cat: 'Presentation', name: 'Photo slideshow', icon: 'images', by: 'ClearStage', version: '1.0',
      desc: 'Choose a folder of photos and get a slideshow with gentle dissolves (plays once, or loops if you choose). Ideal for walk-in, open days and celebrations.',
      add: o => photoSlideshow(o) },
  ];
  // Game & classroom plugins (drawn by shared/games.js)
  for (const [type, T] of Object.entries((window.BPGames && BPGames.TYPES) || {})) {
    CATALOG.push({ id: type, cat: T.cat || 'Games', name: T.name, icon: T.icon, by: 'ClearStage', version: '2.0', desc: T.desc, game: true,
      add: o => { const d = oneSlide(T.name, 'game', BPGames.newElement(type, M.uid('e')), T.bg || '#0b1f3a'); S.insertDocs([d], o.where); if (T.setupFirst && !o.remote) Editor.open(d.id); } });
  }
  const CATS = ['Games', 'Classroom', 'Presentation'];
  Plugins.CATALOG = CATALOG;
  Plugins.addById = (id, o = {}) => { const p = CATALOG.find(x => x.id === id); if (!p) return; if (!Plugins.isEnabled(id)) return toast(p.name + ' is turned off — turn it on in Plugins', 'warn'); p.add(o); };

  // ---- Installed / turned on ----
  const conf = () => {
    const p = S.library.plugins = S.library.plugins || { installed: ['wheel'], disabled: [] };
    p.installed = p.installed || []; p.disabled = p.disabled || [];
    // New built-in plugins arrive installed once (turn them off or uninstall as you like)
    p.offered = p.offered || [];
    for (const id of ['music']) if (!p.offered.includes(id)) { p.offered.push(id); if (!p.installed.includes(id)) p.installed.push(id); }
    return p;
  };
  Plugins.isInstalled = id => conf().installed.includes(id);
  Plugins.isEnabled = id => Plugins.isInstalled(id) && !conf().disabled.includes(id);
  Plugins.enabled = () => CATALOG.filter(p => Plugins.isEnabled(p.id));
  const changed = () => { S.saveLibrary(); paintButton(); Plugins.renderList(); };
  Plugins.install = id => { const c = conf(); if (!c.installed.includes(id)) c.installed.push(id); c.disabled = c.disabled.filter(x => x !== id); changed(); toast((CATALOG.find(p => p.id === id) || {}).name + ' installed'); };
  Plugins.uninstall = id => { const c = conf(); c.installed = c.installed.filter(x => x !== id); c.disabled = c.disabled.filter(x => x !== id); changed(); };
  Plugins.setEnabled = (id, on) => { const c = conf(); c.disabled = c.disabled.filter(x => x !== id); if (!on) c.disabled.push(id); changed(); };

  // ---- Menus ----
  Plugins.menuItems = () => {
    const on = Plugins.enabled();
    return [
      ...(on.length ? (on.length > 8 ? CATS.map(c => ({ label: c, sub: on.filter(p => p.cat === c).map(p => ({ label: p.name, icon: p.icon, onClick: e => p.add({ x: e && e.clientX, y: e && e.clientY }) })) })).filter(g => g.sub.length) : on.map(p => ({ label: p.name, icon: p.icon, onClick: e => p.add({ x: e && e.clientX, y: e && e.clientY }) }))) : [{ label: 'No plugins turned on', disabled: true }]),
      { sep: true },
      { label: 'Browse plugins…', onClick: () => Plugins.open('browse') },
      { label: 'Manage plugins…', onClick: () => Plugins.open('installed') },
    ];
  };
  Plugins.menu = (x, y) => menu(x, y, Plugins.menuItems());
  Plugins.editorButtons = (addBtn, addEl) => Plugins.enabled().filter(p => p.editor).map(p => addBtn([UI.icon(p.icon, 14), ' ' + p.editor.label], () => addEl(p.editor.kind), p.name));

  function paintButton() {
    const b = $('#pluginsBtn'); if (!b) return;
    const n = Plugins.enabled().length;
    b.title = n ? 'Plugins (' + n + ' turned on)' : 'Plugins';
  }
  Plugins.paintButton = paintButton;

  // ---- Plugin manager window ----
  Plugins.open = (tab) => {
    let cur = tab === 'installed' ? 'installed' : 'browse', q = '', cat = 'All';
    UI.modal('Plugins', body => {
      body.classList.add('plug-body');
      const tabs = h('div.plug-tabs');
      const search = h('input.input.plug-search', { type: 'search', placeholder: 'Search plugins…' });
      const list = h('div.plug-list');
      const cats = h('div.plug-cats');
      body.append(h('div.plug-head', null, tabs, search), cats, list);
      search.addEventListener('input', () => { q = search.value.trim().toLowerCase(); paint(); });
      function paint() {
        tabs.innerHTML = '';
        const inst = CATALOG.filter(p => Plugins.isInstalled(p.id)).length;
        for (const [k, l] of [['browse', 'Browse'], ['installed', 'Installed (' + inst + ')']]) tabs.appendChild(h('button' + (k === cur ? '.on' : ''), { onclick: () => { cur = k; paint(); } }, l));
        list.innerHTML = ''; cats.innerHTML = '';
        for (const c of ['All', ...CATS]) cats.appendChild(h('button' + (c === cat ? '.on' : ''), { onclick: () => { cat = c; paint(); } }, c + (c === 'All' ? '' : ' (' + CATALOG.filter(p => p.cat === c).length + ')')));
        let items = CATALOG.filter(p => (!q || (p.name + ' ' + p.desc).toLowerCase().includes(q)) && (cat === 'All' || p.cat === cat));
        if (cur === 'installed') items = items.filter(p => Plugins.isInstalled(p.id));
        const notIn = items.filter(p => !Plugins.isInstalled(p.id));
        cats.appendChild(h('span.grow'));
        if (cur === 'browse' && notIn.length > 1) cats.appendChild(h('button.btn.small.primary', { onclick: () => { const c = conf(); for (const p of notIn) if (!c.installed.includes(p.id)) c.installed.push(p.id); changed(); toast(notIn.length + ' plugins installed'); paint(); } }, UI.icon('download', 13), ' Install all ' + (cat === 'All' ? '' : cat.toLowerCase() + ' ') + '(' + notIn.length + ')'));
        if (!items.length) list.appendChild(h('div.empty', null, cur === 'installed' ? 'No plugins installed yet. Have a look in Browse.' : 'No plugins match.'));
        for (const p of items) {
          const installed = Plugins.isInstalled(p.id), on = Plugins.isEnabled(p.id);
          const actions = h('div.plug-actions');
          if (!installed) actions.appendChild(h('button.btn.primary.small', { onclick: () => { Plugins.install(p.id); paint(); } }, UI.icon('download', 14), ' Install'));
          else {
            const sw = h('label.switch', { title: on ? 'Turned on' : 'Turned off' }, h('input', { type: 'checkbox', checked: on, onchange: e => { Plugins.setEnabled(p.id, e.target.checked); paint(); } }), h('span.slider'));
            actions.append(sw, h('span.plug-state', null, on ? 'On' : 'Off'));
            if (cur === 'installed') actions.appendChild(h('button.btn.small', { onclick: async () => { if (!(await UI.confirmBox('Uninstall ' + p.name + '?', 'It leaves the Plugins menu. Slides you already made with it keep working.', 'Uninstall'))) return; Plugins.uninstall(p.id); paint(); } }, 'Uninstall'));
          }
          list.appendChild(h('div.plug-card' + (installed && !on ? '.off' : ''), null,
            h('div.plug-ic', null, UI.icon(p.icon, 26)),
            h('div.plug-info', null,
              h('div.plug-name', null, p.name, installed ? h('span.plug-badge', null, 'Installed') : null),
              h('div.plug-desc', null, p.desc),
              h('div.plug-meta', null, 'v' + p.version + ' · ' + p.by)),
            actions));
        }
      }
      paint();
    }, { wide: true });
  };

  // Settings tab shows the same list.
  Plugins.settingsSection = (p, repaint) => {
    const box = h('section.set-card', { 'data-key': 'plugins' }, h('div.set-card-head', null, h('h3', null, 'Plugins'), h('p.set-desc', null, 'Turned-on plugins appear in the Plugins menu and ＋ Add.')));
    for (const pl of CATALOG) {
      const installed = Plugins.isInstalled(pl.id), on = Plugins.isEnabled(pl.id);
      box.appendChild(h('div.bin-row', { style: { gridTemplateColumns: '28px minmax(0,1fr) auto' } },
        UI.icon(pl.icon, 18),
        h('span.bin-name', null, pl.name, h('span.muted', null, installed ? (on ? ' · on' : ' · off') : ' · not installed')),
        !installed ? h('button.btn.small', { onclick: () => { Plugins.install(pl.id); repaint(); } }, 'Install')
          : h('label.switch', null, h('input', { type: 'checkbox', checked: on, onchange: e => { Plugins.setEnabled(pl.id, e.target.checked); repaint(); } }), h('span.slider'))));
    }
    box.appendChild(h('div.row-flex', null, h('button.btn', { onclick: () => Plugins.open('browse') }, 'Browse plugins…'), h('button.btn', { onclick: () => Plugins.open('installed') }, 'Manage plugins…')));
    p.appendChild(box);
  };

  // ---- Plugins tab in the left drawer: click to add, or drag into the playlist / slide area ----
  Plugins.renderList = () => {
    const box = $('#pluginList'); if (!box) return;
    box.innerHTML = '';
    const on = Plugins.enabled();
    if (!on.length) box.appendChild(h('div.empty.lib-empty', null, UI.icon('puzzle', 22), h('div', null, 'No plugins turned on')));
    const grouped = on.length > 6;
    let lastCat = null;
    for (const p of grouped ? CATS.flatMap(c => on.filter(x => x.cat === c)).concat(on.filter(x => !CATS.includes(x.cat))) : on) {
      if (grouped && p.cat !== lastCat) { lastCat = p.cat; box.appendChild(h('div.plug-group', null, p.cat || 'Other')); }
      const row = h('div.row.lib-item.plug-row', { draggable: true, title: 'Drag into the playlist or slides · click to add' }, h('span.ico', null, UI.icon(p.icon, 14)), h('span.name', null, p.name));
      row.addEventListener('click', e => p.add({ x: e.clientX, y: e.clientY }));
      row.addEventListener('dragstart', e => { e.dataTransfer.setData('application/x-bp-plugin', p.id); e.dataTransfer.effectAllowed = 'copy'; Importer.drag = { kind: 'plugin', id: p.id }; });
      box.appendChild(row);
    }
    box.appendChild(h('div.plug-foot', null,
      h('button.btn.small', { onclick: () => Plugins.open('browse') }, UI.icon('plus', 13), ' Browse'),
      h('button.btn.small', { onclick: () => Plugins.open('installed') }, 'Manage')));
  };
  Plugins.showTab = tab => {
    document.querySelectorAll('.lib-tab').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    $('#library').hidden = tab !== 'library'; $('#pluginList').hidden = tab !== 'plugins';
    const lm = $('#libMenuBtn'); if (lm) lm.hidden = tab !== 'library';
    if (tab === 'plugins') Plugins.renderList();
    try { localStorage.setItem('bp-libtab', tab); } catch (e) {}
  };
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.lib-tab').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); Plugins.showTab(b.dataset.tab); if (window.Panels) Panels.open('library'); }));
    let t = 'library'; try { t = localStorage.getItem('bp-libtab') || 'library'; } catch (e) {}
    Plugins.showTab(t);
    S.on('library', () => { paintButton(); if (!$('#pluginList').hidden) Plugins.renderList(); });
  });
})();
