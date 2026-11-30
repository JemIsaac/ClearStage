// Resizable panels. Drag a divider all the way to the edge to tuck that panel away into a small
// icon strip; click the icon to bring it back. Sizes are remembered on this PC.
(function () {
  const { h, $ } = UI;
  const P = window.Panels = {};
  const get = (k, d) => { try { const v = localStorage.getItem('bp-' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } };
  const put = (k, v) => { try { localStorage.setItem('bp-' + k, JSON.stringify(v)); } catch (e) {} };
  const st = { lw: get('lw', 290), rw: get('rw', 360), lc: get('lc', false), rc: get('rc', false), split: get('split', 0.55), pl: get('plc', false), lib: get('libc', false) };

  function apply() {
    const cols = $('.cols'); if (!cols) return;
    cols.style.setProperty('--lw', (st.lc ? 46 : st.lw) + 'px');
    cols.style.setProperty('--rw', (st.rc ? 46 : st.rw) + 'px');
    $('.left').classList.toggle('collapsed', st.lc);
    $('.right').classList.toggle('collapsed', st.rc);
    const left = $('.left');
    left.style.setProperty('--split', st.split);
    left.classList.toggle('pl-collapsed', st.pl);
    left.classList.toggle('lib-collapsed', st.lib);
    put('lw', st.lw); put('rw', st.rw); put('lc', st.lc); put('rc', st.rc); put('split', st.split); put('plc', st.pl); put('libc', st.lib);
  }
  P.open = which => { if (which === 'left') st.lc = false; if (which === 'right') st.rc = false; if (which === 'playlist') { st.lc = false; st.pl = false; } if (which === 'library') { st.lc = false; st.lib = false; } apply(); };
  P.close = which => { if (which === 'left') st.lc = true; if (which === 'right') st.rc = true; apply(); };

  function drag(el, onMove) {
    el.addEventListener('mousedown', e => {
      e.preventDefault(); document.body.classList.add('resizing');
      const mv = ev => onMove(ev);
      const up = () => { document.body.classList.remove('resizing'); window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); apply(); };
      window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
    });
  }

  P.init = () => {
    const cols = $('.cols');
    // Rails shown when a side is tucked away.
    const railL = h('div.rail.rail-left', null,
      h('button.rail-btn', { title: 'Show playlist', onclick: () => P.open('playlist') }, UI.icon('slides', 18)),
      h('button.rail-btn', { title: 'Show library', onclick: () => P.open('library') }, UI.icon('folder', 18)));
    $('.left').appendChild(railL);
    const railR = h('div.rail.rail-right', null, h('button.rail-btn', { title: 'Show live controls', onclick: () => P.open('right') }, UI.icon('monitor', 18)));
    $('.right').appendChild(railR);

    drag($('#splitL'), ev => {
      const x = ev.clientX - cols.getBoundingClientRect().left;
      if (x < 110) st.lc = true; else { st.lc = false; st.lw = Math.max(200, Math.min(560, x)); }
      apply();
    });
    drag($('#splitR'), ev => {
      const x = cols.getBoundingClientRect().right - ev.clientX;
      if (x < 130) st.rc = true; else { st.rc = false; st.rw = Math.max(280, Math.min(620, x)); }
      apply();
    });
    const left = $('.left');
    drag($('#leftSplit'), ev => {
      const r = left.getBoundingClientRect();
      const f = (ev.clientY - r.top) / r.height;
      st.pl = f < 0.07; st.lib = f > 0.93;
      if (!st.pl && !st.lib) st.split = Math.min(0.85, Math.max(0.15, f));
      apply();
    });
    // A tucked-away playlist / library opens again when you click its header.
    document.querySelector('.playlist-pane .pane-head').addEventListener('click', e => { if (st.pl && !e.target.closest('select,button')) { st.pl = false; apply(); } });
    document.querySelector('.library-pane .pane-head').addEventListener('click', e => { if (st.lib && !e.target.closest('button')) { st.lib = false; apply(); } });
    apply();
  };
})();
