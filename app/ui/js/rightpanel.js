// The right-hand panel: fixed sections that never jump around, each with a heading.
// Sections can be shown / hidden, reordered, and Notes resized (drag the line under it). Live tools always
// grows to fit its controls so nothing is cut off; the whole panel scrolls if it runs out of room.
// Saved on this PC. Right-click a heading, or use the ⋯ button, to change it.
(function () {
  const { h } = UI;
  const KEY = 'cs.rightpanel';
  const SECTIONS = [
    { id: 'live', title: 'Live', fixed: true },
    { id: 'clears', title: 'Clear' },
    { id: 'next', title: 'Next' },
    { id: 'notes', title: 'Notes for this slide', grow: true },
    { id: 'media', title: 'Playing' },
    { id: 'tools', title: 'Live tools' }
  ];
  const DEF = { order: SECTIONS.map(s => s.id), hidden: [], heights: { notes: 96 }, nextSize: 'half', noteSize: 'normal' };
  let cfg;
  const load = () => { try { cfg = Object.assign({}, DEF, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { cfg = Object.assign({}, DEF); } cfg.heights = Object.assign({}, DEF.heights, cfg.heights || {}); delete cfg.heights.tools; /* Live tools always fits its controls */ for (const s of SECTIONS) if (!cfg.order.includes(s.id)) cfg.order.push(s.id); cfg.order = cfg.order.filter(id => SECTIONS.some(s => s.id === id)); };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} };
  const secs = {};

  function build() {
    const aside = document.querySelector('aside.right'); if (!aside || aside.__rp) return;
    aside.__rp = true; load();
    const pv = aside.querySelector('.preview-wrap'), clears = aside.querySelector('.clears'), nextWrap = aside.querySelector('.next-wrap'),
      notesWrap = aside.querySelector('.notes-wrap'), controls = aside.querySelector('.live-controls');
    const transport = document.getElementById('transport'), extras = document.getElementById('liveExtras');
    if (!pv || !clears || !nextWrap || !notesWrap || !controls) return;
    // Old inline labels give way to section headings
    pv.querySelector('.preview-label') && pv.querySelector('.preview-label').remove();
    nextWrap.querySelector('.preview-label') && nextWrap.querySelector('.preview-label').remove();
    const nextNotes = h('div#nextNotes.rp-nextnotes');
    const bodies = {
      live: pv, clears,
      next: h('div.rp-next', null, nextWrap, nextNotes),
      notes: notesWrap,
      media: h('div.rp-media', null, transport),
      tools: h('div.rp-tools', null, extras, h('div.rp-idle.rp-tools-idle', null, h('span', null, 'Wheels, timers and games on the live slide show their controls here')))
    };
    controls.remove();
    aside.innerHTML = '';
    for (const s of SECTIONS) {
      const head = h('div.rp-head', null, s.id === 'live' ? h('span.live-dot') : null, h('span.rp-title', null, s.title));
      head.addEventListener('contextmenu', e => { e.preventDefault(); menu(e.clientX, e.clientY, s.id); });
      const body = h('div.rp-body', null, bodies[s.id]);
      const el = h('section.rp-sec', { dataset: { sec: s.id } }, head, body);
      if (cfg.heights[s.id] !== undefined) {
        const grip = h('div.rp-grip', { title: 'Drag to make this bigger or smaller' });
        grip.addEventListener('pointerdown', ev => {
          ev.preventDefault(); grip.setPointerCapture(ev.pointerId);
          const y0 = ev.clientY, h0 = body.getBoundingClientRect().height;
          const mv = e2 => { cfg.heights[s.id] = Math.max(40, Math.min(innerHeight * 0.7, Math.round(h0 + e2.clientY - y0))); body.style.height = cfg.heights[s.id] + 'px'; };
          const up = () => { grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); save(); };
          grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up);
        });
        grip.addEventListener('dblclick', () => { cfg.heights[s.id] = DEF.heights[s.id]; apply(); save(); });
        el.appendChild(grip);
      }
      secs[s.id] = { el, body };
    }
    // A clear button at the bottom for the panel's settings
    const foot = h('div.rp-foot', null, h('button.btn.rp-settings', { title: 'Choose what this panel shows', onclick: e => { const r = e.currentTarget.getBoundingClientRect(); menu(r.left, r.top - 8, null, true); } }, UI.icon('sliders', 15), h('span', null, 'Panel settings')));
    secs.__foot = foot;
    apply();
    // Watch the live areas so their "nothing here" note shows when they're empty
    const watch = () => { aside.classList.toggle('rp-has-media', !!transport.children.length); aside.classList.toggle('rp-has-tools', !!extras.children.length); };
    new MutationObserver(watch).observe(transport, { childList: true }); new MutationObserver(watch).observe(extras, { childList: true }); watch();
  }
  function apply() {
    const aside = document.querySelector('aside.right'); if (!aside) return;
    for (const id of cfg.order) { const s = secs[id]; if (!s) continue; aside.appendChild(s.el); s.el.hidden = cfg.hidden.includes(id) && id !== 'live'; }
    if (secs.__foot) aside.appendChild(secs.__foot);
    for (const [id, px] of Object.entries(cfg.heights)) if (secs[id]) secs[id].body.style.height = px + 'px';
    aside.dataset.nextSize = cfg.nextSize; aside.dataset.noteSize = cfg.noteSize;
  }
  function move(id, by) { const i = cfg.order.indexOf(id), j = i + by; if (j < 0 || j >= cfg.order.length) return; cfg.order.splice(i, 1); cfg.order.splice(j, 0, id); apply(); save(); }
  function menu(x, y, focus, above) {
    if (!focus) {
      // The panel's settings, short and plain; everything else is in Settings › Appearance
      const items = [
        { label: 'Show in this panel', disabled: true },
        ...SECTIONS.filter(s => !s.fixed).map(s => ({ label: s.title, checked: !cfg.hidden.includes(s.id), keepOrder: true, onClick: () => { cfg.hidden = cfg.hidden.includes(s.id) ? cfg.hidden.filter(q => q !== s.id) : cfg.hidden.concat(s.id); apply(); save(); } })),
        { sep: true },
        { label: 'Next preview size', sub: [['small', 'Small: more room for its notes'], ['half', 'Half and half'], ['large', 'Large']].map(([k, l]) => ({ label: l, checked: cfg.nextSize === k, onClick: () => { cfg.nextSize = k; apply(); save(); } })) },
        { label: 'Notes text size', sub: [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large'], ['huge', 'Extra large']].map(([k, l]) => ({ label: l, checked: cfg.noteSize === k, onClick: () => { cfg.noteSize = k; apply(); save(); } })) },
        { sep: true },
        { label: 'Change the order and more…', icon: 'settings', onClick: () => Settings.open('display', 'rightpanel') },
        { label: 'Reset this panel', icon: 'undo', onClick: () => { cfg = JSON.parse(JSON.stringify(DEF)); apply(); save(); } }
      ];
      UI.menu(x, y, items);
      if (above) { const m = document.querySelector('body > .ctx'); if (m) { const r = m.getBoundingClientRect(); m.style.top = Math.max(8, y - r.height) + 'px'; m.style.left = Math.min(x, innerWidth - r.width - 8) + 'px'; } }
      return;
    }
    const items = [];
    if (focus) {
      const s = SECTIONS.find(q => q.id === focus);
      items.push({ label: s.title, disabled: true },
        { label: 'Move up', disabled: cfg.order.indexOf(focus) === 0, onClick: () => move(focus, -1) },
        { label: 'Move down', disabled: cfg.order.indexOf(focus) === cfg.order.length - 1, onClick: () => move(focus, 1) },
        s.fixed ? null : { label: 'Hide this section', icon: 'eye', onClick: () => { cfg.hidden.push(focus); apply(); save(); } },
        cfg.heights[focus] !== undefined ? { label: 'Reset its height', icon: 'refresh', onClick: () => { cfg.heights[focus] = DEF.heights[focus]; apply(); save(); } } : null,
        { sep: true });
    }
    items.push({ label: 'Show sections', sub: SECTIONS.filter(s => !s.fixed).map(s => ({ label: s.title, checked: !cfg.hidden.includes(s.id), onClick: () => { cfg.hidden = cfg.hidden.includes(s.id) ? cfg.hidden.filter(x => x !== s.id) : cfg.hidden.concat(s.id); apply(); save(); } })) });
    items.push({ label: 'Order', sub: cfg.order.map((id, i) => ({ label: SECTIONS.find(s => s.id === id).title, sub: [{ label: 'Move up', disabled: i === 0, onClick: () => move(id, -1) }, { label: 'Move down', disabled: i === cfg.order.length - 1, onClick: () => move(id, 1) }] })) });
    items.push({ label: 'Next preview size', sub: [['small', 'Small (more room for its notes)'], ['half', 'Half and half'], ['large', 'Large']].map(([k, l]) => ({ label: l, checked: cfg.nextSize === k, onClick: () => { cfg.nextSize = k; apply(); save(); } })) });
    items.push({ label: 'Notes text size', sub: [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large'], ['huge', 'Extra large']].map(([k, l]) => ({ label: l, checked: cfg.noteSize === k, onClick: () => { cfg.noteSize = k; apply(); save(); } })) });
    items.push({ sep: true }, { label: 'Reset this panel', icon: 'undo', onClick: () => { cfg = JSON.parse(JSON.stringify(DEF)); apply(); save(); } });
    UI.menu(x, y, items.filter(Boolean));
  }
  // For Settings › Appearance › Control panel
  window.RightPanel = {
    build, menu, SECTIONS, DEF,
    get: () => { if (!cfg) load(); return cfg; },
    set: fn => { if (!cfg) load(); fn(cfg); apply(); save(); },
    move: (id, by) => move(id, by),
    reset: () => { cfg = JSON.parse(JSON.stringify(DEF)); apply(); save(); }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
