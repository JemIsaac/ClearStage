// Universal output: drive another PC's screens from this window (full controls, like the phone
// remote but the normal ClearStage), or let another PC use this PC's screens.
(function () {
  const { h, toast, menu, ask, confirmBox } = UI;
  const UO = window.Universal = { state: { connected: false }, controlled: null };

  // ---- Output button: shows where the output goes; its menu picks the screens ----
  UO.paint = () => {
    if (window.Live && Live.paintOff) setTimeout(Live.paintOff, 0);
    const b = document.getElementById('outputBtn'); if (!b) return;
    const st = UO.state;
    const remote = !!(st.connected || st.problem) && st.name && !st.ended;
    b.classList.toggle('remote', remote);
    if (!remote) b.classList.remove('remote-off');
    b.classList.toggle('problem', !!(remote && st.problem));
    if (remote) {
      const off = st.remoteOpen === false;
      b.textContent = (st.problem ? '⚠ ' : '') + (S.settings.uoAlsoHere ? 'This PC + ' : '') + st.name + (st.problem ? '' : off ? ': output off' : ': output on');
      const scr = st.screen && !off ? (st.screen.windowed ? ' (in a window' + (st.screen.size ? ', ' + st.screen.size.join('×') : '') + ')' : st.screen.display ? ' (full screen on ' + st.screen.display + ')' : '') : '';
      b.title = st.problem ? st.problem + ' — trying again…' : 'Showing on ' + st.name + '’s screens' + scr + '. Click to turn its output ' + (off ? 'on' : 'off') + '; the arrow has more options.';
      b.classList.toggle('on', !off); b.classList.toggle('remote-off', off);
    }
    else if (window.App) App.paintOutputBtn.orig();
  };
  UO.menu = async (x, y) => {
    let list = []; try { list = await bp.call('uo:list'); } catch (e) {}
    const st = UO.state, on = !st.ended && (st.connected || st.problem);
    menu(x, y, [
      UO.controlled ? { label: UO.controlled.name + ' is also using these screens', disabled: true } : null,
      UO.controlled ? { label: 'Stop ' + UO.controlled.name + ' sharing…', icon: 'cross', danger: true, onClick: UO.disconnectController } : null,
      UO.controlled ? { sep: true } : null,
      on && st.connected ? { label: st.remoteOpen === false ? 'Turn ' + st.name + '’s output on' : 'Turn ' + st.name + '’s output off', icon: 'monitor', onClick: () => UO.toggleRemote() } : null,
      on && st.connected && st.screen ? { label: st.name + '’s screen', sub: [
        ...(st.screen.displays || []).map(d => ({ label: 'Full screen on ' + d.label, checked: !st.screen.windowed && (st.screen.chosen ? st.screen.chosen === d.id : String(st.screen.display || '') === d.label), onClick: () => UO.setScreen(d.id, false) })),
        { sep: true },
        { label: 'In a window', checked: !!st.screen.windowed, onClick: () => UO.setScreen(null, true) }] } : null,
      on && st.connected ? { sep: true } : null,
      { label: 'Show the output on…', disabled: true },
      { label: 'This PC only', checked: !on, onClick: async () => { if (on) await UO.disconnect(); else App.toggleOutput(); } },
      // Each other PC: show on both screens at once, or only on that PC
      ...list.flatMap(s => {
        const cur = on && st.url && s.url && st.url.includes(String(s.url).replace(/^https?:\/\//, '').replace(/\/$/, ''));
        const nm = s.name + (s.found ? '' : ' (saved)');
        return [
          { label: 'This PC + ' + nm, checked: !!(cur && S.settings.uoAlsoHere), onClick: () => UO.use(s, true, cur) },
          { label: nm + ' only', checked: !!(cur && !S.settings.uoAlsoHere), onClick: () => UO.use(s, false, cur) }];
      }),
      { label: 'Another PC…', icon: 'plus', onClick: () => UO.addDialog() },
      { sep: true },
      { label: 'Universal output settings…', onClick: () => Settings.open('uo') }
    ].filter(Boolean));
  };

  // Use another PC's screens - together with this PC's (both) or instead of them
  UO.setBoth = async both => {
    await S.saveSettings({ uoAlsoHere: !!both });
    if (both) { await bp.call('output:open'); S.outputOpen = true; } else { await bp.call('output:close'); S.outputOpen = false; }
    if (window.App && App.paintOutputBtn) App.paintOutputBtn(); UO.paint();
  };
  UO.use = async (s, both, already) => {
    if (already) { await UO.setBoth(both); return toast(both ? 'Showing on this PC and ' + s.name : 'Showing on ' + s.name + ' only'); }
    await S.saveSettings({ uoAlsoHere: !!both });
    const ok = await UO.connect(s);
    if (ok) await UO.setBoth(both);
  };
  UO.connect = async s => {
    let pin = s.pin === true ? (S.settings.uoTarget && S.settings.uoTarget.url === s.url ? S.settings.uoTarget.pin : '') : (s.pin || '');
    if (s.pin === true && !pin) { pin = await ask('PIN for ' + s.name, '', { placeholder: 'The PIN set on that PC', ok: 'Connect' }); if (pin === null) return false; }
    toast('Connecting to ' + (s.name || s.url) + '…');
    const r = await bp.call('uo:connect', { url: s.url, pin, name: s.name });
    if (r && r.__error) { toast(r.__error, 'error'); return false; }
    toast(S.settings.uoAlsoHere ? 'Now showing on this PC and ' + r.name : 'Now showing on ' + r.name + '’s screens');
    Live.push(); return true;
  };
  UO.setScreen = async (displayId, windowed) => { await bp.call('uo:screen', displayId, windowed); toast(UO.state.name + ' now shows ' + (windowed ? 'in a window' : 'full screen')); };
  UO.toggleRemote = async () => {
    const st = UO.state; if (!st.connected) return toast('Not connected to ' + (st.name || 'the other PC') + ' right now', 'warn');
    const open = st.remoteOpen === false;
    await bp.call('uo:window', open);
    toast(st.name + '’s output is ' + (open ? 'on' : 'off'));
  };
  UO.disconnect = async () => { await bp.call('uo:disconnect'); toast('Back to this PC’s screens'); UO.paint(); };

  UO.addDialog = () => new Promise(resolve => {
    const url = h('input.input', { placeholder: 'e.g. 10.1.2.34  or  studio-pc' });
    const pin = h('input.input', { placeholder: 'Only if that PC has one', maxlength: 12, inputmode: 'numeric' });
    const msg = h('p.hint', null, 'On the other PC: Settings → Universal output → turn on “Let other PCs use this PC’s screens”. It shows the address to type here.');
    const test = async () => {
      if (!url.value.trim()) return url.focus();
      msg.textContent = 'Checking…'; msg.className = 'hint';
      const r = await bp.call('uo:hello', { url: url.value.trim() });
      if (r && r.__error) { msg.textContent = r.__error; msg.className = 'hint warn-text'; return null; }
      if (!r.allow) { msg.textContent = '“' + r.name + '” was found, but it isn’t letting other PCs use its screens yet (Settings → Universal output on that PC).'; msg.className = 'hint warn-text'; return null; }
      msg.textContent = '✓ Found “' + r.name + '”' + (r.needsPin ? ' — it needs a PIN' : ''); msg.className = 'hint ok-text'; return r;
    };
    UI.modal('Show the output on another PC', body => {
      body.append(h('label.field', null, h('span.field-label', null, 'That PC’s address'), url), h('label.field', null, h('span.field-label', null, 'PIN'), pin), msg);
    }, { width: 480, buttons: [
      { label: 'Cancel', onClick: c => { c(); resolve(false); } },
      { label: 'Test', onClick: () => test() },
      { label: 'Connect', primary: true, onClick: async c => { const r = await test(); if (!r) return; c(); resolve(await UO.connect({ url: url.value.trim(), pin: pin.value.trim(), name: r.name })); } }] });
    setTimeout(() => url.focus(), 30);
  });

  // ---- This PC's screens are being used by another PC ----
  // The bar shows for a few seconds, then shrinks to a small dot (click it for the bar again).
  // Disconnecting is also in the Output menu and in Settings → Universal output.
  UO.disconnectController = async () => {
    const c = UO.controlled; if (!c) return;
    if (!(await confirmBox('Stop ' + c.name + ' sharing these screens?', c.name + ' goes back to its own screens. It can connect again from its Output button.', 'Stop sharing', true))) return;
    await bp.call('uo:takeBack'); UO.controlled = null; UO.paintControlled(); toast(c.name + ' disconnected');
  };
  // Host side: a short message when another PC connects, then a clear "AV-OFFICE" chip in the top bar.
  // Clicking the chip opens a small menu to disconnect it (also in the Output menu and in Settings).
  let bannerTimer;
  UO.paintControlled = () => {
    const c = UO.controlled;
    let bar = document.getElementById('uoBanner'), chip = document.getElementById('uoChip');
    if (!c) { if (bar) bar.remove(); if (chip) chip.remove(); clearTimeout(bannerTimer); return; }
    const isNew = !chip || chip.dataset.who !== c.name;
    // the chip, next to the Output button
    if (!chip) { chip = h('button#uoChip.uo-chip', { onclick: e => UO.chipMenu(e.currentTarget) }); const grp = document.querySelector('.out-group') || document.getElementById('outputBtn'); grp.before(chip); }
    chip.dataset.who = c.name;
    chip.title = c.name + ' is also controlling these screens — click to disconnect it';
    chip.innerHTML = ''; chip.append(h('span.uo-dot'), UI.icon('users', 13), h('span.uo-chip-name', null, c.name));
    // the message: shows for a few seconds, then goes away
    if (isNew) {
      if (bar) bar.remove();
      bar = h('div#uoBanner.uo-banner', null, h('span.uo-dot'), h('span.grow', null, h('strong', null, c.name), ' is also controlling these screens. You can both use them — the latest change shows.'));
      document.body.appendChild(bar);
      clearTimeout(bannerTimer);
      bannerTimer = setTimeout(() => { bar.classList.add('going'); setTimeout(() => bar.remove(), 300); }, 6000);
    }
  };
  UO.chipMenu = anchor => {
    const c = UO.controlled; if (!c) return;
    document.querySelectorAll('.uo-pop').forEach(x => x.remove());
    const msg = document.getElementById('uoBanner'); if (msg) msg.remove();
    const r = anchor.getBoundingClientRect();
    const since = new Date(c.at || Date.now()).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const pop = h('div.uo-pop', { style: { top: (r.bottom + 8) + 'px', right: Math.max(8, innerWidth - r.right) + 'px' } },
      h('div.uo-pop-head', null, h('span.uo-pop-ico', null, UI.icon('users', 16)), h('div', null, h('strong', null, c.name), h('small', null, 'Connected since ' + since))),
      h('p', null, c.name + ' can show slides, videos and more on this PC’s screens. You can both control them — the latest change shows.'),
      h('div.uo-pop-btns', null,
        h('button.btn.danger', { onclick: async () => { pop.remove(); await UO.disconnectController(); } }, 'Stop ' + c.name + ' sharing'),
        h('button.btn', { onclick: () => pop.remove() }, 'Keep sharing')),
      h('button.link.uo-pop-link', { onclick: () => { pop.remove(); Settings.open('uo'); } }, 'Universal output settings'));
    document.body.appendChild(pop);
    const close = e => { if (!pop.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) { pop.remove(); document.removeEventListener('mousedown', close, true); } };
    setTimeout(() => document.addEventListener('mousedown', close, true), 0);
  };

  // ---- Settings → Universal output ----
  UO.panel = async (p, repaint, { card, chk, field }) => {
    let info = {}; try { info = await bp.call('remote:info'); } catch (e) {}
    let st = {}; try { st = await bp.call('uo:state'); } catch (e) {}
    const u = Object.assign({ allow: false, pin: '' }, S.settings.uo);
    // Controlling another PC
    const ctl = card('control', 'Control another PC’s screens', 'Run another PC’s screens from this window.');
    if (!st.ended && (st.connected || st.problem)) {
      const sc = st.screen;
      ctl.append(h('div.sh-status' + (st.problem ? '.warn' : '.ok'), null, h('span.sdot'), h('div.grow', null, h('strong', null, (st.problem ? 'Reconnecting to ' : 'Showing on ') + st.name), h('small', null, st.problem || st.url || ''),
          sc ? h('small', null, st.remoteOpen === false ? 'Its output is off' : sc.windowed ? 'In a window' + (sc.size ? ' (' + sc.size.join('×') + ')' : '') : 'Full screen' + (sc.display ? ' on ' + sc.display : '')) : null)),
        sc && sc.displays ? field(st.name + '’s screen', (() => { const sel = h('select.input', null, ...sc.displays.map(d => h('option', { value: String(d.id), selected: !sc.windowed && (sc.chosen ? sc.chosen === d.id : sc.display === d.label) }, 'Full screen on ' + d.label)), h('option', { value: 'window', selected: !!sc.windowed }, 'In a window')); sel.addEventListener('change', () => UO.setScreen(sel.value === 'window' ? null : +sel.value, sel.value === 'window')); return sel; })(), 'The same choices that PC has in its own Settings → Screens & output.') : null,
        h('div.sh-btns', null, h('button.btn.small', { onclick: async () => { await UO.disconnect(); repaint(); } }, 'Back to this PC’s screens')),
        chk('Also show on this PC’s own screens', !!S.settings.uoAlsoHere, v => UO.setBoth(v)));
    } else {
      let list = []; try { list = await bp.call('uo:list'); } catch (e) {}
      if (st.ended) ctl.append(h('div.sh-status.warn', null, h('span.sdot'), h('div.grow', null, h('strong', null, st.problem || 'The other PC is gone'), h('small', null, 'Showing on this PC’s screens again. Pick it below to carry on.'))));
      const rows = h('div.sh-list');
      for (const s of list) rows.append(h('button.sh-opt', { onclick: async () => { if (await UO.connect(s)) repaint(); } }, h('span.sh-ico', null, UI.icon('monitor', 16)),
        h('span.sh-ct', null, h('strong', null, s.name), h('small', null, (s.found ? 'Found through the shared folder' : 'Used before') + ' · ' + String(s.url).replace(/^https?:\/\//, '').replace(/\/$/, '') + (s.pin ? ' · needs a PIN' : ''))), h('span.sh-go', null, 'Use')));
      if (!list.length) rows.append(h('p.hint', null, (S.settings.shared || {}).root ? 'No other PCs found yet. They appear here when they allow it and use the same shared folder.' : 'Set up Shared workspaces and PCs that allow it appear here.'));
      rows.append(h('button.sh-opt', { onclick: async () => { if (await UO.addDialog()) repaint(); } }, h('span.sh-ico', null, UI.icon('plus', 16)), h('span.sh-ct', null, h('strong', null, 'Another PC by its address…'), h('small', null, 'Type the address shown on that PC')), h('span.sh-go', null, 'Add')));
      ctl.append(rows);
    }
    ctl.append(h('p.hint', null, 'Shortcut: the arrow on the Output button.'));
    p.appendChild(ctl);

    // Letting others use this PC's screens
    const allow = card('allow', 'Let other PCs use this PC’s screens', 'Another PC can show on this PC’s output. Both stay in control.');
    allow.append(chk('Allow', u.allow, async v => { await bp.call('uo:setAllow', { allow: v }); await S.saveSettings({ uo: Object.assign({}, u, { allow: v }) }); repaint(); }));
    if (u.allow && UO.controlled) allow.append(h('div.sh-status.ok', null, h('span.sdot'), h('div.grow', null, h('strong', null, UO.controlled.name + ' is using these screens'), h('small', null, 'Both PCs can control them right now.'))),
      h('div.sh-btns', null, h('button.btn.small.danger', { onclick: async () => { await UO.disconnectController(); repaint(); } }, 'Stop ' + UO.controlled.name + ' sharing')));
    if (u.allow) {
      const pin = h('input.input', { value: u.pin || '', placeholder: 'No PIN', maxlength: 12, inputmode: 'numeric', style: { width: '140px' } });
      pin.addEventListener('change', async () => { const v = pin.value.replace(/\s/g, '').slice(0, 12); await bp.call('uo:setAllow', { pin: v }); await S.saveSettings({ uo: Object.assign({}, u, { pin: v }) }); toast(v ? 'PIN set' : 'PIN removed'); });
      allow.append(field('PIN', pin, 'Recommended.'));
      const nets = info.nets && info.nets.length ? info.nets : (info.urls || []).map(x => ({ url: x }));
      allow.append(h('div.uo-addr', null, h('span.muted', null, 'Other PCs connect to:'), nets.length ? h('code', null, String(nets[0].url).replace(/^https?:\/\//, '').replace(/\/$/, '')) : h('span.warn-text', null, 'No network found'),
        nets.length ? h('button.btn.small', { onclick: () => { navigator.clipboard.writeText(String(nets[0].url).replace(/^https?:\/\//, '').replace(/\/$/, '')); toast('Address copied'); } }, 'Copy') : null));
      allow.append(h('p.hint', null, 'Can’t connect? Check the firewall in Settings → Phone remote.'));
    }
    p.appendChild(allow);
    p.appendChild(card('how', 'Good to know', null, h('ul.uo-notes', null,
      h('li', null, 'The other PC uses its own screen settings (which screen, mask/crop) and its own logo.'),
      h('li', null, 'Everything still saves on this PC. Use Shared workspaces if both PCs should have the same playlists.'),
      h('li', null, 'Cameras and window capture show what’s on the PC with the screens.'),
      h('li', null, 'If the network drops, the screens keep showing the last slide and this PC reconnects by itself.'))));
  };

  // ---- wiring ----
  document.addEventListener('DOMContentLoaded', () => {
    const b = document.getElementById('outputBtn');
    // Small arrow on the Output button opens the "show on…" menu; right-click does too
    // Output + its arrow are one split button
    const caret = h('button#outputMenuBtn.out-caret', { title: 'Choose where the output shows (this PC or another PC)', 'aria-label': 'Choose where the output shows' }, h('span', null, '▾'));
    const group = h('span.out-group'); b.replaceWith(group); group.append(b, caret);
    caret.addEventListener('click', e => { const r = b.getBoundingClientRect(); UO.menu(r.left, r.bottom + 4); });
    b.addEventListener('contextmenu', e => { e.preventDefault(); UO.menu(e.clientX, e.clientY); });
    // While driving another PC, the Output button opens the menu instead of opening this PC's output
    b.addEventListener('click', e => { if (!UO.state.ended && (UO.state.connected || UO.state.problem)) { e.stopImmediatePropagation(); if (UO.state.connected) UO.toggleRemote(); else { const r = b.getBoundingClientRect(); UO.menu(r.left, r.bottom + 4); } } }, true);
    if (window.App && App.paintOutputBtn && !App.paintOutputBtn.orig) { const orig = App.paintOutputBtn; App.paintOutputBtn = () => { if (!UO.state.ended && (UO.state.connected || UO.state.problem)) UO.paint(); else { b.classList.remove('remote', 'problem'); orig(); } }; App.paintOutputBtn.orig = orig; }
  });
  bp.on('uo:state', st => {
    const was = UO.state; UO.state = st || { connected: false };
    if (st && st.ended && st.ended !== was.ended) {
      // The other PC disconnected us / closed / went away: carry on on this PC's own screens
      toast((st.problem || 'The other PC is gone') + ' — back to this PC’s screens.', 'warn');
      S.saveSettings({ uoTarget: null }).catch(() => {});
      bp.call('output:open').then(() => { S.outputOpen = true; App.paintOutputBtn(); Live.push(); }).catch(() => {});
    } else if (st && st.problem && !was.problem && st.connected === false && was.connected) toast('Lost the connection to ' + (st.name || 'the other PC') + ' — reconnecting…', 'warn');
    UO.controlled = st && st.receiving || UO.controlled;
    App.paintOutputBtn();
  });
  bp.on('uo:controlled', c => { UO.controlled = c; UO.paintControlled(); });
  UO.init = async () => { try { const st = await bp.call('uo:state'); if (st && !st.__error) { UO.state = st; UO.controlled = st.receiving || null; App.paintOutputBtn(); UO.paintControlled(); } } catch (e) {} };
})();
