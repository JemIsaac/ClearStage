// Home screen: choose a workspace. Each workspace has its own playlists, logo and output screen;
// the Library is shared. Workspaces can be added, renamed, recoloured, given a logo or deleted.
(function () {
  const { h, $, $$, menu, ask, confirmBox, toast } = UI;
  const when = t => { if (!t) return ''; const d = new Date(t), now = new Date(), days = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
    return days === 0 ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : days === 1 ? 'yesterday' : days < 7 ? d.toLocaleDateString('en-AU', { weekday: 'long' }) : d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }); };
  const COLORS = ['#4c7dff', '#1d8a4f', '#e0457b', '#f5a623', '#9b5de5', '#20b2aa', '#c4322b', '#6c7a89'];
  const Home = window.Home = {
    show() {
      $('#app').hidden = true; $('#home').hidden = false;
      if (S.settings.inWorkspace) S.saveSettings({ inWorkspace: false });   // closing from here opens on Home next time
      // Nothing on the audience screens while choosing a workspace.
      if (Home.wasEntered && Home.showing()) Live.act('clearAll'); // leaving takes everything off, so it doesn't reappear on return
      if (S.outputOpen || Home.wasEntered) { bp.call('output:close').catch(() => {}); S.outputOpen = false; if (window.App && App.paintOutputBtn) App.paintOutputBtn(); }
      const wrap = $('#campusButtons'); wrap.innerHTML = '';
      const oldBanner = $('#home .setup-banner'); if (oldBanner) oldBanner.remove();
      const banner = window.Setup && Setup.banner(); if (banner) wrap.parentNode.insertBefore(banner, wrap);
      // Local workspaces and shared ones are shown separately (only once something is shared).
      const isSh = c => window.SharedUI && SharedUI.isShared(c.id);
      const local = S.library.campuses.filter(c => !isSh(c)), sharedWs = S.library.campuses.filter(isSh);
      const grouped = sharedWs.length > 0;
      const order = grouped ? [['On this PC', local], ['Shared', sharedWs]] : [[null, S.library.campuses]];
      for (const [label, list] of order) {
        if (label && list.length) wrap.appendChild(h('div.campus-group', null, h('span', null, label), h('small', null, label === 'Shared' ? 'Kept the same on every PC that has them' : 'Only on this PC')));
        for (const c of list) {
          const btn = h('div.campus-btn', { role: 'button', tabindex: '0', onkeydown: e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click(); } }, 'data-ws': c.id, style: { '--c': c.color || '#4c7dff' }, title: 'Open ' + c.name, onclick: () => Home.enter(c.id) },
            h('div.campus-screen', null, c.logo ? h('img', { src: S.mediaUrl(c.logo), alt: '' }) : h('span.campus-initial', null, (c.name || '?')[0].toUpperCase())),
            h('div.campus-info', null,
              h('div.campus-name', null, h('span.campus-dot'), c.name),
              h('div.campus-state', { 'data-state': c.id }, Home.stateOf(c))),
            h('span.campus-more', { title: 'Options', 'aria-label': 'Options', onclick: e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); wsMenu(c, r.left, r.bottom); } }, UI.icon('settings', 15)));
          btn.addEventListener('contextmenu', e => { e.preventDefault(); wsMenu(c, e.clientX, e.clientY); });
          wrap.appendChild(btn);
        }
      }
      // Shared workspaces on other PCs that this PC hasn't added yet
      const paintAvail = av => {
        const add = (av || []).filter(a => !a.joined && !S.library.campuses.some(c => c.id === a.id) && !SharedUI.isHidden(a.id));
        for (const inv of (S.settings.invites || [])) if (!S.library.campuses.some(c => c.id === inv.w) && !add.some(a => a.id === inv.w)) add.push({ id: inv.w, name: inv.n, color: inv.c, invite: inv });
        wrap.querySelectorAll('.campus-group.add-shared').forEach(x => x.remove());
        if (!add.length || $('#home').hidden) return;
        const row = h('div.campus-group.add-shared', null, h('span', null, 'Shared with you'), h('small', null, 'Add one to use it here too'),
          h('div.campus-add-list', null, ...add.map(a => h('div.add-chip', { style: { '--c': a.color || '#4c7dff' } },
            h('button.btn', { title: a.invite ? 'Shared by ' + (a.invite.f || 'another PC') : 'From ' + (a.sharedBy || 'another PC'), onclick: async () => { if (await (a.invite ? SharedUI.acceptInvite(a.invite) : SharedUI.join(a))) Home.show(); } }, h('span.share-dot'), a.name),
            h('button.add-x', { title: 'Decline', 'aria-label': 'Decline ' + a.name, onclick: () => SharedUI.decline(a) }, UI.icon('x', 12))))));
        wrap.appendChild(row);
      };
      const none = !S.library.campuses.length;
      wrap.classList.toggle('empty', none);
      $('#homeSub').textContent = none ? 'A workspace is a place you present from, like a hall, chapel or room. Each has its own playlists, logo and screen.' : 'Choose where you’re presenting';
      wrap.appendChild(h('div.campus-btn.add' + (none ? '.first' : ''), { role: 'button', tabindex: '0', onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); Home.add(); } }, onclick: () => Home.add() },
        h('div.campus-screen', null, UI.icon('plus', 28)),
        h('div.campus-info', null, h('div.campus-name', null, none ? 'Create your first workspace' : 'New workspace'), h('div.campus-sub', null, 'Or drop a logo picture here'))));
      // New workspaces start local, so the + card sits with the local ones.
      if (grouped) { const addCard = wrap.querySelector('.campus-btn.add'), shHead = [...wrap.querySelectorAll('.campus-group')].find(g => g.textContent.startsWith('Shared') && !g.classList.contains('add-shared')); if (addCard && shHead) wrap.insertBefore(addCard, shHead); }
      if (window.SharedUI) { if (SharedUI.available) paintAvail(SharedUI.available); SharedUI.refresh().then(paintAvail); }
      Home.paintContinue();
      Home.paintStatus();
      Home.paintTip();
      if (window.App && App.paintTransfer) App.paintTransfer();
      Home.tick(true);
    },
    // Clock text for the settings chosen in Settings → Appearance → Clock and date
    // Format with a Windows pattern such as "h:mm tt" or "dddd, d MMMM yyyy"
    winFormat(d, pat) {
      const z = n => String(n).padStart(2, '0'), h12 = d.getHours() % 12 || 12, loc = (Home.sys || {}).locale || undefined;
      const map = { dddd: () => d.toLocaleDateString(loc, { weekday: 'long' }), ddd: () => d.toLocaleDateString(loc, { weekday: 'short' }), dd: () => z(d.getDate()), d: () => d.getDate(),
        MMMM: () => d.toLocaleDateString(loc, { month: 'long' }), MMM: () => d.toLocaleDateString(loc, { month: 'short' }), MM: () => z(d.getMonth() + 1), M: () => d.getMonth() + 1,
        yyyy: () => d.getFullYear(), yy: () => z(d.getFullYear() % 100), HH: () => z(d.getHours()), H: () => d.getHours(), hh: () => z(h12), h: () => h12,
        mm: () => z(d.getMinutes()), m: () => d.getMinutes(), ss: () => z(d.getSeconds()), s: () => d.getSeconds(), tt: () => (d.getHours() < 12 ? 'AM' : 'PM'), t: () => (d.getHours() < 12 ? 'A' : 'P') };
      return String(pat).replace(/'([^']*)'|dddd|ddd|dd|d|MMMM|MMM|MM|M|yyyy|yy|HH|H|hh|h|mm|m|ss|s|tt|t/g, (tok, lit) => lit !== undefined ? lit : String(map[tok]()));
    },
    clockText(d, ck) {
      ck = Object.assign({ show: true, h24: 'auto', seconds: false, date: 'auto' }, ck || S.settings.clock);
      const sys = Home.sys || {};
      if (!Home.sys && !Home.sysAsked) { Home.sysAsked = true; bp.call('clock:system').then(x => { Home.sys = x || {}; if (!$('#home').hidden) Home.tick(); Home.topTick(true); }).catch(() => {}); }
      let time;
      if (ck.h24 === 'auto' && (sys.sShortTime || sys.sTimeFormat)) time = Home.winFormat(d, ck.seconds ? (sys.sTimeFormat || sys.sShortTime) : (sys.sShortTime || String(sys.sTimeFormat).replace(/[:.]s{1,2}/, '')));
      else time = d.toLocaleTimeString(ck.h24 === 'auto' ? (sys.locale || undefined) : 'en-AU', Object.assign({ hour: ck.h24 === true ? '2-digit' : 'numeric', minute: '2-digit' }, ck.h24 === 'auto' ? {} : { hour12: !ck.h24 }, ck.seconds ? { second: '2-digit' } : {}));
      time = time.replace(/\s?(am|pm)$/i, m => ' ' + m.trim().toUpperCase());
      const date = ck.date === 'none' ? '' : ck.date === 'auto' ? (sys.sLongDate ? Home.winFormat(d, sys.sLongDate) : d.toLocaleDateString(sys.locale || undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })) : ck.date === 'short' ? d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/,/g, '')
        : ck.date === 'numeric' ? d.toLocaleDateString('en-AU', { day: '2-digit', month: '2-digit', year: 'numeric' }) : d.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/,/g, '');
      return { time, date, show: ck.show !== false, seconds: !!ck.seconds };
    },
    tick(restart) {
      const t = Home.clockText(new Date());
      const box = document.querySelector('#home .home-clock'); if (box) box.hidden = !t.show;
      $('#homeClock').textContent = t.time; $('#homeDate').textContent = t.date; $('#homeDate').hidden = !t.date;
      // Tick every second when seconds are shown, otherwise every 5 seconds
      const every = t.seconds ? 1000 : 5000;
      if (restart || Home.clockEvery !== every) { Home.clockEvery = every; clearInterval(Home.clock); Home.clock = setInterval(() => { if ($('#home').hidden) clearInterval(Home.clock); else Home.tick(); }, every); }
    },
    // Small clock in the workspace top bar: the same time format as the home screen; hover shows the date
    topTick(restart) {
      const el = $('#topClock'); if (!el) return;
      const ck = Object.assign({ top: true }, S.settings.clock);
      const on = ck.top !== false && !$('#app').hidden;
      el.hidden = ck.top === false;
      if (!on) { clearInterval(Home.topClock); Home.topClock = null; return; }
      const t = Home.clockText(new Date());
      if (el.textContent !== t.time) el.textContent = t.time;
      const tip = (t.date ? t.date + ' · ' : '') + 'Click to change the clock';
      if (el.title !== tip) el.title = tip;
      if (!el.__wired) { el.__wired = true; el.addEventListener('click', () => Settings.open('display', 'clock')); }
      const every = t.seconds ? 1000 : 5000;
      if (restart || !Home.topClock || Home.topEvery !== every) { Home.topEvery = every; clearInterval(Home.topClock); Home.topClock = setInterval(() => Home.topTick(), every); }
    },
    // One short line under each workspace: where it lives and whether it's up to date.
    stateOf(c) {
      const sh = window.SharedUI && SharedUI.isShared(c.id);
      if (!sh) return h('span.cs-line', null, UI.icon('monitor', 12), c.subtitle || 'On this PC');
      const st = SharedUI.status || {}, t = st.transfer;
      if (t && t.id === c.id) return h('span.cs-line.busy', null, UI.icon(t.dir === 'up' ? 'upload' : 'download', 12), (t.dir === 'up' ? 'Sending ' : 'Downloading ') + Math.round(t.totalBytes ? t.bytes / t.totalBytes * 100 : t.done / t.total * 100) + '%');
      if (st.state === 'error') return h('span.cs-line.warn', { title: st.message || '' }, UI.icon('sync', 12), 'Shared · can’t sync right now');
      const view = SharedUI.roleOf(c.id) === 'view', others = SharedUI.othersText ? SharedUI.othersText(c.id) : '';
      return h('span.cs-line.ok', { title: others }, UI.icon('sync', 12), 'Shared' + (view ? ' · view only' : '') + ' · up to date');
    },
    // Status chips beside the clock: screens, phone remote, sync, updates. Each opens what it's about.
    paintStatus() {
      const box = $('#homeStatus'); if (!box) return; box.innerHTML = '';
      const chip = (icon, title, sub, tone, onclick) => box.appendChild(h('button.hchip' + (tone ? '.' + tone : ''), { onclick }, h('span.hchip-ico', null, UI.icon(icon, 16)), h('span.hchip-txt', null, h('span.hchip-title', null, title), h('span.hchip-sub', null, sub))));
      const ds = S.displays || [];
      chip('monitor', ds.length === 1 ? '1 screen' : ds.length + ' screens', ds.length > 1 ? 'Ready' : 'Connect a projector', ds.length > 1 ? 'ok' : 'warn', () => Settings.open('screens'));
      const r = S.remote || {}, url = (r.urls && r.urls[0]) || r.url, off = S.settings.remote && S.settings.remote.enabled === false;
      chip('phone', 'Phone remote', off ? 'Off' : url ? String(url).replace(/^https?:\/\//, '') : 'Not running', off || !url ? '' : 'ok', () => Settings.open('remote'));
      const st = (window.SharedUI && SharedUI.status) || {}, root = (S.settings.shared || {}).root;
      chip('sync', 'Sharing', !root ? 'Not set up' : st.transfer ? (st.transfer.dir === 'up' ? 'Sending…' : 'Downloading…') : st.state === 'error' ? 'Needs attention' : App.syncVisible ? 'Syncing…' : (st.team ? st.team + ' · ' : '') + 'Up to date', !root ? '' : st.state === 'error' ? 'warn' : App.syncVisible || st.transfer ? 'accent' : 'ok', () => Settings.open('sync'));
      const up = window.SharedUI && SharedUI.update, ready = up && up.available && up.ready;
      chip('download', 'Version ' + (S.version || ''), ready ? 'Update ready: install now' : up && up.downloading ? 'Downloading ' + up.version + '…' : 'Up to date', ready ? 'accent' : '', () => ready ? SharedUI.updateNow() : Settings.open('about'));
    },
    paintSide() { Home.paintStatus(); Home.paintStates(); },   // older callers
    paintStates() { for (const el of document.querySelectorAll('#home [data-state]')) { const c = S.library.campuses.find(x => x.id === el.dataset.state); if (c) { el.innerHTML = ''; el.append(Home.stateOf(c)); } } },
    // A tip at the bottom, and a "what's new" note once after an update.
    paintTip() {
      const box = $('#homeTip'); if (!box) return; box.innerHTML = '';
      const seen = (S.settings.ui || {}).seenVersion;
      if (S.version && seen && seen !== S.version) {
        box.append(h('span.tip-badge', null, 'Updated'), h('span', null, 'ClearStage is now version ' + S.version + '. '),
          h('a', { href: '#', onclick: e => { e.preventDefault(); bp.call('open:url', 'https://github.com/JemIsaac/ClearStage/releases/tag/v' + S.version); } }, 'See what’s new'),
          h('button.icon-btn.small', { title: 'Dismiss', onclick: () => { S.saveSettings({ ui: Object.assign({}, S.settings.ui, { seenVersion: S.version }) }); Home.paintTip(); } }, UI.icon('x', 12)));
        return;
      }
      if (S.version && !seen) S.saveSettings({ ui: Object.assign({}, S.settings.ui, { seenVersion: S.version }) });
      const TIPS = [
        'Right-click a workspace to share it, move where it’s kept, or change its logo.',
        'Press F1 in a workspace to see every keyboard shortcut.',
        'Drop a PowerPoint, PDF, photo or video straight onto a playlist to add it.',
        'Your phone can be a remote: open Phone remote and scan the code.',
        'Deleted something by mistake? Settings → Recycle bin keeps it for 30 days.',
        'Drop a picture on New workspace to use it as the logo.',
        'Shift-click slides to pick several, then copy, move or delete them together.'
      ];
      const day = Math.floor(Date.now() / 864e5);
      box.append(h('span.tip-badge', null, 'Tip'), h('span', null, TIPS[day % TIPS.length]));
    },
    // "Continue" card: the playlist used most recently, with a preview of its first slide and its run sheet.
    paintContinue() {
      const box = $('#homeContinue'); box.innerHTML = '';
      const wsById = Object.fromEntries(S.library.campuses.map(c => [c.id, c]));
      const p = Object.values(S.playlists).filter(x => wsById[S.wsOf(x)]).sort((a, b) => (b.modified || 0) - (a.modified || 0))[0];
      if (!p) return;
      const c = wsById[S.wsOf(p)], entries = p.entries || [];
      const items = entries.filter(e => e.type !== 'header'), first = items.map(e => S.docs[e.docId]).find(Boolean);
      const screen = h('div.hc-screen');
      if (first && window.BPRender) {
        const slide = first.type === 'media' ? null : S.slidesOf(first)[0];
        requestAnimationFrame(() => { try { BPRender.render(screen, { slide, doc: first.type === 'media' ? first : null }, { mediaUrl: S.mediaUrl, thumbUrl: S.thumbUrl }); } catch (e) {} });
      }
      // Run sheet: sections with what's in them
      const run = h('ol.hc-run');
      let shown = 0;
      for (const e of entries) {
        if (shown >= 6) break;
        if (e.type === 'header') { run.appendChild(h('li.hc-sec', null, e.name || 'Section')); shown++; continue; }
        const d = S.docs[e.docId]; if (!d) continue;
        run.appendChild(h('li', null, h('span.hc-ico', null, Playlist.iconFor ? Playlist.iconFor(d) : null), d.name)); shown++;
      }
      if (entries.length > shown) run.appendChild(h('li.hc-more', null, 'and ' + (entries.length - shown) + ' more'));
      box.appendChild(h('div.home-continue', { style: { '--c': c.color || '#4c7dff' } },
        h('div.hc-preview', { role: 'button', tabindex: '0', title: 'Open ' + p.name, onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); Home.openPlaylist(c.id, p.id); } }, onclick: () => Home.openPlaylist(c.id, p.id) }, screen),
        h('div.hc-info', null,
          h('div.hc-label', null, 'Continue'),
          h('div.hc-title', null, p.name),
          h('div.hc-sub', null, h('span.campus-dot'), c.name + ' · ' + items.length + ' item' + (items.length === 1 ? '' : 's') + ' · edited ' + when(p.modified)),
          h('div.hc-actions', null,
            h('button.btn.primary.big', { onclick: () => Home.openPlaylist(c.id, p.id) }, UI.icon('play', 15), 'Open'),
            first ? h('button.btn.live.big', { title: 'Open it and put the first item on the audience screen', onclick: () => Home.goLive(c.id, p.id) }, h('span.live-dot'), 'Go live') : null,
            h('button.btn.ghost', { title: 'A new playlist in ' + c.name, onclick: async () => { await Home.enter(c.id); if (S.campus === c.id) Playlist.create(S.defaultPlaylistName(), []); } }, UI.icon('plus', 14), 'New playlist'))),
        entries.length ? h('div.hc-runbox', null, h('div.hc-label', null, 'Running order'), run) : null));
    },
    // Open the playlist and put its first item on the audience screen.
    async goLive(wsId, plId) {
      await Home.openPlaylist(wsId, plId);
      if (S.campus !== wsId) return;
      const pl = S.playlist(), e = pl && pl.entries.find(x => x.type === 'doc' && S.docs[x.docId]);
      if (!e) return;
      if (!S.outputOpen) { try { await bp.call('output:open'); S.outputOpen = true; if (App.paintOutputBtn) App.paintOutputBtn(); } catch (x) {} }
      Playlist.select && Playlist.select(e.id);
      Live.goLive(e.id, e.docId, 0);
    },
    async openPlaylist(wsId, plId) {
      await Home.enter(wsId);
      if (S.campus === wsId && S.playlists[plId]) Playlist.open(plId);
    },
    // A picture becomes a new workspace's logo (its file name is the suggested name).
    async fromPicture(file) {
      const base = String(file).split(/[\\/]/).pop().replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
      const name = await ask('New workspace', base.slice(0, 40), { placeholder: 'Workspace name', ok: 'Create' }); if (!name || !name.trim()) return;
      const logo = await bp.call('media:copyIn', file);
      const used = S.library.campuses.map(c => c.color);
      S.library.campuses.push({ id: BPModel.uid('ws'), name: name.trim(), subtitle: '', color: COLORS.find(c => !used.includes(c)) || COLORS[0], logo });
      S.saveLibrary(); Home.show(); toast('Made “' + name.trim() + '”');
    },
    // New workspace: make one here, or add a shared one from another PC (that section can be folded away).
    add(after) {
      const used = S.library.campuses.map(c => c.color);
      let color = COLORS.find(c => !used.includes(c)) || COLORS[0], logo = null, busy = false;
      const done = () => { m.close(); if (typeof after === 'function') after(); else Home.show(); };
      const name = h('input.input.nw-name', { placeholder: 'e.g. Main Hall, Studio, Room 2', maxlength: 40 });
      const sub = h('input.input', { placeholder: 'Optional', maxlength: 60 });
      const preview = h('div.campus-logo.nw-logo');
      const paintPreview = () => { preview.style.setProperty('--c', color); preview.innerHTML = ''; preview.appendChild(logo ? h('img', { src: S.mediaUrl(logo), alt: '' }) : h('span', null, ((name.value.trim() || '?')[0] || '?').toUpperCase())); };
      const swatches = h('div.nw-swatches', null, ...COLORS.map(c => { const b = h('button.nw-sw' + (c === color ? '.on' : ''), { style: { '--c': c }, title: c, 'aria-label': 'Colour ' + c, onclick: () => { color = c; swatches.querySelectorAll('.nw-sw').forEach(x => x.classList.toggle('on', x === b)); paintPreview(); } }); return b; }));
      const logoBtn = h('button.btn.small', { onclick: async () => { const [f] = await bp.call('dialog:open', { properties: ['openFile'], filters: [{ name: 'Pictures', extensions: BPModel.MEDIA_EXT.image }] }); if (!f) return; logo = await bp.call('media:copyIn', f); logoBtn.textContent = 'Change logo…'; clearLogo.hidden = false; paintPreview(); } }, 'Add a logo…');
      const clearLogo = h('button.btn.small.ghost', { hidden: true, onclick: () => { logo = null; logoBtn.textContent = 'Add a logo…'; clearLogo.hidden = true; paintPreview(); } }, 'Remove');
      name.addEventListener('input', paintPreview);
      const shareTo = h('input.input', { type: 'email', placeholder: 'Optional: their email' });
      let shareRole = 'edit'; const shareSeg = SharedUI.roleSeg(shareRole, v => { shareRole = v; });
      const team = ((window.SharedUI && SharedUI.status) || {}).team;
      const teamBox = h('input', { type: 'checkbox', checked: true });
      const create = async () => {
        const n = name.value.trim(); if (!n) { name.focus(); name.classList.add('shake'); setTimeout(() => name.classList.remove('shake'), 400); return; }
        if (busy) return; busy = true;
        const to = shareTo.value.trim();
        if (to && !to.split(/[,;\s]+/).filter(Boolean).every(e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))) { busy = false; shareTo.focus(); shareTo.classList.add('shake'); setTimeout(() => shareTo.classList.remove('shake'), 400); return; }
        const ws = { id: BPModel.uid('ws'), name: n, subtitle: sub.value.trim(), color, logo };
        S.library.campuses.push(ws);
        S.saveLibrary(); toast('Made “' + n + '”'); done();
        if (team && teamBox.checked && !to) { await S.flush(); if (await SharedUI.share(ws, { noPin: true })) Home.show(); }
        if (to) { await S.flush(); await SharedUI.shareWith(ws, { to: to.split(/[,;\s]+/).filter(Boolean).join('; '), role: shareRole }); Home.show(); }
      };
      name.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); create(); } });
      sub.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); create(); } });

      // ---- Shared workspaces from other PCs ----
      const open = !(S.settings.ui && S.settings.ui.hideJoinShared);
      const list = h('div.nw-join-list', null, h('div.nw-join-empty', null, h('span.spin'), 'Looking for shared workspaces…'));
      const count = h('span.nw-count');
      const join = h('details.nw-join', { open }, h('summary', null, h('span.nw-caret', null, '▸'), h('strong', null, 'Add a shared workspace'), count, h('span.grow'), h('small', null, 'From another PC')), list);
      join.addEventListener('toggle', () => S.saveSettings({ ui: Object.assign({}, S.settings.ui, { hideJoinShared: !join.open }) }));
      const fill = av => {
        list.innerHTML = '';
        const root = (S.settings.shared || {}).root;
        if (!root) {
          list.append(h('div.nw-join-empty', null, 'Sharing isn’t set up on this PC yet.'), SharedUI.box({ compact: true, onChange: async r => { if (r) { list.innerHTML = ''; list.append(h('div.nw-join-empty', null, h('span.spin'), 'Looking…')); fill(await SharedUI.refresh()); } } }));
          count.textContent = ''; return;
        }
        const add = (av || []).filter(a => !a.joined && !S.library.campuses.some(c => c.id === a.id) && !SharedUI.isHidden(a.id));
        for (const inv of (S.settings.invites || [])) if (!S.library.campuses.some(c => c.id === inv.w) && !add.some(a => a.id === inv.w)) add.push({ id: inv.w, name: inv.n, color: inv.c, invite: inv });
        count.textContent = add.length ? String(add.length) : '';
        if (!add.length) { list.append(h('div.nw-join-empty', null, 'No shared workspaces to add right now. Share one from another PC (Settings → Workspaces → Share…) and it appears here.')); return; }
        for (const a of add) {
          const pcs = (a.pcs || []).map(p => p.name);
          list.append(h('div.nw-join-row', { style: { '--c': a.color || '#4c7dff' } },
            h('div.campus-logo.small', null, h('span', null, (a.name || '?')[0].toUpperCase())),
            h('div.grow', null, h('div.nw-join-name', null, a.name, a.hasPin ? h('span.nw-lock', { title: 'Needs a PIN' }, UI.icon('lock', 13)) : null), h('div.nw-join-meta', null, 'Shared by ' + (a.sharedBy || 'another PC') + (pcs.length ? ' · also on ' + pcs.slice(0, 2).join(', ') + (pcs.length > 2 ? ' +' + (pcs.length - 2) : '') : ''))),
            h('button.btn.small.ghost', { onclick: async e => { await SharedUI.decline(a); e.target.closest('.nw-join-row').remove(); } }, 'Decline'),
            h('button.btn.small', { onclick: async e => { const b = e.currentTarget; b.disabled = true; if (await (a.invite ? SharedUI.acceptInvite(a.invite) : SharedUI.join(a))) done(); else b.disabled = false; } }, UI.icon('plus', 12), ' Add')));
        }
      };
      if (window.SharedUI) { if (SharedUI.available) fill(SharedUI.available); SharedUI.refresh().then(av => { if (document.body.contains(list)) fill(av); }); } else fill([]);

      const m = UI.modal('New workspace', body => {
        body.classList.add('nw-body');
        body.append(
          h('p.muted.nw-intro', null, 'A place you present from, like a room or venue. Each has its own playlists, logo and output screen.'),
          h('div.nw-make', null,
            preview,
            h('div.nw-fields', null,
              h('label.nw-field', null, h('span', null, 'Name'), name),
              h('label.nw-field', null, h('span', null, 'Subtitle'), sub),
              h('div.nw-field', null, h('span', null, 'Colour'), swatches),
              h('div.nw-field', null, h('span', null, 'Logo'), h('div.row-flex', null, logoBtn, clearLogo)),
              team ? h('label.nw-field.nw-team', null, h('span', null, 'Team'), h('span.nw-team-row', null, teamBox, 'Share with ' + team)) : null,
              h('label.nw-field', null, h('span', null, team ? 'Also invite' : 'Share with'), shareTo),
              h('div.nw-field.nw-share-role', null, h('span', null, ''), shareSeg)
            )),
          join);
      }, { width: 640, buttons: [{ label: 'Cancel', onClick: c => c() }, { label: 'Create workspace', primary: true, onClick: create }] });
      paintPreview();
      setTimeout(() => name.focus(), 30);
      return m;
    },
    // Is anything up on the audience screens right now (other than the logo or black)?
    showing() {
      if (!S.outputOpen) return false;
      const l = S.layers || {};
      return !!(l.slide || l.media || l.audio || l.test);
    },
    // Safety net for leaving a workspace while something is showing: the workspace button needs a
    // second click within 3 seconds; other routes (search command) ask first.
    async leave(fromButton) {
      if (!Home.showing()) return Home.show();
      if (fromButton) {
        const b = $('#campusBtn');
        if (b.classList.contains('armed')) { clearTimeout(Home._arm); b.classList.remove('armed'); App.paintCampus(); return Home.show(); }
        b.classList.add('armed'); b.textContent = 'Click again to leave';
        toast('Something is on the screens. Click the button again to leave this workspace and take it off.', 'warn');
        Home._arm = setTimeout(() => { b.classList.remove('armed'); App.paintCampus(); }, 3000);
        return;
      }
      if (await UI.confirmBox('Leave this workspace?', 'Something is showing on the screens. Leaving takes it off.', 'Leave and clear screens', true)) Home.show();
    },
    duplicate(id) {
      const src = S.library.campuses.find(c => c.id === id); if (!src) return toast('That workspace no longer exists', 'warn');
      const copy = Object.assign(JSON.parse(JSON.stringify(src)), { id: BPModel.uid('ws'), name: src.name + ' copy' });
      S.library.campuses.push(copy);
      let n = 0;
      for (const pl of Object.values(S.playlists).filter(p => S.wsOf(p) === id)) {
        const np = JSON.parse(JSON.stringify(pl)); np.id = BPModel.uid('pl'); np.campus = copy.id;
        for (const e of np.entries) {
          e.id = BPModel.uid('pe');
          const d = e.docId && S.docs[e.docId];
          if (d && d.scope !== 'library') { const cd = S.cloneDoc(d); S.saveDoc(cd); e.docId = cd.id; }
        }
        S.savePlaylist(np); n++;
      }
      S.saveLibrary(); Home.show(); toast('Made “' + copy.name + '”' + (n ? ' with ' + n + ' playlist(s)' : ''));
    },
    async paste() {
      if (Home.copied) return Home.duplicate(Home.copied);
      let info = {}; try { info = await bp.call('clipboard:info'); } catch (e) {}
      if (info.hasImage) {
        const name = await ask('New workspace from the copied picture', '', { placeholder: 'Workspace name', ok: 'Create' }); if (!name || !name.trim()) return;
        const logo = await bp.call('clipboard:imageToMedia');
        S.library.campuses.push({ id: BPModel.uid('ws'), name: name.trim(), subtitle: '', color: COLORS[S.library.campuses.length % COLORS.length], logo });
        S.saveLibrary(); Home.show(); return;
      }
      const text = (info.text || '').trim();
      if (text && text.length < 60 && !text.includes('\n')) {
        S.library.campuses.push({ id: BPModel.uid('ws'), name: text, subtitle: '', color: COLORS[S.library.campuses.length % COLORS.length], logo: null });
        S.saveLibrary(); Home.show(); toast('Made workspace “' + text + '”'); return;
      }
      toast('Nothing to paste. Copy a workspace, a picture or a name first.', 'warn');
    },
    menu(x, y) {
      menu(x, y, [
        { label: 'New workspace…', onClick: () => Home.add() },
        { label: Home.copied ? 'Paste (duplicate copied workspace)' : 'Paste', hint: 'Ctrl V', onClick: () => Home.paste() },
        { label: 'New from picture…', onClick: async () => { const [f] = await bp.call('dialog:open', { properties: ['openFile'], filters: [{ name: 'Images', extensions: BPModel.MEDIA_EXT.image }] }); if (f) Home.fromPicture(f); } },
        (() => { const av = (window.SharedUI && SharedUI.available || []).filter(a => !a.joined && !S.library.campuses.some(c => c.id === a.id));
          return { label: 'Add shared', icon: 'sync', disabled: !av.length, sub: av.length ? av.map(a => ({ label: a.name + ' (from ' + (a.sharedBy || 'another PC') + ')', onClick: async () => { if (await SharedUI.join(a)) Home.show(); } })) : null }; })(),
        { label: 'Shared…', onClick: () => Settings.open('sync') },
        { sep: true },
        { label: 'Settings', onClick: () => Settings.open() },
        { label: 'Manage…', onClick: () => Settings.open('workspaces') },
        { label: 'Recycle bin…', onClick: () => Settings.open('bin') },
        { label: 'Backups & data…', onClick: () => Settings.open('backups') },
        { label: 'Keyboard shortcuts', onClick: () => App.shortcuts() },
        { sep: true },
        { label: 'Open data folder', onClick: () => bp.call('open:dataFolder') }
      ]);
    },
    // Ask where the output should go (unless the user ticked "remember").
    chooseScreen(ws) {
      return new Promise(async resolve => {
        let displays = S.displays || [];
        try { displays = await bp.call('displays'); } catch (e) {}
        let opId = null; try { opId = await bp.call('display:operator'); } catch (e) {}
        const cs = (S.settings.campusSettings || {})[ws.id] || {};
        let remember = false, done = false;
        const pick = v => { done = true; m.close(); resolve({ choice: v, remember }); };
        const m = UI.modal('Where should the slides show?', body => {
          body.appendChild(h('p.muted', null, 'Choose the screen the audience sees for “' + ws.name + '”.'));
          const list = h('div.screen-pick');
          const wide = Math.max(...displays.map(d => d.bounds.x + d.bounds.width)) - Math.min(...displays.map(d => d.bounds.x)) || 1;
          for (const d of displays) {
            const same = d.id === opId;
            const last = cs.outputDisplayId === d.id || (!cs.outputDisplayId && S.settings.outputDisplayId === d.id);
            list.appendChild(h('button.screen-opt' + (last ? '.last' : ''), { onclick: () => pick(d.id) },
              h('div.screen-shape', { style: { aspectRatio: d.bounds.width + ' / ' + d.bounds.height } }, UI.icon('monitor', 22)),
              h('div.screen-text', null, h('strong', null, d.label.replace(/ — .*/, '')), h('span', null, d.bounds.width + ' × ' + d.bounds.height + (same ? ' · this screen (shows in a window)' : d.primary ? ' · main screen' : '')), last ? h('span.screen-last', null, 'Last used') : null)));
          }
          list.appendChild(h('button.screen-opt', { onclick: () => pick('window') }, h('div.screen-shape', null, UI.icon('window', 22)), h('div.screen-text', null, h('strong', null, 'In a window'), h('span', null, 'Good for testing or sharing into Teams / Zoom'))));
          list.appendChild(h('button.screen-opt', { onclick: () => pick('none') }, h('div.screen-shape', null, UI.icon('mute', 22)), h('div.screen-text', null, h('strong', null, 'Not now'), h('span', null, 'Keep the screens dark. Turn the output on later with the Output button.'))));
          body.appendChild(list);
          const cb = h('input', { type: 'checkbox' }); cb.addEventListener('change', () => { remember = cb.checked; });
          body.appendChild(h('label.check.screen-remember', null, cb, h('span', null, 'Remember this and don’t ask again', h('span.field-hint', null, 'You can change it any time in Settings → Screens & output.'))));
        }, { onClose: () => { if (!done) resolve(null); } });
      });
    },
    async enter(id, opts = {}) {
      const ws = S.library.campuses.find(c => c.id === id) || { id, name: 'Workspace' };
      const all = Object.assign({}, S.settings.campusSettings || {});
      let cs = all[id] || {};
      let choice = null;
      const drivingOther = window.Universal && !Universal.state.ended && (Universal.state.connected || Universal.state.problem);
      if (drivingOther) choice = 'none';
      else if (opts.resume) choice = opts.resume;   // reopening the app: put things back as they were   // showing on another PC's screens: don't ask about this PC's
      else if (opts.remote && !cs.rememberScreen) choice = S.outputOpen ? null : 'none'; // from the phone: never ask, keep the screens as they are
      else if (!opts.noAsk && S.settings.askOutputScreen !== false && !cs.rememberScreen) {
        const r = await Home.chooseScreen(ws);
        if (!r) return; // closed the question: stay on the home screen
        choice = r.choice;
        cs = Object.assign({}, cs, choice === 'none' ? {} : choice === 'window' ? { outputWindowed: true } : { outputDisplayId: choice, outputWindowed: false }, r.remember ? { rememberScreen: true, rememberChoice: choice } : {});
        all[id] = cs;
      } else if (cs.rememberScreen) choice = cs.rememberChoice;
      const tr = window.SharedUI && (SharedUI.status || {}).transfer;
      if (tr && tr.id === id && tr.dir === 'down') toast('“' + tr.name + '” is still downloading (' + tr.done + ' of ' + tr.total + ' files so far). Videos and pictures appear as they arrive.', 'warn');
      S.campus = id;
      const patch = { campus: id, campusSettings: all, inWorkspace: true };
      if (cs.outputDisplayId !== undefined && cs.outputDisplayId !== S.settings.outputDisplayId) patch.outputDisplayId = cs.outputDisplayId;
      if (choice === 'window' || (choice && choice !== 'none')) patch.outputWindowed = choice === 'window';
      await S.saveSettings(patch);
      if (choice === 'none') { S.outputOpen = false; }
      else { await bp.call('output:reopen'); S.outputOpen = true; }
      Home.wasEntered = true; if (window.App && App.paintOutputBtn) App.paintOutputBtn();
      const pls = S.campusPlaylists();
      const lastPl = (S.settings.lastPlaylist || {})[id];
      S.playlistId = lastPl && pls.some(p => p.id === lastPl) ? lastPl : (pls[0] ? pls[0].id : null);
      S.selEntryId = null;
      $('#home').hidden = true; $('#app').hidden = false; Home.topTick(true);
      S.emit('campus');
      Live.push();
    }
  };

  function wsMenu(c, x, y) {
    menu(x, y, [
      { label: 'Open', onClick: () => Home.enter(c.id) },
      { label: 'Rename…', onClick: async () => { const v = await ask('Rename workspace', c.name); if (v && v.trim()) { c.name = v.trim(); S.saveLibrary(); Home.show(); } } },
      { label: 'Description…', onClick: async () => { const v = await ask('Description (optional)', c.subtitle || ''); if (v !== null) { c.subtitle = v.trim(); S.saveLibrary(); Home.show(); } } },
      { label: 'Colour', sub: UI.colourItems(c.color, col => { c.color = col; S.saveLibrary(); Home.show(); }, { letter: (c.name || '?')[0].toUpperCase(), logo: c.logo ? S.mediaUrl(c.logo) : null }) },
      { label: c.logo ? 'Change logo…' : 'Set logo…', onClick: async () => { const [f] = await bp.call('dialog:open', { properties: ['openFile'], filters: [{ name: 'Images', extensions: BPModel.MEDIA_EXT.image }] }); if (!f) return; c.logo = await bp.call('media:copyIn', f); S.saveLibrary(); Home.show(); } },
      c.logo ? { label: 'Remove logo', onClick: () => { c.logo = null; S.saveLibrary(); Home.show(); } } : null,
      { sep: true },
      { label: 'Copy', onClick: () => { Home.copied = c.id; toast('Copied “' + c.name + '” — right-click the home screen and Paste to duplicate it'); } },
      { label: 'Duplicate', onClick: () => Home.duplicate(c.id) },
      { sep: true },
      window.SharedUI && SharedUI.isShared(c.id) ? { label: 'Show its folder', icon: 'folder', onClick: async () => { const r = await bp.call('access:folder', c.id); if (r && r.error) toast(r.error, 'warn'); } } : null,
      window.SharedUI && SharedUI.isShared(c.id)
        ? { label: SharedUI.roleOf(c.id) === 'owner' ? 'Stop sharing on this PC…' : 'Leave this shared workspace…', onClick: async () => { if (await SharedUI.leave(c, false)) Home.show(); } }
        : { label: 'Share…', onClick: async () => { if (await SharedUI.share(c)) Home.show(); } },
      { label: 'Move location…', icon: 'folder', onClick: () => SharedUI.moveLocation(c) },
      { label: 'Share with…', icon: 'mail', onClick: () => SharedUI.shareWith(c) },
      window.SharedUI && SharedUI.isShared(c.id) ? { label: 'Manage access…', icon: 'lock', onClick: () => SharedUI.manage(c) } : null,
      { label: 'Paste logo' + (Select.clipPicture() ? ' (copied photo)' : ''), onClick: async () => { const f = await Select.pastePicture(); if (!f) return toast('Copy a photo first (in a playlist, the Library or File Explorer), then paste it here', 'warn'); c.logo = f; S.saveLibrary(); Home.show(); toast('Logo updated'); } },
      { sep: true },
      { label: window.SharedUI && SharedUI.isShared(c.id) && SharedUI.roleOf(c.id) !== 'owner' ? 'Delete from this PC…' : 'Delete workspace…', danger: true, onClick: async () => { if (await SharedUI.deleteWorkspace(c)) Home.show(); } }
    ]);
  }
  document.addEventListener('DOMContentLoaded', () => {
    const home = $('#home');
    $('#homeKeys').addEventListener('click', () => App.shortcuts());
    $('#homeGuide').addEventListener('click', () => bp.call('open:url', 'https://github.com/JemIsaac/ClearStage/blob/main/How%20to%20use%20ClearStage.md'));
    home.addEventListener('contextmenu', e => { if (e.target.closest('.campus-btn:not(.add)')) return; e.preventDefault(); Home.menu(e.clientX, e.clientY); });
    // Drag a picture onto a workspace to make it the logo, or onto empty space to make a new workspace.
    const isImg = p => BPModel.MEDIA_EXT.image.includes(String(p).split('.').pop().toLowerCase());
    home.addEventListener('dragover', e => {
      if (!Importer.isFileDrag(e.dataTransfer.types)) return;
      e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
      $$('#home .campus-btn.drop').forEach(b => b.classList.remove('drop'));
      const b = e.target.closest('.campus-btn'); if (b) b.classList.add('drop'); else home.classList.add('drop-new');
      if (b) home.classList.remove('drop-new');
    });
    home.addEventListener('dragleave', e => { if (!home.contains(e.relatedTarget)) { home.classList.remove('drop-new'); $$('#home .campus-btn.drop').forEach(b => b.classList.remove('drop')); } });
    home.addEventListener('drop', async e => {
      e.preventDefault(); home.classList.remove('drop-new'); $$('#home .campus-btn.drop').forEach(b => b.classList.remove('drop'));
      const paths = (await Importer.dropPaths(e)).filter(isImg);
      if (!paths.length) return toast('Drop a picture to use as a workspace logo', 'warn');
      const btn = e.target.closest('.campus-btn:not(.add)'), id = btn && btn.dataset.ws, c = id && S.library.campuses.find(x => x.id === id);
      if (c) { c.logo = await bp.call('media:copyIn', paths[0]); S.saveLibrary(); Home.show(); toast('Logo updated for “' + c.name + '”'); }
      else Home.fromPicture(paths[0]);
    });
    document.addEventListener('keydown', e => {
      if (home.hidden || UI.modalOpen() || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
      if (e.ctrlKey && e.key.toLowerCase() === 'v') { e.preventDefault(); Home.paste(); }
      if (e.ctrlKey && e.key.toLowerCase() === 'n') { e.preventDefault(); Home.add(); }
    });
  });
})();
