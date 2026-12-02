// First-run setup: a short guided tour of the settings that make ClearStage yours.
// Shown the first time it opens on a PC. "Set up later" (or ✕) closes it; a banner on the home
// screen and Settings → General bring it back. Nothing is pointed at anyone's folders until you choose.
(function () {
  const { h, $, toast } = UI;
  const Setup = window.Setup = {};
  const save = patch => S.saveSettings(patch).catch(e => toast(e.message, 'error'));
  const STEPS = [
    { id: 'welcome', title: 'Welcome' },
    { id: 'pc', title: 'This PC' },
    { id: 'screens', title: 'Screens' },
    { id: 'sharing', title: 'Sharing' },
    { id: 'backups', title: 'Backups' },
    { id: 'remote', title: 'Phone remote' },
    { id: 'done', title: 'Done' }
  ];
  let back = null, step = 0, info = {};
  const shortPath = p => { if (!p) return ''; const parts = String(p).split(/[\\/]/).filter(Boolean); return parts.length > 3 ? '…\\' + parts.slice(-3).join('\\') : p; };

  Setup.needed = () => !!S.settings.setupNeeded;
  Setup.close = (later) => {
    if (!back) return;
    back.classList.remove('show'); const b = back; back = null; setTimeout(() => b.remove(), 200);
    document.removeEventListener('keydown', onKey, true);
    if (later) { toast('No problem — finish setting up any time from the home screen or Settings → General'); }
    if (window.Home && document.getElementById('app') && document.getElementById('app').hidden) Home.show();   // refresh the home screen if it's the one open
  };
  const onKey = e => {
    if (!back) return;
    if (e.key === 'Escape' && !document.querySelector('.modal-back')) { e.preventDefault(); e.stopPropagation(); Setup.close(true); }
  };
  Setup.open = async (at) => {
    if (back) return;
    try { info = await bp.call('setup:info'); } catch (e) { info = {}; }
    step = Math.max(0, STEPS.findIndex(s => s.id === at));
    back = h('div.setup-back', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Set up ClearStage' });
    document.body.appendChild(back);
    document.addEventListener('keydown', onKey, true);
    paint();
    requestAnimationFrame(() => back && back.classList.add('show'));
  };

  function paint() {
    if (!back) return;
    const s = STEPS[step];
    const rail = h('ol.setup-rail', null, ...STEPS.map((x, i) => h('li' + (i === step ? '.cur' : i < step ? '.done' : ''), { onclick: () => { step = i; paint(); } }, h('span.dot', null, i < step ? '✓' : String(i + 1)), h('span', null, x.title))));
    const body = h('div.setup-body');
    PAGES[s.id](body);
    const last = step === STEPS.length - 1;
    const foot = h('div.setup-foot', null,
      last ? h('span') : h('button.btn.ghost', { onclick: () => Setup.close(true) }, 'Set up later'),
      h('span.grow'),
      step > 0 ? h('button.btn', { onclick: () => { step--; paint(); } }, 'Back') : null,
      last ? h('button.btn.primary', { onclick: finish }, S.library.campuses.length ? 'Finish' : 'Finish — make my first workspace')
        : h('button.btn.primary', { onclick: () => { step++; paint(); } }, step === 0 ? 'Get started' : 'Next'));
    const card = h('div.setup-card', null,
      h('button.setup-x', { title: 'Close (Esc) — you can finish setting up later', 'aria-label': 'Close', onclick: () => Setup.close(true) }, UI.icon('x', 16)),
      rail, h('div.setup-main', null, body, foot));
    back.innerHTML = ''; back.appendChild(card);
    const first = body.querySelector('input:not([type=range]):not([type=checkbox]), select'); if (first && step > 0) setTimeout(() => first.focus(), 50);
  }
  async function finish() {
    await save({ setupNeeded: false, setupDone: Date.now() });
    Setup.close(false);
    toast('All set up');
    if (!S.library.campuses.length && window.Home) Home.show();   // no workspace yet: the home screen makes the first one
  }

  // ---------- small building blocks ----------
  const head = (title, sub) => [h('h2.setup-h', null, title), sub ? h('p.setup-sub', null, sub) : null];
  const row = (label, hint, ...ctrl) => h('div.setup-row', null, h('div.setup-label', null, h('strong', null, label), hint ? h('small', null, hint) : null), h('div.setup-ctrl', null, ...ctrl));
  const choice = (opts, cur, onPick) => {
    const wrap = h('div.setup-seg');
    const draw = v => { wrap.innerHTML = ''; opts.forEach(([l, val]) => wrap.appendChild(h('button.btn.small' + (val === v ? '.on' : ''), { onclick: async () => { await onPick(val); draw(val); } }, l))); };
    draw(cur); return wrap;
  };
  const toggle = (on, onChange) => { const i = h('input', { type: 'checkbox', checked: !!on }); i.addEventListener('change', () => onChange(i.checked)); return h('label.switch', null, i, h('span.slider')); };
  const status = (ok, text) => h('div.setup-status' + (ok ? '.ok' : ''), null, h('span.sdot'), text);

  const PAGES = {
    welcome(b) {
      b.append(h('div.setup-hero', null, h('img', { src: '../assets/icon.png', alt: '' }),
        h('div', null, h('h2.setup-h', null, 'Let’s set up ' + (S.instance ? S.instance.name : 'ClearStage')), h('p.setup-sub', null, 'A minute or two to make it yours on this PC. Everything here can be changed later in Settings.'))));
      b.append(h('ul.setup-list', null,
        h('li', null, h('strong', null, 'This PC'), ' — its name, and how big everything looks'),
        h('li', null, h('strong', null, 'Screens'), ' — where the audience sees the slides'),
        h('li', null, h('strong', null, 'Sharing'), ' — keep workspaces the same on other PCs (optional)'),
        h('li', null, h('strong', null, 'Backups'), ' — a copy of your Library kept somewhere safe'),
        h('li', null, h('strong', null, 'Phone remote'), ' — change slides from a phone or iPad')));
      b.append(h('p.setup-note', null, 'This is a fresh install: nothing is shared or backed up to another folder until you choose it.'));
    },

    pc(b) {
      b.append(...head('This PC', 'How ClearStage looks and what other PCs call this one.'));
      const name = h('input.input', { value: info.pcName || '', placeholder: info.hostname || 'e.g. Studio PC', maxlength: 40 });
      name.addEventListener('change', async () => { await bp.call('shared:setName', name.value); info.pcName = name.value.trim(); });
      b.append(row('PC name', 'Shown to other PCs when you share a workspace. Leave empty to use “' + (info.hostname || 'this PC') + '”.', name));
      const cur = Math.round((S.settings.uiScale || 1) * 100);
      const label = h('span.scale-val', null, cur + '%');
      const range = h('input.scale-range', { type: 'range', min: 60, max: 160, step: 5, value: cur });
      const apply = async v => { v = Math.max(60, Math.min(160, +v)); range.value = v; label.textContent = v + '%'; await bp.call('ui:zoom', v / 100); save({ uiScale: v / 100 }); };
      range.addEventListener('input', () => { label.textContent = range.value + '%'; });
      range.addEventListener('change', () => apply(range.value));
      b.append(row('Interface size', 'Makes everything bigger or smaller — try it now.', h('div.scale-row', null, h('button.btn.small', { onclick: () => apply(+range.value - 10) }, 'A−'), range, h('button.btn.small', { onclick: () => apply(+range.value + 10) }, 'A+'), label)));
      b.append(row('Slide thumbnails', 'How big slides look in the slide area.', choice([['Small', 160], ['Medium', 220], ['Large', 300]], [160, 220, 300].reduce((a, v) => Math.abs(v - (S.settings.gridSize || 220)) < Math.abs(a - (S.settings.gridSize || 220)) ? v : a, 220), v => save({ gridSize: v }))));
      b.append(row('Close button', 'Ask “are you sure?” before closing, so a show isn’t ended by accident.', toggle(S.settings.confirmClose !== false, v => save({ confirmClose: v }))));
    },

    screens(b) {
      b.append(...head('Screens', 'Where the audience sees the slides.'));
      const disp = info.displays || S.displays || [];
      const sel = h('select.input', null, h('option', { value: '' }, 'Automatic (second screen if there is one)'), ...disp.map(d => h('option', { value: String(d.id), selected: String(S.settings.outputDisplayId) === String(d.id) }, d.label)));
      sel.addEventListener('change', () => save({ outputDisplayId: sel.value ? +sel.value : null }));
      b.append(row('Show slides on', disp.length > 1 ? disp.length + ' screens found.' : 'Only one screen is connected right now — plug in the projector or TV any time.', sel));
      b.append(row('Ask each time', 'When you open a workspace, ask which screen to use.', toggle(S.settings.askOutputScreen !== false, v => save({ askOutputScreen: v }))));
      b.append(row('Output in a window', 'Instead of full screen — handy for Teams, Zoom or testing on one screen.', toggle(S.settings.outputWindowed, v => save({ outputWindowed: v }))));
      const tr = S.settings.transition || { type: 'cut' };
      const opts = (Grid.TRANSITIONS || []).filter(t => t[1]).slice(0, 4);
      if (opts.length) b.append(row('Slide changes', 'The default way one slide changes to the next.', choice(opts.map(([l, v]) => [l, v]), opts.map(o => o[1]).find(v => Grid.trSame(tr, v)) || opts[0][1], v => save({ transition: Object.assign({}, v) }))));
    },

    sharing(b) {
      b.append(...head('Sharing between PCs', 'Optional. Share a workspace and every PC that adds it sees the same playlists, songs and Library — updated by itself. Your other workspaces stay on this PC only.'));
      b.append(SharedUI.box({ onChange: r => { info.sharedRoot = r; } }));
      b.append(h('p.setup-note', null, 'Not sure? Skip this — you can set it up any time in Settings → Shared workspaces, or when you make a new workspace.'));
    },

    backups(b) {
      b.append(...head('Backups', 'So nothing is lost.'));
      b.append(status(true, 'On this PC: everything is backed up automatically (when it opens, every 30 minutes and when it closes; the last 20 are kept).'));
      const box = h('div.setup-gap');
      const draw = () => {
        box.innerHTML = '';
        box.append(h('h3.setup-h3', null, 'Library backup'));
        box.append(h('p.setup-sub', null, 'A daily copy of your Library (folders, songs, pictures and videos), kept on this PC with its other ClearStage data. You can choose another folder if you like.'));
        box.append(info.backupDir ? status(true, 'Kept in: ' + shortPath(info.backupDir)) : status(false, 'Not set up'));
        const btns = h('div.setup-btns');
        btns.append(h('button.btn', { onclick: async () => { const d = await bp.call('libbackup:chooseDir'); if (d) { info.backupDir = d; draw(); } } }, UI.icon('folder', 13), info.backupDir ? ' Choose a different folder…' : ' Choose a folder…'));
        if (info.suggestedBackup && info.suggestedBackup !== info.backupDir) btns.append(h('button.btn', { title: info.suggestedBackup, onclick: async () => { info.backupDir = await bp.call('libbackup:setDir', info.suggestedBackup); draw(); } }, 'Use the folder I installed from'));
        if (info.backupDir) btns.append(h('button.btn.ghost', { onclick: async () => { info.backupDir = await bp.call('libbackup:setDir', null); draw(); } }, 'Use the default'));
        box.append(btns);
      };
      draw(); b.append(box);
      b.append(row('Library as folders', 'Also show the Library as normal folders in File Explorer (changes go both ways).', toggle(S.settings.libraryFolder !== false, v => save({ libraryFolder: v }))));
    },

    async remote(b) {
      b.append(...head('Phone / iPad remote', 'Change slides, play videos and more from a phone or iPad on the same network.'));
      const r = Object.assign({ enabled: true, port: 8765, pin: '' }, S.settings.remote);
      const urlBox = h('div');
      const showUrl = async () => {
        urlBox.innerHTML = '';
        if (!r.enabled) return;
        let ri = {}; try { ri = await bp.call('remote:info'); } catch (e) {}
        const u = ri.urls && ri.urls[0];
        if (u) urlBox.append(h('div.setup-status.ok', null, h('span.sdot'), 'On the phone, open ', h('code', null, u + (r.pin ? '?pin=' + r.pin : ''))));
      };
      b.append(row('Turn on the remote', '', toggle(r.enabled, async v => { r.enabled = v; await save({ remote: Object.assign({}, r) }); showUrl(); })));
      const pin = h('input.input', { value: r.pin || '', placeholder: 'No PIN', maxlength: 8, inputmode: 'numeric', style: { width: '120px' } });
      pin.addEventListener('change', async () => { r.pin = pin.value.replace(/\D/g, '').slice(0, 8); pin.value = r.pin; await save({ remote: Object.assign({}, r) }); showUrl(); });
      b.append(row('PIN', 'Stops students joining from their own phones. Numbers only.', pin));
      b.append(urlBox); showUrl();
    },

    done(b) {
      b.append(h('div.setup-hero', null, h('div.setup-big-tick', null, '✓'), h('div', null, h('h2.setup-h', null, 'You’re ready'), h('p.setup-sub', null, S.library.campuses.length ? 'Pick a workspace to start.' : 'Next, make your first workspace — for example “Chapel” or “Junior School”.'))));
      const li = (ok, t) => h('li' + (ok ? '.ok' : ''), null, h('span.sdot'), t);
      b.append(h('ul.setup-summary', null,
        li(true, 'This PC: ' + (info.pcName || info.hostname || 'named') + ', interface ' + Math.round((S.settings.uiScale || 1) * 100) + '%'),
        li(true, 'Slides show on: ' + (S.settings.outputDisplayId ? ((info.displays || []).find(d => d.id === S.settings.outputDisplayId) || { label: 'chosen screen' }).label : 'automatic')),
        li(!!info.sharedRoot, info.sharedRoot ? 'Sharing: ready (share a workspace from Settings → Workspaces)' : 'Sharing: off — set it up any time in Settings → Shared workspaces'),
        li(!!info.backupDir, info.backupDir ? 'Library backup: ' + shortPath(info.backupDir) : 'Library backup: only on this PC — add a folder in Settings → Backups & data'),
        li(S.settings.remote && S.settings.remote.enabled, 'Phone remote: ' + (S.settings.remote && S.settings.remote.enabled ? 'on' + (S.settings.remote.pin ? ', with a PIN' : '') : 'off'))));
    }
  };

  // Home screen reminder while setup isn't finished
  Setup.banner = () => {
    if (!Setup.needed() || S.settings.setupBannerHidden) return null;
    const bar = h('div.setup-banner', null, h('span', null, UI.icon('sliders', 14)), h('span.grow', null, h('strong', null, 'Finish setting up'), ' — choose screens, sharing, backups and more for this PC.'),
      h('button.btn.small.primary', { onclick: () => Setup.open() }, 'Set up now'),
      h('button.setup-banner-x', { title: 'Hide (you can still run setup from Settings → General)', 'aria-label': 'Hide', onclick: async () => { await save({ setupBannerHidden: true }); bar.remove(); } }, '✕'));
    return bar;
  };
})();
