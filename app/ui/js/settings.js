// Settings: one window, a tab list on the left, cards on the right, and a forgiving search box.
// Everything saves as soon as it changes - there is no Save button.
(function () {
  const { h, $, toast, field, select, seg } = UI;
  const Set = window.Settings = {};
  // Tabs in groups, each group about one job. [key, label, icon, group heading shown above it]
  const TABS = [
    ['general', 'Slides & media', 'slides', 'Presenting'], ['screens', 'Screens & output', 'monitor'], ['themes', 'Themes', 'palette'], ['bible', 'Bible & songs', 'book'],
    ['workspaces', 'Workspaces & logos', 'home', 'Workspaces & Library'], ['library', 'Library', 'folder'], ['sync', 'Sharing between PCs', 'sync'],
    ['plugins', 'Plugins', 'puzzle', 'Connections'], ['remote', 'Phone remote', 'phone'], ['uo', 'Universal output', 'split'],
    ['display', 'Appearance', 'sliders', 'This PC'], ['keys', 'Keyboard shortcuts', 'keyboard'], ['backups', 'Backups & data', 'save'], ['bin', 'Recycle bin', 'trash'], ['about', 'About & help', 'info']
  ];
  // Cards that live on a different tab from the code that draws them ('tab:key' → tab, or null to leave out)
  const MOVE = {
    'backups:librarybackup': 'library', 'backups:libraryfolder': 'library', 'backups:stockbg': 'library', 'workspaces:libeverywhere': 'library',
    'sync:library': 'library', 'general:setup': 'about', 'sync:updates': null
  };
  const homeOf = (tab, key) => { const m = MOVE[tab + ':' + key]; return m === undefined ? tab : m; };
  // Search index: [tab, card key, title, extra words people might type]
  const INDEX = [
    ['general', 'pptx', 'PowerPoint import', 'ppt pptx slides exact editable powerpoint import fonts keynote ask each time remember'],
    ['display', 'accent', 'Highlight colour', 'accent colour color highlight theme blue green buttons selection appearance'],
    ['backups', 'stockbg', 'Stock backgrounds', 'stock backgrounds refresh redownload download restore missing videos photos built in'],
    ['display', 'rightpanel', 'Control panel', 'right panel control panel notes next preview playing live tools clear sections order resize hide show layout'],
    ['display', 'clock', 'Clock and date', 'clock time date 24 hour 12 hour seconds format home screen'],
    ['uo', 'control', 'Control another PC’s screens', 'universal output another pc remote screens network control other computer hall drive'],
    ['uo', 'allow', 'Let other PCs use this PC’s screens', 'universal output allow other pc control my screens take over pin'],
    ['about', 'updates', 'App updates', 'update upgrade new version check for updates install latest'],
    ['bible', 'free', 'Free translations (no key needed)', 'bsb berean web world english free bible translation no key public domain'],
    ['bible', 'niv', 'NIV and other translations', 'niv new international version api bible key nkjv nlt translation connect'],
    ['general', 'setup', 'Set up this PC', 'setup wizard first run welcome tour start again run setup close confirm ask before closing'],
    ['general', 'transition', 'Default transition', 'dissolve fade cut transition speed length seconds'],
    ['general', 'media', 'Photos, videos and music', 'image photo picture video loop music audio song track play once next timer duration'],
    ['general', 'motion', 'Reduce motion', 'reduced motion animation spin wheel confetti accessibility calm'],
    ['plugins', 'plugins', 'Plugins', 'plugins add-ons addons extras wheel spinner picker ticker clock stopwatch slideshow install enable disable marketplace browse manage'],
    ['general', 'lyrics', 'Lyric slides', 'lines per slide song lyrics words verse chorus'],
    ['display', 'scale', 'Interface size', 'zoom scale bigger smaller text size font ui interface large small tiny readable dpi'],
    ['display', 'thumbs', 'Slide thumbnail size', 'thumbnail preview slide size grid zoom ctrl plus minus'],
    ['screens', 'output', 'Output screen', 'projector monitor display tv led wall second screen fullscreen window teams zoom'],
    ['screens', 'test', 'Test patterns', 'colour color bars grid focus white black red green blue gradient test pattern'],
    ['screens', 'ask', 'Ask which screen to use', 'ask screen choose output display remember dont ask again prompt startup open workspace'],
    ['screens', 'mask', 'Mask / crop edges', 'mask crop edges border trim radius rounded corners overscan'],
    ['workspaces', 'list', 'Workspaces', 'workspace campus site room hall venue name colour color description new add delete'],
    ['workspaces', 'list', 'Logos', 'logo crest graphic image emblem clear all idle background brand branding'],
    ['workspaces', 'ccli', 'CCLI licence', 'ccli licence license copyright number song footer'],
    ['themes', 'defaults', 'Default themes', 'theme default slides songs bible style'],
    ['themes', 'list', 'Edit themes', 'theme font size colour color background text style bold shadow align'],
    ['bible', 'translation', 'Bible translation', 'bible translation kjv esv niv nkjv version scripture verse'],
    ['bible', 'keys', 'Bible API keys', 'api key esv api.bible niv nkjv online download'],
    ['bible', 'verses', 'Verses per slide', 'verses per slide scripture reading'],
    ['remote', 'remote', 'Phone / iPad remote', 'phone ipad tablet remote control mobile wifi network url qr'],
    ['remote', 'pin', 'Remote port & PIN', 'pin password port firewall security'],
    ['sync', 'library', 'Shared Library', 'library share every pc backgrounds folders sync onedrive same'],
    ['sync', 'mine', 'Share a workspace', 'share workspace sync onedrive sharepoint network drive second pc computer local shared join add'],
    ['sync', 'folder', 'Shared folder', 'shared folder sync onedrive network drive location'],
    ['sync', 'updates', 'App updates', 'update upgrade new version automatic install'],
    ['keys', 'keys', 'Keyboard shortcuts', 'keyboard shortcut hotkey key clicker remote page up down space black clear'],
    ['bin', 'bin', 'Recycle bin', 'recycle bin trash deleted restore undo undelete recover bin rubbish'],
    ['backups', 'backups', 'Backups', 'backup restore copy safe daily automatic undo lost recover onedrive'],
    ['backups', 'librarybackup', 'Library backup (off this PC)', 'library backup onedrive other pc broken lost restore missing items snapshot'],
    ['backups', 'libraryfolder', 'Library folder in File Explorer', 'library folder file explorer windows folders files drag sync mirror disk'],
    ['backups', 'share', 'Share your setup', 'share export import setup settings themes workspaces send another pc colleague copy configuration'],
    ['backups', 'data', 'Where everything is stored', 'data folder location appdata storage path disk move update customisation customization'],
    ['backups', 'reset', 'Reset to factory settings', 'reset factory default fresh install start again clear wipe restore undo personalisation personalization'],
    ['about', 'about', 'About ClearStage', 'about version help commands tips hidden extras developer'],
  ];

  let state = { cur: 'general', highlight: null, query: '' };

  Set.open = (tab, highlight) => {
    if (tab && highlight && homeOf(tab, highlight) && homeOf(tab, highlight) !== tab) tab = homeOf(tab, highlight);
    state = { cur: TABS.some(t => t[0] === tab) ? tab : (tab === 'campuses' ? 'workspaces' : 'general'), highlight: highlight || null, query: '' };
    UI.modal('Settings', (body) => {
      body.classList.add('set-body');
      const side = h('div.set-side');
      const q = h('input.input.set-search', { type: 'search', placeholder: 'Search settings…', spellcheck: false });
      const results = h('div.set-results');
      const nav = h('div.set-nav');
      const pane = h('div.set-pane');
      side.append(q, results, nav);
      body.append(side, pane);

      const paintNav = () => {
        nav.innerHTML = '';
        for (const [k, l, ic, grp] of TABS) { if (grp) nav.appendChild(h('div.set-group', null, grp)); nav.appendChild(h('button' + (k === state.cur ? '.on' : ''), { onclick: () => go(k) }, h('span.set-ic', null, UI.icon(ic)), l)); }
      };
      // Each paint builds a fresh page and only shows it if no newer paint started meanwhile
      // (two quick paints used to both add their cards, showing things twice).
      let paintNo = 0;
      const paint = async () => {
        paintNav();
        const my = ++paintNo, cur = state.cur, page = h('div.set-page');
        const title = TABS.find(t => t[0] === cur);
        page.appendChild(h('h2.set-title', null, title[1]));
        const shownSoon = setTimeout(() => { if (my === paintNo) pane.replaceChildren(page); }, 120);   // a slow page shows as it fills
        if (SECTIONS[cur]) await SECTIONS[cur](page, paint);
        // Leave out cards that belong on another tab, and bring in the ones that belong here
        for (const c of [...page.querySelectorAll(':scope > .set-card[data-key]')]) if (homeOf(cur, c.dataset.key) !== cur) c.remove();
        for (const src of new globalThis.Set(Object.keys(MOVE).filter(k => MOVE[k] === cur).map(k => k.split(':')[0]))) {
          const tmp = h('div'); try { await SECTIONS[src](tmp, paint); } catch (e) { console.warn(e); }
          for (const c of tmp.querySelectorAll(':scope > .set-card[data-key]')) if (homeOf(src, c.dataset.key) === cur) page.appendChild(c);
        }
        if (my !== paintNo) return;
        if (!page.querySelector('.set-card')) page.appendChild(h('p.muted', null, 'Nothing to set here yet.'));
        clearTimeout(shownSoon);
        if (my !== paintNo) return;
        if (page.parentNode !== pane) pane.replaceChildren(page);
        if (state.highlight) {
          const el = pane.querySelector('[data-key="' + state.highlight + '"]');
          if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1600); }
          state.highlight = null;
        }
      };
      const go = (k, key) => { if (key && homeOf(k, key)) k = homeOf(k, key); state.cur = k; state.highlight = key || null; paint(); };

      const paintResults = () => {
        results.innerHTML = '';
        const text = q.value.trim();
        results.hidden = !text;
        nav.hidden = !!text;
        if (!text) return;
        for (const hit of Set.search(text)) {
          if (!homeOf(hit[0], hit[1])) continue;
          const tab = TABS.find(t => t[0] === homeOf(hit[0], hit[1]));
          results.appendChild(h('button.set-hit', { onclick: () => { q.value = ''; paintResults(); go(hit[0], hit[1]); } },
            h('span.set-hit-title', null, hit[2]), h('span.set-hit-tab', null, tab[1])));
        }
      };
      q.addEventListener('input', paintResults);
      q.addEventListener('keydown', e => { if (e.key === 'Enter') { const b = results.querySelector('.set-hit'); if (b) b.click(); } });
      results.hidden = true;
      paint();
      setTimeout(() => q.focus(), 50);
    }, { wide: true });
  };

  // ---- Forgiving search: always returns the closest matches, even with typos ----
  const norm = s => s.toLowerCase().replace(/colour/g, 'color').replace(/[^a-z0-9 ]+/g, ' ').trim();
  function lev(a, b) {
    if (a === b) return 0; if (!a.length) return b.length; if (!b.length) return a.length;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }
  const grams = s => { const g = new globalThis.Set(); const t = '  ' + s + ' '; for (let i = 0; i < t.length - 2; i++) g.add(t.slice(i, i + 3)); return g; };
  function wordScore(q, w) {
    if (w === q) return 1;
    if (w.startsWith(q)) return 0.9;
    if (w.includes(q) && q.length >= 3) return 0.75;
    const d = lev(q, w.slice(0, Math.max(q.length, Math.min(w.length, q.length + 2))));
    const ls = 1 - d / Math.max(q.length, 1);
    const gq = grams(q), gw = grams(w); let common = 0; for (const x of gq) if (gw.has(x)) common++;
    const tri = (2 * common) / (gq.size + gw.size);
    return Math.max(0, ls * 0.8, tri * 0.7);
  }
  Set.search = (text) => {
    const qs = norm(text).split(/\s+/).filter(Boolean);
    const scored = INDEX.map(entry => {
      const title = norm(entry[2]);
      const words = (title + ' ' + norm(entry[3]) + ' ' + norm(TABS.find(t => t[0] === entry[0])[1])).split(/\s+/);
      let total = 0;
      for (const q of qs) { let best = 0; for (const w of words) best = Math.max(best, wordScore(q, w)); total += best; }
      let score = total / qs.length;
      if (title.includes(norm(text))) score += 0.5;
      return { entry, score };
    });
    scored.sort((a, b) => b.score - a.score);
    const top = scored[0].score;
    return scored.filter((s, i) => i < 3 || s.score >= top * 0.75).slice(0, 7).map(s => s.entry);
  };

  // ---- Helpers ----
  const save = patch => S.saveSettings(patch).catch(e => toast(e.message, 'error'));
  const card = (key, title, desc, ...children) => h('section.set-card', { 'data-key': key }, h('div.set-card-head', null, h('h3', null, title), desc ? h('p.set-desc', null, desc) : null), ...children);
  // On/off settings are switches: the label on the left, the switch on the right
  const chk = (label, value, onChange, hint) => { const c = h('input.switch', { type: 'checkbox', checked: !!value, role: 'switch' }); c.addEventListener('change', () => onChange(c.checked)); return h('label.set-toggle', null, h('span.t-text', null, h('span.t-label', null, label), hint ? h('span.t-hint', null, hint) : null), c); };
  const num = (value, onChange, attrs) => { const i = h('input.input.num', Object.assign({ type: 'number', value }, attrs || {})); i.addEventListener('change', () => onChange(+i.value)); return i; };
  const imp = () => S.settings.importDefaults || {};
  const setImp = patch => save({ importDefaults: Object.assign({}, imp(), patch) });

  const SECTIONS = {
    general(p, repaint) {
      p.appendChild(card('setup', 'Set up this PC', 'PC name, screens, sharing and backups.',
        h('div.row-flex.wrap', null, h('button.btn' + (S.settings.setupNeeded ? '.primary' : ''), { onclick: () => { const x = [...document.querySelectorAll('.modal-head .icon-btn')].pop(); if (x) x.click(); Setup.open(); } }, S.settings.setupNeeded ? 'Finish setting up' : 'Run setup again'),
          S.settings.setupNeeded ? h('span.hint', null, 'Not finished yet') : null),
        chk('Ask before closing ClearStage', S.settings.confirmClose !== false, v => save({ confirmClose: v }))));
      p.appendChild(card('pptx', 'PowerPoint import', null,
        chk('Ask each time', imp().pptxAsk !== false, v => { setImp({ pptxAsk: v }); repaint(); }, 'Choose Exact or Editable whenever you add a PowerPoint.'),
        imp().pptxAsk === false ? h('div', null, h('p.hint', null, 'Always use:'), seg([['exact', 'Exact (looks identical)'], ['editable', 'Editable (change the text)']], imp().pptxMode || 'exact', v => setImp({ pptxMode: v }))) : null,
        h('p.hint', null, 'Exact needs PowerPoint installed on this PC.')));
      const cur = S.settings.transition || { type: 'cut' };
      p.appendChild(card('transition', 'Default transition', 'Used when a slide has no transition of its own.',
        h('div.row-flex.wrap', null, ...Grid.TRANSITIONS.filter(t => t[1]).map(([l, v]) => h('button.btn.small' + (Grid.trSame(cur, v) ? '.on' : ''), { onclick: async () => { await save({ transition: Object.assign({}, v) }); repaint(); } }, l)))));
      p.appendChild(card('media', 'Photos, videos and music', 'Defaults for new media.',
        h('div.grid2', null,
          field('Photo duration (seconds, 0 = manual)', num(imp().imageSeconds || 0, v => setImp({ imageSeconds: v || 0 }), { min: 0 })),
          field('New videos', seg([['stop', 'Play once'], ['loop', 'Loop']], imp().videoLoop ? 'loop' : 'stop', v => setImp({ videoLoop: v === 'loop' })))),
        field('New music', seg([['stop', 'Stop at end'], ['loop', 'Loop'], ['next', 'Play next track']], imp().audioEnd || 'stop', v => setImp({ audioEnd: v })))));
      p.appendChild(card('motion', 'Motion', null,
        chk('Reduce motion', S.settings.reducedMotion, v => save({ reducedMotion: v }), 'Skips spin animations and confetti.')));
      p.appendChild(card('lyrics', 'Lyric slides', null,
        field('Lines per lyric slide (new songs)', num((S.settings.bible || {}).linesPerSlide || 4, v => save({ bible: Object.assign({}, S.settings.bible, { linesPerSlide: v || 4 }) }), { min: 1, max: 8 }))));
    },

    display(p, repaint) {
      // Control panel (the right-hand side): what it shows, in what order, and how big
      if (window.RightPanel) {
        const R = RightPanel, cfg = R.get();
        const rows = h('div.rp-set-list');
        cfg.order.forEach((id, i) => {
          const s = R.SECTIONS.find(x => x.id === id); if (!s) return;
          rows.appendChild(h('div.rp-set-row', null,
            h('span.rp-set-name', null, s.title),
            h('button.icon-btn.small', { title: 'Move up', disabled: i === 0, onclick: () => { R.move(id, -1); repaint(); } }, UI.icon('arrowUp', 13)),
            h('button.icon-btn.small', { title: 'Move down', disabled: i === cfg.order.length - 1, onclick: () => { R.move(id, 1); repaint(); } }, UI.icon('arrowDown', 13)),
            s.fixed ? h('span.muted.small', null, 'Always shown') : h('input.switch', { type: 'checkbox', role: 'switch', checked: !cfg.hidden.includes(id), title: 'Show or hide', onchange: e => { R.set(c => { c.hidden = e.target.checked ? c.hidden.filter(x => x !== id) : c.hidden.concat(id); }); } })));
        });
        p.appendChild(card('rightpanel', 'Control panel', 'The panel on the right while presenting. Sections stay in place; drag the line under Notes to resize it. Live tools grows to fit its controls.',
          rows,
          field('Next preview size', UI.seg([['small', 'Small'], ['half', 'Half'], ['large', 'Large']], cfg.nextSize, v => R.set(c => { c.nextSize = v; }))),
          field('Notes text size', UI.seg([['small', 'Small'], ['normal', 'Normal'], ['large', 'Large'], ['huge', 'Extra large']], cfg.noteSize, v => R.set(c => { c.noteSize = v; }))),
          h('div.row-flex', null, h('button.btn.small', { onclick: () => { R.reset(); repaint(); } }, 'Reset the control panel'))));
      }
      const ACC = [['#4c7dff', 'Blue'], ['#22a06b', 'Green'], ['#14a3a3', 'Teal'], ['#8b5cf6', 'Purple'], ['#e0457b', 'Pink'], ['#ef7d22', 'Orange'], ['#e5484d', 'Red'], ['#d4a72c', 'Gold']];
      const acc = (S.settings.accent || '#4c7dff').toLowerCase();
      const pick = async c => { App.applyAccent(c); await save({ accent: c }); repaint(); };
      const custom = h('input.color', { type: 'color', value: acc, title: 'Any colour' });
      custom.addEventListener('change', () => pick(custom.value));
      p.appendChild(card('accent', 'Highlight colour', 'Used for buttons, selections and other highlights.',
        h('div.acc-row', null, ...ACC.map(([c, n]) => h('button.acc-sw' + (c === acc ? '.on' : ''), { style: { '--sw': c }, title: n, 'aria-label': n, onclick: () => pick(c) })),
          h('label.acc-custom', null, custom, h('span', null, ACC.some(x => x[0] === acc) ? 'Custom…' : 'Custom'))),
        h('div.row-flex', null, h('button.btn.small.primary', null, 'Example button'), h('span.hint', null, ACC.find(x => x[0] === acc) ? ACC.find(x => x[0] === acc)[1] : acc.toUpperCase()))));
      // Clock and date on the home screen
      const ck = Object.assign({ show: true, h24: 'auto', seconds: false, date: 'auto' }, S.settings.clock);
      const setCk = async patch => { await save({ clock: Object.assign({}, ck, patch) }); if (window.Home && !$('#home').hidden) Home.tick(true); if (window.Home) Home.topTick(true); repaint(); };
      const seg = (opts, val, on) => h('div.seg', null, ...opts.map(([v, l]) => h('button' + (v === val ? '.on' : ''), { type: 'button', onclick: () => on(v) }, l)));
      const prev = window.Home && Home.clockText ? Home.clockText(new Date(), ck) : { time: '', date: '' };
      p.appendChild(card('clock', 'Clock and date', 'The big clock on the home screen and the small one at the top of a workspace. Automatic follows this PC’s Windows region settings.',
        h('div.ck-preview', null, h('div.ck-time', null, prev.time || '—'), prev.date ? h('div.ck-date', null, prev.date) : null),
        chk('Show the clock on the home screen', ck.show, v => setCk({ show: v })),
        chk('Show a small clock at the top of a workspace', ck.top !== false, v => setCk({ top: v })),
        h('div.ck-row', null, h('span.t-label', null, 'Time'), seg([['auto', 'Automatic (Windows)'], [false, '12-hour'], [true, '24-hour']], ck.h24, v => setCk({ h24: v }))),
        chk('Show seconds', ck.seconds, v => setCk({ seconds: v })),
        h('div.ck-row', null, h('span.t-label', null, 'Date'), seg([['auto', 'Automatic (Windows)'], ['long', 'Thursday 3 December'], ['short', 'Thu 3 Dec'], ['numeric', '03/12/2026'], ['none', 'Hide']], ck.date, v => setCk({ date: v })))));
      const cur = Math.round((S.settings.uiScale || 1) * 100);
      const label = h('span.scale-val', null, cur + '%');
      const range = h('input.scale-range', { type: 'range', min: 60, max: 160, step: 5, value: cur });
      const apply = async v => { v = Math.max(60, Math.min(160, v)); range.value = v; label.textContent = v + '%'; await bp.call('ui:zoom', v / 100); save({ uiScale: v / 100 }); };
      range.addEventListener('change', () => apply(+range.value));
      range.addEventListener('input', () => { label.textContent = range.value + '%'; });
      p.appendChild(card('scale', 'Interface size', 'Saved for this PC.',
        h('div.scale-row', null, h('button.btn', { onclick: () => apply(+range.value - 10) }, 'A−'), range, h('button.btn', { onclick: () => apply(+range.value + 10) }, 'A+'), label),
        h('div.row-flex.wrap', null, ...[[80, 'Compact'], [100, 'Normal'], [120, 'Large'], [140, 'Extra large']].map(([v, l]) => h('button.btn.small' + (cur === v ? '.on' : ''), { onclick: async () => { await apply(v); repaint(); } }, l)))));
      p.appendChild(card('thumbs', 'Slide thumbnail size', 'Shortcuts: Ctrl +, Ctrl − and Ctrl 0.',
        h('div.row-flex', null, h('button.btn', { onclick: () => Grid.zoom(-1) }, '− Smaller'), h('button.btn', { onclick: () => Grid.zoom(0) }, 'Normal'), h('button.btn', { onclick: () => Grid.zoom(1) }, '＋ Bigger'))));
    },

    screens(p, repaint) {
      const s = S.settings;
      const opts = [['', 'Automatic (second screen if there is one)'], ...S.displays.map(d => [String(d.id), d.label])];
      p.appendChild(card('output', 'Output screen', 'Saved separately for each workspace.',
        field('Show the output on', select(opts, s.outputDisplayId ? String(s.outputDisplayId) : '', async v => {
          const id = v ? +v : null;
          const cs = Object.assign({}, s.campusSettings || {}); cs[S.campus] = Object.assign({}, cs[S.campus], { outputDisplayId: id });
          await save({ outputDisplayId: id, campusSettings: cs }); if (S.outputOpen) bp.call('output:reopen');
        })),
        chk('Live preview shows the real output', S.settings.mirrorPreview !== false, async v => { await save({ mirrorPreview: v }); v ? Live.startMirror() : Live.stopMirror(); if (!v) Live.syncFrames(false); Live.renderPanel(); }),
        chk('Keep playing media on this PC when the output is off', S.settings.previewWhenOff !== false, async v => { await save({ previewWhenOff: v }); bp.call('output:preview').catch(() => {}); }, 'Sound comes out of this computer and the preview keeps moving.'),
        chk('Show the output in a window instead of full screen', s.outputWindowed, async v => { await save({ outputWindowed: v }); if (S.outputOpen) bp.call('output:reopen'); }, 'Handy for video calls or testing on one screen.'),
        h('p.hint', null, 'Press Esc on the output to close it.')));
      const remembered = Object.entries(s.campusSettings || {}).filter(([, v]) => v && v.rememberScreen);
      p.appendChild(card('ask', 'Ask which screen to use', null,
        chk('Ask when opening a workspace', s.askOutputScreen !== false, async v => { await save({ askOutputScreen: v }); repaint(); }),
        remembered.length ? h('div.row-flex.wrap', null, h('span.muted', null, 'Remembered for: ' + remembered.map(([id]) => (S.library.campuses.find(c => c.id === id) || { name: id }).name).join(', ')),
          h('button.btn.small', { onclick: async () => { const cs = JSON.parse(JSON.stringify(s.campusSettings || {})); for (const k in cs) { delete cs[k].rememberScreen; delete cs[k].rememberChoice; } await save({ campusSettings: cs }); repaint(); toast('ClearStage will ask again'); } }, 'Ask again next time')) : null));
      p.appendChild(card('test', 'Test patterns', null,
        h('div.row-flex.wrap', null, ...[['bars', 'Colour bars'], ['grid', 'Grid & focus'], ['white', 'White'], ['black', 'Black'], ['red', 'Red'], ['green', 'Green'], ['blue', 'Blue'], ['gradient', 'Gradient']].map(([k, l]) => h('button.btn.small' + (S.layers.test === k ? '.on' : ''), { onclick: () => { Live.test(k); repaint(); } }, l)), h('button.btn.small', { onclick: () => { Live.test(null); repaint(); } }, 'Off'))));
      const m = Object.assign({ top: 0, right: 0, bottom: 0, left: 0, radius: 0 }, s.mask);
      const n = (k, l) => field(l, num(m[k], v => { m[k] = v || 0; save({ mask: Object.assign({}, m) }); }, { min: 0 }));
      p.appendChild(card('mask', 'Mask / crop edges', 'In pixels, for screens smaller than the picture.',
        h('div.grid4', null, n('top', 'Top'), n('right', 'Right'), n('bottom', 'Bottom'), n('left', 'Left')), h('div.grid4', null, n('radius', 'Corner radius'))));
    },

    workspaces(p, repaint) {
      const list = h('div');
      for (const c of S.library.campuses) {
        const name = h('input.input', { value: c.name }); name.addEventListener('change', () => { c.name = name.value.trim() || c.name; S.saveLibrary(); App.paintCampus(); });
        const sub = h('input.input', { value: c.subtitle || '', placeholder: 'Optional' }); sub.addEventListener('change', () => { c.subtitle = sub.value; S.saveLibrary(); });
        const col = h('input.color', { type: 'color', value: c.color || '#4c7dff' }); col.addEventListener('change', () => { c.color = col.value; S.saveLibrary(); App.paintCampus(); });
        list.appendChild(h('div.campus-set', null,
          h('div.campus-logo.small', { style: { '--c': c.color || '#4c7dff' } }, c.logo ? h('img', { src: S.mediaUrl(c.logo) }) : h('span', null, (c.name || '?')[0])),
          h('div.grow', null,
            h('div.grid2', null, field('Name', name), field('Subtitle', sub)),
            h('div.row-flex.wrap', null, h('label.color-lab', null, col, 'Colour'),
              h('button.btn.small', { onclick: async () => { const [f] = await bp.call('dialog:open', { properties: ['openFile'], filters: [{ name: 'Images', extensions: BPModel.MEDIA_EXT.image }] }); if (!f) return; c.logo = await bp.call('media:copyIn', f); S.saveLibrary(); Live.push(); repaint(); } }, c.logo ? 'Change logo…' : 'Set logo…'),
              SharedUI.isShared(c.id) ? h('button.btn.small', { title: SharedUI.othersText(c.id), onclick: () => Settings.open('sync', 'mine') }, UI.icon('sync', 13), ' Shared') : h('button.btn.small', { onclick: async () => { if (await SharedUI.share(c)) repaint(); } }, 'Share…'),
              h('button.btn.small', { title: 'Use a photo you copied in a playlist, the Library or File Explorer', onclick: async () => { const f = await Select.pastePicture(); if (!f) return UI.toast('Copy a photo first, then paste it here', 'warn'); c.logo = f; S.saveLibrary(); Live.push(); repaint(); UI.toast('Logo updated for “' + c.name + '”'); } }, 'Paste logo'),
              c.logo ? h('button.btn.small', { onclick: () => { c.logo = null; S.saveLibrary(); Live.push(); repaint(); } }, 'Remove logo') : null,
              h('span.grow'),
              h('button.btn.small.danger', { onclick: async () => {
                if (!(await SharedUI.deleteWorkspace(c))) return;
                if (S.campus === c.id) { UI.closeTopModal(); Home.show(); }
                repaint();
              } }, 'Delete')))));
      }
      p.appendChild(card('list', 'Workspaces', 'Each workspace has its own playlists, logo and output screen.',
        list, h('div.row-flex', null, h('button.btn', { onclick: () => Home.add(repaint) }, '＋ New workspace'), h('span.hint', null, 'Logos show when the screen is cleared. 1920×1080 works best.'))));
      p.appendChild(card('libeverywhere', 'Library in every workspace', 'Show every Library folder and item in every workspace, whichever workspace it was added in.',
        chk('Show the whole Library in every workspace', S.settings.libraryEverywhere !== false, async v => { await save({ libraryEverywhere: v }); S.emit('library'); S.emit('grid'); repaint(); })));
      const lic = h('input.input', { value: S.library.ccliLicence || '', placeholder: 'e.g. 123456' }); lic.addEventListener('change', () => { S.library.ccliLicence = lic.value.trim(); S.saveLibrary(); });
      p.appendChild(card('ccli', 'CCLI licence', 'Shown on the first and last lyric slide.', field('CCLI licence number', lic)));
    },

    themes(p, repaint) {
      const ids = S.library.themes.map(t => [t.id, t.name]);
      p.appendChild(card('defaults', 'Default themes', 'Used for new slides, songs and Bible readings.',
        h('div.grid3', null,
          field('Slides', select(ids, S.library.defaultThemeId, v => { S.library.defaultThemeId = v; S.saveLibrary(); })),
          field('Songs', select(ids, S.library.songThemeId, v => { S.library.songThemeId = v; S.saveLibrary(); })),
          field('Bible', select(ids, S.library.scriptureThemeId, v => { S.library.scriptureThemeId = v; S.saveLibrary(); })))));
      const box = card('list', 'Edit themes', null);
      for (const t of S.library.themes) {
        const pv = h('div.theme-pv');
        const draw = () => { const s = BPModel.newSlide(t, 'Amazing grace, how sweet the sound\nthat saved a wretch like me'); BPRender.render(pv, { slide: s }, { mediaUrl: S.mediaUrl }); };
        const name = h('input.input', { value: t.name }); name.addEventListener('change', () => { t.name = name.value || t.name; S.saveLibrary(); });
        const font = h('input.input', { value: t.text.font }); font.addEventListener('change', () => { t.text.font = font.value; S.saveLibrary(); draw(); });
        const size = num(t.text.size, v => { t.text.size = v || 72; S.saveLibrary(); draw(); });
        const col = h('input.color', { type: 'color', value: t.text.color }); col.addEventListener('input', () => { t.text.color = col.value; S.saveLibrary(); draw(); });
        const bg = h('input.color', { type: 'color', value: (t.background.color || '#000000').slice(0, 7) }); bg.addEventListener('input', () => { t.background.color = bg.value; S.saveLibrary(); draw(); });
        box.appendChild(h('div.theme-card', null, pv, h('div.theme-fields', null,
          field('Name', name), h('div.grid3', null, field('Font', font), field('Size', size), field('Text colour', col)),
          h('div.row-flex.wrap', null, h('label.color-lab', null, bg, 'Background'),
            h('button.btn.small', { onclick: async () => { const [f] = await bp.call('dialog:open', { properties: ['openFile'], filters: [{ name: 'Images & video', extensions: [...BPModel.MEDIA_EXT.image, ...BPModel.MEDIA_EXT.video] }] }); if (!f) return; t.background.media = await bp.call('media:copyIn', f); t.background.kind = BPModel.kindOf(f); t.background.scale = 'fill'; S.saveLibrary(); draw(); } }, 'Background image / video…'),
            h('button.btn.small', { onclick: async () => { const r = await Backgrounds.pick({ title: 'Theme background' }); if (!r) return; t.background.media = r.file; t.background.kind = r.kind; t.background.scale = 'fill'; if (r.kind === 'video') t.background.loop = true; S.saveLibrary(); repaint(); } }, 'From collection…'),
            t.background.media ? h('button.btn.small', { onclick: () => { delete t.background.media; S.saveLibrary(); repaint(); } }, 'Remove') : null),
          h('div.row-flex.wrap', null,
            seg([['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']], t.text.valign, v => { t.text.valign = v; S.saveLibrary(); draw(); }),
            seg([['left', 'Left'], ['center', 'Centre'], ['right', 'Right']], t.text.align, v => { t.text.align = v; S.saveLibrary(); draw(); }),
            h('button.btn.small' + (t.text.bold ? '.on' : ''), { onclick: () => { t.text.bold = !t.text.bold; S.saveLibrary(); repaint(); } }, 'Bold'),
            h('button.btn.small' + (t.text.shadow ? '.on' : ''), { onclick: () => { t.text.shadow = !t.text.shadow; S.saveLibrary(); repaint(); } }, 'Shadow'),
            S.library.themes.length > 1 ? h('button.btn.small.danger', { onclick: async () => {
              if (!(await UI.confirmBox('Delete theme “' + t.name + '”?', 'It goes to the Recycle bin. Items using it switch to the default theme.', 'Move to Recycle bin', true))) return;
              await S.binPut('theme', t, t.name);
              S.library.themes = S.library.themes.filter(x => x !== t);
              for (const k of ['defaultThemeId', 'songThemeId', 'scriptureThemeId']) if (S.library[k] === t.id) S.library[k] = S.library.themes[0].id;
              S.saveLibrary(); repaint();
            } }, 'Delete') : null))));
        requestAnimationFrame(draw);
      }
      box.appendChild(h('button.btn', { onclick: () => { const base = JSON.parse(JSON.stringify(S.library.themes[0])); base.id = BPModel.uid('theme'); base.name = 'New theme'; S.library.themes.push(base); S.saveLibrary(); repaint(); } }, '＋ New theme'));
      p.appendChild(box);
    },

    async bible(p, repaint) {
      const b = Object.assign({}, S.settings.bible);
      const setB = patch => save({ bible: Object.assign({}, S.settings.bible, patch) });
      let list = [];
      try { list = (await bp.call('bible:translations')) || []; } catch (e) {}
      const kjv = list.find(t => t.id === 'KJV');
      p.appendChild(card('translation', 'Bible translation', 'Add a translation after a reference to switch, e.g. “Jn 3:16 ESV”.',
        field('Default translation', select(list.map(t => [t.id, t.id + ' — ' + t.name + (t.ready ? '' : ' (needs ' + t.needs + ')')]), b.translation || 'KJV', v => setB({ translation: v }))),
        h('div.row-flex.wrap', null, h('span', null, 'KJV: ' + (kjv && kjv.ready ? 'downloaded ✓' : 'not downloaded yet')),
          h('button.btn.small', { onclick: async () => { toast('Downloading KJV…'); try { await bp.call('bible:download'); toast('KJV ready'); repaint(); } catch (e) { toast(e.message, 'error'); } } }, kjv && kjv.ready ? 'Re-download' : 'Download KJV (free)'),
          h('button.btn.small', { onclick: async () => { const [f] = await bp.call('dialog:open', { properties: ['openFile'], filters: [{ name: 'Bible JSON', extensions: ['json'] }] }); if (!f) return; try { await bp.call('bible:importFile', f); toast('Bible imported'); repaint(); } catch (e) { toast(e.message, 'error'); } } }, 'Import file…'))));
      // ---- NIV and other translations through API.Bible (free for non-commercial use, like a school) ----
      const ids = Object.assign({}, b.apiBibleIds);
      const nivReady = !!(b.apiBibleKey && ids.NIV);
      // Keys show as dots; the eye button shows them while you check one
      const secret = inp => {
        inp.type = 'password'; inp.autocomplete = 'off'; inp.spellcheck = false;
        const eye = h('button.icon-btn.secret-eye', { type: 'button', title: 'Show key', onclick: () => { const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; eye.title = show ? 'Hide key' : 'Show key'; eye.classList.toggle('on', show); } }, UI.icon('eye', 16));
        return h('div.secret', null, inp, eye);
      };
      const ab = h('input.input', { value: b.apiBibleKey || '', placeholder: 'Paste your API.Bible key here' });
      const found = h('div.bib-found');
      const listBibles = async () => {
        const key = ab.value.trim(); if (!key) { ab.focus(); return toast('Paste your API.Bible key first', 'warn'); }
        found.innerHTML = ''; found.append(h('div.sh-loading', null, h('span.spin'), 'Checking your key…'));
        let r;
        try { r = await bp.call('bible:apiList', key); } catch (e) { r = { __error: e.message }; }
        found.innerHTML = '';
        if (!Array.isArray(r)) { found.append(h('p.hint.warn-text', null, (r && r.__error) || 'Couldn’t check that key')); return; }
        const nb = Object.assign({}, S.settings.bible.apiBibleIds);
        // NIV (and NKJV) are connected automatically when the key allows them
        let auto = [];
        for (const want of ['NIV', 'NIVUK', 'NKJV', 'NLT', 'NIRV', 'CSB', 'NASB', 'MSG', 'AMP']) { const m = r.find(x => x.abbr === want); const keyName = want === 'NIVUK' ? 'NIV' : want; if (m && !nb[keyName]) { nb[keyName] = m.id; auto.push(keyName); } }
        await setB({ apiBibleKey: key, apiBibleIds: nb });
        if (!r.length) found.append(h('p.hint.warn-text', null, 'That key works, but no English Bibles are switched on for it yet. On api.bible, open your app and add the NIV.'));
        else {
          found.append(h('p.hint', null, auto.length ? '✓ Connected: ' + auto.join(', ') + '.' : '✓ Key works.' , ' Tick any others you want:'));
          const grid = h('div.bib-grid');
          for (const x of r.slice(0, 40)) {
            const on = Object.values(nb).includes(x.id);
            const c = h('input', { type: 'checkbox', checked: on });
            c.addEventListener('change', async () => { const cur = Object.assign({}, S.settings.bible.apiBibleIds); if (c.checked) cur[x.abbr] = x.id; else for (const k of Object.keys(cur)) if (cur[k] === x.id) delete cur[k]; await setB({ apiBibleIds: cur }); });
            grid.append(h('label.check', { title: x.description }, c, h('span', null, h('b', null, x.abbr), ' ', h('small.muted', null, x.name))));
          }
          found.append(grid);
          if (nb.NIV && b.translation !== 'NIV') found.append(h('div.row-flex', null, h('button.btn.small.primary', { onclick: async () => { await setB({ translation: 'NIV' }); toast('NIV is now the default'); repaint(); } }, 'Make NIV the default')));
        }
      };
      const nivCard = card('niv', 'NIV and other translations', 'Free for non-commercial use through API.Bible. One key works on every PC.',
        nivReady ? h('div.sh-status.ok', null, h('span.sdot'), h('div.grow', null, h('strong', null, 'NIV is connected'), h('small', null, 'Type a reference like “Jn 3:16 NIV”' + (b.translation === 'NIV' ? ' — it’s the default.' : '.')))) : null,
        (() => { const steps = h('ol.bib-steps', null,
          h('li', null, 'Go to ', h('button.link', { onclick: () => bp.call('open:url', 'https://api.bible/sign-up') }, 'api.bible/sign-up'), ' and create a free account.'),
          h('li', null, 'Create an app, choose the ', h('b', null, 'NIV'), ' as one of your Bibles, and copy your API key.'),
          h('li', null, 'Paste the key below and press ', h('b', null, 'Connect'), '.'));
          return nivReady ? h('details', null, h('summary', null, 'How to set it up'), steps) : steps; })(),
        h('div.row-flex', null, secret(ab), h('button.btn.primary', { onclick: listBibles }, nivReady ? 'Check again' : 'Connect')),
        found,
        h('p.hint', null, 'Passages are saved after first use, so they work offline.'));
      p.appendChild(nivCard);
      // ---- Free translations: no key, nothing to sign up for ----
      const freeBox = h('div.bib-found');
      const showFree = async () => {
        freeBox.innerHTML = ''; freeBox.append(h('div.sh-loading', null, h('span.spin'), 'Getting the list…'));
        let r; try { r = await bp.call('bible:freeList'); } catch (e) { r = { __error: e.message }; }
        freeBox.innerHTML = '';
        if (!Array.isArray(r)) { freeBox.append(h('p.hint.warn-text', null, (r && r.__error) || 'Couldn’t reach the Free Use Bible API — check the internet connection.')); return; }
        const q = h('input.input', { placeholder: 'Filter (e.g. web, literal, Australian)…', style: { maxWidth: '320px' } });
        const grid = h('div.bib-grid');
        const draw = () => {
          grid.innerHTML = ''; const f = q.value.trim().toLowerCase();
          const cur = (S.settings.bible || {}).freeIds || {};
          for (const x of r.filter(x => !f || (x.short + ' ' + x.name).toLowerCase().includes(f)).slice(0, 80)) {
            const built = x.id === 'BSB';
            const on = built || Object.values(cur).some(v => v.id === x.id);
            const c = h('input', { type: 'checkbox', checked: on, disabled: built });
            c.addEventListener('change', async () => { const nf = Object.assign({}, (S.settings.bible || {}).freeIds); if (c.checked) nf[x.short] = { id: x.id, name: x.name }; else for (const k of Object.keys(nf)) if (nf[k].id === x.id) delete nf[k]; await setB({ freeIds: nf }); toast(c.checked ? x.short + ' added — type “Jn 3:16 ' + x.short + '”' : x.short + ' removed'); });
            grid.append(h('label.check', { title: x.license || x.website || '' }, c, h('span', null, h('b', null, x.short), ' ', h('small.muted', null, x.name + (built ? ' (built in)' : '')))));
          }
        };
        q.addEventListener('input', draw); draw();
        freeBox.append(q, grid);
      };
      p.appendChild(card('free', 'Free translations (no key needed)', 'No account needed. The Berean Standard Bible (BSB) is built in.',
        h('div.row-flex.wrap', null, b.translation !== 'BSB' ? h('button.btn.small', { onclick: async () => { await setB({ translation: 'BSB' }); toast('BSB is now the default'); repaint(); } }, 'Make BSB the default') : h('span.muted', null, 'BSB is the default.'),
          h('button.btn.small', { onclick: showFree }, 'Show more free translations…')),
        freeBox));
      const esv = h('input.input', { value: b.esvKey || '', placeholder: 'Paste your ESV API key' }); esv.addEventListener('change', () => setB({ esvKey: esv.value.trim() }));
      const idField = tr => { const i = h('input.input', { value: ids[tr] || '', placeholder: 'Found automatically' }); i.addEventListener('change', () => { const cur = Object.assign({}, S.settings.bible.apiBibleIds); cur[tr] = i.value.trim(); if (!cur[tr]) delete cur[tr]; setB({ apiBibleIds: cur }); }); return field(tr + ' Bible ID', i); };
      p.appendChild(card('keys', 'Other Bible keys', null,
        field('ESV API key', secret(esv), 'Free from api.esv.org.'),
        h('details.remote-more', null, h('summary', null, 'Bible IDs (advanced)'), h('div.grid2', null, idField('NIV'), idField('NKJV')))));
      p.appendChild(card('verses', 'Verses per slide', null, field('Verses on each Bible slide', num(b.versesPerSlide || 1, v => setB({ versesPerSlide: v || 1 }), { min: 1, max: 4 }))));
    },

    async remote(p, repaint) {
      const r = Object.assign({ enabled: true, port: 8765, pin: '' }, S.settings.remote);
      let info = S.remote || {};
      try { info = await bp.call('remote:info'); } catch (e) {}
      const c = card('remote', 'Remote', 'Control slides from a phone or tablet.',
        chk('Turn on the remote', r.enabled, async v => { await save({ remote: Object.assign({}, r, { enabled: v }) }); repaint(); }));
      if (info.running && info.urls && info.urls.length) {
        const nets = info.nets && info.nets.length ? info.nets : info.urls.map(u => ({ url: u, name: '' }));
        const withPin = u => u + (r.pin ? '?pin=' + r.pin : '');
        const urlRow = (n, main) => h('div.remote-url' + (main ? '.main' : ''), null, h('code', null, withPin(n.url)), n.name ? h('span.hint', null, n.name) : null, h('button.btn.small', { onclick: () => { navigator.clipboard.writeText(withPin(n.url)); toast('Copied'); } }, 'Copy'));
        c.appendChild(h('p', null, 'Open this on a phone or tablet:'));
        c.appendChild(urlRow(nets[0], true));
        // No IP needed: the PC answers to a name, and the phone remote lists every ClearStage PC it can find
        if (info.localNames && info.localNames.length) {
          c.appendChild(h('p.hint', null, 'Or on the same Wi-Fi, without the numbers (iPhone, iPad and most Android phones):'));
          c.appendChild(urlRow({ url: 'http://' + info.localNames[1] + ':' + info.port + '/', name: 'this PC' }));
          c.appendChild(urlRow({ url: 'http://' + info.localNames[0] + ':' + info.port + '/', name: 'any ClearStage PC' }));
          if (info.nameState && info.nameState !== 'on') c.appendChild(h('p.hint.warn', null, 'This PC couldn’t start answering to its name (' + info.nameState.replace(/^error: /, '') + '). Use the address above, or the one link below.'));
          c.appendChild(h('p.hint', null, h('b', null, 'One link for every PC: '), 'open the remote on your phone, tap the PC name at the top, then “Save my one link”. Add the page it opens to your home screen. It works even if the school network blocks the names above.'));
        }
        if (nets.length > 1) { const more = h('details.remote-more', null, h('summary', null, 'Other addresses on this PC (' + (nets.length - 1) + ')')); nets.slice(1).forEach(n => more.appendChild(urlRow(n))); c.appendChild(more); }
        // Live status: has any phone actually reached this PC?
        const status = h('div.remote-status');
        const paintStatus = i => {
          status.innerHTML = '';
          if (i.clients) status.append(h('span.ok', null, UI.icon('check', 14), ' ' + i.clients + ' device' + (i.clients > 1 ? 's' : '') + ' connected'));
          else if (i.seen) status.append(h('span.ok', null, UI.icon('check', 14), ' A device reached this PC at ' + new Date(i.seen.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + ' (' + i.seen.ip + ')'));
          else status.append(h('span.warn', null, 'No phone or iPad has reached this PC yet.'));
        };
        paintStatus(info); c.appendChild(status);
        const poll = setInterval(async () => { if (!status.isConnected) return clearInterval(poll); try { paintStatus(await bp.call('remote:info')); } catch (e) {} }, 2500);
        // Windows Firewall
        const fw = h('div.remote-fw', null, h('span.hint', null, 'Checking Windows Firewall…'));
        c.appendChild(fw);
        const fixBtn = (label, plain) => h('button.btn.small' + (plain ? '' : '.primary'), { onclick: async e => { e.target.disabled = true; e.target.textContent = 'Waiting for Windows…'; const res = await bp.call('remote:firewallFix').catch(() => null); if (res && res.result === 'cancelled') toast('Windows didn’t allow the change. An administrator needs to approve it.', 'error'); else if (res) toast('Phones are now allowed through the firewall'); paintFw(res); } }, label || 'Allow phones through the firewall');
        const paintFw = st => {
          fw.innerHTML = '';
          if (!st || st.supported === false) { fw.remove(); return; }
          if (st.unknown) fw.append(h('span.hint', null, 'Couldn’t read the Windows Firewall settings. '), fixBtn());
          else if (st.block) fw.append(h('span.warn', null, 'Windows Firewall is blocking the remote. '), fixBtn());
          else if (st.allow) fw.append(h('span.ok', null, UI.icon('check', 14), ' Windows Firewall allows the remote'), fixBtn('Fix again', true));
          else fw.append(h('span.warn', null, 'Windows Firewall hasn’t been told to allow the remote. '), fixBtn());
        };
        bp.call('remote:firewall').then(paintFw).catch(() => paintFw(null));
        c.appendChild(h('details.remote-help', null, h('summary', null, 'Still loading forever on the phone?'),
          h('ol', null,
            h('li', null, 'Put the phone on the same network as this PC. Guest Wi-Fi often can’t see other devices, and mobile data won’t work.'),
            h('li', null, 'Press “Allow phones through the firewall” above (it asks for an administrator).'),
            h('li', null, 'If it still spins, allow incoming connections on TCP port ' + (r.port || 8765) + ' to this PC (your network admin can help).'))));
        c.appendChild(h('p.hint', null, 'Tip: add it to the phone’s home screen to open it like an app.'));
      } else if (r.enabled) c.appendChild(h('p.err', null, info.error || 'The remote is not running.'));
      p.appendChild(c);
      const port = num(r.port, async v => { await save({ remote: Object.assign({}, r, { port: v || 8765 }) }); repaint(); });
      const pin = h('input.input', { value: r.pin, placeholder: 'Optional' }); pin.addEventListener('change', async () => { await save({ remote: Object.assign({}, r, { pin: pin.value.trim() }) }); repaint(); });
      p.appendChild(card('pin', 'Remote port & PIN', 'Only change the port if another app uses it.',
        h('div.grid2', null, field('Port', port), field('PIN', pin))));
    },

    sync(p, repaint) { return SharedUI.panel(p, repaint, { card, chk, field }); },
    uo(p, repaint) { return Universal.panel(p, repaint, { card, chk, field }); },

    keys(p, repaint) {
      const km = Live.keymap();
      const tbl = h('div.keys');
      for (const action in Live.KEY_LABELS) {
        const keysFor = km[action] || [];
        tbl.appendChild(h('div.key-row', null, h('span', null, Live.KEY_LABELS[action]),
          h('span.key-list', null, ...keysFor.map((k, i) => h('button.kbd', { title: 'Click to remove', onclick: () => setKeys(action, keysFor.filter((_, j) => j !== i)) }, k === ' ' ? 'Space' : k))),
          h('button.btn.small', { title: 'Add a key', onclick: e => {
            const b = e.target; b.textContent = 'Press a key…';
            const handler = ev => { ev.preventDefault(); ev.stopPropagation(); if (['Control', 'Shift', 'Alt'].includes(ev.key)) return; document.removeEventListener('keydown', handler, true); if (ev.key !== 'Escape') setKeys(action, [...keysFor, Live.keyName(ev)]); else repaint(); };
            document.addEventListener('keydown', handler, true);
          } }, '＋')));
      }
      p.appendChild(card('keys', 'Keyboard shortcuts', 'Click a key to remove it, or ＋ to add one.',
        tbl, h('button.btn.small', { onclick: async () => { await save({ keymap: null }); repaint(); } }, 'Reset to defaults')));
      async function setKeys(action, list) { const m = Object.assign({}, S.settings.keymap || {}); m[action] = list; await save({ keymap: m }); repaint(); }
    },

    async bin(p, repaint) {
      let items = [];
      try { items = await bp.call('bin:list'); } catch (e) { toast(e.message, 'error'); }
      const KIND = { item: 'Item', playlist: 'Playlist', template: 'Template', workspace: 'Workspace', folder: 'Library folder', theme: 'Theme' };
      const c = card('bin', 'Recycle bin', 'Deleted items are kept for 30 days.');
      if (!items.length) { c.appendChild(h('div.empty', null, 'The Recycle bin is empty.')); p.appendChild(c); return; }
      const picked = new window.Set(); let lastIdx = -1;
      const when = t => new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
      const all = h('input', { type: 'checkbox', 'aria-label': 'Select all', onchange: () => { picked.clear(); if (all.checked) items.forEach(it => picked.add(it.id)); rows.forEach(r => { r.box.checked = all.checked; r.el.classList.toggle('on', all.checked); }); paintBar(); } });
      const count = h('span.bin-count');
      const restoreSel = h('button.btn', { onclick: async () => { const ids = [...picked]; for (const id of ids) await restore(id); toast(ids.length === 1 ? 'Restored' : ids.length + ' items restored'); repaint(); } }, 'Restore');
      const deleteSel = h('button.btn.danger', { onclick: async () => { const ids = [...picked]; if (!(await UI.confirmBox('Delete ' + (ids.length === 1 ? 'this item' : ids.length + ' items') + ' forever?', 'They will be gone for good. This can’t be undone.', 'Delete forever', true))) return; for (const id of ids) await bp.call('bin:delete', id); repaint(); } }, 'Delete forever');
      const empty = h('button.btn.danger', { onclick: async () => { if (!(await UI.confirmBox('Empty the Recycle bin?', 'All ' + items.length + ' item' + (items.length === 1 ? '' : 's') + ' will be gone for good. This can’t be undone.', 'Empty Recycle bin', true))) return; await bp.call('bin:empty'); toast('Recycle bin emptied'); repaint(); } }, 'Empty Recycle bin');
      const paintBar = () => {
        const n = picked.size;
        count.textContent = n ? n + ' selected' : items.length + ' item' + (items.length === 1 ? '' : 's');
        restoreSel.hidden = deleteSel.hidden = !n; empty.hidden = !!n;
        all.checked = n === items.length; all.indeterminate = n > 0 && n < items.length;
      };
      c.appendChild(h('div.bin-bar', null, h('label.bin-all', null, all, count), h('span.grow'), restoreSel, deleteSel, empty));
      const list = h('div.bin-list'); c.appendChild(list);
      const rows = items.map(it => {
        const box = h('input', { type: 'checkbox', 'aria-label': 'Select ' + it.label });
        const el = h('label.bin-row', null, box,
          h('span.bin-kind', null, KIND[it.kind] || it.kind),
          h('span.bin-name', { title: it.label }, it.label, it.extra ? h('span.muted', null, ' · ' + it.extra) : null),
          h('span.bin-date', null, when(it.deletedAt)),
          h('button.btn', { onclick: async e => { e.preventDefault(); await restore(it.id); toast('Restored'); repaint(); } }, 'Restore'));
        box.addEventListener('change', () => { if (box.checked) picked.add(it.id); else picked.delete(it.id); el.classList.toggle('on', box.checked); lastIdx = items.indexOf(it); paintBar(); });
        // Shift-click ticks (or unticks) everything between the last one and this one
        el.addEventListener('click', e => {
          if (!e.shiftKey || lastIdx < 0 || e.target.closest('button')) return;
          e.preventDefault();
          const me = items.indexOf(it), on = !picked.has(it.id), [a, b] = [Math.min(me, lastIdx), Math.max(me, lastIdx)];
          for (let k = a; k <= b; k++) { const r = rows[k]; if (!r) continue; r.box.checked = on; r.el.classList.toggle('on', on); if (on) picked.add(items[k].id); else picked.delete(items[k].id); }
          lastIdx = me; paintBar();
        });
        list.appendChild(el);
        return { box, el };
      });
      paintBar();
      p.appendChild(c);
    },

    async backups(p, repaint) {
      // ---- Automatic backups (kept outside the data folder) ----
      let info = { dir: '', list: [] };
      try { info = await bp.call('ub:list'); } catch (e) {}
      const bc = card('backups', 'Backups', 'Made automatically on open, every 30 minutes and on close. The last 20 are kept.');
      bc.appendChild(h('div.row-flex.wrap', null,
        h('button.btn.primary', { onclick: async () => { toast('Backing up…'); try { await bp.call('ub:make', 'manual'); toast('Backup made'); repaint(); } catch (e) { toast(e.message, 'error'); } } }, 'Back up now'),
        h('button.btn', { onclick: () => bp.call('ub:open') }, 'Open backups folder'),
        h('button.btn', { title: 'A cloud or network folder keeps backups safe if this PC fails', onclick: async () => { const d = await bp.call('ub:chooseDir'); if (d) { toast('Backups now go to ' + d); repaint(); } } }, 'Change backup folder…')));
      bc.appendChild(h('p.hint', null, 'Kept in ', h('code.path', null, info.dir || '…')));
      const fmt = t => new Date(t).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
      if (!info.list.length) bc.appendChild(h('div.empty', null, 'No backups yet — the first one is made a few seconds after ClearStage opens.'));
      info.list.forEach((b, i) => bc.appendChild(h('div.bk-row' + (i === 0 ? '.latest' : ''), null,
        h('div.bk-main', null, h('strong', null, fmt(b.created)), i === 0 ? h('span.bk-tag', null, 'Latest') : null, b.label !== 'auto' ? h('span.bk-tag.alt', null, b.label === 'manual' ? 'Made by you' : b.label) : null),
        h('span.bk-meta', null, (b.playlists || 0) + ' playlists · ' + (b.items || 0) + ' items · ' + (b.workspaces || 0) + ' workspaces'),
        h('button.btn.small', { onclick: async () => {
          if (!(await UI.confirmBox('Restore the backup from ' + fmt(b.created) + '?', 'ClearStage restarts with everything exactly as it was then. What you have now is set aside (not deleted), so you can switch back if needed.', 'Restore and restart'))) return;
          bp.call('ub:restore', b.name);
        } }, 'Restore'),
        h('button.icon-btn.small', { title: 'Delete this backup', onclick: async () => { if (!(await UI.confirmBox('Delete this backup?', fmt(b.created) + ' — this cannot be undone.', 'Delete', true))) return; await bp.call('ub:delete', b.name); repaint(); } }, UI.icon('trash', 13)))));
      p.appendChild(bc);

      // ---- Library backup off this PC ----
      let lb = { list: [] };
      try { lb = (await bp.call('libbackup:list')) || lb; } catch (e) {}
      if (!Array.isArray(lb.list)) lb.list = [];
      const lc = card('librarybackup', 'Library backup', 'A daily copy of this PC’s Library, kept with its other ClearStage data for 30 days. Restoring only adds what’s missing.');
      lc.appendChild(h('div.row-flex.wrap', null,
        h('button.btn.primary', { disabled: !lb.dir, onclick: async () => { toast('Backing up the Library…'); const r = await bp.call('libbackup:now'); if (r && r.error) toast(r.error, 'error'); else toast('Library backed up'); repaint(); } }, 'Back up Library now'),
        h('button.btn', { disabled: !lb.dir, onclick: () => bp.call('libbackup:open') }, 'Open folder'),
        h('button.btn', { onclick: async () => { const d = await bp.call('libbackup:chooseDir'); if (d) { toast('Library backups now go to ' + d); repaint(); } } }, 'Change folder…')));
      lc.appendChild(lb.dir
        ? h('p.hint', null, 'Kept in ', h('code.path', null, lb.dir), lb.lastAt ? ' · last copy ' + fmt(lb.lastAt) : '', lb.error ? h('span.warn-text', null, ' · Problem: ' + lb.error) : null)
        : h('p.hint.warn-text', null, 'No backup folder yet. Choose one with “Change folder…”.'));
      if (lb.list.length) {
        const pcs = lb.list.map(b => b.pc).filter((v, i, a) => a.indexOf(v) === i);
        lb.list.slice(0, 12).forEach(b => lc.appendChild(h('div.bk-row', null,
          h('div.bk-main', null, h('strong', null, new Date(b.day + 'T12:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })), pcs.length > 1 || !b.mine ? h('span.bk-tag.alt', null, b.mine ? 'This PC' : b.pc) : null),
          h('span.bk-meta', null, b.items == null ? '' : b.items + ' library items'),
          h('button.btn.small', { onclick: async () => {
            if (!(await UI.confirmBox('Restore the Library from ' + b.day + (b.mine ? '' : ' (' + b.pc + ')') + '?', 'Library items and folders that are missing here are brought back, with their pictures and videos. Nothing you have now is removed or changed.', 'Bring back missing items'))) return;
            try { const r = await bp.call('libbackup:restore', b.file); if (r.__error) throw new Error(r.__error); SharedUI.apply(r.patch); const c = r.counts; toast(c.items || c.folders ? 'Brought back ' + c.items + ' item(s) and ' + c.folders + ' folder(s)' : 'Nothing was missing — your Library already has everything in that backup'); }
            catch (e) { toast(e.message, 'error'); }
          } }, 'Restore'))));
      }
      p.appendChild(lc);

      // ---- The Library as folders in File Explorer ----
      const on = S.settings.libraryFolder !== false;
      const fc = card('libraryfolder', 'Library folder in File Explorer', 'Changes made in File Explorer show up here, and the other way round.');
      fc.appendChild(chk('Show the Library as folders', on, v => save({ libraryFolder: v ? true : false })));
      if (on) fc.appendChild(h('div.row-flex.wrap', null, h('code.path', null, S.dataDir + (S.dataDir.includes('/') ? '/' : '\\') + 'Library'), h('button.btn.small', { onclick: () => ContextMenus.openLibraryFolder() }, 'Open folder')));
      p.appendChild(fc);

      // ---- Share setup ----
      const PARTS = [['themes', 'Themes'], ['workspaces', 'Workspaces & logos'], ['plugins', 'Plugins'], ['folders', 'Library folder names'], ['templates', 'Playlist templates'], ['preferences', 'Shortcuts & preferences']];
      const picks = {}; PARTS.forEach(([k]) => picks[k] = true);
      const sc = card('share', 'Share your setup', 'Save themes, workspaces and preferences to a file for another PC. Playlists and library items aren’t included.');
      sc.appendChild(h('div.row-flex.wrap', null, ...PARTS.map(([k, l]) => { const c = h('input', { type: 'checkbox', checked: true }); c.addEventListener('change', () => { picks[k] = c.checked; }); return h('label.check.inline', null, c, h('span', null, l)); })));
      sc.appendChild(h('div.row-flex.wrap', null,
        h('button.btn.primary', { onclick: async () => { const parts = Object.keys(picks).filter(k => picks[k]); if (!parts.length) return toast('Tick at least one thing to share', 'warn'); const r = await bp.call('setup:export', parts); if (r) toast('Saved ' + r.file.split(/[\\/]/).pop() + ' (' + Math.max(1, Math.round(r.bytes / 1024)) + ' KB)'); } }, UI.icon('download', 14), ' Export setup…'),
        h('button.btn', { onclick: () => Set.importSetup(repaint) }, 'Import a setup…')));
      p.appendChild(sc);
      p.appendChild(card('data', 'Where everything is stored', 'Updates never touch this folder. Move it to keep your data somewhere else, such as another drive.',
        h('div.row-flex.wrap', null, h('code.path', null, S.dataDir), h('button.btn.small', { onclick: () => bp.call('open:dataFolder') }, 'Open folder'),
          h('button.btn.small', { title: 'Copy everything to another folder and use it from there', onclick: async () => { if (await SharedUI.moveData()) repaint(); } }, 'Move…')),
        null));
      p.appendChild(card('stockbg', 'Stock backgrounds', 'The backgrounds that come with ClearStage, in Library › BACKGROUNDS › STOCK. This puts back any that were deleted and downloads their videos and pictures again if they’re missing. Your own backgrounds aren’t touched.',
        h('div.row-flex', null, h('button.btn', { onclick: async e => {
          const b = e.currentTarget; b.disabled = true; b.textContent = 'Refreshing…';
          const r = await bp.call('bg:refresh');
          b.disabled = false; b.textContent = 'Refresh stock backgrounds';
          if (!r || r.error) return toast((r && r.error) || 'Couldn’t refresh them', 'error');
          toast(r.added || r.repaired ? [r.added ? r.added + ' put back' : '', r.repaired ? r.repaired + ' repaired' : ''].filter(Boolean).join(', ') : 'All ' + r.total + ' stock backgrounds are already here');
        } }, 'Refresh stock backgrounds'))));
      const resetCard = card('reset', 'Reset to factory settings', 'Start fresh. Everything is set aside in a “Before reset” folder and can be restored.');
      resetCard.appendChild(h('div.row-flex.wrap', null,
        h('button.btn.danger', { onclick: async () => {
          if (!(await UI.confirmBox('Reset everything to factory settings?', 'ClearStage will restart looking like a fresh install. Sync between PCs is switched off too, so nothing comes back from the shared folder. You can undo this from Settings → Backups & data.', 'Reset and restart', true))) return;
          bp.call('data:factoryReset');
        } }, 'Reset to factory settings…'),
        h('button.btn.small', { onclick: () => bp.call('open:userData') }, 'Open folder')));
      p.appendChild(resetCard);
      bp.call('data:resetList').then(list => {
        if (!list || !list.length) return;
        resetCard.appendChild(h('p.set-desc', null, 'Bring back what you had before a reset (what you have now is set aside, not deleted):'));
        for (const name of list) resetCard.appendChild(h('div.bin-row', { style: { gridTemplateColumns: 'minmax(0,1fr) auto' } },
          h('span.bin-name', null, name),
          h('button.btn.small', { onclick: async () => { if (!(await UI.confirmBox('Bring back “' + name + '”?', 'ClearStage will restart with that content and those settings.', 'Restore and restart'))) return; bp.call('data:restoreReset', name); } }, 'Restore')));
      }).catch(() => {});
    },

    plugins(p, repaint) { Plugins.settingsSection(p, repaint); },

    async about(p, repaint) {
      p.appendChild(SharedUI.updatesCard(card, chk, repaint));
      p.appendChild(card('about', 'ClearStage ' + (S.version || ''), 'Free, simple presentation software.',
        h('ul.plain', null,
          h('li', null, 'Press ? (or F12) any time to see every keyboard shortcut.'),
          h('li', null, 'Ctrl+F then “>” lists every command: try “> timer 5:00”, “> wheel Red, Blue, Green”, “> text Please be seated”, “> web example.com”, “> test bars”.'),
          h('li', null, 'Type a Bible reference with a translation, e.g. “Ps 23 ESV”.'),
          h('li', null, 'Double-click a playlist item to rename it. Drag items to reorder them.'),
          h('li', null, 'Everything saves automatically. Deleted things go to the Recycle bin for 30 days.')),
        h('div.row-flex', null, h('button.btn.small', { onclick: () => App.shortcuts() }, 'Show keyboard shortcuts'), h('button.btn.small', { onclick: () => bp.call('open:dataFolder') }, 'Open data folder'))));
    },
  };

  // ---- Import someone's shared setup ----
  Set.importSetup = async (repaint) => {
    let d; try { d = await bp.call('setup:open'); } catch (e) { return toast(e.message, 'error'); }
    if (!d) return;
    const L = d.library || {};
    const avail = [
      ['themes', 'Themes', (L.themes || []).length + ' theme(s)'],
      ['workspaces', 'Workspaces & logos', (L.campuses || []).map(c => c.name).join(', ')],
      ['plugins', 'Plugins', L.plugins ? (L.plugins.installed || []).length + ' installed' : ''],
      ['folders', 'Library folders', (L.folders || []).map(f => f.name).join(', ')],
      ['templates', 'Playlist templates', (L.templates || []).length + ' template(s)'],
      ['preferences', 'Shortcuts & preferences', ''],
    ].filter(([k]) => (d.parts || []).includes(k));
    const picks = {}; avail.forEach(([k]) => picks[k] = true);
    let replaceWs = false;
    UI.modal('Import setup', body => {
      body.appendChild(h('p.muted', null, 'From a setup shared on ' + new Date(d.created).toLocaleDateString() + '. Choose what to bring in. Your playlists and library items are not touched.'));
      for (const [k, l, sub] of avail) { const c = h('input', { type: 'checkbox', checked: true }); c.addEventListener('change', () => { picks[k] = c.checked; }); body.appendChild(h('label.check', null, c, h('span', null, l, sub ? h('span.field-hint', null, sub) : null))); }
      if (avail.some(a => a[0] === 'workspaces')) { const c = h('input', { type: 'checkbox' }); c.addEventListener('change', () => { replaceWs = c.checked; }); body.appendChild(h('label.check', null, c, h('span', null, 'Replace my workspaces (otherwise they are added alongside)'))); }
      body.appendChild(h('div.row-flex', null, h('span.grow'), h('button.btn.primary', { onclick: async () => {
        await bp.call('setup:writeMedia', d.media || {});
        const lib = S.library;
        if (picks.themes && L.themes) { for (const t of L.themes) { const i = lib.themes.findIndex(x => x.id === t.id); if (i >= 0) lib.themes[i] = t; else lib.themes.push(t); } ['defaultThemeId', 'songThemeId', 'scriptureThemeId'].forEach(k => { if (L[k] && lib.themes.some(t => t.id === L[k])) lib[k] = L[k]; }); }
        if (picks.workspaces && L.campuses) { if (replaceWs) lib.campuses = L.campuses.slice(); else for (const c of L.campuses) { if (!lib.campuses.some(x => x.id === c.id)) lib.campuses.push(c); } if (L.ccliLicence && !lib.ccliLicence) lib.ccliLicence = L.ccliLicence; if (L.logo && !lib.logo) lib.logo = L.logo; }
        if (picks.plugins && L.plugins) { lib.plugins = lib.plugins || { installed: [], disabled: [] }; for (const id of L.plugins.installed || []) if (!lib.plugins.installed.includes(id)) lib.plugins.installed.push(id); lib.plugins.disabled = (L.plugins.disabled || []).slice(); }
        if (picks.folders && L.folders) for (const f of L.folders) if (!lib.folders.some(x => x.name.toLowerCase() === f.name.toLowerCase())) lib.folders.push({ id: BPModel.uid('f'), name: f.name });
        if (picks.templates && L.templates) { lib.templates = lib.templates || []; for (const t of L.templates) if (!lib.templates.some(x => x.id === t.id)) lib.templates.push(t); }
        S.saveLibrary();
        if (picks.preferences && d.settings) await S.saveSettings(Object.assign({}, d.settings, { bible: Object.assign({}, S.settings.bible, d.settings.bible || {}) }));
        if (d.settings && d.settings.uiScale && picks.preferences) bp.call('ui:zoom', d.settings.uiScale);
        UI.closeTopModal();
        S.emit('library'); S.emit('campus'); Live.push(); Plugins.paintButton();
        toast('Setup imported');
        if (repaint) repaint();
      } }, 'Import')));
    });
  };

  // ---- Restore from the Recycle bin ----
  async function restore(id) {
    const it = await bp.call('bin:take', id);
    if (!it || !it.data) { toast('That item could not be restored', 'error'); return; }
    const d = it.data;
    const docsBack = list => { for (const doc of list || []) S.saveDoc(doc); };
    switch (it.kind) {
      case 'item': {
        if (d.scope === 'library' || !d.scope) {
          let f = S.library.folders.find(x => x.id === d.folderId);
          if (!f) { f = S.library.folders.find(x => x.name === 'RESTORED') || { id: BPModel.uid('f'), name: 'RESTORED' }; if (!S.library.folders.includes(f)) S.library.folders.push(f); d.folderId = f.id; S.saveLibrary(); }
          d.scope = 'library';
        } else if (!Object.values(S.playlists).some(pl => pl.entries.some(e => e.docId === d.id))) {
          // It belonged to a playlist; put it back at the end of the open playlist.
          const pl = S.playlist();
          if (pl) { pl.entries.push(S.newEntry('doc', { docId: d.id })); S.savePlaylist(pl); } else { d.scope = 'library'; }
        }
        S.saveDoc(d); break;
      }
      case 'playlist': {
        if (S.deletedPl) S.deletedPl.delete(d.id);
        const docs = d.__docs; delete d.__docs;
        if (!S.library.campuses.some(c => c.id === d.campus)) d.campus = S.campus || (S.library.campuses[0] || {}).id;
        docsBack(docs); d.restoredAt = Date.now(); S.playlists[d.id] = d; bp.call('save:playlist', d, { restore: true }).catch(() => {}); S.emit('playlist'); break;
      }
      case 'template': { const docs = d.__docs; delete d.__docs; docsBack(docs); S.library.templates = S.library.templates || []; S.library.templates.push(d); S.saveLibrary(); break; }
      case 'workspace': { if (!S.library.campuses.some(c => c.id === d.id)) S.library.campuses.push(d); S.saveLibrary(); break; }
      case 'folder': { const docs = d.__docs, subs = d.__subfolders || []; delete d.__docs; delete d.__subfolders; if (d.parentId && !S.library.folders.some(f => f.id === d.parentId)) delete d.parentId; for (const f of [d, ...subs]) if (!S.library.folders.some(x => x.id === f.id)) S.library.folders.push(f); docsBack(docs); S.saveLibrary(); break; }
      case 'theme': { if (!S.library.themes.some(t => t.id === d.id)) S.library.themes.push(d); S.saveLibrary(); break; }
      default: toast('Unknown item type', 'error'); return;
    }
    S.emit('library'); S.emit('playlist'); S.emit('grid');
    toast('Restored “' + it.label + '”');
  }
  Set.restore = restore;

  document.addEventListener('DOMContentLoaded', () => { $('#settingsBtn').addEventListener('click', () => Set.open()); $('#homeSettings').addEventListener('click', () => Set.open('workspaces')); });
})();
