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
      ...(list.length ? list.map(t => ({ label: t.name, hint: (t.entries || []).length + ' names', onClick: () => pick(t) })) : [{ label: 'No templates yet', disabled: true }]),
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
  // ---- Templates for every plugin: a whole slide (Background layer and all) saved under a name ----
  const ptpls = () => (S.library.pluginTemplates = S.library.pluginTemplates || []);
  const KIND_NAME = { wheel: 'Wheel spinner', picker: 'Name picker', clock: 'Clock', stopwatch: 'Stopwatch', countdown: 'Countdown', ticker: 'Ticker', slideshow: 'Slideshow' };
  // Which plugin made this item (null for ordinary slides)
  Plugins.pluginIdOf = d => {
    if (!d || d.type !== 'presentation') return null;
    if (d.subtype === 'game') { const g = (d.slides || []).flatMap(s => s.elements || []).find(e => e.kind === 'game'); return g ? g.game : null; }
    return KIND_NAME[d.subtype] ? d.subtype : null;
  };
  Plugins.kindName = id => KIND_NAME[id] || ((window.BPGames && BPGames.TYPES[id]) || {}).name || 'Plugin';
  const freshIds = o => { o = JSON.parse(JSON.stringify(o)); for (const sl of o.slides || []) { sl.id = M.uid('s'); for (const e of sl.elements || []) e.id = M.uid('e'); } return o; };
  Plugins.saveDocTemplate = async d => {
    const pid = Plugins.pluginIdOf(d); if (!pid) return;
    const name = await ask('Save as a ' + Plugins.kindName(pid).toLowerCase() + ' template', d.name || '', { placeholder: 'e.g. House points', ok: 'Save' });
    if (!name || !name.trim()) return;
    const keep = {}; for (const k of ['name', 'subtype', 'slides', 'loop', 'overlay', 'themeId', 'transition']) if (d[k] !== undefined) keep[k] = JSON.parse(JSON.stringify(d[k]));
    const t = { id: M.uid('pt'), name: name.trim(), plugin: pid, doc: keep, saved: Date.now() };
    const list = ptpls(), i = list.findIndex(x => x.plugin === pid && x.name.toLowerCase() === t.name.toLowerCase());
    if (i >= 0) { if (!(await UI.confirmBox('Replace “' + t.name + '”?', 'A ' + Plugins.kindName(pid).toLowerCase() + ' template with that name already exists.', 'Replace'))) return; list[i] = Object.assign(t, { id: list[i].id }); } else list.push(t);
    S.saveLibrary(); toast('Saved template “' + t.name + '”');
  };
  Plugins.docFromTemplate = t => { const o = freshIds(t.doc); const d = M.newPresentation(t.name, { subtype: o.subtype }); Object.assign(d, o, { id: d.id, name: t.name }); return d; };
  Plugins.templatesFor = pid => ptpls().filter(t => t.plugin === pid);
  // Blank, or one of your templates for this plugin (no question when there are none)
  Plugins.chooseStart = (o, pid, makeBlank, extra) => {
    const mine = Plugins.templatesFor(pid), old = extra || [];
    const add = d => S.insertDocs([d], o.where);
    if (!mine.length && !old.length) return makeBlank();
    menu(o.x || 400, o.y || 200, [{ label: 'Blank', icon: 'plus', onClick: makeBlank }, { sep: true },
      ...mine.map(t => ({ label: t.name, icon: 'layers', onClick: () => add(Plugins.docFromTemplate(t)) })),
      ...old, { sep: true }, { label: 'Manage templates', icon: 'settings', onClick: () => Plugins.manageAll(pid) }]);
  };
  Plugins.manageAll = focus => {
    UI.modal('Plugin templates', body => {
      const paint = () => {
        body.innerHTML = '';
        const list = ptpls();
        if (!list.length && !tpls().length) body.appendChild(h('div.empty', null, 'No templates yet. Right-click any plugin item in the playlist and choose Save as template.'));
        const groups = {}; for (const t of list) (groups[t.plugin] = groups[t.plugin] || []).push(t);
        for (const pid of Object.keys(groups).sort((a, b) => (a === focus ? -1 : b === focus ? 1 : Plugins.kindName(a).localeCompare(Plugins.kindName(b))))) {
          body.appendChild(h('div.tpl-group', null, Plugins.kindName(pid)));
          for (const t of groups[pid]) body.appendChild(h('div.tpl-row', null, UI.icon('layers', 16), h('span.tpl-name', null, t.name),
            h('button.btn.small', { onclick: async () => { const v = await ask('Rename template', t.name); if (v && v.trim()) { t.name = v.trim(); S.saveLibrary(); paint(); } } }, 'Rename'),
            h('button.btn.small.danger', { onclick: async () => { if (!(await UI.confirmBox('Delete “' + t.name + '”?', 'Items you already made from it stay as they are.', 'Delete', true))) return; S.library.pluginTemplates = ptpls().filter(x => x !== t); S.saveLibrary(); paint(); } }, 'Delete')));
        }
        if (tpls().length) { body.appendChild(h('div.tpl-group', null, 'Wheel & picker names')); body.appendChild(h('button.btn.small', { onclick: manageTemplates }, 'Manage name lists')); }
      };
      paint();
    });
  };
  const newWheelDoc = t => { const d = M.newWheel(t ? t.name : 'Wheel', DEFAULT_NAMES.slice()); const el = d.slides[0].elements.find(e => e.kind === 'wheel'); el.title = ''; if (t) Plugins.applyTemplate(el, t); return d; };
  const newPickerDoc = t => { const el = els.picker(); if (t) Plugins.applyTemplate(el, t); return oneSlide(t ? t.name : 'Name picker', 'picker', el); };
  // Choose blank or one of your templates (skips the question when there are none).
  const chooseThen = (o, make, pid) => {
    const done = t => { const d = make(t); S.insertDocs([d], o.where); if (!t) Editor.open(d.id); };
    Plugins.chooseStart(o, pid, () => done(null), tpls().filter(t => (t.kind || 'wheel') === pid).map(t => ({ label: t.name, icon: 'wheel', hint: (t.entries || []).length + ' names', onClick: () => done(t) })));
  };
  // One full-screen plugin slide. Its usual look goes in a Background layer underneath (with the
  // moving glow for games), so it can be deleted to show a photo, video or colour instead.
  // Overlays (the ticker) have no background at all.
  const oneSlide = (name, subtype, el, bg, extra, glow) => {
    const d = M.newPresentation(name, Object.assign({ subtype }, extra || {}));
    const over = extra && extra.overlay;
    if (el.kind === 'game') el.backdrop = false;
    d.slides.push({ id: M.uid('s'), background: { color: over ? (bg || '#000000') : '#000000' }, notes: '', elements: over ? [el] : [M.backdropLayer(bg || '#0b1f3a', glow, !!glow), el] });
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
      add: o => chooseThen(o, newWheelDoc, 'wheel'),
      editor: { label: 'Wheel', kind: 'wheel' } },
    { id: 'picker', cat: 'Games', name: 'Random name picker', icon: 'shuffle', by: 'ClearStage', version: '1.0',
      desc: 'Shuffles through a list of names on a big card and lands on one. A quick alternative to the wheel for long lists.',
      add: o => chooseThen(o, newPickerDoc, 'picker'),
      editor: { label: 'Name picker', kind: 'picker' } },
    { id: 'clock', cat: 'Classroom', name: 'Stopwatch & clock', icon: 'stopwatch', by: 'ClearStage', version: '1.0',
      desc: 'Put the current time or a count-up stopwatch on screen. Useful for speeches, exams and timed activities.',
      add: o => menu(o.x || 400, o.y || 200, [
        { label: 'Clock', onClick: () => Plugins.chooseStart(o, 'clock', () => S.insertDocs([oneSlide('Clock', 'clock', els.clock(), '#000000')], o.where)) },
        { label: 'Stopwatch', onClick: () => Plugins.chooseStart(o, 'stopwatch', () => S.insertDocs([oneSlide('Stopwatch', 'stopwatch', els.stopwatch(), '#000000')], o.where)) }
      ]),
      editor: { label: 'Clock', kind: 'clock' } },
    { id: 'ticker', cat: 'Presentation', name: 'Scrolling ticker', icon: 'ticker', by: 'ClearStage', version: '1.0',
      desc: 'Announcements scrolling along the bottom of the screen. It goes on top of whatever is showing, so slides and videos keep playing underneath.',
      add: o => Plugins.chooseStart(o, 'ticker', () => { const d = oneSlide('Ticker', 'ticker', els.ticker(), '#000000', { overlay: true }); S.insertDocs([d], o.where); Editor.open(d.id); }),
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
      add: o => { const blank = () => { const d = oneSlide(T.name, 'game', BPGames.newElement(type, M.uid('e')), T.bg || '#0b1f3a', null, T.accent || ['#3d7bfd', '#e0457b', '#20b2aa']); S.insertDocs([d], o.where); if (T.setupFirst && !o.remote) Editor.open(d.id); }; if (o.remote) return blank(); Plugins.chooseStart(o, type, blank); } });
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
      ...(on.length ? (on.length > 8 ? CATS.map(c => ({ label: c, sub: on.filter(p => p.cat === c).map(p => ({ label: p.name, icon: p.icon, onClick: e => p.add({ x: e && e.clientX, y: e && e.clientY }) })) })).filter(g => g.sub.length) : on.map(p => ({ label: p.name, icon: p.icon, onClick: e => p.add({ x: e && e.clientX, y: e && e.clientY }) }))) : [{ label: 'No plugins', disabled: true }]),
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

  // Settings tab: what's on, what's installed but off, and what you can add, grouped by kind, each with a line about what it does
  Plugins.settingsSection = (p, repaint) => {
    const row = pl => {
      const installed = Plugins.isInstalled(pl.id), on = Plugins.isEnabled(pl.id);
      const act = !installed ? h('button.btn.small', { onclick: () => { Plugins.install(pl.id); repaint(); } }, UI.icon('plus', 13), ' Add')
        : h('label.switch', { title: on ? 'Turn off (stays installed)' : 'Turn on' }, h('input', { type: 'checkbox', checked: on, onchange: e => { Plugins.setEnabled(pl.id, e.target.checked); repaint(); } }), h('span.slider'));
      return h('div.plug-set-row' + (on ? '.on' : ''), null,
        h('span.plug-set-ic', null, UI.icon(pl.icon, 18)),
        h('div.plug-set-text', null, h('div.plug-set-name', null, pl.name), h('div.plug-set-desc', null, pl.desc || '')),
        act);
    };
    const on = CATALOG.filter(x => Plugins.isEnabled(x.id)), off = CATALOG.filter(x => Plugins.isInstalled(x.id) && !Plugins.isEnabled(x.id)), avail = CATALOG.filter(x => !Plugins.isInstalled(x.id));
    const group = (key, title, desc, list, byCat) => {
      if (!list.length) return;
      const box = h('section.set-card', { 'data-key': key }, h('div.set-card-head', null, h('h3', null, title + ' · ' + list.length), desc ? h('p.set-desc', null, desc) : null));
      if (byCat) for (const c of CATS.concat('Other')) { const l = list.filter(x => (CATS.includes(x.cat) ? x.cat : 'Other') === c); if (!l.length) continue; box.appendChild(h('div.plug-set-cat', null, c)); l.forEach(x => box.appendChild(row(x))); }
      else list.forEach(x => box.appendChild(row(x)));
      p.appendChild(box);
    };
    // A quick filter: 30-odd plugins is a lot to scroll
    const q = h('input.input.plug-filter', { type: 'search', placeholder: 'Find a plugin…', value: Plugins.setFilter || '' });
    q.addEventListener('input', () => { Plugins.setFilter = q.value; const t = q.value.trim().toLowerCase(); p.querySelectorAll('.plug-set-row').forEach(r => { r.hidden = !!t && !r.textContent.toLowerCase().includes(t); }); p.querySelectorAll('.plug-set-cat').forEach(c => { let n = c.nextElementSibling, any = false; while (n && n.classList.contains('plug-set-row')) { if (!n.hidden) any = true; n = n.nextElementSibling; } c.hidden = !any; }); });
    p.appendChild(q);
    setTimeout(() => { if (q.value) q.dispatchEvent(new Event('input')); }, 0);
    group('plugins', 'Turned on', 'These show in the Plugins tab of the Library and in ＋ Add. Drag one into the playlist or onto a slide.', on);
    group('plugins-off', 'Installed but off', 'Hidden from menus until you turn them back on. Anything already in a playlist keeps working.', off);
    group('plugins-add', 'More plugins', 'Free and built in: add any you need.', avail, true);
    if (!on.length && !off.length && !avail.length) p.appendChild(h('p.muted', null, 'No plugins available.'));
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
