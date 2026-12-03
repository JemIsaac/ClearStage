// Shared workspaces (the operator side). A workspace is either only on this PC, or shared through a
// folder every PC can see. Shared workspaces keep themselves up to date on every PC that has added them.
(function () {
  const { h, $, toast, confirmBox, ask } = UI;
  const SharedUI = window.SharedUI = { status: {}, available: [], update: null };

  SharedUI.roleOf = id => (((SharedUI.status || {}).spaces || {})[id] || {}).role || 'edit';
  SharedUI.isShared = id => !!((S.settings.shared || {}).workspaces || {})[id];
  SharedUI.refresh = async () => { try { SharedUI.available = await bp.call('shared:available'); } catch (e) { SharedUI.available = []; } return SharedUI.available; };
  const ago = t => { if (!t) return 'never'; const s = Math.round((Date.now() - t) / 1000); return s < 90 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : new Date(t).toLocaleDateString(); };
  SharedUI.ago = ago;
  SharedUI.othersText = id => { const sp = (SharedUI.status.spaces || {})[id]; const pcs = sp && sp.pcs || []; return pcs.length ? 'Also on ' + pcs.slice(0, 3).map(p => p.name + ' (' + ago(p.seen) + ')').join(', ') : 'Not on any other PC yet'; };

  // ---- Share a workspace from this PC ----
  SharedUI.share = async (c, opts = {}) => {
    const st = SharedUI.status;
    if (!opts.base && !(S.settings.shared || {}).root && !st.root) {
      const root = await SharedUI.setup();
      if (!root) return false;
      S.settings.shared = Object.assign({}, S.settings.shared, { root }); st.root = root;
    }
    st.root = st.root || (S.settings.shared || {}).root;
    const pin = h('input.input', { placeholder: 'Optional', maxlength: 12, inputmode: 'numeric' });
    const ok = opts.noPin || await new Promise(res => {
      const m = UI.modal('Share “' + c.name + '”', h('div', null,
        h('p', null, 'Its playlists, library items, media and logo will be kept the same on every PC that adds it. Other workspaces stay only on this PC.'),
        h('p.hint', null, 'Shared through: ' + st.root),
        h('label.field', null, h('span.field-label', null, 'PIN to add it on another PC'), pin, h('span.field-hint', null, 'Leave empty if anyone who can see the folder may add it.'))), {
        buttons: [{ label: 'Cancel', onClick: c2 => { res(false); c2(); } }, { label: 'Share', primary: true, onClick: c2 => { res(true); c2(); } }], onClose: () => res(false) });
    });
    if (!ok) return false;
    // Older playlists without a workspace belong to the first one; give them this workspace so they're shared too.
    for (const p of Object.values(S.playlists)) if (S.wsOf(p) === c.id && p.campus !== c.id) { p.campus = c.id; S.savePlaylist(p); }
    await S.flush();
    const r = await bp.call('shared:share', c, pin.value.trim(), opts.base || null);
    if (r && r.__error) { toast(r.__error, 'error'); return false; }
    S.settings.shared = Object.assign({}, S.settings.shared, { workspaces: Object.assign({}, (S.settings.shared || {}).workspaces, { [c.id]: { at: Date.now() } }) });
    toast('“' + c.name + '” is now shared');
    return true;
  };

  // ---- Add a shared workspace to this PC ----
  SharedUI.join = async (item, inviteId, dir) => {
    let pin = '';
    if (item.hasPin && !inviteId) { pin = await ask('PIN for “' + item.name + '”', '', { placeholder: 'PIN', ok: 'Add' }); if (pin === null) return false; }
    const same = S.library.campuses.find(c => c.id !== item.id && c.name.trim().toLowerCase() === item.name.trim().toLowerCase() && !SharedUI.isShared(c.id));
    let merge = false;
    if (same) merge = await confirmBox('Combine with your “' + same.name + '”?', 'This PC already has a workspace called “' + same.name + '”. Combine them, so its playlists and library move into the shared one? Choose Cancel to add the shared one alongside it.', 'Combine');
    const r = await bp.call('shared:join', item.id, pin, inviteId || null, dir || null);
    if (r && r.__error) { toast(r.__error, 'error'); return false; }
    S.settings.shared = Object.assign({}, S.settings.shared, { workspaces: Object.assign({}, (S.settings.shared || {}).workspaces, { [item.id]: Object.assign({ at: Date.now() }, dir ? { dir } : {}) }) });
    if (r.workspace && !S.library.campuses.some(c => c.id === item.id)) S.library.campuses.push(r.workspace);
    if (merge) SharedUI.merge(same.id, item.id);
    S.saveLibrary();
    toast('“' + item.name + '” added — it fills in as it syncs');
    return true;
  };
  // Move everything from a local workspace into a shared one (same name on both PCs).
  SharedUI.merge = (fromId, toId) => {
    const swap = w => Array.isArray(w) && w.includes(fromId) ? Array.from(new Set(w.map(x => x === fromId ? toId : x))) : w;
    for (const p of Object.values(S.playlists)) if (S.wsOf(p) === fromId) { p.campus = toId; S.savePlaylist(p); }
    for (const d of Object.values(S.docs)) if (Array.isArray(d.workspaces) && d.workspaces.includes(fromId)) { d.workspaces = swap(d.workspaces); S.saveDoc(d, { quiet: true }); }
    for (const f of S.library.folders) if (Array.isArray(f.workspaces) && f.workspaces.includes(fromId)) f.workspaces = swap(f.workspaces);
    const from = S.library.campuses.find(c => c.id === fromId), to = S.library.campuses.find(c => c.id === toId);
    if (from && to && !to.logo && from.logo) to.logo = from.logo;
    const cs = Object.assign({}, S.settings.campusSettings); if (cs[fromId] && !cs[toId]) { cs[toId] = cs[fromId]; S.saveSettings({ campusSettings: cs }); }
    S.library.campuses = S.library.campuses.filter(c => c.id !== fromId);
    if (S.campus === fromId) S.campus = toId;
  };
  SharedUI.leave = async (c, everywhere) => {
    const owner = SharedUI.roleOf(c.id) === 'owner';
    if (!everywhere && !owner) {
      if (!(await confirmBox('Leave “' + c.name + '”?', 'This PC stops getting changes and is taken off the list of who has access. Your copy stays here as a workspace on this PC only. To get it back, you need a new invite. To remove the folder from your OneDrive too, right-click it there and choose Remove shortcut.', 'Leave', true))) return false;
      await bp.call('shared:leave', c.id);
      const w = Object.assign({}, (S.settings.shared || {}).workspaces); delete w[c.id];
      S.settings.shared = Object.assign({}, S.settings.shared, { workspaces: w });
      toast('You left “' + c.name + '”'); return true;
    }
    const msg = everywhere
      ? 'The shared copy is removed, so no other PC can add “' + c.name + '” any more. Every PC that already has it keeps its own copy as a workspace only on that PC.'
      : '“' + c.name + '” stays on this PC with everything in it, but stops updating. Other PCs keep sharing it.';
    if (!(await confirmBox(everywhere ? 'Stop sharing “' + c.name + '” everywhere?' : 'Stop sharing on this PC?', msg, everywhere ? 'Stop sharing everywhere' : 'Stop sharing here', everywhere))) return false;
    const r = await bp.call(everywhere ? 'shared:unshare' : 'shared:leave', c.id, 'stop');
    if (r && r.__error) { toast(r.__error, 'error'); return false; }
    const w = Object.assign({}, (S.settings.shared || {}).workspaces); delete w[c.id];
    S.settings.shared = Object.assign({}, S.settings.shared, { workspaces: w });
    toast(everywhere ? 'No longer shared' : 'Stopped sharing on this PC');
    return true;
  };

  // ---- Changes arriving from other PCs: update what's open without saving again ----
  SharedUI.apply = patch => {
    // Never let an older copy arriving from sync replace something newer here (e.g. an item you've just
    // dropped into a playlist whose save hasn't reached the disk yet): that made new items vanish.
    const newer = (cur, inc) => cur && (cur.modified || 0) > (inc.modified || 0);
    for (const d of patch.docs || []) { if (newer(S.docs[d.id], d) || (S.pendingSave && S.pendingSave('d' + d.id))) continue; S.docs[d.id] = d; }
    for (const p of patch.playlists || []) { if (S.deletedPl && S.deletedPl.has(p.id)) { bp.call('log', 'ignored a synced copy of a playlist deleted here', p.name); continue; } if (newer(S.playlists[p.id], p) || (S.pendingSave && S.pendingSave('p' + p.id))) { bp.call('log', 'kept newer playlist here', p.name); continue; } const was = S.playlists[p.id]; if (was && was.entries.length > p.entries.length) bp.call('log', 'synced playlist has fewer items', p.name, was.entries.length, '->', p.entries.length); S.playlists[p.id] = p; }
    for (const id of patch.removeDocs || []) if (Object.values(S.playlists).some(p => p.entries.some(e => e.docId === id))) bp.call('log', 'synced removal of an item still in a playlist', id);
    for (const id of patch.removeDocs || []) { delete S.docs[id]; S.goneDocs && S.goneDocs.add(id); }
    if ((patch.removeDocs || []).length || (patch.playlists || []).length) S.pruneGone && S.pruneGone();
    for (const id of patch.removePlaylists || []) delete S.playlists[id];
    const upsert = (arr, o) => { const i = arr.findIndex(x => x.id === o.id); if (i >= 0) arr[i] = Object.assign({}, arr[i], o); else arr.push(o); };
    for (const f of patch.folders || []) upsert(S.library.folders, f);
    for (const t of patch.themes || []) upsert(S.library.themes, t);
    for (const c of patch.campuses || []) upsert(S.library.campuses, c);
    if ((patch.removeFolders || []).length) S.library.folders = S.library.folders.filter(f => !patch.removeFolders.includes(f.id));
    if (S.playlistId && !S.playlists[S.playlistId]) S.playlistId = (S.campusPlaylists()[0] || {}).id || null;
    S.emit('playlist'); S.emit('grid'); S.emit('library');
    if ((patch.campuses || []).length) { S.emit('campus'); if (!document.getElementById('home').hidden) Home.show(); }
  };

  // ---- App updates ----
  SharedUI.onUpdate = info => {
    SharedUI.update = info;
    let b = document.getElementById('updateBtn');
    if (!info || !info.available || !info.ready) { if (b) b.remove(); return; }
    if (!b) { b = h('button#updateBtn.update-btn', { onclick: SharedUI.updateMenu }); const dot = document.getElementById('syncDot'); dot.parentNode.insertBefore(b, dot); }
    b.textContent = 'Update ' + info.version;
    b.title = 'ClearStage ' + info.version + ' is ready. It installs when you close ClearStage, or click to update now.';
    const home = document.getElementById('home'); if (home && !home.hidden && window.Home) Home.paintSide();
    SharedUI.askToUpdate(info);
  };
  // A new version is ready: ask once per version whether to install now or later.
  // Never while something is on the audience screens; the green Update button is still there.
  SharedUI.askToUpdate = info => {
    if (SharedUI.asked === info.version) return;
    if ((window.Home && Home.showing()) || UI.modalOpen()) { setTimeout(() => SharedUI.update === info && SharedUI.askToUpdate(info), 60000); return; }
    SharedUI.asked = info.version;
    const auto = S.settings.autoUpdate !== false;
    UI.modal('ClearStage ' + info.version + ' is ready', h('div.upd-ask', null,
      h('p', null, 'You have version ' + (info.current || S.version) + '. Installing takes about half a minute, then ClearStage opens again by itself. Your playlists and settings are kept.'),
      info.notes ? h('div.upd-notes', null, h('div.upd-notes-label', null, 'What’s new'), h('p', null, info.notes)) : null,
      h('p.hint', null, auto ? 'If you choose Later, it installs next time you close ClearStage.' : 'If you choose Later, use the green Update button at the top when you’re ready.')), {
      width: 480,
      buttons: [{ label: 'Later', onClick: c => c() }, { label: 'Install now', primary: true, onClick: c => { c(); SharedUI.updateNow(); } }]
    });
  };
  SharedUI.updateMenu = e => {
    const r = e.currentTarget.getBoundingClientRect(), info = SharedUI.update;
    UI.menu(r.left, r.bottom + 4, [
      { label: 'Update to ' + info.version + ' now', onClick: () => SharedUI.updateNow() },
      { label: 'Check for updates', onClick: () => SharedUI.checkUpdates() },
      { label: S.settings.autoUpdate === false ? 'Turn on: install when I close ClearStage' : 'Installs automatically when you close ClearStage', disabled: S.settings.autoUpdate !== false, onClick: () => S.saveSettings({ autoUpdate: true }) }
    ]);
  };

  // =====================================================================================
  // Easy sharing setup — the same box is used in Setup, the New workspace window and Settings.
  //   Not set up:  "Start sharing" (first PC)  or  "Join" (someone already shares)
  //   Set up:      where it is, how to share it with someone, open / change
  // =====================================================================================
  const short = p => { if (!p) return ''; const parts = String(p).split(/[\\/]/).filter(Boolean); return parts.length > 3 ? '…\\' + parts.slice(-3).join('\\') : p; };
  const KIND_TEXT = {
    onedrive: 'In OneDrive. Share this folder with the other PCs’ accounts.',
    sharepoint: 'In SharePoint. Anyone who can open it can use it.',
    install: 'Next to the installer. PCs that install from there can see it.',
    network: 'On a network drive. Any PC that can open it can use it.',
    local: 'Only on this PC. Choose a OneDrive, SharePoint or network folder instead.'
  };
  SharedUI.info = async () => { try { return await bp.call('shared:info'); } catch (e) { return { root: null, kind: 'none' }; } };
  const afterChange = async (root, onChange) => {
    S.settings.shared = Object.assign({}, S.settings.shared, { root });
    await SharedUI.refresh();
    if (onChange) onChange(root);
  };

  // The box itself. opts: { compact, onChange(root) }
  SharedUI.box = (opts = {}) => {
    const box = h('div.sh-box' + (opts.compact ? '.compact' : ''), null, h('div.sh-loading', null, h('span.spin'), 'Checking…'));
    const paint = async () => {
      const inf = await SharedUI.info();
      box.innerHTML = '';
      if (!inf.root) {
        box.append(
          h('div.sh-choices', null,
            h('button.sh-choice', { onclick: () => SharedUI.setup().then(r => { if (r) afterChange(r, () => { paint(); opts.onChange && opts.onChange(r); }); }) },
              h('span.sh-ico', null, UI.icon('share', 18)), h('span.sh-ct', null, h('strong', null, 'Set up sharing'), h('small', null, 'Keep workspaces the same on several PCs through OneDrive, SharePoint or a network drive. It walks you through it.')))));
        return;
      }
      const warn = inf.kind === 'local' || !inf.exists;
      box.append(
        h('div.sh-status' + (warn ? '.warn' : '.ok'), null, h('span.sdot'),
          h('div.grow', null, h('strong', null, !inf.exists ? 'Shared folder not found' : inf.kind === 'local' ? 'Shared folder is only on this PC' : 'Sharing is set up'),
            h('small', { title: inf.root }, short(inf.root) + (inf.label ? ' · ' + inf.label : '')),
            h('small.sh-kind', null, !inf.exists ? 'It may have been moved, renamed or not synced yet. Choose it again or join another one.' : KIND_TEXT[inf.kind] || ''))),
        h('div.sh-btns', null,
          inf.exists && inf.kind !== 'local' ? h('button.btn.small.primary', { onclick: () => SharedUI.invite() }, UI.icon('share', 12), ' Share with someone…') : null,
          inf.exists ? h('button.btn.small', { onclick: async () => { const e = await bp.call('shared:reveal'); if (e) toast(e, 'warn'); } }, UI.icon('folder', 12), ' Show folder') : null,
          h('button.btn.small', { onclick: () => SharedUI.find(r => afterChange(r, () => { paint(); opts.onChange && opts.onChange(r); }), true) }, 'Change…'),
          inf.exists ? h('button.btn.small', { title: 'Copy the shared folder somewhere else and switch every PC to it', onclick: async () => { const r = await SharedUI.moveShared(); if (r) { paint(); opts.onChange && opts.onChange(r.to); } } }, 'Move…') : null,
          h('button.btn.small.ghost', { onclick: async () => { if (!(await confirmBox('Turn off sharing on this PC?', 'Workspaces already shared stay here with everything in them, but stop updating. Nothing is deleted.', 'Turn off'))) return; await bp.call('shared:setRoot', null); await afterChange(null, () => { paint(); opts.onChange && opts.onChange(null); }); } }, 'Turn off')));
      if (inf.exists && inf.kind !== 'local' && !opts.compact) box.append(teamPanel(inf, paint));
    };
    box.repaint = paint; paint();
    return box;
  };
  // Team folder: everyone using the folder gets every shared workspace, no invites.
  const teamPanel = (inf, repaint) => {
    if (!inf.team) return h('div.sh-team', null,
      h('div.grow', null, h('strong', null, 'Sharing with a team?'), h('small', null, 'Make this a team folder and every PC that uses it gets every shared workspace automatically. No invites needed. Best when your whole team can already open this folder.')),
      h('button.btn', { onclick: async () => { if (await SharedUI.makeTeam()) repaint(); } }, 'Make it a team folder…'));
    const auto = h('input', { type: 'checkbox', checked: inf.autoAdd, onchange: async () => { await bp.call('shared:autoAdd', auto.checked); toast(auto.checked ? 'New team workspaces will be added here' : 'Add team workspaces yourself from Shared with you'); } });
    return h('div.sh-team.on', null,
      h('div.grow', null, h('strong', null, 'Team folder: ' + inf.team), h('small', null, 'Every PC that uses this folder gets every shared workspace automatically.'),
        h('label.sh-auto', null, auto, h('span', null, 'Add new team workspaces to this PC automatically'))),
      h('button.btn.ghost', { onclick: async () => { if (!(await confirmBox('Stop being a team folder?', 'Workspaces already added stay on every PC. New ones won’t be added automatically; people add them from Shared with you or by invite.', 'Stop'))) return; await bp.call('shared:setTeam', false); repaint(); } }, 'Stop team folder'));
  };
  SharedUI.makeTeam = async () => {
    const name = await ask('Name the team', '', { placeholder: 'e.g. AV team, Production crew', ok: 'Make team folder', message: 'Every PC that uses this shared folder will get every workspace shared in it automatically. Make sure everyone who should have them can open the folder (in OneDrive or SharePoint, share the folder with them or their group).' });
    if (name === null) return false;
    const r = await bp.call('shared:setTeam', true, name || 'Team');
    if (r && r.error) { toast(r.error, 'error'); return false; }
    await SharedUI.refresh(); toast('This is now a team folder'); return true;
  };
  // Found a team folder on this PC and sharing isn't set up: offer to join it in one click.
  SharedUI.offerTeam = async () => {
    if ((S.settings.shared || {}).root || (S.settings.ui || {}).teamOffered) return;
    const sug = await bp.call('shared:suggest').catch(() => null);
    const t = sug && (sug.found || []).find(f => f.team);
    if (!t || (S.settings.shared || {}).root) return;
    S.saveSettings({ ui: Object.assign({}, S.settings.ui, { teamOffered: true }) });
    if (!(await confirmBox('Join “' + t.team + '”?', 'This PC can open the team’s shared folder (' + short(t.path) + '). Join it to get the team’s ' + (t.workspaces.length === 1 ? 'workspace' : t.workspaces.length + ' workspaces') + ' here, kept up to date automatically.', 'Join team'))) return;
    const root = await bp.call('shared:setRoot', t.path); await afterChange(root);
    const name = await ask('Name this PC', (S.settings.shared || {}).pcName || '', { placeholder: 'e.g. Hall PC, Studio laptop', ok: 'Done', message: 'The team sees this name next to anything changed from here.' });
    if (name && name.trim()) await bp.call('shared:setName', name.trim());
    toast('Joined ' + t.team + '. Workspaces appear as they download.');
  };

  // ---- Guided setup: what sharing is, first PC or joining, then naming this PC ----
  // Resolves with the shared folder, or null if closed.
  SharedUI.setup = () => new Promise(resolve => {
    let settled = false;
    const finish = r => { if (!settled) { settled = true; resolve(r || null); } };
    const step = (n, title, text) => h('li.sw-step', null, h('span.sw-num', null, String(n)), h('span', null, h('strong', null, title), h('small', null, text)));
    const after = async root => {
      m.close();
      if (!root) return finish(null);
      S.settings.shared = Object.assign({}, S.settings.shared, { root });
      const st = await SharedUI.info().catch(() => ({}));
      const name = await ask('Name this PC', (S.settings.shared || {}).pcName || st.pcName || '', { placeholder: 'e.g. Hall PC, Studio laptop', ok: 'Done', message: 'Other PCs see this name next to anything shared from here.' });
      if (name && name.trim()) await bp.call('shared:setName', name.trim());
      await SharedUI.refresh();
      toast('Sharing is set up');
      finish(root);
    };
    const choice = (icon, title, text, onclick) => h('button.sh-choice', { onclick }, h('span.sh-ico', null, UI.icon(icon, 18)), h('span.sh-ct', null, h('strong', null, title), h('small', null, text)));
    const m = UI.modal('Set up sharing', body => {
      body.append(
        h('p.muted', null, 'Sharing keeps workspaces the same on every PC: playlists, library items, media and logos. It works through one folder that every PC can open, like OneDrive, SharePoint or a network drive.'),
        h('ol.sw-steps', null,
          step(1, 'Pick the shared folder', 'On the first PC, ClearStage makes it for you. On the others, you find the same folder.'),
          step(2, 'Name this PC', 'So everyone can tell which PC changed what.'),
          step(3, 'Share workspaces', 'Choose which workspaces to share. Each PC adds the ones it needs.')),
        h('div.sh-choices', null,
          choice('plus', 'This is the first PC', 'Make a new shared folder here', () => { m.close(); SharedUI.start(r => after(r)); }),
          choice('search', 'Another PC already shares', 'Find the folder it set up', () => { m.close(); SharedUI.find(r => after(r)); })));
    }, { width: 620, buttons: [{ label: 'Cancel', onClick: c => { c(); finish(null); } }], onClose: () => {} });
  });

  // ---- First PC: pick where the shared folder goes ----
  SharedUI.start = async done => {
    let res = null;
    const list = h('div.sh-list', null, h('div.sh-loading', null, h('span.spin'), 'Looking at this PC…'));
    const m = UI.modal('Start sharing', body => {
      body.append(h('p.muted', null, 'ClearStage makes a folder called “ClearStage Shared workspaces”. Every PC that can see this folder can add the workspaces you share. Pick somewhere the other PCs can reach:'), list);
    }, { width: 620, buttons: [{ label: 'Cancel', onClick: c => c() }] , onClose: () => {} });
    const sug = await bp.call('shared:suggest').catch(() => ({ bases: [], found: [] }));
    list.innerHTML = '';
    const pick = async (fn) => {
      const r = await fn(); if (!r) return; m.close();
      const mode = await new Promise(res => UI.modal('Who will you share with?', h('div.sh-choices.col', null,
        h('button.sh-choice', { onclick: () => { res('team'); UI.closeTopModal(); } }, h('span.sh-ico', null, UI.icon('home', 18)), h('span.sh-ct', null, h('strong', null, 'My team'), h('small', null, 'Everyone who can open this folder gets every shared workspace automatically. Share the folder with your team once.'))),
        h('button.sh-choice', { onclick: () => { res('invite'); UI.closeTopModal(); } }, h('span.sh-ico', null, UI.icon('mail', 18)), h('span.sh-ct', null, h('strong', null, 'People I invite'), h('small', null, 'Share each workspace with someone by email. They only get the ones you invite them to.')))),
        { width: 560, buttons: [], onClose: () => res('invite') }));
      if (mode === 'team') await SharedUI.makeTeam();
      toast('Sharing is set up'); done && done(r);
      if (mode !== 'team') SharedUI.invite(true);
    };
    if (sug.found.length) {
      list.append(h('div.sh-sub', null, 'Already on this PC'));
      for (const f of sug.found) list.append(h('button.sh-opt', { onclick: () => pick(() => bp.call('shared:setRoot', f.path)) },
        h('span.sh-ico', null, UI.icon('folder', 16)),
        h('span.sh-ct', null, h('strong', null, f.label || 'Shared folder'), h('small', { title: f.path }, short(f.path)),
          h('small', null, f.workspaces.length ? 'Has: ' + f.workspaces.map(w => w.name).join(', ') : 'Empty so far')),
        h('span.sh-go', null, 'Use')));
    }
    if (sug.bases.length) {
      list.append(h('div.sh-sub', null, 'Make a new shared folder'));
      sug.bases.forEach((b, i) => list.append(h('button.sh-opt', { onclick: () => pick(() => bp.call('shared:create', b.path)) },
        h('span.sh-ico', null, UI.icon('cloud', 16)),
        h('span.sh-ct', null, h('strong', null, b.label, i === 0 && !sug.found.length ? h('span.sh-rec', null, 'Recommended') : null), h('small', { title: b.path }, short(b.path) + '\\ClearStage Shared workspaces')),
        h('span.sh-go', null, 'Create'))));
    }
    list.append(h('div.sh-sub', null, 'Somewhere else'));
    list.append(h('button.sh-opt', { onclick: () => pick(() => bp.call('shared:chooseRoot')) },
      h('span.sh-ico', null, UI.icon('folder', 16)), h('span.sh-ct', null, h('strong', null, 'Choose a folder…'), h('small', null, 'A network drive, or any folder every PC can open')), h('span.sh-go', null, 'Choose')));
    return res;
  };

  // ---- Other PCs: find the folder someone shared ----
  SharedUI.find = async (done, changing) => {
    const list = h('div.sh-list');
    const look = async () => {
      list.innerHTML = ''; list.append(h('div.sh-loading', null, h('span.spin'), 'Looking in OneDrive and SharePoint…'));
      const sug = await bp.call('shared:suggest').catch(() => ({ found: [] }));
      list.innerHTML = '';
      const found = sug.found.filter(f => f.workspaces.length);
      if (found.length) {
        list.append(h('div.sh-sub', null, 'Found on this PC'));
        for (const f of found) list.append(h('button.sh-opt' + (sug.root && f.path.toLowerCase() === String(sug.root).toLowerCase() ? '.cur' : ''), { onclick: async () => { const r = await bp.call('shared:setRoot', f.path); if (r) { m.close(); toast('Joined — add the workspaces you need'); done && done(r); } } },
          h('span.sh-ico', null, UI.icon('folder', 16)),
          h('span.sh-ct', null, h('strong', null, f.workspaces.length ? f.workspaces.map(w => w.name).join(', ') : 'Shared folder (empty so far)'),
            h('small', null, (f.workspaces[0] && f.workspaces[0].sharedBy ? 'Shared by ' + f.workspaces[0].sharedBy + ' · ' : '') + (f.label || '')),
            h('small', { title: f.path }, short(f.path))),
          h('span.sh-go', null, 'Join')));
      } else {
        list.append(h('div.sh-help', null,
          h('strong', null, 'No shared folder found on this PC yet'),
          h('ol', null,
            h('li', null, 'Ask the person who set up sharing to share the folder “ClearStage Shared workspaces” with you (in ClearStage: Settings → Shared workspaces → Share with someone).'),
            h('li', null, 'Open the link they send you (or OneDrive → “Shared”), then choose ', h('b', null, 'Add shortcut to My files'), '.'),
            h('li', null, 'Wait a moment for it to appear on this PC, then press ', h('b', null, 'Look again'), '.'))));
      }
      list.append(h('div.sh-row', null, h('button.btn.small', { onclick: look }, UI.icon('search', 12), ' Look again'), h('span.grow'),
        h('button.btn.small.ghost', { onclick: async () => { const r = await bp.call('shared:chooseRoot'); if (r) { m.close(); toast('Shared folder chosen'); done && done(r); } } }, 'Choose the folder myself…')));
    };
    const m = UI.modal(changing ? 'Change the shared folder' : 'Join sharing', body => {
      body.append(h('p.muted', null, 'Pick the shared folder another PC set up. Then add the workspaces you want on this PC.'), list);
    }, { width: 620, buttons: [{ label: 'Cancel', onClick: c => c() }] });
    look();
  };

  // ---- Tell someone how to get the shared folder ----
  SharedUI.invite = async (justMade) => {
    const inf = await SharedUI.info(); if (!inf.root) return;
    const folder = inf.root.split(/[\\/]/).pop();
    const cloud = inf.kind === 'onedrive' || inf.kind === 'sharepoint' || inf.cloud === 'onedrive' || inf.cloud === 'sharepoint';
    let steps, msg;
    if (inf.kind === 'install') {
      steps = [h('li', null, 'Nothing to share — every PC that installs ClearStage from the same folder can already see it.'), h('li', null, 'On the other PC: install ClearStage from there, then choose ', h('b', null, 'Join'), ' in setup (or Settings → Shared workspaces).')];
      msg = 'Our ClearStage workspaces are shared.\n1. Install ClearStage from the usual folder.\n2. When it opens, choose Join (Settings → Shared workspaces → Join) — it finds the shared folder by itself.\n3. Add the workspaces you need.';
    } else if (cloud) {
      steps = [h('li', null, 'Press ', h('b', null, 'Show folder'), '. In File Explorer, right-click “' + folder + '” and choose ', h('b', null, 'Share'), ' (the OneDrive one).'),
        h('li', null, 'Type their email, make sure they ', h('b', null, 'can edit'), ', and send.'),
        h('li', null, 'Send them the message below so they know what to do next.')];
      msg = 'I’ve shared our ClearStage workspaces with you.\n1. Open the link in the email from OneDrive (or go to OneDrive → Shared) and find the folder “' + folder + '”.\n2. Choose “Add shortcut to My files”, so it appears on your PC.\n3. Open ClearStage → Settings → Shared workspaces → Join. It finds the folder by itself.\n4. Add the workspaces you need.';
    } else if (inf.kind === 'network') {
      steps = [h('li', null, 'Make sure the other PCs can open this folder: ', h('code', null, inf.root)), h('li', null, 'On the other PC: ClearStage → Settings → Shared workspaces → Join → ', h('b', null, 'Choose the folder myself'), ', and pick that folder.')];
      msg = 'Our ClearStage workspaces are shared in:\n' + inf.root + '\nIn ClearStage: Settings → Shared workspaces → Join → “Choose the folder myself”, pick that folder, then add the workspaces you need.';
    } else {
      steps = [h('li', null, 'This folder is only on this PC, so other PCs can’t see it. Press ', h('b', null, 'Change…'), ' and pick a OneDrive, SharePoint or network folder.')];
      msg = '';
    }
    const ta = h('textarea.input.sh-msg', { rows: 8, readonly: true }); ta.value = msg; setTimeout(() => { ta.scrollTop = 0; }, 0);
    UI.modal(justMade ? 'Next: share it with the other PCs' : 'Share with someone', body => {
      body.append(
        h('div.sh-where', null, UI.icon('folder', 14), h('span', { title: inf.root }, short(inf.root)), inf.label ? h('span.muted', null, ' · ' + inf.label) : null),
        h('ol.sh-steps', null, ...steps),
        msg ? h('div.sh-msgwrap', null, h('div.sh-sub', null, 'Message to send'), ta) : null,
        h('p.hint', null, 'Then share the workspaces you want: Settings → Workspaces → Share…, or right-click a workspace on the home screen.'));
    }, { width: 600, buttons: [
      { label: 'Show folder', onClick: async () => { const e = await bp.call('shared:reveal'); if (e) toast(e, 'warn'); } },
      msg ? { label: 'Copy message', onClick: () => { navigator.clipboard.writeText(msg).then(() => toast('Message copied — paste it into an email or Teams'), () => { ta.select(); document.execCommand('copy'); toast('Message copied'); }); } } : null,
      { label: 'Done', primary: true, onClick: c => c() }].filter(Boolean) });
  };

  // ---- Updating ----
  SharedUI.updateNow = async () => {
    const info = SharedUI.update || {};
    if (window.Home && Home.showing() && !(await confirmBox('Update now?', 'Something is showing on the screens. Updating closes ClearStage for about half a minute, then it opens again by itself.', 'Update now', true))) return false;
    await S.flush();
    const r = await bp.call('update:now');
    if (!r || r.__error || r.ok === false) { toast((r && (r.message || r.__error)) || 'Couldn’t start the update', 'error'); return false; }
    toast('Updating to ' + r.version + ' — a small window shows the progress, and ClearStage opens again by itself.');
    return true;
  };
  SharedUI.checkUpdates = async (quietIfNone) => {
    const r = await bp.call('update:check').catch(() => null);
    SharedUI.onUpdate(r);
    if (!r || r.__error) { toast('Couldn’t check for updates', 'error'); return r; }
    if (r.available && r.ready) toast('Version ' + r.version + ' is ready (you have ' + r.current + '). Use the green Update button, or it installs when you close ClearStage.');
    else if (r.downloading) toast('Version ' + r.version + ' is downloading. It’ll be ready to install shortly.');
    else if (r.reason === 'no-repo') toast('Updates aren’t set up for this copy.', 'warn');
    else if (r.error) toast('Couldn’t check for updates: ' + r.error, 'warn');
    else if (!quietIfNone) toast('You have the newest version (' + (r.current || S.version) + ')');
    return r;
  };
  // A card used in Settings (About and Shared workspaces)
  // Shows straight away with what's already known; checking GitHub happens in the background and fills in when done.
  SharedUI.updatesCard = (card, chk, repaint) => {
    const text = up => up && up.available && up.ready ? 'Version ' + up.version + ' is ready (you have ' + up.current + ').' : up && up.downloading ? 'Downloading version ' + up.version + '…' : up && up.error ? 'Couldn’t check for updates: ' + up.error : up && up.reason === 'no-repo' ? 'Updates aren’t set up for this copy.' : up && up.checkedAt ? 'You have the newest version (' + ((up && up.current) || S.version || '') + ').' : 'Checking for updates…';
    const status = h('p.hint', null, text(SharedUI.update));
    const btns = h('div.row-flex.wrap');
    const paintBtns = up => {
      btns.replaceChildren(...[
        up && up.available && up.ready ? h('button.btn.primary', { onclick: () => SharedUI.updateNow() }, 'Update now') : null,
        h('button.btn', { onclick: async e => { const b = e.currentTarget; b.disabled = true; b.textContent = 'Checking…'; await SharedUI.checkUpdates(); repaint && repaint(); } }, 'Check for updates')].filter(Boolean));
    };
    paintBtns(SharedUI.update);
    bp.call('update:info').catch(() => null).then(up => {
      if (up) { SharedUI.onUpdate(up); status.textContent = text(up); paintBtns(up); }
      // Only ask GitHub if it hasn't been asked in the last few minutes
      if (!up || !up.checkedAt || Date.now() - up.checkedAt > 5 * 60 * 1000) bp.call('update:check').then(u => { if (!u) return; SharedUI.onUpdate(u); if (status.isConnected) { status.textContent = text(u); paintBtns(u); } }).catch(() => {});
    });
    return card('updates', 'App updates', 'Checks GitHub for new versions.',
      chk('Install updates automatically when ClearStage closes', S.settings.autoUpdate !== false, v => S.saveSettings({ autoUpdate: v })),
      status, btns);
  };

  // ---- Settings → Shared workspaces ----
  SharedUI.panel = async (p, repaint, { card, chk, field }) => {
    try { SharedUI.status = await bp.call('shared:status'); } catch (e) {}
    await SharedUI.refresh();
    const st = SharedUI.status || {};
    const name = h('input.input', { value: st.pcName || '', maxlength: 40, placeholder: 'e.g. Studio PC' }); name.addEventListener('change', () => bp.call('shared:setName', name.value));
    p.appendChild(card('pc', 'This PC', 'Other PCs see this name.', field('PC name', name)));
    p.appendChild(card('folder', 'Sharing between PCs', 'One folder every PC can open: OneDrive, SharePoint or a network drive.', SharedUI.box({ onChange: () => repaint() })));
    // The shared Library: folders set to every workspace (and BACKGROUNDS) are the same on every PC
    if (st.root || (S.settings.shared || {}).root) p.appendChild(card('library', 'Shared Library', 'Library folders for every workspace, including BACKGROUNDS, stay the same on every PC using this folder.',
      chk('Share the Library with other PCs', (S.settings.shared || {}).library !== false, async v => { await S.saveSettings({ shared: Object.assign({}, S.settings.shared, { library: v }) }); bp.call('shared:now'); toast(v ? 'The Library is shared with your other PCs' : 'The Library stays on this PC'); }, 'Folders for one workspace only are shared with that workspace.')));
    // Your workspaces: local or shared
    const rows = h('div.share-list');
    for (const c of S.library.campuses) {
      const sh = SharedUI.isShared(c.id);
      rows.appendChild(h('div.share-row', { style: { '--c': c.color || '#4c7dff' } },
        h('span.share-dot'), h('span.grow', null, h('b', null, c.name), h('small', null, sh ? SharedUI.othersText(c.id) : 'Only on this PC')),
        h('span.share-tag' + (sh ? '.on' : ''), null, sh ? 'Shared' : 'Local'),
        sh ? h('button.btn.small', { onclick: () => SharedUI.manage(c) }, 'Manage access…') : null,
        sh ? h('button.btn.small', { onclick: async () => { if (await SharedUI.leave(c, false)) repaint(); } }, SharedUI.roleOf(c.id) === 'owner' ? 'Stop sharing here' : 'Leave') : h('button.btn.small.primary', { onclick: async () => { if (await SharedUI.share(c)) repaint(); } }, 'Share…'),
        sh && SharedUI.roleOf(c.id) === 'owner' ? h('button.btn.small.danger', { title: 'Remove the shared copy for every PC', onclick: async () => { if (await SharedUI.leave(c, true)) repaint(); } }, 'Stop everywhere') : null));
    }
    if (!S.library.campuses.length) rows.appendChild(h('p.muted', null, 'No workspaces yet.'));
    p.appendChild(card('mine', 'Your workspaces', 'Shared workspaces stay the same on every PC that adds them.', rows));
    // Shared workspaces this PC hasn't added
    const add = SharedUI.available.filter(a => !a.joined && !S.library.campuses.some(c => c.id === a.id && SharedUI.isShared(c.id)));
    if (add.length) {
      const list = h('div.share-list');
      for (const a of add) list.appendChild(h('div.share-row', { style: { '--c': a.color || '#4c7dff' } }, h('span.share-dot'),
        h('span.grow', null, h('b', null, a.name), h('small', null, 'Shared by ' + (a.sharedBy || 'another PC') + (a.pcs.length ? ' · last used ' + ago(a.pcs[0].seen) : '') + (a.hasPin ? ' · needs a PIN' : ''))),
        h('button.btn.small.primary', { onclick: async () => { if (await SharedUI.join(a)) repaint(); } }, 'Add to this PC')));
      p.appendChild(card('add', 'Shared workspaces you can add', null, list));
    }
    p.appendChild(card('status', 'Keeping up to date', 'Changes sync within seconds. If two PCs edit the same thing, the newest wins and the other goes to the Recycle bin.',
      h('div.row-flex', null, h('button.btn', { onclick: async () => { const r = await bp.call('shared:now'); SharedUI.status = r; App.paintSync(); repaint(); } }, 'Sync now'),
        h('span.muted', null, st.state === 'error' ? 'Problem: ' + st.message : st.state === 'off' ? 'Nothing is shared yet' : st.last ? 'Last checked ' + new Date(st.last).toLocaleTimeString() + ' — ' + (st.message || '') : ''))));
    // App updates
    p.appendChild(SharedUI.updatesCard(card, chk, repaint));
  };

  // =====================================================================================
  // Moving where things are stored. Everything is copied and checked before ClearStage
  // switches over, and the old folder is left in place so nothing can be lost.
  // =====================================================================================
  const moving = async (title, call) => {
    const bar = UI.progress(title); bar.set(0.1, '', 'Copying… keep ClearStage open');
    let r; try { r = await call(); } catch (e) { r = { error: e.message || String(e) }; }
    if (!r || r.error) { bar.done((r && r.error) || 'Couldn’t move it', 'error'); toast((r && r.error) || 'Couldn’t move it', 'warn'); return null; }
    bar.done('Done'); return r;
  };
  SharedUI.moveData = async () => {
    const f = await bp.call('dialog:folder'); if (!f) return null;
    if (!(await confirmBox('Move this PC’s data?', 'ClearStage copies your playlists, library, media and settings to “' + f + '”, checks the copy, then uses it from now on. The old folder stays where it is until you delete it. Shared workspaces stay in the shared folder.', 'Move data'))) return null;
    const r = await moving('Moving your data', () => bp.call('data:move', f));
    if (r) toast('Your data is now in ' + short(r.to) + '. The old copy is still in ' + short(r.from) + '.');
    return r;
  };
  SharedUI.moveShared = async () => {
    const inf = await SharedUI.info();
    if (!inf.root || !inf.exists) { toast('The shared folder can’t be found', 'warn'); return null; }
    const f = await bp.call('dialog:folder'); if (!f) return null;
    if (!(await confirmBox('Move the shared folder?', 'Every shared workspace is copied into “' + f + '”. Other PCs follow it by themselves when they can reach the new place (for example the same OneDrive or network folder). If one can’t, it asks for the folder to be chosen again. The old folder is kept with a note saying where it went.', 'Move shared folder'))) return null;
    const r = await moving('Moving the shared folder', () => bp.call('shared:move', f));
    if (r) { await afterChange(r.to); toast('Shared folder moved to ' + short(r.to)); }
    return r;
  };

  // =====================================================================================
  // Share with…  Type an email, Outlook opens with the invite written, press Send.
  // The other person clicks the link, ClearStage opens and offers to add the workspace.
  // =====================================================================================
  const roleSeg = (value, onPick) => {
    const seg = h('div.seg.ma-role');
    const opt = (v, label, tip) => { const b = h('button' + (v === value ? '.on' : ''), { type: 'button', title: tip, onclick: () => { value = v; seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); onPick && onPick(v); } }, label); return b; };
    seg.append(opt('edit', 'Can edit', 'Their changes are shared with everyone'), opt('view', 'View only', 'They get every change, but theirs stay on their PC'));
    seg.value = () => value;
    return seg;
  };
  SharedUI.roleSeg = roleSeg;
  const emailsOf = v => String(v || '').split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
  const validEmail = e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
  // Share with…  Type an email, Outlook opens with the invite written, press Send.
  // `preset` ({ to, role }) skips the question, e.g. from the New workspace window.
  SharedUI.shareWith = async (c, preset) => {
    let to = preset && preset.to, role = (preset && preset.role) || 'edit';
    if (!to) {
      const input = h('input.input', { type: 'email', placeholder: 'name@example.com' });
      const seg = roleSeg(role, v => { role = v; });
      const ok = await new Promise(res => {
        const send = c2 => { const list = emailsOf(input.value); if (!list.length || !list.every(validEmail)) { input.focus(); input.classList.add('shake'); setTimeout(() => input.classList.remove('shake'), 400); return; } to = list.join('; '); res(true); c2(); };
        const m = UI.modal('Share “' + c.name + '”', h('div.ma-share', null,
          h('label.field', null, h('span.field-label', null, 'Email'), input, h('span.field-hint', null, 'Separate more than one with commas.')),
          h('div.field', null, h('span.field-label', null, 'They can'), seg),
          h('p.hint', null, 'Outlook opens with the invite written. You just press Send.')), {
          width: 480, buttons: [{ label: 'Cancel', onClick: c2 => { res(false); c2(); } }, { label: 'Write email', primary: true, onClick: send }], onClose: () => res(false) });
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); send(() => m.close()); } });
        setTimeout(() => input.focus(), 30);
      });
      if (!ok) return false;
    }
    if (!SharedUI.isShared(c.id) && !(await SharedUI.share(c, { noPin: true }))) return false;
    toast('Writing the email…');
    const r = await bp.call('invite:email', { to, role, ws: { id: c.id, name: c.name, color: c.color } });
    if (!r || r.error) { toast((r && r.error) || 'Couldn’t open your email app', 'error'); return false; }
    await SharedUI.giveFolder(c, to);
    return true;
  };
  // ClearStage can't press OneDrive's Share button itself, so show the workspace's folder and say what to click.
  // Only this workspace's folder is shared, not the whole shared folder.
  SharedUI.giveFolder = async (c, to) => {
    const show = () => bp.call('access:folder', c.id);
    const f = await show(); if (!f || f.error) { toast('Your email is ready. Press Send in Outlook.'); return; }
    try { await navigator.clipboard.writeText(String(to || '').replace(/;\s*/g, ', ')); } catch (e) {}
    const step = (n, html) => h('div.gf-step', null, h('span.gf-n', null, String(n)), h('div', null, ...html));
    await new Promise(res => UI.modal('Last step: give them the folder', h('div.gf', null,
      h('p', null, 'Your invite email is open in Outlook. They also need the “' + c.name + '” folder, so share just that one folder in OneDrive. File Explorer is open with it selected.'),
      step(1, ['Right-click ', h('strong', null, f.name), ' and choose ', h('strong', null, 'Share'), ' (it has the OneDrive cloud icon).']),
      step(2, ['Paste their email (it’s already copied), leave it on ', h('strong', null, 'Can edit'), ', then click ', h('strong', null, 'Send'), '.']),
      step(3, ['Press ', h('strong', null, 'Send'), ' on the invite email in Outlook too.']),
      h('p.hint', null, 'Choose Can edit in OneDrive even for view-only people. ClearStage itself stops view-only PCs from changing anything.')), {
      width: 520, buttons: [{ label: 'Show the folder again', onClick: () => show() }, { label: 'Done', primary: true, onClick: c2 => { c2(); } }], onClose: () => res() }));
  };

  // Manage access: every PC that has the workspace, what it may do, and invites still waiting.
  SharedUI.manage = async c => {
    const wrap = h('div.ma');
    const roleName = { owner: 'Owner', edit: 'Can edit', view: 'View only' };
    const paint = async () => {
      const d = await bp.call('access:list', c.id);
      wrap.innerHTML = '';
      if (!d || d.error) { wrap.append(h('p.muted', null, (d && d.error) || 'Can’t read who has access right now.')); return; }
      const act = async (call, ...args) => { const r = await bp.call(call, c.id, ...args); if (r && r.error) toast(r.error, 'error'); await SharedUI.refresh(); paint(); };
      if (d.canManage) {
        const input = h('input.input', { type: 'email', placeholder: 'Invite by email' });
        let role = 'edit'; const seg = roleSeg(role, v => { role = v; });
        const go = async () => { const list = emailsOf(input.value); if (!list.length || !list.every(validEmail)) { input.focus(); input.classList.add('shake'); setTimeout(() => input.classList.remove('shake'), 400); return; } if (await SharedUI.shareWith(c, { to: list.join('; '), role })) { input.value = ''; paint(); } };
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
        wrap.append(h('div.ma-invite', null, input, seg, h('button.btn.primary', { onclick: go }, 'Invite')));
      } else wrap.append(h('p.hint', null, 'This PC can view only, so it can’t change who has access.'));
      if (!d.hasOwner && d.canManage) wrap.append(h('div.ma-note', null, h('div.grow', null, h('strong', null, 'No owner yet'), h('div.ma-meta', null, 'This was shared before ClearStage kept track of owners. The owner is the only PC that can delete it for everyone.')), h('button.btn', { onclick: () => act('access:owner', d.pcs.find(p => p.me).id) }, 'Make this PC the owner')));
      wrap.append(h('div.ma-head', null, 'PCs with access', h('small', null, String(d.pcs.length))));
      for (const p of d.pcs) {
        const right = p.role === 'owner' || p.me || !d.canManage
          ? h('span.ma-tag', null, roleName[p.role] || 'Can edit')
          : h('div.ma-acts', null,
              roleSeg(p.role, v => act('access:setRole', p.id, v)),
              d.myRole === 'owner' ? h('button.btn.small.ghost', { title: 'Make ' + p.name + ' the owner instead of this PC', onclick: async () => { if (await confirmBox('Make ' + p.name + ' the owner?', p.name + ' becomes the owner of “' + c.name + '”: it can delete it for everyone and change who has access. This PC keeps Can edit.', 'Transfer ownership')) act('access:owner', p.id); } }, 'Make owner') : null,
              h('button.btn.small.ghost', { title: 'Remove this PC', onclick: async () => { if (await confirmBox('Remove ' + p.name + '?', p.name + ' stops getting “' + c.name + '” and keeps its own copy as a workspace on that PC only. To add it back, send a new invite. To stop someone opening the files at all, also remove them from the folder in OneDrive.', 'Remove', true)) act('access:remove', p.id); } }, 'Remove'));
        wrap.append(h('div.ma-row', null,
          h('span.ma-av', null, (p.name || '?')[0].toUpperCase()),
          h('div.grow', null, h('div.ma-name', null, p.name, p.me ? h('small', null, ' · this PC') : null),
            h('div.ma-meta', null, [p.email, p.me ? 'Here now' : 'Last seen ' + ago(p.seen)].filter(Boolean).join(' · '))),
          right));
      }
      if (d.invites.length) {
        wrap.append(h('div.ma-head', null, 'Invites sent', h('small', null, String(d.invites.length))));
        for (const i of d.invites) wrap.append(h('div.ma-row', null,
          h('span.ma-av.mail', null, UI.icon('mail', 14)),
          h('div.grow', null, h('div.ma-name', null, i.email || 'Invite'), h('div.ma-meta', null, i.declined ? 'Declined ' + ago(i.declined) : (roleName[i.role] || 'Can edit') + ' · sent ' + ago(i.at) + (i.by ? ' from ' + i.by : ''))),
          d.canManage ? h('button.btn.small.ghost', { title: 'The link in that email stops working', onclick: () => act('access:cancelInvite', i.id) }, 'Cancel invite') : null));
      }
      if (d.myRole !== 'owner') wrap.append(h('div.ma-leave', null, h('span.grow.muted', null, 'Don’t want this workspace any more?'), h('button.btn.danger', { onclick: async () => { UI.closeTopModal(); if (await SharedUI.leave(c, false) && window.Home) Home.show(); } }, 'Leave “' + c.name + '”')));
      wrap.append(h('p.hint.ma-foot', null, 'Every PC follows this list: removed PCs stop syncing, and view-only PCs get changes but don’t send theirs. Who can open the shared folder itself is set in OneDrive.'));
    };
    wrap.append(h('p.muted', null, h('span.spin'), ' Loading…'));
    UI.modal('Who has access to “' + c.name + '”', wrap, { width: 640, buttons: [{ label: 'Done', primary: true, onClick: c2 => c2() }] });
    paint();
  };
  const keepInvite = inv => { const list = (S.settings.invites || []).filter(i => i.w !== inv.w); list.push(inv); S.saveSettings({ invites: list }); };
  const dropInvite = id => { if ((S.settings.invites || []).some(i => i.w === id)) S.saveSettings({ invites: S.settings.invites.filter(i => i.w !== id) }); };
  SharedUI.acceptInvite = async inv => {
    bp.call('invite:taken').catch(() => {});
    if (S.library.campuses.some(c => c.id === inv.w)) { dropInvite(inv.w); toast('“' + inv.n + '” is already on this PC'); return true; }
    if (SharedUI.isHidden(inv.w)) { const c0 = S.settings.shared || {}; S.saveSettings({ shared: Object.assign({}, c0, { hidden: (c0.hidden || []).filter(x => x !== inv.w) }) }); }
    keepInvite(inv);   // until it's added, it waits under "Shared with you" on Home
    const pick = await new Promise(res => UI.modal('Add “' + inv.n + '”?', h('p', null, (inv.f ? inv.f + ' shared' : 'Someone shared') + ' this workspace with you' + (inv.v ? ' to view' : '') + '. Its playlists and library stay the same on both PCs.'), {
      width: 480, buttons: [{ label: 'Decline', danger: true, onClick: c2 => { res('no'); c2(); } }, { label: 'Not now', onClick: c2 => { res('later'); c2(); } }, { label: 'Add workspace', primary: true, onClick: c2 => { res('yes'); c2(); } }], onClose: () => res('later') }));
    if (pick === 'no') { await SharedUI.decline({ id: inv.w, name: inv.n, invite: inv }); return false; }
    if (pick !== 'yes') { if (window.Home && !$('#home').hidden) Home.show(); return false; }
    let r = await bp.call('invite:resolve', inv);
    if (!r.dir) {
      if (!(await confirmBox('“' + inv.n + '” isn’t on this PC yet', 'Its folder needs to be on this PC first. Open the email from OneDrive about “' + inv.n + '” (it comes with the invite), click Open, then choose “Add shortcut to My files”. Wait a minute, then click “' + inv.n + '” under Shared with you on the home screen. Or find the folder yourself.', 'Find the folder…'))) { if (window.Home) Home.show(); return false; }
      const f = await bp.call('dialog:folder'); if (!f) return false;
      r = await bp.call('invite:resolve', inv, f);
      if (!r.dir) { toast('“' + inv.n + '” isn’t in that folder', 'warn'); return false; }
    }
    const done = await SharedUI.join({ id: inv.w, name: inv.n, color: inv.c }, inv.i, r.dir);
    if (done) dropInvite(inv.w);
    return done;
  };

  // ---- Delete a workspace ----
  // The PC that shared it deletes it for everyone (gone from the shared folder too). Anyone else deletes it
  // from their own PC only; it stays shared for everyone else.
  SharedUI.deleteWorkspace = async c => {
    const pls = Object.values(S.playlists).filter(p => S.wsOf(p) === c.id);
    const plText = pls.length ? 'Its ' + pls.length + ' playlist' + (pls.length === 1 ? '' : 's') + ' go to the Recycle bin too. ' : '';
    const shared = SharedUI.isShared(c.id), owner = shared && SharedUI.roleOf(c.id) === 'owner';
    const title = shared ? (owner ? 'Delete “' + c.name + '” for everyone?' : 'Delete “' + c.name + '” from this PC?') : 'Delete “' + c.name + '”?';
    const body = shared
      ? (owner ? 'You shared it, so it’s removed from the shared folder and from every PC that has it (they get a copy in their Recycle bin for 30 days). ' : 'It was shared with you, so it stays in the shared folder and on everyone else’s PCs. ') + plText + 'This PC’s copy can be restored from the Recycle bin for 30 days.'
      : plText + 'You can restore it from Settings → Recycle bin for 30 days.';
    if (!(await confirmBox(title, body, owner ? 'Delete for everyone' : 'Move to Recycle bin', true))) return false;
    if (shared) {
      const r = await bp.call(owner ? 'shared:unshare' : 'shared:leave', c.id, 'delete');   // stop syncing first, so deleting here isn't sent to others
      if (r && r.__error) { toast(r.__error, 'error'); return false; }
      const w = Object.assign({}, (S.settings.shared || {}).workspaces); delete w[c.id];
      S.settings.shared = Object.assign({}, S.settings.shared, { workspaces: w });
    }
    for (const p of pls) S.deletePlaylist(p.id);
    await S.binPut('workspace', c, c.name);
    S.library.campuses = S.library.campuses.filter(x => x.id !== c.id);
    S.saveLibrary();
    toast(owner ? '“' + c.name + '” deleted for everyone' : 'Workspace moved to the Recycle bin');
    return true;
  };

  // ---- Say no to a workspace shared with you ----
  SharedUI.decline = async item => {
    if (item.invite) { await bp.call('invite:decline', item.invite); dropInvite(item.invite.w); }
    const c = S.settings.shared || {};
    S.saveSettings({ shared: Object.assign({}, c, { hidden: [...new Set([...(c.hidden || []), item.id])] }) });
    toast('Declined “' + item.name + '”');
    if (window.Home && !$('#home').hidden) Home.show();
  };
  SharedUI.isHidden = id => ((S.settings.shared || {}).hidden || []).includes(id);

  // ---- Move location: where one workspace lives ----
  SharedUI.moveLocation = async c => {
    const w = await bp.call('ws:where', c.id);
    const here = !w.shared ? 'pc' : w.inRoot ? 'root' : 'own';
    const nowText = here === 'pc' ? 'Only on this PC' : 'Shared';
    const nowPath = here === 'pc' ? w.dataDir : w.dir;
    const owner = !w.shared || w.role === 'owner' || w.role === 'edit';
    const done = async (r, msg) => { if (r) { await SharedUI.refresh(); toast(msg); if (window.Home && !$('#home').hidden) Home.show(); } };
    const opt = (key, icon, title, text, run, disabled) => h('button.sh-choice' + (key === here ? '.current' : ''), { disabled: key === here || disabled, onclick: async () => { UI.closeTopModal(); await run(); } },
      h('span.sh-ico', null, UI.icon(icon, 18)), h('span.sh-ct', null, h('strong', null, title, key === here ? h('span.sh-rec', null, 'Now') : null), h('small', null, text)));
    UI.modal('Move “' + c.name + '”', h('div.mv-loc', null,
      h('div.mv-now', null, h('div.grow', null, h('strong', null, nowText), h('small', { title: nowPath }, short(nowPath || ''))),
        nowPath ? h('button.btn', { onclick: () => here === 'pc' ? bp.call('open:dataFolder') : bp.call('access:folder', c.id) }, UI.icon('folder', 14), 'Show in File Explorer') : null),
      h('div.sh-choices.col', null,
        opt('pc', 'monitor', 'Only on this PC', w.shared ? 'Stops sharing it here. This PC keeps a copy with everything in it.' : 'Not shared with anyone.', async () => done(await SharedUI.leave(c, false), 'Now only on this PC')),
        opt('pick', 'folder', w.shared ? 'Move to another folder…' : 'Another folder…', 'Pick any OneDrive, SharePoint or network folder.', async () => {
          const f = await bp.call('dialog:folder'); if (!f) return;
          if (!w.shared) return done(await SharedUI.share(c, { noPin: true, base: f }), 'Moved to ' + short(f));
          const r = await moving('Moving “' + c.name + '”', () => bp.call('ws:moveTo', c.id, f)); done(r, 'Moved to ' + short(f));
        }, w.shared && !owner)),
      w.shared ? h('p.hint', null, 'Other PCs that have it follow it to the new folder by themselves, as long as they can open that folder.') : null),
      { width: 560, buttons: [{ label: 'Cancel', onClick: c2 => c2() }] });
  };
})();
